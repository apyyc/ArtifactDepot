<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div v-if="visible" id="bulkDeleteModal" class="modal-mask">
    <div class="modal modal-wide" role="dialog" aria-modal="true" aria-label="批量删除">
      <h3 class="modal-title">{{ modeLabel }}</h3>
      <div class="muted modal-target">目标位置：{{ targetPath }}</div>
      <div id="bulkPreview" class="bulk-preview" :class="{ 'bulk-preview-err': previewError }">{{ previewText }}</div>
      <div class="bulk-warning">
        <strong v-if="!browseState.prefix && mode === 'all'">正在清空整个存储桶，桶本身保留。</strong>
        {{ warning }}
      </div>
      <label for="bulkConfirm">请输入{{ browseState.prefix ? '目录名' : '桶名' }}「{{ targetName }}」确认</label>
      <div class="row" style="margin-top:6px;">
        <input
          ref="confirmInput"
          v-model="confirmText"
          id="bulkConfirm"
          autocomplete="off"
          spellcheck="false"
          style="flex:1;"
          @keydown.enter.prevent="onEnter"
        />
      </div>
      <div class="bulk-hint" :class="hintClass">{{ hintText }}</div>
      <div class="row" style="margin-top:12px;">
        <button
          id="bulkDoBtn"
          class="danger-solid"
          type="button"
          :disabled="!canConfirm"
          @click="doBulkDelete"
        >{{ buttonText }}</button>
        <button class="ghost" type="button" @click="close">取消</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'

import { request } from '../../api/client'
import { toast } from '../../composables/useToast'
import { browseState, refresh } from '../../stores/browse'
import { currentToken } from '../../stores/session'
import { fmtSize } from '../../utils/format'

defineOptions({ name: 'BulkDeleteDialog' })

const props = defineProps({
  visible: { type: Boolean, default: false },
  mode: { type: String, default: 'files' },
})
const emit = defineEmits(['update:visible'])

const busy = ref(false)
const previewOk = ref(false)
const previewText = ref('')
const previewError = ref(false)
const confirmText = ref('')
const confirmInput = ref(null)
let sequence = 0

const targetName = computed(() => {
  if (!browseState.prefix) return browseState.bucket
  const parts = browseState.prefix.split('/').filter(Boolean)
  return parts.length ? parts[parts.length - 1] : browseState.bucket
})

const targetPath = computed(() => {
  return browseState.bucket + ' / ' + (browseState.prefix ? browseState.prefix + '/' : '')
})

const modeLabel = computed(() => props.mode === 'all' ? '清空目录全部内容' : '删除当前层文件')

const warning = computed(() => props.mode === 'all'
  ? '注意：删除不可恢复。将递归删除本目录下的全部文件与子目录（当前目录本身保留，bucket 清单文件受保护）。'
  : '注意：删除不可恢复。只删除本目录下的直接文件；子目录及其内部文件会保留；隐藏文件与 .keep 占位文件保留。')

const isMatch = computed(() => confirmText.value.trim() === targetName.value)

const canConfirm = computed(() => !busy.value && previewOk.value && isMatch.value)

const buttonText = computed(() => busy.value ? '删除中…' : '确认删除')

const hintText = computed(() => {
  if (!confirmText.value.trim()) return '请输入目录名：' + targetName.value
  if (isMatch.value) return '名称匹配，可以执行删除'
  return '名称不匹配：需精确输入「' + targetName.value + '」'
})

const hintClass = computed(() => {
  if (!confirmText.value.trim()) return ''
  return isMatch.value ? 'ok' : 'bad'
})

function bulkErrText(error) {
  const message = error && error.message ? error.message : String(error)
  const status = error && error.status
  if (status === 403) {
    if (message.indexOf('object:delete_bulk') >= 0) {
      return '权限不足：缺少 object:delete_bulk 权限点，请联系管理员在「Token 管理」里为该 token 勾选「批量删除目录内容」（operator / admin 预设已包含）'
    }
    return '权限不足：该 token 的资源范围不允许删除此 bucket / 路径（' + message + '）'
  }
  if (status === 401) return '令牌无效或已过期，请重新填写令牌（' + message + '）'
  if (status === 404) return '目录不存在或不是目录（' + message + '）'
  return message
}

