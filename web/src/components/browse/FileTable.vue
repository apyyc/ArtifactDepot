<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <table id="tbl">
    <thead>
      <tr>
        <th v-if="selectable" class="selection-cell">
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
        <th class="entry-extra">来源</th>
        <th class="entry-extra">上传者</th>
        <th v-if="hasActions" class="file-action-cell">操作</th>
      </tr>
    </thead>
    <tbody>
      <tr v-if="prefix && canGoUp">
        <td v-if="selectable"></td>
        <td :colspan="hasActions ? 6 : 5">
          <a class="dir" href="#" @click.prevent="$emit('up')">.. 上一级</a>
        </td>
      </tr>

      <tr v-for="item in items" :key="item.key">
        <td v-if="selectable" class="selection-cell">
          <input
            type="checkbox"
            :aria-label="'选择 ' + item.name + (item.is_dir ? '/' : '')"
            :disabled="selectionDisabled"
            :checked="selectedKeys.has(item.key)"
            @change="$emit('select', item.key, $event.target.checked)"
          />
        </td>
        <td class="entry-name">
          <a v-if="item.is_dir" class="dir" href="#" @click.prevent="$emit('enter', item.key)">{{ item.name }}/</a>
          <template v-else>{{ item.name }}</template>
        </td>
        <td class="entry-size">{{ fmtSize(item.size) }}</td>
        <td class="muted entry-time">{{ fmtTime(item.mtime) }}</td>
        <template v-if="item.is_dir">
          <td class="entry-extra">-</td>
          <td class="entry-extra">-</td>
        </template>
        <template v-else>
          <td class="muted entry-extra" :title="item.source_url || ''">{{ (item.source_url || '').slice(0, 28) }}</td>
          <td class="muted entry-extra">{{ item.uploader || '-' }}</td>
        </template>
        <td v-if="hasActions" class="file-action-cell">
          <div class="file-actions">
            <button v-if="canDownload" type="button" @click="$emit('download', item.key, !!item.is_dir)">下载</button>
            <button v-if="canSign" type="button" @click="$emit('presign', item.key, item.is_dir ? 'dir' : 'file')">签名链接</button>
            <button v-if="canDelete" type="button" class="file-action-danger" :disabled="selectionDisabled" @click="$emit('delete', item.key, item.is_dir ? 'dir' : 'file')">删除</button>
          </div>
        </td>
      </tr>

      <tr v-if="truncated">
        <td :colspan="selectable ? 7 : hasActions ? 6 : 5" class="muted">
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
  canDownload: { type: Boolean, default: true },
  canDelete: { type: Boolean, default: true },
  canSign: { type: Boolean, default: true },
  items: { type: Array, default: () => [] },
  prefix: { type: String, default: '' },
  canGoUp: { type: Boolean, default: true },
  truncated: { type: Boolean, default: false },
  total: { type: Number, default: 0 },
  selectedKeys: { type: Set, default: () => new Set() },
  selectionDisabled: { type: Boolean, default: false },
})

const selectable = computed(() => props.canDownload || props.canDelete)
const hasActions = computed(() => selectable.value || props.canSign)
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

.dir {
  color: #155baa;
}

@media (max-width: 820px) {
  .entry-extra {
    display: none;
  }
}

@media (max-width: 640px) {
  thead, tbody {
    display: block;
  }

  tr {
    display: grid;
    grid-template-columns: 32px minmax(0, 1fr) auto;
    align-items: center;
    border-bottom: 1px solid #e0e6ee;
    padding: 6px 0;
  }

  td, th {
    padding: 4px;
    border: 0;
  }

  th:not(.selection-cell, .file-name-cell) {
    display: none;
  }

  .entry-name, .file-name-cell {
    grid-column: 2;
    font-weight: 600;
  }

  .entry-size {
    white-space: nowrap;
    font-size: 12px;
  }

  .entry-time, .file-action-cell, td[colspan] {
    grid-column: 2 / -1;
  }

  .file-actions button {
    min-height: 38px;
  }
}
</style>
