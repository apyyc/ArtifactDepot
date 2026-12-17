// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'

import BucketBar from '../../src/components/browse/BucketBar.vue'
import { resolveConfirm } from '../../src/composables/useConfirm'
import { browseState, loadBuckets } from '../../src/stores/browse'
import { setToken } from '../../src/stores/session'

it('opens a newly created bucket and clears it after confirmed deletion', async () => {
  let buckets = []
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const json = (data) => Response.json({ data })
    if (url === '/api/auth/check') return json({ valid: true, scopes: ['admin:*'] })
    if (options.method === 'POST') {
      buckets = [JSON.parse(options.body).bucket]
      return json({ created: true })
    }
    if (url === '/api/buckets/demo' && options.method === 'DELETE') buckets = []
    return json(url === '/api/buckets' ? buckets : { items: [] })
  }))
  setToken('admin')
  await loadBuckets()
  const wrapper = mount(BucketBar)
  expect(wrapper.get('.access-input').findAll('button').map((button) => button.text())).toEqual(['显示 Token', '新建桶', '删除桶'])
  expect(wrapper.get('button.danger').element.disabled).toBe(true)
  await wrapper.findAll('button').find((b) => b.text() === '新建桶').trigger('click')
  await wrapper.get('#newBucket').setValue('demo')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(browseState.bucket).toBe('demo')
  await wrapper.get('button.danger').trigger('click')
  expect(buckets).toEqual(['demo'])
  resolveConfirm(true)
  await flushPromises()
  expect(browseState.bucket).toBe('')
  expect(browseState.buckets).toEqual([])
  wrapper.unmount()
  setToken('')
  vi.unstubAllGlobals()
})
