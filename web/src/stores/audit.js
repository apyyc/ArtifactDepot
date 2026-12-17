// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { reactive } from 'vue'

import { request } from '../api/client'
import { toast } from '../composables/useToast'
import { createSessionLoad, currentToken, settings } from './session'

export const auditState = reactive({
  bucket: '',
  key: '',
  actor: '',
  since: '',
  rows: [],
  loading: false,
  loaded: false,
})

const beginLoad = createSessionLoad(() => {
  auditState.rows = []
  auditState.loaded = false
  auditState.loading = false
  Object.assign(auditState, { bucket: '', key: '', actor: '', since: '' })
})

export async function runAudit() {
  const token = currentToken()
  if (!token) {
    toast('请输入管理员令牌', false)
    return
  }
  const query = new URLSearchParams()
  const filters = [
    ['bucket', auditState.bucket],
    ['key', auditState.key],
    ['actor', auditState.actor],
    ['since', auditState.since],
  ]
  filters.forEach(([name, value]) => {
    const text = String(value || '').trim()
    if (text) query.set(name, text)
  })
  query.set('limit', String(settings.ui.audit_page_size || 500))

  const isCurrent = beginLoad()
  auditState.loading = true
  try {
    const body = await request('/api/audit?' + query.toString(), { token })
    if (!isCurrent()) return
    const rows = Array.isArray(body && body.data) ? body.data.slice().reverse() : []
    auditState.rows = rows
    auditState.loaded = true
  } catch (error) {
    if (isCurrent()) toast(error.message || String(error), false)
  } finally {
    if (isCurrent()) auditState.loading = false
  }
}
