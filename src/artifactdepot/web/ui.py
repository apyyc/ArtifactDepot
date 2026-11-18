# Copyright 2026 apyyc
# SPDX-License-Identifier: Apache-2.0

"""网页 UI：由 Vue 3 + Vite 构建产物提供"""
from pathlib import Path

from fastapi import APIRouter
from fastapi.responses import HTMLResponse

from artifactdepot.config import get_config

router = APIRouter(tags=["Web"])

_UI_INDEX = (Path(__file__).resolve().parent.parent /
             "resources" / "static" / "ui" / "index.html")


@router.get("/", response_class=HTMLResponse)
async def index():
    if not get_config().get("ui_enabled", True):
        return HTMLResponse("<h3>Web UI 已禁用（config.ui_enabled=false）</h3>", status_code=403)
    if not _UI_INDEX.is_file():
        return HTMLResponse(
            "<h3>前端构建产物缺失：请运行 scripts/build_web.sh，或使用 Docker 构建镜像。</h3>",
            status_code=503,
        )
    response = HTMLResponse(_UI_INDEX.read_text(encoding="utf-8"))
    response.headers["Cache-Control"] = "no-cache"
    return response
