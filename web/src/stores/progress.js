// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { reactive } from 'vue'

export const DEFAULT_DOWNLOAD_HINT = '文件大于分片大小时自动多线程分块下载；取消会立即中止所有在途请求并丢弃未完成的部分。'

export const progressState = reactive({
  visible: false,
  title: '正在下载',
  name: '',
  percent: 0,
  statusText: '准备中…',
  hint: DEFAULT_DOWNLOAD_HINT,
  showCancelDownload: true,
  showPackageActions: false,
})

export function showProgress(patch = {}) {
  Object.assign(progressState, {
    visible: true,
    title: '正在下载',
    name: '',
    percent: 0,
    statusText: '准备中…',
    hint: DEFAULT_DOWNLOAD_HINT,
    showCancelDownload: true,
    showPackageActions: false,
  }, patch)
}

export function updateProgress(patch = {}) {
  Object.assign(progressState, patch)
}

export function hideProgress() {
  progressState.visible = false
}
