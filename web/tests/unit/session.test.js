// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'

import {
  applyPublicSettings,
  pickNumber,
  settings,
} from '../../src/stores/session'

describe('session settings', () => {
  it('clamps numeric settings into supported ranges', () => {
    expect(pickNumber(0, 8, 1, 16)).toBe(1)
    expect(pickNumber(99, 8, 1, 16)).toBe(16)
    expect(pickNumber('bad', 8, 1, 16)).toBe(8)
  })

  it('applies public upload/download/ui settings', () => {
    applyPublicSettings({
      upload: { chunk_size: 1024, chunk_concurrency: 99, file_concurrency: 2 },
      download: { chunk_size: 1, chunk_concurrency: 0 },
      ui: { file_page_size: 5000, audit_page_size: 5 },
      package: { enabled: true, allow_directory: true },
      token: { min_length: 6, max_length: 20 },
    })

    expect(settings.upload.chunk_size).toBe(1024)
    expect(settings.upload.chunk_concurrency).toBe(16)
    expect(settings.upload.file_concurrency).toBe(2)
    expect(settings.download.chunk_size).toBe(64 * 1024)
    expect(settings.download.chunk_concurrency).toBe(1)
    expect(settings.ui.file_page_size).toBe(1000)
    expect(settings.ui.audit_page_size).toBe(10)
    expect(settings.package.supported).toBe(true)
    expect(settings.package.enabled).toBe(true)
    expect(settings.token.max_length).toBe(20)
  })

  it('keeps old servers without package data as unsupported', () => {
    applyPublicSettings({})
    expect(settings.package.supported).toBe(false)
    expect(settings.package.allow_directory).toBe(false)
  })
})
