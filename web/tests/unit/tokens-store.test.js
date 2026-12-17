// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  applyRolePreset,
  catalogGroups,
  collectScopes,
  collectTokenBuckets,
  generateToken,
  loadTokens,
  reloadConfig,
  scopePreview,
  selectAllScopes,
  selectScopesByWrite,
  tokenCount,
  tokenGroups,
  tokenScopeRange,
  tokenStatus,
  tokensState,
} from '../../src/stores/tokens'
import { publicCatalog, setToken } from '../../src/stores/session'

function jsonResponse(data) {
  return new Response(JSON.stringify({ code: 0, message: 'success', data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

const CATALOG = {
  permissions: [
    { key: 'object:list', group: '对象读', method: 'GET', path: '/api/objects/list', label: '列对象', write: false },
    { key: 'object:upload', group: '对象写', method: 'POST', path: '/api/objects', label: '上传', write: true },
    { key: 'config:write', group: '系统', method: 'GET', path: '/api/config', label: '配置', write: true },
  ],
  roles: [
    { key: 'user', label: '用户', scopes: ['object:list'] },
    { key: 'operator', label: '操作员', scopes: ['object:list', 'object:upload'] },
    { key: 'custom', label: '自定义', scopes: [] },
  ],
  default_role: 'user',
  public: [{ method: 'GET', path: '/health' }],
}

let fetchMock

beforeEach(() => {
  publicCatalog.value = CATALOG
  setToken('admin')
  Object.assign(tokensState, {
    tokens: [],
    reveal: false,
    loading: false,
    expanded: [],
    availableBuckets: [],
    bucketsLoaded: false,
    bucketsLoading: false,
    bucketError: '',
    selectedBuckets: [],
    allBuckets: true,
    bucketText: '',
    prefixText: '',
    user: '',
    role: 'user',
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
  })
  fetchMock = vi.fn(async () => jsonResponse({}))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  setToken('')
  publicCatalog.value = null
})

describe('token catalog helpers', () => {
  it('applies role presets and catalog-order scope collection', () => {
    applyRolePreset('operator')
    expect(tokensState.scopes).toEqual(['object:list', 'object:upload'])

    tokensState.scopes = ['object:upload', 'object:list']
    expect(collectScopes()).toEqual(['object:list', 'object:upload'])

    selectAllScopes(true)
    expect(tokensState.scopes).toHaveLength(3)

    selectScopesByWrite(false)
    expect(tokensState.scopes).toEqual(['object:list'])
  })

  it('groups the permission catalog', () => {
    expect(catalogGroups().map((group) => group.name)).toEqual(['对象读', '对象写', '系统'])
    expect(catalogGroups()[1].items[0].key).toBe('object:upload')
  })

  it('merges selected and typed buckets', () => {
    expect(collectTokenBuckets()).toEqual([])

    tokensState.allBuckets = false
    tokensState.selectedBuckets = ['demo']
    tokensState.bucketText = 'proj, demo'
    expect(collectTokenBuckets()).toEqual(['demo', 'proj'])
  })

  it('previews unrestricted and out-of-whitelist prefixes', () => {
    tokensState.allBuckets = true
    expect(scopePreview()).toMatchObject({ warn: true })
    expect(scopePreview().text).toContain('未限制（全部 bucket）')

    tokensState.allBuckets = false
    tokensState.selectedBuckets = ['demo', 'proj']
    tokensState.prefixText = 'demo:a/, other:b/'
    const preview = scopePreview()
    expect(preview.text).toContain('bucket=demo,proj')
    expect(preview.text).toContain('注意：前缀所属 bucket 不在白名单：other')
    expect(preview.warn).toBe(true)
  })

  it('describes token status, scopes and ranges', () => {
    expect(tokenStatus({ expired: true }).text).toBe('已过期')
    expect(tokenStatus({ enabled: false }).text).toBe('已禁用')
    expect(tokenStatus({}).text).toBe('有效')
    expect(tokenCount({ scopes: ['a', 'b'] })).toBe(2)
    expect(tokenScopeRange({ allow_buckets: ['demo'] })).toBe('bucket=demo')
    expect(tokenGroups({ scopes: ['object:list', 'misc:x'] })).toEqual([
      { name: '对象读', keys: ['object:list'] },
      { name: '其他', keys: ['misc:x'] },
    ])
  })
})

describe('tokens store', () => {
  it('loads tokens sorted by user and optionally reveals plaintext', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({
      a: { user: 'zhao', token: 'za****01' },
      b: { user: 'admin', token: 'ad****in' },
    }))

    await loadTokens()
    expect(tokensState.tokens.map((record) => record.user)).toEqual(['admin', 'zhao'])
    expect(fetchMock.mock.calls[0][0]).toBe('/api/tokens')

    tokensState.reveal = true
    fetchMock.mockResolvedValueOnce(jsonResponse({}))
    await loadTokens()
    expect(String(fetchMock.mock.calls[1][0])).toContain('reveal=true')
  })

  it.each(['', 'fixed-value'])('creates a scoped token with optional input %s', async (customToken) => {
    tokensState.customToken = customToken
    tokensState.user = 'tester'
    tokensState.role = 'custom'
    tokensState.scopes = ['object:list']
    tokensState.allBuckets = false
    tokensState.selectedBuckets = ['demo']
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ token: 'new-token', allow_buckets: ['demo'], allow_prefixes: {} }))
      .mockResolvedValueOnce(jsonResponse({}))

    await generateToken()

    expect(tokensState.customToken).toBe('')
    expect(tokensState.resultToken).toBe('new-token')
    expect(tokensState.resultVisible).toBe(true)
    expect(tokensState.scopeInfo).toContain('bucket=demo')
    const postCall = fetchMock.mock.calls.find(([url, options]) => {
      return String(url) === '/api/tokens' && options.method === 'POST'
    })
    expect(JSON.parse(postCall[1].body)).toMatchObject({
      user: 'tester',
      token: customToken,
      create_only: true,
      role: 'custom',
      scopes: ['object:list'],
      allow_buckets: ['demo'],
    })
  })

  it('rejects prefixes outside the bucket whitelist before calling the API', async () => {
    tokensState.user = 'tester'
    tokensState.role = 'custom'
    tokensState.scopes = ['object:list']
    tokensState.allBuckets = false
    tokensState.selectedBuckets = ['demo']
    tokensState.prefixText = 'other:dir/'
    fetchMock.mockClear()

    await generateToken()

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reloads runtime configuration for the tokens card', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({
      changed: ['ui.file_page_size'],
      needs_restart: [],
      warnings: [],
    }))

    await reloadConfig()

    expect(tokensState.reloadInfo).toContain('已生效：ui.file_page_size')
  })
})
