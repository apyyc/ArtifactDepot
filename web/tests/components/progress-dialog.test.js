// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'

import ProgressDialog from '../../src/components/ProgressDialog.vue'
import { hideProgress, progressState, showProgress } from '../../src/stores/progress'

afterEach(() => {
  hideProgress()
})

describe('ProgressDialog', () => {
  it('renders progress and cancels the active download', async () => {
    showProgress({
      name: 'a.bin',
      percent: 42.5,
      statusText: '已下载 4 B / 8 B · 50.0%',
    })
    const wrapper = mount(ProgressDialog)
    await nextTick()

    expect(wrapper.find('#dlName').text()).toBe('a.bin')
    expect(wrapper.find('#dlStat').text()).toContain('50.0%')
    expect(wrapper.find('#dlBarFill').attributes('style')).toContain('42.5%')

    await wrapper.find('#dlCancelBtn').trigger('click')
    expect(progressState.visible).toBe(false)
  })

  it('hides package-only actions for downloads', async () => {
    showProgress({ name: 'a.bin' })
    const wrapper = mount(ProgressDialog)
    await nextTick()

    expect(wrapper.find('#pkgCancelBtn').exists()).toBe(false)
    expect(wrapper.find('#pkgBgBtn').exists()).toBe(false)
  })
})
