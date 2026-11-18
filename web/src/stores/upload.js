// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { reactive, ref } from 'vue'

import { checkToken, request } from '../api/client'
import { confirmDialog } from '../composables/useConfirm'
import { toast } from '../composables/useToast'
import { fmtSize } from '../utils/format'
import { browseState, refresh as refreshBrowse } from './browse'
import { applyUploadSettings, currentToken, settings } from './session'

export const upItems = reactive([])
export const upInFlight = ref(0)
export const uploadSource = ref('')
export const uploadNote = ref('')
export const fileConcurrency = ref(settings.upload.file_concurrency || 3)
export const pendingUploads = reactive([])

let upSeq = 0
let pendingTimer = null
let pendingPollTimer = null
let pendingSeq = 0

const PENDING_ACTIVE_SECONDS = 15
const UP_RESUME_STORE = 'artifactdepot.uploadResume.v1'

function upResumeKey(bucket, key) {
  return bucket + '|' + key
}

function upResumeMap() {
  try {
    const raw = window.localStorage.getItem(UP_RESUME_STORE)
    const map = raw ? JSON.parse(raw) : null
    return map && typeof map === 'object' ? map : {}
  } catch {
    return {}
  }
}

function upResumeGet(bucket, key) {
  const record = upResumeMap()[upResumeKey(bucket, key)]
  return record && typeof record === 'object' ? record : null
}

function upResumePut(bucket, key, record) {
  try {
    const map = upResumeMap()
    map[upResumeKey(bucket, key)] = record
    window.localStorage.setItem(UP_RESUME_STORE, JSON.stringify(map))
  } catch {
    // 隐私模式/存储禁用：不影响上传，只是不能跨页面刷新续传
  }
}

function upResumeDel(bucket, key) {
  try {
    const map = upResumeMap()
    delete map[upResumeKey(bucket, key)]
    window.localStorage.setItem(UP_RESUME_STORE, JSON.stringify(map))
  } catch {
    // 忽略
  }
}

function upResumeDropByUploadId(uploadId) {
  if (!uploadId) return
  try {
    const map = upResumeMap()
    let changed = false
    Object.keys(map).forEach((key) => {
      const record = map[key]
      if (record && record.upload_id === uploadId) {
        delete map[key]
        changed = true
      }
    })
    if (changed) window.localStorage.setItem(UP_RESUME_STORE, JSON.stringify(map))
  } catch {
    // 忽略
  }
}

function upResumeFindByUploadId(uploadId) {
  if (!uploadId) return null
  const map = upResumeMap()
  const key = Object.keys(map).find((entry) => map[entry] && map[entry].upload_id === uploadId)
  return key ? { key, rec: map[key] } : null
}

function makeUploadItem(file) {
  return {
    uid: ++upSeq,
    file,
    pct: 0,
    loaded: 0,
    phase: 'queued',
    reason: '',
    resumable: false,
    retryable: false,
    upload_id: '',
    chunk_size: 0,
    uploaded: new Set(),
    paused: false,
    pauseWaiters: [],
    chunked: false,
    forcedChunked: false,
    pinned: false,
    canceled: false,
    bucket: '',
    key: '',
    xhr: null,
    starting: false,
    tokenSig: '',
  }
}

function uploadTargetKey(file) {
  if (!browseState.bucket) return ''
  return browseState.prefix ? browseState.prefix + '/' + file.name : file.name
}

function upChunkBytes(item, index) {
  const start = index * item.chunk_size
  const end = Math.min(item.file.size, start + item.chunk_size)
  return Math.max(0, end - start)
}

function upWaitResume(item) {
  if (!item || !item.paused) return Promise.resolve()
  return new Promise((resolve) => {
    item.pauseWaiters.push(resolve)
  })
}

function upWakePauseWaiters(item) {
  if (!item) return
  const waiters = item.pauseWaiters
  item.pauseWaiters = []
  waiters.forEach((resolve) => resolve())
}

function findUpItem(uid) {
  return upItems.find((item) => String(item.uid) === String(uid)) || null
}

export function upIsChunked(item) {
  return !!item && (!!item.chunked || item.file.size > settings.upload.chunk_size)
}

function uploadTimeoutMs() {
  const seconds = Number(settings.upload.request_timeout_seconds) || 86400
  return Math.max(1000, seconds * 1000)
}

