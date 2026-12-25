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
  it('hides unavailable transfer and destructive actions for a viewer', () => {
    const wrapper = mount(FileTable, {
      props: { items, canDownload: false, canDelete: false, canSign: false },
    })
    expect(wrapper.findAll('button, input[type=checkbox]')).toHaveLength(0)
    expect(wrapper.text()).toContain('a.txt')
  })

  it('offers selection for files and directories and marks partial selection', async () => {
    const wrapper = mount(FileTable, {
      props: { items, truncated: true, selectedKeys: new Set(['dir/']) },
    })
    const [all, directory, file] = wrapper.findAll('input[type="checkbox"]')
    expect(all.element.indeterminate).toBe(true)
    expect(directory.element.checked).toBe(true)
    expect(file.element.checked).toBe(false)
    await file.setValue(true)
    await all.setValue(true)
    expect(wrapper.emitted('select')).toEqual([['a.txt', true]])
    expect(wrapper.emitted('select-all')).toEqual([[true]])
    await wrapper.setProps({ selectedKeys: new Set(items.map((item) => item.key)) })
    expect(all.element.checked).toBe(true)
    expect(all.element.indeterminate).toBe(false)
  })

  it('renders directories, files and the load more row', () => {
    const wrapper = mount(FileTable, {
      props: { items, truncated: true, total: 5 },
    })

    expect(wrapper.text()).toContain('dir/')
    expect(wrapper.text()).toContain('a.txt')
    expect(wrapper.text()).toContain('1.0 KB')
    expect(wrapper.text()).toContain('tester')
    expect(wrapper.text()).toContain('已显示 2 / 5 项')
    expect(wrapper.find('td[title="https://example.test/source"]').text()).toContain('https://example.test')
  })

  it('emits navigation, file and directory actions, and pagination events', async () => {
    const wrapper = mount(FileTable, {
      props: { items, truncated: true, total: 5 },
    })

    const dirLinks = wrapper.findAll('a.dir')
    await dirLinks[0].trigger('click')
    const actionGroups = wrapper.findAll('.file-actions')
    expect(actionGroups).toHaveLength(2)
    for (const group of actionGroups) {
      const [download, more] = group.findAll('button')
      expect(download.text()).toBe('下载')
      expect(group.text()).not.toContain('删除')
      await download.trigger('click')
      await more.trigger('click')
      await group.get('.panel button').trigger('click')
      await more.trigger('click')
      await group.get('.panel .danger').trigger('click')
    }
    await wrapper.findAll('a').find((link) => link.text() === '加载更多').trigger('click')

    expect(wrapper.emitted('enter')[0]).toEqual(['dir/'])
    expect(wrapper.emitted('download')[0]).toEqual(['dir/', true])
    expect(wrapper.emitted('download')[1]).toEqual(['a.txt', false])
    expect(wrapper.emitted('presign')[0]).toEqual(['dir/', 'dir'])
    expect(wrapper.emitted('presign')[1]).toEqual(['a.txt', 'file'])
    expect(wrapper.emitted('delete')[0]).toEqual(['dir/', 'dir'])
    expect(wrapper.emitted('delete')[1]).toEqual(['a.txt', 'file'])
    expect(wrapper.emitted('load-more')).toHaveLength(1)
  })
})

it('keeps the extension separate and provides complete metadata without download permission', () => {
  const name = 'backup'.repeat(15) + '.zip'
  const wrapper = mount(FileTable, {
    props: { items: [{ ...items[1], name }], canDownload: false, canDelete: false, canSign: false },
  })
  expect(wrapper.get('summary span').text()).toBe(name.slice(0, -4))
  expect(wrapper.get('summary').text()).toBe(name)
  expect(wrapper.get('details').text()).toContain('来源：https://example.test/source')
  expect(wrapper.find('.file-actions').exists()).toBe(false)
})
