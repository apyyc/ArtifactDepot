<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <input
    type="text"
    v-bind="$attrs"
    class="token-input"
    autocomplete="off"
    spellcheck="false"
    :value="token"
    :placeholder="placeholder"
    @input="onInput"
  />
  <span v-if="authMessage" role="status" class="muted">
    {{ authMessage }}
    <button v-if="!identity && !checking" class="ghost" type="button" @click="refreshIdentity">重试</button>
  </span>
  <span v-else-if="identity && !allowed" role="status" class="muted">当前令牌没有此页访问权限</span>
</template>

<script setup>
import { authMessage, checking, identity, refreshIdentity, setToken, token } from '../stores/session'

defineOptions({ name: 'TokenField', inheritAttrs: false })

defineProps({
  allowed: { type: Boolean, default: true },
  placeholder: { type: String, default: '' },
})

function onInput(event) {
  setToken(event.target.value)
}
</script>
