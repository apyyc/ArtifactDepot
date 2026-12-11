<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <section v-if="downloadProgress.visible" id="downloadProgress" class="card" aria-label="下载进度">
    <div>
      <div class="dl-name" id="dlName">{{ downloadProgress.name }}</div>
      <div
        class="dl-bar"
        id="dlBar"
        role="progressbar"
        aria-label="文件下载进度"
        :aria-valuenow="downloadProgress.percent"
      >
        <span id="dlBarFill" :style="{ width: downloadProgress.percent + '%' }"></span>
      </div>
      <div class="dl-stat" id="dlStat">{{ downloadProgress.statusText }}</div>
    </div>
    <button id="dlCancelBtn" class="ghost" type="button" @click="cancelDownload">取消下载</button>
  </section>
</template>

<script setup>
import { cancelDownload, downloadProgress } from '../stores/download'

defineOptions({ name: 'DownloadProgress' })
</script>
