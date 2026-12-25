<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div id="sec-browse">
    <BucketBar />

    <UploadCard v-if="canUpload" />

    <div v-if="can('bucket:list') && can('object:list') && browseState.bucket" class="card">
      <BrowseToolbar :selected="selectedItems.length">
        <template #selection>
          <button v-if="can('object:download')" class="ghost" type="button" :disabled="deleteSelectionBusy" @click="onDownloadSelection">下载所选</button>
          <button v-if="can('object:delete')" class="danger" type="button" :disabled="deleteSelectionBusy" @click="onDeleteSelection">删除所选</button>
          <button class="ghost" type="button" :disabled="deleteSelectionBusy" @click="selectedKeys.clear()">取消选择</button>
        </template>
        <div class="browse-actions">
          <button v-if="can('object:mkdir')" class="ghost" type="button" @click="mkdirVisible = true">新建目录</button>
          <button
            v-if="can('object:download')"
            id="downloadDirBtn"
            :disabled="!browseState.items.length"
            class="ghost"
            type="button"
            title="下载当前目录：仅 1 个文件时直接下载；多文件或含子目录时自动打包 ZIP（浏览器原生下载，无确认）"
            @click="downloadDir()"
          >下载目录</button>
        </div>
        <ActionMenu v-if="can('object:delete_bulk')" caption="目录清理 ▾" label="目录清理"
          :disabled="deleteSelectionBusy || !browseState.items.length">
          <button class="danger" type="button" @click="openBulk('files')">
            删除当前层文件
            <small>保留所有子目录及其内容</small>
          </button>
          <button class="danger" type="button" @click="openBulk('all')">
            清空目录全部内容
            <small>删除所有文件和子目录，保留当前目录</small>
          </button>
        </ActionMenu>
      </BrowseToolbar>
      <div v-if="deleteSelectionResult" class="selection-result" role="status">
        <div>已删除 {{ deleteSelectionResult.deleted }} 项，失败 {{ deleteSelectionResult.failures.length }} 项。</div>
        <ul v-if="deleteSelectionResult.failures.length">
          <li v-for="{ key, message } in deleteSelectionResult.failures" :key="key">{{ key }}：{{ message }}</li>
        </ul>
      </div>

      <div v-if="!browseState.items.length" class="empty" role="status">
        <span v-if="browseState.loading">正在加载目录…</span>
        <span v-else-if="browseState.listFailed">目录加载失败，请刷新重试</span>
        <template v-else>
          <strong>当前目录为空</strong>
          <div v-if="canUpload">可通过上方上传区域添加文件</div>
        </template>
      </div>
      <div v-else class="browse-table">
        <FileTable
          :items="browseState.items"
          :can-download="can('object:download')"
          :can-delete="can('object:delete')"
          :can-sign="can('link:create')"
          :truncated="browseState.truncated"
          :total="browseState.total"
          :selected-keys="selectedKeys"
          :selection-disabled="deleteSelectionBusy"
          @select="selectItem"
          @select-all="selectAll"
          @enter="enterDir"
          @download="onDownload"
          @presign="onPresign"
          @delete="onDelete"
          @load-more="loadMore"
        />
      </div>
    </div>

    <MkdirDialog v-model:visible="mkdirVisible" />
    <BulkDeleteDialog v-model:visible="bulkVisible" :mode="bulkMode" />
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'

import { confirmDialog } from '../composables/useConfirm'
import { toast } from '../composables/useToast'
import { browseState, deleteObject, enterDir, loadMore, refresh } from '../stores/browse'
import { downloadDir, downloadFile, downloadSelection } from '../stores/download'
import { openPresign } from '../stores/presign'
import { can, canUpload, currentToken, settings } from '../stores/session'
import ActionMenu from '../components/browse/ActionMenu.vue'
import BrowseToolbar from '../components/browse/BrowseToolbar.vue'
import BucketBar from '../components/browse/BucketBar.vue'
import BulkDeleteDialog from '../components/browse/BulkDeleteDialog.vue'
import FileTable from '../components/browse/FileTable.vue'
import MkdirDialog from '../components/browse/MkdirDialog.vue'
import UploadCard from '../components/browse/UploadCard.vue'

defineOptions({ name: 'BrowseView' })

const mkdirVisible = ref(false)
const bulkVisible = ref(false)
const bulkMode = ref('files')
const selectedKeys = reactive(new Set())
const selectedItems = computed(() => browseState.items.filter((item) => selectedKeys.has(item.key)))
const deleteSelectionBusy = ref(false)
const deleteSelectionResult = ref(null)
let selectionContext = 0

