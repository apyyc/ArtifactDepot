<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <input
    type="text"
    class="token-input"
    autocomplete="off"
    spellcheck="false"
    :value="token"
    :placeholder="placeholder"
    @input="onInput"
  />
</template>

<script setup>
import { setToken, token } from '../stores/session'

defineOptions({ name: 'TokenField' })

defineProps({
  placeholder: { type: String, default: '' },
})

function onInput(event) {
  setToken(event.target.value)
}
</script>
