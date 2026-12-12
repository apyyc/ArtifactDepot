// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { reactive } from 'vue'

import { toast } from '../composables/useToast'
import { fmtSize } from '../utils/format'
import { browseState } from './browse'
import { currentToken, settings } from './session'

const DL_BLOB_LIMIT = 1024 * 1024 * 1024
const DL_HASH_LIMIT = 256 * 1024 * 1024
const DL_MAX_RETRIES = 3

let dlTask = null

export const downloadProgress = reactive({
  visible: false,
  name: '',
  percent: 0,
  statusText: '',
})

function dlActive() {
  return !!(dlTask && !dlTask.done)
}

function dlAbortError() {
  const error = new Error('已取消下载')
  error.name = 'AbortError'
  return error
}

function dlHttpError(status) {
  const messages = {
    401: '令牌无效或已过期，请重新填写令牌',
    403: '权限不足：该 token 缺少 object:download，或资源范围不允许此 bucket / key',
    404: '对象不存在或已被删除',
    416: '服务端拒绝该下载范围（Range Not Satisfiable）',
  }
  const error = new Error(messages[status] || ('HTTP ' + status))
  error.status = status
  return error
}

function downloadTimeoutMs() {
  return Math.max(60000, (Number(settings.download.request_timeout_seconds) || 3600) * 1000)
}

function dlShow(name) {
  Object.assign(downloadProgress, {
    visible: true,
    name,
    percent: 0,
    statusText: '准备中…',
  })
}

function dlHide() {
  downloadProgress.visible = false
}

function dlUpdate(task) {
  const percent = task.total > 0 ? Math.min(100, task.loaded / task.total * 100) : 0
  const now = Date.now()
  const elapsed = (now - task.lastTick) / 1000
  if (elapsed >= 0.2) {
    const instant = Math.max(0, (task.loaded - task.lastLoaded) / elapsed)
    task.speed = task.speed > 0 ? task.speed * 0.6 + instant * 0.4 : instant
    task.lastTick = now
    task.lastLoaded = task.loaded
  }
  const parts = [
    '已下载 ' + fmtSize(task.loaded) + ' / ' + fmtSize(task.total),
    percent.toFixed(1) + '%',
  ]
  if (task.speed > 0) parts.push(fmtSize(task.speed) + '/s')
  if (task.retries) parts.push('重试 ' + task.retries + ' 次')
  Object.assign(downloadProgress, { percent, statusText: parts.join(' · ') })
}

function dlCleanup(task) {
  if (!task) return
  task.done = true
  task.wake = null
  if (dlTask === task) dlTask = null
  if (task.timer) {
    clearInterval(task.timer)
    task.timer = null
  }
  for (const controller of task.controllers.slice()) {
    try {
      controller.abort()
    } catch {
      // 忽略
    }
  }
  task.controllers.length = 0
}

async function dlDropWritable(task) {
  const writable = task && task.writable
  if (!writable) return
  task.writable = null
  try {
    await writable.abort()
  } catch {
    try {
      await writable.close()
    } catch {
      // 忽略
    }
  }
}

/** Content-Disposition：filename*=（RFC 5987）优先，退回 filename="..."。 */
export function parseFilename(header, fallback) {
  if (!header) return fallback
  let match = /filename\*\s*=\s*[^']*'[^']*'([^;]+)/i.exec(header)
  if (match) {
    try {
      return decodeURIComponent(match[1].trim().replace(/^"|"$/g, ''))
    } catch {
      // 继续尝试普通 filename
    }
  }
  match = /filename\s*=\s*"([^"]*)"/i.exec(header) || /filename\s*=\s*([^;]+)/i.exec(header)
  if (match) return match[1].trim()
  return fallback
}

export function metaFromHeaders(response) {
  let size = Number(response.headers.get('content-length')) || 0
  const contentRange = response.headers.get('content-range') || ''
  const match = /bytes\s+\d+-\d+\/(\d+)/i.exec(contentRange)
  if (match) size = Number(match[1])
  return {
    size,
    ranges: /bytes/i.test(response.headers.get('accept-ranges') || ''),
    filename: parseFilename(response.headers.get('content-disposition') || '', ''),
    etag: response.headers.get('etag') || '',
  }
}

