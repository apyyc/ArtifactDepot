// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, expect, it, vi } from 'vitest'
import { browseState } from '../../src/stores/browse'
import { downloadDir, downloadFile, downloadSelection } from '../../src/stores/download'
import { setToken } from '../../src/stores/session'

afterEach(() => {
  vi.restoreAllMocks()
  setToken('')
})

it('submits native downloads with the token only in the POST body', () => {
  const forms = []
  vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function () {
    expect(this.method).toBe('post')
    expect(this.isConnected).toBe(true)
    const data = new FormData(this)
    expect(data.get('token')).toBe('secret')
    expect(data.get('bucket')).toBe('demo')
    forms.push([this.getAttribute('action'), data])
  })
  setToken('secret')
  browseState.bucket = 'demo'
  downloadFile('报告 & 1.txt')
  downloadDir('资料/')
  downloadSelection(['one', 'two'])
  expect(forms.map(([url]) => url)).toEqual([
    '/api/objects/download', '/api/objects/download-bulk', '/api/objects/download-selection',
  ])
  expect(forms[0][1].get('key')).toBe('报告 & 1.txt')
  expect(forms[1][1].get('prefix')).toBe('资料')
  expect(forms[2][1].getAll('keys')).toEqual(['one', 'two'])
  expect(document.querySelector('form')).toBeNull()
})
