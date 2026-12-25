<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div class="toolbar">
    <template v-if="selected">
      <strong aria-live="polite">
        已选择 {{ selected }} 项
        <small v-if="browseState.truncated">已加载 {{ browseState.items.length }} / {{ browseState.total }} 项</small>
      </strong>
      <slot name="selection" />
    </template>
    <template v-else>
      <strong>文件管理 <small v-if="browseState.items.length || (!browseState.listFailed && !browseState.loading)">{{ browseState.total }} 项</small></strong>
      <slot />
    </template>
  </div>
  <nav aria-label="当前目录">
    <button v-if="canGoUp" type="button" aria-label="上一级" title="上一级" @click="goUp">↑</button>
    <template v-for="(part, i) in parts" :key="part.path">
      <span v-if="i" aria-hidden="true">/</span>
      <button v-if="part.fold" type="button" aria-label="展开完整路径" @click="expanded = true">…</button>
      <span v-else-if="i === parts.length - 1" aria-current="page">{{ part.name }}</span>
      <button v-else-if="allowsPrefix(part.path)" type="button" @click="enterDir(part.path)">{{ part.name }}</button>
      <span v-else>{{ part.name }}</span>
    </template>
    <button class="refresh" type="button" aria-label="刷新目录" title="刷新目录" :disabled="browseState.loading" @click="refresh()">↻</button>
  </nav>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { allowsPrefix, browseState, canGoUp, enterDir, goUp, refresh } from '../../stores/browse'

defineProps({ selected: { type: Number, default: 0 } })

const expanded = ref(false)
watch([() => browseState.bucket, () => browseState.prefix], () => { expanded.value = false })
const parts = computed(() => {
  const names = browseState.prefix ? browseState.prefix.split('/') : []
  const result = [{ name: browseState.bucket, path: '' }]
  names.forEach((name, i) => result.push({ name, path: names.slice(0, i + 1).join('/') }))
  if (!expanded.value && result.length > 4) result.splice(1, result.length - 3, { fold: true })
  return result
})
</script>

<style scoped>
.toolbar, nav {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-height: 34px;
}

strong {
  margin-right: auto;
}

small { line-height: 1; }

small, nav {
  color: #63758b;
  font-size: 13px;
  font-weight: normal;
}

nav {
  margin: 4px 0 8px;
  overflow-wrap: anywhere;
}

nav button {
  background: transparent;
  border: none;
  color: #155baa;
  overflow-wrap: anywhere;
  padding: 5px;
}

nav button:hover {
  background: #eef5ff;
}

[aria-current] {
  font-weight: 600;
  color: #23354a;
}

.refresh {
  margin-left: auto;
  font-size: 18px;
}

.toolbar :deep(button:disabled) {
  opacity: .55;
  cursor: not-allowed;
}

@media (max-width: 640px) {
  strong {
    width: 100%;
    font-size: 14px;
    line-height: 22px;
  }

  .toolbar :deep(button) {
    min-height: 36px;
    padding: 5px 7px;
    font-size: 12px;
  }

  nav button { min-height: 36px; min-width: 32px; }
}
</style>
