// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

/** 统一的 API 错误：保留 HTTP 状态码，便于调用方区分 401/403/404。 */
export class ApiError extends Error {
  constructor(message, status = 0, body = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.body = body
  }
}

export function authHeaders(token, extra = {}) {
  const headers = { ...extra }
  if (token) headers.Authorization = `Bearer ${token}`
  return headers
}

function isRawBody(body) {
  return body instanceof FormData ||
    body instanceof Blob ||
    body instanceof URLSearchParams ||
    typeof body === 'string'
}

/**
 * 同源请求封装。
 * - token 只放 Authorization 头，不拼 URL；
 * - body 为普通对象时自动 JSON 序列化；
 * - 超时通过 AbortController 实现。
 */
export async function request(path, {
  method = 'GET',
  token = '',
  headers = {},
  body = undefined,
  timeoutMs = 0,
  signal = undefined,
  cache = 'no-store',
} = {}) {
  const opts = {
    method,
    headers: authHeaders(token, headers),
    cache,
  }
  if (body !== undefined && body !== null) {
    if (isRawBody(body)) {
      opts.body = body
    } else {
      opts.body = JSON.stringify(body)
      opts.headers['Content-Type'] = 'application/json'
    }
  }

  let timer = null
  let controller = null
  if (timeoutMs > 0 && !signal) {
    controller = new AbortController()
    opts.signal = controller.signal
    timer = setTimeout(() => controller.abort(), timeoutMs)
  } else if (signal) {
    opts.signal = signal
  }

  try {
    const response = await fetch(path, opts)
    const text = await response.text()
    let data = null
    if (text) {
      try {
        data = JSON.parse(text)
      } catch {
        data = text
      }
    }
    if (!response.ok) {
      const detail = data && typeof data === 'object' ? data.detail : null
      throw new ApiError(detail || `HTTP ${response.status}`, response.status, data)
    }
    return data
  } catch (error) {
    if (error && error.name === 'AbortError') {
      throw new ApiError('请求超时', 0)
    }
    throw error
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export async function fetchIdentity(token) {
  const body = await request('/api/auth/check', { token, timeoutMs: 10000 })
  return body?.data?.valid ? body.data : null
}

/** 轻量校验令牌；无效/过期/网络错误统一返回 null。 */
export async function checkToken(token) {
  if (!token) return null
  try {
    return await fetchIdentity(token)
  } catch {
    return null
  }
}