async function loadPreview(mySequence) {
  const token = currentToken()
  if (!token) {
    previewOk.value = false
    previewError.value = true
    previewText.value = '预览失败：请先填写令牌'
    return
  }
  try {
    const body = await request('/api/objects/bulk-delete', {
      method: 'POST',
      token,
      body: {
        bucket: browseState.bucket,
        prefix: browseState.prefix || '',
        mode: props.mode,
        dry_run: true,
      },
    })
    if (mySequence !== sequence || !props.visible) return
    const data = (body && body.data) || {}
    const files = Number(data.files) || 0
    const dirs = Number(data.dirs) || 0
    const bytes = Number(data.bytes) || 0
    const errors = Array.isArray(data.errors) ? data.errors : []
    let text = '将删除 ' + files + ' 个文件'
    if (props.mode === 'all') text += '、' + dirs + ' 个目录'
    text += '，共 ' + fmtSize(bytes)
    if (errors.length) text += '（有 ' + errors.length + ' 项无法预览）'
    previewText.value = text
    previewError.value = false
    previewOk.value = true
  } catch (error) {
    if (mySequence !== sequence || !props.visible) return
    previewOk.value = false
    previewError.value = true
    previewText.value = '预览失败：' + bulkErrText(error)
  }
}

async function doBulkDelete() {
  if (!canConfirm.value) return
  const token = currentToken()
  if (!token) { toast('请先填写令牌', false); return }
  const name = targetName.value
  const path = targetPath.value
  const mode = props.mode
  busy.value = true
  try {
    const body = await request('/api/objects/bulk-delete', {
      method: 'POST',
      token,
      body: {
        bucket: browseState.bucket,
        prefix: browseState.prefix || '',
        mode,
        dry_run: false,
        confirm: name,
      },
    })
    const data = (body && body.data) || {}
    const files = Number(data.files) || 0
    const dirs = Number(data.dirs) || 0
    const bytes = Number(data.bytes) || 0
    const errors = Array.isArray(data.errors) ? data.errors : []
    close()
    if (errors.length) {
      const first = errors[0] || {}
      const detail = first.key ? '（如 ' + first.key + (first.error ? '：' + first.error : '') + '）' : ''
      toast('部分失败：成功删除 ' + files + ' 个文件' +
        (mode === 'all' ? '、' + dirs + ' 个目录' : '') +
        '，有 ' + errors.length + ' 项失败' + detail, false)
    } else {
      toast('已删除 ' + files + ' 个文件' +
        (mode === 'all' ? '、' + dirs + ' 个目录' : '') +
        '，共 ' + fmtSize(bytes) + '　' + path)
    }
    await refresh()
  } catch (error) {
    busy.value = false
    toast('删除失败：' + bulkErrText(error), false)
  }
}

function close() {
  sequence += 1
  emit('update:visible', false)
  busy.value = false
  previewOk.value = false
  confirmText.value = ''
}

function onEnter() {
  if (canConfirm.value) doBulkDelete()
}

function onKeydown(event) {
  if (!props.visible) return
  if (event.key === 'Escape') {
    event.preventDefault()
    close()
  }
}

watch(() => props.visible, async (visible) => {
  if (!visible) {
    sequence += 1
    return
  }
  busy.value = false
  previewOk.value = false
  previewError.value = false
  confirmText.value = ''
  previewText.value = '（正在统计将删除的内容…）'
  const mySequence = ++sequence
  await nextTick()
  if (confirmInput.value) confirmInput.value.focus()
  await loadPreview(mySequence)
})

onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => window.removeEventListener('keydown', onKeydown))
</script>

<style scoped>
.modal-title {
  margin: 0 0 8px;
  font-size: 15px;
}

.modal-target {
  overflow-wrap: anywhere;
  margin-bottom: 8px;
}

.bulk-warning strong {
  display: block;
  margin-bottom: 6px;
}
</style>
