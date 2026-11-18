// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { toastState } from '../../src/composables/useToast'
import { browseState } from '../../src/stores/browse'
import {
  generatePresign,
  openPresign,
  pkgStateLabel,
  presignState,
} from '../../src/stores/presign'
import { setToken } from '../../src/stores/session'

function jsonResponse(data) {
  return new Response(JSON.stringify({ code: 0, message: 'success', data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

let fetchMock

beforeEach(() => {
  browseState.bucket = 'demo'
  setToken('admin')
  toastState.text = ''
  Object.assign(presignState, {
    visible: false,
    key: '',
    kind: 'file',
    result: '',
    resultVisible: false,
    note: '',
    noteVisible: false,
    busy: false,
    mode: 'time',
    count: 1,
    countMin: 1,
    countMax: 10,
    hours: 1,
    hoursMin: 0.1,
    hoursMax: 168,
    config: {
      count_min: 1,
      count_max: 10,
      expire_min_seconds: 60,
      expire_max_seconds: 604800,
    },
    packageConfig: { supported: false, enabled: false, allow_directory: false },
  })
  fetchMock = vi.fn(async () => jsonResponse({}))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  setToken('')
})

describe('presign package labels', () => {
  it('maps package states to Chinese labels', () => {
    expect(pkgStateLabel({ state: 'ready' })).toBe('已完成')
    expect(pkgStateLabel({ state: 'queued' })).toBe('排队中')
    expect(pkgStateLabel({ state: 'scanning', phase: 'scanning' })).toBe('扫描目录中')
    expect(pkgStateLabel({ state: 'scanning', phase: 'scanning', files_total: 2 })).toBe('打包中')
    expect(pkgStateLabel({ state: 'invalid' })).toBe('链接已失效')
  })
})

describe('presign store', () => {
  it('opens a file link with server limits', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({
      count_min: 2,
      count_max: 5,
      expire_min_seconds: 3600,
      expire_max_seconds: 7200,
    }))

    await openPresign('a.bin', 'file')

    expect(presignState.visible).toBe(true)
    expect(presignState.kind).toBe('file')
    expect(presignState.countMin).toBe(2)
    expect(presignState.countMax).toBe(5)
    expect(presignState.hoursMin).toBe(1)
    expect(presignState.hoursMax).toBe(2)
  })

  it('refuses a directory link when the server lacks package support', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ count_min: 1, count_max: 10 }))

    await openPresign('dir/', 'dir')

    expect(presignState.visible).toBe(false)
    expect(toastState.text).toContain('不支持目录打包链接')
  })

  it('validates count before calling the API', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ count_min: 1, count_max: 10 }))
    await openPresign('a.bin', 'file')
    presignState.mode = 'count'
    presignState.count = 99
    fetchMock.mockClear()

    await generatePresign()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(toastState.text).toContain('次数需在 1-10 之间')
  })

  it('generates a file link and exposes the copied URL', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ count_min: 1, count_max: 10 }))
    await openPresign('a.bin', 'file')
    fetchMock.mockResolvedValueOnce(jsonResponse({ url: '/d?tk=x', kind: 'file' }))

    await generatePresign()

    expect(presignState.resultVisible).toBe(true)
    expect(presignState.result).toBe(window.location.origin + '/d?tk=x')
    expect(toastState.text).toBe('链接已生成')
  })

  it('revokes the link when an old server ignores kind=dir', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({
      count_min: 1,
      count_max: 10,
      package: { enabled: true, allow_directory: true },
    }))
    await openPresign('dir/', 'dir')
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: 'l1', url: '/d?tk=x', kind: 'file' }))
    fetchMock.mockResolvedValueOnce(jsonResponse({}))

    await generatePresign()

    expect(presignState.resultVisible).toBe(false)
    expect(presignState.noteVisible).toBe(true)
    expect(presignState.note).toContain('本次创建的无效链接已尝试撤销')
    const revokeCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/revoke'))
    expect(revokeCall).toBeTruthy()
  })
})
