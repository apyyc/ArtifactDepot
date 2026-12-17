// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { reactive } from 'vue'

import { request } from '../api/client'
import { confirmDialog } from '../composables/useConfirm'
import { toast } from '../composables/useToast'
import { fmtDuration } from '../utils/format'
import { createSessionLoad, currentToken } from './session'

export const linksState = reactive({
  items: [],
  loading: false,
  loaded: false,
})

const beginLoad = createSessionLoad(() => {
  linksState.items = []
  linksState.loaded = false
  linksState.loading = false
})

export function linkModeText(link) {
  if (link.mode === 'count') return '次数 ' + link.max_uses
  if (link.mode === 'time') {
    const createdSeconds = Date.parse(link.created_at || '') / 1000
    const seconds = link.expires && !Number.isNaN(createdSeconds)
      ? link.expires - createdSeconds
      : null
    return seconds != null ? '时效 ' + fmtDuration(seconds) : '时效'
  }
  return '永久'
}

export function linkRemainingText(link) {
  return link.mode === 'count' ? (link.remaining || 0) + ' 次' : '—'
}

export function linkStatusText(link) {
  if (link.revoked) return '已作废'
  if (link.mode === 'count' && (link.remaining || 0) <= 0) return '已用完'
  return '有效'
}

export function linkStatusStyle(link) {
  if (link.revoked) return 'color:#f56c6c;'
  if (link.mode === 'count' && (link.remaining || 0) <= 0) return 'color:#909399;'
  return 'color:#67c23a;'
}

export function linkCanRevoke(link) {
  if (link.revoked) return false
  if (link.mode === 'count' && (link.remaining || 0) <= 0) return false
  return true
}

export function linkKeyText(link) {
  return link.bucket + '/' + link.key + (link.kind === 'dir' ? '/' : '')
}

const PACKAGE_STATES = {
  ready: '包就绪',
  queued: '打包排队',
  scanning: '扫描中',
  packaging: '打包中',
  running: '打包中',
  failed: '打包失败',
  cancelled: '打包已取消',
  missing: '未打包',
  invalid: '已失效',
}

export function packageStateLabel(state) {
  return PACKAGE_STATES[state] || state || ''
}

export async function loadLinks() {
  const token = currentToken()
  if (!token) {
    toast('请输入令牌', false)
    return
  }
  const isCurrent = beginLoad()
  linksState.loading = true
  try {
    const body = await request('/api/objects/signed-links', { token })
    if (!isCurrent()) return
    const rows = Array.isArray(body && body.data) ? body.data.slice() : []
    rows.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
    linksState.items = rows
    linksState.loaded = true
  } catch (error) {
    if (isCurrent()) toast(error.message || String(error), false)
  } finally {
    if (isCurrent()) linksState.loading = false
  }
}

export async function revokeLink(id) {
  const token = currentToken()
  if (!token) {
    toast('请输入令牌', false)
    return
  }
  const ok = await confirmDialog('确定作废该链接？作废后立即失效')
  if (!ok) return
  try {
    await request('/api/objects/signed-links/' + encodeURIComponent(id) + '/revoke', {
      method: 'POST',
      token,
    })
    toast('已作废')
    await loadLinks()
  } catch (error) {
    toast(error.message || String(error), false)
  }
}