export function upItemLabel(item) {
  if (item.phase === 'done') return '成功'
  if (item.phase === 'failed') {
    return item.resumable
      ? '失败（可续传）' + (item.reason ? '：' + item.reason : '')
      : '失败：' + (item.reason || '未知错误')
  }
  if (item.phase === 'queued') return item.paused ? '排队中（已暂停）' : '排队中'
  if (item.paused) return '已暂停 ' + fmtSize(item.loaded) + ' / ' + fmtSize(item.file.size)
  return '上传中 ' + fmtSize(item.loaded) + ' / ' + fmtSize(item.file.size)
}

export function enqueueFiles(fileList) {
  if (!currentToken()) {
    toast('请先填写令牌，再选择文件', false)
    return 0
  }
  const files = Array.from(fileList || [])
  if (!files.length) return 0
  files.forEach((file) => upItems.push(makeUploadItem(file)))
  processQueue()
  return files.length
}

export async function processQueue() {
  const max = Number(fileConcurrency.value) || settings.upload.file_concurrency || 3
  while (upInFlight.value < max) {
    const token = currentToken()
    if (!token) break
    const item = upItems.find((entry) => entry.phase === 'queued' && !entry.paused && !entry.starting)
    if (!item) break

    item.starting = true
    const actor = await checkToken(token)
    item.starting = false
    if (!actor) {
      item.phase = 'failed'
      item.retryable = true
      item.resumable = false
      item.reason = 'token 无效'
      toast('token 无效，跳过 ' + item.file.name, false)
      continue
    }
    if (item.paused || item.canceled || item.phase !== 'queued') continue

    upInFlight.value += 1
    item.phase = 'running'
    item.reason = ''
    item.chunked = item.forcedChunked || item.file.size > settings.upload.chunk_size
    if (!item.pinned) {
      item.bucket = browseState.bucket || ''
      item.key = uploadTargetKey(item.file)
    }
    const runner = item.chunked ? uploadOneChunked(item, token) : uploadOne(item, token)
    runner.then((result) => {
      upInFlight.value -= 1
      const res = result || {}
      if (res.ok) {
        item.phase = 'done'
        item.pct = 100
        item.loaded = item.file.size
        item.reason = ''
        item.upload_id = ''
        item.uploaded = new Set()
        refreshBrowse()
      } else {
        item.phase = 'failed'
        item.retryable = true
        item.resumable = !!res.resumable
        item.reason = res.reason || '上传失败'
      }
      refreshPendingUploads()
      processQueue()
    }).catch((error) => {
      upInFlight.value -= 1
      item.phase = 'failed'
      item.retryable = true
      item.resumable = !!item.upload_id
      item.reason = error && error.message ? error.message : String(error)
      refreshPendingUploads()
      processQueue()
    })
  }
}

function uploadOne(item, token) {
  return new Promise((resolve) => {
    const file = item.file
    const bucket = item.pinned ? item.bucket : browseState.bucket
    const key = item.pinned ? item.key : (browseState.prefix ? browseState.prefix + '/' + file.name : file.name)
    const form = new FormData()
    form.append('file', file)
    form.append('bucket', bucket)
    form.append('key', key)
    form.append('source_url', uploadSource.value.trim())
    form.append('note', uploadNote.value.trim())

    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/objects')
    xhr.setRequestHeader('Authorization', 'Bearer ' + token)
    xhr.timeout = uploadTimeoutMs()
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable) return
      item.loaded = event.loaded
      item.pct = Math.round(event.loaded / event.total * 100)
    }
    const fail = (reason) => {
      item.xhr = null
      resolve({ ok: false, resumable: false, reason })
    }
    xhr.onload = () => {
      let body = null
      try {
        body = JSON.parse(xhr.responseText)
      } catch {
        body = null
      }
      if (xhr.status >= 200 && xhr.status < 300 && body && body.code === 0) {
        item.xhr = null
        resolve({ ok: true })
      } else {
        fail((body && body.detail) || ('HTTP ' + xhr.status))
      }
    }
    xhr.onerror = () => fail('网络错误')
    xhr.ontimeout = () => fail('请求超时')
    xhr.onabort = () => fail('已取消')
    item.xhr = xhr
    xhr.send(form)
  })
}

async function abortUpload(uploadId, token) {
  try {
    const form = new FormData()
    form.append('upload_id', uploadId)
    await request('/api/objects/abort', { method: 'POST', token, body: form })
  } catch {
    // 忽略：取消是尽力而为
  }
}