async function dlProbeOnce(url, token, method, range) {
  const headers = {}
  if (token) headers.Authorization = 'Bearer ' + token
  if (range) headers.Range = range
  let response
  try {
    response = await fetch(url, { method, headers, cache: 'no-store' })
  } catch (error) {
    throw new Error('网络错误：' + ((error && error.message) || error))
  }
  if (!response.ok) return { ok: false, status: response.status }
  const meta = metaFromHeaders(response)
  if (method !== 'HEAD' && response.body) {
    try {
      response.body.cancel()
    } catch {
      // 忽略
    }
  }
  return { ok: true, meta }
}

export async function probe(bucket, key, token) {
  const url = '/api/objects/download?bucket=' + encodeURIComponent(bucket) +
    '&key=' + encodeURIComponent(key)
  const head = await dlProbeOnce(url, token, 'HEAD')
  if (head.ok) return head.meta
  if (head.status === 405 || head.status === 501) {
    const ranged = await dlProbeOnce(url, token, 'GET', 'bytes=0-0')
    if (ranged.ok) return ranged.meta
    throw dlHttpError(ranged.status)
  }
  throw dlHttpError(head.status)
}

export function etagSha256(etag) {
  const match = /^(?:W\/)?"([0-9a-f]{64})"$/i.exec(String(etag || '').trim())
  return match ? match[1].toLowerCase() : ''
}

async function sha256Hex(buffer) {
  const subtle = globalThis.crypto && globalThis.crypto.subtle
  if (!subtle || !subtle.digest) return ''
  const digest = await subtle.digest('SHA-256', buffer)
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function dlVerify(task, meta, readBuffer) {
  const expected = etagSha256(meta.etag)
  if (!expected) return
  if (task.total > DL_HASH_LIMIT) {
    task.hashSkipped = true
    return
  }
  let buffer = null
  try {
    buffer = await readBuffer()
  } catch {
    task.hashSkipped = true
    return
  }
  const actual = await sha256Hex(buffer)
  if (!actual) {
    task.hashSkipped = true
    return
  }
  if (actual !== expected) {
    throw new Error('完整性校验失败：SHA-256 与 ETag 不一致，文件可能已损坏，请重试')
  }
  task.verified = true
}

function nativeDownload(bucket, key, token) {
  const url = '/api/objects/download?bucket=' + encodeURIComponent(bucket) +
    '&key=' + encodeURIComponent(key) + '&token=' + encodeURIComponent(token)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.rel = 'noopener'
  anchor.referrerPolicy = 'no-referrer'
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  try {
    anchor.click()
  } finally {
    document.body.removeChild(anchor)
  }
}

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name || 'download.bin'
  anchor.rel = 'noopener'
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  try {
    anchor.click()
  } finally {
    document.body.removeChild(anchor)
  }
  setTimeout(() => {
    try {
      URL.revokeObjectURL(url)
    } catch {
      // 忽略
    }
  }, 30000)
}

