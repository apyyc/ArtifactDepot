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
      '浏览', '签名链接', 'Token 管理', '审计', '配置',
    ])
    expect(buttons[0].classes()).toContain('active')
    expect(wrapper.find('#sec-browse').element.style.display).not.toBe('none')
    expect(wrapper.find('#sec-tokens').element.style.display).toBe('none')

    await buttons[2].trigger('click')

    expect(activeTab.value).toBe('tokens')
    expect(buttons[2].classes()).toContain('active')
    expect(wrapper.find('#sec-browse').element.style.display).toBe('none')
    expect(wrapper.find('#sec-tokens').element.style.display).not.toBe('none')
    expect(wrapper.text()).toContain('Token 注册表')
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
      if (url === '/api/auth/check') return okResponse({ valid: true })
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
    expect(wrapper.get('#bucketList').element.disabled).toBe(true)
    wrapper.unmount()
  })
})
