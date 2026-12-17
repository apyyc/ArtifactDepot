# Copyright 2026 apyyc
# SPDX-License-Identifier: Apache-2.0

"""对象存储引擎 — S3 风格（bucket/key），文件系统为唯一事实源

存储布局：
  <depot_dir>/<bucket>/<key>...                # bucket=项目，key=任务/文件（扁平路径式）
  <depot_dir>/<bucket>/.warehouse.json         # 每 bucket 元数据清单（隐藏，列表跳过）
  <depot_dir>/<bucket>/<key 父目录>/.artifactdepot-uploads/<upload_id>/  # 分片会话（完成即清理）
  <depot_dir>/.staging/                        # legacy 会话根 + 框架临时文件（upload.staging_dir）

要点：
  - 列目录以文件系统扫描为准（手工放入的文件也能列出），清单只做元数据补充
  - 路径穿越防护：bucket 名校验 + key 拒绝绝对路径/`..`/空段/反斜杠/隐藏点前缀
  - 上传时计算 SHA-256 记入清单，下载走 Starlette FileResponse（原生支持 Range 206）
"""
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import shutil
import tempfile
import threading
import time
from collections import deque
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import unquote

try:
    import fcntl  # POSIX 文件锁（跨进程）
except ImportError:  # pragma: no cover - 非 POSIX 平台
    fcntl = None

from fastapi import HTTPException

from artifactdepot.config import (get_config, get_staging_dir, get_token_settings,
                                  get_upload_settings)

# 隐藏清单文件名（上传/列表均跳过）
MANIFEST = ".warehouse.json"

# 内部上传会话目录名。0.9.0 起「伴随文件本地化」：分片/合并/请求体临时文件都放在
# 目标文件父目录下的这个隐藏目录里（旧客户端无 bucket/key 时退化为 staging/<upload_id>）。
# 隐藏目录本身已被列表/目录统计/ZIP 跳过；批量删除与 rename 必须显式跳过，避免毁掉活跃上传。
INTERNAL_UPLOAD_DIR = ".artifactdepot-uploads"

# 目录签名链接打包产物目录名（隐藏）：
#   <depot>/<bucket>/<目录>/.package/<link_id>/
# 目录列表/目录大小统计/ZIP 打包均跳过隐藏目录；对象 key 校验禁止隐藏段，
# 因此外部无法直接访问；下载只能通过目录签名链接解析到成品。
PACKAGE_DIR = ".package"

# 元数据文本字段上限：清单每次上传都整份重写，长文本会让清单膨胀、拖慢所有上传
MAX_SOURCE_CHARS = 512   # 来源（source_url，允许非 URL 的自由文本说明）
MAX_NOTE_CHARS = 200     # 备注（note）

_DEFAULT_META = {"size": 0, "sha256": "", "mtime": "", "source_url": "", "uploader": "",
                 "note": ""}


# ---------------------------------------------------------------------------
# 路径解析与安全
# ---------------------------------------------------------------------------

def _migrate_legacy_dir(root: Path) -> None:
    """一次性迁移（ArtifactDepot 0.6.1 改名）：旧 warehouse/ → depot/。

    仅当旧目录存在、新目录不存在且为空位时执行同名 rename（同一文件系统，瞬间完成，
    不移动文件内容）。已迁移/不存在则静默跳过。"""
    legacy = root.parent / "warehouse"
    if legacy.is_dir() and not root.exists():
        try:
            legacy.rename(root)
            print(f"[artifactdepot] 已迁移数据目录: {legacy} -> {root}", flush=True)
        except OSError as e:
            print(f"[artifactdepot] 数据目录迁移失败（{e}），将继续使用旧目录", flush=True)
            raise


def get_root() -> Path:
    root = Path(get_config()["depot_dir"])
    _migrate_legacy_dir(root)
    return root


def _meta_path(name: str) -> Path:
    """仓库状态文件（tokens.json / signed_links.json / audit.log）路径。

    config.meta_dir 非空时放在该目录（相对路径按 depot_dir 解析），
    否则默认放在 depot_dir 下。"""
    base = get_root()
    d = get_config().get("meta_dir", "").strip()
    if d:
        base = Path(d)
        if not base.is_absolute():
            base = get_root() / base
    return base / name


# ---------------------------------------------------------------------------
# 状态文件原子写 + 并发锁
#
# tokens.json / signed_links.json / .warehouse.json 都是「读-改-写」，
# 并发请求或进程崩溃会造成丢更新 / 半截文件。这里统一：
#   1. 写临时文件 + fsync + os.replace 原子替换；
#   2. 进程内 threading 锁 + 跨进程 fcntl.flock 串行化 RMW。
# 锁文件放在 meta_dir 下，状态文件本身仍走原子替换。
# ---------------------------------------------------------------------------

_STATE_MUTEX = threading.RLock()
_STATE_TLS = threading.local()


