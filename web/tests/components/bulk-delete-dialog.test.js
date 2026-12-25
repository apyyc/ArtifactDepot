// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

import BulkDeleteDialog from '../../src/components/browse/BulkDeleteDialog.vue'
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
  browseState.prefix = 'dir1/sub'
  browseState.items = []
  browseState.total = 0
  browseState.truncated = false
  browseState.offset = 0

  fetchMock = vi.fn(async (url, options) => {
    const parsed = new URL(url, 'http://localhost')
    if (parsed.pathname === '/api/objects/bulk-delete') {
      const body = JSON.parse(options.body)
      if (body.dry_run) {
        return jsonResponse({ files: 2, dirs: 1, bytes: 2048, errors: [] })
      }
      return jsonResponse({ files: 2, dirs: 0, bytes: 2048, errors: [] })
    }
    if (parsed.pathname === '/api/objects/list') {
      return jsonResponse({ items: [], total: 0, truncated: false })
    }
    if (parsed.pathname === '/api/buckets') return jsonResponse(['demo'])
    return jsonResponse({})
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  setToken('')
})

describe('BulkDeleteDialog', () => {
  it('previews, requires the exact directory name, then deletes', async () => {
    const wrapper = mount(BulkDeleteDialog, {
      props: { visible: false, mode: 'all' },
    })

    await wrapper.setProps({ visible: true })
    await flushPromises()

    expect(wrapper.text()).toContain('清空目录全部内容')
    expect(wrapper.text()).toContain('将删除 2 个文件、1 个目录，共 2.0 KB')
    const button = wrapper.find('#bulkDoBtn')
    expect(button.element.disabled).toBe(true)

    await wrapper.find('input').setValue('sub')
    expect(button.element.disabled).toBe(false)
    expect(wrapper.text()).toContain('名称匹配，可以执行删除')

    await button.trigger('click')
    await flushPromises()

    expect(wrapper.emitted('update:visible').at(-1)).toEqual([false])
    const deleteCall = fetchMock.mock.calls.find(([url, options]) => {
      if (!String(url).includes('/api/objects/bulk-delete')) return false
      const body = JSON.parse(options.body)
      return body.dry_run === false
    })
    expect(deleteCall).toBeTruthy()
    expect(JSON.parse(deleteCall[1].body)).toMatchObject({
      bucket: 'demo',
      prefix: 'dir1/sub',
      mode: 'all',
      confirm: 'sub',
    })
  })

  it('keeps the confirm button disabled when the name does not match', async () => {
    const wrapper = mount(BulkDeleteDialog, {
      props: { visible: false, mode: 'files' },
    })
    await wrapper.setProps({ visible: true })
    await flushPromises()

    await wrapper.find('input').setValue('wrong')
    expect(wrapper.find('#bulkDoBtn').element.disabled).toBe(true)
    expect(wrapper.text()).toContain('名称不匹配')
  })
})

it('warns about recursive bucket cleanup and requires the bucket name', async () => {
  browseState.prefix = ''
  const wrapper = mount(BulkDeleteDialog, { props: { mode: 'all' } })
  await wrapper.setProps({ visible: true })
  await flushPromises()
  expect(wrapper.text()).toContain('正在清空整个存储桶')
  expect(wrapper.text()).toContain('桶名「demo」')
  expect(wrapper.get('#bulkDoBtn').element.disabled).toBe(true)
  wrapper.unmount()
})
