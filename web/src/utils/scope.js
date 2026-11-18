// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

export function parseList(text) {
  return String(text || '')
    .split(/[,，\s]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

/** "bucket:前缀" 列表 → { bucket: [前缀, ...] } */
export function parsePrefixes(text) {
  const out = {}
  parseList(text).forEach((item) => {
    const index = item.indexOf(':')
    if (index <= 0) return
    const bucket = item.slice(0, index).trim()
    const prefix = item.slice(index + 1).trim()
    if (!bucket || !prefix) return
    if (!out[bucket]) out[bucket] = []
    out[bucket].push(prefix)
  })
  return out
}

export function fmtScopeRange(record = {}) {
  const buckets = (record.allow_buckets || []).join(',')
  const prefixes = Object.entries(record.allow_prefixes || {})
    .map(([bucket, items]) => bucket + ': ' + items.join(' / '))
    .join('; ')
  const parts = []
  if (buckets) parts.push('bucket=' + buckets)
  if (prefixes) parts.push('前缀=' + prefixes)
  return parts.length ? parts.join('；') : '未限制（全部 bucket）'
}

export function scopeLabel(catalog, key) {
  const item = (catalog && catalog.permissions || []).find((entry) => entry.key === key)
  return item ? item.label : key
}

/** Token 权限明细：按目录 group 分组；未知 key 归到「其他」。 */
export function tokenScopeGroups(catalog, scopes) {
  const permissions = (catalog && catalog.permissions) || []
  const seen = new Set((scopes || []).filter(Boolean))
  const groups = []
  permissions.forEach((permission) => {
    if (!seen.has(permission.key)) return
    seen.delete(permission.key)
    let group = groups.find((entry) => entry.name === permission.group)
    if (!group) {
      group = { name: permission.group, keys: [] }
      groups.push(group)
    }
    group.keys.push(permission.key)
  })
  if (seen.size) groups.push({ name: '其他', keys: Array.from(seen) })
  return groups
}
