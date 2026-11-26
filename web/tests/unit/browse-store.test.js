// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'

import {
  browseState,
  enterDir,
  goUp,
  loadBuckets,
  loadMore,
  openBucket,
} from '../../src/stores/browse'
import { setToken, settings } from '../../src/stores/session'

function jsonResponse(data) {
  return new Response(JSON.stringify({ code: 0, message: 'success', data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

beforeEach(() => {
  browseState.bucket = ''
  browseState.prefix = ''
  browseState.limit = 200
  browseState.offset = 0
  browseState.items = []
  browseState.total = 0
  browseState.truncated = false
  browseState.loading = false
  browseState.buckets = []
  settings.ui.file_page_size = 200
})

afterEach(() => {
  setToken('')
  vi.unstubAllGlobals()
})

describe('browse store', () => {
  it('loads buckets', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(['alpha', 'beta']))
    vi.stubGlobal('fetch', fetchMock)

    await loadBuckets()

    expect(browseState.buckets).toEqual(['alpha', 'beta'])
    expect(fetchMock.mock.calls[0][1].headers).not.toHaveProperty('Authorization')
  })

  it('uses the current bearer token for buckets and object pages', async () => {
    setToken(' scoped-token ')
    const fetchMock = vi.fn(async (url, options) => {
      expect(options.headers.Authorization).toBe('Bearer scoped-token')
      return url === '/api/buckets' ? jsonResponse(['demo']) : jsonResponse({ items: [] })
    })
    vi.stubGlobal('fetch', fetchMock)

    await openBucket('demo')

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(browseState.buckets).toEqual(['demo'])
  })

  it('discards list responses from the previous token', async () => {
    setToken('old-token')
    const responses = []
    const fetchMock = vi.fn(async () => new Promise(resolve => responses.push(resolve)))
    vi.stubGlobal('fetch', fetchMock)
    const oldPage = openBucket('demo')
    const oldBuckets = loadBuckets()
    setToken('new-token')
    expect(browseState.items).toEqual([])
    expect(browseState.buckets).toEqual([])

    fetchMock.mockImplementation(async () => jsonResponse(['new-bucket']))
    await loadBuckets()
    responses[0](jsonResponse({ items: [{ key: 'old-file' }] }))
    responses[1](jsonResponse(['old-bucket']))
    await Promise.all([oldPage, oldBuckets])

    expect(browseState.items).toEqual([])
    expect(browseState.buckets).toEqual(['new-bucket'])
    expect(browseState.loading).toBe(false)
  })

  it('opens a bucket and paginates object lists', async () => {
    const fetchMock = vi.fn(async (url) => {
      const parsed = new URL(url, 'http://localhost')
      if (parsed.pathname === '/api/buckets') return jsonResponse(['demo'])
      const offset = Number(parsed.searchParams.get('offset'))
      if (offset === 0) {
        return jsonResponse({
          items: [
            { key: 'dir/', name: 'dir', is_dir: true },
            { key: 'a.txt', name: 'a.txt', is_dir: false, size: 12 },
          ],
          total: 3,
          truncated: true,
        })
      }
      return jsonResponse({
        items: [{ key: 'b.txt', name: 'b.txt', is_dir: false, size: 34 }],
        total: 3,
        truncated: false,
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    await openBucket('demo')
    expect(browseState.bucket).toBe('demo')
    expect(browseState.items.map((item) => item.key)).toEqual(['dir/', 'a.txt'])
    expect(browseState.truncated).toBe(true)
    expect(browseState.offset).toBe(2)
    expect(browseState.buckets).toEqual(['demo'])

    await loadMore()
    expect(browseState.items.map((item) => item.key)).toEqual(['dir/', 'a.txt', 'b.txt'])
    expect(browseState.truncated).toBe(false)
    expect(browseState.offset).toBe(3)
  })

  it('enters and leaves directories', async () => {
    browseState.bucket = 'demo'
    const fetchMock = vi.fn(async (url) => {
      const parsed = new URL(url, 'http://localhost')
      return jsonResponse({
        items: [],
        total: 0,
        truncated: false,
        prefix: parsed.searchParams.get('prefix'),
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    enterDir('task_1/sub/')
    await flushPromises()
    expect(browseState.prefix).toBe('task_1/sub')

    goUp()
    await flushPromises()
    expect(browseState.prefix).toBe('task_1')
  })
})
