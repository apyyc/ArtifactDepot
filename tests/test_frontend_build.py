# Copyright 2026 apyyc
# SPDX-License-Identifier: Apache-2.0

"""Vue 前端工程与构建产物完整性测试

默认测试不依赖 Node：只检查工程文件和多阶段镜像配置。
本机执行过 `scripts/build_web.sh`（或启动构建过前端）后，额外校验构建产物。
"""
import json
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
DIST = ROOT / "src" / "artifactdepot" / "resources" / "static" / "ui"


def test_web_project_files_exist():
    pkg_path = WEB / "package.json"
    assert pkg_path.is_file()
    pkg = json.loads(pkg_path.read_text(encoding="utf-8"))
    assert pkg["scripts"]["build"] == "vite build"
    assert pkg["scripts"]["test"] == "vitest run"
    assert "vue" in pkg["dependencies"]
    assert (WEB / "package-lock.json").is_file()
    assert (WEB / "vite.config.js").is_file()
    assert (WEB / "index.html").is_file()
    assert (WEB / "src" / "App.vue").is_file()
    assert (ROOT / "scripts" / "build_web.sh").is_file()


def test_vite_config_production_base_and_csp_safe_build():
    config = (WEB / "vite.config.js").read_text(encoding="utf-8")
    assert "'/static/ui/'" in config
    assert "sourcemap: false" in config
    assert "polyfill: false" in config


def test_dockerfile_builds_web_in_multistage():
    dockerfile = (ROOT / "Dockerfile").read_text(encoding="utf-8")
    assert "AS web-build" in dockerfile
    assert "npm ci" in dockerfile
    assert "npm run build" in dockerfile
    assert "COPY --from=web-build /web/dist/" in dockerfile


def test_build_image_requires_web_context():
    conf = (ROOT / "build_image.conf").read_text(encoding="utf-8")
    assert "src docker web" in conf


@pytest.mark.skipif(not (DIST / "index.html").is_file(),
                    reason="未生成前端产物；先运行 scripts/build_web.sh")
def test_built_index_is_csp_compatible():
    html = (DIST / "index.html").read_text(encoding="utf-8")
    assert '<div id="app"></div>' in html
    assert "/static/ui/assets/" in html
    assert "<style>" not in html
    assert "javascript:void(0)" not in html
    # 不允许没有 src 的内联 <script>
    assert not re.search(r"<script(?![^>]*\bsrc=)[^>]*>", html), "构建入口包含内联脚本"
    # 不允许内联事件处理器
    assert not re.search(r"\son[a-z]+\s*=", html), "构建入口包含内联事件处理器"
    assert "unsafe-eval" not in html


@pytest.mark.skipif(not (DIST / "index.html").is_file(),
                    reason="未生成前端产物；先运行 scripts/build_web.sh")
def test_built_assets_exist():
    html = (DIST / "index.html").read_text(encoding="utf-8")
    refs = re.findall(r'(?:src|href)="(/static/ui/[^"]+)"', html)
    assert refs
    for ref in refs:
        rel = ref.removeprefix("/static/ui/")
        assert (DIST / rel).is_file(), f"构建入口引用了不存在的资源: {ref}"
