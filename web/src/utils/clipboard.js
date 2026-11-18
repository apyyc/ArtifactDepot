// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

function copyFallback(text) {
  const area = document.createElement('textarea')
  area.value = text
  area.style.position = 'fixed'
  area.style.left = '-9999px'
  document.body.appendChild(area)
  area.select()
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  document.body.removeChild(area)
  return ok
}

/** 复制文本；优先 Clipboard API，http 环境回退 execCommand。 */
export async function copyText(text) {
  if (!text) return false
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      return copyFallback(text)
    }
  }
  return copyFallback(text)
}
