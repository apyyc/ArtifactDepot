# Copyright 2026 apyyc
# SPDX-License-Identifier: Apache-2.0

"""pytest 全局夹具：隔离真实配置文件

测试默认不读取仓库里的 src/artifactdepot/config/.env（里面可能有真实密钥），
需要测 .env 的用例自行 monkeypatch.setenv("ARTIFACT_DEPOT_ENV", ...)。
"""
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
WEB_SRC = ROOT / "web" / "src"
UI_DIST = ROOT / "src" / "artifactdepot" / "resources" / "static" / "ui"


@pytest.fixture(scope="session")
def frontend_source() -> str:
    """Vue 第一方源码（.js/.vue/.css）拼接文本，供静态防回归断言使用。"""
    files = sorted(
        path for path in WEB_SRC.rglob("*")
        if path.is_file() and path.suffix in (".js", ".vue", ".css")
    )
    return "\n".join(path.read_text(encoding="utf-8") for path in files)


@pytest.fixture(scope="session")
def frontend_css() -> str:
    files = sorted(path for path in WEB_SRC.rglob("*.css") if path.is_file())
    return "\n".join(path.read_text(encoding="utf-8") for path in files)


@pytest.fixture(scope="session")
def frontend_html() -> str:
    return (ROOT / "web" / "index.html").read_text(encoding="utf-8")


@pytest.fixture(scope="session")
def built_index() -> str:
    """Vite 构建入口；未构建时跳过依赖构建产物的用例。"""
    path = UI_DIST / "index.html"
    if not path.is_file():
        pytest.skip("未生成前端产物；先运行 scripts/build_web.sh")
    return path.read_text(encoding="utf-8")


@pytest.fixture(autouse=True)
def _isolate_config_env(tmp_path, monkeypatch):
    monkeypatch.delenv("ARTIFACT_DEPOT_ACCESS_TOKEN", raising=False)
    monkeypatch.delenv("WAREHOUSE_ACCESS_TOKEN", raising=False)
    monkeypatch.setenv("ARTIFACT_DEPOT_ENV", str(tmp_path / ".env.not-exist"))
    yield