async function fetchChunk(task, token, url, index, chunkSize) {
  const start = index * chunkSize
  const end = Math.min(task.total - 1, start + chunkSize - 1)
  const wanted = end - start + 1
  let lastError = null
  for (let attempt = 0; attempt < DL_MAX_RETRIES; attempt += 1) {
    if (task.aborted) return null
    const controller = new AbortController()
    task.controllers.push(controller)
    const timer = setTimeout(() => {
      try {
        controller.abort()
      } catch {
        // 忽略
      }
    }, downloadTimeoutMs())
    try {
      const headers = { Range: 'bytes=' + start + '-' + end }
      if (token) headers.Authorization = 'Bearer ' + token
      const response = await fetch(url, {
        method: 'GET',
        headers,
        signal: controller.signal,
        cache: 'no-store',
      })
      if (response.status === 200) {
        task.rangeIgnored = true
        try {
          if (response.body) response.body.cancel()
        } catch {
          // 忽略
        }
        if (typeof task.wake === 'function') task.wake()
        return null
      }
      if (response.status !== 206) throw dlHttpError(response.status)
      const contentRange = response.headers.get('content-range') || ''
      const match = /bytes\s+(\d+)-(\d+)\/(\d+|\*)/i.exec(contentRange)
      if (!match || Number(match[1]) !== start) {
        throw new Error('服务端返回的分块范围不符（' + (contentRange || '无 Content-Range') + '）')
      }
      if (match[3] !== '*' && Number(match[3]) !== task.total) {
        throw new Error('下载过程中文件大小发生变化，请重试')
      }
      const buffer = await response.arrayBuffer()
      if (buffer.byteLength !== wanted) {
        throw new Error('分块长度不符：' + buffer.byteLength + ' / ' + wanted)
      }
      task.loaded += buffer.byteLength
      dlUpdate(task)
      return buffer
    } catch (error) {
      if (error && error.name === 'AbortError') {
        if (task.aborted) return null
        lastError = new Error('分块请求超时（' + Math.round(downloadTimeoutMs() / 1000) + ' 秒）')
      } else {
        lastError = error
      }
      task.retries += 1
      dlUpdate(task)
      if (attempt + 1 < DL_MAX_RETRIES) {
        await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)))
      }
    } finally {
      clearTimeout(timer)
      const indexOf = task.controllers.indexOf(controller)
      if (indexOf >= 0) task.controllers.splice(indexOf, 1)
    }
  }
  throw lastError || new Error('分块下载失败')
}

async function dlParallel(task, token, meta, url) {
  const chunkSize = Math.max(1, Math.floor(settings.download.chunk_size))
  const total = Math.max(1, Math.ceil(task.total / chunkSize))
  const concurrency = Math.max(1, Math.min(16, Math.floor(settings.download.chunk_concurrency) || 1))
  const waiters = new Map()
  let nextIndex = 0
  let nextWrite = 0
  let failure = null

  function releaseWaiter(index) {
    const waiter = waiters.get(index)
    if (waiter) {
      waiters.delete(index)
      waiter()
    }
  }
  function failAll(error) {
    if (!failure) failure = error || new Error('分块下载失败')
    for (const [index, resolve] of Array.from(waiters.entries())) {
      waiters.delete(index)
      resolve()
    }
  }
  task.wake = () => failAll(dlAbortError())

  async function writeOrdered(index, buffer) {
    if (index !== nextWrite) {
      await new Promise((resolve) => { waiters.set(index, resolve) })
    }
    if (task.aborted) throw dlAbortError()
    if (failure) throw failure
    if (task.writable) {
      await task.writable.write({ type: 'write', position: index * chunkSize, data: buffer })
    } else {
      task.parts.push(buffer)
    }
    nextWrite += 1
    releaseWaiter(nextWrite)
  }

  async function worker() {
    for (;;) {
      if (task.aborted || failure) return
      const index = nextIndex
      nextIndex += 1
      if (index >= total) return
      let buffer = null
      try {
        buffer = await fetchChunk(task, token, url, index, chunkSize)
      } catch (error) {
        failAll(error)
        return
      }
      if (!buffer) return
      try {
        await writeOrdered(index, buffer)
      } catch (error) {
        failAll(error)
        return
      }
    }
  }

  const workers = []
  const count = Math.min(concurrency, total)
  for (let index = 0; index < count; index += 1) workers.push(worker())
  await Promise.all(workers)
  task.wake = null
  if (task.rangeIgnored) return false
  if (task.aborted) return false
  if (failure) throw failure
  if (nextWrite !== total) throw new Error('分块数量不符：已写入 ' + nextWrite + ' / ' + total)
  return true
}

