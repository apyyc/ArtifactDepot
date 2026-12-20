<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <header>
    <h1>数据仓库</h1>
    <small>ArtifactDepot - Object Storage</small>
  </header>

  <TabBar />

  <main>
    <BrowseView v-show="activeTab === 'browse'" />
    <LinksView v-show="activeTab === 'links'" />
    <TokensView v-show="activeTab === 'tokens'" />
    <AuditView v-show="activeTab === 'audit'" />
    <ConfigView v-show="activeTab === 'config'" />
    <AboutView v-show="activeTab === 'about'" />
  </main>

  <ToastHost />
  <ConfirmDialog />
  <PackageProgressDialog />
  <PresignDialog />
  <DropOverlay v-if="canUpload" />
</template>

<script setup>
import { onMounted, watch } from 'vue'

import ConfirmDialog from './components/ConfirmDialog.vue'
import DropOverlay from './components/DropOverlay.vue'
import PackageProgressDialog from './components/PackageProgressDialog.vue'
import PresignDialog from './components/PresignDialog.vue'
import TabBar from './components/TabBar.vue'
import ToastHost from './components/ToastHost.vue'
import { toast } from './composables/useToast'
import { initialBucket, activeTab } from './stores/ui'
import { canUpload, currentToken, identity, loadPublicSettings, refreshIdentity, setToken } from './stores/session'
import AboutView from './views/AboutView.vue'
import AuditView from './views/AuditView.vue'
import BrowseView from './views/BrowseView.vue'
import ConfigView from './views/ConfigView.vue'
import LinksView from './views/LinksView.vue'
import TokensView from './views/TokensView.vue'

defineOptions({ name: 'App' })

watch(activeTab, () => {
  if (identity.value) refreshIdentity()
}, { flush: 'sync' })

let identifyUrlToken = false
watch(currentToken, (token, _, onCleanup) => {
  const notify = identifyUrlToken
  identifyUrlToken = false
  if (!token) return
  const timer = setTimeout(async () => {
    const actor = await refreshIdentity()
    if (notify && actor?.actor) toast('已识别身份：' + actor.actor)
  }, 350)
  onCleanup(() => clearTimeout(timer))
}, { immediate: true, flush: 'sync' })

onMounted(() => {
  const params = new URLSearchParams(window.location.search)
  const urlToken = params.get('token')
  const urlBucket = params.get('bucket')

  identifyUrlToken = !!urlToken
  if (urlToken) setToken(urlToken)
  if (urlBucket) initialBucket.value = urlBucket

  // 读完立即从地址栏移除 token，避免进入历史/Referer。
  const cleanQuery = urlBucket ? '?bucket=' + encodeURIComponent(urlBucket) : ''
  history.replaceState({}, '', window.location.pathname + cleanQuery)

  loadPublicSettings().catch(() => {
    // 接口暂不可用时保留组件内默认值
  })
})
</script>
