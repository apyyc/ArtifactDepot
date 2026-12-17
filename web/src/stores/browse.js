// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { computed, reactive, watch } from 'vue'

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
  bucketStatus: 'idle',
  bucketError: '',
  prefixes: {},
  scopes: [],
})

let bucketsRequest = null
let pageRequest = null

export const allowedPrefixes = computed(() => {
  const prefixes = browseState.prefixes[browseState.bucket]
  return Array.isArray(prefixes) ? prefixes : []
})
export const canGoUp = computed(() => !!browseState.prefix && allowsPrefix(parentPrefix()))

watch(currentToken, () => {
  bucketsRequest = null
  browseState.bucketStatus = 'idle'
  browseState.bucketError = ''
  clearBuckets()
}, { flush: 'sync' })

export async function loadBuckets() {
  const token = currentToken()
  if (!token || browseState.bucketStatus === 'loading') return false
  const pending = bucketsRequest = {}
  browseState.bucketStatus = 'loading'
  browseState.bucketError = ''
  clearBuckets()
  try {
    const options = { token, timeoutMs: 10000 }
    const [body, auth] = await Promise.all([
      request('/api/buckets', options),
      request('/api/auth/check', options),
    ])
    if (bucketsRequest !== pending) return false
    if (!auth?.data?.valid) throw new Error('令牌无效或已失效，请检查后重试。')
    browseState.buckets = Array.isArray(body && body.data) ? body.data : []
    browseState.scopes = auth.data.scopes || []
    browseState.prefixes = auth.data.allow_prefixes || {}
    browseState.bucketStatus = 'ready'
    return true
  } catch (error) {
    if (bucketsRequest !== pending) return false
    browseState.bucketStatus = 'error'
    browseState.bucketError = error.status === 401
      ? '令牌无效或已失效，请检查后重试。'
      : (error.message || '无法列出 Bucket，请重试。')
    return false
  }
}

export async function loadPage() {
  const token = currentToken()
  if (!token || !browseState.bucket || browseState.loading) return
  const pending = pageRequest = {}
  browseState.loading = true
  const query = new URLSearchParams({
    bucket: browseState.bucket,
    prefix: browseState.prefix,
    limit: String(browseState.limit),
    offset: String(browseState.offset),
  })
  try {
    const body = await request('/api/objects/list?' + query.toString(), { token })
    if (pageRequest !== pending) return
    const data = (body && body.data) || {}
    browseState.items = browseState.items.concat(Array.isArray(data.items) ? data.items : [])
    browseState.total = Number(data.total) || browseState.items.length
    browseState.truncated = !!data.truncated
    browseState.offset = browseState.items.length
  } catch (error) {
    if (pageRequest === pending) toast(error.message || String(error), false)
  } finally {
    if (pageRequest === pending) browseState.loading = false
  }
}

function clearBuckets() {
  browseState.buckets = []
  browseState.scopes = []
  browseState.prefixes = {}
  browseState.bucket = ''
  browseState.prefix = ''
  clearPage()
}

function clearPage() {
  pageRequest = null
  browseState.loading = false
  browseState.offset = 0
  browseState.items = []
  browseState.total = 0
  browseState.truncated = false
}

export async function refresh() {
  clearPage()
  await loadPage()
}

export async function openBucket(bucket) {
  if (!browseState.buckets.includes(bucket)) return
  browseState.bucket = bucket
  browseState.prefix = allowedPrefixes.value[0] || ''
  await refresh()
}

function allowsPrefix(prefix) {
  const roots = allowedPrefixes.value
  return roots.length === 0 || roots.some((root) => prefix === root || prefix.startsWith(root + '/'))
}

function parentPrefix() {
  return browseState.prefix.split('/').slice(0, -1).join('/')
}

export function enterDir(key) {
  const prefix = String(key || '').replace(/\/$/, '')
  if (!browseState.bucket || !allowsPrefix(prefix)) return
  browseState.prefix = prefix
  return refresh()
}

export function goUp() {
  if (canGoUp.value) return enterDir(parentPrefix())
}

export async function loadMore() {
  await loadPage()
}

export async function deleteObject(key, {
  bucket = browseState.bucket, token = currentToken(), literalKey = false,
} = {}) {
  if (!token) throw new Error('请先填写令牌')
  const query = new URLSearchParams({ bucket, key })
  if (literalKey) query.set('literal_key', 'true')
  await request('/api/objects?' + query.toString(), { method: 'DELETE', token })
}
