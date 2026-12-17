// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { toast } from '../composables/useToast'
import { browseState } from './browse'
import { currentToken } from './session'

export function downloadFile(key) {
  submitDownload('/api/objects/download', [['key', key]])
}

export function downloadDir(prefix = browseState.prefix) {
  submitDownload('/api/objects/download-bulk', [['prefix', prefix.replace(/\/+$/, '')]])
}

export function downloadSelection(keys) {
  submitDownload('/api/objects/download-selection', keys.map((key) => ['keys', key]))
}

function submitDownload(url, entries) {
  if (!browseState.bucket) {
    toast('请先选择 bucket', false)
    return
  }
  const token = currentToken()
  if (!token) {
    toast('请先填写令牌（下载需要 object:download 权限）', false)
    return
  }

  const form = document.createElement('form')
  form.method = 'post'
  form.action = url
  form.target = '_blank'
  form.rel = 'noopener noreferrer'
  form.hidden = true
  const fields = [['bucket', browseState.bucket], ['token', token], ...entries]
  for (const [name, value] of fields) {
    const input = document.createElement('input')
    input.type = 'hidden'
    input.name = name
    input.value = value
    form.appendChild(input)
  }
  document.body.appendChild(form)
  try {
    form.submit()
  } finally {
    form.remove()
  }
}
