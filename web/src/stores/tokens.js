// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { reactive } from 'vue'

import { request } from '../api/client'
import { confirmDialog } from '../composables/useConfirm'
import { toast } from '../composables/useToast'
import { copyText } from '../utils/clipboard'
import { fmtScopeRange, parseList, parsePrefixes, scopeLabel, tokenScopeGroups } from '../utils/scope'
import { can, createSessionLoad, currentToken, loadPublicSettings, publicCatalog } from './session'

function initialState() {
  return {
    tokens: [],
    reveal: false,
    loading: false,
    expanded: [],
    grantableScopes: [],
    availableBuckets: [],
    bucketsLoaded: false,
    bucketsLoading: false,
    bucketError: '',
    selectedBuckets: [],
    allBuckets: true,
    bucketText: '',
    prefixText: '',
    user: '',
    customToken: '',
    role: publicCatalog.value?.default_role || 'user',
    expiresDate: '',
    expiresHour: '00',
    expiresMinute: '00',
    description: '',
    scopes: [],
    generating: false,
    resultToken: '',
    resultVisible: false,
    scopeInfo: '',
    reloadInfo: '',
    catalogError: '',
  }
}

export const tokensState = reactive(initialState())
let registryShowsPlain = false

const beginRegistryLoad = createSessionLoad(() => {
  registryShowsPlain = false
  Object.assign(tokensState, initialState())
  applyRolePreset(tokensState.role)
})

const beginBucketLoad = createSessionLoad()
const beginCreation = createSessionLoad()

export function isExpanded(tokenKey) {
  return tokensState.expanded.includes(tokenKey)
}

export function toggleTokenScopes(tokenKey) {
  const index = tokensState.expanded.indexOf(tokenKey)
  if (index >= 0) tokensState.expanded.splice(index, 1)
  else tokensState.expanded.push(tokenKey)
}

export function tokenCount(record) {
  return (record.scopes || []).length
}

export function tokenStatus(record) {
  if (record.expired) return { text: '已过期', style: 'color:#f56c6c;' }
  if (record.enabled === false) return { text: '已禁用', style: 'color:#f56c6c;' }
  return { text: '有效', style: 'color:#67c23a;' }
}

export function tokenScopeRange(record) {
  return fmtScopeRange(record)
}

export function tokenScopeLabel(key) {
  return scopeLabel(publicCatalog.value, key)
}

export function tokenGroups(record) {
  return tokenScopeGroups(publicCatalog.value, record.scopes || [])
}

export function catalogPermissions() {
  return (publicCatalog.value && publicCatalog.value.permissions) || []
}

export function catalogRoles() {
  return (publicCatalog.value && publicCatalog.value.roles) || []
}

export function catalogPublic() {
  return (publicCatalog.value && publicCatalog.value.public) || []
}

export function catalogGroups() {
  const groups = []
  catalogPermissions().forEach((permission) => {
    let group = groups.find((entry) => entry.name === permission.group)
    if (!group) {
      group = { name: permission.group, items: [] }
      groups.push(group)
    }
    group.items.push(permission)
  })
  return groups
}

export function collectScopes() {
  const selected = new Set(tokensState.scopes)
  return catalogPermissions()
    .filter((permission) => selected.has(permission.key))
    .map((permission) => permission.key)
}

export function applyRolePreset(roleKey) {
  const preset = catalogRoles().find((role) => role.key === roleKey)
  tokensState.scopes = preset ? [...(preset.scopes || [])] : []
}

export function selectAllScopes(on) {
  tokensState.scopes = on ? catalogPermissions().map((permission) => permission.key) : []
}

export function selectScopesByWrite(write) {
  tokensState.scopes = catalogPermissions()
    .filter((permission) => !!permission.write === !!write)
    .map((permission) => permission.key)
}

export function collectTokenBuckets() {
  if (tokensState.allBuckets) return []
  const out = []
  tokensState.selectedBuckets.forEach((bucket) => {
    if (bucket && !out.includes(bucket)) out.push(bucket)
  })
  parseList(tokensState.bucketText).forEach((bucket) => {
    if (bucket && !out.includes(bucket)) out.push(bucket)
  })
  return out
}

