// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { reactive } from 'vue'

export const toastState = reactive({
  visible: false,
  text: '',
  ok: true,
})

let timer = null

export function toast(text, ok = true) {
  toastState.text = String(text == null ? '' : text)
  toastState.ok = !!ok
  toastState.visible = true
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    toastState.visible = false
    timer = null
  }, 3000)
}

export function hideToast() {
  if (timer) clearTimeout(timer)
  timer = null
  toastState.visible = false
}
