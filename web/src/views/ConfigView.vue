<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div id="sec-config">
    <div class="card">
      <h3 class="card-title">运行时配置（热修改）</h3>
      <div class="row">
        <label>管理员令牌:</label>
        <TokenField
          id="cfgAdminToken"
          placeholder="管理员令牌或具备 config:write 的 token"
          style="width:300px;"
        />
        <button type="button" :disabled="configState.loading" @click="loadConfig(true)">
          {{ configState.loading ? '加载中…' : '加载配置' }}
        </button>
        <button type="button" :disabled="configState.saving" @click="saveConfig">
          {{ configState.saving ? '保存中…' : '保存并热加载' }}
        </button>
        <button
          class="ghost"
          type="button"
          title="只重新读取磁盘上的 config.json / .env，不写文件"
          @click="reloadConfigFile"
        >从文件重载</button>
      </div>

      <div class="muted" id="cfgInfo" style="margin-top:4px;">{{ configState.info }}</div>
      <div class="muted" style="margin-top:2px;">
        配置文件：<span id="cfgPath" class="mono">{{ configState.path }}</span>
      </div>

      <div id="cfgForm">
        <div v-if="configState.snapshot && !configSchema.length" class="muted">（暂无配置项）</div>
        <div v-for="group in configGroups" :key="group" class="cfg-group">
          <h4>{{ group }}</h4>
          <div
            v-for="field in (configFieldsByGroup[group] || [])"
            :key="field.key"
            class="cfg-field"
          >
            <label class="cfg-label">
              {{ field.label || field.key }}
              <span
                v-for="badge in fieldBadges(field)"
                :key="badge.text"
                class="cfg-badge"
                :class="badge.kind"
              >{{ badge.text }}</span>
            </label>
            <div class="cfg-input">
              <input
                v-if="field.type === 'bool'"
                type="checkbox"
                v-model="configState.formValues[field.key]"
              />
              <input
                v-else-if="field.type === 'secret'"
                type="password"
                autocomplete="new-password"
                :placeholder="secretPlaceholder(field)"
                v-model="configState.formValues[field.key]"
              />
              <input
                v-else-if="field.type === 'int'"
                type="number"
                step="1"
                :min="field.min"
                :max="field.max"
                v-model="configState.formValues[field.key]"
              />
              <input
                v-else
                type="text"
                v-model="configState.formValues[field.key]"
              />
            </div>
            <div v-if="fieldDescription(field)" class="cfg-desc muted">{{ fieldDescription(field) }}</div>
          </div>
        </div>
      </div>

      <div class="muted" style="margin-top:10px;">
        说明：host / port / depot_dir / meta_dir / cors_origins / allowed_hosts / upload.staging_dir 写入后需重启服务；被 .env 或真实环境变量覆盖的项会标注「仅文件值」，改 config.json 不会立即生效。密钥类字段留空表示保持原值；其中 access_token 仅管理员共享令牌可修改。
      </div>
    </div>
  </div>
</template>

<script setup>
import { onUnmounted, watch } from 'vue'

import TokenField from '../components/TokenField.vue'
import {
  configFieldsByGroup,
  configGroups,
  configSchema,
  configState,
  fieldBadges,
  fieldDescription,
  loadConfig,
  reloadConfigFile,
  saveConfig,
  secretPlaceholder,
} from '../stores/config'
import { token } from '../stores/session'
import { activeTab } from '../stores/ui'

defineOptions({ name: 'ConfigView' })

let autoLoadTimer = null

watch(activeTab, (tab) => {
  if (tab === 'config') loadConfig(false)
}, { immediate: true })

watch(token, () => {
  if (activeTab.value !== 'config') return
  if (autoLoadTimer) clearTimeout(autoLoadTimer)
  if (!token.value.trim()) return
  autoLoadTimer = setTimeout(() => {
    autoLoadTimer = null
    loadConfig(false)
  }, 400)
})

onUnmounted(() => {
  if (autoLoadTimer) clearTimeout(autoLoadTimer)
})
</script>

<style scoped>
.card-title {
  margin: 0 0 8px;
  font-size: 14px;
}
</style>
