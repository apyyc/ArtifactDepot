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
  </main>

  <ToastHost />
  <ConfirmDialog />
  <ProgressDialog @cancel-package="cancelPackage" @background-package="hidePackageProgress" />
  <PresignDialog />
  <DropOverlay />
</template>

<script setup>
import { onMounted } from 'vue'

import ConfirmDialog from './components/ConfirmDialog.vue'
import DropOverlay from './components/DropOverlay.vue'
import PresignDialog from './components/PresignDialog.vue'
import ProgressDialog from './components/ProgressDialog.vue'
import TabBar from './components/TabBar.vue'
import ToastHost from './components/ToastHost.vue'
import { toast } from './composables/useToast'
import { cancelPackage, hidePackageProgress } from './stores/presign'
import { initialBucket, activeTab } from './stores/ui'
import { loadPublicSettings, refreshIdentity, setToken } from './stores/session'
import AuditView from './views/AuditView.vue'
import BrowseView from './views/BrowseView.vue'
import ConfigView from './views/ConfigView.vue'
import LinksView from './views/LinksView.vue'
import TokensView from './views/TokensView.vue'

defineOptions({ name: 'App' })

onMounted(() => {
  const params = new URLSearchParams(window.location.search)
  const urlToken = params.get('token')
  const urlBucket = params.get('bucket')

  if (urlToken) setToken(urlToken)
  if (urlBucket) initialBucket.value = urlBucket

  // 读完立即从地址栏移除 token，避免进入历史/Referer。
  const cleanQuery = urlBucket ? '?bucket=' + encodeURIComponent(urlBucket) : ''
  history.replaceState({}, '', window.location.pathname + cleanQuery)

  if (urlToken) {
    refreshIdentity().then((id) => {
      if (id && id.actor) toast('已识别身份：' + id.actor)
    })
  }
  loadPublicSettings().catch(() => {
    // 接口暂不可用时保留组件内默认值
  })
})
</script>
