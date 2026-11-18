<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div id="dropOverlay" v-show="dragActive">松手上传</div>
</template>

<script setup>
import { onMounted, onUnmounted, ref } from 'vue'

import { enqueueFiles } from '../stores/upload'

defineOptions({ name: 'DropOverlay' })

const dragActive = ref(false)
let depth = 0

function hasFiles(event) {
  return !!(event.dataTransfer && Array.from(event.dataTransfer.types || []).includes('Files'))
}

function onDragOver(event) {
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
}

function onDragEnter(event) {
  if (!hasFiles(event)) return
  depth += 1
  dragActive.value = true
}

function onDragLeave(event) {
  if (!hasFiles(event)) return
  depth -= 1
  if (depth <= 0) {
    depth = 0
    dragActive.value = false
  }
}

function onDrop(event) {
  event.preventDefault()
  depth = 0
  dragActive.value = false
  if (hasFiles(event)) enqueueFiles(event.dataTransfer.files)
}

onMounted(() => {
  window.addEventListener('dragover', onDragOver)
  document.addEventListener('dragenter', onDragEnter)
  document.addEventListener('dragleave', onDragLeave)
  document.addEventListener('drop', onDrop)
})

onUnmounted(() => {
  window.removeEventListener('dragover', onDragOver)
  document.removeEventListener('dragenter', onDragEnter)
  document.removeEventListener('dragleave', onDragLeave)
  document.removeEventListener('drop', onDrop)
})
</script>
