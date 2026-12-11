<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div class="card browse-access">
    <div class="access-field">
      <label for="upToken">访问令牌</label>
      <div class="access-input">
        <TokenField id="upToken" :type="showToken ? 'text' : 'password'" placeholder="输入用户或管理员令牌" />
        <button class="ghost" type="button" aria-controls="upToken" :aria-pressed="showToken" @click="showToken = !showToken">
          {{ showToken ? '隐藏 Token' : '显示 Token' }}
        </button>
      </div>
    </div>

    <div class="access-field">
      <label for="bucketList">Bucket（项目）</label>
      <select
        id="bucketList"
        :value="browseState.bucket"
        :disabled="!browseState.buckets.length"
        :aria-busy="browseState.bucketStatus === 'loading'"
        @change="openBucket($event.target.value)"
      >
        <option value="" disabled>{{ bucketPrompt }}</option>
        <option v-for="name in browseState.buckets" :key="name" :value="name">{{ name }}</option>
      </select>
    </div>

    <p v-if="browseState.bucketError || linkError" class="access-error" role="alert">
      {{ browseState.bucketError || linkError }}
    </p>

    <div v-if="allowedPrefixes.length > 1" class="access-field">
      <label for="allowedPrefix">授权目录</label>
      <select id="allowedPrefix" :value="selectedPrefix" @change="enterDir($event.target.value)">
        <option v-for="prefix in allowedPrefixes" :key="prefix" :value="prefix">{{ prefix }}/</option>
      </select>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'

import TokenField from '../TokenField.vue'
import { allowedPrefixes, browseState, enterDir, loadBuckets, openBucket } from '../../stores/browse'
import { currentToken } from '../../stores/session'
import { activeTab, initialBucket } from '../../stores/ui'

defineOptions({ name: 'BucketBar' })

const hasToken = computed(() => !!currentToken())
const showToken = ref(false)
const linkError = ref('')

const bucketPrompt = computed(() => {
  if (!hasToken.value) return '请先填写令牌'
  if (browseState.bucketStatus === 'loading') return '正在查询可访问的 Bucket…'
  if (browseState.bucketStatus === 'ready') {
    return browseState.buckets.length ? '选择 Bucket' : '没有已授权的 Bucket'
  }
  if (browseState.bucketStatus === 'error') return '无法加载 Bucket'
  return '等待自动查询…'
})

const selectedPrefix = computed(() => {
  const path = browseState.prefix
  return allowedPrefixes.value
    .filter((prefix) => path === prefix || path.startsWith(prefix + '/'))
    .reduce((longest, prefix) => prefix.length > longest.length ? prefix : longest, '')
})

async function listBuckets() {
  linkError.value = ''
  if (!await loadBuckets() || !initialBucket.value) return

  const bucket = initialBucket.value
  initialBucket.value = ''
  if (browseState.buckets.includes(bucket)) {
    await openBucket(bucket)
  } else {
    linkError.value = '链接指定的 Bucket 不在当前令牌的可用列表中。'
  }
}

watch(currentToken, (token) => {
  linkError.value = ''
  if (!token) showToken.value = false
})
watch([currentToken, initialBucket, activeTab], ([token, bucket, tab], _, onCleanup) => {
  if (tab !== 'browse') {
    showToken.value = false
    return
  }
  if (!token || (!bucket && browseState.bucketStatus === 'ready')) return
  const timer = setTimeout(listBuckets, 350)
  onCleanup(() => clearTimeout(timer))
}, { immediate: true })
</script>

<style scoped>
.browse-access {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
  gap: 12px 18px;
}

.access-field {
  display: grid;
  align-content: start;
  gap: 6px;
  min-width: 0;
}

.access-field label {
  font-size: 13px;
  font-weight: 600;
}

.access-input {
  display: flex;
  gap: 8px;
}

.access-input input {
  flex: 1;
  min-width: 0;
}

.access-input button {
  white-space: nowrap;
}

.access-field input,
.access-field button,
.access-field select {
  box-sizing: border-box;
  height: 38px;
}

.access-field select {
  background: #fff;
  color: #303133;
}

.access-field :disabled {
  cursor: not-allowed;
  opacity: .65;
}

.access-error {
  grid-column: 1 / -1;
  margin: 0;
  color: #b4332e;
  font-size: 13px;
}

@media (max-width: 600px) {
  .browse-access {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
