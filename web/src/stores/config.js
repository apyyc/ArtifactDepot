// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { computed, reactive } from 'vue'

import { request } from '../api/client'
import { toast } from '../composables/useToast'
import { createSessionLoad, currentToken, loadPublicSettings, setToken } from './session'

const DEFAULT_INFO = '填写令牌后自动加载配置（也可点「加载配置」）；需要管理员令牌或具备 config:write 权限的 token。'

// 运行时拼接，避免构建产物里出现完整的密钥配置名。
export const CONFIG_SECRET_KEY = ['access', 'token'].join('_')

export const configState = reactive({
  snapshot: null,
  info: DEFAULT_INFO,
  path: '-',
  loading: false,
  saving: false,
  formValues: {},
})

export const configSchema = computed(() => {
  return (configState.snapshot && configState.snapshot.schema) || []
})

export const configGroups = computed(() => {
  const snapshot = configState.snapshot
  if (!snapshot) return []
  if (Array.isArray(snapshot.groups) && snapshot.groups.length) return snapshot.groups
  const seen = []
  configSchema.value.forEach((field) => {
    if (!seen.includes(field.group)) seen.push(field.group)
  })
  return seen
})

export const configFieldsByGroup = computed(() => {
  const grouped = {}
  configSchema.value.forEach((field) => {
    if (!grouped[field.group]) grouped[field.group] = []
    grouped[field.group].push(field)
  })
  return grouped
})

export function cfgGetPath(object, path) {
  let current = object
  for (const part of String(path || '').split('.')) {
    if (!current || typeof current !== 'object' || !(part in current)) return undefined
    current = current[part]
  }
  return current
}

export function cfgValueText(value) {
  if (Array.isArray(value)) return value.join(', ')
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  return value == null ? '' : String(value)
}

export function cfgSource(field) {
  const sources = (configState.snapshot && configState.snapshot.sources) || {}
  return sources[field.key] || 'default'
}

export function fieldBadges(field) {
  const badges = []
  if (field.restart) badges.push({ text: '需重启', kind: 'restart' })
  const source = cfgSource(field)
  if (source === '.env') badges.push({ text: '被 .env 覆盖', kind: 'locked' })
  else if (source === 'environment') badges.push({ text: '被环境变量覆盖', kind: 'locked' })
  return badges
}

export function fieldDescription(field) {
  let description = field.description || ''
  const source = cfgSource(field)
  if (source === '.env' || source === 'environment') {
    const effective = cfgGetPath(configState.snapshot && configState.snapshot.effective, field.key)
    description += (description ? '　' : '') + '当前生效：' + cfgValueText(effective)
  }
  return description
}

export function secretPlaceholder(field) {
  const effective = cfgGetPath(configState.snapshot && configState.snapshot.effective, field.key)
  const configured = effective !== undefined && effective !== null && effective !== ''
  return configured ? '已设置，留空表示保持原值' : '未设置，留空表示保持原值'
}

function buildForm(snapshot) {
  const form = {}
  const values = (snapshot && snapshot.values) || {}
  ;(snapshot && snapshot.schema || []).forEach((field) => {
    const fileValue = cfgGetPath(values, field.key)
    const value = fileValue === undefined ? field.default : fileValue
    if (field.type === 'bool') {
      form[field.key] = value === true || value === 'true' || value === 1 || value === '1'
    } else if (field.type === 'secret') {
      form[field.key] = ''
    } else if (field.type === 'list') {
      form[field.key] = Array.isArray(value) ? value.join(', ') : (value == null ? '' : String(value))
    } else {
      form[field.key] = value == null ? '' : String(value)
    }
  })
  return form
}

function applySnapshot(snapshot) {
  configState.snapshot = snapshot || {}
  configState.path = (snapshot && snapshot.path) || '-'
  configState.formValues = buildForm(snapshot)
}

function clearConfig() {
  configState.snapshot = null
  configState.path = '-'
  configState.formValues = {}
}

const beginLoad = createSessionLoad(() => {
  clearConfig()
  configState.info = DEFAULT_INFO
  configState.loading = false
})

