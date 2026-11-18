// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  configFieldsByGroup,
  configGroups,
  configSchema,
  configState,
  collectConfigValues,
  fieldBadges,
  fieldDescription,
  loadConfig,
  reloadConfigFile,
  saveConfig,
  secretPlaceholder,
} from '../../src/stores/config'
import { publicCatalog, setToken, token } from '../../src/stores/session'

function jsonResponse(data) {
  return new Response(JSON.stringify({ code: 0, message: 'success', data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

function snapshot() {
  return {
    path: '/tmp/cfg.json',
    exists: true,
    error: '',
    groups: ['基础', '界面', '网络与安全'],
    schema: [
      { key: 'ui_enabled', label: '启用网页 UI', group: '界面', type: 'bool', default: true, restart: false, description: '' },
      { key: 'ui.file_page_size', label: '文件列表每页条数', group: '界面', type: 'int', min: 10, max: 1000, default: 200, restart: false, description: '每页条数' },
      { key: 'port', label: '监听端口', group: '基础', type: 'int', min: 1, max: 65535, default: 8004, restart: true, description: '' },
      { key: 'access_token', label: '管理员共享令牌', group: '网络与安全', type: 'secret', default: '', restart: false, description: '' },
      { key: 'allowed_hosts', label: '白名单', group: '网络与安全', type: 'list', default: ['*'], restart: false, description: '' },
    ],
    values: {
      ui_enabled: true,
      ui: { file_page_size: 50 },
      port: 8004,
      access_token: '********',
      allowed_hosts: ['a', 'b'],
    },
    effective: {
      ui_enabled: true,
      ui: { file_page_size: 100 },
      port: 8004,
      access_token: '********',
      allowed_hosts: ['a', 'b'],
    },
    sources: {
      ui_enabled: 'config.json',
      'ui.file_page_size': '.env',
      access_token: 'config.json',
    },
    overridden: ['ui.file_page_size'],
    restart_required: ['port'],
    warnings: ['管理员令牌过弱'],
  }
}

let fetchMock

beforeEach(() => {
  Object.assign(configState, {
    snapshot: null,
    info: '',
    path: '-',
    loading: false,
    saving: false,
    formValues: {},
  })
  publicCatalog.value = null
  setToken('admin')
  fetchMock = vi.fn(async () => jsonResponse({}))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  setToken('')
  publicCatalog.value = null
})

describe('config store', () => {
  it('loads the snapshot into editable form values', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(snapshot()))

    await loadConfig(true)

    expect(configState.snapshot.path).toBe('/tmp/cfg.json')
    expect(configState.path).toBe('/tmp/cfg.json')
    expect(configState.formValues.ui_enabled).toBe(true)
    expect(configState.formValues['ui.file_page_size']).toBe('50')
    expect(configState.formValues.port).toBe('8004')
    expect(configState.formValues.access_token).toBe('')
    expect(configState.formValues.allowed_hosts).toBe('a, b')
    expect(configState.info).toContain('已加载 5 项配置')
    expect(configState.info).toContain('被 .env/环境变量覆盖：ui.file_page_size')
    expect(configState.info).toContain('告警：管理员令牌过弱')

    expect(configGroups.value).toEqual(['基础', '界面', '网络与安全'])
    expect(configSchema.value).toHaveLength(5)
    expect(configFieldsByGroup.value['界面']).toHaveLength(2)
  })

  it('marks restart and .env overridden fields', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(snapshot()))
    await loadConfig(true)

    const port = configSchema.value.find((field) => field.key === 'port')
    const pageSize = configSchema.value.find((field) => field.key === 'ui.file_page_size')
    const secret = configSchema.value.find((field) => field.key === 'access_token')

    expect(fieldBadges(port).map((badge) => badge.text)).toContain('需重启')
    expect(fieldBadges(pageSize).map((badge) => badge.text)).toContain('被 .env 覆盖')
    expect(fieldDescription(pageSize)).toContain('每页条数')
    expect(fieldDescription(pageSize)).toContain('当前生效：100')
    expect(secretPlaceholder(secret)).toBe('已设置，留空表示保持原值')
  })

  it('collects typed, list, secret and boolean values', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(snapshot()))
    await loadConfig(true)
    Object.assign(configState.formValues, {
      ui_enabled: false,
      'ui.file_page_size': '75',
      port: '9000',
      access_token: 'new-admin',
      allowed_hosts: 'x, y',
    })

    expect(collectConfigValues()).toEqual({
      ui_enabled: false,
      'ui.file_page_size': '75',
      port: '9000',
      access_token: 'new-admin',
      allowed_hosts: ['x', 'y'],
    })
  })

  it('saves values, rotates the admin token and refreshes settings', async () => {
    fetchMock.mockImplementation(async (url, options = {}) => {
      const parsed = new URL(url, 'http://localhost')
      if (parsed.pathname === '/api/config' && options.method === 'POST') {
        return jsonResponse({ changed: ['ui'], needs_restart: [], overridden: [], warnings: [] })
      }
      if (parsed.pathname === '/api/config') return jsonResponse(snapshot())
      if (parsed.pathname === '/api/auth/permissions') {
        return jsonResponse({ permissions: [], public: [], roles: [], default_role: 'user' })
      }
      return jsonResponse({})
    })

    await loadConfig(true)
    configState.formValues.access_token = 'new-admin-token'
    configState.formValues['ui.file_page_size'] = '75'

    await saveConfig()

    expect(token.value).toBe('new-admin-token')
    expect(configState.info).toContain('已保存并热加载')
    expect(configState.info).toContain('管理员令牌已更新')
    const postCall = fetchMock.mock.calls.find(([url, options]) => {
      return String(url) === '/api/config' && options.method === 'POST'
    })
    expect(JSON.parse(postCall[1].body).values.access_token).toBe('new-admin-token')
  })

  it('reloads the config file and refreshes the panel', async () => {
    fetchMock.mockImplementation(async (url, options = {}) => {
      const parsed = new URL(url, 'http://localhost')
      if (parsed.pathname === '/api/config/reload' && options.method === 'POST') {
        return jsonResponse({ changed: ['ui.file_page_size'], needs_restart: [], warnings: [] })
      }
      if (parsed.pathname === '/api/config') return jsonResponse(snapshot())
      if (parsed.pathname === '/api/auth/permissions') {
        return jsonResponse({ permissions: [], public: [], roles: [], default_role: 'user' })
      }
      return jsonResponse({})
    })

    await reloadConfigFile()

    expect(configState.info).toContain('已从磁盘重载')
    expect(configState.info).toContain('已生效：ui.file_page_size')
  })

  it('clears the panel when no token is present', async () => {
    setToken('')
    await loadConfig(true)

    expect(configState.snapshot).toBeNull()
    expect(configState.path).toBe('-')
    expect(configState.info).toContain('填写令牌后自动加载配置')
  })
})
