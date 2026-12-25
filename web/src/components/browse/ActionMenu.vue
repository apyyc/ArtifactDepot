<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div ref="root" class="actions">
    <button ref="trigger" class="ghost" type="button" :disabled="disabled" :aria-label="label"
      :aria-expanded="open" @click="open = !open">{{ caption }}</button>
    <div v-if="open" ref="panel" class="panel" role="group" :aria-label="label" @click="choose">
      <slot />
    </div>
  </div>
</template>

<script setup>
import { ref, watch } from 'vue'

const props = defineProps({
  caption: { type: String, required: true },
  label: { type: String, required: true },
  disabled: Boolean,
})
const root = ref(null)
const trigger = ref(null)
const panel = ref(null)
const open = ref(false)

function close() {
  open.value = false
}

function outside(event) {
  if (!root.value.contains(event.target)) close()
}

function choose(event) {
  if (event.target.closest('button')) {
    close()
    trigger.value.focus({ preventScroll: true })
  }
}

function escape(event) {
  if (event.key !== 'Escape') return
  event.preventDefault()
  close()
  trigger.value.focus({ preventScroll: true })
}

watch(() => props.disabled, close)
watch(open, (visible, _, cleanup) => {
  if (!visible) return
  const anchor = trigger.value.getBoundingClientRect()
  const menu = panel.value
  const margin = 8
  const below = window.innerHeight - anchor.bottom - margin
  const above = anchor.top - margin
  const flip = below < menu.offsetHeight + margin && above > below
  menu.style.maxHeight = Math.max(0, (flip ? above : below) - margin) + 'px'
  menu.style.left = Math.max(margin, Math.min(anchor.right, window.innerWidth - margin) - menu.offsetWidth) + 'px'
  menu.style.top = (flip ? anchor.top - menu.offsetHeight - margin : anchor.bottom + margin) + 'px'
  menu.querySelector('button:enabled')?.focus({ preventScroll: true })
  const listeners = { pointerdown: outside, focusin: outside, keydown: escape, scroll: outside }
  for (const [type, handler] of Object.entries(listeners)) {
    document.addEventListener(type, handler, true)
  }
  window.addEventListener('resize', close)
  cleanup(() => {
    for (const [type, handler] of Object.entries(listeners)) {
      document.removeEventListener(type, handler, true)
    }
    window.removeEventListener('resize', close)
  })
}, { flush: 'post' })
</script>

<style scoped>
.panel {
  position: fixed;
  z-index: 100;
  overflow: auto;
  max-width: calc(100vw - 16px);
  padding: 5px;
  border: 1px solid #dde5ef;
  border-radius: 8px;
  background: white;
  box-shadow: 0 6px 24px #182f5024;
}

.panel :deep(button) {
  display: block;
  width: 100%;
  padding: 9px 12px;
  border: none;
  text-align: left;
  background: white;
  color: #155baa;
}

.panel :deep(button:hover) { background: #eef5ff; }
.panel :deep(button.danger) { color: #ac302c; }
.panel :deep(button.danger:hover) { background: #fff1f0; }

.panel :deep(small) {
  display: block;
  margin-top: 4px;
  font-size: 12px;
  color: #56687c;
}
</style>
