// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

// 本地开发时由 Vite 代理到 FastAPI；部署时由 FastAPI 直接提供构建产物。
const BACKEND = process.env.ARTIFACT_DEPOT_BACKEND || 'http://127.0.0.1:8004'

function proxyConfig() {
  return {
    '/api': BACKEND,
    '/d': BACKEND,
    '/docs': BACKEND,
    '/redoc': BACKEND,
    '/openapi.json': BACKEND,
    '/static/swagger-ui-bundle.js': BACKEND,
    '/static/swagger-ui.css': BACKEND,
    '/static/redoc.standalone.js': BACKEND,
  }
}

export default defineConfig(({ command }) => ({
  // 生产构建由 /static/ui/ 提供入口；开发服务器仍挂在根路径，便于本地访问。
  base: command === 'serve' ? '/' : '/static/ui/',
  plugins: [vue()],
  define: {
    __VUE_OPTIONS_API__: true,
    __VUE_PROD_DEVTOOLS__: false,
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: false,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2020',
    // 内置 modulepreload polyfill 会向 index.html 注入内联脚本，严格 CSP 下不允许。
    modulePreload: { polyfill: false },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: proxyConfig(),
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.js'],
    setupFiles: ['tests/setup.js'],
  },
}))
