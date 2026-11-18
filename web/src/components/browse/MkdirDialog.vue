<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div v-if="visible" id="mkdirModal" class="modal-mask">
    <div class="modal" role="dialog" aria-modal="true" aria-label="新建目录">
      <h3 class="modal-title">新建目录</h3>
      <div class="muted modal-target">{{ targetText }}</div>
      <div class="row">
        <input
          ref="nameInput"
          v-model="name"
          placeholder="目录名（可含 / 创建多级，如 任务1/交付物）"
          style="flex:1;"
          @keydown.enter.prevent="doMkdir"
        />
      </div>
      <div class="row" style="margin-top:12px;">
        <button type="button" :disabled="busy" @click="doMkdir">{{ busy ? '创建中…' : '创建' }}</button>
        <button class="ghost" type="button" @click="close">取消</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'

import { refresh, browseState } from '../../stores/browse'
import { currentToken } from '../../stores/session'
import { request } from '../../api/client'
import { toast } from '../../composables/useToast'

defineOptions({ name: 'MkdirDialog' })

const props = defineProps({
  visible: { type: Boolean, default: false },
})
const emit = defineEmits(['update:visible'])

const name = ref('')
const busy = ref(false)
const nameInput = ref(null)

const targetText = computed(() => {
  const base = browseState.bucket + (browseState.prefix ? ' / ' + browseState.prefix + '/' : ' / ')
  return '位置：' + base
})

watch(() => props.visible, async (visible) => {
  if (!visible) return
  name.value = ''
  busy.value = false
  await nextTick()
  if (nameInput.value) nameInput.value.focus()
})

function close() {
  emit('update:visible', false)
}

async function doMkdir() {
  if (busy.value) return
  const token = currentToken()
  const dirName = name.value.trim()
  if (!token) { toast('请先填写令牌', false); return }
  if (!dirName) { toast('请输入目录名', false); return }
  const key = browseState.prefix ? browseState.prefix + '/' + dirName : dirName
  busy.value = true
  try {
    await request('/api/objects/mkdir', {
      method: 'POST',
      token,
      body: { bucket: browseState.bucket, key },
    })
    toast('已创建目录：' + key)
    close()
    await refresh()
  } catch (error) {
    toast(error.message || String(error), false)
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.modal-title {
  margin: 0 0 8px;
  font-size: 15px;
}

.modal-target {
  margin-bottom: 10px;
}
</style>
