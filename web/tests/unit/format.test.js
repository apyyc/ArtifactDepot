// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'

import { fmtAgo, fmtDuration, fmtSize, fmtTime, pctOf } from '../../src/utils/format'

describe('format helpers', () => {
  it('formats sizes', () => {
    expect(fmtSize(0)).toBe('0 B')
    expect(fmtSize(1023)).toBe('1023 B')
    expect(fmtSize(1024)).toBe('1.0 KB')
    expect(fmtSize(1024 * 1024)).toBe('1.0 MB')
    expect(fmtSize(1024 * 1024 * 1024)).toBe('1.00 GB')
    expect(fmtSize(null)).toBe('-')
  })

  it('formats durations', () => {
    expect(fmtDuration(1)).toBe('1 秒')
    expect(fmtDuration(61)).toBe('1 分钟')
    expect(fmtDuration(3600)).toBe('1 小时')
    expect(fmtDuration(86400)).toBe('1 天')
  })

  it('keeps legacy timestamps without Z as-is', () => {
    expect(fmtTime('2026-01-02 03:04:05')).toBe('2026-01-02 03:04:05')
    expect(fmtTime('')).toBe('')
  })

  it('formats relative times', () => {
    expect(fmtAgo(3)).toBe('刚刚')
    expect(fmtAgo(30)).toBe('30 秒前')
    expect(fmtAgo(120)).toBe('2 分钟前')
    expect(fmtAgo(7200)).toBe('2 小时前')
  })

  it('clamps percentages', () => {
    expect(pctOf(50, 100)).toBe(50)
    expect(pctOf(150, 100)).toBe(100)
    expect(pctOf(1, 0)).toBe(0)
  })
})
