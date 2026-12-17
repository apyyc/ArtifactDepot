// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

import PackageProgressDialog from '../../src/components/PackageProgressDialog.vue'
import { packageProgress, trackPackage } from '../../src/stores/presign'
import { setToken } from '../../src/stores/session'

afterEach(() => {
  setToken('')
  vi.unstubAllGlobals()
})

describe('PackageProgressDialog', () => {
  it('updates, hides and cancels directory packaging', async () => {
    setToken('admin')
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
    wrapper.unmount()
  })
})
