<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">
    <path v-if="item.is_dir" fill="#ffe3a1" stroke="#bc8118" d="M2 6q0-2 2-2h5l3 3h8q2 0 2 2v9q0 2-2 2H4q-2 0-2-2zM2 10h20" />
    <path v-else-if="/\.(mp4|mkv|webm|mov|avi)$/i.test(item.name)" stroke="#7356bc" d="M2 5h20v14H2zM10 9l5 3-5 3z" />
    <path v-else-if="/\.(png|jpe?g|webp|gif|svg)$/i.test(item.name)" stroke="#198568" d="M3 3h18v18H3zM3 17l6-6 5 5 3-3 4 4M15 8h2" />
    <path v-else-if="/\.(zip|7z|rar|tar|gz|xz)$/i.test(item.name)" stroke="#ab6920" d="M4 3h16v18H4zM10 6h3m-2 3h3m-4 3h3m-3 3h4v3h-4z" />
    <path v-else stroke="#59779b" d="M5 2h9l5 5v15H5zM14 2v6h5M8 13h8m-8 4h6" />
  </svg>
</template>
<script setup>
defineProps({ item: { type: Object, required: true } })
</script>
