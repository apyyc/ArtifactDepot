<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div v-if="upItems.length" id="upQueue">
    <div v-for="item in upItems" :key="item.uid" class="up-item">
      <span class="nm" :title="item.file.name">{{ item.file.name }}</span>
      <progress :value="item.pct" max="100"></progress>
      <span class="st" :class="statusClass(item)">{{ upItemLabel(item) }}</span>

      <template v-if="item.phase === 'queued' || item.phase === 'running'">
        <button
          v-if="upIsChunked(item)"
          class="ghost up-act"
          type="button"
          @click="item.paused ? resumeUpload(item.uid) : pauseUpload(item.uid)"
        >{{ item.paused ? '继续上传' : '暂停上传' }}</button>
        <button class="ghost up-act" type="button" @click="cancelUpload(item.uid)">放弃</button>
      </template>

      <template v-else-if="item.phase === 'failed' && item.retryable">
        <button class="ghost up-act" type="button" @click="retryUpload(item.uid)">继续上传</button>
        <button class="ghost up-act" type="button" @click="cancelUpload(item.uid)">放弃</button>
      </template>
    </div>
  </div>
</template>

<script setup>
import {
  cancelUpload,
  pauseUpload,
  resumeUpload,
  retryUpload,
  upIsChunked,
  upItemLabel,
  upItems,
} from '../../stores/upload'

defineOptions({ name: 'UploadQueue' })

function statusClass(item) {
  if (item.phase === 'done') return 'ok'
  if (item.phase === 'failed') return 'bad'
  return item.paused ? 'paused' : ''
}
</script>