export function collectTokenPrefixes() {
  return parsePrefixes(tokensState.prefixText)
}

export function scopePreview() {
  const buckets = collectTokenBuckets()
  const prefixes = collectTokenPrefixes()
  const prefixBuckets = Object.keys(prefixes)
  const outside = buckets.length ? prefixBuckets.filter((bucket) => !buckets.includes(bucket)) : []
  const unrestricted = !buckets.length && !prefixBuckets.length
  let text = '生效范围：' + fmtScopeRange({ allow_buckets: buckets, allow_prefixes: prefixes })
  if (unrestricted) text += '　（该 token 可访问全部 bucket）'
  if (outside.length) text += '　注意：前缀所属 bucket 不在白名单：' + outside.join('、')
  return { text, warn: unrestricted || outside.length > 0, buckets, prefixes, outside }
}

export function onAllBucketsChange() {
  if (tokensState.allBuckets) {
    tokensState.selectedBuckets = []
    tokensState.bucketText = ''
  }
}

export function onBucketTextInput() {
  if (tokensState.bucketText.trim()) tokensState.allBuckets = false
}

export function onBucketCheckboxChange() {
  if (tokensState.selectedBuckets.length) tokensState.allBuckets = false
}

export async function loadCatalogIfNeeded() {
  if (publicCatalog.value) return
  try {
    await loadPublicSettings()
    tokensState.catalogError = ''
  } catch (error) {
    tokensState.catalogError = error.message || String(error)
  }
}

export async function loadTokens() {
  const token = currentToken()
  if (!token) {
    toast('请先填写访问令牌', false)
    return
  }
  const isCurrent = beginRegistryLoad()
  tokensState.loading = true
  try {
    const reveal = tokensState.reveal
    const query = reveal ? '?reveal=true' : ''
    if (!reveal && registryShowsPlain) {
      tokensState.tokens = []
      registryShowsPlain = false
    }
    const body = await request('/api/tokens' + query, { token })
    if (!isCurrent()) return
    const mapping = (body && body.data) || {}
    const rows = Object.values(mapping)
    rows.sort((a, b) => Number(!!b.is_env_admin) - Number(!!a.is_env_admin)
      || String(a.user).localeCompare(String(b.user)))
    registryShowsPlain = reveal
    tokensState.tokens = rows
    tokensState.grantableScopes = body?.grantable_scopes || []
  } catch (error) {
    if (isCurrent()) toast(error.message || String(error), false)
  } finally {
    if (isCurrent()) tokensState.loading = false
  }
}

export async function saveTokenScopes(recordId, scopes) {
  const token = currentToken()
  await request('/api/tokens/by-id/' + encodeURIComponent(recordId) + '/scopes', {
    method: 'PATCH',
    token,
    body: { scopes },
  })
  if (token === currentToken()) {
    toast('已保存权限')
    await loadTokens()
  }
}

export async function loadTokenBuckets(force = false) {
  if (tokensState.bucketsLoaded && !force) return
  const isCurrent = beginBucketLoad()
  tokensState.bucketsLoading = true
  tokensState.bucketError = ''
  try {
    const body = await request('/api/buckets', { token: currentToken() })
    if (!isCurrent()) return
    tokensState.availableBuckets = Array.isArray(body && body.data) ? body.data.slice() : []
    tokensState.bucketsLoaded = true
  } catch (error) {
    if (!isCurrent()) return
    tokensState.bucketError = 'bucket 列表加载失败：' + (error.message || String(error)) + '；可直接手填 bucket'
  } finally {
    if (isCurrent()) tokensState.bucketsLoading = false
  }
}

export async function removeToken(record) {
  const token = currentToken()
  if (!token) {
    toast('请输入管理员令牌', false)
    return
  }
  let value = record.token
  if (String(value).includes('****')) {
    value = window.prompt('请输入要移除的完整 token') || ''
    if (!value) return
  }
  const ok = await confirmDialog('确定移除该 token？')
  if (!ok) return
  try {
    await request('/api/tokens?value=' + encodeURIComponent(value), {
      method: 'DELETE',
      token,
    })
    toast('已移除')
    await loadTokens()
  } catch (error) {
    toast(error.message || String(error), false)
  }
}

