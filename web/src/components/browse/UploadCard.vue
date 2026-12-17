<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div class="card" id="dropZoneCard">
    <div class="upload-heading">
      <h3 class="card-title">上传文件</h3>
      <span v-if="canUpload" id="upTarget">保存到 {{ targetText }}</span>
    </div>
    <div class="upload-fields">
      <label>来源<input v-model="source" placeholder="可选，来源链接或说明" maxlength="512" /></label>
      <label>备注<input v-model="note" placeholder="可选，最多 200 字" maxlength="200" /></label>
      <label>文件并发数
        <select v-model.number="concurrency">
          <option v-for="value in concurrencyOptions" :key="value" :value="value">{{ value }}</option>
        </select>
      </label>
    </div>
    <div class="upload-picker">
      <input id="upFile" ref="fileInput" type="file" hidden multiple :disabled="!canUpload" @change="onFilesPicked" />
      <button id="upBtn" type="button" :disabled="!canUpload" @click="fileInput.click()">选择文件并上传</button>
      <div v-if="canUpload">
        <strong>支持多选，也可拖入文件直接上传</strong>
        <div class="muted">超过 {{ fmtSize(settings.upload.chunk_size) }} 自动分片，每个文件最多 {{ settings.upload.chunk_concurrency }} 路并发</div>
      </div>
    </div>
    <div v-if="!canUpload" class="muted" id="upTokenHint">
      {{ hasToken ? '选择 Bucket 后即可上传。' : '请先填写访问令牌，再选择 Bucket。' }}
    </div>

    <input id="upResumeFile" ref="resumeInput" type="file" style="display:none;" @change="onResumePicked" />

    <details class="upload-help muted">
      <summary>上传、续传与下载说明</summary>
      <p>文件并发数控制同时上传的文件数量。大文件按服务端设置分片并发上传。暂停在当前分片完成后生效，继续上传时只补缺失的分片。</p>
      <p>页面刷新后，可在未完成的任务中重新选择同一文件续传。取消上传会删除服务端已收到的分片。</p>
      <p>下载由浏览器接管，可在浏览器的下载列表中查看进度或取消。网页不会主动分片下载。</p>
    </details>

    <UploadQueue />
    <PendingUploads v-if="hasToken" :items="visiblePending" :status="pendingStatus"
      @resume="onResumeRequest" @cancel="onCancelRequest" />
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'

import { confirmDialog } from '../../composables/useConfirm'
import { fmtSize } from '../../utils/format'
import { toast } from '../../composables/useToast'
import { browseState } from '../../stores/browse'
import { currentToken, publicCatalog, settings } from '../../stores/session'
import { activeTab } from '../../stores/ui'
import {
  cancelPendingUpload,
  enqueueFiles,
  fileConcurrency,
  pendingActivity,
  pendingStatus,
  pendingUploads,
  refreshPendingUploads,
  resumePendingWithFile,
  upItems,
  uploadNote,
  uploadSource,
} from '../../stores/upload'
import PendingUploads from './PendingUploads.vue'
import UploadQueue from './UploadQueue.vue'

defineOptions({ name: 'UploadCard' })

const fileInput = ref(null)
const resumeInput = ref(null)
const resumePendingId = ref('')
const resumePendingToken = ref('')

const hasToken = computed(() => !!currentToken())
const canUpload = computed(() => hasToken.value && !!browseState.bucket)

const source = computed({
  get: () => uploadSource.value,
  set: (value) => { uploadSource.value = value },
})
const note = computed({
  get: () => uploadNote.value,
  set: (value) => { uploadNote.value = value },
})
const concurrency = computed({
  get: () => fileConcurrency.value,
  set: (value) => {
    const number = Number(value)
    fileConcurrency.value = Number.isFinite(number) ? Math.min(10, Math.max(1, number)) : 1
  },
})

const concurrencyOptions = computed(() => {
  const values = new Set([1, 2, 3, 5])
  const configured = publicCatalog.value && publicCatalog.value.upload
    ? publicCatalog.value.upload.file_concurrency
    : settings.upload.file_concurrency
  if (configured) values.add(Number(configured))
  if (fileConcurrency.value) values.add(Number(fileConcurrency.value))
  return Array.from(values).filter((value) => Number.isFinite(value)).sort((a, b) => a - b)
})

