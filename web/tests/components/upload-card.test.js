// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'

import UploadCard from '../../src/components/browse/UploadCard.vue'
import { browseState } from '../../src/stores/browse'
import { fileConcurrency, upItems } from '../../src/stores/upload'
import { publicCatalog, setToken, settings, token } from '../../src/stores/session'

function jsonResponse(data) {
  return new Response(JSON.stringify({ code: 0, message: 'success', data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

beforeEach(() => {
  upItems.splice(0, upItems.length)
  setToken('')
  browseState.bucket = 'demo'
  browseState.prefix = 'task_1'
  fileConcurrency.value = 3
  publicCatalog.value = null
  settings.upload.file_concurrency = 3
  vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ items: [] })))
})

afterEach(() => {
  vi.unstubAllGlobals()
  setToken('')
  publicCatalog.value = null
})

describe('UploadCard', () => {
  it('finds a remote upload after an empty result and refreshes when the page becomes visible', async () => {
    vi.useFakeTimers()
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    setToken('admin')
    const wrapper = mount(UploadCard)

    try {
      await vi.advanceTimersByTimeAsync(500)
      await flushPromises()
      expect(wrapper.text()).toContain('暂无未完成上传')

      fetch.mockResolvedValueOnce(jsonResponse({ items: [{
        upload_id: 'remote-1', name: 'remote.zip', bucket: 'demo', key: 'remote.zip',
        received_bytes: 5, size: 10, percent: 50, idle_seconds: 1,
      }] }))
      await vi.advanceTimersByTimeAsync(8000)
      expect(wrapper.text()).toContain('remote.zip')
      expect(wrapper.get('progress').element.value).toBe(50)

      visibility.mockReturnValue('hidden')
      const calls = fetch.mock.calls.length
      await vi.advanceTimersByTimeAsync(8000)
      expect(fetch).toHaveBeenCalledTimes(calls)

      visibility.mockReturnValue('visible')
      document.dispatchEvent(new Event('visibilitychange'))
      await flushPromises()
      expect(wrapper.text()).toContain('暂无未完成上传')
      expect(wrapper.text()).not.toContain('remote.zip')
    } finally {
      wrapper.unmount()
      visibility.mockRestore()
      vi.useRealTimers()
    }
  })

  it('keeps file selection and upload disabled without a token', async () => {
    const wrapper = mount(UploadCard)
    await nextTick()

    expect(wrapper.find('#upFile').element.disabled).toBe(true)
    expect(wrapper.find('#upBtn').element.disabled).toBe(true)
    expect(wrapper.find('#upTokenHint').exists()).toBe(true)
    expect(wrapper.find('#upTarget').exists()).toBe(false)
    expect(wrapper.get('details').element.open).toBe(false)

    setToken('admin')
    await nextTick()

    expect(token.value).toBe('admin')
    expect(wrapper.find('#upFile').element.disabled).toBe(true)
    browseState.bucket = 'demo'
    browseState.prefix = 'task_1'
    await nextTick()

    expect(wrapper.find('#upFile').element.disabled).toBe(false)
    expect(wrapper.find('#upBtn').element.disabled).toBe(false)
    expect(wrapper.find('#upTokenHint').exists()).toBe(false)
    expect(wrapper.find('#upTarget').text()).toContain('demo / task_1/')
    expect(wrapper.get('summary').text()).toBe('上传、续传与下载说明')
  })

  it('opens the file picker from the main upload action', async () => {
    setToken('admin')
    browseState.bucket = 'demo'
    const wrapper = mount(UploadCard)
    const choose = vi.spyOn(wrapper.get('#upFile').element, 'click')
    await wrapper.get('#upBtn').trigger('click')
    expect(choose).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('adds the configured file concurrency to the select options', async () => {
    publicCatalog.value = { upload: { file_concurrency: 7 } }
    const wrapper = mount(UploadCard)
    await nextTick()

    expect(fileConcurrency.value).toBe(7)
    const options = wrapper.findAll('select option').map((option) => option.text())
    expect(options).toContain('7')
    expect(options).toContain('3')
  })
})
