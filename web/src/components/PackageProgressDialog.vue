<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div v-if="packageProgress.visible" id="packageProgressDialog" class="modal-mask">
    <div class="modal modal-wide" role="dialog" aria-modal="true" aria-labelledby="packageProgressTitle">
      <h3 id="packageProgressTitle" class="modal-title">正在打包目录</h3>
      <div class="dl-name">{{ packageProgress.name }}</div>
      <div class="dl-bar">
        <span :style="{ width: packageProgress.percent + '%' }"></span>
      </div>
      <div class="dl-stat">{{ packageProgress.statusText }}</div>
      <div class="muted" style="margin-top:8px;">
        打包在服务端后台进行；完成后链接即可下载。取消打包会作废该链接并删除包。
      </div>
      <div class="row" style="margin-top:12px;">
        <button
          id="pkgCancelBtn"
          class="ghost"
          type="button"
          @click="cancelPackage"
        >取消打包（链接作废）</button>
        <button
          id="pkgBgBtn"
          class="ghost"
          type="button"
          @click="hidePackageProgress"
        >后台进行</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { cancelPackage, hidePackageProgress, packageProgress } from '../stores/presign'

defineOptions({ name: 'PackageProgressDialog' })
</script>

<style scoped>
.modal-title {
  margin: 0 0 8px;
  font-size: 15px;
}
</style>
