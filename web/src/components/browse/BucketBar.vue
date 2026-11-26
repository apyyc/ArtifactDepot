<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div class="card">
    <div class="row">
      <label for="bucketInput">Bucket（项目）:</label>
      <input id="bucketInput" v-model="bucketInput" placeholder="如 project_1" @keydown.enter.prevent="submit" />
      <button type="button" @click="submit">进入</button>
      <button class="ghost" type="button" @click="listBuckets">列出 bucket</button>
    </div>
    <div id="bucketList">
      <template v-if="browseState.buckets.length">
        <a
          v-for="name in browseState.buckets"
          :key="name"
          href="#"
          class="bucket-chip"
          :class="{ selected: name === browseState.bucket }"
          @click.prevent="selectBucket(name)"
        >{{ name }}</a>
      </template>
      <span v-else class="muted">（暂无 bucket，可直接在输入框输入新名字进入）</span>
    </div>
    <div class="row" style="margin-top:8px;">
      <label for="upToken">令牌:</label>
      <TokenField
        id="upToken"
        placeholder="你的 api_token 或管理员令牌（上传/下载/签名/删除通用）"
        class="browse-token"
      />
      <span class="muted">普通用户令牌由管理员发放；管理员令牌为 config.json 中的共享令牌（可做全部操作）</span>
    </div>
  </div>
</template>

<script setup>
import { onMounted, ref, watch } from 'vue'

import TokenField from '../TokenField.vue'
import { browseState, loadBuckets, openBucket } from '../../stores/browse'
import { initialBucket } from '../../stores/ui'

defineOptions({ name: 'BucketBar' })

const bucketInput = ref(browseState.bucket)

watch(() => browseState.bucket, (value) => {
  bucketInput.value = value
})

function submit() {
  openBucket(bucketInput.value)
}

async function listBuckets() {
  await loadBuckets()
}

function selectBucket(name) {
  bucketInput.value = name
  openBucket(name)
}

async function consumeInitialBucket() {
  const bucket = initialBucket.value
  if (!bucket) return
  initialBucket.value = ''
  bucketInput.value = bucket
  await openBucket(bucket)
}

onMounted(async () => {
  await loadBuckets()
  await consumeInitialBucket()
})

watch(initialBucket, (value) => {
  if (value) consumeInitialBucket()
})
</script>

<style scoped>
.browse-token {
  box-sizing: border-box;
  width: min(380px, 100%);
}
</style>
