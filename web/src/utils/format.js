// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

export function fmtDuration(seconds) {
  const sec = Math.max(0, Math.round(Number(seconds) || 0))
  if (sec < 60) return sec + ' 秒'
  if (sec < 3600) return Math.round(sec / 60) + ' 分钟'
  if (sec < 86400) return (Math.round(sec / 360) / 10) + ' 小时'
  return (Math.round(sec / 8640) / 10) + ' 天'
}

/** 后端存 UTC（...Z）→ 转浏览器本地时间；旧数据无 Z 视为本地原样显示。 */
export function fmtTime(value) {
  if (!value) return ''
  if (typeof value === 'string' && /Z$/.test(value)) {
    const date = new Date(value)
    if (!Number.isNaN(date.getTime())) {
      const pad = (n) => String(n).padStart(2, '0')
      return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
        ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds())
    }
  }
  return value
}

export function fmtSize(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || (value === null || value === undefined)) return '-'
  if (n < 1024) return n + ' B'
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB'
  if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB'
  return (n / 1073741824).toFixed(2) + ' GB'
}

export function fmtAgo(seconds) {
  const n = Math.max(0, Math.floor(Number(seconds) || 0))
  if (n < 10) return '刚刚'
  if (n < 60) return n + ' 秒前'
  if (n < 3600) return Math.floor(n / 60) + ' 分钟前'
  if (n < 86400) return Math.floor(n / 3600) + ' 小时前'
  return Math.floor(n / 86400) + ' 天前'
}

export function pctOf(loaded, total) {
  if (!total || total <= 0) return 0
  return Math.max(0, Math.min(100, loaded / total * 100))
}
