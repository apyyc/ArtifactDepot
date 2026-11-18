# Copyright 2026 apyyc
# SPDX-License-Identifier: Apache-2.0

"""网页上传断点续传的 Vue 源码静态防回归

交互与队列行为由 web/tests 下的 Vitest 覆盖；这里保留关键契约：
- 暂停/继续按任务行独立生效，没有全局暂停按钮
- initiate 携带 bucket/key/size/resume/upload_id；失败保留服务端会话
- 刷新页面后能列出当前令牌的未完成会话，可取消或重新选择文件续传
- 令牌门槛与任务行/未完成列表样式仍在
"""
import re


def test_pause_resume_buttons_are_per_task(frontend_source):
    assert "pauseUpload" in frontend_source
    assert "resumeUpload" in frontend_source
    assert "upIsChunked" in frontend_source
    assert "UploadQueue" in frontend_source
    assert 'id="upPause"' not in frontend_source
    assert 'id="upResume"' not in frontend_source


def test_queue_actions_and_labels(frontend_source):
    assert "retryUpload" in frontend_source
    assert "cancelUpload" in frontend_source
    assert "失败（可续传）" in frontend_source
    assert "已暂停" in frontend_source
    assert "resumable" in frontend_source
    assert "retryable" in frontend_source


def test_initiate_and_resume_contract(frontend_source):
    assert "/api/objects/initiate" in frontend_source
    assert "/api/objects/chunk" in frontend_source
    assert "/api/objects/complete" in frontend_source
    assert "/api/objects/abort" in frontend_source
    assert "form.append('resume', 'true')" in frontend_source
    assert "form.append('upload_id', uploadId)" in frontend_source
    assert "form.append('size', String(file.size))" in frontend_source
    assert "UP_RESUME_STORE" in frontend_source
    assert "artifactdepot.uploadResume" in frontend_source
    assert "localStorage" in frontend_source
    assert "lastModified" in frontend_source
    assert "tokenSig" in frontend_source


def test_failure_keeps_session_and_pause_boundary(frontend_source):
    assert "resumable: true" in frontend_source
    assert "合并失败" in frontend_source
    assert "upWaitResume" in frontend_source
    assert "pauseWaiters" in frontend_source
    assert "if (!item.uploaded.has(index)) pending.push(index)" in frontend_source
    assert "uploaded: new Set()" in frontend_source


def test_pending_uploads_and_resume(frontend_source):
    assert "/api/objects/uploads" in frontend_source
    assert "refreshPendingUploads" in frontend_source
    assert "PendingUploads" in frontend_source
    assert "未完成的上传（当前令牌）" in frontend_source
    assert "resumePendingWithFile" in frontend_source
    assert "cancelPendingUpload" in frontend_source
    assert "upResumeDropByUploadId" in frontend_source


def test_token_gate_and_styles(frontend_source, frontend_css):
    assert 'id="upTokenHint"' in frontend_source
    assert ":disabled=\"!hasToken\"" in frontend_source
    assert "hasToken" in frontend_source
    assert "#upFile:disabled" in frontend_css
    assert ".up-item .st.paused" in frontend_css
    assert ".up-item.pending" in frontend_css
    assert ".up-item .up-act" in frontend_css


def test_help_text_is_concise_and_has_no_platform_info(frontend_source):
    assert "页面刷新" in frontend_source
    assert "重新选择同一文件" in frontend_source
    assert "协作平台" not in frontend_source
    assert not re.search(r"\son[a-z]+\s*=", frontend_source)
