// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'

import ConfirmDialog from '../../src/components/ConfirmDialog.vue'
import { confirmDialog, resolveConfirm } from '../../src/composables/useConfirm'

afterEach(() => {
  resolveConfirm(false)
})

describe('ConfirmDialog', () => {
  it('resolves true when confirming', async () => {
    const wrapper = mount(ConfirmDialog)
    const answer = confirmDialog('确定删除？')
    await nextTick()

    expect(wrapper.find('#confirmModal').exists()).toBe(true)
    expect(wrapper.text()).toContain('确定删除？')

    await wrapper.findAll('button')[0].trigger('click')
    await nextTick()

    await expect(answer).resolves.toBe(true)
    expect(wrapper.find('#confirmModal').exists()).toBe(false)
  })

  it('resolves false when cancelling', async () => {
    const wrapper = mount(ConfirmDialog)
    const answer = confirmDialog('继续？')
    await nextTick()

    await wrapper.findAll('button')[1].trigger('click')
    await nextTick()

    await expect(answer).resolves.toBe(false)
  })
})
