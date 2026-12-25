// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import BrowseToolbar from '../../src/components/browse/BrowseToolbar.vue'
import { browseState } from '../../src/stores/browse'

it('expands long paths and only links permitted ancestors', async () => {
  Object.assign(browseState, { bucket: 'demo', prefix: 'a/b/c/d', prefixes: { demo: ['a/b'] } })
  const wrapper = mount(BrowseToolbar)
  await wrapper.get('[aria-label="展开完整路径"]').trigger('click')
  expect(wrapper.findAll('nav button').map(b => b.text())).toEqual(['↑', 'b', 'c', '↻'])
  await wrapper.get('nav button').trigger('click')
  expect(browseState.prefix).toBe('a/b/c')
  expect(wrapper.get('[aria-current]').text()).toBe('c')
  wrapper.unmount()
})

it('switches actions for loaded selections and clears on Escape and navigation', async () => {
  const { default: BrowseView } = await import('../../src/views/BrowseView.vue')
  const { identity } = await import('../../src/stores/session')
  identity.value = { scopes: ['bucket:list', 'object:list', 'object:download'] }
  Object.assign(browseState, {
    bucket: 'demo', prefix: '', items: [{ key: 'a', name: 'a' }], truncated: true, total: 9,
  })
  const wrapper = mount(BrowseView, {
    global: { stubs: { BucketBar: true, BulkDeleteDialog: true, MkdirDialog: true } },
  })
  const all = wrapper.get('thead input')
  expect(wrapper.text()).not.toContain('下载所选')
  await all.setValue(true)
  expect(wrapper.text()).toContain('已加载 1 / 9 项')
  expect(wrapper.text()).not.toContain('删除所选')
  expect(wrapper.find('#downloadDirBtn').exists()).toBe(false)
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  await wrapper.vm.$nextTick()
  expect(all.element.checked).toBe(false)
  await all.setValue(true)
  browseState.prefix = 'new'
  await wrapper.vm.$nextTick()
  expect(wrapper.find('#downloadDirBtn').exists()).toBe(true)
  wrapper.unmount()
})
