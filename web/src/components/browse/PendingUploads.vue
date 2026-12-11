<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <section id="upPendingWrap" aria-labelledby="upPendingTitle">
    <h4 id="upPendingTitle" class="up-pending-head">
      未完成的上传（当前令牌）<span v-if="items.length" class="muted"> · {{ items.length }} 个</span>
    </h4>
    <p v-if="summary" class="muted up-pending-tip" role="status">{{ summary }}</p>
    <div v-if="items.length" id="upPending">
      <div v-for="item in items" :key="item.upload_id" class="up-item pending"
        :class="{ live: pendingActivity(item).active && item.received_bytes > 0 }">
        <div class="pending-title">
          <span class="nm" :title="pathOf(item)">{{ item.name || item.key }}</span>
          <span class="pending-state">{{ stateTextOf(item) }}</span>
        </div>
        <div class="pending-meter">
          <progress :value="percentOf(item)" max="100" :aria-label="'上传进度：' + (item.name || item.key)"></progress>
          <span class="st">{{ labelOf(item) }}</span>
        </div>
        <div class="pending-sub">
          <span class="pending-key" :title="pathOf(item)">保存位置：{{ pathOf(item) }}</span>
          <span class="pending-ago">最后活动：{{ agoOf(item) }}</span>
        </div>
        <div class="pending-actions">
          <button class="ghost up-act" type="button" @click="$emit('resume', item.upload_id)">继续上传</button>
          <button class="ghost up-act" type="button" @click="$emit('cancel', item.upload_id)">取消上传</button>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue'

import { pendingActivity } from '../../stores/upload'
import { fmtAgo, fmtSize } from '../../utils/format'

defineOptions({ name: 'PendingUploads' })

const props = defineProps({
  items: { type: Array, default: () => [] },
  status: { type: String, default: 'ready' },
})

defineEmits(['resume', 'cancel'])

const summary = computed(() => {
  if (props.status === 'idle') return '正在查询上传进度…'
  if (props.status === 'unavailable') return '当前令牌无法查看上传进度。'
  if (props.status === 'error') return '上传进度刷新失败，稍后自动重试。'
  if (!props.items.length) return '暂无未完成上传。有新分片任务时会自动显示。'
  return ''
})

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

function stateTextOf(item) {
  const activity = pendingActivity(item)
  if (!activity.known) return '状态未知'
  if (!activity.active) return '暂未收到新分片'
  return item.received_bytes > 0 ? '最近收到分片' : '等待首个分片'
}

function agoOf(item) {
  const activity = pendingActivity(item)
  return activity.known ? fmtAgo(activity.idle) : '未知'
}
</script>
