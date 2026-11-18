<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div v-if="toastState.visible" id="msg" :class="toastState.ok ? 'ok' : 'bad'">{{ toastState.text }}</div>
</template>

<script setup>
import { toastState } from '../composables/useToast'

defineOptions({ name: 'ToastHost' })
</script>
