// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { computed, reactive, ref, watch } from 'vue'

import { fetchIdentity, request } from '../api/client'

/** 页面内存中的令牌；五个标签页共享，不写 localStorage。 */
export const token = ref('')

/** /api/auth/check 返回的当前身份（无效时为 null）。 */
export const identity = ref(null)

/** /api/auth/permissions 的完整数据（权限目录、角色预设、上传/下载/界面参数）。 */
export const publicCatalog = ref(null)

const DEFAULT_UPLOAD = {
  chunk_size: 8 * 1024 * 1024,
  chunk_concurrency: 4,
  file_concurrency: 3,
  request_timeout_seconds: 86400,
}
const DEFAULT_UI = {
  file_page_size: 200,
  audit_page_size: 500,
}
const DEFAULT_PACKAGE = {
  allow_directory: false,
  enabled: false,
  supported: false,
}

export const settings = reactive({
  upload: { ...DEFAULT_UPLOAD },
  ui: { ...DEFAULT_UI },
  package: { ...DEFAULT_PACKAGE },
  token: { min_length: 5, max_length: 30 },
})

export function pickNumber(value, fallback, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

export function applyUploadSettings(upload = {}) {
  settings.upload.chunk_size = pickNumber(upload.chunk_size, DEFAULT_UPLOAD.chunk_size,
    1, 64 * 1024 * 1024)
  settings.upload.chunk_concurrency = pickNumber(upload.chunk_concurrency,
    DEFAULT_UPLOAD.chunk_concurrency, 1, 16)
  settings.upload.file_concurrency = pickNumber(upload.file_concurrency,
    DEFAULT_UPLOAD.file_concurrency, 1, 10)
  settings.upload.request_timeout_seconds = pickNumber(upload.request_timeout_seconds,
    DEFAULT_UPLOAD.request_timeout_seconds, 60, 7 * 24 * 3600)
}

export function applyPublicSettings(data = {}) {
  applyUploadSettings(data.upload || {})

  const ui = data.ui || {}
  settings.ui.file_page_size = pickNumber(ui.file_page_size, DEFAULT_UI.file_page_size, 10, 1000)
  settings.ui.audit_page_size = pickNumber(ui.audit_page_size, DEFAULT_UI.audit_page_size, 10, 5000)

  const pkg = data.package
  if (pkg && typeof pkg === 'object') {
    settings.package = { supported: true, ...pkg }
  } else {
    settings.package = { ...DEFAULT_PACKAGE }
  }

  if (data.token && typeof data.token === 'object') {
    settings.token.min_length = Number(data.token.min_length) || 5
    settings.token.max_length = Number(data.token.max_length) || 30
  }
}

export function setToken(value) {
  token.value = value == null ? '' : String(value)
}

export function currentToken() {
  return token.value.trim()
}

export const authMessage = ref('')
export const checking = ref(false)

// 切换令牌或发起下一次查询后，旧请求不能再写回结果。
export function createSessionLoad(reset) {
  let latest = 0
  watch(currentToken, () => {
    latest++
    reset?.()
  }, { flush: 'sync' })
  return () => {
    const id = ++latest
    return () => id === latest
  }
}

const beginValidation = createSessionLoad(() => {
  checking.value = false
  identity.value = null
  authMessage.value = ''
})

export async function refreshIdentity() {
  const token = currentToken()
  if (!token) return null
  const isCurrent = beginValidation()
  identity.value = null
  checking.value = true
  authMessage.value = '正在校验令牌…'
  try {
    const actor = await fetchIdentity(token)
    if (!isCurrent()) return null
    identity.value = actor
    authMessage.value = actor ? '' : '令牌无效、已过期或已禁用'
    return identity.value
  } catch {
    if (isCurrent()) {
      authMessage.value = '令牌校验失败，请重试'
    }
    return null
  } finally {
    if (isCurrent()) checking.value = false
  }
}

export function can(scope) {
  const actor = identity.value
  if (!actor) return false
  const scopes = actor.scopes || []
  return actor.is_admin || scopes.includes('*') || scopes.includes('admin:*') || scopes.includes(scope)
}

export const canUpload = computed(() => can('bucket:list') && (can('object:upload') || can('upload:initiate')))

export async function loadPublicSettings() {
  const body = await request('/api/auth/permissions')
  const data = (body && body.data) || {}
  publicCatalog.value = data
  applyPublicSettings(data)
  return data
}

export const DEFAULT_SETTINGS = {
  upload: DEFAULT_UPLOAD,
  ui: DEFAULT_UI,
  package: DEFAULT_PACKAGE,
}
