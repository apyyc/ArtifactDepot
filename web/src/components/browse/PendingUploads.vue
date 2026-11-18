<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div v-if="items.length" id="upPendingWrap">
    <div class="up-pending-head">
      未完成的上传（当前令牌）<span class="muted">（{{ items.length }} 个）</span>
    </div>
    <div class="muted up-pending-tip">
      这些是服务端保留的断点会话：页面刷新或浏览器断开后本页不会再传输（因此没有「暂停上传」）。点「继续上传」重新选择同一文件只补缺失分片，或「取消上传」删除服务端分片。列表每 8 秒刷新，其它页面/设备继续传输时会显示「最近有分片写入」。
    </div>
    <div id="upPending">
      <template v-for="item in items" :key="item.upload_id">
        <div class="up-item pending" :class="rowClass(item)">
          <span class="nm" :title="pathOf(item)">{{ item.name || item.key }}</span>
          <progress :value="percentOf(item)" max="100"></progress>
          <span class="st">{{ labelOf(item) }}</span>
          <span class="pending-state">{{ stateTextOf(item) }}</span>
          <button class="ghost up-act" type="button" @click="$emit('resume', item.upload_id)">继续上传</button>
          <button class="ghost up-act" type="button" @click="$emit('cancel', item.upload_id)">取消上传</button>
        </div>
        <div class="pending-sub">
          <span class="pending-key" :title="pathOf(item)">保存位置：{{ pathOf(item) }}</span>
          <span class="pending-ago">最后活动：{{ agoOf(item) }}</span>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup>
import { pendingActivity } from '../../stores/upload'
import { fmtAgo, fmtSize } from '../../utils/format'

defineOptions({ name: 'PendingUploads' })

defineProps({
  items: { type: Array, default: () => [] },
})

defineEmits(['resume', 'cancel'])

function percentOf(item) {
  return Math.max(0, Math.min(100, Number(item.percent) || 0))
}

function pathOf(item) {
  return (item.bucket || '') + ' / ' + (item.key || '')
}

function labelOf(item) {
  return '已传 ' + fmtSize(item.received_bytes) + ' / ' + fmtSize(item.size) +
    '（' + percentOf(item) + '%）'
}

function rowClass(item) {
  const activity = pendingActivity(item)
  return activity.active ? 'live' : 'stalled'
}

function stateTextOf(item) {
  const activity = pendingActivity(item)
  if (!activity.known) return '状态未知'
  return activity.active ? '最近有分片写入' : '已中断（未在传输）'
}

function agoOf(item) {
  const activity = pendingActivity(item)
  return activity.known ? fmtAgo(activity.idle) : '未知'
}
</script>
