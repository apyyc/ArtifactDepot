// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, describe, expect, it, vi } from 'vitest'

import { ApiError, request } from '../../src/api/client'

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('api client', () => {
  it('sends token as Authorization header and parses JSON', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ code: 0, data: { ok: true } }))
    vi.stubGlobal('fetch', fetchMock)

    const body = await request('/api/example', { token: 'secret-token' })

    expect(body.data.ok).toBe(true)
    const [url, opts] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/example')
    expect(opts.headers.Authorization).toBe('Bearer secret-token')
    expect(opts.cache).toBe('no-store')
  })

  it('serializes object bodies as JSON', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ code: 0 }))
    vi.stubGlobal('fetch', fetchMock)

    await request('/api/example', { method: 'POST', body: { value: 1 } })

    const [, opts] = fetchMock.mock.calls[0]
    expect(opts.headers['Content-Type']).toBe('application/json')
    expect(opts.body).toBe('{"value":1}')
  })

  it('keeps FormData body untouched', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ code: 0 }))
    vi.stubGlobal('fetch', fetchMock)
    const form = new FormData()
    form.append('key', 'value')

    await request('/api/upload', { method: 'POST', body: form })

    const [, opts] = fetchMock.mock.calls[0]
    expect(opts.body).toBe(form)
    expect(opts.headers['Content-Type']).toBeUndefined()
  })

  it('throws ApiError with status and backend detail', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ detail: '权限不足' }, 403))
    vi.stubGlobal('fetch', fetchMock)

    await expect(request('/api/example')).rejects.toMatchObject({
      name: 'ApiError',
      message: '权限不足',
      status: 403,
    })
    await expect(request('/api/example')).rejects.toBeInstanceOf(ApiError)
  })

  it('returns null from checkToken for invalid tokens', async () => {
    const { checkToken } = await import('../../src/api/client')
    const fetchMock = vi.fn(async () => jsonResponse({ code: 0, data: { valid: false } }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(checkToken('bad')).resolves.toBeNull()
  })
})
