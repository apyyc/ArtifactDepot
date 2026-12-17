// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'

import TokensView from '../../src/views/TokensView.vue'
import { publicCatalog, identity, setToken } from '../../src/stores/session'
import { tokensState } from '../../src/stores/tokens'

const CATALOG = {
  permissions: [
    { key: 'object:list', group: '对象读', method: 'GET', path: '/api/objects/list', label: '列对象', write: false },
    { key: 'object:upload', group: '对象写', method: 'POST', path: '/api/objects', label: '上传', write: true },
  ],
  roles: [
    { key: 'user', label: '用户', scopes: ['object:list'] },
    { key: 'operator', label: '操作员', scopes: ['object:list', 'object:upload'] },
    { key: 'custom', label: '自定义', scopes: [] },
  ],
  default_role: 'user',
  public: [{ method: 'GET', path: '/health' }],
}

beforeEach(() => {
  publicCatalog.value = CATALOG
  setToken('admin')
  identity.value = { valid: true, is_admin: true }
  Object.assign(tokensState, {
    tokens: [],
    reveal: false,
    loading: false,
    expanded: [],
    availableBuckets: ['demo', 'proj'],
    bucketsLoaded: true,
    bucketsLoading: false,
    bucketError: '',
    selectedBuckets: [],
    allBuckets: true,
    bucketText: '',
    prefixText: '',
    user: '',
    role: 'user',
    expiresDate: '',
    expiresHour: '00',
    expiresMinute: '00',
    description: '',
    scopes: [],
    generating: false,
    resultToken: '',
    resultVisible: false,
    scopeInfo: '',
    reloadInfo: '',
    catalogError: '',
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  publicCatalog.value = null
  setToken('')
})

describe('TokensView', () => {
  it('creates tokens with a selected local expiry or with no expiry after clearing it', async () => {
    tokensState.user = 'tester'
    tokensState.allBuckets = false
    tokensState.selectedBuckets = ['demo']
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: {} })))
    vi.stubGlobal('fetch', fetchMock)
    const wrapper = mount(TokensView)
    const date = wrapper.get('input[type="date"]')
    const hour = wrapper.get('select[aria-label="过期小时"]')
    const minute = wrapper.get('select[aria-label="过期分钟"]')
    const button = (text) => wrapper.findAll('button').find((item) => item.text() === text)

    expect(hour.element.disabled).toBe(true)
    await date.setValue('2030-07-12')
    await hour.setValue('15')
    await minute.setValue('45')
    await button('创建 Token').trigger('click')
    await flushPromises()

    await button('清除过期时间').trigger('click')
    expect(date.element.value).toBe('')
    await button('创建 Token').trigger('click')
    await flushPromises()

    const requests = fetchMock.mock.calls
      .filter(([url, options]) => url === '/api/tokens' && options.method === 'POST')
      .map(([, options]) => JSON.parse(options.body).expires_at)
    expect(requests).toEqual([new Date(2030, 6, 12, 15, 45).toISOString(), ''])
    wrapper.unmount()
  })

  it('renders the permission catalog and applies the default role preset', async () => {
    const wrapper = mount(TokensView)
    await nextTick()

    expect(wrapper.text()).toContain('对象读')
    expect(wrapper.text()).toContain('GET /api/objects/list')
    expect(wrapper.text()).toContain('公开接口（无需 token，始终可用）')
    expect(tokensState.scopes).toEqual(['object:list'])
    const options = wrapper.findAll('#tkRole option').map((option) => option.text())
    expect(options).toContain('user — 用户')
    expect(options).toContain('operator — 操作员')
  })

  it('selects all scopes and filters read/write scopes', async () => {
    const wrapper = mount(TokensView)
    await nextTick()

    const button = (text) => wrapper.findAll('button').find((item) => item.text() === text)
    await button('全选').trigger('click')
    expect(tokensState.scopes).toEqual(['object:list', 'object:upload'])

    await button('仅勾选读').trigger('click')
    expect(tokensState.scopes).toEqual(['object:list'])
  })

  it('updates the scope preview when buckets and prefixes change', async () => {
    const wrapper = mount(TokensView)
    await nextTick()

    expect(wrapper.find('#tkScopePreview').text()).toContain('未限制（全部 bucket）')
    expect(wrapper.find('#tkScopePreview').classes()).toContain('warn')

    const demo = wrapper.findAll('input.tkBucket')[0]
    await demo.setValue(true)
    await nextTick()

    expect(tokensState.selectedBuckets).toEqual(['demo'])
    expect(tokensState.allBuckets).toBe(false)
    expect(wrapper.find('#tkScopePreview').text()).toContain('bucket=demo')

    tokensState.prefixText = 'proj:dir/'
    await nextTick()
    expect(wrapper.find('#tkScopePreview').text()).toContain('前缀所属 bucket 不在白名单：proj')
  })

  it('shows the env administrator as a read-only record', async () => {
    tokensState.tokens = [{
      user: 'admin', token: '********', role: 'admin', scopes: ['object:list'],
      is_env_admin: true, enabled: true, expired: false,
    }]
    const wrapper = mount(TokensView)
    const row = wrapper.get('#tokensBody tr')
    expect(row.text()).toContain('********')
    expect(row.text()).toContain('环境配置')
    expect(row.text()).toContain('永久')
    expect(row.text()).not.toContain('移除')
    expect(wrapper.get('#admToken').attributes('type')).toBe('password')
    wrapper.unmount()
  })

  it('edits a masked record without sending its displayed token', async () => {
    const record = {
      record_id: 'editable-id', user: 'Alice', token: 'al****9876',
      role: 'custom', scopes: ['object:list'],
    }
    tokensState.tokens = [record]
    tokensState.grantableScopes = ['object:list', 'object:upload']
    const fetchMock = vi.fn(async (url) => new Response(JSON.stringify({
      data: url === '/api/tokens' ? {
        [record.token]: { ...record, scopes: ['object:list', 'object:upload'] },
      } : {},
    })))
    vi.stubGlobal('fetch', fetchMock)
    const wrapper = mount(TokensView)
    const dialog = wrapper.get('dialog').element
    dialog.showModal = () => { dialog.open = true }
    dialog.close = () => { dialog.open = false }

    await wrapper.findAll('#tokensBody button').find(button => button.text() === '编辑权限').trigger('click')
    expect(dialog.open).toBe(true)
    expect(wrapper.get('dialog').text()).toContain(record.token)
    await wrapper.get('dialog input[value="object:upload"]').setValue(true)
    await wrapper.get('dialog form').trigger('submit')
    await flushPromises()

    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/tokens/by-id/editable-id/scopes')
    expect(options.method).toBe('PATCH')
    expect(JSON.parse(options.body)).toEqual({ scopes: ['object:list', 'object:upload'] })
    expect(wrapper.get('#tokensBody').text()).toContain('2 项')
    expect(dialog.open).toBe(false)
    wrapper.unmount()
  })

  it('renders token rows and expands scope details', async () => {
    tokensState.tokens = [{
      user: 'admin',
      token: 'ad****in',
      role: 'user',
      scopes: ['object:list'],
      allow_buckets: ['demo'],
      allow_prefixes: {},
      expires_at: '',
      enabled: true,
      expired: false,
      description: '测试用途',
    }]
    const wrapper = mount(TokensView)
    await nextTick()

    expect(wrapper.find('#tokensBody').text()).toContain('admin')
    expect(wrapper.find('#tokensBody').text()).toContain('有效')
    expect(wrapper.find('#tokensBody').text()).toContain('bucket=demo')

    await wrapper.find('.tk-scope-toggle').trigger('click')
    await nextTick()

    expect(wrapper.find('.tk-detail').exists()).toBe(true)
    expect(wrapper.find('.tk-detail-cell').text()).toContain('列对象')
    expect(wrapper.find('.tk-detail-cell').text()).toContain('测试用途')
  })
})
