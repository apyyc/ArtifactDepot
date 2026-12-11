// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

import DownloadProgress from '../../src/components/DownloadProgress.vue'
import PackageProgressDialog from '../../src/components/PackageProgressDialog.vue'
import { downloadProgress } from '../../src/stores/download'
import { packageProgress, trackPackage } from '../../src/stores/presign'
import { setToken } from '../../src/stores/session'

afterEach(() => {
  downloadProgress.visible = false
  setToken('')
  vi.unstubAllGlobals()
})

describe('DownloadProgress', () => {
  it('renders progress in the page and provides a cancel action', async () => {
    Object.assign(downloadProgress, {
      visible: true,
      name: 'a.bin',
      percent: 50,
      statusText: '已下载 4 B / 8 B · 50.0%',
    })
    const wrapper = mount(DownloadProgress)

    expect(wrapper.find('#dlName').text()).toBe('a.bin')
    expect(wrapper.find('#dlStat').text()).toContain('50.0%')
    expect(wrapper.find('#dlBarFill').attributes('style')).toContain('50%')
    expect(wrapper.find('.modal-mask').exists()).toBe(false)
    expect(wrapper.get('[role="progressbar"]').attributes('aria-valuenow')).toBe('50')
    await wrapper.find('#dlCancelBtn').trigger('click')
    expect(wrapper.find('#downloadProgress').exists()).toBe(false)
    wrapper.unmount()
  })
})

describe('PackageProgressDialog', () => {
  it('updates, hides and cancels directory packaging independently of download progress', async () => {
    setToken('admin')
    Object.assign(downloadProgress, { visible: true, name: 'a.bin', percent: 50 })
    const fetch = vi.fn(async () => Response.json({ data: { state: 'running', percent: 10 } }))
    vi.stubGlobal('fetch', fetch)
    const wrapper = mount(PackageProgressDialog)

    trackPackage('first', 'demo / dir/')
    await flushPromises()
    expect(wrapper.get('[role="dialog"]').text()).toContain('demo / dir/')
    expect(wrapper.text()).toContain('10.0%')
    await wrapper.get('#pkgBgBtn').trigger('click')
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(packageProgress.visible).toBe(false)

    trackPackage('second', 'demo / dir/')
    await flushPromises()
    await wrapper.get('#pkgCancelBtn').trigger('click')
    await flushPromises()
    expect(fetch).toHaveBeenLastCalledWith(
      '/api/objects/signed-links/second/package/cancel',
      expect.objectContaining({ method: 'POST' }),
    )
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(downloadProgress).toMatchObject({ visible: true, name: 'a.bin', percent: 50 })
    wrapper.unmount()
  })
})
