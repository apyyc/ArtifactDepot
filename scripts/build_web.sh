#!/usr/bin/env bash
# Copyright 2026 apyyc
# SPDX-License-Identifier: Apache-2.0

# ============================================================
# 构建 Vue 前端并把产物同步到 Python 包内
#
# 产物目录：src/artifactdepot/resources/static/ui/
#   - 该目录不进入 git；本地源码运行前需要执行本脚本
#   - Docker 构建由 Dockerfile 的 node 阶段独立完成，不依赖本脚本
#
# 用法：
#   ./scripts/build_web.sh                 # node_modules 缺失时自动 npm ci
#   ./scripts/build_web.sh --clean-install # 强制 npm ci 后构建
# ============================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
WEB_DIR="$ROOT/web"
DEST_DIR="$ROOT/src/artifactdepot/resources/static/ui"

CLEAN_INSTALL=false
for arg in "$@"; do
  case "$arg" in
    --clean-install) CLEAN_INSTALL=true ;;
    -h|--help)
      sed -n '2,20p' "${BASH_SOURCE[0]}"
      exit 0
      ;;
    *) echo "ERROR: 未知参数: $arg" >&2; exit 2 ;;
  esac
done

command -v node >/dev/null 2>&1 || { echo "ERROR: 未找到 node（需要 Node.js 20.19+ / 22.12+）" >&2; exit 1; }
command -v npm >/dev/null 2>&1 || { echo "ERROR: 未找到 npm" >&2; exit 1; }
[ -f "$WEB_DIR/package-lock.json" ] || { echo "ERROR: 缺少 web/package-lock.json" >&2; exit 1; }

cd "$WEB_DIR"
if [ "$CLEAN_INSTALL" = true ] || [ ! -d node_modules ]; then
  echo "安装前端依赖（npm ci）..."
  npm ci --no-audit --no-fund
fi

echo "构建前端（vite build）..."
npm run build

[ -f "$WEB_DIR/dist/index.html" ] || { echo "ERROR: 构建后缺少 web/dist/index.html" >&2; exit 1; }

rm -rf "$DEST_DIR"
mkdir -p "$DEST_DIR"
cp -a "$WEB_DIR/dist/." "$DEST_DIR/"

echo "前端产物已同步: ${DEST_DIR#$ROOT/}"
