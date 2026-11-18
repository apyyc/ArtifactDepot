<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <table id="tbl">
    <thead>
      <tr>
        <th>名称</th>
        <th>大小</th>
        <th>时间</th>
        <th>来源</th>
        <th>上传者</th>
        <th>操作</th>
      </tr>
    </thead>
    <tbody>
      <tr v-if="prefix">
        <td colspan="6">
          <a class="dir" href="#" @click.prevent="$emit('up')">.. 上一级</a>
        </td>
      </tr>

      <tr v-for="item in items" :key="item.key">
        <template v-if="item.is_dir">
          <td>
            <a class="dir" href="#" @click.prevent="$emit('enter', item.key)">{{ item.name }}/</a>
          </td>
          <td>{{ fmtSize(item.size) }}</td>
          <td class="muted">{{ fmtTime(item.mtime) }}</td>
          <td>-</td>
          <td>-</td>
          <td>
            <a href="#" @click.prevent="$emit('download', item.key, true)">下载</a>
            <a href="#" @click.prevent="$emit('presign', item.key, 'dir')">签名链接</a>
            <a href="#" style="color:#f56c6c;" @click.prevent="$emit('delete', item.key, 'dir')">删除</a>
          </td>
        </template>

        <template v-else>
          <td>{{ item.name }}</td>
          <td>{{ fmtSize(item.size) }}</td>
          <td class="muted">{{ fmtTime(item.mtime) }}</td>
          <td class="muted" :title="item.source_url || ''">{{ (item.source_url || '').slice(0, 28) }}</td>
          <td class="muted">{{ item.uploader || '-' }}</td>
          <td>
            <a href="#" @click.prevent="$emit('download', item.key, false)">下载</a>
            <a href="#" @click.prevent="$emit('presign', item.key, 'file')">签名链接</a>
            <a href="#" style="color:#f56c6c;" @click.prevent="$emit('delete', item.key, 'file')">删除</a>
          </td>
        </template>
      </tr>

      <tr v-if="truncated">
        <td colspan="6" class="muted">
          已显示 {{ items.length }} / {{ total }} 项
          <a href="#" @click.prevent="$emit('load-more')">加载更多</a>
        </td>
      </tr>
    </tbody>
  </table>
</template>

<script setup>
import { fmtSize, fmtTime } from '../../utils/format'

defineOptions({ name: 'FileTable' })

defineProps({
  items: { type: Array, default: () => [] },
  prefix: { type: String, default: '' },
  truncated: { type: Boolean, default: false },
  total: { type: Number, default: 0 },
})

defineEmits(['up', 'enter', 'download', 'presign', 'delete', 'load-more'])
</script>
