<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <table id="tbl">
    <thead>
      <tr>
        <th class="selection-cell">
          <input
            type="checkbox"
            aria-label="全选已加载的条目"
            :disabled="selectionDisabled || !items.length"
            :checked="allSelected"
            :indeterminate.prop="selectedCount > 0 && !allSelected"
            @change="$emit('select-all', $event.target.checked)"
          />
        </th>
        <th class="file-name-cell">名称</th>
        <th>大小</th>
        <th>时间</th>
        <th>来源</th>
        <th>上传者</th>
        <th class="file-action-cell">操作</th>
      </tr>
    </thead>
    <tbody>
      <tr v-if="prefix && canGoUp">
        <td></td>
        <td colspan="6">
          <a class="dir" href="#" @click.prevent="$emit('up')">.. 上一级</a>
        </td>
      </tr>

      <tr v-for="item in items" :key="item.key">
        <td class="selection-cell">
          <input
            type="checkbox"
            :aria-label="'选择 ' + item.name + (item.is_dir ? '/' : '')"
            :disabled="selectionDisabled"
            :checked="selectedKeys.has(item.key)"
            @change="$emit('select', item.key, $event.target.checked)"
          />
        </td>
        <td>
          <a v-if="item.is_dir" class="dir" href="#" @click.prevent="$emit('enter', item.key)">{{ item.name }}/</a>
          <template v-else>{{ item.name }}</template>
        </td>
        <td>{{ fmtSize(item.size) }}</td>
        <td class="muted">{{ fmtTime(item.mtime) }}</td>
        <template v-if="item.is_dir">
          <td>-</td>
          <td>-</td>
        </template>
        <template v-else>
          <td class="muted" :title="item.source_url || ''">{{ (item.source_url || '').slice(0, 28) }}</td>
          <td class="muted">{{ item.uploader || '-' }}</td>
        </template>
        <td class="file-action-cell">
          <div class="file-actions">
            <button type="button" @click="$emit('download', item.key, !!item.is_dir)">下载</button>
            <button type="button" @click="$emit('presign', item.key, item.is_dir ? 'dir' : 'file')">签名链接</button>
            <button type="button" class="file-action-danger" :disabled="selectionDisabled" @click="$emit('delete', item.key, item.is_dir ? 'dir' : 'file')">删除</button>
          </div>
        </td>
      </tr>

      <tr v-if="truncated">
        <td colspan="7" class="muted">
          已显示 {{ items.length }} / {{ total }} 项
          <a href="#" @click.prevent="$emit('load-more')">加载更多</a>
        </td>
      </tr>
    </tbody>
  </table>
</template>

<script setup>
import { computed } from 'vue'
import { fmtSize, fmtTime } from '../../utils/format'

defineOptions({ name: 'FileTable' })

const props = defineProps({
  items: { type: Array, default: () => [] },
  prefix: { type: String, default: '' },
  canGoUp: { type: Boolean, default: true },
  truncated: { type: Boolean, default: false },
  total: { type: Number, default: 0 },
  selectedKeys: { type: Set, default: () => new Set() },
  selectionDisabled: { type: Boolean, default: false },
})

const selectedCount = computed(() => props.items.filter((item) => props.selectedKeys.has(item.key)).length)
const allSelected = computed(() => props.items.length > 0 && selectedCount.value === props.items.length)

defineEmits(['up', 'enter', 'download', 'presign', 'delete', 'load-more', 'select', 'select-all'])
</script>

<style scoped>
.selection-cell {
  width: 1%;
  text-align: center;
}

.selection-cell input {
  width: 16px;
  height: 16px;
  padding: 0;
  margin: 0;
  vertical-align: middle;
}

.file-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
}

.file-actions button {
  border: 0;
  background: transparent;
  color: #1764b0;
  padding: 4px 6px;
  min-height: 28px;
  white-space: nowrap;
}

.file-actions button:hover {
  background: #eef5ff;
}

.file-actions .file-action-danger {
  color: #b4332e;
}

.file-actions .file-action-danger:hover {
  background: #fff1f0;
}

.file-actions button:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: -2px;
}

@media (max-width: 600px) {
  th {
    white-space: nowrap;
  }

  td:nth-child(3),
  td:nth-child(4) {
    white-space: nowrap;
  }

  .file-action-cell {
    position: sticky;
    right: 0;
    box-shadow: -1px 0 #ebeef5;
  }

  td.file-action-cell {
    background: #fff;
  }
}
</style>
