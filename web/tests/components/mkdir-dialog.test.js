// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

import MkdirDialog from '../../src/components/browse/MkdirDialog.vue'
import { browseState } from '../../src/stores/browse'
import { setToken } from '../../src/stores/session'

function jsonResponse(data) {
  return new Response(JSON.stringify({ code: 0, message: 'success', data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

let fetchMock

beforeEach(() => {
  setToken('admin')
  browseState.bucket = 'demo'
  browseState.prefix = 'dir'
  browseState.items = []
  fetchMock = vi.fn(async (url) => {
    const parsed = new URL(url, 'http://localhost')
    if (parsed.pathname === '/api/objects/list') {
      return jsonResponse({ items: [], total: 0, truncated: false })
    }
    return jsonResponse({})
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  setToken('')
})

describe('MkdirDialog', () => {
  it('creates a directory under the current prefix', async () => {
    const wrapper = mount(MkdirDialog, { props: { visible: true } })
    await flushPromises()

    await wrapper.find('input').setValue('任务1/交付物')
    const create = wrapper.findAll('button').find((button) => button.text() === '创建')
    await create.trigger('click')
    await flushPromises()

    const call = fetchMock.mock.calls.find(([url]) => String(url).includes('/api/objects/mkdir'))
    expect(call).toBeTruthy()
    expect(JSON.parse(call[1].body)).toEqual({
      bucket: 'demo',
      key: 'dir/任务1/交付物',
    })
    expect(wrapper.emitted('update:visible').at(-1)).toEqual([false])
  })
})
