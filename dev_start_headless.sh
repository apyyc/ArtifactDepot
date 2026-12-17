#!/usr/bin/env bash

# Copyright 2026 apyyc
# SPDX-License-Identifier: Apache-2.0

# ============================================================
# ArtifactDepot 开发环境一键启动脚本（无图形 / SSH 版）
# 后台运行 FastAPI 和 Vite（npm run dev），日志写到 logs/ 目录
#
#  服务           命令                                                          端口    日志文件
#  ArtifactDepot  <项目本地 venv>/python -m uvicorn artifactdepot.main:app      8004    logs/artifactdepot.log
#  Vite           npm run dev（在 web/ 下）                                    5173 起 logs/vite.log
#
# 用法：
#   ./dev_start_headless.sh            # 后台启动
#   ./dev_start_headless.sh check      # 检查 Python 和前端依赖
#   ./dev_start_headless.sh status     # 查看是否在跑
#   ./dev_start_headless.sh tail       # 跟踪日志（Ctrl+C 退出）
#   ./dev_start_headless.sh logs       # 查看日志文件列表
#   ./dev_start_headless.sh stop       # 停止
#
# 依赖：bash、Node.js（先执行 npm ci --prefix web）和 Python（推荐用 uv 创建 venv）：
#   cd /home/apyyc/work/ArtifactDepot
#   .tools/uv venv .venv --python /usr/bin/python3.13
#   .tools/uv pip install --python .venv/bin/python -r ArtifactDepot/requirements.txt
# 解释器解析顺序：$AD_PYTHON > ./ .venv（项目内）> ../.venv（工作区根）> python3
# ============================================================

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOGDIR="${ROOT}/logs"
mkdir -p "$LOGDIR"

# ---------- 服务配置 ----------
WEB_DIR="${ROOT}/web"
HOST_PORT="${AD_PORT:-8004}"           # 服务端口（可用 AD_PORT 环境变量覆盖）
CONFIG_FILE="${ARTIFACT_DEPOT_CONFIG:-${ROOT}/src/artifactdepot/config/config.json}"

# ---------- 本地 Python 环境解析（优先项目/工作区 venv，避免误用系统 Python） ----------
_abs_python() {
  local p="$1"
  (cd "$(dirname "$p")" 2>/dev/null && printf '%s/%s' "$PWD" "$(basename "$p")")
}

resolve_python() {
  if [ -n "${AD_PYTHON:-}" ]; then
    PYTHON_BIN="$AD_PYTHON"
    if [ -x "$PYTHON_BIN" ]; then
      PYTHON_BIN="$(_abs_python "$PYTHON_BIN")"
    fi
    return
  fi
  for candidate in \
    "${ROOT}/.venv/bin/python" \
    "${ROOT}/../.venv/bin/python" \
    "${ROOT}/../../.venv/bin/python"; do
    if [ -x "$candidate" ]; then
      PYTHON_BIN="$(_abs_python "$candidate")"
      [ -n "$PYTHON_BIN" ] || PYTHON_BIN="$candidate"
      return
    fi
  done
  PYTHON_BIN="$(command -v python3 2>/dev/null || true)"
}
resolve_python

check_env() {
  echo "项目根目录: $ROOT"
  echo "配置来源:   $CONFIG_FILE"
  if [ -z "${PYTHON_BIN:-}" ] || [ ! -x "$PYTHON_BIN" ]; then
    echo "ERROR: 未找到可执行的 Python 解释器（可用 AD_PYTHON=/path/to/python 指定）"
    return 1
  fi
  echo "Python:     $PYTHON_BIN"
  PYTHON_PREFIX="$("$PYTHON_BIN" -c 'import sys; print(sys.prefix)' 2>/dev/null || true)"
  if [ -n "$PYTHON_PREFIX" ] && [ -f "$PYTHON_PREFIX/pyvenv.cfg" ]; then
    echo "环境:       本地虚拟环境（venv）: $PYTHON_PREFIX"
  else
    echo "环境:       系统 Python（非 venv；建议用 uv 创建本地 .venv）"
  fi
  "$PYTHON_BIN" - <<'PY' || return 1
import sys
try:
    import fastapi, uvicorn, httpx, multipart
except Exception as exc:  # noqa: BLE001
    print(f"ERROR: 缺少运行依赖: {exc}")
    raise SystemExit(1)
print(f"sys.executable: {sys.executable}")
print(f"版本: Python {sys.version.split()[0]}, fastapi {fastapi.__version__}, uvicorn {uvicorn.__version__}")
PY
  if ! command -v npm >/dev/null || [ ! -x "${WEB_DIR}/node_modules/.bin/vite" ]; then
    echo "ERROR: 请安装 Node.js 和 npm，并在项目根目录执行 npm ci --prefix web"
    return 1
  fi
}

# ---------- 当前主机 IP（打印服务地址用） ----------
HOST_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
[ -z "$HOST_IP" ] && HOST_IP="127.0.0.1"

# 记录后台进程 PID 的文件
PIDFILE="${LOGDIR}/.dev_pids"

load_pids() {
  BACKEND_PID=""
  WEB_PID=""
  if [ -f "$PIDFILE" ]; then
    { read -r BACKEND_PID; read -r WEB_PID; } < "$PIDFILE" || true
  fi
}

stop_services() {
  local attempt
  load_pids
  # npm 通过子进程启动 Vite，停止整个前端进程组。
  if [ -n "$WEB_PID" ]; then
    kill -- "-$WEB_PID" 2>/dev/null || true
  fi
  if [ -n "$BACKEND_PID" ]; then
    kill "$BACKEND_PID" 2>/dev/null || true
  fi
  for ((attempt = 0; attempt < 50; attempt++)); do
    if ! kill -0 "$BACKEND_PID" 2>/dev/null && ! kill -0 -- "-$WEB_PID" 2>/dev/null; then
      rm -f "$PIDFILE"
      return
    fi
    sleep 0.1
  done
  echo "ERROR: 服务尚未退出，请查看 logs/ 后重试"
  return 1
}

