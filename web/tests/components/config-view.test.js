// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import ConfigView from '../../src/views/ConfigView.vue'
import { configState } from '../../src/stores/config'
import { identity, setToken } from '../../src/stores/session'
import { activeTab } from '../../src/stores/ui'

const SNAPSHOT = {
  path: '/tmp/cfg.json',
  exists: true,
  error: '',
  groups: ['基础', '界面', '网络与安全'],
  schema: [
    { key: 'ui_enabled', label: '启用网页 UI', group: '界面', type: 'bool', default: true, restart: false, description: '' },
    { key: 'ui.file_page_size', label: '文件列表每页条数', group: '界面', type: 'int', min: 10, max: 1000, default: 200, restart: false, description: '每页条数' },
    { key: 'port', label: '监听端口', group: '基础', type: 'int', min: 1, max: 65535, default: 8004, restart: true, description: '' },
    { key: 'access_token', label: '管理员共享令牌', group: '网络与安全', type: 'secret', default: '', restart: false, description: '' },
    { key: 'allowed_hosts', label: '白名单', group: '网络与安全', type: 'list', default: ['*'], restart: false, description: '' },
  ],
  values: {},
  effective: { ui: { file_page_size: 100 }, access_token: '********' },
  sources: { 'ui.file_page_size': '.env' },
  overridden: ['ui.file_page_size'],
  restart_required: ['port'],
  warnings: [],
}

beforeEach(() => {
  activeTab.value = 'browse'
  setToken('admin')
  identity.value = { valid: true, is_admin: true }
  configState.snapshot = SNAPSHOT
  configState.path = '/tmp/cfg.json'
  configState.info = '已加载 5 项配置'
  configState.loading = false
  configState.saving = false
  configState.formValues = {
    ui_enabled: true,
    'ui.file_page_size': '50',
    port: '8004',
    access_token: '',
    allowed_hosts: 'a, b',
  }
})

afterEach(() => {
  configState.snapshot = null
  configState.formValues = {}
  setToken('')
})

describe('ConfigView', () => {
  it('renders grouped fields with badges and descriptions', () => {
    const wrapper = mount(ConfigView)

    expect(wrapper.find('#cfgPath').text()).toBe('/tmp/cfg.json')
    expect(wrapper.find('#cfgInfo').text()).toContain('已加载 5 项配置')
    expect(wrapper.findAll('.cfg-field')).toHaveLength(5)
    expect(wrapper.find('.cfg-group h4').text()).toBe('基础')
    expect(wrapper.text()).toContain('需重启')
    expect(wrapper.text()).toContain('被 .env 覆盖')
    expect(wrapper.text()).toContain('当前生效：100')
    expect(wrapper.find('input[type="checkbox"]').element.checked).toBe(true)
    const numberValues = wrapper.findAll('input[type="number"]').map((input) => input.element.value)
    expect(numberValues).toContain('50')
    expect(numberValues).toContain('8004')
    expect(wrapper.find('input[type="password"]').attributes('placeholder'))
      .toBe('已设置，留空表示保持原值')
  })

  it('uses text inputs for list values', () => {
    const wrapper = mount(ConfigView)
    const textInputs = wrapper.findAll('input[type="text"]').map((input) => input.element.value)
    expect(textInputs).toContain('a, b')
  })
})
