<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div class="card browse-access">
    <div class="access-field">
      <label for="upToken">访问令牌</label>
      <div class="access-input">
        <TokenField id="upToken" :allowed="allowed" :type="showToken ? 'text' : 'password'" placeholder="输入用户或管理员令牌" />
        <button class="ghost" type="button" aria-controls="upToken" :aria-pressed="showToken" @click="showToken = !showToken">
          {{ showToken ? '隐藏 Token' : '显示 Token' }}
        </button>
        <button v-if="allowed && can('bucket:create')" type="button" :disabled="busy"
          @click="creating = true">新建桶</button>
        <button v-if="allowed && can('bucket:delete') && !allowedPrefixes.length"
          class="danger" type="button" :disabled="busy || !browseState.bucket"
          @click="changeBucket(true)">删除桶</button>
      </div>
    </div>

    <div v-if="allowed" class="access-field">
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

    <div v-if="allowed && creating" class="modal-mask" @keydown.esc="creating = false">
      <form class="modal" role="dialog" aria-modal="true" aria-label="新建桶" @submit.prevent="changeBucket(false)">
        <label for="newBucket">新建桶</label>
        <div class="row">
          <input id="newBucket" v-model="name" placeholder="桶名称（最多 63 个字符）" required />
          <button type="submit" :disabled="busy || !name.trim()">创建</button>
          <button class="ghost" type="button" :disabled="busy" @click="creating = false">取消</button>
        </div>
      </form>
    </div>

    <p v-if="allowed && (browseState.bucketError || linkError)" class="access-error" role="alert">
      {{ browseState.bucketError || linkError }}
    </p>

    <div v-if="allowed && allowedPrefixes.length > 1" class="access-field">
      <label for="allowedPrefix">授权目录</label>
      <select id="allowedPrefix" :value="selectedPrefix" @change="enterDir($event.target.value)">
        <option v-for="prefix in allowedPrefixes" :key="prefix" :value="prefix">{{ prefix }}/</option>
      </select>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'

import { request } from '../../api/client'
import { confirmDialog } from '../../composables/useConfirm'
import { toast } from '../../composables/useToast'
import TokenField from '../TokenField.vue'
import { allowedPrefixes, browseState, enterDir, loadBuckets, openBucket } from '../../stores/browse'
import { useTabAccess } from '../../composables/useTabAccess'
import { can, currentToken } from '../../stores/session'
import { activeTab, initialBucket } from '../../stores/ui'

defineOptions({ name: 'BucketBar' })

const hasToken = computed(() => !!currentToken())
const showToken = ref(false)
const linkError = ref('')

const creating = ref(false)
const name = ref('')
const busy = ref(false)

async function changeBucket(remove) {
  if (busy.value) return
  const token = currentToken()
  const bucket = remove ? browseState.bucket : name.value.trim()
  if (!token || !bucket) return
  busy.value = true
  try {
    if (remove) {
      if (!await confirmDialog('确定删除空桶「' + bucket + '」？重新创建同名桶后原有授权仍然有效。')) return
      if (token !== currentToken()) return
      await request('/api/buckets/' + encodeURIComponent(bucket), { method: 'DELETE', token })
      toast('已删除桶：' + bucket)
    } else {
      const response = await request('/api/buckets', { method: 'POST', token, body: { bucket } })
      creating.value = false
      name.value = ''
      toast((response.data.created ? '已创建桶：' : '桶已存在：') + bucket)
    }
    if (token === currentToken() && await loadBuckets() && !remove) await openBucket(bucket)
  } catch (error) {
    toast(error.message || String(error), false)
  } finally {
    busy.value = false
  }
}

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
  creating.value = false
  name.value = ''
  if (!token) showToken.value = false
})
watch(activeTab, () => { showToken.value = false })

const allowed = useTabAccess('browse', ['bucket:list'], () => {
  if (initialBucket.value || browseState.bucketStatus !== 'ready') listBuckets()
})
</script>

<style scoped>
.browse-access {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
  gap: 12px 18px;
}

.access-field {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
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
  flex-wrap: wrap;
  gap: 8px;
}

.access-input :deep([role="status"]) {
  order: 1;
  flex-basis: 100%;
}

.access-input :deep(input) {
  flex: 1 1 170px;
  min-width: 0;
}

.access-input button {
  white-space: nowrap;
}

.access-field :deep(input),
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

@media (max-width: 780px) {
  .browse-access {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 490px) {
  .access-input :deep(input) {
    flex-basis: 100%;
  }

  .access-input button {
    flex: 1;
    padding-inline: 8px;
  }
}
</style>
