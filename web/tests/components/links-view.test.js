// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import LinksView from '../../src/views/LinksView.vue'
import { linksState } from '../../src/stores/links'
import { identity, setToken } from '../../src/stores/session'

beforeEach(() => {
  linksState.items = []
  linksState.loaded = false
  linksState.loading = false
  setToken('admin')
  identity.value = { valid: true, is_admin: true }
})

afterEach(() => {
  setToken('')
})

describe('LinksView', () => {
  it('renders file and directory links with package state', () => {
    linksState.loaded = true
    linksState.items = [
      {
        id: 'l1',
        created_by: 'admin',
        bucket: 'demo',
        key: 'a.bin',
        kind: 'file',
        mode: 'count',
        max_uses: 3,
        remaining: 2,
        created_at: '2026-01-01T00:00:00Z',
        url: '/d?tk=1',
        revoked: false,
      },
      {
        id: 'l2',
        created_by: 'admin',
        bucket: 'demo',
        key: 'dir',
        kind: 'dir',
        mode: 'permanent',
        created_at: '2026-01-02T00:00:00Z',
        url: '/d?tk=2',
        revoked: false,
        package_state: 'ready',
      },
    ]

    const wrapper = mount(LinksView)

    expect(wrapper.text()).toContain('demo/a.bin')
    expect(wrapper.text()).toContain('次数 3')
    expect(wrapper.text()).toContain('2 次')
    expect(wrapper.text()).toContain('有效')
    expect(wrapper.text()).toContain('demo/dir/')
    expect(wrapper.text()).toContain('目录 ZIP')
    expect(wrapper.text()).toContain('目录包：包就绪')
    expect(wrapper.findAll('#lkTbl tbody tr')).toHaveLength(2)
  })

  it('shows the empty state only after a query', async () => {
    linksState.loaded = false
    const wrapper = mount(LinksView)
    expect(wrapper.text()).not.toContain('（无链接）')

    linksState.loaded = true
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('（无链接）')
  })
})
