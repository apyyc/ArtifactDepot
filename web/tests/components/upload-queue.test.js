// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'

import UploadQueue from '../../src/components/browse/UploadQueue.vue'
import { upItems } from '../../src/stores/upload'
import { settings, setToken } from '../../src/stores/session'

beforeEach(() => {
  upItems.splice(0, upItems.length)
  settings.upload.chunk_size = 8 * 1024 * 1024
  setToken('')
})

afterEach(() => {
  upItems.splice(0, upItems.length)
  setToken('')
})

describe('UploadQueue', () => {
  it('renders running, failed and completed rows with the right actions', async () => {
    upItems.push(
      {
        uid: 1, file: { name: 'a.bin', size: 100 }, pct: 50, loaded: 50,
        phase: 'running', paused: false, chunked: true, retryable: false,
        resumable: false, reason: '', upload_id: 'u1',
      },
      {
        uid: 2, file: { name: 'b.bin', size: 100 }, pct: 0, loaded: 0,
        phase: 'failed', paused: false, chunked: true, retryable: true,
        resumable: true, reason: '网络错误', upload_id: 'u2',
      },
      {
        uid: 3, file: { name: 'c.bin', size: 100 }, pct: 100, loaded: 100,
        phase: 'done', paused: false, chunked: true, retryable: false,
        resumable: false, reason: '', upload_id: '',
      },
    )
    const wrapper = mount(UploadQueue)
    await nextTick()

    expect(wrapper.findAll('.up-item')).toHaveLength(3)
    expect(wrapper.text()).toContain('上传中 50 B / 100 B')
    expect(wrapper.text()).toContain('失败（可续传）：网络错误')
    expect(wrapper.text()).toContain('成功')

    const rows = wrapper.findAll('.up-item')
    expect(rows[0].findAll('button').map((button) => button.text())).toEqual(['暂停上传', '放弃'])
    expect(rows[1].findAll('button').map((button) => button.text())).toEqual(['继续上传', '放弃'])
    expect(rows[2].findAll('button')).toHaveLength(0)

    await rows[0].findAll('button')[0].trigger('click')
    await nextTick()
    expect(upItems[0].paused).toBe(true)
    expect(wrapper.text()).toContain('已暂停')
  })
})