async function initiateUpload(item, token) {
  const file = item.file
  const bucket = item.pinned ? item.bucket : (browseState.bucket || '')
  const key = item.pinned ? item.key : (bucket ? uploadTargetKey(file) : '')
  const form = new FormData()
  if (bucket) {
    form.append('bucket', bucket)
    form.append('key', key)
  }
  form.append('size', String(file.size))

  let uploadId = item.upload_id || ''
  let resume = true
  if (!uploadId && bucket) {
    const record = upResumeGet(bucket, key)
    if (record) {
      if (Number(record.size) === Number(file.size) &&
          Number(record.lastModified) === Number(file.lastModified)) {
        uploadId = record.upload_id || ''
      } else {
        upResumeDel(bucket, key)
        resume = false
      }
    }
  }
  if (uploadId && item.tokenSig && item.tokenSig !== token) uploadId = ''
  if (resume) form.append('resume', 'true')
  if (uploadId) form.append('upload_id', uploadId)

  let data
  try {
    const body = await request('/api/objects/initiate', { method: 'POST', token, body: form })
    data = (body && body.data) || {}
  } catch (error) {
    if (uploadId && error && error.status === 400) {
      if (item.pinned) {
        throw new Error('断点会话已失效（可能已被取消或过期），请取消该未完成上传后重新上传')
      }
      upResumeDel(bucket, key)
      item.upload_id = ''
      item.tokenSig = ''
      return initiateUpload(item, token)
    }
    throw error
  }

  const sessionId = data.upload_id
  if (!sessionId) throw new Error('服务端未返回 upload_id')
  applyUploadSettings(data)
  const chunkSize = Number(data.chunk_size) || settings.upload.chunk_size
  const totalChunks = Number(data.total_chunks) || Math.max(1, Math.ceil(file.size / chunkSize))
  const uploaded = new Set()
  ;(data.uploaded || []).forEach((value) => {
    const index = Number(value)
    if (Number.isInteger(index) && index >= 0 && index < totalChunks) uploaded.add(index)
  })
  item.upload_id = sessionId
  item.chunk_size = chunkSize
  item.uploaded = uploaded
  item.tokenSig = token
  if (bucket) {
    upResumePut(bucket, key, {
      size: Number(file.size) || 0,
      lastModified: Number(file.lastModified) || 0,
      upload_id: sessionId,
      chunk_size: chunkSize,
    })
  }
  return {
    upload_id: sessionId,
    chunk_size: chunkSize,
    totalChunks,
    uploaded,
    resumed: !!data.resumed,
  }
}

function sendChunk(item, token, index) {
  return new Promise((resolve) => {
    const chunkSize = item.chunk_size
    const start = index * chunkSize
    const end = Math.min(item.file.size, start + chunkSize)
    const blob = item.file.slice(start, end)
    const form = new FormData()
    form.append('upload_id', item.upload_id)
    form.append('index', String(index))
    form.append('chunk', blob, 'chunk_' + index)

    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/objects/chunk')
    xhr.setRequestHeader('Authorization', 'Bearer ' + token)
    xhr.timeout = uploadTimeoutMs()
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable) return
      item.chunkLoaded[index] = event.loaded
      recalcChunked(item)
    }
    xhr.onload = () => {
      let body = null
      try {
        body = JSON.parse(xhr.responseText)
      } catch {
        body = null
      }
      if (xhr.status >= 200 && xhr.status < 300 && body && body.code === 0) {
        item.chunkLoaded[index] = end - start
        item.uploaded.add(index)
        recalcChunked(item)
        resolve({ ok: true })
      } else {
        resolve({ ok: false, reason: (body && body.detail) || ('HTTP ' + xhr.status) })
      }
    }
    xhr.onerror = () => resolve({ ok: false, reason: '网络错误' })
    xhr.ontimeout = () => resolve({ ok: false, reason: '请求超时' })
    xhr.send(form)
  })
}

function recalcChunked(item) {
  const total = item.totalChunks || 0
  let loaded = 0
  for (let index = 0; index < total; index += 1) loaded += item.chunkLoaded[index] || 0
  item.loaded = Math.min(loaded, item.file.size)
  item.pct = item.file.size ? Math.round(item.loaded / item.file.size * 100) : 0
}

