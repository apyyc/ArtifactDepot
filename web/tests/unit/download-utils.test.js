// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'

import {
  bulkDownloadUrl,
  etagSha256,
  metaFromHeaders,
  parseFilename,
} from '../../src/stores/download'

describe('download helpers', () => {
  it('parses RFC 5987 and plain filenames', () => {
    expect(parseFilename("attachment; filename*=UTF-8''%E4%B8%AD%E6%96%87.txt", 'x.bin'))
      .toBe('中文.txt')
    expect(parseFilename('attachment; filename="plain.bin"', 'x.bin')).toBe('plain.bin')
    expect(parseFilename('', 'fallback.bin')).toBe('fallback.bin')
  })

  it('extracts size, ranges, filename and etag from headers', () => {
    const response = new Response(null, {
      status: 200,
      headers: {
        'Content-Length': '1024',
        'Accept-Ranges': 'bytes',
        'Content-Disposition': 'attachment; filename="a.bin"',
        ETag: '"' + 'a'.repeat(64) + '"',
      },
    })
    expect(metaFromHeaders(response)).toEqual({
      size: 1024,
      ranges: true,
      filename: 'a.bin',
      etag: '"' + 'a'.repeat(64) + '"',
    })
  })

  it('uses Content-Range total size when probing with Range', () => {
    const response = new Response(null, {
      status: 206,
      headers: {
        'Content-Range': 'bytes 0-0/4096',
        'Content-Length': '1',
        'Accept-Ranges': 'bytes',
      },
    })
    expect(metaFromHeaders(response).size).toBe(4096)
  })

  it('recognizes only 64-hex ETags as SHA-256', () => {
    expect(etagSha256('"' + 'AB'.repeat(32) + '"')).toBe('ab'.repeat(32))
    expect(etagSha256('W/"' + 'ab'.repeat(32) + '"')).toBe('ab'.repeat(32))
    expect(etagSha256('"md5"')).toBe('')
    expect(etagSha256('')).toBe('')
  })

  it('builds encoded bulk download URLs', () => {
    expect(bulkDownloadUrl('demo', 'dir/中文', 'a b'))
      .toBe('/api/objects/download-bulk?bucket=demo&prefix=dir%2F%E4%B8%AD%E6%96%87&token=a%20b')
  })
})
