// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

import App from '../../src/App.vue'
import { activeTab, initialBucket } from '../../src/stores/ui'
import { setToken } from '../../src/stores/session'

function okResponse(data = {}) {
  return new Response(JSON.stringify({ code: 0, message: 'success', data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

beforeEach(() => {
  activeTab.value = 'browse'
  initialBucket.value = ''
  setToken('')
  window.history.replaceState({}, '', '/')
  vi.stubGlobal('fetch', vi.fn(async () => okResponse({})))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('App shell', () => {
  it('renders all tabs and switches the active view', async () => {
    const wrapper = mount(App)
    await flushPromises()

    const buttons = wrapper.findAll('.tabs button')
    expect(buttons.map((button) => button.text())).toEqual([
      '浏览', '签名链接', 'Token 管理', '审计', '配置', '关于',
    ])
    expect(buttons[0].classes()).toContain('active')
    expect(wrapper.find('#sec-browse').element.style.display).not.toBe('none')
    expect(wrapper.find('#sec-tokens').element.style.display).toBe('none')

    await buttons[2].trigger('click')

    expect(activeTab.value).toBe('tokens')
    expect(buttons[2].classes()).toContain('active')
    expect(wrapper.find('#sec-browse').element.style.display).toBe('none')
    expect(wrapper.find('#sec-tokens').element.style.display).not.toBe('none')
    expect(wrapper.find('#admToken').exists()).toBe(true)
    wrapper.unmount()
  })

  it('shows project information without a token and keeps external links private', async () => {
    const wrapper = mount(App)
    await flushPromises()
    const about = wrapper.get('#sec-about')
    expect(about.element.style.display).toBe('none')
    await wrapper.get('[data-t="about"]').trigger('click')
    expect(about.element.style.display).not.toBe('none')
    expect(about.text()).not.toContain('运行版本')
    expect(about.text()).toContain('应用场景')
    expect(about.text()).toContain('Apache License 2.0')
    expect(about.get('a').attributes('href')).toBe('https://github.com/apyyc/ArtifactDepot')
    for (const link of about.findAll('a[target="_blank"]')) {
      expect(link.attributes('rel')).toBe('noopener noreferrer')
    }
    await wrapper.get('[data-t="browse"]').trigger('click')
    expect(about.element.style.display).toBe('none')
    wrapper.unmount()
  })

  it('shows the running server version from public settings', async () => {
    fetch.mockResolvedValueOnce(okResponse({ version: '1.2.3' }))
    const wrapper = mount(App)
    await flushPromises()
    await wrapper.get('[data-t="about"]').trigger('click')
    expect(wrapper.get('#sec-about').text()).toContain('运行版本 1.2.3')
    expect(fetch).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('keeps all five protected tabs closed until the current token passes validation', async () => {
    vi.useFakeTimers()
    let finishOldCheck
    fetch.mockImplementation(async (url, options) => {
      if (url !== '/api/auth/check') return okResponse({})
      if (options.headers.Authorization === 'Bearer old') {
        return new Promise(resolve => { finishOldCheck = resolve })
      }
      return okResponse({ valid: false, scopes: ['admin:*'] })
    })
    const wrapper = mount(App)
    const content = '#bucketList, #dropZoneCard, #lkTbl, #tokensBody, #tkRole, #auditBody, #cfgForm'
    expect(wrapper.find(content).exists()).toBe(false)
    await wrapper.get('#upToken').setValue('old')
    await vi.advanceTimersByTimeAsync(400)
    await wrapper.get('#upToken').setValue('invalid')
    await vi.advanceTimersByTimeAsync(400)
    finishOldCheck(okResponse({ valid: true, is_admin: true }))
    await flushPromises()
    expect(wrapper.find(content).exists()).toBe(false)
    expect(wrapper.text()).toContain('令牌无效')
    await wrapper.get('[data-t="about"]').trigger('click')
    expect(wrapper.get('#sec-about').element.style.display).not.toBe('none')
    expect(wrapper.find(content).exists()).toBe(false)
    expect(fetch.mock.calls.every(([url]) => url.startsWith('/api/auth/'))).toBe(true)
    wrapper.unmount()
  })

  it.each([
    ['links', 'link:list', '#lkTbl', '/api/objects/signed-links'],
    ['audit', 'audit:read', '#auditBody', '/api/audit?'],
    ['config', 'config:write', '#cfgForm', '/api/config'],
    ['tokens', 'token:read', '#tokensBody', '/api/tokens'],
    ['tokens', 'token:write', '#tkRole', null],
  ])('opens %s automatically with %s only', async (tab, scope, selector, endpoint) => {
    vi.useFakeTimers()
    fetch.mockImplementation(async url => url === '/api/auth/check'
      ? okResponse({ valid: true, scopes: [scope] })
      : okResponse({}))
    const wrapper = mount(App)
    await wrapper.get('[data-t="' + tab + '"]').trigger('click')
    await wrapper.get('#sec-' + tab + ' .token-input').setValue('scoped')
    expect(wrapper.find(selector).exists()).toBe(false)
    await vi.advanceTimersByTimeAsync(400)
    expect(wrapper.find(selector).exists()).toBe(true)
    const calls = fetch.mock.calls.map(([url]) => url).filter(url => !url.startsWith('/api/auth/'))
    if (endpoint) expect(calls).toEqual([expect.stringContaining(endpoint)])
    else expect(calls).toEqual([])
    if (tab === 'tokens') {
      expect(wrapper.find('#tkRole').exists()).toBe(scope === 'token:write')
      expect(wrapper.find('#tokensBody').exists()).toBe(scope === 'token:read')
    }
    setToken('')
    await flushPromises()
    expect(wrapper.find(selector).exists()).toBe(false)
    wrapper.unmount()
  })

  it('discards late results from a previous token and blocks unauthorized tabs', async () => {
    vi.useFakeTimers()
    let finishLinks
    fetch.mockImplementation(async (url, options) => {
      if (url === '/api/auth/check') return okResponse({ valid: true, scopes: ['link:list'] })
      if (url !== '/api/objects/signed-links') return okResponse({})
      if (options.headers.Authorization === 'Bearer first') {
        return new Promise(resolve => { finishLinks = resolve })
      }
      return okResponse([{ id: '2', bucket: 'new', key: 'current' }])
    })
    const wrapper = mount(App)
    await wrapper.get('[data-t="links"]').trigger('click')
    await wrapper.get('#lkToken').setValue('first')
    await vi.advanceTimersByTimeAsync(400)
    await wrapper.get('#lkToken').setValue('second')
    expect(wrapper.find('#lkTbl').exists()).toBe(false)
    await vi.advanceTimersByTimeAsync(400)
    finishLinks(okResponse([{ id: '1', bucket: 'old', key: 'previous' }]))
    await flushPromises()
    expect(wrapper.get('#lkTbl').text()).toContain('new/current')
    expect(wrapper.text()).not.toContain('old/previous')
    await wrapper.get('[data-t="audit"]').trigger('click')
    await vi.advanceTimersByTimeAsync(400)
    expect(wrapper.get('#sec-audit').text()).toContain('没有此页访问权限')
    expect(fetch.mock.calls.some(([url]) => url.startsWith('/api/audit'))).toBe(false)
    wrapper.unmount()
  })

  it('clears a URL token immediately after reading it', async () => {
    window.history.replaceState({}, '', '/?token=secret&bucket=demo')
    const wrapper = mount(App)
    await flushPromises()

    expect(window.location.search).toBe('?bucket=demo')
    expect(window.location.href).not.toContain('secret')
    wrapper.unmount()
  })

  it('reveals the input on demand and loads buckets after typing settles', async () => {
    vi.useFakeTimers()
    fetch.mockImplementation(async (url) => {
      if (url === '/api/buckets') return okResponse(['demo'])
      if (url === '/api/auth/check') return okResponse({ valid: true, scopes: ['bucket:list'] })
      return okResponse({})
    })
    const wrapper = mount(App)
    const input = wrapper.get('#upToken')
    const toggle = wrapper.get('[aria-controls="upToken"]')
    expect(input.attributes('type')).toBe('password')
    await toggle.trigger('click')
    expect(input.attributes('type')).toBe('text')
    expect(toggle.text()).toBe('隐藏 Token')

    await input.setValue('first')
    await vi.advanceTimersByTimeAsync(200)
    await input.setValue('latest-token')
    await vi.advanceTimersByTimeAsync(350)
    await flushPromises()

    const requests = fetch.mock.calls.filter(([url]) => url === '/api/buckets')
    expect(requests).toHaveLength(1)
    expect(requests[0][1].headers.Authorization).toBe('Bearer latest-token')
    expect(wrapper.get('#bucketList').text()).toContain('demo')

    await input.setValue('')
    expect(input.attributes('type')).toBe('password')
    expect(wrapper.find('#bucketList').exists()).toBe(false)
    wrapper.unmount()
  })
})