async function uploadOneChunked(item, token) {
  const file = item.file
  const bucket = item.pinned ? item.bucket : (browseState.bucket || '')
  const key = item.pinned ? item.key : uploadTargetKey(file)
  item.bucket = bucket
  item.key = key
  const sourceUrl = uploadSource.value.trim()
  const note = uploadNote.value.trim()

  let session
  try {
    session = await initiateUpload(item, token)
  } catch (error) {
    return {
      ok: false,
      resumable: !!item.upload_id,
      reason: '建立会话失败 ' + (error && error.message ? error.message : String(error)),
    }
  }

  const totalChunks = session.totalChunks
  item.totalChunks = totalChunks
  item.chunkLoaded = new Array(totalChunks).fill(0)
  item.uploaded.forEach((index) => {
    item.chunkLoaded[index] = upChunkBytes(item, index)
  })
  recalcChunked(item)
  if (session.resumed && item.uploaded.size) {
    toast('从断点继续 ' + file.name + '：已完成 ' + item.uploaded.size + '/' + totalChunks + ' 片')
  }

  const pending = []
  for (let index = 0; index < totalChunks; index += 1) {
    if (!item.uploaded.has(index)) pending.push(index)
  }

  let failed = null
  let cursor = 0
  async function worker() {
    while (true) {
      if (item.canceled || failed || cursor >= pending.length) return
      if (item.paused) {
        await upWaitResume(item)
        continue
      }
      const index = pending[cursor]
      cursor += 1
      const result = await sendChunk(item, token, index)
      if (item.canceled) return
      if (!result.ok) {
        failed = result
        upWakePauseWaiters(item)
        return
      }
    }
  }

  const concurrency = Math.max(1, Math.min(16, Number(settings.upload.chunk_concurrency) || 4))
  const workers = []
  const count = Math.min(concurrency, Math.max(1, pending.length))
  for (let index = 0; index < count; index += 1) workers.push(worker())
  await Promise.all(workers)

  if (item.canceled) return { ok: false, resumable: false, reason: '已放弃' }
  if (failed) return { ok: false, resumable: true, reason: failed.reason || '分片上传失败' }

  await upWaitResume(item)
  if (item.canceled) return { ok: false, resumable: false, reason: '已放弃' }

  const form = new FormData()
  form.append('upload_id', item.upload_id)
  form.append('bucket', bucket)
  form.append('key', key)
  form.append('total_chunks', String(totalChunks))
  form.append('source_url', sourceUrl)
  form.append('note', note)
  form.append('overwrite', 'true')
  try {
    await request('/api/objects/complete', {
      method: 'POST',
      token,
      body: form,
      timeoutMs: uploadTimeoutMs(),
    })
  } catch (error) {
    return {
      ok: false,
      resumable: true,
      reason: '合并失败 ' + (error && error.message ? error.message : String(error)),
    }
  }
  if (bucket) upResumeDel(bucket, key)
  return { ok: true }
}

export function pauseUpload(uid) {
  const item = findUpItem(uid)
  if (!item || item.paused) return
  if (item.phase === 'done' || item.phase === 'failed') return
  if (!upIsChunked(item)) {
    toast('小文件为单请求直传，无法中途暂停', false)
    return
  }
  item.paused = true
  toast('已暂停上传：当前分片传完后不再发新分片，已传分片保留')
}

export function resumeUpload(uid) {
  const item = findUpItem(uid)
  if (!item) return
  item.paused = false
  upWakePauseWaiters(item)
  toast('已继续上传')
  processQueue()
}

export function retryUpload(uid) {
  const item = findUpItem(uid)
  if (!item || item.phase !== 'failed') return
  item.phase = 'queued'
  item.reason = ''
  item.resumable = false
  item.paused = false
  item.canceled = false
  upWakePauseWaiters(item)
  processQueue()
}

export async function cancelUpload(uid) {
  const index = upItems.findIndex((item) => String(item.uid) === String(uid))
  if (index < 0) return
  const item = upItems[index]
  if (item.phase === 'running' && !item.paused) {
    if (upIsChunked(item)) {
      toast('正在上传，请先点该行「暂停上传」再放弃', false)
      return
    }
    item.canceled = true
    if (item.xhr) item.xhr.abort()
  }
  item.canceled = true
  item.paused = false
  upWakePauseWaiters(item)
  const token = currentToken()
  if (item.upload_id && token) await abortUpload(item.upload_id, token)
  if (item.upload_id) {
    if (item.bucket && item.key) upResumeDel(item.bucket, item.key)
    upResumeDropByUploadId(item.upload_id)
  }
  upItems.splice(index, 1)
  refreshPendingUploads()
  toast('已放弃 ' + item.file.name + '，断点记录已清理')
}

function removePending(uploadId) {
  const index = pendingUploads.findIndex((item) => item && item.upload_id === uploadId)
  if (index >= 0) pendingUploads.splice(index, 1)
}

