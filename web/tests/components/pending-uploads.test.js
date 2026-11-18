// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import PendingUploads from '../../src/components/browse/PendingUploads.vue'

const items = [
  {
    upload_id: 'u1',
    name: 'a.bin',
    bucket: 'demo',
    key: 'dir/a.bin',
    size: 1024,
    received_bytes: 512,
    percent: 50,
    idle_seconds: 5,
    chunk_size: 4,
  },
  {
    upload_id: 'u2',
    name: 'b.bin',
    bucket: 'demo',
    key: 'dir/b.bin',
    size: 2048,
    received_bytes: 0,
    percent: 0,
    idle_seconds: 120,
    chunk_size: 4,
  },
]

describe('PendingUploads', () => {
  it('renders live and stalled sessions and emits actions', async () => {
    const wrapper = mount(PendingUploads, { props: { items } })

    expect(wrapper.text()).toContain('未完成的上传（当前令牌）')
    expect(wrapper.text()).toContain('（2 个）')
    expect(wrapper.text()).toContain('最近有分片写入')
    expect(wrapper.text()).toContain('已中断（未在传输）')
    expect(wrapper.text()).toContain('保存位置：demo / dir/a.bin')
    expect(wrapper.text()).toContain('已传 512 B / 1.0 KB（50%）')

    const rows = wrapper.findAll('.up-item.pending')
    expect(rows[0].classes()).toContain('live')
    expect(rows[1].classes()).toContain('stalled')

    await rows[0].findAll('button')[0].trigger('click')
    await rows[0].findAll('button')[1].trigger('click')

    expect(wrapper.emitted('resume')[0]).toEqual(['u1'])
    expect(wrapper.emitted('cancel')[0]).toEqual(['u1'])
  })
})
