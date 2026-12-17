<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div class="card" id="dropZoneCard">
    <h3 class="card-title">上传文件</h3>
    <div class="upload-fields">
      <input
        id="upFile"
        ref="fileInput"
        type="file"
        multiple
        :disabled="!canUpload"
        @change="onFilesPicked"
      />
      <label>来源<input v-model="source" placeholder="可选，来源链接或说明" /></label>
      <label>备注<input v-model="note" placeholder="可选，一句话备注" /></label>
      <div class="upload-submit">
        <label>文件并发数
          <select v-model.number="concurrency">
            <option v-for="value in concurrencyOptions" :key="value" :value="value">{{ value }}</option>
          </select>
        </label>
        <button
          id="upBtn"
          type="button"
          :disabled="!canUpload"
          @click="doUpload"
        >上传</button>
      </div>
    </div>
    <div v-if="!canUpload" class="muted" id="upTokenHint">
      {{ hasToken ? '选择 Bucket 后即可上传。' : '请先填写访问令牌，再选择 Bucket。' }}
    </div>

    <input id="upResumeFile" ref="resumeInput" type="file" style="display:none;" @change="onResumePicked" />

    <div v-if="canUpload" class="upload-target muted">
      上传到：<span id="upTarget">{{ targetText }}</span>
    </div>
    <div v-if="canUpload" class="muted">可多选文件，也可以拖到页面任意位置开始上传。</div>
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

function doUpload() {
  if (!fileInput.value) return
  enqueueFiles(fileInput.value.files)
  fileInput.value.value = ''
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
.upload-fields {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr auto;
  gap: 12px;
  margin-bottom: 8px;
}

.upload-fields label,
.upload-submit {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  white-space: nowrap;
}

.upload-fields input,
.upload-fields select,
.upload-fields button {
  box-sizing: border-box;
  height: 38px;
}

.upload-fields input {
  width: 100%;
  min-width: 0;
}

.upload-fields select {
  background: #fff;
}

.upload-fields button:disabled {
  background: #a0cfff;
  border-color: #a0cfff;
  cursor: not-allowed;
}

@media (max-width: 820px) {
  .upload-fields {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .upload-submit {
    justify-content: space-between;
  }
}

@media (max-width: 520px) {
  .upload-fields {
    grid-template-columns: minmax(0, 1fr);
  }
}

.upload-target {
  margin-top: 4px;
  overflow-wrap: anywhere;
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
