# Copyright 2026 apyyc
# SPDX-License-Identifier: Apache-2.0

"""可选的浏览器 E2E 冒烟（默认跳过）

启用条件：
  1. 安装 Playwright 与 Chromium；
  2. 设置 ARTIFACT_DEPOT_E2E_URL 指向已启动、已构建前端的实例。

示例：
  ARTIFACT_DEPOT_E2E_URL=http://127.0.0.1:8004 .venv/bin/python -m pytest tests/test_e2e_smoke.py -q
"""
import os

import pytest

pytest.importorskip("playwright.sync_api", reason="可选 E2E：未安装 playwright")
from playwright.sync_api import expect, sync_playwright  # noqa: E402

BASE_URL = os.environ.get("ARTIFACT_DEPOT_E2E_URL", "").strip()

pytestmark = pytest.mark.skipif(
    not BASE_URL,
    reason="可选 E2E：设置 ARTIFACT_DEPOT_E2E_URL 后运行",
)


def test_vue_shell_csp_and_tabs():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, args=["--no-sandbox"])
        page = browser.new_page()
        errors = []
        page.on("console", lambda message: errors.append(message.text)
                if message.type == "error" else None)
        try:
            page.goto(BASE_URL, wait_until="networkidle")
            expect(page.locator("header h1")).to_have_text("数据仓库")
            expect(page.locator(".tabs button")).to_have_count(5)

            page.locator('button[data-t="config"]').click()
            expect(page.locator("#sec-config")).to_be_visible()
            expect(page.locator("#sec-browse")).to_be_hidden()

            page.locator('button[data-t="tokens"]').click()
            expect(page.locator("#sec-tokens")).to_be_visible()

            csp_errors = [
                text for text in errors
                if "Content Security Policy" in text or "Refused to" in text
            ]
            assert not csp_errors, csp_errors
        finally:
            browser.close()
