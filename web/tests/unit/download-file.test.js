// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { toastState } from '../../src/composables/useToast'
import { browseState } from '../../src/stores/browse'
import { downloadFile } from '../../src/stores/download'
import { hideProgress, progressState } from '../../src/stores/progress'
import { setToken, settings } from '../../src/stores/session'

const CONTENT = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])

function headResponse(size = CONTENT.length) {
  return new Response(null, {
    status: 200,
    headers: {
      'Content-Length': String(size),
      'Accept-Ranges': 'bytes',
      'Content-Disposition': 'attachment; filename="a.bin"',
    },
  })
}

function rangeResponse(start, end) {
  return new Response(CONTENT.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Range': `bytes ${start}-${end}/${CONTENT.length}`,
      'Content-Length': String(end - start + 1),
    },
  })
}

function rangeFetch() {
  return vi.fn(async (url, options = {}) => {
    if (options.method === 'HEAD') return headResponse()
    const range = options.headers && options.headers.Range
    const match = /bytes=(\d+)-(\d+)/.exec(range || '')
    if (!match) throw new Error('missing range')
    return rangeResponse(Number(match[1]), Number(match[2]))
  })
}

beforeEach(() => {
  browseState.bucket = 'demo'
  setToken('admin')
  settings.download.chunk_size = 4
  settings.download.chunk_concurrency = 2
  settings.download.request_timeout_seconds = 60
  hideProgress()
  toastState.text = ''
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  if (Object.prototype.hasOwnProperty.call(window, 'showSaveFilePicker')) {
    delete window.showSaveFilePicker
  }
  setToken('')
  hideProgress()
})

describe('downloadFile', () => {
  it('writes ordered Range chunks through the File System Access API', async () => {
    const writes = []
    const writable = {
      write: vi.fn(async (chunk) => { writes.push(chunk) }),
      close: vi.fn(async () => {}),
      abort: vi.fn(async () => {}),
    }
    const handle = {
      createWritable: vi.fn(async () => writable),
      getFile: vi.fn(async () => new Blob([CONTENT])),
      remove: vi.fn(async () => {}),
    }
    window.showSaveFilePicker = vi.fn(async () => handle)
    vi.stubGlobal('fetch', rangeFetch())

    await downloadFile('a.bin')

    expect(handle.createWritable).toHaveBeenCalled()
    expect(writable.close).toHaveBeenCalled()
    expect(writes.map((write) => write.position)).toEqual([0, 4])
    expect(writes.map((write) => write.data.byteLength)).toEqual([4, 4])
    expect(progressState.visible).toBe(false)
    expect(toastState.text).toContain('下载完成')
  })

  it('falls back to native single-stream download when Range is not useful', async () => {
    settings.download.chunk_size = 8 * 1024 * 1024
    vi.stubGlobal('fetch', vi.fn(async () => headResponse()))
    const clicks = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() {
      clicks.push(this.href)
    })

    await downloadFile('a.bin')

    expect(clicks).toHaveLength(1)
    expect(clicks[0]).toContain('/api/objects/download?')
    expect(clicks[0]).toContain('token=admin')
    expect(toastState.text).toContain('已开始下载')
    expect(progressState.visible).toBe(false)
  })
})
