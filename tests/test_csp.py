# Copyright 2026 apyyc
# SPDX-License-Identifier: Apache-2.0

"""CSP 与 Vue 构建入口回归测试

- 构建入口不得有内联 <script>/<style>/on* 事件处理器
- 应用页 CSP 严格（script-src 'self'，无 unsafe-inline）
- 构建资源可访问且带长缓存；旧版 /static/app.js|css 已移除
- /docs、/redoc 单独放行 unsafe-inline
"""
import json
import re
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
ADMIN = "test-admin-token-0123456789"


@pytest.fixture()
def client(tmp_path, monkeypatch):
    depot = tmp_path / "depot"
    depot.mkdir()
    cfg = tmp_path / "cfg.json"
    cfg.write_text(json.dumps({
        "depot_dir": str(depot), "meta_dir": "",
        "ui_enabled": True,
    }), encoding="utf-8")
    monkeypatch.setenv("ARTIFACT_DEPOT_ACCESS_TOKEN", ADMIN)
    monkeypatch.setenv("ARTIFACT_DEPOT_CONFIG", str(cfg))
    import artifactdepot.config as config
    config._CONFIG = None
    from artifactdepot.main import app
    from starlette.testclient import TestClient
    with TestClient(app) as c:
        yield c
    config._CONFIG = None


def test_vite_template_has_no_inline_script_style_or_handlers(frontend_html):
    assert "<style>" not in frontend_html
    assert not re.search(r"<script(?![^>]*\bsrc=)[^>]*>", frontend_html)
    assert 'src="/src/main.js"' in frontend_html
    assert not re.search(r"\son[a-z]+\s*=", frontend_html)
    assert "javascript:void(0)" not in frontend_html


def test_built_index_has_no_inline_script_or_handlers(built_index):
    assert "<style>" not in built_index
    assert not re.search(r"<script(?![^>]*\bsrc=)[^>]*>", built_index)
    assert "/static/ui/assets/" in built_index
    assert not re.search(r"\son[a-z]+\s*=", built_index)
    assert "javascript:void(0)" not in built_index


def test_app_csp_strict_and_assets_served(client, built_index):
    response = client.get("/")
    assert response.status_code == 200
    csp = response.headers.get("content-security-policy", "")
    assert "script-src 'self'" in csp
    assert "script-src 'self' 'unsafe-inline'" not in csp
    assert response.headers.get("cache-control") == "no-cache"

    refs = re.findall(r'(?:src|href)="(/static/ui/[^"]+)"', response.text)
    assert refs
    for ref in refs:
        asset = client.get(ref)
        assert asset.status_code == 200, ref
        assert asset.headers.get("cache-control") == "public, max-age=31536000, immutable"
        if ref.endswith(".js"):
            assert "javascript" in asset.headers.get("content-type", "")
        if ref.endswith(".css"):
            assert "css" in asset.headers.get("content-type", "")

    # 旧版静态入口已移除
    assert client.get("/static/app.js").status_code == 404
    assert client.get("/static/app.css").status_code == 404


def test_docs_csp_relaxed(client):
    for url in ("/docs", "/redoc"):
        response = client.get(url)
        assert response.status_code == 200
        assert "'unsafe-inline'" in response.headers.get("content-security-policy", "")