function cancelSelection(event) {
  if (event.key !== 'Escape' || event.defaultPrevented || deleteSelectionBusy.value) return
  if (!document.querySelector('[role="dialog"]')) selectedKeys.clear()
}

onMounted(() => window.addEventListener('keydown', cancelSelection))
onUnmounted(() => window.removeEventListener('keydown', cancelSelection))

watch([() => browseState.bucket, () => browseState.prefix, currentToken], () => {
  selectionContext += 1
  selectedKeys.clear()
  deleteSelectionResult.value = null
}, { flush: 'sync' })

watch(() => browseState.items, (items) => {
  const available = new Set(items.map((item) => item.key))
  for (const key of selectedKeys) {
    if (!available.has(key)) selectedKeys.delete(key)
  }
})

function selectItem(key, checked) {
  if (checked) selectedKeys.add(key)
  else selectedKeys.delete(key)
}

function selectAll(checked) {
  selectedKeys.clear()
  if (checked) {
    for (const item of browseState.items) selectedKeys.add(item.key)
  }
}

watch(() => browseState.bucket, () => {
  mkdirVisible.value = false
  bulkVisible.value = false
})

function openBulk(mode) {
  bulkMode.value = mode === 'all' ? 'all' : 'files'
  bulkVisible.value = true
}

function onDownload(key, isDir) {
  if (isDir) downloadDir(key)
  else downloadFile(key)
}

function onDownloadSelection() {
  const items = selectedItems.value
  if (items.length === 1) onDownload(items[0].key, items[0].is_dir)
  else if (items.length > 1) downloadSelection(items.map((item) => item.key))
}

function onPresign(key, kind) {
  openPresign(key, kind)
}

async function onDelete(key, kind) {
  if (deleteSelectionBusy.value) return
  const token = currentToken()
  if (!token) {
    toast('请先填写令牌（删除仅管理员令牌可用）', false)
    return
  }
  const message = kind === 'dir'
    ? '确定删除目录 ' + key + ' ？\n仅空目录可删除：若内含文件/子目录会被拒绝，需先清空。'
    : '确定删除 ' + key + ' ？删除不可恢复'
  const ok = await confirmDialog(message)
  if (!ok) return
  try {
    await deleteObject(key)
    toast('已删除')
    await refresh()
  } catch (error) {
    toast(error.message || String(error), false)
  }
}

async function onDeleteSelection() {
  const items = selectedItems.value
  if (!items.length || deleteSelectionBusy.value) return
  const token = currentToken()
  if (!token) {
    toast('请先填写令牌（删除需要 object:delete 权限）', false)
    return
  }

  const bucket = browseState.bucket
  const context = selectionContext
  deleteSelectionBusy.value = true
  try {
    const confirmed = await confirmDialog(
      `确定删除所选的 ${items.length} 项？删除不可恢复。\n仅空目录可删除，非空目录需先清空。`,
    )
    if (!confirmed || context !== selectionContext) return
    deleteSelectionResult.value = null
    const loadedCount = browseState.items.length
    const failures = []
    let deleted = 0
    for (const { key } of items) {
      if (context !== selectionContext) return
      try {
        await deleteObject(key, { bucket, token, literalKey: true })
        deleted += 1
      } catch (error) {
        failures.push({ key, message: error.message || String(error) })
      }
    }
    if (context !== selectionContext) return
    if (deleted) {
      await refresh()
      while (context === selectionContext && browseState.truncated && browseState.items.length < loadedCount - deleted) {
        const before = browseState.items.length
        await loadMore()
        if (browseState.items.length <= before) break
      }
    }
    if (context !== selectionContext) return
    const available = new Set(browseState.items.map((item) => item.key))
    selectedKeys.clear()
    for (const { key } of failures) {
      if (available.has(key)) selectedKeys.add(key)
    }
    deleteSelectionResult.value = { deleted, failures }
  } finally {
    deleteSelectionBusy.value = false
  }
}

watch(() => settings.ui.file_page_size, (size) => {
  if (!size || browseState.limit === size) return
  browseState.limit = size
  if (browseState.bucket) refresh()
})
</script>

<style scoped>
.browse-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.browse-table {
  overflow-x: auto;
}

.selection-result {
  margin-bottom: 8px;
  font-size: 13px;
  overflow-wrap: anywhere;
}

.selection-result ul {
  margin: 4px 0 0;
  padding-left: 24px;
}

.empty {
  padding: 32px 0;
  border-top: 1px solid #e0e6ee;
  text-align: center;
  font-size: 14px;
  line-height: 1.9;
  color: #52667e;
}

.browse-table :deep(td) {
  overflow-wrap: anywhere;
}

</style>
