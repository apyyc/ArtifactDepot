// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { reactive } from 'vue'

const state = reactive({
  visible: false,
  message: '',
  resolve: null,
})

/** 自定义确认框，替代浏览器原生 confirm（部分环境会被拦截）。 */
export function confirmDialog(message) {
  return new Promise((resolve) => {
    if (state.resolve) state.resolve(false)
    state.message = String(message == null ? '' : message)
    state.visible = true
    state.resolve = resolve
  })
}

export function resolveConfirm(value) {
  const resolve = state.resolve
  state.resolve = null
  state.visible = false
  if (resolve) resolve(!!value)
}

export function useConfirm() {
  return { state, confirmDialog, resolveConfirm }
}
