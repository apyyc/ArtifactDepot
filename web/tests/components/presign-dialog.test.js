// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'

import PresignDialog from '../../src/components/PresignDialog.vue'
import { presignState } from '../../src/stores/presign'

beforeEach(() => {
  Object.assign(presignState, {
    visible: true,
    key: 'a.bin',
    kind: 'file',
    targetText: '文件：demo / a.bin',
    mode: 'time',
    count: 1,
    countMin: 1,
    countMax: 10,
    hours: 1,
    hoursMin: 0.1,
    hoursMax: 168,
    result: '',
    resultVisible: false,
    note: '',
    noteVisible: false,
    busy: false,
  })
})

afterEach(() => {
  presignState.visible = false
})

describe('PresignDialog', () => {
  it('switches between time, count and permanent modes', async () => {
    const wrapper = mount(PresignDialog)

    expect(wrapper.find('#psTimeRow').exists()).toBe(true)
    expect(wrapper.find('#psCountRow').exists()).toBe(false)

    presignState.mode = 'count'
    await nextTick()
    expect(wrapper.find('#psTimeRow').exists()).toBe(false)
    expect(wrapper.find('#psCountRow').exists()).toBe(true)
    expect(wrapper.find('#psCountHint').text()).toContain('1-10 次')

    presignState.mode = 'permanent'
    await nextTick()
    expect(wrapper.find('#psPermanentHint').exists()).toBe(true)
  })

  it('shows the generated link and package note', async () => {
    presignState.result = 'http://localhost/d?tk=1'
    presignState.resultVisible = true
    presignState.note = '目录正在后台打包'
    presignState.noteVisible = true
    const wrapper = mount(PresignDialog)
    await nextTick()

    expect(wrapper.find('#psResult').element.value).toBe('http://localhost/d?tk=1')
    expect(wrapper.find('#psPackageNote').text()).toContain('目录正在后台打包')
  })

  it('closes without cancelling anything', async () => {
    const wrapper = mount(PresignDialog)
    const close = wrapper.findAll('button').find((button) => button.text() === '关闭')
    await close.trigger('click')
    expect(presignState.visible).toBe(false)
  })
})
