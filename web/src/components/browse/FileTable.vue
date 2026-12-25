<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <table id="tbl" :class="{ selectable }">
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
        <th class="entry-size">大小</th>
        <th class="entry-time">修改时间</th>
        <th class="entry-extra">来源</th>
        <th class="entry-extra">上传者</th>
        <th v-if="hasActions" class="file-action-cell">操作</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="item in items" :key="item.key" :class="{ selected: selectedKeys.has(item.key) }">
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
          <div class="name-line" :title="item.name">
            <EntryIcon :item="item" />
            <a v-if="item.is_dir" class="dir" href="#" @click.prevent="$emit('enter', item.key)">{{ item.name }}/</a>
            <details v-else>
              <summary :aria-label="item.name + '，展开或收起详情'">
                <span>{{ item.name.slice(0, item.name.length - extension(item.name).length) }}</span>{{ extension(item.name) }}
              </summary>
              <div>{{ item.name }}</div>
              <div>来源：{{ item.source_url || '—' }}</div>
              <div>上传者：{{ item.uploader || '—' }}</div>
            </details>
          </div>
        </td>
        <td class="entry-size">{{ fmtSize(item.size) }}</td>
        <td class="muted entry-time">{{ fmtTime(item.mtime) }}</td>
        <td class="muted entry-extra" :title="item.source_url || ''">{{ item.source_url || '—' }}</td>
        <td class="muted entry-extra" :title="item.uploader || ''">{{ item.uploader || '—' }}</td>
        <td v-if="hasActions" class="file-action-cell">
          <div class="file-actions">
            <button v-if="canDownload" type="button" @click="$emit('download', item.key, !!item.is_dir)">下载</button>
            <ActionMenu v-if="canSign || canDelete" caption="•••" :label="'更多操作 ' + item.name">
              <button v-if="canSign" type="button" @click="$emit('presign', item.key, item.is_dir ? 'dir' : 'file')">签名链接</button>
              <button v-if="canDelete" type="button" class="danger" :disabled="selectionDisabled"
                @click="$emit('delete', item.key, item.is_dir ? 'dir' : 'file')">{{ item.is_dir ? '删除目录' : '删除文件' }}</button>
            </ActionMenu>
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

import ActionMenu from './ActionMenu.vue'
import EntryIcon from './EntryIcon.vue'

function extension(name) {
  return name.slice(1).match(/\.[^.]{1,10}$/)?.[0] || ''
}

defineOptions({ name: 'FileTable' })

const props = defineProps({
  canDownload: { type: Boolean, default: true },
  canDelete: { type: Boolean, default: true },
  canSign: { type: Boolean, default: true },
  items: { type: Array, default: () => [] },
  truncated: { type: Boolean, default: false },
  total: { type: Number, default: 0 },
  selectedKeys: { type: Set, default: () => new Set() },
  selectionDisabled: { type: Boolean, default: false },
})

const selectable = computed(() => props.canDownload || props.canDelete)
const hasActions = computed(() => selectable.value || props.canSign)
const selectedCount = computed(() => props.items.filter((item) => props.selectedKeys.has(item.key)).length)
const allSelected = computed(() => props.items.length > 0 && selectedCount.value === props.items.length)

defineEmits(['enter', 'download', 'presign', 'delete', 'load-more', 'select', 'select-all'])
</script>

<style scoped>
table { table-layout: fixed; }
tbody tr:hover { background: #f7faff; }
tr.selected, tr.selected:hover {
  background: #eaf3ff;
}

.selection-cell {
  width: 20px;
  text-align: center;
}

.selection-cell input {
  width: 16px;
  height: 16px;
  padding: 0;
  margin: 0;
  vertical-align: middle;
}

.name-line, summary, .file-actions {
  display: flex;
  align-items: center;
}

.name-line {
  gap: 7px;
}

.name-line svg { flex: none; }
.dir { color: #155baa; }
details { min-width: 0; }
summary { cursor: pointer; white-space: nowrap; }
summary:hover { color: #155baa; }
summary::after {
  content: '⌄';
  margin-left: 5px;
  color: #64778f;
}
details[open] summary::after { transform: rotate(180deg); }
details div { margin-top: 6px; color: #55677a; }

summary span, .entry-extra {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.entry-extra { width: 10%; }
.entry-time { width: 136px; }
.entry-size { width: 76px; text-align: right; }
.file-action-cell { width: 94px; text-align: right; }
.file-actions { justify-content: flex-end; gap: 4px; }

.file-actions > button, .file-actions :deep(.actions > button) {
  background: transparent;
  border: 0;
  color: #155baa;
  padding: 6px 8px;
  min-height: 30px;
}

.file-actions > button:hover, .file-actions :deep(.actions > button:hover) {
  background: #e5efff;
}

@media (max-width: 820px) {
  .entry-extra {
    display: none;
  }
}

@media (max-width: 640px) {
  table, thead, tbody { display: block; }

  tr {
    display: grid;
    grid-template-columns: 0 auto minmax(0, 1fr) auto;
    align-items: center;
    border-bottom: 1px solid #e0e6ee;
    padding: 5px 0;
  }

  .selectable tr { grid-template-columns: 30px auto minmax(0, 1fr) auto; }

  td, th {
    padding: 3px;
    border: 0;
  }

  thead { background: #fafafa; }
  th:not(.selection-cell, .file-name-cell) { display: none; }
  .entry-name, .file-name-cell {
    grid-column: 2 / 4;
    min-width: 0;
    font-weight: 600;
  }

  .entry-size, .entry-time {
    grid-row: 2;
    font-size: 12px;
    width: auto;
  }

  .entry-size { grid-column: 2; }
  .entry-time { grid-column: 3 / -1; }
  td[colspan] { grid-column: 1 / -1; }
  .file-action-cell {
    grid-column: 4;
    grid-row: 1;
    width: auto;
  }

  .file-actions > button, .file-actions :deep(.actions > button) {
    min-height: 36px;
    padding: 4px 6px;
  }
}
</style>