def _atomic_write_text(path: Path, text: str, mode: int = 0o600) -> None:
    """原子写文本：临时文件 + fsync + os.replace；失败清理临时文件。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".tmp-", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
            f.flush()
            os.fsync(f.fileno())
        os.chmod(tmp, mode)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


@contextmanager
def state_lock():
    """串行化状态文件读-改-写。

    - 进程内：threading.RLock（可重入，避免同线程嵌套死锁）；
    - 跨进程：fcntl.flock(meta_dir/.state.lock)（仅 POSIX）。
    嵌套调用会复用外层锁，不会重复 flock。
    """
    depth = getattr(_STATE_TLS, "depth", 0)
    if depth:
        _STATE_TLS.depth = depth + 1
        try:
            yield
        finally:
            _STATE_TLS.depth -= 1
        return
    with _STATE_MUTEX:
        _STATE_TLS.depth = 1
        lock_file = None
        try:
            if fcntl is not None:
                lock_path = _meta_path(".state.lock")
                lock_path.parent.mkdir(parents=True, exist_ok=True)
                lock_file = open(lock_path, "a+")
                fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX)
            yield
        finally:
            try:
                if lock_file is not None:
                    fcntl.flock(lock_file.fileno(), fcntl.LOCK_UN)
            finally:
                if lock_file is not None:
                    lock_file.close()
                _STATE_TLS.depth = 0


def validate_bucket(bucket: str) -> str:
    """校验 bucket 名：允许中文等 Unicode，但拒绝路径分隔符/穿越/隐藏/控制字符"""
    if not bucket:
        raise HTTPException(400, detail="bucket 名不能为空")
    if bucket != bucket.strip():
        # 首尾空白会造成「授权按 strip 后比较、取数按原样」的错配（跨 bucket 越权），直接拒绝。
        raise HTTPException(400, detail=f"非法 bucket 名（首尾不允许空白字符）：{bucket!r}")
    if len(bucket) > 63:
        raise HTTPException(400, detail=f"bucket 名过长（最长 63 字符）：{bucket!r}")
    if bucket in (".", "..") or bucket.startswith("."):
        raise HTTPException(400, detail=f"非法 bucket 名（不允许以 . 开头）：{bucket!r}")
    if "/" in bucket or "\\" in bucket or any(ord(ch) < 32 for ch in bucket):
        raise HTTPException(400, detail=f"非法 bucket 名（不允许路径分隔符/控制字符）：{bucket!r}")
    return bucket


def validate_key(key: str, *, decode: bool = True) -> str:
    """校验并规范化对象 key（相对路径式），去掉首尾斜杠，拒绝穿越"""
    if key is None:
        return ""
    k = (unquote(key) if decode else key).strip("/")
    if not k:
        return ""
    if "\\" in k:
        raise HTTPException(400, detail=f"非法 key：{key!r}")
    # 与 bucket 一致：控制字符（含 CR/LF/TAB）不能进入 key；否则会污染日志/审计，
    # 并在下载响应 Content-Disposition 中触发 header 注入或 500。
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in k):
        raise HTTPException(400, detail=f"非法 key（不允许控制字符）：{key!r}")
    # 超长 key 会让底层 stat/open 抛 ENAMETOOLONG（历史上表现为 500），统一按参数错误拒绝。
    if len(k) > 1024:
        raise HTTPException(400, detail=f"key 过长（最长 1024 字符）：{key[:64]!r}…")
    segs = k.split("/")
    if any(s in ("", "..", ".") for s in segs):
        raise HTTPException(400, detail=f"非法 key：{key!r}")
    try:
        too_long = any(len(os.fsencode(segment)) > 255 for segment in segs)
    except UnicodeError as exc:
        raise HTTPException(400, detail="key 含文件系统无法编码的字符") from exc
    if too_long:
        raise HTTPException(400, detail="key 的单个路径段不能超过 255 字节")
    # 隐藏点文件/目录不允许作为对象 key：避免与 .warehouse.json、.keep 等隐藏约定混淆
    if any(s.startswith(".") for s in segs):
        raise HTTPException(400, detail=f"非法 key（路径段不允许以 . 开头）：{key!r}")
    return k


def normalize_prefixes(prefixes) -> list:
    """规范化令牌的路径前缀列表：URL-decode、去首尾斜杠、去重，并拒绝非法写法。

    前缀在 `auth.resource_allowed()` 里按路径段边界匹配；若放过 `a/../secret`、
    `%2e%2e`、反斜杠等写法，会造出「能通过创建校验、但永远匹配不上」的死 token，
    故直接 400。另外 `"/"` 这类 normalize 后为空的写法也拒绝——若静默丢弃，
    会从「只允许根」变成「不限前缀」，与用户意图相反。
    """
    out = []
    for p in prefixes or []:
        if p is None:
            raise HTTPException(400, detail="路径前缀不能为 null")
        raw = str(p).strip()
        if not raw:
            continue                      # 完全空字符串：忽略
        s = unquote(raw).strip().strip("/")
        if not s:
            raise HTTPException(400, detail=f"路径前缀不能为空：{p!r}")
        if "\\" in s or any(seg in ("", ".", "..") for seg in s.split("/")):
            raise HTTPException(
                400, detail=f"非法路径前缀（不允许反斜杠 / 空段 / . / ..）：{p!r}")
        if s not in out:
            out.append(s)
    return out


def validate_scope_range(allow_buckets, allow_prefixes) -> None:
    """校验资源范围的内部一致性：写了路径前缀，就必须同时把该 bucket 纳入 allow_buckets。

    否则 `allow_buckets=[]`（= 不限 bucket）配合 `allow_prefixes={"demo": [...]}`
    只会收窄 demo，**其余 bucket 反而完全开放**——与「只给 demo:a/」的直觉相反。
    网页 UI 早已阻止这种组合，API 侧现在同样以 `400` 拒绝（不静默放大权限）。
    """
    if allow_prefixes is not None and not isinstance(allow_prefixes, dict):
        raise HTTPException(400, detail="allow_prefixes 必须是对象")
    buckets = [str(b).strip() for b in (allow_buckets or []) if str(b).strip()]
    pfx_keys = {str(b).strip() for b in (allow_prefixes or {}) if str(b).strip()}
    if not pfx_keys:
        return
    if not buckets:
        raise HTTPException(
            400,
            detail="设置 allow_prefixes 时必须同时设置 allow_buckets，"
                   "否则未被点名的 bucket 将不受任何限制")
    extra = sorted(pfx_keys - set(buckets))
    if extra:
        raise HTTPException(
            400,
            detail=f"allow_prefixes 里的 bucket 必须在 allow_buckets 中（缺少：{', '.join(extra)}）")


def bucket_dir(bucket: str) -> Path:
    validate_bucket(bucket)
    root = get_root().resolve()
    d = (root / bucket).resolve()
    if not d.is_relative_to(root):
        raise HTTPException(400, detail="bucket 路径越界")
    return d


def object_path(bucket: str, key: str, *, decode: bool = True) -> Path:
    """安全解析对象在磁盘上的路径（文件或目录），确保落在仓库根内"""
    validate_bucket(bucket)
    k = validate_key(key, decode=decode)
    if not k:
        raise HTTPException(400, detail="key 不能为空")
    root = get_root().resolve()
    p = (bucket_dir(bucket) / k).resolve()
    if not p.is_relative_to(root):
        raise HTTPException(400, detail="key 越界")
    return p


# ---------------------------------------------------------------------------
# 元数据清单
# ---------------------------------------------------------------------------

def _manifest_path(bucket: str) -> Path:
    return bucket_dir(bucket) / MANIFEST


def _manifest_load(bucket: str) -> dict:
    p = _manifest_path(bucket)
    if p.exists():
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else {}
        except Exception:
            return {}
    return {}


def _manifest_save(bucket: str, manifest: dict) -> None:
    _atomic_write_text(_manifest_path(bucket),
                       json.dumps(manifest, ensure_ascii=False, indent=2), mode=0o644)


# ---------------------------------------------------------------------------
# 对象操作
# ---------------------------------------------------------------------------

def put_object(bucket: str, key: str, src_path: Path, source_url: str = "",
               overwrite: bool = True, uploader: str = "",
               move: bool = False, note: str = "") -> dict:
    """把已落盘的临时文件放入对象存储（流式拷贝，计算 SHA-256，记录元数据）

    move=True 时，算完 SHA-256 后用 `os.replace` 直接搬到最终路径（同一文件系统），
    避免「临时文件 + 目标文件」两份同时存在的 2× 峰值；跨文件系统时回退流式拷贝。

    source_url / note 为用户可选的元数据文本（来源、备注），写入清单 `.warehouse.json`，
    分别按 MAX_SOURCE_CHARS / MAX_NOTE_CHARS 截断，避免清单被长文本撑大。
    """
    validate_bucket(bucket)
    k = validate_key(key)
    dst = object_path(bucket, k)
    if dst.is_dir():
        # 目录不能当对象覆盖；明确 409，避免 shutil.copyfile 抛 IsADirectoryError -> 500
        raise HTTPException(409, detail=f"目标路径是目录，不能写入对象：{bucket}/{key}")
    if dst.exists() and not overwrite:
        raise HTTPException(409, detail=f"对象已存在：{bucket}/{key}")

    try:
        dst.parent.mkdir(parents=True, exist_ok=True)
    except (FileExistsError, NotADirectoryError, OSError) as e:
        # 父路径是文件/不可创建目录：返回可理解的冲突，而不是未捕获 500
        raise HTTPException(409, detail=f"父路径不是目录，不能写入对象：{bucket}/{key}") from e
    # 计算 SHA-256 + 大小（流式，避免大文件占内存）
    h = hashlib.sha256()
    size = 0
    with open(src_path, "rb") as f:
        while chunk := f.read(1024 * 1024):
            h.update(chunk)
            size += len(chunk)
    sha256 = h.hexdigest()
    # 落盘：move=True 走 os.replace（同文件系统零拷贝）；跨文件系统回退流式拷贝
    if move:
        try:
            os.replace(src_path, dst)
        except OSError:
            shutil.copyfile(src_path, dst)
    else:
        shutil.copyfile(src_path, dst)
    meta = _DEFAULT_META | {
        "size": size,
        "sha256": sha256,
        "mtime": _utc_now_iso(),
        "source_url": (source_url or "").strip()[:MAX_SOURCE_CHARS],
        "note": (note or "").strip()[:MAX_NOTE_CHARS],
        "uploader": uploader or "",
    }
    with state_lock():
        manifest = _manifest_load(bucket)
        manifest[k] = meta
        _manifest_save(bucket, manifest)
    return {"bucket": bucket, "key": k, "size": size, "sha256": sha256}


def _mtime_iso(ts: float) -> str:
    """epoch 秒 -> UTC ISO8601（统一列表/探测接口的时间格式）。"""
    try:
        return datetime.fromtimestamp(ts, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except (OSError, OverflowError, ValueError):
        return ""


def _dir_recursive_info(d: Path) -> dict:
    """递归统计目录的大小与最新修改时间（跳过隐藏文件与隐藏目录内的内容）。

    大小 = 所有可见文件（含嵌套子目录 + 当前目录）的总字节数；
    时间 = 所有可见文件里最新的 mtime（从最底层到最外层统一取最大）。
    用 os.walk 剪枝隐藏目录，避免把 .git/.cache 等算进去、也少扫一遍。
    """
    total_size = 0
    latest = 0.0
    for root, dirs, files in os.walk(d):
        dirs[:] = [x for x in dirs if not x.startswith(".")]
        for name in files:
            if name.startswith("."):
                continue
            try:
                st = (Path(root) / name).stat()
            except OSError:
                continue
            total_size += st.st_size
            if st.st_mtime > latest:
                latest = st.st_mtime
    if latest:
        mtime = _mtime_iso(latest)
    else:
        # 空目录没有文件可统计，退回目录自身 mtime，而不是返回当前时间
        try:
            mtime = _mtime_iso(d.stat().st_mtime)
        except OSError:
            mtime = _utc_now_iso()
    return {"size": total_size, "mtime": mtime}


def list_objects(bucket: str, prefix: str = "",
                 limit: int = 0, offset: int = 0) -> dict:
    """列对象：prefix 限定时列出该目录下的直接子项；文件系统扫描为准。

    返回 {"items", "total", "offset", "limit", "truncated"}。
    limit>0 时按当前排序做 offset 分页（目录在前、名称排序），兼容旧调用（limit=0 全量）。
    """
    validate_bucket(bucket)
    base = bucket_dir(bucket)
    if not base.exists():
        return {"items": [], "total": 0, "offset": 0, "limit": 0, "truncated": False}
    pdir = base
    rel_prefix = validate_key(prefix)
    if rel_prefix:
        pdir = (base / rel_prefix).resolve()
        if not pdir.is_relative_to(base):
            raise HTTPException(400, detail="prefix 越界")
        if not pdir.exists() or pdir.is_file():
            return {"items": [], "total": 0, "offset": 0, "limit": 0, "truncated": False}

    manifest = _manifest_load(bucket)
    items = []
    for child in sorted(pdir.iterdir(), key=lambda p: (p.is_file(), p.name.lower())):
        if child.name == MANIFEST or child.name.startswith("."):
            continue
        rel = child.relative_to(base).as_posix()
        if child.is_dir():
            info = _dir_recursive_info(child)
            items.append({"name": child.name, "key": rel + "/", "is_dir": True,
                          "size": info["size"], "mtime": info["mtime"]})
        else:
            try:
                st = child.stat()
            except OSError:
                continue   # 并发删除/改名，跳过而不是 500
            meta = manifest.get(rel, {}) or {}
            mtime = _ensure_utc_z(meta.get("mtime", ""))
            if not mtime:
                # 手工放入、没有清单记录的文件：回退到文件系统 mtime
                mtime = _mtime_iso(st.st_mtime)
            items.append({
                "name": child.name,
                "key": rel,
                "is_dir": False,
                "size": st.st_size,
                "mtime": mtime,
                "sha256": meta.get("sha256", ""),
                "source_url": meta.get("source_url", ""),
                "note": meta.get("note", ""),
                "uploader": meta.get("uploader", ""),
            })
    total = len(items)
    truncated = False
    if limit and limit > 0:
        page = items[offset:offset + limit] if offset > 0 else items[:limit]
        truncated = (offset + len(page)) < total
        items = page
    return {"items": items, "total": total, "offset": offset, "limit": limit,
            "truncated": truncated}


def mkdir(bucket: str, key: str) -> dict:
    """新建目录：按 key 创建目录树，并放一个隐藏的 .keep 占位文件（列表会跳过隐藏文件）

    key 可含多级（如 task_5/交付物），自动逐级创建。"""
    validate_bucket(bucket)
    k = validate_key(key)
    if not k:
        raise HTTPException(400, detail="目录名不能为空")
    d = object_path(bucket, k)
    try:
        d.mkdir(parents=True, exist_ok=True)
    except (FileExistsError, NotADirectoryError) as exc:
        raise HTTPException(400, detail="目录路径与已有文件冲突") from exc
    (d / ".keep").touch()
    return {"bucket": bucket, "key": k + "/"}


def delete_object(bucket: str, key: str, *, literal_key: bool = False) -> dict:
    """删除对象或目录。

    安全策略：目录仅允许删除**空目录**（内部没有非隐藏的文件/子目录）；
    含内容的目录返回 400，需先清空（逐个删除文件/子目录）才能删除。
    隐藏占位文件（.keep 等）不算内容，删除空目录时一并移除。"""
    validate_bucket(bucket)
    k = validate_key(key, decode=not literal_key)
    if literal_key:
        if not k:
            raise HTTPException(400, detail="key 不能为空")
        p = bucket_dir(bucket) / k
        if p.resolve() != p:
            raise HTTPException(400, detail="所选条目不能是符号链接")
    else:
        p = object_path(bucket, k)
    if not p.exists():
        raise HTTPException(404, detail=f"对象不存在：{bucket}/{key}")

    if p.is_dir():
        visible = [c for c in p.iterdir() if not c.name.startswith(".")]
        if visible:
            raise HTTPException(400,
                detail=f"目录非空（含 {len(visible)} 项文件/子目录），不允许删除，请先清空")
        # 删除目录前先作废该目录下的签名链接并清理 .package 产物（链接失效删包）
        try:
            from artifactdepot import packaging
            packaging.prepare_delete(bucket, k, subtree=False)
        except Exception:                          # noqa: BLE001 - 清理失败不阻断目录删除
            logging.getLogger("artifactdepot").warning(
                "删除目录前清理打包产物失败：%s/%s", bucket, k, exc_info=True)
        pkg = p / PACKAGE_DIR
        if pkg.is_dir():
            shutil.rmtree(pkg, ignore_errors=True)
        # 删除隐藏占位 + 空目录
        for c in p.iterdir():
            try:
                if c.is_file():
                    c.unlink()
            except OSError:
                pass
        try:
            p.rmdir()
        except OSError:
            raise HTTPException(400, detail="目录删除失败（可能仍有内容）")
    else:
        with state_lock():
            manifest = _manifest_load(bucket)
            manifest.pop(k, None)
            _manifest_save(bucket, manifest)
        p.unlink()
    return {"deleted": f"{bucket}/{k}"}


# 批量删除（一键清空目录内容）单次最多处理的项数：files + dirs 超过即 400，
# 避免误点把整个大仓库扫一遍（dry_run 预览也受限，防止预览本身成为扫描炸弹）。
MAX_BULK_DELETE_ITEMS = 50000

# errors 明细最多返回条数（契约 §1.3：最多 20 条，剩余失败只影响计数不刷屏）
_MAX_BULK_DELETE_ERRORS = 20


def _bulk_error(errors: list, bucket_root: Path, path: Path, exc: OSError) -> None:
    """记录一条部分失败明细（key 相对 bucket 根），超过上限后不再追加。"""
    if len(errors) >= _MAX_BULK_DELETE_ERRORS:
        return
    try:
        key = path.relative_to(bucket_root).as_posix()
    except ValueError:
        key = path.as_posix()
    errors.append({"key": key, "error": str(exc)})


def _bulk_walk(root_dir: Path, bucket_root: Path, errors: list) -> tuple[list, list]:
    """递归收集 root_dir 下全部待删项（不修改磁盘）。

    - 返回 (files, dirs)：files 为 [(Path, size)]；dirs **自底向上**排列，便于 rmdir；
    - 符号链接用 `is_symlink()` 识别，按文件处理（只删链接本身），**绝不跟随**；
    - 隐藏文件/隐藏目录一并收集（mode=all 语义）；
    - bucket 根目录的 `.warehouse.json` 永不收集（清单文件受保护）；
    - 目录遍历失败记入 errors 并跳过该目录，不中断整体。
    """
    files = []
    stack = [root_dir]
    preorder = []           # 先序访问顺序：父目录一定排在子目录之前
    while stack:
        d = stack.pop()
        preorder.append(d)
        try:
            with os.scandir(d) as it:
                entries = sorted(it, key=lambda e: e.name)
        except OSError as e:
            _bulk_error(errors, bucket_root, d, e)
            continue
        for entry in entries:
            p = Path(entry.path)
            if p == bucket_root / MANIFEST:
                continue                  # 保护 bucket 根清单
            if entry.name == INTERNAL_UPLOAD_DIR and not entry.is_symlink():
                continue                  # 跳过内部上传会话目录（活跃上传不能被清空）
            try:
                if entry.is_symlink():
                    files.append((p, entry.stat(follow_symlinks=False).st_size))
                elif entry.is_dir(follow_symlinks=False):
                    stack.append(p)
                else:
                    files.append((p, entry.stat(follow_symlinks=False).st_size))
            except OSError as e:
                _bulk_error(errors, bucket_root, p, e)
    # 反转先序 = 子目录优先；去掉 root_dir 自身（prefix 目录必须保留）
    return files, list(reversed(preorder[1:]))


def bulk_delete(bucket: str, prefix: str = "", mode: str = "files",
                dry_run: bool = True) -> dict:
    """批量删除目录内容（一键清空）。prefix 目录本身保留；返回统计与错误明细。

    - mode="files"：只删 base 的直接**普通文件**；子目录、符号链接、隐藏项
      （含 `.keep`）与 `.warehouse.json` 全部保留；
    - mode="all"：递归删除 base 下所有文件与子目录（含隐藏项）；符号链接只删链接、
      不跟随；base 本身保留；bucket 根 `.warehouse.json` 永不删除；
    - 先收集目标并检查项数上限，再执行（dry_run 在删除前返回）；
    - 先删文件、再自底向上删目录；清单在 state_lock 内一次性清理；
    - FileNotFoundError 视为「已不存在」跳过，其余 OSError 记入 errors 继续。
    """
    validate_bucket(bucket)
    k = validate_key(prefix)
    if mode not in ("files", "all"):
        raise HTTPException(400, detail=f"非法 mode：{mode!r}（仅支持 files / all）")
    root = bucket_dir(bucket)
    if not root.is_dir():
        raise HTTPException(404, detail=f"bucket 不存在：{bucket}")
    base = object_path(bucket, k) if k else root
    # 安全加固：object_path 只保证解析结果落在**仓库根**内。若 bucket 内手工放了
    # 指向其他 bucket 的符号链接，prefix 会解析到别的 bucket；批量递归删除绝不能
    # 跨 bucket 生效（否则会清空别人数据、清单却记在当前 bucket），一律拒绝。
    if not base.is_relative_to(root):
        raise HTTPException(400, detail="prefix 越界：符号链接指向 bucket 之外")
    if not base.exists() or not base.is_dir():
        raise HTTPException(404, detail=f"目录不存在：{bucket}/{k}")

    errors: list = []
    if mode == "files":
        files: list = []
        dirs: list = []
        try:
            children = sorted(base.iterdir(), key=lambda p: p.name)
        except OSError as e:
            _bulk_error(errors, root, base, e)
            children = []
        for child in children:
            if child.name.startswith(".") or child.name == MANIFEST:
                continue                  # 跳过隐藏项与清单
            try:
                if child.is_symlink() or not child.is_file():
                    continue              # 子目录/符号链接保留（files 模式不递归）
                files.append((child, child.stat().st_size))
            except OSError as e:
                _bulk_error(errors, root, child, e)
    else:
        files, dirs = _bulk_walk(base, root, errors)

    total = len(files) + len(dirs)
    if total > MAX_BULK_DELETE_ITEMS:
        raise HTTPException(
            400,
            detail=f"目录过大（共 {total} 项，单次上限 {MAX_BULK_DELETE_ITEMS} 项），请缩小范围后再试")

    if dry_run:
        return {"bucket": bucket, "prefix": k, "mode": mode, "dry_run": True,
                "files": len(files), "dirs": len(dirs),
                "bytes": sum(size for _, size in files), "errors": errors}

    # 执行前：作废受影响的目录签名链接并清理 .package 产物
    # （files 模式只动直接文件 → 只影响 prefix 目录本身的链接；all 模式影响整棵子树）
    try:
        from artifactdepot import packaging
        packaging.prepare_delete(bucket, k, subtree=(mode == "all"))
    except Exception:                              # noqa: BLE001 - 清理失败不阻断删除
        logging.getLogger("artifactdepot").warning(
            "批量删除前清理打包产物失败：%s/%s", bucket, k, exc_info=True)

    deleted_files = deleted_dirs = deleted_bytes = 0
    deleted_keys: list = []
    for path, size in files:
        try:
            path.unlink()
        except FileNotFoundError:
            continue                      # 并发删除：已不存在，不计错误
        except OSError as e:
            _bulk_error(errors, root, path, e)
            continue
        deleted_files += 1
        deleted_bytes += size
        try:
            deleted_keys.append(path.relative_to(root).as_posix())
        except ValueError:
            pass

    dir_keys: list = []
    for d in dirs:
        try:
            d.rmdir()
        except FileNotFoundError:
            continue
        except OSError as e:
            _bulk_error(errors, root, d, e)
            continue
        deleted_dirs += 1
        try:
            dir_keys.append(d.relative_to(root).as_posix())
        except ValueError:
            pass

    # 清单一次性清理：被删文件 key + 被删目录前缀下的全部条目
    if deleted_keys or dir_keys:
        with state_lock():
            manifest = _manifest_load(bucket)
            new_manifest = dict(manifest)
            for key in deleted_keys:
                new_manifest.pop(key, None)
            dir_prefixes = tuple(dk + "/" for dk in dir_keys)
            for mkey in list(new_manifest):
                if mkey in dir_keys or mkey.startswith(dir_prefixes):
                    new_manifest.pop(mkey, None)
            if new_manifest != manifest:
                _manifest_save(bucket, new_manifest)

    return {"bucket": bucket, "prefix": k, "mode": mode, "dry_run": False,
            "files": deleted_files, "dirs": deleted_dirs,
            "bytes": deleted_bytes, "errors": errors}


# 一键下载（ZIP 打包）单次最多包含的项数（files + dirs），防御异常大的目录
MAX_BULK_DOWNLOAD_ITEMS = 100000


def bulk_download_scan(bucket: str, prefix: str = "",
                       max_items: int | None = None, *,
                       allow_empty: bool = False, decode: bool = True) -> dict:
    """只读扫描「一键下载」目标目录：返回可见文件/子目录清单与统计。

    供 API 层做「单文件直下 / ZIP」判定与 ZIP 打包，不修改任何数据：
    - 隐藏项（名字以 "." 开头，含 `.keep` / `.warehouse.json`）与符号链接全部跳过；
    - prefix 解析（含符号链接）后必须仍在 bucket 内，否则 400（防跨 bucket 读取）；
    - bucket / prefix 不存在或不是目录 → 404；没有任何可见内容 → 404；
    - files + dirs 超过 max_items（默认 MAX_BULK_DOWNLOAD_ITEMS）→ 400；
    - 输出顺序稳定：每层先子目录（深度优先）再本层文件；目录名不带结尾 "/"，
      由 zip 生成器统一拼接。entries 项：{"name", "path", "is_dir", "size"}。
    """
    limit = MAX_BULK_DOWNLOAD_ITEMS if max_items is None else max(1, int(max_items))
    validate_bucket(bucket)
    k = validate_key(prefix, decode=decode)
    bdir = bucket_dir(bucket)
    if not bdir.is_dir():
        raise HTTPException(404, detail=f"bucket 不存在：{bucket}")
    if k:
        base = (bdir / k).resolve()
        # 关键加固：符号链接解析后必须仍在**本 bucket** 内，不能借 prefix 读别的 bucket
        if not base.is_relative_to(bdir):
            raise HTTPException(400, detail=f"prefix 越界（解析到 bucket 之外）：{prefix!r}")
    else:
        base = bdir
    if not base.exists() or not base.is_dir():
        raise HTTPException(404, detail=f"目录不存在：{bucket}/{k}")

    entries: list = []
    counts = {"files": 0, "dirs": 0}

    def _check_limit() -> None:
        if counts["files"] + counts["dirs"] > limit:
            raise HTTPException(
                400,
                detail=f"目录过大（超过 {limit} 项），请缩小范围后再下载")

    def _walk(d: Path, rel: str) -> None:
        try:
            with os.scandir(d) as it:
                children = sorted(it, key=lambda e: e.name)
        except OSError:
            return                                # 目录读不了：跳过（不阻断其余内容）
        subdirs = []
        level_files = []
        for entry in children:
            if entry.name.startswith("."):
                continue                          # 跳过隐藏文件/目录（.keep/.warehouse.json）
            try:
                if entry.is_symlink():
                    continue                      # 符号链接不跟随、不打包
                rel_name = f"{rel}/{entry.name}" if rel else entry.name
                if entry.is_dir(follow_symlinks=False):
                    st = entry.stat(follow_symlinks=False)
                    counts["dirs"] += 1
                    _check_limit()
                    entries.append({"name": rel_name, "path": Path(entry.path),
                                    "is_dir": True, "size": 0,
                                    "mtime": st.st_mtime})
                    subdirs.append((Path(entry.path), rel_name))
                else:
                    st = entry.stat(follow_symlinks=False)
                    counts["files"] += 1
                    _check_limit()
                    level_files.append({"name": rel_name, "path": Path(entry.path),
                                        "is_dir": False, "size": st.st_size,
                                        "mtime": st.st_mtime})
            except OSError:
                continue                          # 并发删除/权限问题：跳过该项
        for sub_path, sub_rel in subdirs:
            _walk(sub_path, sub_rel)
        entries.extend(level_files)

    _walk(base, "")
    if not allow_empty and counts["files"] == 0 and counts["dirs"] == 0:
        raise HTTPException(404, detail="目录为空，没有可下载的内容")

    single_file = None
    single_file_key = ""
    if counts["files"] == 1 and counts["dirs"] == 0:
        single_file = entries[0]
        single_file_key = f"{k}/{single_file['name']}" if k else single_file["name"]

    return {"bucket": bucket, "prefix": k, "base": base,
            "root_name": k.split("/")[-1] if k else bucket,
            "files": counts["files"], "dirs": counts["dirs"],
            "entries": entries,
            "single_file": single_file, "single_file_key": single_file_key}


def create_bucket(bucket: str) -> dict:
    """显式创建 bucket（幂等）：内部放 .keep 占位；已存在返回 created=false"""
    d = bucket_dir(bucket)
    created = not d.exists()
    if created:
        d.mkdir(parents=True)
        (d / ".keep").touch()
    return {"bucket": d.name, "created": created}


def delete_bucket(bucket: str) -> None:
    root = get_root() / validate_bucket(bucket)
    with state_lock():
        if root.is_symlink() or not root.is_dir():
            raise HTTPException(404, detail="桶不存在")
        for entry in root.iterdir():
            if not entry.is_symlink():
                if entry.name in (".keep", MANIFEST) and entry.is_file():
                    continue
                if entry.name == INTERNAL_UPLOAD_DIR and entry.is_dir() and not any(entry.iterdir()):
                    continue
            raise HTTPException(409, detail="桶内有文件、目录或上传任务，请先清空")
        try:
            uploads = root / INTERNAL_UPLOAD_DIR
            if uploads.exists():
                uploads.rmdir()
            for name in (".keep", MANIFEST):
                (root / name).unlink(missing_ok=True)
            root.rmdir()
        except OSError as error:
            raise HTTPException(409, detail="桶内容已变化或无法删除，请刷新后重试") from error


def _rename_collect(src: Path) -> tuple[list[Path], list[Path]]:
    """收集 rename 源目录下「待迁移文件」与「待删除子目录」（自底向上）。

    跳过 `INTERNAL_UPLOAD_DIR`（.artifactdepot-uploads）：里面有活跃上传会话，
    既不能搬走也不能删除，否则会毁掉正在进行的上传。
    """
    files: list[Path] = []
    dirs: list[Path] = []
    for dirpath, dirnames, filenames in os.walk(src):
        dirnames[:] = [n for n in dirnames if n != INTERNAL_UPLOAD_DIR]
        base = Path(dirpath)
        if base != src:
            dirs.append(base)
        files.extend(base / n for n in filenames)
    dirs.sort(key=lambda p: len(p.parts), reverse=True)
    return files, dirs


def rename_object(bucket: str, key: str, new_key: str, overwrite: bool = False) -> dict:
    """重命名/移动对象或目录：整体迁移该 key（前缀）下的全部对象与 .keep 占位。

    - key 指向文件：仅重命名该对象（清单记录一并迁移）
    - key 指向目录：迁移该前缀下所有对象与隐藏占位，失败整体回滚
    - 跳过 `.artifactdepot-uploads` 内部上传会话目录（活跃上传不能被搬走）
    - new_key 位于 key 子目录内返回 400；源不存在 404；目标冲突且未 overwrite 时 409
    """
    validate_bucket(bucket)
    src = object_path(bucket, key)
    if not src.exists():
        raise HTTPException(404, detail=f"对象不存在：{bucket}/{key}")
    k = validate_key(key)
    nk = validate_key(new_key)
    if not nk:
        raise HTTPException(400, detail="new_key 不能为空")
    if nk == k:
        raise HTTPException(400, detail="new_key 与 key 相同")
    if nk.startswith(k + "/"):
        raise HTTPException(400, detail="不允许把目录移动到自身子目录")

    base = bucket_dir(bucket)
    dst = (base / nk).resolve()
    if not dst.is_relative_to(base):
        raise HTTPException(400, detail="new_key 越界")

    src_is_dir = src.is_dir()
    if dst.exists() and src_is_dir != dst.is_dir():
        raise HTTPException(409, detail="源和目标的文件类型不匹配")
    src_dirs: list[Path] = []
    if src.is_file():
        if dst.exists() and not overwrite:
            raise HTTPException(409, detail=f"目标已存在：{bucket}/{nk}")
        moves = [(src, dst)]
    else:
        files, src_dirs = _rename_collect(src)
        moves = []
        for path in sorted(files):
            target = base / nk / path.relative_to(src)
            if target.exists() and not overwrite:
                raise HTTPException(
                    409, detail=f"目标已存在：{bucket}/{target.relative_to(base).as_posix()}")
            moves.append((path, target))

    # 提前检查目标及其父目录，避免在已移动部分文件后才发现类型冲突。
    for path, target in moves:
        if target.exists() and not target.is_file():
            raise HTTPException(409, detail=f"目标不是文件：{target.relative_to(base)}")
        for parent in target.parents:
            if parent == base:
                break
            if parent.exists() and not parent.is_dir():
                raise HTTPException(409, detail=f"目标父路径不是目录：{parent.relative_to(base)}")

    # 目标冲突检查通过后再暂停打包：目录重命名前先打断该前缀下未完成的打包任务并清掉
    # 半成品；已完成的 .package 会随目录一起搬走，下面再同步链接 key。
    if src_is_dir:
        try:
            from artifactdepot import packaging
            packaging.prepare_rename(bucket, k)
        except Exception:                          # noqa: BLE001 - 清理失败不阻断重命名
            logging.getLogger("artifactdepot").warning(
                "重命名前暂停目录打包失败：%s/%s", bucket, k, exc_info=True)
        # prepare_rename 会删除未完成打包的 .part-* / 整个半成品包；之前收集的路径
        # 可能已不存在，必须重新收集，否则移动阶段会 FileNotFoundError → 500。
        files, src_dirs = _rename_collect(src)
        moves = []
        for path in sorted(files):
            target = base / nk / path.relative_to(src)
            if target.exists() and not overwrite:
                raise HTTPException(
                    409, detail=f"目标已存在：{bucket}/{target.relative_to(base).as_posix()}")
            moves.append((path, target))

    backup_dir = Path(tempfile.mkdtemp(prefix=".artifactdepot-rename-", dir=base))
    completed = []
    backups = []
    created_dirs = []
    removed_dirs = []
    manifest_write_started = False
    links_write_started = False
    original_manifest = None
    original_links = None
    try:
        for path, target in moves:
            if not path.exists():
                continue          # 并发删除/打包清理：跳过已消失的项，避免 500
            missing = []
            parent = target.parent
            while not parent.exists() and parent != base:
                missing.append(parent)
                parent = parent.parent
            created_dirs.extend(reversed(missing))
            target.parent.mkdir(parents=True, exist_ok=True)
            if target.exists():
                backup = backup_dir / str(len(backups))
                target.rename(backup)
                backups.append((target, backup))
            path.rename(target)
            completed.append((path, target))
        if src_is_dir:
            for path in src_dirs:
                if not path.exists():
                    continue      # 并发删除的同理
                try:
                    path.rmdir()
                    removed_dirs.append(path)
                except OSError:
                    raise HTTPException(400, detail="源目录仍非空，已回滚")
            (src / ".keep").unlink(missing_ok=True)
            try:
                src.rmdir()
                removed_dirs.append(src)
            except OSError:
                # 仍有活跃上传会话（.artifactdepot-uploads）等内部内容：整体回滚，不毁数据
                raise HTTPException(400, detail="源目录仍非空，已回滚")
        # 清单记录 key 前缀整体替换
        with state_lock():
            manifest = _manifest_load(bucket)
            original_manifest = dict(manifest)
            new_manifest = {}
            moved_manifest = {}
            prefix = k + "/"
            for mk, mv in manifest.items():
                if mk == k:
                    moved_manifest[nk] = mv
                elif mk.startswith(prefix):
                    moved_manifest[f"{nk}/{mk[len(prefix):]}"] = mv
                else:
                    new_manifest[mk] = mv
            for _, target in completed:
                new_manifest.pop(target.relative_to(base).as_posix(), None)
            new_manifest.update(moved_manifest)
            manifest_write_started = True
            _manifest_save(bucket, new_manifest)
            # 目录签名链接：链接 key 跟随重命名/移动；成品包随目录一起搬走
            if src_is_dir:
                links = load_signed_links()
                original_links = [dict(link) for link in links]
                changed = False
                for link in links:
                    if link.get("bucket") != bucket or link.get("kind") != "dir":
                        continue
                    lk = (link.get("key") or "").strip("/")
                    if lk == k:
                        link["key"] = nk
                        changed = True
                    elif lk.startswith(prefix):
                        link["key"] = nk + lk[len(k):]
                        changed = True
                if changed:
                    links_write_started = True
                    save_signed_links(links)
    except (HTTPException, OSError) as exc:
        try:
            for directory in reversed(removed_dirs):
                directory.mkdir(parents=True, exist_ok=True)
            for path, target in reversed(completed):
                path.parent.mkdir(parents=True, exist_ok=True)
                target.rename(path)
            for target, backup in reversed(backups):
                backup.rename(target)
            for directory in reversed(created_dirs):
                if directory.exists():
                    directory.rmdir()
            with state_lock():
                if manifest_write_started:
                    _manifest_save(bucket, original_manifest)
                if links_write_started:
                    save_signed_links(original_links)
        except OSError:
            logging.getLogger("artifactdepot").exception(
                "重命名回滚失败，备份保留在 %s", backup_dir)
            raise
        shutil.rmtree(backup_dir)
        if src_is_dir:
            try:
                from artifactdepot import packaging
                packaging.resume_links(bucket, k)
            except Exception:                      # noqa: BLE001
                pass
        if isinstance(exc, OSError):
            raise HTTPException(409, detail=f"重命名失败：{exc}") from exc
        raise
    shutil.rmtree(backup_dir)

    if src_is_dir:
        try:
            from artifactdepot import packaging
            packaging.resume_links(bucket, nk)
        except Exception:                          # noqa: BLE001
            logging.getLogger("artifactdepot").warning(
                "重命名后恢复目录打包失败：%s/%s", bucket, nk, exc_info=True)
    return {"bucket": bucket, "from_key": k, "to_key": nk, "moved_objects": len(moves)}


def head_object(bucket: str, key: str) -> dict:
    """轻量探测文件或目录是否存在；mtime 统一为 UTC ISO8601（与 list 一致）。"""
    validate_bucket(bucket)
    k = validate_key(key)
    p = object_path(bucket, key)
    if not p.exists():
        return {"exists": False, "bucket": bucket, "key": k}
    if p.is_dir():
        info = _dir_recursive_info(p)
        try:
            mtime = _mtime_iso(p.stat().st_mtime)
        except OSError:
            mtime = ""
        return {"exists": True, "is_dir": True, "bucket": bucket, "key": k + "/",
                "size": info.get("size", 0), "mtime": mtime}
    try:
        st = p.stat()
    except OSError:
        raise HTTPException(404, detail=f"对象不存在：{bucket}/{key}")
    entry = _manifest_load(bucket).get(k, {}) or {}
    return {"exists": True, "is_dir": False, "bucket": bucket, "key": k,
            "size": st.st_size, "sha256": entry.get("sha256", ""),
            "mtime": _mtime_iso(st.st_mtime)}


def object_etag(bucket: str, key: str, *, decode: bool = True) -> str:
    """对象 ETag：优先用清单里的 SHA-256（强 ETag），否则回退 size-mtime。

    文件不存在或 key 指向目录时返回 ""。
    """
    p = object_path(bucket, key, decode=decode)
    if not p.is_file():
        return ""
    k = validate_key(key, decode=decode)
    entry = _manifest_load(bucket).get(k, {}) or {}
    sha = (entry.get("sha256") or "").strip()
    if sha:
        return f'"{sha}"'
    try:
        st = p.stat()
    except OSError:
        return ""
    return f'"{st.st_size}-{int(st.st_mtime)}"'


def list_buckets() -> list:
    root = get_root()
    if not root.exists():
        return []
    return sorted(d.name for d in root.iterdir()
                  if d.is_dir() and not d.name.startswith("."))


# ---------------------------------------------------------------------------
# 预签名 URL（HMAC-SHA256）
# ---------------------------------------------------------------------------

def _signature(secret: str, bucket: str, key: str, expires: int) -> str:
    msg = f"{bucket}\n{key}\n{expires}".encode("utf-8")
    return hmac.new(secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()


def presign(bucket: str, key: str, expires: int = 3600) -> dict:
    """生成限时签名下载 URL（secret = access_token）"""
    validate_bucket(bucket)
    k = validate_key(key)
    secret = get_config().get("access_token", "")
    if not secret:
        raise HTTPException(400, detail="未配置 access_token，无法生成签名链接")
    exp = int(time.time()) + max(1, expires)
    sig = _signature(secret, bucket, k, exp)
    url = f"/api/objects/download?bucket={bucket}&key={k}&expires={exp}&sig={sig}"
    return {"url": url, "expires_at": exp}


def verify_signature(bucket: str, key: str, expires: str, sig: str) -> bool:
    secret = get_config().get("access_token", "")
    if not secret or not sig:
        return False
    try:
        exp = int(expires)
    except (TypeError, ValueError):
        return False
    if time.time() > exp:
        return False
    # 编码为字节再比较（compare_digest 不接受非 ASCII，避免恶意签名 500）
    return hmac.compare_digest(_signature(secret, bucket, key, exp).encode("utf-8"),
                               str(sig).encode("utf-8"))


# ---------------------------------------------------------------------------
# 签名链接注册表（1-10次 / 一小时 / 永久；管理员可作废全部、创建者可作废自己的）
# ---------------------------------------------------------------------------

def _signed_links_path() -> Path:
    return _meta_path("signed_links.json")


def _utc_now_iso() -> str:
    """统一 UTC 时间（ISO-8601 + Z），避免容器时区导致记录偏差"""
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _ensure_utc_z(ts: str) -> str:
    """兼容旧数据：UTC ISO 时间缺 Z 后缀时补 Z（时间修复前的旧数据存 UTC 但未加 Z），
    使前端能正确转本地时区；空值 / 已带 Z / 非标准格式原样返回"""
    if not ts:
        return ""
    ts = ts.strip()
    if ts.endswith("Z") or ts.endswith("z"):
        return ts
    if re.match(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$", ts):
        return ts + "Z"
    return ts


def load_signed_links() -> list:
    try:
        links = json.loads(_signed_links_path().read_text(encoding="utf-8")) or []
    except Exception:
        return []
    for link in links:
        if isinstance(link, dict):
            link["created_at"] = _ensure_utc_z(link.get("created_at", ""))
            # 兼容旧数据：早期链接没有 kind 字段，一律按文件链接处理
            link["kind"] = link.get("kind") or "file"
    return links


def save_signed_links(links: list) -> None:
    _atomic_write_text(_signed_links_path(),
                       json.dumps(links, ensure_ascii=False, indent=2), mode=0o600)


def create_signed_link(bucket: str, key: str, mode: str = "time",
                       count: int = 1, expires: int = 3600, created_by: str = "",
                       kind: str = "file") -> dict:
    """创建签名链接。mode: count(按次数) / time(按时效) / permanent(永久，可作废)

    kind: file=文件链接（默认）/ dir=目录打包链接（打包在后台完成，见 packaging.py）。
    次数与时效的上下限由 config.signed_links 配置（count_min/max、expire_min/max 秒）。"""
    validate_bucket(bucket)
    k = validate_key(key)
    if not k:
        raise HTTPException(400, detail="key 不能为空")
    if mode not in ("count", "time", "permanent"):
        raise HTTPException(400, detail="mode 必须为 count / time / permanent")
    kind = (kind or "file").strip().lower()
    if kind not in ("file", "dir"):
        raise HTTPException(400, detail="kind 必须为 file / dir")

    cfg = get_config().get("signed_links", {})
    count_min = int(cfg.get("count_min", 1) or 1)
    count_max = int(cfg.get("count_max", 10) or 10)
    exp_min = int(cfg.get("expire_min_seconds", 60) or 60)
    exp_max = int(cfg.get("expire_max_seconds", 604800) or 604800)

    if mode == "count":
        count = int(count)
        if count < count_min or count > count_max:
            raise HTTPException(400, detail=f"次数需在 {count_min}-{count_max} 之间")
    else:
        count = None

    if mode == "time":
        expires = int(expires)
        if expires < exp_min or expires > exp_max:
            raise HTTPException(400, detail=f"时效需在 {exp_min}-{exp_max} 秒之间")
        expires_ts = int(time.time()) + expires
    else:
        expires_ts = None

    entry = {
        "id": secrets.token_urlsafe(8),
        "token": secrets.token_urlsafe(16),
        "bucket": bucket,
        "key": k,
        "kind": kind,
        "mode": mode,
        "max_uses": count,
        "remaining": count,
        "expires": expires_ts,
        "created_by": created_by or "",
        "created_at": _utc_now_iso(),
        "revoked": False,
    }
    with state_lock():
        links = load_signed_links()
        links.append(entry)
        save_signed_links(links)
    return entry


def get_signed_link(link_id: str):
    for e in load_signed_links():
        if e.get("id") == link_id:
            return e
    return None


def _signed_link_error(e: dict, secret: str, bucket: str, key: str, now: float) -> str:
    """校验链接本体（不含消费），返回错误文本；有效返回 ""。"""
    if e.get("revoked"):
        return "链接已作废"
    # 编码为字节再比较：compare_digest 不接受非 ASCII 字符串，
    # 恶意/损坏的非 ASCII tk 若直接比较会抛 TypeError → 500（应返回 401）
    if not hmac.compare_digest(str(e.get("token") or "").encode("utf-8"),
                               str(secret or "").encode("utf-8")):
        return "链接无效"
    if e.get("bucket") != bucket or e.get("key") != key:
        return "链接与文件不符"
    if e.get("mode") == "time" and now > (e.get("expires") or 0):
        return "链接已过期"
    if e.get("mode") == "count" and (e.get("remaining") or 0) <= 0:
        return "链接次数已用完"
    return ""


def inspect_signed_link(link_id: str, secret: str, bucket: str, key: str):
    """只校验不消费：返回 (ok, entry, error)。

    用于目录链接下载前先确认成品是否就绪（避免「打包中」也消耗一次次数）。
    """
    now = time.time()
    with state_lock():
        for e in load_signed_links():
            if e.get("id") == link_id:
                err = _signed_link_error(e, secret, bucket, key, now)
                return (not err, e if not err else None, err)
    return False, None, "链接不存在"


def consume_signed_link(link_id: str, secret: str, bucket: str, key: str):
    """校验并消费一个链接（count 模式递减剩余次数）。返回 (ok, actor, error)

    整段读-改-写在 state_lock 内完成，避免并发下载把按次数链接用超。
    次数用完后记录 exhausted_at，供目录打包链接的清理逻辑按宽限期删包。
    """
    now = time.time()
    with state_lock():
        links = load_signed_links()
        for e in links:
            if e.get("id") == link_id:
                err = _signed_link_error(e, secret, bucket, key, now)
                if err:
                    return False, "", err
                if e.get("mode") == "count":
                    e["remaining"] = e["remaining"] - 1
                    if e["remaining"] <= 0:
                        e["exhausted_at"] = now
                    save_signed_links(links)
                return True, e.get("created_by") or "", ""
        return False, "", "链接不存在"


def revoke_signed_link(link_id: str) -> bool:
    with state_lock():
        links = load_signed_links()
        for e in links:
            if e.get("id") == link_id:
                e["revoked"] = True
                if not e.get("revoked_at"):
                    e["revoked_at"] = time.time()
                    e["revoked_at_iso"] = _utc_now_iso()
                save_signed_links(links)
                return True
        return False


# ---------------------------------------------------------------------------
# Token 注册表（token → 用户名）— 自维护映射，由平台推送 / 网页管理
# ---------------------------------------------------------------------------

def _tokens_path() -> Path:
    return _meta_path("tokens.json")


# 角色预设（延迟导入，避免循环依赖）
def _role_preset_scopes(role: str):
    from artifactdepot.permissions import role_scopes
    return role_scopes(role)


def _default_token_record(user: str, role: str = "user") -> dict:
    """构造一个默认 token 记录；scopes 为角色预设的有效权限点列表"""
    scopes = _role_preset_scopes(role) if role != "custom" else []
    if scopes is None:
        role = "user"
        scopes = _role_preset_scopes(role) or []
    return {
        "user": (user or "").strip(),
        "role": role,
        "scopes": list(scopes),
        "allow_buckets": [],
        "allow_prefixes": {},
        "enabled": True,
        "expires_at": "",
        "description": "",
        "created_by": "",
        "created_at": _utc_now_iso(),
        "last_used_at": "",
    }


def _normalize_token_record(value, token: str = "") -> dict:
    """把任意历史形态归一化为记录 dict。

    - 旧格式：`"用户名"` → role=user 的完整记录（保持历史全部非管理权限）
    - 新格式：dict；缺字段补默认，scopes 缺失时按 role 预设补
    """
    if isinstance(value, str):
        return _default_token_record(value, "user")
    if not isinstance(value, dict):
        return _default_token_record("", "user")
    rec = dict(value)
    user = (rec.get("user") or rec.get("name") or "").strip()
    role = (rec.get("role") or "user").strip() or "user"
    scopes = rec.get("scopes")
    # 仅“字段缺失 / 非数组”时回退到角色预设；显式空数组是合法语义（= 无任何权限，
    # 见 docs/api_rules.md 12.4），必须原样保留，否则无法生成“无权限 token”。
    if scopes is None or not isinstance(scopes, list):
        preset = _role_preset_scopes(role)
        scopes = list(preset or [])
    rec["user"] = user
    rec["role"] = role
    # 已下线的权限点（历史 token 里可能残留，如已移除的 token:sync）在读取时过滤，
    # 避免注册表展示/权限计数继续暴露不存在的权限；原始 tokens.json 由后续写入自然收敛。
    from artifactdepot.permissions import is_valid_scope
    rec["scopes"] = [s for s in (str(x).strip() for x in scopes) if s and is_valid_scope(s)]
    if not isinstance(rec.get("allow_buckets"), list):
        rec["allow_buckets"] = []
    if not isinstance(rec.get("allow_prefixes"), dict):
        rec["allow_prefixes"] = {}
    rec["enabled"] = bool(rec.get("enabled", True))
    rec["expires_at"] = str(rec.get("expires_at") or "").strip()
    rec["description"] = str(rec.get("description") or "").strip()
    rec["created_by"] = str(rec.get("created_by") or "").strip()
    rec["created_at"] = str(rec.get("created_at") or "").strip()
    rec["last_used_at"] = str(rec.get("last_used_at") or "").strip()
    return rec


def _read_tokens_raw() -> dict:
    """读取 tokens.json，返回原始 token → value 字典（兼容 v1/v2）"""
    p = _tokens_path()
    if not p.exists():
        return {}
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return {}
    if not isinstance(data, dict):
        return {}
    # v2：{"_version":2, "tokens":{...}}
    if "tokens" in data and isinstance(data.get("tokens"), dict):
        return data["tokens"]
    # v1：{"<token>": "用户名"}
    return {k: v for k, v in data.items() if k != "_version"}


def load_tokens() -> dict:
    """返回 {token: 记录} 映射（未知/旧格式自动归一化）"""
    return {tok: _normalize_token_record(val, tok) for tok, val in _read_tokens_raw().items()}


def _save_tokens(mapping: dict) -> None:
    """写回 tokens.json（统一 v2 结构；value 可为字符串，自动归一化）"""
    p = _tokens_path()
    p.parent.mkdir(parents=True, exist_ok=True)
    normalized = {}
    for tok, val in mapping.items():
        if not tok:
            continue
        normalized[tok] = _normalize_token_record(val, tok) if not isinstance(val, str) \
            else _default_token_record(val, "user")
    payload = {"_version": 2, "tokens": normalized}
    _atomic_write_text(p, json.dumps(payload, ensure_ascii=False, indent=2), mode=0o600)


def _parse_ts(ts: str):
    """解析 expires_at（支持 YYYY-MM-DD / ISO 8601 / 带 Z）"""
    ts = (ts or "").strip()
    if not ts:
        return None
    try:
        text = ts.replace("Z", "+00:00")
        dt = datetime.fromisoformat(text)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except Exception:
        try:
            dt = datetime.strptime(ts, "%Y-%m-%d")
            return dt.replace(tzinfo=timezone.utc)
        except Exception:
            return None


def validate_expires_at(expires_at: str) -> str:
    """校验并规范化 expires_at：空=永久；非空必须是 YYYY-MM-DD 或 ISO 8601。"""
    text = (expires_at or "").strip()
    if text and _parse_ts(text) is None:
        raise HTTPException(
            400, detail=f"expires_at 格式非法：{expires_at!r}"
                        "（支持 YYYY-MM-DD 或 ISO 8601；空表示永久）")
    return text


def token_record_expired(rec: dict) -> bool:
    exp = _parse_ts((rec or {}).get("expires_at", ""))
    if exp is None:
        return False
    return datetime.now(timezone.utc) >= exp


def get_token_record(token: str):
    """按 token 取有效记录；不存在/被禁用/已过期返回 None（过期状态由调用方区分）"""
    token = (token or "").strip()
    if not token:
        return None
    raw = _read_tokens_raw()
    if token not in raw:
        return None
    rec = _normalize_token_record(raw[token], token)
    if not rec.get("enabled", True):
        return None
    if token_record_expired(rec):
        return None
    return rec


def touch_token(token: str) -> None:
    """记录 token 最近使用时间（尽力而为，失败不阻断；>=300s 才写一次，避免每请求落盘）"""
    token = (token or "").strip()
    if not token:
        return
    try:
        with state_lock():
            raw = _read_tokens_raw()
            if token not in raw:
                return
            rec = _normalize_token_record(raw[token], token)
            last = _parse_ts(rec.get("last_used_at", ""))
            if last is not None and (datetime.now(timezone.utc) - last).total_seconds() < 300:
                return
            rec["last_used_at"] = _utc_now_iso()
            raw[token] = rec
            _save_tokens(raw)
    except Exception:
        pass


def add_token(token: str, user: str, role: str = "", scopes=None,
              allow_buckets=None, allow_prefixes=None, expires_at: str = "",
              description: str = "", created_by: str = "",
              keep_existing_permissions: bool = False) -> dict:
    """登记/更新 token → 权限记录（一个 token 只属一个用户）。

    - token 为空时由服务端生成，长度取 `config.token.max_length`（默认 30）
    - 显式传入且为**新建** token 时，长度必须落在 `config.token.min_length` ~
      `config.token.max_length`（默认 5~30）之间，否则 400；覆写已登记的旧 token
      不做长度校验（兼容历史短 token）
    - scopes 显式传入则优先；否则用 role 预设；role 缺省为 user（兼容旧行为）
    - keep_existing_permissions=True 时（平台按旧协议只推 token+user）仅更新用户名，
      保留已有 role/scopes/资源范围，避免协作平台登记动作把精细权限重置成 role=user
    - 返回记录（含明文 token），由调用方决定是否回显
    """
    token = (token or "").strip()
    user = (user or "").strip()
    settings = get_token_settings()
    min_len, max_len = int(settings["min_length"]), int(settings["max_length"])
    generated = not token
    if not user:
        raise HTTPException(400, detail="user 不能为空")

    if keep_existing_permissions:
        with state_lock():
            raw0 = _read_tokens_raw()
            if token in raw0:
                rec = _normalize_token_record(raw0[token], token)
                rec["user"] = user
                raw0[token] = rec
                _save_tokens(raw0)
                out = dict(rec)
                out["token"] = token
                return out

    # 新建 token（非覆写）才校验长度：历史 token 可能短于当前下限，不能因此无法更新。
    if not generated and token not in _read_tokens_raw():
        if not (min_len <= len(token) <= max_len):
            raise HTTPException(
                400,
                detail=(f"token 长度必须在 {min_len}–{max_len} 个字符之间"
                        f"（由 config.token.min_length / token.max_length 控制）"),
            )

    role = (role or "user").strip() or "user"
    if role != "custom" and _role_preset_scopes(role) is None:
        raise HTTPException(400, detail=f"未知角色：{role}")
    if scopes is None:
        # 未显式勾选：用角色预设；role 缺省为 user（兼容旧行为）
        preset = _role_preset_scopes(role)
        if preset is None:
            raise HTTPException(400, detail=f"未知角色：{role}")
        scopes = list(preset)
    if not isinstance(scopes, (list, tuple)):
        raise HTTPException(400, detail="scopes 必须是数组")
    if isinstance(scopes, (list, tuple)) and len(scopes) == 0 and role not in ("custom", ""):
        # 显式传空数组 = 明确不带任何权限；保留 role 作为标签
        pass

    from artifactdepot.permissions import is_valid_scope
    clean_scopes = []
    for sc in scopes:
        sc = str(sc).strip()
        if not sc:
            continue
        if not is_valid_scope(sc):
            raise HTTPException(400, detail=f"未知权限点：{sc}")
        if sc not in clean_scopes:
            clean_scopes.append(sc)

    if allow_buckets is None:
        allow_buckets = []
    if not isinstance(allow_buckets, list):
        raise HTTPException(400, detail="allow_buckets 必须是数组")
    allow_buckets = [str(b).strip() for b in allow_buckets if str(b).strip()]

    if allow_prefixes is None:
        allow_prefixes = {}
    if not isinstance(allow_prefixes, dict):
        raise HTTPException(400, detail="allow_prefixes 必须是对象")
    clean_prefixes = {}
    for b, prefixes in allow_prefixes.items():
        b = str(b).strip()
        if not b:
            continue
        if isinstance(prefixes, str):
            prefixes = [prefixes]
        if not isinstance(prefixes, list):
            raise HTTPException(400, detail=f"allow_prefixes[{b}] 必须是数组")
        clean_prefixes[b] = normalize_prefixes(prefixes)

    validate_scope_range(allow_buckets, clean_prefixes)
    expires_at = validate_expires_at(expires_at)
    with state_lock():
        raw = _read_tokens_raw()
        if generated:
            admin_token = get_config().get("access_token", "")
            while not token or token == admin_token or token in raw:
                token = secrets.token_urlsafe(max_len)[:max_len]
        existing = _normalize_token_record(raw.get(token, {}), token) if token in raw else None
        rec = _default_token_record(user, role)
        rec["scopes"] = clean_scopes
        rec["allow_buckets"] = allow_buckets
        rec["allow_prefixes"] = clean_prefixes
        rec["expires_at"] = (expires_at or "").strip()
        rec["description"] = (description or "").strip()
        rec["created_by"] = (created_by or "").strip() or "系统/工具"
        if existing:
            rec["created_at"] = existing.get("created_at") or rec["created_at"]
            rec["last_used_at"] = existing.get("last_used_at") or ""
        raw[token] = rec
        _save_tokens(raw)
    out = dict(rec)
    out["token"] = token
    return out


def remove_token(token: str) -> dict:
    token = (token or "").strip()
    with state_lock():
        raw = _read_tokens_raw()
        if token not in raw:
            raise HTTPException(404, detail="token 不存在")
        rec = _normalize_token_record(raw.pop(token), token)
        _save_tokens(raw)
    return {"removed": token, "user": rec.get("user", "")}


def resolve_user(token: str):
    """按 token 查用户名（未登记/禁用/过期返回 None）"""
    rec = get_token_record(token)
    return rec.get("user") if rec else None


# ---------------------------------------------------------------------------
# 审计日志（追加写，JSONL 一行一条）
# ---------------------------------------------------------------------------

def _audit_path() -> Path:
    return _meta_path("audit.log")


def audit(action: str, bucket: str, key: str, actor: str = "",
          ip: str = "", size: int = 0, sha256: str = "", public_ip: str = "",
          extra: dict | None = None) -> None:
    """追加一条审计记录（只增不改，防篡改靠不可变历史）

    ip：服务端看到的客户端地址（局域网内为 192.168.x.x）
    public_ip：前端上报的浏览器公网 IP（尽力而为，签名链接直连时可能为空）
    """
    rec = {
        "time": _utc_now_iso(),
        "action": action,          # upload / delete / download / presign / revoke
        "bucket": bucket or "",
        "key": key or "",
        "actor": actor or "",      # 系统/工具 或 用户名
        "ip": ip or "",
        "public_ip": public_ip or "",
        "size": size or 0,
        "sha256": sha256 or "",
    }
    if extra:
        rec.update(extra)
    p = _audit_path()
    try:
        p.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(p, os.O_APPEND | os.O_CREAT | os.O_WRONLY, 0o600)
        with os.fdopen(fd, "a", encoding="utf-8") as f:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
        try:
            os.chmod(p, 0o600)
        except OSError:
            pass
        _maybe_rotate_audit()
    except OSError as e:
        # 审计写入失败不应阻断业务（audit.log 属主不对 / 磁盘满等）
        logging.getLogger("artifactdepot").warning("审计日志写入失败：%s", e)


def _maybe_rotate_audit() -> None:
    """audit.log 超过 config.audit_max_mb 时轮转，保留 audit_backups 个历史文件。"""
    p = _audit_path()
    max_mb = int(get_config().get("audit_max_mb", 50) or 0)
    if max_mb <= 0:
        return
    try:
        if p.stat().st_size < max_mb * 1024 * 1024:
            return
    except OSError:
        return
    backups = max(1, int(get_config().get("audit_backups", 5) or 5))
    with state_lock():
        try:
            if p.stat().st_size < max_mb * 1024 * 1024:
                return
        except OSError:
            return
        oldest = p.with_name(f"audit.log.{backups}")
        try:
            if oldest.exists():
                oldest.unlink()
        except OSError:
            pass
        for i in range(backups - 1, 0, -1):
            src = p.with_name(f"audit.log.{i}")
            if src.exists():
                try:
                    os.replace(src, p.with_name(f"audit.log.{i + 1}"))
                except OSError:
                    pass
        try:
            os.replace(p, p.with_name("audit.log.1"))
        except OSError:
            pass


def query_audit(bucket: str = "", key: str = "", actor: str = "",
                since: str = "", limit: int = 500, predicate=None) -> list:
    """按条件过滤审计记录（返回最近 limit 条，倒序）

    `predicate(rec) -> bool`：可选的额外过滤（在计数前应用，因此不会占用 limit 名额）。
    `/api/audit` 用它把非共享 token 限制在其 bucket/前缀资源范围内。
    """
    if limit <= 0:
        return []
    base = _audit_path()
    backups = max(0, int(get_config().get("audit_backups", 5) or 5))
    # 从最旧到最新读取：audit.log.N ... audit.log.1, audit.log
    paths = [base.with_name(f"audit.log.{i}") for i in range(backups, 0, -1)]
    paths.append(base)
    out = deque(maxlen=limit)   # 只保留最近 limit 条，避免全量读入内存
    for p in paths:
        if not p.exists():
            continue
        try:
            f = open(p, encoding="utf-8")
        except OSError:
            continue
        with f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    rec = json.loads(line)
                except Exception:
                    continue
                if bucket and rec.get("bucket") != bucket:
                    continue
                if key and rec.get("key", "") != key:
                    continue
                if actor and rec.get("actor") != actor:
                    continue
                if since and rec.get("time", "") < since:
                    continue
                if predicate is not None and not predicate(rec):
                    continue
                rec["time"] = _ensure_utc_z(rec.get("time", ""))
                out.append(rec)
    return list(out)


# ---------------------------------------------------------------------------
# 分片上传会话（多线程分片上传）
#
# 0.9.0「伴随文件本地化」：上传过程中服务端自动创建的所有文件都与目标文件同目录，
# 不再写宿主机 /tmp（宿主 /tmp 常是 6.83GiB tmpfs，72GB 上传必然失败）：
#   目标明确（initiate 带 bucket+key）：
#       <depot>/<bucket>/<key 父目录>/.artifactdepot-uploads/<upload_id>/
#   旧客户端（无 bucket/key）：
#       <staging>/<upload_id>/            # staging = config.upload.staging_dir
#   会话内部：.session.json / chunk_<i>.part / .incoming/<rand>.tmp / .merged
#
# 单进程假设：uvicorn 未开 --workers。进程内 registry 只是加速索引，
# 磁盘（.session.json + 分片文件）才是唯一事实源，因此服务进程重启后仍可续传。
# ---------------------------------------------------------------------------

_INCOMING_DIR = ".incoming"
_MERGED_NAME = ".merged"
_LEGACY_CHUNK_DIRNAME = "dw_chunks"

# upload_id 由服务端 secrets.token_urlsafe(16) 生成（22 个 [A-Za-z0-9_-] 字符）。
# 客户端回传时必须严格匹配该字符集：否则 `Path(base) / "../../x"` 或绝对路径
# （如 "/"）会逃出会话根，abort 时 shutil.rmtree 可删除任意目录（严重漏洞）。
_UPLOAD_ID_RE = re.compile(r"^[A-Za-z0-9_-]{16,64}$")
MAX_TOTAL_CHUNKS = 100000          # total_chunks 上限，避免超大 range 循环 DoS
MAX_CHUNK_BYTES = 64 * 1024 * 1024       # 单分片上限 64MB（前端分片 8MB，留足余量）
MAX_SESSION_BYTES = 200 * 1024 ** 3      # max_upload_mb=0 时的会话硬上限 200GB，防数据盘写满
_SESSION_META = ".session.json"

CHUNK_SESSION_TTL = 24 * 3600  # 分片会话绝对有效期（秒）：超过即视为放弃
CHUNK_SESSION_IDLE_TTL = 6 * 3600  # 代码兜底；实际默认取 config.upload.session_idle_ttl_seconds（24h）

# 进程内会话索引 {upload_id: 会话目录}：
#   1) 快速定位目标目录会话（避免每请求全树扫描）；
#   2) 后台清理只看 registry + legacy staging 根，扫描成本不随仓库变大；
#   3) 跨重启续传：启动时扫描 depot 内 .artifactdepot-uploads 重新注册未过期会话。
_UPLOAD_REGISTRY: dict[str, Path] = {}
_UPLOAD_REGISTRY_LOCK = threading.Lock()


def _max_chunk_bytes() -> int:
    """单分片上限：config.upload.max_chunk_mb，同时受代码常量 MAX_CHUNK_BYTES 兜底。"""
    cfg = get_upload_settings()
    return min(cfg["max_chunk_mb"] * 1024 * 1024, MAX_CHUNK_BYTES)


def _max_total_chunks() -> int:
    """分片总数上限：config.upload.max_chunks，同时受代码常量 MAX_TOTAL_CHUNKS 兜底。"""
    return min(get_upload_settings()["max_chunks"], MAX_TOTAL_CHUNKS)


def _chunk_dir() -> Path:
    """legacy 分片会话根目录（无 bucket/key 的旧客户端）：`<staging>/`。

    0.9.0 起不再是 `/tmp/dw_chunks`（不再写宿主机临时目录）。
    """
    return get_staging_dir()


def ensure_staging_dir() -> Path:
    """创建并返回 staging 目录（lifespan 启动时调用；同时用于 tempfile.tempdir）。"""
    d = get_staging_dir()
    d.mkdir(parents=True, exist_ok=True)
    return d


# --- 会话 registry ---------------------------------------------------------

def _registry_put(upload_id: str, d: Path) -> None:
    with _UPLOAD_REGISTRY_LOCK:
        _UPLOAD_REGISTRY[upload_id] = d


def _registry_get(upload_id: str) -> Path | None:
    with _UPLOAD_REGISTRY_LOCK:
        return _UPLOAD_REGISTRY.get(upload_id)


def _registry_drop(upload_id: str) -> None:
    with _UPLOAD_REGISTRY_LOCK:
        _UPLOAD_REGISTRY.pop(upload_id, None)


def _registry_drop_path(d: Path) -> None:
    """按会话目录反查并移除 registry 条目（删除会话后调用）。"""
    with _UPLOAD_REGISTRY_LOCK:
        for uid, p in list(_UPLOAD_REGISTRY.items()):
            if p == d:
                _UPLOAD_REGISTRY.pop(uid, None)


def registered_upload_sessions() -> dict:
    """当前进程 registry 快照（测试/排查用；不要用于业务判断）。"""
    with _UPLOAD_REGISTRY_LOCK:
        return dict(_UPLOAD_REGISTRY)


def clear_upload_registry() -> None:
    """清空 registry（lifespan 启动重新扫描前调用；测试隔离用）。"""
    with _UPLOAD_REGISTRY_LOCK:
        _UPLOAD_REGISTRY.clear()


# --- 路径解析 --------------------------------------------------------------

def _validate_upload_id(upload_id: str) -> str:
    uid = (upload_id or "").strip()
    if not _UPLOAD_ID_RE.match(uid):
        raise HTTPException(400, detail="非法或无效的 upload_id")
    return uid


def _chunk_session_path(upload_id: str) -> Path:
    """legacy 分片会话目录（staging/<upload_id>）；严格校验 upload_id，二次确认落在会话根内。"""
    uid = _validate_upload_id(upload_id)
    base = _chunk_dir().resolve()
    d = (base / uid).resolve()
    if not d.is_relative_to(base):
        raise HTTPException(400, detail="非法或无效的 upload_id")
    return d


def chunk_session_dir(upload_id: str):
    """解析会话目录：registry（目标目录会话）→ legacy staging 根；不存在返回 None。"""
    uid = _validate_upload_id(upload_id)
    d = _registry_get(uid)
    if d is not None and d.is_dir():
        return d
    legacy = _chunk_dir() / uid
    if legacy.is_dir():
        return legacy
    return None


def _session_meta_path(d: Path) -> Path:
    return d / _SESSION_META


def _read_meta_dir(d: Path) -> dict:
    """读取会话目录的 .session.json；缺失/损坏返回 {}。"""
    p = _session_meta_path(d)
    if not p.is_file():
        return {}
    try:
        val = json.loads(p.read_text(encoding="utf-8"))
        return val if isinstance(val, dict) else {}
    except Exception:
        return {}


def _write_meta_dir(d: Path, meta: dict) -> None:
    try:
        _atomic_write_text(_session_meta_path(d),
                           json.dumps(meta, ensure_ascii=False), mode=0o600)
    except OSError:
        pass


def _load_chunk_session(upload_id: str):
    """返回 (会话目录, 元数据)；目录不存在返回 (None, {})。会校验 upload_id 合法性。"""
    d = chunk_session_dir(upload_id)
    if d is None:
        return None, {}
    return d, _read_meta_dir(d)


def get_chunk_session(upload_id: str) -> dict:
    """读取分片会话元数据（不存在返回 {}）。"""
    return _load_chunk_session(upload_id)[1]


def _assert_session_access(upload_id: str, actor: str = "", is_admin: bool = False):
    """校验会话存在且归属当前主体，返回 (会话目录, 元数据)。

    新会话一律绑定创建者；历史无 owner 的会话按“无主”放行（向后兼容）。
    """
    d, meta = _load_chunk_session(upload_id)
    if d is None:
        raise HTTPException(400, detail=f"无效或已失效的分片会话：{upload_id}")
    owner = (meta.get("owner") or "").strip()
    if owner and not is_admin and (actor or "").strip() != owner:
        raise HTTPException(403, detail="无权访问该分片会话")
    return d, meta


def session_uploaded(d: Path, total_chunks: int = 0) -> tuple[list[int], int]:
    """扫描磁盘上真实存在的分片：返回 (升序索引列表, 真实字节数)。

    total_chunks > 0 时只统计 `< total_chunks` 的分片（防止历史脏文件混入续传列表）。
    """
    uploaded: list[int] = []
    received = 0
    try:
        entries = list(d.glob("chunk_*.part"))
    except OSError:
        return [], 0
    for p in entries:
        m = re.fullmatch(r"chunk_(\d+)\.part", p.name)
        if not m:
            continue
        idx = int(m.group(1))
        if total_chunks and idx >= total_chunks:
            continue
        try:
            received += p.stat().st_size
        except OSError:
            continue
        uploaded.append(idx)
    uploaded.sort()
    return uploaded, received


def _staging_kind(d: Path, meta: dict) -> str:
    kind = str(meta.get("staging") or "").strip()
    if kind in ("target", "legacy"):
        return kind
    return "target" if INTERNAL_UPLOAD_DIR in d.parts else "legacy"


def session_info(upload_id: str) -> dict:
    """会话续传信息（供 initiate 响应使用；不包含服务端绝对路径）。"""
    d, meta = _load_chunk_session(upload_id)
    if d is None:
        raise HTTPException(400, detail=f"无效或已失效的分片会话：{upload_id}")
    chunk_size = int(meta.get("chunk_size") or 0)
    if chunk_size <= 0:
        chunk_size = get_upload_settings()["chunk_size_mb"] * 1024 * 1024
    total = int(meta.get("total_chunks") or 0)
    uploaded, received = session_uploaded(d, total)
    return {
        "upload_id": upload_id,
        "meta": meta,
        "dir": d,
        "uploaded": uploaded,
        "received_bytes": received,
        "total_chunks": total,
        "size": int(meta.get("size") or 0),
        "chunk_size": chunk_size,
        "staging": _staging_kind(d, meta),
    }


# --- 创建 / 续传 -----------------------------------------------------------

def create_chunk_session(owner: str = "", bucket: str = "", key: str = "",
                         size: int = 0) -> str:
    """创建分片上传会话，返回 upload_id；会话绑定创建者，避免被他人接管。

    - 提供 bucket+key：会话落在目标文件父目录 `.artifactdepot-uploads/<upload_id>/`
      （伴随文件本地化；父目录不存在则创建，父路径是文件等失败映射 409）；
    - 都不提供：legacy 会话落在 `<staging>/<upload_id>/`（旧客户端兼容）。

    顺手清理过期会话：只看 registry + legacy staging 根，不做全树扫描。
    """
    bucket = (bucket or "").strip()
    key = (key or "").strip()
    if bool(bucket) != bool(key):
        raise HTTPException(400, detail="bucket 与 key 必须同时提供")
    size = max(0, int(size or 0))
    settings = get_upload_settings()
    chunk_size = settings["chunk_size_mb"] * 1024 * 1024
    total_chunks = (size + chunk_size - 1) // chunk_size if size > 0 else 0
    if bucket:
        target = object_path(bucket, key)
        parent = target.parent
        try:
            parent.mkdir(parents=True, exist_ok=True)
        except (FileExistsError, NotADirectoryError, OSError) as e:
            raise HTTPException(
                409, detail=f"父路径不是目录，无法创建上传会话：{bucket}/{key}") from e
        root = parent / INTERNAL_UPLOAD_DIR
        staging_kind = "target"
    else:
        root = _chunk_dir()
        staging_kind = "legacy"
    upload_id = secrets.token_urlsafe(16)
    d = root / upload_id
    try:
        d.mkdir(parents=True, exist_ok=False)
    except OSError as e:
        raise HTTPException(
            409, detail="无法创建上传会话目录（磁盘不可写或路径冲突）") from e
    now = _utc_now_iso()
    _write_meta_dir(d, {
        "owner": (owner or "").strip(),
        "created_at": now,
        "updated_at": now,
        "received_bytes": 0,
        "bucket": bucket,
        "key": key,
        "size": size,
        "chunk_size": chunk_size,
        "total_chunks": total_chunks,
        "staging": staging_kind,
    })
    _registry_put(upload_id, d)
    # 同步清理（新建会话时顺手做）：registry + legacy staging 根，成本与本仓库无关
    cleanup_stale_chunk_sessions(settings["session_idle_ttl_seconds"])
    cleanup_expired_chunk_sessions(settings["session_ttl_seconds"])
    return upload_id


def _metadata_ts(meta: dict) -> float:
    """会话 meta 的 updated_at/created_at → epoch 秒；解析失败返回 0。"""
    for key in ("updated_at", "created_at"):
        ts = _parse_ts(meta.get(key, ""))
        if ts is not None:
            return ts.timestamp()
    return 0.0


def find_resumable_session(owner: str, bucket: str, key: str, size: int = 0,
                           is_admin: bool = False):
    """在目标目录 `.artifactdepot-uploads` 里找 owner+bucket/key(+size) 匹配的最新会话。

    找不到返回 None（initiate 会新建会话，响应 resumed=false）。
    命中后会重新注册进 registry（支持服务重启后第一次 resume）。
    """
    target = object_path(bucket, key)
    root = target.parent / INTERNAL_UPLOAD_DIR
    if not root.is_dir():
        return None
    best_id = None
    best_ts = -1.0
    for d in root.iterdir():
        if not d.is_dir() or d.is_symlink():
            continue
        if not _UPLOAD_ID_RE.match(d.name):
            continue
        meta = _read_meta_dir(d)
        if _staging_kind(d, meta) != "target":
            continue
        if (meta.get("bucket") or "") != bucket or (meta.get("key") or "") != key:
            continue
        m_owner = (meta.get("owner") or "").strip()
        if m_owner and not is_admin and (owner or "").strip() != m_owner:
            continue
        if size and int(meta.get("size") or 0) != int(size):
            continue
        try:
            ts = max(_metadata_ts(meta), d.stat().st_mtime)
        except OSError:
            continue
        if ts > best_ts:
            best_ts = ts
            best_id = d.name
    if best_id is None:
        return None
    _registry_put(best_id, root / best_id)
    return best_id


def list_owner_sessions(owner: str = "") -> list[dict]:
    """列出某个 token 创建者名下、尚未完成的**目标目录**分片会话（网页「未完成上传」用）。

    - 只返回 `owner` 完全一致的会话（同一 token 身份）；无 owner 的历史会话/legacy 会话
      不列出，避免把别人的半成品展示给当前 token；
    - 数据全部来自磁盘（`.session.json` + `chunk_*.part`），因此页面刷新、进程重启后仍能显示；
    - 不返回服务端绝对路径，只返回 bucket/key 等相对信息。
    """
    owner = (owner or "").strip()
    if not owner:
        return []
    items: list[dict] = []
    now = time.time()
    for d in list(_iter_live_sessions()):
        meta = _read_meta_dir(d)
        if (meta.get("owner") or "").strip() != owner:
            continue
        bucket = str(meta.get("bucket") or "").strip()
        key = str(meta.get("key") or "").strip()
        if not bucket or not key:
            continue
        total = int(meta.get("total_chunks") or 0)
        uploaded, received = session_uploaded(d, total)
        size = int(meta.get("size") or 0)
        if size > 0:
            pct = min(100, max(0, int(received * 100 / size)))
        else:
            pct = 0
        # 最后一次分片写入距今秒数（服务端时钟）：页面刷新/浏览器断开后，前端据此把
        # 「未完成会话」区分为「最近有分片写入」与「已中断（未在传输）」，避免把断点
        # 误展示成仍在传输的上传任务。解析不出时间时给 -1（前端显示为未知）。
        last_ts = _metadata_ts(meta)
        idle_seconds = max(0, int(now - last_ts)) if last_ts > 0 else -1
        items.append({
            "upload_id": d.name,
            "bucket": bucket,
            "key": key,
            "name": key.rsplit("/", 1)[-1] or key,
            "size": size,
            "received_bytes": received,
            "percent": pct,
            "total_chunks": total,
            "uploaded_chunks": uploaded,
            "chunk_size": int(meta.get("chunk_size") or 0),
            "created_at": str(meta.get("created_at") or ""),
            "updated_at": str(meta.get("updated_at") or ""),
            "idle_seconds": idle_seconds,
        })
    # 最近写入的排前面（ISO8601 UTC 字符串可直接比较）
    items.sort(key=lambda it: (it.get("updated_at") or "", it.get("created_at") or ""),
               reverse=True)
    return items


def validate_resume_session(upload_id: str, owner: str = "", bucket: str = "",
                            key: str = "", size: int = 0,
                            is_admin: bool = False) -> dict:
    """校验并返回可复用的会话续传信息（initiate resume=true + upload_id）。

    失效/参数不一致 → HTTP 400 且 detail 含「分片会话」（客户端按会话丢失处理，重新上传）；
    会话属于他人 → 403（admin 例外）。legacy 会话缺 bucket/key/size 时按本次请求补齐 meta。
    """
    uid = (upload_id or "").strip()
    if not _UPLOAD_ID_RE.match(uid):
        raise HTTPException(400, detail=f"无效或已失效的分片会话：{uid}")
    d = chunk_session_dir(uid)
    if d is None:
        raise HTTPException(400, detail=f"无效或已失效的分片会话：{uid}")
    meta = _read_meta_dir(d)
    m_owner = (meta.get("owner") or "").strip()
    if m_owner and not is_admin and (owner or "").strip() != m_owner:
        raise HTTPException(403, detail="无权访问该分片会话")
    changed = False
    bucket = (bucket or "").strip()
    key = (key or "").strip()
    if bucket or key:
        m_bucket = (meta.get("bucket") or "").strip()
        m_key = (meta.get("key") or "").strip()
        if (m_bucket and m_bucket != bucket) or (m_key and m_key != key):
            raise HTTPException(
                400, detail=f"分片会话参数不一致（bucket/key）：{uid}")
        if not m_bucket:
            meta["bucket"], meta["key"] = bucket, key
            changed = True
    if size:
        m_size = int(meta.get("size") or 0)
        if m_size and m_size != int(size):
            raise HTTPException(400, detail=f"分片会话参数不一致（size）：{uid}")
        if not m_size:
            settings = get_upload_settings()
            chunk_size = int(meta.get("chunk_size") or 0) or (
                settings["chunk_size_mb"] * 1024 * 1024)
            meta["size"] = int(size)
            meta["chunk_size"] = chunk_size
            meta["total_chunks"] = (int(size) + chunk_size - 1) // chunk_size
            changed = True
    if changed:
        meta["updated_at"] = _utc_now_iso()
        _write_meta_dir(d, meta)
        _registry_put(uid, d)
    return session_info(uid)


# --- 清理 / 生命周期 -------------------------------------------------------

def _remove_session_dir(d: Path) -> None:
    """删除会话目录 + registry 条目；若 `.artifactdepot-uploads` 因此变空则 rmdir（失败忽略）。"""
    shutil.rmtree(d, ignore_errors=True)
    _registry_drop_path(d)
    if d.parent.name == INTERNAL_UPLOAD_DIR:
        try:
            d.parent.rmdir()
        except OSError:
            pass


def _iter_live_sessions():
    """遍历 registry 中的目标会话 + legacy staging 根下的会话目录（去重）。

    只做 O(会话数) 的遍历，不递归扫描整个 depot，因此后台清理成本与仓库大小无关。
    """
    seen: set[Path] = set()
    with _UPLOAD_REGISTRY_LOCK:
        items = list(_UPLOAD_REGISTRY.items())
    for uid, d in items:
        if d.is_dir():
            seen.add(d)
            yield d
        else:
            _registry_drop(uid)       # 磁盘上已被删除（正常 complete/abort）：清掉陈旧索引
    root = _chunk_dir()
    if not root.is_dir():
        return
    try:
        children = list(root.iterdir())
    except OSError:
        return
    for d in children:
        if d in seen or not d.is_dir() or d.is_symlink():
            continue
        # staging 根可能被配置到已有目录：只认 upload_id 形态的子目录，
        # 绝不碰用户自己的其他目录（防御误配置导致误删）。
        if not _UPLOAD_ID_RE.match(d.name):
            continue
        yield d


def cleanup_stale_chunk_sessions(ttl_seconds=None) -> int:
    """删除空闲超时的分片会话（会话目录 mtime 超过 TTL），返回删除数。

    - 默认 `CHUNK_SESSION_TTL`（24h，可由 config.upload.session_ttl_seconds 覆盖）；
    - 传 `CHUNK_SESSION_IDLE_TTL`（代码兜底 6h；实际默认取
      `config.upload.session_idle_ttl_seconds`，默认 24h 且不小于请求超时）：
      供后台任务定期清理浏览器被杀/断网后没有后续请求的会话。
    活跃上传每写一个分片都会更新会话目录 mtime，因此不会误删正在上传的会话。
    只遍历 registry + legacy staging 根，不扫描整个 depot。
    """
    if ttl_seconds is None:
        ttl_seconds = get_upload_settings()["session_ttl_seconds"]
    ttl = int(ttl_seconds)
    now = time.time()
    removed = 0
    for d in list(_iter_live_sessions()):
        if d.is_symlink():
            continue
        try:
            if now - d.stat().st_mtime < ttl:
                continue
        except OSError:
            continue
        _remove_session_dir(d)
        removed += 1
    return removed


def cleanup_expired_chunk_sessions(ttl_seconds=None) -> int:
    """删除超过绝对有效期的分片会话（按 .session.json 的 created_at），返回删除数。

    `cleanup_stale_chunk_sessions()` 按会话目录 mtime 清理“多久没写入”，用于空闲兜底；
    本函数按会话创建时间清理“总寿命”，即使客户端一直有分片写入，也不能超过
    config.upload.session_ttl_seconds。两者职责不同，启动/新建/后台任务都会同时执行。
    """
    if ttl_seconds is None:
        ttl_seconds = get_upload_settings()["session_ttl_seconds"]
    ttl = int(ttl_seconds)
    now = time.time()
    removed = 0
    for d in list(_iter_live_sessions()):
        if d.is_symlink():
            continue
        meta = _read_meta_dir(d)
        created = _parse_ts(meta.get("created_at", ""))
        try:
            created_ts = created.timestamp() if created is not None else d.stat().st_mtime
            if now - created_ts < ttl:
                continue
        except (OSError, ValueError, OverflowError):
            continue
        _remove_session_dir(d)
        removed += 1
    return removed


def cleanup_all_chunk_sessions() -> int:
    """删除 legacy staging 根下全部分片会话目录（服务启动时调用）。

    0.9.0 起目标目录会话在数据盘上会保留（支持跨重启续传），由
    `scan_upload_sessions()` 按 TTL 清理/注册；本函数只处理旧式 `<staging>/<id>`
    （无 bucket/key 的旧客户端，语义等价旧版启动清理）。返回删除的会话数。
    """
    root = _chunk_dir()
    if not root.is_dir():
        return 0
    removed = 0
    try:
        children = list(root.iterdir())
    except OSError:
        return 0
    for d in children:
        if not d.is_dir() or d.is_symlink():
            continue
        # 只删 upload_id 形态的会话目录：staging 根若被误配到已有目录，
        # 也不能连带删掉用户自己的其他子目录。
        if not _UPLOAD_ID_RE.match(d.name):
            continue
        _remove_session_dir(d)
        removed += 1
    return removed


def cleanup_legacy_tmp_chunk_sessions(system_tempdir=None) -> int:
    """清理旧版 `<系统临时目录>/dw_chunks` 残留（此前版本把分片写进 /tmp）。

    必须在把 `tempfile.tempdir` 指向 staging **之前**调用（否则 gettempdir() 已变成
    staging，会指向错误位置）。系统临时目录可由调用方显式传入，便于测试隔离。
    """
    base = Path(system_tempdir) if system_tempdir is not None else Path(tempfile.gettempdir())
    root = base / _LEGACY_CHUNK_DIRNAME
    if not root.is_dir() or root.is_symlink():
        return 0
    removed = 0
    try:
        children = list(root.iterdir())
    except OSError:
        return 0
    for d in children:
        if not d.is_dir() or d.is_symlink():
            continue
        if not _UPLOAD_ID_RE.match(d.name):
            continue                  # 只清服务端生成的会话目录，不碰用户自建目录
        shutil.rmtree(d, ignore_errors=True)
        removed += 1
    try:
        root.rmdir()                  # 清空后顺手删掉旧目录本身
    except OSError:
        pass
    return removed


def scan_upload_sessions(session_ttl_seconds=None, idle_ttl_seconds=None) -> dict:
    """启动时扫描 depot 内 `.artifactdepot-uploads`：清理过期会话，其余注册进 registry。

    这样服务重启后（会话在数据盘不会丢）客户端仍可继续上传；同时把已超 TTL 的
    历史会话清掉。只在启动执行一次全树扫描，后台清理只看 registry。
    返回 {"registered": N, "removed": M}。
    """
    if session_ttl_seconds is None or idle_ttl_seconds is None:
        settings = get_upload_settings()
        session_ttl_seconds = (session_ttl_seconds
                               if session_ttl_seconds is not None
                               else settings["session_ttl_seconds"])
        idle_ttl_seconds = (idle_ttl_seconds
                            if idle_ttl_seconds is not None
                            else settings["session_idle_ttl_seconds"])
    abs_ttl = int(session_ttl_seconds)
    idle_ttl = int(idle_ttl_seconds)
    registered = removed = 0
    clear_upload_registry()
    try:
        root = get_root().resolve()
    except OSError:
        return {"registered": 0, "removed": 0}
    if not root.is_dir():
        return {"registered": 0, "removed": 0}
    now = time.time()
    for dirpath, dirnames, _filenames in os.walk(root):
        # 隐藏目录（.staging/.git/.artifactdepot-uploads 自身等）不递归：会话一定在可见路径下
        dirnames[:] = [n for n in dirnames if not n.startswith(".")]
        internal = Path(dirpath) / INTERNAL_UPLOAD_DIR
        if not internal.is_dir():
            continue
        try:
            children = list(internal.iterdir())
        except OSError:
            continue
        for d in children:
            if not d.is_dir() or d.is_symlink():
                continue
            if not _UPLOAD_ID_RE.match(d.name):
                continue
            meta = _read_meta_dir(d)
            created = _parse_ts(meta.get("created_at", ""))
            try:
                mtime = d.stat().st_mtime
            except OSError:
                continue
            created_ts = created.timestamp() if created is not None else mtime
            if now - created_ts >= abs_ttl or now - mtime >= idle_ttl:
                shutil.rmtree(d, ignore_errors=True)
                removed += 1
                continue
            _registry_put(d.name, d)
            registered += 1
        try:
            internal.rmdir()          # 会话清空后删除 .artifactdepot-uploads
        except OSError:
            pass
    return {"registered": registered, "removed": removed}


# --- 分片写入 / 合并 -------------------------------------------------------

def _session_size_limit() -> int:
    """会话总大小上限：优先 max_upload_mb；否则 config.upload.max_session_gb（≤200GB 兜底）。"""
    max_mb = int(get_config().get("max_upload_mb", 0) or 0)
    if max_mb:
        return max_mb * 1024 * 1024
    cfg_bytes = get_upload_settings()["max_session_gb"] * 1024 ** 3
    return min(cfg_bytes, MAX_SESSION_BYTES)


def open_session_incoming(upload_id: str, actor: str = "", is_admin: bool = False) -> Path:
    """校验会话归属并返回 `.incoming` 目录（请求体临时文件落在这里，同文件系统）。"""
    d, _meta = _assert_session_access(upload_id, actor, is_admin)
    incoming = d / _INCOMING_DIR
    try:
        incoming.mkdir(exist_ok=True)
    except OSError as e:
        raise HTTPException(500, detail="无法创建分片临时目录（磁盘不可写）") from e
    return incoming


def _part_path(d: Path, index: int) -> Path:
    return d / f"chunk_{index}.part"


def store_chunk(upload_id: str, index: int, src_path: Path,
                actor: str = "", is_admin: bool = False) -> dict:
    """保存一个分片（src_path 是已落盘临时文件）到会话目录。

    - 请求体临时文件在会话 `.incoming/` 时，直接 `os.replace` 到 `chunk_<i>.part`
      （同文件系统，省一次拷贝；这也是 72GB 上传不写 /tmp 的关键）；
    - 其余来源（旧调用/测试）走「拷贝到 .part.tmp + rename」；
    - 在 state_lock 内完成「配额校验 + 落盘 + 更新 received_bytes」，避免并发分片
      绕过 max_upload_mb、或把数据盘写满。
    """
    size = src_path.stat().st_size
    max_chunk = _max_chunk_bytes()
    if size > max_chunk:
        raise HTTPException(413,
            detail=f"单个分片超过上限 {max_chunk // (1024 * 1024)}MB")
    with state_lock():
        d, meta = _assert_session_access(upload_id, actor, is_admin)
        if not isinstance(index, int) or index < 0 or index >= _max_total_chunks():
            raise HTTPException(400, detail=f"非法分片索引：{index}")
        part = _part_path(d, index)
        old_size = part.stat().st_size if part.exists() else 0
        total = int(meta.get("received_bytes") or 0)
        limit = _session_size_limit()
        if total - old_size + size > limit:
            raise HTTPException(413,
                detail=f"超过单文件上传上限 {limit // (1024 * 1024)}MB")
        incoming = (d / _INCOMING_DIR).resolve()
        try:
            same_fs = src_path.resolve().parent == incoming
        except OSError:
            same_fs = False
        if same_fs:
            # 同一会话 .incoming 内：直接原子改名，0 额外拷贝
            try:
                os.replace(src_path, part)
                moved = True
            except OSError:
                moved = False
        else:
            moved = False
        if not moved:
            # 原子写入（copy → .part.tmp → os.replace）；失败时清理残片
            tmp = part.with_suffix(".part.tmp")
            try:
                shutil.copyfile(src_path, tmp)
                os.replace(tmp, part)
            except BaseException:
                try:
                    tmp.unlink(missing_ok=True)
                except OSError:
                    pass
                raise
        meta["received_bytes"] = total - old_size + size
        if int(meta.get("total_chunks") or 0) and index >= int(meta["total_chunks"]):
            # 分片索引超出会话声明范围：宽容接受但扩一下 total_chunks，避免续传漏算
            meta["total_chunks"] = index + 1
        meta["updated_at"] = _utc_now_iso()
        _write_meta_dir(d, meta)
    return {"upload_id": upload_id, "index": index, "size": size}


def _sum_chunk_sizes(d: Path, total_chunks: int) -> int:
    total = 0
    for i in range(total_chunks):
        p = _part_path(d, i)
        if not p.exists():
            raise HTTPException(400, detail=f"缺少分片：{i}")
        total += p.stat().st_size
    return total


def _merge_chunks(d: Path, total_chunks: int, out_path: Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with open(out_path, "wb") as out:
        for i in range(total_chunks):
            part = _part_path(d, i)
            with open(part, "rb") as f:
                while chunk := f.read(1024 * 1024):
                    out.write(chunk)


def finalize_chunk_upload(upload_id: str, bucket: str, key: str, total_chunks: int,
                          source_url: str = "", uploader: str = "",
                          overwrite: bool = True,
                          actor: str = "", is_admin: bool = False,
                          note: str = "") -> dict:
    """合并分片并写入仓库；成功或硬失败时清理本次会话。

    - 合并临时文件 `.merged` 写在会话目录内（与目标文件同盘），`put_object(move=True)`
      算完 SHA-256 后 `os.replace` 原子落盘：写放大从 3×（临时+拷贝）降到 ~1×；
    - 校验类失败（缺片 / total_chunks 越界 / 超出 max_upload_mb / 权限 / 409 冲突）
      **保留会话**，允许补齐分片或调整参数后重试/续传；
    - 进入合并、sha256、put_object 落盘阶段后的硬失败（磁盘满、I/O 异常、未知异常）
      以及成功，**清理**本次会话与合并临时文件，避免几十 GB 级残留长期占盘。
    """
    d, meta = _assert_session_access(upload_id, actor, is_admin)
    bound_bucket = meta.get("bucket")
    bound_key = meta.get("key")
    if ((bound_bucket and bucket != bound_bucket)
            or (bound_key and validate_key(key) != validate_key(bound_key))):
        raise HTTPException(400, detail="分片会话的 bucket/key 与合并目标不一致")
    max_chunks = _max_total_chunks()
    if not isinstance(total_chunks, int) or total_chunks < 1 or total_chunks > max_chunks:
        raise HTTPException(400,
            detail=f"total_chunks 必须在 1-{max_chunks} 之间")
    # 检查分片齐全
    for i in range(total_chunks):
        if not _part_path(d, i).exists():
            raise HTTPException(400, detail=f"分片 {i} 缺失")
    # 容量检查
    max_mb = get_config().get("max_upload_mb", 0) or 0
    total_size = _sum_chunk_sizes(d, total_chunks)
    if max_mb and total_size > max_mb * 1024 * 1024:
        raise HTTPException(413, detail=f"超过单文件上传上限 {max_mb}MB")
    declared_size = int(meta.get("size") or 0)
    if declared_size > 0 and total_size != declared_size:
        raise HTTPException(400, detail=f"分片总大小 {total_size} 与声明大小 {declared_size} 不符")

    merged = d / _MERGED_NAME
    keep_session = False
    try:
        # 合并到会话目录内的 .merged（同一文件系统，失败属于硬失败，finally 会清理）
        _merge_chunks(d, total_chunks, merged)
        try:
            return put_object(bucket, key, merged, source_url, overwrite,
                              uploader=uploader, move=True, note=note)
        except HTTPException as e:
            # overwrite=false 且目标已存在：可改参数重试，保留分片会话；
            # 目标本身是目录属于不可恢复冲突，清理会话（避免残留分片）。
            if e.status_code == 409 and not object_path(bucket, key).is_dir():
                keep_session = True
            raise
    finally:
        try:
            merged.unlink(missing_ok=True)
        except OSError:
            pass
        if not keep_session:
            _remove_session_dir(d)


def abort_chunk_session(upload_id: str, actor: str = "", is_admin: bool = False) -> dict:
    """取消分片会话：校验 upload_id 合法性与归属后删除会话目录（幂等）。"""
    d = chunk_session_dir(upload_id)   # 非法 upload_id 直接 400
    if d is None:
        return {"aborted": upload_id, "existed": False}
    _assert_session_access(upload_id, actor, is_admin)
    _remove_session_dir(d)
    return {"aborted": upload_id, "existed": True}
