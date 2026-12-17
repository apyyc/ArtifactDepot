// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import AuditView from '../../src/views/AuditView.vue'
import { auditState } from '../../src/stores/audit'
import { identity, setToken } from '../../src/stores/session'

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
  setToken('admin')
  identity.value = { valid: true, is_admin: true }
})

describe('AuditView', () => {
  it('renders audit rows', () => {
    auditState.loaded = true
    auditState.rows = [{
      time: '2026-01-01 00:00:00',
      action: 'upload',
      bucket: 'demo',
      key: 'a.txt',
      actor: 'tester',
      ip: '127.0.0.1',
      public_ip: '10.0.0.1',
      size: 1024,
    }]

    const wrapper = mount(AuditView)

    expect(wrapper.find('#auditBody').text()).toContain('upload')
    expect(wrapper.find('#auditBody').text()).toContain('demo')
    expect(wrapper.find('#auditBody').text()).toContain('tester')
    expect(wrapper.find('#auditBody').text()).toContain('1.0 KB')
  })

  it('shows the empty state after a query', () => {
    auditState.loaded = true
    const wrapper = mount(AuditView)
    expect(wrapper.find('#auditBody').text()).toContain('（无记录）')
  })
})