async function writeWhole(task, token, url) {
  const controller = new AbortController()
  task.controllers.push(controller)
  const timer = setTimeout(() => {
    try {
      controller.abort()
    } catch {
      // 忽略
    }
  }, downloadTimeoutMs())
  try {
    const headers = token ? { Authorization: 'Bearer ' + token } : {}
    const response = await fetch(url, { headers, signal: controller.signal, cache: 'no-store' })
    if (!response.ok) throw dlHttpError(response.status)
    const reader = response.body && response.body.getReader ? response.body.getReader() : null
    if (!reader) {
      const buffer = await response.arrayBuffer()
      await task.writable.write({ type: 'write', position: 0, data: buffer })
      task.loaded = buffer.byteLength
      dlUpdate(task)
      return
    }
    let position = 0
    for (;;) {
      if (task.aborted) throw dlAbortError()
      const step = await reader.read()
      if (step.done) break
      await task.writable.write({ type: 'write', position, data: step.value })
      position += step.value.byteLength
      task.loaded = position
      dlUpdate(task)
    }
  } finally {
    clearTimeout(timer)
    const index = task.controllers.indexOf(controller)
    if (index >= 0) task.controllers.splice(index, 1)
  }
}

export function cancelDownload() {
  const task = dlTask
  if (!task || task.done) {
    dlHide()
    return
  }
  task.aborted = true
  for (const controller of task.controllers.slice()) {
    try {
      controller.abort()
    } catch {
      // 忽略
    }
  }
  if (typeof task.wake === 'function') task.wake()
  downloadProgress.statusText = '正在取消…'
}

export async function downloadFile(key) {
  if (!browseState.bucket) {
    toast('请先选择 bucket', false)
    return
  }
  const bucket = browseState.bucket
  const token = currentToken()
  if (!token) {
    toast('请先填写令牌（下载需要 object:download 权限）', false)
    return
  }
  if (!key) {
    toast('请在文件列表点击对应行的「下载」按钮', false)
    return
  }
  if (dlActive()) {
    toast('已有下载任务进行中，请先取消或等待完成', false)
    return
  }

  const fallbackName = String(key).split('/').pop() || 'download.bin'
  const task = {
    key,
    bucket,
    done: false,
    aborted: false,
    rangeIgnored: false,
    controllers: [],
    writable: null,
    handle: null,
    timer: null,
    parts: [],
    loaded: 0,
    total: 0,
    speed: 0,
    lastTick: Date.now(),
    lastLoaded: 0,
    retries: 0,
    verified: false,
    hashSkipped: false,
    wake: null,
  }
  dlTask = task
  let name = fallbackName

  try {
    if (typeof window.showSaveFilePicker === 'function') {
      try {
        task.handle = await window.showSaveFilePicker({ suggestedName: fallbackName })
      } catch (error) {
        if (error && error.name === 'AbortError') {
          dlCleanup(task)
          return
        }
        task.handle = null
      }
    }

    const meta = await probe(bucket, key, token)
    task.total = meta.size
    task.etag = meta.etag
    name = meta.filename || fallbackName

    if (task.handle) {
      try {
        task.writable = await task.handle.createWritable()
      } catch {
        task.handle = null
        task.writable = null
      }
    }
    const useFs = !!task.writable
    const canChunk = meta.ranges && meta.size > settings.download.chunk_size &&
      settings.download.chunk_concurrency > 1
    const url = '/api/objects/download?bucket=' + encodeURIComponent(bucket) +
      '&key=' + encodeURIComponent(key)

    if (!useFs && (!canChunk || meta.size > DL_BLOB_LIMIT)) {
      dlCleanup(task)
      nativeDownload(bucket, key, token)
      if (!canChunk) {
        toast('已开始下载：' + name)
      } else {
        toast('文件 ' + fmtSize(meta.size) + ' 超过 1GiB，已改用浏览器原生单流下载；Chrome/Edge 可边下边写盘', false)
      }
      return
    }

    dlShow(name)
    task.timer = setInterval(() => {
      if (dlTask === task && !task.done) dlUpdate(task)
    }, 500)
    dlUpdate(task)

    if (useFs) {
      let ok = true
      if (canChunk) {
        ok = await dlParallel(task, token, meta, url)
        if (task.rangeIgnored) {
          await dlDropWritable(task)
          dlCleanup(task)
          dlHide()
          nativeDownload(bucket, key, token)
          toast('服务端未按 Range 返回分块（HTTP 200），已改为浏览器原生单流下载', false)
          return
        }
      } else {
        await writeWhole(task, token, url)
      }
      if (!ok) throw dlAbortError()
      await task.writable.close()
      task.writable = null
      if (task.aborted) throw dlAbortError()
      try {
        await dlVerify(task, meta, async () => {
          const file = await task.handle.getFile()
          return file.arrayBuffer()
        })
      } catch (error) {
        try {
          await task.handle.remove()
        } catch {
          // 浏览器可能不支持删除
        }
        throw error
      }
      task.loaded = task.total
      dlUpdate(task)
      const tail = (task.verified ? '，SHA-256 校验通过' : '') +
        (task.hashSkipped ? '（文件较大，已跳过 SHA-256 校验）' : '')
      toast('下载完成：' + name + '（' + fmtSize(task.total) + tail + '）')
      dlCleanup(task)
      dlHide()
      return
    }

    const ok = await dlParallel(task, token, meta, url)
    if (task.rangeIgnored) {
      dlCleanup(task)
      dlHide()
      nativeDownload(bucket, key, token)
      toast('服务端未按 Range 返回分块（HTTP 200），已改为浏览器原生单流下载', false)
      return
    }
    if (!ok) throw dlAbortError()
    const blob = new Blob(task.parts, { type: 'application/octet-stream' })
    task.parts = []
    await dlVerify(task, meta, () => blob.arrayBuffer())
    if (task.aborted) throw dlAbortError()
    saveBlob(blob, name)
    task.loaded = task.total
    dlUpdate(task)
    toast('下载完成：' + name + '（' + fmtSize(task.total) +
      (task.verified ? '，SHA-256 校验通过' : '') + '）')
    dlCleanup(task)
    dlHide()
  } catch (error) {
    const aborted = task.aborted || (error && error.name === 'AbortError')
    await dlDropWritable(task)
    dlCleanup(task)
    dlHide()
    if (aborted) toast('已取消下载', false)
    else toast('下载失败：' + ((error && error.message) || error), false)
  }
}

