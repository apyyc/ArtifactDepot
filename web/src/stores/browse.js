// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { reactive } from 'vue'

import { request } from '../api/client'
import { toast } from '../composables/useToast'
import { currentToken, settings } from './session'

export const browseState = reactive({
  bucket: '',
  prefix: '',
  limit: settings.ui.file_page_size || 200,
  offset: 0,
  items: [],
  total: 0,
  truncated: false,
  loading: false,
  buckets: [],
})

export async function loadBuckets() {
  try {
    const body = await request('/api/buckets')
    browseState.buckets = Array.isArray(body && body.data) ? body.data : []
  } catch (error) {
    toast(error.message || String(error), false)
  }
}

export async function loadPage() {
  if (!browseState.bucket || browseState.loading) return
  browseState.loading = true
  const query = new URLSearchParams({
    bucket: browseState.bucket,
    prefix: browseState.prefix,
    limit: String(browseState.limit),
    offset: String(browseState.offset),
  })
  try {
    const body = await request('/api/objects/list?' + query.toString())
    const data = (body && body.data) || {}
    browseState.items = browseState.items.concat(Array.isArray(data.items) ? data.items : [])
    browseState.total = Number(data.total) || browseState.items.length
    browseState.truncated = !!data.truncated
    browseState.offset = browseState.items.length
  } catch (error) {
    toast(error.message || String(error), false)
  } finally {
    browseState.loading = false
  }
}

export async function refresh() {
  browseState.offset = 0
  browseState.items = []
  browseState.total = 0
  browseState.truncated = false
  await loadPage()
}

export async function openBucket(name) {
  const bucket = String(name || '').trim()
  if (!bucket) {
    toast('请输入 bucket', false)
    return
  }
  browseState.bucket = bucket
  browseState.prefix = ''
  await refresh()
  await loadBuckets()
}

export function enterDir(key) {
  browseState.prefix = String(key || '').replace(/\/$/, '')
  refresh()
}

export function goUp() {
  const parts = browseState.prefix.split('/').filter(Boolean)
  parts.pop()
  browseState.prefix = parts.join('/')
  refresh()
}

export async function loadMore() {
  await loadPage()
}

export async function deleteObject(key) {
  const token = currentToken()
  if (!token) throw new Error('请先填写令牌')
  const query = new URLSearchParams({ bucket: browseState.bucket, key })
  await request('/api/objects?' + query.toString(), { method: 'DELETE', token })
}
