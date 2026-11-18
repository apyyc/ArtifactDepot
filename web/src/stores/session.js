// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { reactive, ref } from 'vue'

import { checkToken, request } from '../api/client'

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
const DEFAULT_DOWNLOAD = {
  chunk_size: 8 * 1024 * 1024,
  chunk_concurrency: 4,
  request_timeout_seconds: 3600,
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
  download: { ...DEFAULT_DOWNLOAD },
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

  const download = data.download || {}
  settings.download.chunk_size = pickNumber(download.chunk_size, DEFAULT_DOWNLOAD.chunk_size,
    64 * 1024, 64 * 1024 * 1024)
  settings.download.chunk_concurrency = pickNumber(download.chunk_concurrency,
    DEFAULT_DOWNLOAD.chunk_concurrency, 1, 16)
  settings.download.request_timeout_seconds = pickNumber(download.request_timeout_seconds,
    DEFAULT_DOWNLOAD.request_timeout_seconds, 60, 7 * 24 * 3600)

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

export async function refreshIdentity() {
  identity.value = await checkToken(currentToken())
  return identity.value
}

export async function loadPublicSettings() {
  const body = await request('/api/auth/permissions')
  const data = (body && body.data) || {}
  publicCatalog.value = data
  applyPublicSettings(data)
  return data
}

export const DEFAULT_SETTINGS = {
  upload: DEFAULT_UPLOAD,
  download: DEFAULT_DOWNLOAD,
  ui: DEFAULT_UI,
  package: DEFAULT_PACKAGE,
}
