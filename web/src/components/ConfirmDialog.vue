<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div v-if="state.visible" id="confirmModal" class="modal-mask">
    <div class="modal" role="dialog" aria-modal="true" aria-label="确认操作">
      <div id="cfmMsg" class="confirm-message">{{ state.message }}</div>
      <div class="row">
        <button ref="okButton" type="button" @click="resolveConfirm(true)">确定</button>
        <button class="ghost" type="button" @click="resolveConfirm(false)">取消</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { nextTick, onMounted, onUnmounted, ref, watch } from 'vue'

import { resolveConfirm, useConfirm } from '../composables/useConfirm'

defineOptions({ name: 'ConfirmDialog' })

const { state } = useConfirm()
const okButton = ref(null)

watch(() => state.visible, async (visible) => {
  if (!visible) return
  await nextTick()
  if (okButton.value) okButton.value.focus()
})

function onKeydown(event) {
  if (!state.visible) return
  if (event.key === 'Escape') {
    event.preventDefault()
    resolveConfirm(false)
  } else if (event.key === 'Enter') {
    event.preventDefault()
    resolveConfirm(true)
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => window.removeEventListener('keydown', onKeydown))
</script>
