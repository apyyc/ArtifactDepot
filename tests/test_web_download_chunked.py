# Copyright 2026 apyyc
# SPDX-License-Identifier: Apache-2.0

"""网页端「单文件并行 Range 分块下载」Vue 源码静态防回归

服务端契约由 tests/test_bulk_download.py / test_permissions.py 覆盖功能面：
- GET  /api/auth/permissions → data.download = {chunk_size, chunk_concurrency, request_timeout_seconds}
- HEAD /api/objects/download?bucket=&key= → Content-Length / Accept-Ranges / Content-Disposition / ETag
- GET  /api/objects/download + Range: bytes=a-b → 206 + Content-Range: bytes a-b/total
- 全部同源请求，token 只走 Authorization 头（原生下载回退除外）

下载算法与组件交互由 web/tests 下的 Vitest 覆盖；这里保留关键契约：
- 下载配置读取、HEAD 探测、并行分块、FS Access / Blob / 原生回退、重试、取消、SHA-256 校验
- 站内下载进度（downloadProgress / dlBarFill / 取消按钮）
- 文件行下载不再把 token 拼进 href
"""
import re


def test_download_cfg_defaults_and_clamp(frontend_source):
    assert "DEFAULT_DOWNLOAD" in frontend_source
    assert "chunk_size" in frontend_source
    assert "chunk_concurrency" in frontend_source
    assert "request_timeout_seconds" in frontend_source
    assert "8 * 1024 * 1024" in frontend_source
    assert "3600" in frontend_source
    assert "pickNumber" in frontend_source
    assert "/api/auth/permissions" in frontend_source


def test_probe_and_parallel_range_chunks(frontend_source):
    assert "/api/objects/download" in frontend_source
    assert "'HEAD'" in frontend_source
    assert "405" in frontend_source and "bytes=0-0" in frontend_source
    assert "Range" in frontend_source
    assert "206" in frontend_source
    assert "Content-Range" in frontend_source
    assert "DL_MAX_RETRIES" in frontend_source
    assert "AbortController" in frontend_source
    assert "rangeIgnored" in frontend_source
    assert "Promise.all" in frontend_source
    assert "position: index * chunkSize" in frontend_source
    assert "task.parts.push(buffer)" in frontend_source
    assert "nextWrite" in frontend_source


def test_fs_access_blob_and_native_fallbacks(frontend_source):
    assert "window.showSaveFilePicker" in frontend_source
    assert "suggestedName" in frontend_source
    assert "createWritable" in frontend_source
    assert "writable.close()" in frontend_source
    assert "dlDropWritable" in frontend_source
    assert "DL_BLOB_LIMIT" in frontend_source
    assert "1024 * 1024 * 1024" in frontend_source
    assert "saveBlob" in frontend_source
    assert "nativeDownload" in frontend_source
    assert "&token=" in frontend_source


def test_cancel_progress_and_integrity(frontend_source):
    assert "cancelDownload" in frontend_source
    assert "task.wake" in frontend_source
    assert "clearInterval" in frontend_source
    assert "dlTask = null" in frontend_source
    assert "dlBarFill" in frontend_source
    assert "speed" in frontend_source
    assert "SHA-256" in frontend_source
    assert "crypto.subtle" in frontend_source
    assert "{64}" in frontend_source
    assert "hashSkipped" in frontend_source


def test_download_progress_and_css(frontend_source, frontend_css):
    assert 'id="downloadProgress"' in frontend_source
    assert 'id="dlBar"' in frontend_source and 'id="dlBarFill"' in frontend_source
    assert 'id="dlStat"' in frontend_source
    assert 'id="dlName"' in frontend_source
    assert 'id="dlCancelBtn"' in frontend_source
    assert 'role="progressbar"' in frontend_source
    assert ".dl-bar" in frontend_css
    assert re.search(r"\.dl-bar\s*>\s*span", frontend_css)
    assert ".dl-stat" in frontend_css
    assert ".dl-name" in frontend_css


def test_no_third_party_or_cdn(frontend_source, frontend_html):
    assert "https://" not in frontend_source and "http://" not in frontend_source
    assert "cdn." not in frontend_source.lower()
    assert "https://" not in frontend_html and "http://" not in frontend_html


def test_html_has_no_inline_event_handlers(frontend_html):
    assert not re.search(r"\son[a-z]+\s*=", frontend_html)
    assert "onclick=" not in frontend_html
    assert "javascript:void(0)" not in frontend_html
    assert "<script>" not in frontend_html
    assert "<style>" not in frontend_html
