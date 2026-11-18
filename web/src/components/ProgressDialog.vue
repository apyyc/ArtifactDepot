<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div v-if="progressState.visible" id="dlModal" class="modal-mask">
    <div class="modal modal-wide" role="dialog" aria-modal="true" aria-label="传输进度">
      <h3 id="dlTitle" class="modal-title">{{ progressState.title }}</h3>
      <div class="dl-name" id="dlName">{{ progressState.name }}</div>
      <div class="dl-bar" id="dlBar">
        <span id="dlBarFill" :style="{ width: percentText }"></span>
      </div>
      <div class="dl-stat" id="dlStat">{{ progressState.statusText }}</div>
      <div class="muted" id="dlHint" style="margin-top:8px;">{{ progressState.hint }}</div>
      <div class="row" style="margin-top:12px;">
        <button
          v-if="progressState.showCancelDownload"
          id="dlCancelBtn"
          class="ghost"
          type="button"
          @click="cancelDownload"
        >取消下载</button>
        <button
          v-if="progressState.showPackageActions"
          id="pkgCancelBtn"
          class="ghost"
          type="button"
          @click="$emit('cancel-package')"
        >取消打包（链接作废）</button>
        <button
          v-if="progressState.showPackageActions"
          id="pkgBgBtn"
          class="ghost"
          type="button"
          @click="$emit('background-package')"
        >后台进行</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'

import { cancelDownload } from '../stores/download'
import { progressState } from '../stores/progress'

defineOptions({ name: 'ProgressDialog' })
defineEmits(['cancel-package', 'background-package'])

const percentText = computed(() => Number(progressState.percent || 0).toFixed(1) + '%')
</script>

<style scoped>
.modal-title {
  margin: 0 0 8px;
  font-size: 15px;
}
</style>