export function bulkDownloadUrl(bucket, prefix, token) {
  return '/api/objects/download-bulk?bucket=' + encodeURIComponent(bucket) +
    '&prefix=' + encodeURIComponent(prefix || '') +
    '&token=' + encodeURIComponent(token)
}

export function downloadDir(prefix) {
  if (!browseState.bucket) {
    toast('请先选择 bucket', false)
    return
  }
  const token = currentToken()
  if (!token) {
    toast('请先填写令牌（下载需要 object:download 权限）', false)
    return
  }
  const target = (prefix === undefined || prefix === null)
    ? browseState.prefix
    : String(prefix).replace(/\/+$/, '')
  const url = bulkDownloadUrl(browseState.bucket, target, token)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.rel = 'noopener'
  anchor.referrerPolicy = 'no-referrer'
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  try {
    anchor.click()
  } finally {
    document.body.removeChild(anchor)
  }
  toast('开始下载' + (target ? '：' + target : '') + '；多文件或含子目录时自动打包 ZIP')
}

export function downloadSelection(keys) {
  const token = currentToken()
  if (!token) {
    toast('请先填写令牌（下载需要 object:download 权限）', false)
    return
  }

  // 浏览器直接保存流式 ZIP，避免在网页内缓存整个归档。
  const form = document.createElement('form')
  form.method = 'post'
  form.action = '/api/objects/download-selection'
  form.target = '_blank'
  form.rel = 'noopener noreferrer'
  form.hidden = true
  const fields = [['bucket', browseState.bucket], ['token', token], ...keys.map((key) => ['keys', key])]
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