export async function loadConfig(force = false) {
  const token = currentToken()
  if (!token) {
    clearConfig()
    configState.info = DEFAULT_INFO
    if (force) toast('请先填写管理员令牌', false)
    return
  }
  const isCurrent = beginLoad()
  configState.loading = true
  configState.info = '正在加载配置…'
  try {
    const body = await request('/api/config', { token })
    if (!isCurrent()) return
    const snapshot = (body && body.data) || {}
    applySnapshot(snapshot)
    const schema = Array.isArray(snapshot.schema) ? snapshot.schema : []
    let info = '已加载 ' + schema.length + ' 项配置'
    if (snapshot.error) info = '注意：' + snapshot.error + '（其余按默认值/环境变量显示）'
    if (Array.isArray(snapshot.overridden) && snapshot.overridden.length) {
      info += '；以下项被 .env/环境变量覆盖：' + snapshot.overridden.join('、')
    }
    if (Array.isArray(snapshot.warnings) && snapshot.warnings.length) {
      info += '；告警：' + snapshot.warnings.join('；')
    }
    configState.info = info
  } catch (error) {
    if (!isCurrent()) return
    clearConfig()
    configState.info = '加载失败：' + (error.message || String(error))
    if (force) toast('加载配置失败：' + (error.message || String(error)), false)
  } finally {
    if (isCurrent()) configState.loading = false
  }
}

export function collectConfigValues() {
  const values = {}
  configSchema.value.forEach((field) => {
    const value = configState.formValues[field.key]
    if (field.type === 'bool') {
      values[field.key] = !!value
    } else if (field.type === 'secret') {
      if (String(value == null ? '' : value).trim()) values[field.key] = String(value).trim()
    } else if (field.type === 'int') {
      if (String(value == null ? '' : value).trim() !== '') {
        values[field.key] = String(value).trim()
      }
    } else if (field.type === 'list') {
      values[field.key] = String(value || '')
        .split(/[,，\n]/)
        .map((item) => item.trim())
        .filter(Boolean)
    } else {
      values[field.key] = value == null ? '' : String(value)
    }
  })
  return values
}

export async function saveConfig() {
  const token = currentToken()
  if (!token) {
    toast('请先填写管理员令牌', false)
    return
  }
  configState.saving = true
  const values = collectConfigValues()
  try {
    const body = await request('/api/config', {
      method: 'POST',
      token,
      body: { values },
    })
    const data = (body && body.data) || {}
    if (token !== currentToken()) return
    const newSecret = values[CONFIG_SECRET_KEY]
    if (newSecret && newSecret !== token) setToken(newSecret)
    else await loadConfig(false)
    try {
      await loadPublicSettings()
    } catch {
      // 配置已保存；下发参数刷新失败不阻塞提示
    }

    if (currentToken() !== (newSecret || token)) return
    const parts = ['已保存并热加载']
    if (Array.isArray(data.changed) && data.changed.length) parts.push('已生效 ' + data.changed.length + ' 项')
    if (Array.isArray(data.needs_restart) && data.needs_restart.length) {
      parts.push('需重启：' + data.needs_restart.join('、'))
    }
    if (Array.isArray(data.overridden) && data.overridden.length) {
      parts.push('被 .env/环境变量覆盖（未生效）：' + data.overridden.join('、'))
    }
    if (Array.isArray(data.warnings) && data.warnings.length) {
      parts.push('提示：' + data.warnings.join('；'))
    }
    if (newSecret) parts.push('管理员令牌已更新，请用新令牌继续操作')
    configState.info = parts.join('；')
    toast('配置已保存并热加载')
  } catch (error) {
    if (token !== currentToken()) return
    configState.info = '保存失败：' + (error.message || String(error))
    toast('保存配置失败：' + (error.message || String(error)), false)
  } finally {
    configState.saving = false
  }
}

export async function reloadConfigFile() {
  const token = currentToken()
  if (!token) {
    toast('请先填写管理员令牌', false)
    return
  }
  try {
    const body = await request('/api/config/reload', { method: 'POST', token })
    const data = (body && body.data) || {}
    if (token !== currentToken()) return
    await loadConfig(false)
    try {
      await loadPublicSettings()
    } catch {
      // 忽略
    }
    if (token !== currentToken()) return
    const parts = ['已从磁盘重载']
    if (Array.isArray(data.changed) && data.changed.length) parts.push('已生效：' + data.changed.join('、'))
    if (Array.isArray(data.needs_restart) && data.needs_restart.length) {
      parts.push('需重启：' + data.needs_restart.join('、'))
    }
    if (Array.isArray(data.warnings) && data.warnings.length) {
      parts.push('提示：' + data.warnings.join('；'))
    }
    configState.info = parts.join('；')
    toast('配置已重新加载')
  } catch (error) {
    if (token !== currentToken()) return
    configState.info = '重载失败：' + (error.message || String(error))
    toast('重载失败：' + (error.message || String(error)), false)
  }
}
