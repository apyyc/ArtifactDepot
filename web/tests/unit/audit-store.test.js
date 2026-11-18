// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { toastState } from '../../src/composables/useToast'
import { auditState, runAudit } from '../../src/stores/audit'
import { setToken, settings } from '../../src/stores/session'

function jsonResponse(data) {
  return new Response(JSON.stringify({ code: 0, message: 'success', data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

let fetchMock

beforeEach(() => {
  Object.assign(auditState, {
    bucket: '',
    key: '',
    actor: '',
    since: '',
    rows: [],
    loading: false,
    loaded: false,
  })
  settings.ui.audit_page_size = 800
  setToken('admin')
  toastState.text = ''
  fetchMock = vi.fn(async () => jsonResponse([]))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  setToken('')
})

describe('audit store', () => {
  it('sends filters and limit, then shows newest rows first', async () => {
    auditState.bucket = 'demo'
    auditState.key = 'a.txt'
    auditState.actor = 'tester'
    auditState.since = '2026-01-01'
    fetchMock.mockResolvedValueOnce(jsonResponse([
      { time: '2026-01-01T00:00:00Z', action: 'upload' },
      { time: '2026-01-02T00:00:00Z', action: 'download' },
    ]))

    await runAudit()

    const url = String(fetchMock.mock.calls[0][0])
    expect(url).toContain('bucket=demo')
    expect(url).toContain('key=a.txt')
    expect(url).toContain('actor=tester')
    expect(url).toContain('since=2026-01-01')
    expect(url).toContain('limit=800')
    expect(auditState.loaded).toBe(true)
    expect(auditState.rows.map((row) => row.action)).toEqual(['download', 'upload'])
  })

  it('requires a token before querying', async () => {
    setToken('')
    await runAudit()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(toastState.text).toContain('请输入管理员令牌')
  })
})
