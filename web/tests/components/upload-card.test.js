// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'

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
  it('keeps file selection and upload disabled without a token', async () => {
    const wrapper = mount(UploadCard)
    await nextTick()

    expect(wrapper.find('#upFile').element.disabled).toBe(true)
    expect(wrapper.find('#upBtn').element.disabled).toBe(true)
    expect(wrapper.find('#upTokenHint').exists()).toBe(true)
    expect(wrapper.find('#upTarget').text()).toContain('demo / task_1/')
    expect(wrapper.get('details').element.open).toBe(false)

    setToken('admin')
    await nextTick()

    expect(token.value).toBe('admin')
    expect(wrapper.find('#upFile').element.disabled).toBe(false)
    expect(wrapper.find('#upBtn').element.disabled).toBe(false)
    expect(wrapper.find('#upTokenHint').exists()).toBe(false)
    expect(wrapper.get('summary').text()).toBe('上传、续传与下载说明')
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
