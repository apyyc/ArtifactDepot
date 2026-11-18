// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'

import {
  fmtScopeRange,
  parseList,
  parsePrefixes,
  scopeLabel,
  tokenScopeGroups,
} from '../../src/utils/scope'

describe('scope helpers', () => {
  it('parses comma and whitespace separated lists', () => {
    expect(parseList('demo, myproj，third  4th')).toEqual(['demo', 'myproj', 'third', '4th'])
    expect(parseList('')).toEqual([])
  })

  it('parses bucket:prefix pairs', () => {
    expect(parsePrefixes('demo:carryvideo/2026/, demo:tmp, bad, :x, y:')).toEqual({
      demo: ['carryvideo/2026/', 'tmp'],
    })
  })

  it('formats scope ranges', () => {
    expect(fmtScopeRange({})).toBe('未限制（全部 bucket）')
    expect(fmtScopeRange({ allow_buckets: ['a'] })).toBe('bucket=a')
    expect(fmtScopeRange({ allow_prefixes: { a: ['x/'] } })).toBe('前缀=a: x/')
  })

  it('maps scope keys to labels', () => {
    const catalog = { permissions: [{ key: 'object:list', label: '列对象' }] }
    expect(scopeLabel(catalog, 'object:list')).toBe('列对象')
    expect(scopeLabel(catalog, 'unknown')).toBe('unknown')
  })

  it('groups token scopes by catalog order and keeps unknown keys', () => {
    const catalog = {
      permissions: [
        { key: 'object:list', group: '对象读' },
        { key: 'object:upload', group: '对象写' },
      ],
    }
    expect(tokenScopeGroups(catalog, ['object:upload', 'object:list', 'misc:x'])).toEqual([
      { name: '对象读', keys: ['object:list'] },
      { name: '对象写', keys: ['object:upload'] },
      { name: '其他', keys: ['misc:x'] },
    ])
  })
})
