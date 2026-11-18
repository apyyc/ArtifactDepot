// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'

import TokenField from '../../src/components/TokenField.vue'
import { setToken, token } from '../../src/stores/session'

beforeEach(() => {
  setToken('')
})

describe('TokenField', () => {
  it('keeps every tab token input in sync', async () => {
    const first = mount(TokenField, { attrs: { id: 'one' } })
    const second = mount(TokenField, { attrs: { id: 'two' } })

    await first.find('input').setValue('shared-token')
    await nextTick()

    expect(token.value).toBe('shared-token')
    expect(second.find('input').element.value).toBe('shared-token')
    expect(second.find('input').element.value).toBe(first.find('input').element.value)
  })
})
