// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { computed, watch } from 'vue'

import { can, identity } from '../stores/session'
import { activeTab } from '../stores/ui'

export function useTabAccess(tab, scopes, load) {
  const allowed = computed(() => scopes.some(can))
  watch([activeTab, identity], () => {
    if (activeTab.value === tab && allowed.value) load()
  }, { immediate: true })
  return allowed
}
