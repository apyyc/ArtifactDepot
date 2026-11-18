// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach } from 'vitest'
import { enableAutoUnmount } from '@vue/test-utils'

enableAutoUnmount(afterEach)

afterEach(() => {
  document.body.innerHTML = ''
})
