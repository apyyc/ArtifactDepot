// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import FileTable from '../../src/components/browse/FileTable.vue'

const items = [
  { key: 'dir/', name: 'dir', is_dir: true, size: 0, mtime: '2026-01-01 00:00:00' },
  {
    key: 'a.txt',
    name: 'a.txt',
    is_dir: false,
    size: 1024,
    mtime: '2026-01-02 00:00:00',
    source_url: 'https://example.test/source',
    uploader: 'tester',
  },
]

describe('FileTable', () => {
  it('renders directories, files and the load more row', () => {
    const wrapper = mount(FileTable, {
      props: { items, prefix: 'root', truncated: true, total: 5 },
    })

    expect(wrapper.find('.dir').text()).toContain('上一级')
    expect(wrapper.text()).toContain('dir/')
    expect(wrapper.text()).toContain('a.txt')
    expect(wrapper.text()).toContain('1.0 KB')
    expect(wrapper.text()).toContain('tester')
    expect(wrapper.text()).toContain('已显示 2 / 5 项')
    expect(wrapper.find('td[title="https://example.test/source"]').text()).toContain('https://example.test')
  })

  it('emits navigation, delete and pagination events', async () => {
    const wrapper = mount(FileTable, {
      props: { items, prefix: 'root', truncated: true, total: 5 },
    })

    const dirLinks = wrapper.findAll('a.dir')
    await dirLinks[0].trigger('click')
    await dirLinks[1].trigger('click')
    const downloadLinks = wrapper.findAll('a').filter((link) => link.text() === '下载')
    await downloadLinks[0].trigger('click')
    await downloadLinks[1].trigger('click')
    const presignLinks = wrapper.findAll('a').filter((link) => link.text() === '签名链接')
    await presignLinks[0].trigger('click')
    await presignLinks[1].trigger('click')
    await wrapper.findAll('a').find((link) => link.text() === '删除').trigger('click')
    await wrapper.findAll('a').find((link) => link.text() === '加载更多').trigger('click')

    expect(wrapper.emitted('up')).toHaveLength(1)
    expect(wrapper.emitted('enter')[0]).toEqual(['dir/'])
    expect(wrapper.emitted('download')[0]).toEqual(['dir/', true])
    expect(wrapper.emitted('download')[1]).toEqual(['a.txt', false])
    expect(wrapper.emitted('presign')[0]).toEqual(['dir/', 'dir'])
    expect(wrapper.emitted('presign')[1]).toEqual(['a.txt', 'file'])
    expect(wrapper.emitted('delete')[0]).toEqual(['dir/', 'dir'])
    expect(wrapper.emitted('load-more')).toHaveLength(1)
  })
})