export function pendingActivity(item) {
  let idle = Number(item && item.idle_seconds)
  if (!Number.isFinite(idle) || idle < 0) {
    const timestamp = Date.parse((item && item.updated_at) || '')
    idle = Number.isFinite(timestamp) ? Math.max(0, (Date.now() - timestamp) / 1000) : -1
  }
  if (idle < 0) return { active: false, idle: -1, known: false }
  return { active: idle <= PENDING_ACTIVE_SECONDS, idle, known: true }
}

export function startPendingPoll() {
  if (pendingPollTimer) return
  if (!currentToken() || document.visibilityState === 'hidden') return
  pendingPollTimer = setInterval(() => {
    if (document.visibilityState === 'hidden') return
    if (!currentToken()) {
      stopPendingPoll()
      return
    }
    refreshPendingUploads()
  }, 8000)
}

export function stopPendingPoll() {
  if (!pendingPollTimer) return
  clearInterval(pendingPollTimer)
  pendingPollTimer = null
}

export function schedulePendingRefresh() {
  if (pendingTimer) clearTimeout(pendingTimer)
  pendingTimer = setTimeout(() => {
    pendingTimer = null
    refreshPendingUploads()
  }, 500)
}

export async function refreshPendingUploads() {
  const token = currentToken()
  const sequence = ++pendingSeq
  if (!token) {
    pendingUploads.splice(0, pendingUploads.length)
    return
  }
  try {
    const body = await request('/api/objects/uploads', { token })
    if (sequence !== pendingSeq || token !== currentToken()) return
    const items = (body && body.data && body.data.items) || []
    pendingUploads.splice(0, pendingUploads.length, ...items)
  } catch {
    if (sequence !== pendingSeq || token !== currentToken()) return
    pendingUploads.splice(0, pendingUploads.length)
  }
}

export async function resumePendingWithFile(uploadId, file, tokenAtPick) {
  const item = pendingUploads.find((entry) => entry && entry.upload_id === uploadId)
  if (!item) {
    toast('该未完成上传已不存在，请刷新后重试', false)
    await refreshPendingUploads()
    return false
  }
  const token = currentToken()
  if (!token) {
    toast('请先填写令牌，再继续上传', false)
    return false
  }
  if (!tokenAtPick || tokenAtPick !== token) {
    toast('令牌已变更，请重新点该行「继续上传」', false)
    return false
  }
  const expectName = item.name || String(item.key || '').split('/').pop()
  if (Number(file.size) !== Number(item.size)) {
    toast('文件大小不一致（选择 ' + fmtSize(file.size) + '，断点 ' + fmtSize(item.size) + '），无法续传', false)
    return false
  }
  if (expectName && file.name !== expectName) {
    toast('文件名不一致（应为 ' + expectName + '），无法续传', false)
    return false
  }
  const found = upResumeFindByUploadId(uploadId)
  if (found && found.rec) {
    if (Number(found.rec.size) !== Number(file.size) ||
        Number(found.rec.lastModified) !== Number(file.lastModified)) {
      toast('文件已修改（大小或修改时间变化），不能把旧分片拼进新文件；请取消该断点后重新上传', false)
      return false
    }
  } else {
    const ok = await confirmDialog('本浏览器没有该文件的断点指纹（可能清理过缓存），只能校验文件名与大小。若文件已被修改，续传结果可能不一致。确定继续？')
    if (!ok) return false
  }

  const uploadItem = makeUploadItem(file)
  uploadItem.pinned = true
  uploadItem.forcedChunked = true
  uploadItem.bucket = item.bucket
  uploadItem.key = item.key
  uploadItem.upload_id = item.upload_id
  uploadItem.chunk_size = Number(item.chunk_size) || 0
  removePending(uploadId)
  upItems.push(uploadItem)
  toast('正在从断点继续 ' + file.name + '（已传 ' + fmtSize(item.received_bytes) + ' / ' + fmtSize(item.size) + '）')
  processQueue()
  return true
}

export async function cancelPendingUpload(uploadId) {
  const token = currentToken()
  if (!token || !uploadId) return false
  const item = pendingUploads.find((entry) => entry && entry.upload_id === uploadId)
  const name = (item && (item.name || item.key)) || uploadId
  const ok = await confirmDialog('取消后服务端已上传的分片会被删除，且无法恢复。确定取消「' + name + '」？')
  if (!ok) return false
  try {
    const form = new FormData()
    form.append('upload_id', uploadId)
    await request('/api/objects/abort', { method: 'POST', token, body: form })
  } catch (error) {
    toast('取消失败：' + (error && error.message ? error.message : String(error)), false)
    return false
  }
  upResumeDropByUploadId(uploadId)
  removePending(uploadId)
  toast('已取消未完成上传：' + name)
  return true
}