export async function generateToken() {
  const token = currentToken()
  if (!token) {
    toast('请先填写管理员令牌', false)
    return
  }
  const customToken = tokensState.customToken.trim()
  const user = tokensState.user.trim()
  if (!user) {
    toast('请填写用户名', false)
    return
  }
  const { expiresDate, expiresHour, expiresMinute } = tokensState
  let expiresAt = ''
  if (expiresDate) {
    const expires = new Date(`${expiresDate}T${expiresHour}:${expiresMinute}`)
    if (expires.getHours() !== Number(expiresHour) || expires.getMinutes() !== Number(expiresMinute)) {
      toast('所选过期时间在本地时区无效，请重新选择', false)
      return
    }
    expiresAt = expires.toISOString()
  }
  const scopes = collectScopes()
  const role = tokensState.role
  if (!scopes.length && role !== 'custom') {
    const ok = await confirmDialog('尚未勾选任何接口，生成的 token 将没有任何权限。继续？')
    if (!ok) return
  }
  const buckets = collectTokenBuckets()
  const prefixes = collectTokenPrefixes()
  const prefixBuckets = Object.keys(prefixes)
  if (buckets.length) {
    const outside = prefixBuckets.filter((bucket) => !buckets.includes(bucket))
    if (outside.length) {
      toast('前缀白名单里的 bucket 不在 Bucket 白名单内：' + outside.join('、') +
        '（请先勾选/填写该 bucket，否则前缀不生效）', false)
      return
    }
  }
  if (!buckets.length && !prefixBuckets.length) {
    const ok = await confirmDialog('该 token 未设置资源范围：将可访问全部 bucket（含未来新建的 bucket）。确认继续？')
    if (!ok) return
  }

  if (token !== currentToken()) return
  const isCurrent = beginCreation()
  tokensState.generating = true
  try {
    const response = await request('/api/tokens', {
      method: 'POST',
      token,
      body: {
        user,
        token: customToken,
        create_only: true,
        role,
        scopes,
        allow_buckets: buckets,
        allow_prefixes: prefixes,
        expires_at: expiresAt,
        description: tokensState.description.trim(),
      },
    })
    const data = (response && response.data) || {}
    if (!isCurrent()) return
    tokensState.customToken = ''
    tokensState.resultToken = data.token || ''
    tokensState.resultVisible = true
    tokensState.scopeInfo = '生效范围：' + fmtScopeRange({
      allow_buckets: data.allow_buckets || buckets,
      allow_prefixes: data.allow_prefixes || prefixes,
    }) + '　（请把范围一并告知使用者）'
    toast('已生成 token（仅展示本次）')
    if (can('token:read')) await loadTokens()
  } catch (error) {
    if (isCurrent()) toast(error.message || String(error), false)
  } finally {
    if (isCurrent()) tokensState.generating = false
  }
}

export async function copyTokenResult() {
  if (!tokensState.resultToken) return
  const ok = await copyText(tokensState.resultToken)
  toast(ok ? '已复制' : tokensState.resultToken, ok)
}

export async function reloadConfig() {
  const token = currentToken()
  if (!token) {
    toast('请输入管理员令牌', false)
    return
  }
  try {
    const body = await request('/api/config/reload', { method: 'POST', token })
    if (token !== currentToken()) return
    const data = (body && body.data) || {}
    const parts = []
    if (data.changed && data.changed.length) parts.push('已生效：' + data.changed.join('、'))
    if (data.needs_restart && data.needs_restart.length) parts.push('需重启：' + data.needs_restart.join('、'))
    if (data.warnings && data.warnings.length) parts.push('提示：' + data.warnings.join('；'))
    tokensState.reloadInfo = '配置重载：' + (parts.length ? parts.join('；') : '无变化')
    toast('配置已重新加载')
  } catch (error) {
    if (token !== currentToken()) return
    tokensState.reloadInfo = '配置重载失败：' + (error.message || String(error))
    toast('重载失败：' + (error.message || String(error)), false)
  }
}
