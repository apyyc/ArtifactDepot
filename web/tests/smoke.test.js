// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import App from '../src/App.vue'

describe('App shell', () => {
  it('renders the depot header', () => {
    const wrapper = mount(App)
    expect(wrapper.text()).toContain('数据仓库')
    expect(wrapper.text()).toContain('ArtifactDepot')
  })
})
