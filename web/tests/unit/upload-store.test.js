// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { resolveConfirm } from '../../src/composables/useConfirm'
import { browseState } from '../../src/stores/browse'
import {
  cancelPendingUpload,
  enqueueFiles,
  fileConcurrency,
  pendingActivity,
  pendingUploads,
  refreshPendingUploads,
  upInFlight,
  upIsChunked,
  upItemLabel,
  upItems,
} from '../../src/stores/upload'
import { settings, setToken } from '../../src/stores/session'

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify({ code: 0, message: 'success', data }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

class FakeXHR {
  static instances = []

  constructor() {
    this.upload = {}
    this.status = 0
    this.responseText = ''
    FakeXHR.instances.push(this)
  }

  open(method, url) {
    this.method = method
    this.url = url
  }

  setRequestHeader() {}

  send(body) {
    this.body = body
    setTimeout(() => {
      this.status = 200
      this.responseText = JSON.stringify({ code: 0 })
      if (this.onload) this.onload()
    }, 0)
  }

  abort() {
    if (this.onabort) this.onabort()
  }
}

let fetchMock

beforeEach(() => {
  upItems.splice(0, upItems.length)
  pendingUploads.splice(0, pendingUploads.length)
  upInFlight.value = 0
  FakeXHR.instances = []
  setToken('admin')
  browseState.bucket = 'demo'
  browseState.prefix = ''
  fileConcurrency.value = 1
  settings.upload.chunk_size = 8 * 1024 * 1024
  settings.upload.file_concurrency = 1
  settings.upload.chunk_concurrency = 2
  settings.upload.request_timeout_seconds = 60

  fetchMock = vi.fn(async (url) => {
    const parsed = new URL(url, 'http://localhost')
    if (parsed.pathname === '/api/auth/check') {
      return jsonResponse({ valid: true, actor: 'tester' })
    }
    if (parsed.pathname === '/api/objects/initiate') {
      return jsonResponse({
        upload_id: 'upload-1',
        chunk_size: 4,
        total_chunks: 3,
        uploaded: [],
        resumed: false,
      })
    }
    if (parsed.pathname === '/api/objects/uploads') {
      return jsonResponse({ items: [] })
    }
    if (parsed.pathname === '/api/objects/list') {
      return jsonResponse({ items: [], total: 0, truncated: false })
    }
    return jsonResponse({})
  })
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('XMLHttpRequest', FakeXHR)
})

afterEach(() => {
  vi.unstubAllGlobals()
  setToken('')
})

describe('upload store', () => {
  it('describes queue items and chunking decisions', () => {
    const item = { file: { name: 'a.bin', size: 16 }, loaded: 8, pause: false }
    expect(upIsChunked(item)).toBe(false)
    item.chunked = true
    expect(upIsChunked(item)).toBe(true)
    expect(upItemLabel({ ...item, phase: 'done' })).toBe('成功')
    expect(upItemLabel({ ...item, phase: 'failed', resumable: true, reason: '网络错误' }))
      .toBe('失败（可续传）：网络错误')
    expect(upItemLabel({ ...item, phase: 'running', paused: false })).toContain('上传中')
  })

  it('requires a token before enqueueing', () => {
    setToken('')
    expect(enqueueFiles([new File(['x'], 'a.txt')])).toBe(0)
    expect(upItems).toHaveLength(0)
  })

  it('requires a bucket and keeps the original location while a file waits', async () => {
    const file = new File(['hello'], 'small.txt')
    browseState.bucket = ''
    expect(enqueueFiles([file])).toBe(0)

    browseState.bucket = 'demo'
    browseState.prefix = 'original'
    enqueueFiles([file])
    browseState.bucket = 'other'
    browseState.prefix = 'changed'

    await vi.waitFor(() => expect(upItems[0].phase).toBe('done'))
    const { body } = FakeXHR.instances[0]
    expect(body.get('bucket')).toBe('demo')
    expect(body.get('key')).toBe('original/small.txt')
  })

  it('uploads a small file directly through XHR', async () => {
    const file = new File(['hello'], 'small.txt', { lastModified: 123 })
    enqueueFiles([file])

    await vi.waitFor(() => {
      expect(upItems[0].phase).toBe('done')
    }, { timeout: 2000 })

    expect(FakeXHR.instances.some((xhr) => xhr.url === '/api/objects')).toBe(true)
    expect(upItems[0].pct).toBe(100)
  })

  it('uploads a large file in chunks and completes the session', async () => {
    settings.upload.chunk_size = 4
    let merging
    const respond = fetchMock.getMockImplementation()
    fetchMock.mockImplementation((url, ...args) => {
      if (String(url).includes('/api/objects/complete')) merging = upItems[0].pct
      return respond(url, ...args)
    })
    const file = new File([new Uint8Array(10)], 'large.bin', { lastModified: 456 })
    enqueueFiles([file])

    await vi.waitFor(() => {
      expect(upItems[0].phase).toBe('done')
    }, { timeout: 2000 })

    const chunkCalls = FakeXHR.instances.filter((xhr) => xhr.url === '/api/objects/chunk')
    expect(chunkCalls).toHaveLength(3)
    const completeCall = fetchMock.mock.calls.find(([url]) => {
      return String(url).includes('/api/objects/complete')
    })
    expect(completeCall).toBeTruthy()
    expect(merging).toBeLessThan(100)
    expect(upItems[0].pct).toBe(100)
    expect(upItems[0].upload_id).toBe('')
  })

  it('classifies pending sessions by idle time', () => {
    expect(pendingActivity({ idle_seconds: 5 }).active).toBe(true)
    expect(pendingActivity({ idle_seconds: 30 }).active).toBe(false)
    expect(pendingActivity({ updated_at: new Date().toISOString() }).active).toBe(true)
    expect(pendingActivity({}).known).toBe(false)
  })

  it('refreshes and clears pending uploads for the current token', async () => {
    fetchMock.mockImplementationOnce(async () => jsonResponse({
      items: [{ upload_id: 'u1', name: 'a.bin', size: 10, received_bytes: 5 }],
    }))

    await refreshPendingUploads()
    expect(pendingUploads).toHaveLength(1)
    expect(pendingUploads[0].upload_id).toBe('u1')

    setToken('')
    await refreshPendingUploads()
    expect(pendingUploads).toHaveLength(0)
  })

  it('cancels a pending session after confirmation', async () => {
    pendingUploads.push({
      upload_id: 'u1',
      name: 'a.bin',
      bucket: 'demo',
      key: 'a.bin',
    })

    const promise = cancelPendingUpload('u1')
    await Promise.resolve()
    resolveConfirm(true)
    await expect(promise).resolves.toBe(true)

    expect(pendingUploads).toHaveLength(0)
    const abortCall = fetchMock.mock.calls.find(([url]) => {
      return String(url).includes('/api/objects/abort')
    })
    expect(abortCall).toBeTruthy()
  })
})