const visiblePending = computed(() => pendingUploads.filter((item) => {
  if (!item || !item.upload_id) return false
  return !upItems.some((active) => active.upload_id === item.upload_id)
}))

const targetText = computed(() => {
  return browseState.bucket + ' /' + (browseState.prefix ? ' ' + browseState.prefix + '/' : '')
})

watch(() => {
  const catalog = publicCatalog.value
  return catalog && catalog.upload ? catalog.upload.file_concurrency : null
}, (value) => {
  const number = Number(value)
  if (Number.isFinite(number) && number > 0) {
    fileConcurrency.value = Math.min(10, Math.max(1, number))
  }
}, { immediate: true })

watch([currentToken, activeTab], ([token, tab], _, onCleanup) => {
  if (!token || tab !== 'browse') return
  const initial = setTimeout(refreshVisiblePending, 500)
  const poll = setInterval(() => {
    if (pendingStatus.value !== 'unavailable') refreshVisiblePending()
  }, 8000)
  onCleanup(() => {
    clearTimeout(initial)
    clearInterval(poll)
  })
}, { immediate: true })

function refreshVisiblePending() {
  if (document.visibilityState === 'visible' && activeTab.value === 'browse' && currentToken()) {
    refreshPendingUploads()
  }
}

onMounted(() => {
  document.addEventListener('visibilitychange', refreshVisiblePending)
})

onUnmounted(() => {
  document.removeEventListener('visibilitychange', refreshVisiblePending)
})

function onFilesPicked(event) {
  const input = event.target
  enqueueFiles(input.files)
  input.value = ''
}

async function onResumeRequest(uploadId) {
  const item = pendingUploads.find((entry) => entry && entry.upload_id === uploadId)
  if (!item) {
    toast('该未完成上传已不存在，请刷新后重试', false)
    refreshPendingUploads()
    return
  }
  const tokenValue = currentToken()
  if (!tokenValue) {
    toast('请先填写令牌，再继续上传', false)
    return
  }
  const activity = pendingActivity(item)
  if (activity.active) {
    const ok = await confirmDialog('这个任务可能仍在其他页面或设备上传。确定在本页继续上传？')
    if (!ok || tokenValue !== currentToken()) return
  }
  resumePendingId.value = uploadId
  resumePendingToken.value = tokenValue
  if (!resumeInput.value) {
    toast('页面缺少续传文件选择框', false)
    return
  }
  resumeInput.value.value = ''
  resumeInput.value.click()
}

async function onResumePicked(event) {
  const input = event.target
  const file = input.files && input.files[0]
  const uploadId = resumePendingId.value
  resumePendingId.value = ''
  input.value = ''
  if (!file || !uploadId) return
  await resumePendingWithFile(uploadId, file, resumePendingToken.value)
}

function onCancelRequest(uploadId) {
  cancelPendingUpload(uploadId)
}
</script>

<style scoped>
.upload-heading,
.upload-picker,
.upload-fields label {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
}

.upload-heading {
  justify-content: space-between;
  margin-bottom: 12px;
}

.upload-heading h3 {
  margin: 0;
  white-space: nowrap;
}

#upTarget {
  overflow-wrap: anywhere;
  color: #425d80;
}

.upload-fields {
  display: grid;
  grid-template-columns: 1fr 1fr auto;
  gap: 12px;
}

.upload-fields label {
  white-space: nowrap;
  min-width: 0;
}

.upload-fields input,
.upload-fields select {
  min-width: 0;
  width: 100%;
  height: 36px;
  box-sizing: border-box;
  background: white;
}

.upload-fields select {
  width: 66px;
}

.upload-picker {
  margin-top: 12px;
  padding: 14px;
  background: #f4f8ff;
  border: 1px dashed #95b5e4;
  border-radius: 8px;
  gap: 16px;
  line-height: 1.65;
}

.upload-picker button {
  min-height: 40px;
  color: white;
  background: #205ebc;
  border-color: #205ebc;
}

.upload-picker button:disabled {
  opacity: .55;
  cursor: not-allowed;
}

.upload-picker .muted {
  color: #506480;
}

@media (max-width: 640px) {
  .upload-fields {
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }

  .upload-picker {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    text-align: center;
  }
}

.upload-help {
  color: #606266;
  margin-top: 6px;
}

.upload-help summary {
  width: fit-content;
  cursor: pointer;
}

.upload-help p {
  margin: 4px 0;
  line-height: 1.5;
}
</style>
