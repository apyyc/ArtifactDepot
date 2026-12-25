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
