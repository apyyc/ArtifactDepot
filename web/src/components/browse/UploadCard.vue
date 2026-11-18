<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div class="card" id="dropZoneCard">
    <h3 class="card-title">上传文件</h3>
    <div class="row">
      <input
        id="upFile"
        ref="fileInput"
        type="file"
        multiple
        :disabled="!hasToken"
        :title="hasToken ? '' : '请先填写令牌'"
        @change="onFilesPicked"
      />
      <label>来源: <input v-model="source" placeholder="可选，来源链接或说明" style="width:200px;" /></label>
      <label>备注: <input v-model="note" placeholder="可选，一句话备注" style="width:180px;" /></label>
      <label>并发数:
        <select v-model.number="concurrency">
          <option v-for="value in concurrencyOptions" :key="value" :value="value">{{ value }}</option>
        </select>
      </label>
      <button
        id="upBtn"
        type="button"
        :disabled="!hasToken"
        :title="hasToken ? '' : '请先填写令牌'"
        @click="doUpload"
      >上传</button>
    </div>
    <div v-if="!hasToken" class="muted" id="upTokenHint">请先填写上方「令牌」，再选择文件或拖拽上传。</div>

    <input id="upResumeFile" ref="resumeInput" type="file" style="display:none;" @change="onResumePicked" />

    <div class="muted" style="margin-top:4px;">
      上传到：<span id="upTarget">{{ targetText }}</span>。<br />
      支持多选，或把文件<strong>拖拽到页面任意位置</strong>，松手自动上传（上传前先校验令牌）。大于分片大小（默认 8MB）的文件自动多线程分片上传；失败或暂停不丢已传分片，失败行显示<strong>「失败（可续传）」</strong>，点该行<strong>「继续上传」</strong>只补缺失分片。<br />
      「暂停上传 / 继续上传」按钮只在对应任务的进度条右侧出现，暂停在当前分片传完后生效。<br />
      刷新页面或浏览器断开后，当前令牌未完成的上传会列在下方并标注「已中断（未在传输）」；点该行「继续上传」重新选择同一文件即可从断点续传，或「取消上传」清理服务端分片（同一浏览器、同一令牌有效）。<br />
      下载大文件自动多线程分块：支持「另存为」的浏览器边下边写盘，其它浏览器在内存拼好后保存；进度弹窗可随时取消；下载参数由 config.json 的 download.* 决定。
    </div>

    <UploadQueue />
    <PendingUploads :items="visiblePending" @resume="onResumeRequest" @cancel="onCancelRequest" />
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'

import { confirmDialog } from '../../composables/useConfirm'
import { toast } from '../../composables/useToast'
import { browseState } from '../../stores/browse'
import { currentToken, publicCatalog, settings, token } from '../../stores/session'
import {
  cancelPendingUpload,
  enqueueFiles,
  fileConcurrency,
  pendingActivity,
  pendingUploads,
  refreshPendingUploads,
  resumePendingWithFile,
  schedulePendingRefresh,
  startPendingPoll,
  stopPendingPoll,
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

const hasToken = computed(() => !!token.value.trim())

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
  return browseState.bucket + ' / ' + (browseState.prefix ? browseState.prefix + '/' : '')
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

watch(token, () => {
  schedulePendingRefresh()
})

watch([() => visiblePending.value.length, token], () => {
  if (visiblePending.value.length && token.value.trim()) startPendingPoll()
  else stopPendingPoll()
}, { immediate: true })

function onVisibilityChange() {
  if (document.visibilityState === 'visible' && currentToken()) refreshPendingUploads()
}

onMounted(() => {
  refreshPendingUploads()
  document.addEventListener('visibilitychange', onVisibilityChange)
})

onUnmounted(() => {
  document.removeEventListener('visibilitychange', onVisibilityChange)
  stopPendingPoll()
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
    const ok = await confirmDialog('该断点最近仍有分片写入（可能来自其它页面/设备）。继续上传会从断点补齐缺失分片，确定继续？')
    if (!ok) return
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
