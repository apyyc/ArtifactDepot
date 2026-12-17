// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'

import {
  browseState,
  canGoUp,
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
    const fetchMock = vi.fn(async (url) => url === '/api/buckets'
      ? jsonResponse(['alpha', 'beta'])
      : jsonResponse({ valid: true, scopes: ['bucket:list', 'object:list'] }))
    vi.stubGlobal('fetch', fetchMock)

    await loadBuckets()
    await openBucket('alpha')
    expect(fetchMock).not.toHaveBeenCalled()

    setToken('alpha-token')
    await loadBuckets()

    expect(browseState.buckets).toEqual(['alpha', 'beta'])
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer alpha-token')
  })

  it('allows bucket selection without requesting files for upload-only access', async () => {
    setToken('upload-only')
    const fetchMock = vi.fn(async url => url === '/api/buckets'
      ? jsonResponse(['demo'])
      : jsonResponse({ valid: true, scopes: ['bucket:list', 'object:upload'] }))
    vi.stubGlobal('fetch', fetchMock)
    await loadBuckets()
    await openBucket('demo')
    expect(browseState.bucket).toBe('demo')
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/auth/check', '/api/buckets'])
  })

  it('uses the current bearer token for buckets and object pages', async () => {
    setToken(' scoped-token ')
    const fetchMock = vi.fn(async (url, options) => {
      expect(options.headers.Authorization).toBe('Bearer scoped-token')
      if (url === '/api/auth/check') return jsonResponse({ valid: true, scopes: ['bucket:list', 'object:list'] })
      return url === '/api/buckets' ? jsonResponse(['demo']) : jsonResponse({ items: [] })
    })
    vi.stubGlobal('fetch', fetchMock)

    await loadBuckets()
    await openBucket('outside')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await openBucket('demo')

    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(browseState.buckets).toEqual(['demo'])
  })

  it('discards list responses from the previous token', async () => {
    setToken('old-token')
    const fetchMock = vi.fn(async (url) => url === '/api/buckets'
      ? jsonResponse(['demo'])
      : jsonResponse({ valid: true, scopes: ['bucket:list', 'object:list'] }))
    vi.stubGlobal('fetch', fetchMock)
    await loadBuckets()

    const responses = []
    fetchMock.mockImplementation(async () => new Promise(resolve => responses.push(resolve)))
    const oldPage = openBucket('demo')
    const oldBuckets = loadBuckets()
    setToken('new-token')
    expect(browseState.bucket).toBe('')
    expect(browseState.items).toEqual([])
    expect(browseState.buckets).toEqual([])

    fetchMock.mockImplementation(async (url) => url === '/api/buckets'
      ? jsonResponse(['new-bucket'])
      : jsonResponse({ valid: true, scopes: ['bucket:list', 'object:list'] }))
    await loadBuckets()
    responses[0](jsonResponse({ items: [{ key: 'old-file' }] }))
    responses[1](jsonResponse(['old-bucket']))
    await Promise.all([oldPage, oldBuckets])

    expect(browseState.items).toEqual([])
    expect(browseState.buckets).toEqual(['new-bucket'])
    expect(browseState.loading).toBe(false)
  })

  it('opens a bucket and paginates object lists', async () => {
    setToken('valid-token')
    const fetchMock = vi.fn(async (url) => {
      const parsed = new URL(url, 'http://localhost')
      if (parsed.pathname === '/api/buckets') return jsonResponse(['demo'])
      if (parsed.pathname === '/api/auth/check') return jsonResponse({ valid: true, scopes: ['bucket:list', 'object:list'] })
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

    await loadBuckets()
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
    setToken('valid-token')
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

  it('starts in an authorized prefix and prevents navigation above it', async () => {
    setToken('scoped-token')
    const fetchMock = vi.fn(async (url) => {
      if (url === '/api/buckets') return jsonResponse(['demo'])
      if (url === '/api/auth/check') {
        return jsonResponse({ valid: true, scopes: ['bucket:list', 'object:list'], allow_prefixes: { demo: ['team/a', 'team/b'] } })
      }
      return jsonResponse({ items: [] })
    })
    vi.stubGlobal('fetch', fetchMock)
    await loadBuckets()
    await openBucket('demo')
    expect(browseState.prefix).toBe('team/a')
    expect(canGoUp.value).toBe(false)
    expect(fetchMock.mock.lastCall[0]).toContain('prefix=team%2Fa')

    goUp()
    enterDir('team/ab')
    expect(fetchMock).toHaveBeenCalledTimes(3)
    await enterDir('team/a/sub')
    expect(canGoUp.value).toBe(true)
    await goUp()
    expect(browseState.prefix).toBe('team/a')
    await enterDir('team/b')
    expect(browseState.prefix).toBe('team/b')
  })
})
