// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { resolveConfirm } from '../../src/composables/useConfirm'
import {
  linkCanRevoke,
  linkKeyText,
  linkModeText,
  linkRemainingText,
  linkStatusStyle,
  linkStatusText,
  linksState,
  loadLinks,
  packageStateLabel,
  revokeLink,
} from '../../src/stores/links'
import { setToken } from '../../src/stores/session'

function jsonResponse(data) {
  return new Response(JSON.stringify({ code: 0, message: 'success', data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

let fetchMock

beforeEach(() => {
  linksState.items = []
  linksState.loading = false
  linksState.loaded = false
  setToken('admin')
  fetchMock = vi.fn(async () => jsonResponse([]))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  setToken('')
})

describe('link helpers', () => {
  it('formats modes and remaining uses', () => {
    expect(linkModeText({ mode: 'count', max_uses: 3 })).toBe('次数 3')
    expect(linkModeText({ mode: 'permanent' })).toBe('永久')
    const createdAt = '2026-01-01T00:00:00Z'
    expect(linkModeText({
      mode: 'time',
      created_at: createdAt,
      expires: Date.parse(createdAt) / 1000 + 3600,
    })).toBe('时效 1 小时')
    expect(linkRemainingText({ mode: 'count', remaining: 2 })).toBe('2 次')
    expect(linkRemainingText({ mode: 'time' })).toBe('—')
  })

  it('describes status and revoke eligibility', () => {
    expect(linkStatusText({ revoked: true })).toBe('已作废')
    expect(linkStatusText({ mode: 'count', remaining: 0 })).toBe('已用完')
    expect(linkStatusText({ mode: 'time' })).toBe('有效')
    expect(linkStatusStyle({ revoked: true })).toContain('f56c6c')
    expect(linkStatusStyle({ mode: 'time' })).toContain('67c23a')
    expect(linkCanRevoke({ mode: 'time' })).toBe(true)
    expect(linkCanRevoke({ revoked: true })).toBe(false)
    expect(linkCanRevoke({ mode: 'count', remaining: 0 })).toBe(false)
  })

  it('formats keys and package states', () => {
    expect(linkKeyText({ bucket: 'demo', key: 'a.bin' })).toBe('demo/a.bin')
    expect(linkKeyText({ bucket: 'demo', key: 'dir', kind: 'dir' })).toBe('demo/dir/')
    expect(packageStateLabel('ready')).toBe('包就绪')
    expect(packageStateLabel('scanning')).toBe('扫描中')
    expect(packageStateLabel('unknown')).toBe('unknown')
  })
})

describe('links store', () => {
  it('loads links sorted by creation time descending', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([
      { id: 'old', created_at: '2026-01-01T00:00:00Z' },
      { id: 'new', created_at: '2026-02-01T00:00:00Z' },
    ]))

    await loadLinks()

    expect(linksState.loaded).toBe(true)
    expect(linksState.items.map((item) => item.id)).toEqual(['new', 'old'])
  })

  it('revokes a link after confirmation', async () => {
    fetchMock.mockResolvedValue(jsonResponse([]))
    const promise = revokeLink('l1')
    await Promise.resolve()
    resolveConfirm(true)
    await promise

    const revokeCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/revoke'))
    expect(revokeCall).toBeTruthy()
    expect(revokeCall[1].method).toBe('POST')
  })
})
