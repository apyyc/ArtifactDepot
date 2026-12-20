// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { ref } from 'vue'

export const TABS = [
  { key: 'browse', label: '浏览' },
  { key: 'links', label: '签名链接' },
  { key: 'tokens', label: 'Token 管理' },
  { key: 'audit', label: '审计' },
  { key: 'config', label: '配置' },
  { key: 'about', label: '关于' },
]

export const activeTab = ref('browse')

/** 从 ?bucket= 进入时暂存，由浏览页消费。 */
export const initialBucket = ref('')

export function switchTab(key) {
  if (TABS.some((tab) => tab.key === key)) activeTab.value = key
}
