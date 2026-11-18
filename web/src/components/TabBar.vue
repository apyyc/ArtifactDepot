<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div class="tabs">
    <button
      v-for="tab in TABS"
      :key="tab.key"
      type="button"
      :data-t="tab.key"
      :class="{ active: activeTab === tab.key }"
      @click="switchTab(tab.key)"
    >{{ tab.label }}</button>
    <span style="flex:1;"></span>
    <a class="doc-link" href="/docs" target="_blank" rel="noopener"
       title="FastAPI 自动生成的交互式 API 调试台">Swagger</a>
    <a class="doc-link" href="/redoc" target="_blank" rel="noopener"
       title="FastAPI ReDoc 只读文档">ReDoc</a>
  </div>
</template>

<script setup>
import { TABS, activeTab, switchTab } from '../stores/ui'

defineOptions({ name: 'TabBar' })
</script>