web_port() {
  sed -nE 's/.*Local: +http:\/\/[^:]+:([0-9]+)\/.*/\1/p' "${LOGDIR}/vite.log" 2>/dev/null | tail -n 1
}

# ---------- 启动 ----------
do_start() {
  local port="" attempt
  echo "项目根目录: $ROOT"
  echo "日志目录:   $LOGDIR"
  echo ""
  echo "后台启动数据仓库 ..."
  check_env || { echo "ERROR: 本地环境检查未通过，启动中止"; exit 1; }

  stop_services || exit 1
  if [ -n "$(ss -Hltn "sport = :$HOST_PORT")" ]; then
    echo "ERROR: 后端端口 $HOST_PORT 被占用"
    exit 1
  fi

  cd "$ROOT" || exit 1
  nohup setsid env PYTHONPATH=src ARTIFACT_DEPOT_CONFIG="$CONFIG_FILE" \
    "$PYTHON_BIN" -m uvicorn artifactdepot.main:app --host 0.0.0.0 --port "$HOST_PORT" \
    > "${LOGDIR}/artifactdepot.log" 2>&1 < /dev/null &
  BACKEND_PID=$!
  nohup setsid env NO_COLOR=1 ARTIFACT_DEPOT_BACKEND="http://127.0.0.1:$HOST_PORT" \
    npm --prefix "$WEB_DIR" run dev -- --host 0.0.0.0 \
    > "${LOGDIR}/vite.log" 2>&1 < /dev/null &
  WEB_PID=$!
  printf '%s\n' "$BACKEND_PID" "$WEB_PID" > "$PIDFILE"

  for ((attempt = 0; attempt < 100; attempt++)); do
    if ! kill -0 "$BACKEND_PID" "$WEB_PID" 2>/dev/null; then
      break
    fi
    port="$(web_port)"
    if [ -n "$port" ] && curl -fsS -m 1 "http://127.0.0.1:${HOST_PORT}/health" >/dev/null 2>&1; then
      break
    fi
    sleep 0.1
  done
  if [ -z "$port" ] || [ "$attempt" -eq 100 ] || ! kill -0 "$BACKEND_PID" "$WEB_PID" 2>/dev/null; then
    stop_services
    echo "ERROR: 启动失败，请查看 logs/artifactdepot.log 和 logs/vite.log"
    exit 1
  fi

  echo ""
  echo "OK: 已后台启动。"
  echo "   查看日志:  ./dev_start_headless.sh tail"
  echo "   查看状态:  ./dev_start_headless.sh status"
  echo "   停止:      ./dev_start_headless.sh stop"
  echo "   重启:      ./dev_start_headless.sh restart"
  echo ""
  echo "   服务地址:"
  echo "     网页浏览     http://${HOST_IP}:${port}/"
  echo "     Swagger 文档 http://${HOST_IP}:${HOST_PORT}/docs"
  echo "     健康检查     http://${HOST_IP}:${HOST_PORT}/health"
  echo ""
  echo "   提示: 若写入 401，在 config/.env 或 ARTIFACT_DEPOT_ACCESS_TOKEN 中设置管理员令牌，"
  echo "         或在成员列表查用户 token 后填写"
}

# ---------- 主逻辑 ----------
CMD="${1:-start}"
case "$CMD" in
  start)
    do_start
    ;;

  stop)
    stop_services || exit 1
    echo "OK: 已停止"
    ;;

  check)
    check_env
    exit $?
    ;;

  restart)
    echo "重启数据仓库 ..."
    do_start
    ;;

  status)
    echo "服务状态："
    echo "  Python: $PYTHON_BIN"
    load_pids
    if [ -n "$BACKEND_PID" ] && kill -0 "$BACKEND_PID" 2>/dev/null; then
      echo "  OK: artifactdepot  运行中 (PID $BACKEND_PID)"
    else
      if curl -s -m 2 "http://127.0.0.1:${HOST_PORT}/health" >/dev/null 2>&1; then
        echo "  OK: artifactdepot  运行中（端口响应）"
      else
        if tail -n 3 "${LOGDIR}/artifactdepot.log" 2>/dev/null | grep -qiE "error|exception|failed"; then
          echo "  ERROR: artifactdepot  已退出（日志有错误）"
        else
          echo "  WARN: artifactdepot  未检测到 PID（可能已退出，看日志）"
        fi
      fi
    fi
    port="$(web_port)"
    if [ -n "$WEB_PID" ] && kill -0 -- "-$WEB_PID" 2>/dev/null && [ -n "$port" ]; then
      echo "  OK: Vite  运行中 http://${HOST_IP}:${port}/"
    else
      echo "  WARN: Vite  未在运行（见 logs/vite.log）"
    fi
    echo ""
    echo "   查看日志: ./dev_start_headless.sh logs"
    ;;

  logs)
    echo "日志文件（$LOGDIR）："
    ls -lht "${LOGDIR}"/*.log 2>/dev/null | awk '{print "  " $5 "  " $NF}' || echo "  （暂无日志）"
    ;;

  tail)
    echo "跟踪数据仓库日志（Ctrl+C 退出）..."
    tail -f "${LOGDIR}/artifactdepot.log" "${LOGDIR}/vite.log" 2>/dev/null || echo "  （暂无日志）"
    ;;

  *)
    echo "用法: $0 [start|check|stop|restart|status|logs|tail]"
    ;;
esac
