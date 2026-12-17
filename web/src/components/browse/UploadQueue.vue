<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div v-if="upItems.length" id="upQueue">
    <div v-for="item in upItems" :key="item.uid" class="up-item">
      <span class="nm" :title="item.file.name">{{ item.file.name }}</span>
      <progress :value="item.pct" max="100" :aria-label="item.file.name + ' 上传进度'"></progress>
      <span class="st" :class="statusClass(item)">{{ item.pct }}% · {{ upItemLabel(item) }}</span>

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

<style scoped>
#upQueue .up-item {
  flex-wrap: wrap;
  padding: 10px 0;
  border-top: 1px solid #e2e8f0;
}

#upQueue .nm {
  flex: 1 1 150px;
  font-weight: 600;
}

#upQueue progress {
  min-width: 90px;
  accent-color: #205ebc;
}

#upQueue .st {
  flex: 1 1 200px;
  overflow-wrap: anywhere;
}

#upQueue .st.paused {
  color: #945505;
}

#upQueue .st.ok {
  color: #267346;
}

#upQueue .up-act {
  min-height: 34px;
  color: #175eac;
}

@media (max-width: 640px) {
  #upQueue .nm,
  #upQueue progress,
  #upQueue .st {
    flex-basis: 100%;
    text-align: left;
    min-width: 0;
  }
}
</style>
