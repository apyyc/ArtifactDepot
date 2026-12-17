<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div id="sec-tokens">
    <div class="card">
      <h3 class="card-title">Token 注册表</h3>
      <div class="row tk-registry-toolbar">
        <label for="admToken">访问令牌</label>
        <TokenField id="admToken" :allowed="allowed" type="password" placeholder="输入有 Token 管理权限的令牌" />
        <button v-if="can('token:read')" type="button" :disabled="tokensState.loading" @click="loadTokens">
          {{ tokensState.loading ? '查询中…' : '查询' }}
        </button>
        <button v-if="allowed && can('config:write')" class="ghost" type="button" @click="reloadConfig">重新加载配置</button>
        <label v-if="identity?.is_admin" style="margin-left:8px;">
          <input v-model="tokensState.reveal" type="checkbox" @change="loadTokens" /> 显示明文
        </label>
        <span v-if="allowed && can('config:write')" class="muted" id="cfgReloadInfo">{{ tokensState.reloadInfo }}</span>
      </div>

      <div v-if="can('token:read')" class="tk-registry-table" role="region" aria-label="Token 注册表" tabindex="0">
        <table>
          <thead>
            <tr>
              <th>用户</th>
              <th>Token</th>
              <th>角色</th>
              <th>权限点数</th>
              <th>资源范围</th>
              <th>过期</th>
              <th>状态</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody id="tokensBody">
            <tr v-if="!tokensState.tokens.length">
              <td colspan="8" class="muted">（暂无登记）</td>
            </tr>
            <template v-for="record in tokensState.tokens" :key="record.token">
              <tr>
                <td>{{ record.user }}</td>
                <td class="mono">{{ record.token }}</td>
                <td>{{ record.role || '' }}</td>
                <td>
                  <button
                    class="tk-scope-toggle"
                    type="button"
                    :aria-expanded="isExpanded(record.token) ? 'true' : 'false'"
                    @click="toggleTokenScopes(record.token)"
                  >{{ tokenCount(record) }} 项 {{ isExpanded(record.token) ? '▴' : '▾' }}</button>
                </td>
                <td class="muted">{{ tokenScopeRange(record) }}</td>
                <td>{{ record.expires_at || '永久' }}</td>
                <td><span :style="tokenStatus(record).style">{{ tokenStatus(record).text }}</span></td>
                <td>
                  <span v-if="record.is_env_admin" class="muted tk-env-admin">环境配置</span>
                  <div v-else class="tk-row-actions">
                    <button v-if="record.record_id" class="ghost" type="button" @click="openScopeEditor(record)">
                      编辑权限
                    </button>
                    <button v-if="can('token:delete')" class="danger" type="button" @click="removeToken(record)">移除</button>
                  </div>
                </td>
              </tr>
              <tr v-if="isExpanded(record.token)" class="tk-detail-row">
                <td colspan="8" class="tk-detail-cell">
                  <div class="tk-detail">
                    <div class="tk-detail-title">权限点（{{ tokenCount(record) }}）</div>
                    <div v-if="!tokenGroups(record).length" class="tk-detail-empty">（无权限点）</div>
                    <div v-for="group in tokenGroups(record)" :key="group.name" class="tk-scope-group">
                      <span class="tk-scope-group-name">{{ group.name }}</span>
                      <span class="tk-scope-chips">
                        <span
                          v-for="key in group.keys"
                          :key="key"
                          class="tk-scope-chip"
                          :title="key"
                        >{{ tokenScopeLabel(key) }}</span>
                      </span>
                    </div>
                    <div v-if="(record.description || '').trim()" class="tk-detail-line">
                      <span class="tk-detail-label">说明：</span>
                      <span class="tk-detail-text">{{ record.description }}</span>
                    </div>
                    <div class="tk-detail-line">
                      <span class="tk-detail-label">生效范围：</span>
                      <span class="tk-detail-text">{{ tokenScopeRange(record) }}</span>
                    </div>
                  </div>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
      <p v-if="can('token:read')" class="muted tk-registry-help">点击权限点数查看明细。只有环境配置的管理员可以查看令牌明文。</p>
    </div>

    <dialog ref="scopeDialog" class="modal tk-scope-dialog" aria-labelledby="tkScopeTitle" @close="editingRecord = null">
      <form v-if="editingRecord" class="tk-scope-form" @submit.prevent="submitScopeEditor">
        <div class="tk-scope-header">
          <h3 id="tkScopeTitle">编辑权限</h3>
          <p class="muted">{{ editingRecord.user }} · <span class="mono">{{ editingRecord.token }}</span></p>
        </div>
        <div class="tk-scope-options">
          <fieldset v-for="group in editableGroups" :key="group.name" class="tk-scope-options-group">
            <legend>{{ group.name }}</legend>
            <label v-for="permission in group.items" :key="permission.key" :title="permission.key">
              <input
                v-model="editedScopes"
                type="checkbox"
                :value="permission.key"
                :disabled="savingScopes || !tokensState.grantableScopes.includes(permission.key)"
              />
              <span>{{ permission.label }}</span>
            </label>
          </fieldset>
          <p v-if="!editableGroups.length" class="muted">权限目录暂不可用。</p>
        </div>
        <p v-if="scopeError" class="block-error" role="alert">{{ scopeError }}</p>
        <footer class="tk-scope-footer">
          <span class="muted" aria-live="polite">已选 {{ editedScopes.length }} 项</span>
          <button class="ghost" type="button" autofocus @click="closeScopeEditor">取消</button>
          <button type="submit" :disabled="savingScopes || !editableGroups.length">
            {{ savingScopes ? '保存中…' : '保存权限' }}
          </button>
        </footer>
      </form>
    </dialog>

    <div v-if="can('token:write')" class="card">
      <h3 class="card-title">创建 Token（逐接口勾选）</h3>
      <div class="row">
        <label>用户名:</label>
        <input v-model="tokensState.user" placeholder="如 zhangsan / 处理端-8" style="width:180px;" />
        <label>角色预设:</label>
        <select v-model="tokensState.role" id="tkRole" style="width:230px;">
          <option v-for="role in catalogRoles()" :key="role.key" :value="role.key">
            {{ role.key }} — {{ role.label }}
          </option>
        </select>
        <label>说明:</label>
        <input v-model="tokensState.description" placeholder="用途备注（可选）" style="width:200px;" />
      </div>

      <div class="row">
        <label for="tkExpiresDate">过期:</label>
        <input id="tkExpiresDate" ref="expiresDateInput" v-model="tokensState.expiresDate" type="date"
          max="9999-12-31" aria-describedby="tkExpiryHint" />
        <select v-model="tokensState.expiresHour" :disabled="!tokensState.expiresDate" aria-label="过期小时">
          <option v-for="hour in hours" :key="hour" :value="hour">{{ hour }} 时</option>
        </select>
        <select v-model="tokensState.expiresMinute" :disabled="!tokensState.expiresDate" aria-label="过期分钟">
          <option v-for="minute in minutes" :key="minute" :value="minute">{{ minute }} 分</option>
        </select>
        <button v-if="tokensState.expiresDate" class="ghost" type="button" @click="clearExpiry">
          清除过期时间
        </button>
        <span id="tkExpiryHint" class="muted">按本地时间，留空为永久</span>
      </div>

      <div class="row">
        <label for="customToken">自定义 Token</label>
        <input id="customToken" v-model="tokensState.customToken" :type="showCustom ? 'text' : 'password'"
          :disabled="tokensState.generating" autocomplete="new-password" placeholder="留空自动生成" />
        <button type="button" class="ghost" :aria-pressed="showCustom" @click="showCustom = !showCustom">
          {{ showCustom ? '隐藏' : '显示' }}
        </button>
        <span class="muted">{{ settings.token.min_length }}–{{ settings.token.max_length }} 个字符，已有 Token 不能重复创建。</span>
      </div>

      <div class="row">
        <label>Bucket 白名单:</label>
        <input
          id="tkBuckets"
          v-model="tokensState.bucketText"
          class="mono"
          placeholder="可手填未创建的 bucket，逗号分隔，如 demo,myproj；留空=全部"
          style="width:340px;"
          @input="onBucketTextInput"
        />
        <button v-if="can('bucket:list')" class="ghost" type="button" @click="loadTokenBuckets(true)">刷新现有 bucket</button>
        <span v-if="can('bucket:list')" class="muted">勾选下方现有 bucket，或手填；两者合并去重</span>
      </div>

      <div v-if="can('bucket:list')" class="row" id="tkBucketCheckRow">
        <label>选择现有 bucket:</label>
        <span id="tkBucketChecks" class="muted">
          <template v-if="tokensState.bucketsLoading">（加载中…）</template>
          <template v-else>
            <label class="tk-bucket-label">
              <input
                v-model="tokensState.allBuckets"
                type="checkbox"
                @change="onAllBucketsChange"
              /> 全部 bucket（不限制）
            </label>
            <label v-for="bucket in tokensState.availableBuckets" :key="bucket" class="tk-bucket-label">
              <input
                v-model="tokensState.selectedBuckets"
                class="tkBucket"
                type="checkbox"
                :value="bucket"
                @change="onBucketCheckboxChange"
              /> {{ bucket }}
            </label>
            <span v-if="!tokensState.availableBuckets.length">（暂无现有 bucket，可手填新 bucket）</span>
            <span v-if="tokensState.bucketError" class="block-error">{{ tokensState.bucketError }}</span>
          </template>
        </span>
      </div>

      <div class="row">
        <label>路径前缀白名单:</label>
        <input
          id="tkPrefixes"
          v-model="tokensState.prefixText"
          class="mono"
          placeholder="留空=全部；格式 bucket:前缀，逗号分隔，如 demo:carryvideo/2026/"
          style="width:420px;"
        />
      </div>

      <div class="row">
        <span id="tkScopePreview" class="tk-scope-preview" :class="{ warn: preview.warn }">{{ preview.text }}</span>
      </div>

      <div class="row" style="margin-top:8px;">
        <button class="ghost" type="button" @click="selectAllScopes(true)">全选</button>
        <button class="ghost" type="button" @click="selectAllScopes(false)">全不选</button>
        <button class="ghost" type="button" @click="selectScopesByWrite(false)">仅勾选读</button>
        <button class="ghost" type="button" @click="selectScopesByWrite(true)">仅勾选写</button>
      </div>

      <div id="tkCatalog">
        <div v-if="tokensState.catalogError" class="muted">（权限目录加载失败：{{ tokensState.catalogError }}）</div>
        <div v-else-if="!catalogPermissions().length" class="muted">（权限目录加载中或不可用）</div>
        <div v-for="group in catalogGroups()" :key="group.name" class="tk-catalog-group">
          <strong>{{ group.name }}</strong>
          <table>
            <thead>
              <tr>
                <th style="width:40px;">启用</th>
                <th style="width:210px;">接口</th>
                <th style="width:90px;">权限点</th>
                <th>说明</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="permission in group.items" :key="permission.key">
                <td>
                  <input v-model="tokensState.scopes" type="checkbox" :value="permission.key" />
                </td>
                <td class="mono">{{ permission.method }} {{ permission.path }}</td>
                <td class="mono">{{ permission.key }}</td>
                <td>{{ permission.label }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="catalogPublic().length" class="tk-catalog-group">
          <strong>公开接口（无需 token，始终可用）</strong>
          <div class="muted mono tk-public-list">
            {{ catalogPublic().map((item) => item.method + ' ' + item.path).join('　') }}
          </div>
        </div>
      </div>

      <div class="row" style="margin-top:12px;">
        <button type="button" :disabled="tokensState.generating" @click="createToken">
          {{ tokensState.generating ? '生成中…' : '创建 Token' }}
        </button>
        <span class="muted">留空时由服务端自动生成，请在创建后复制保存。</span>
      </div>

      <div v-if="tokensState.resultVisible" id="tkResultRow" class="row" style="margin-top:8px;">
        <label>新 Token:</label>
        <input
          id="tkResult"
          :value="tokensState.resultToken"
          readonly
          class="mono"
          style="flex:1; font-size:12px;"
          @focus="$event.target.select()"
        />
        <button class="ghost" type="button" @click="copyTokenResult">复制</button>
      </div>
      <div v-if="tokensState.scopeInfo" id="tkScopeInfoRow" class="row" style="margin-top:4px;">
        <span class="muted" id="tkScopeInfo">{{ tokensState.scopeInfo }}</span>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'

import TokenField from '../components/TokenField.vue'
import { activeTab } from '../stores/ui'
import { useTabAccess } from '../composables/useTabAccess'
import { can, currentToken, identity, publicCatalog, settings } from '../stores/session'
import {
  applyRolePreset,
  catalogGroups,
  catalogPermissions,
  catalogPublic,
  catalogRoles,
  copyTokenResult,
  generateToken,
  isExpanded,
  loadCatalogIfNeeded,
  loadTokenBuckets,
  loadTokens,
  onAllBucketsChange,
  onBucketCheckboxChange,
  onBucketTextInput,
  reloadConfig,
  removeToken,
  saveTokenScopes,
  scopePreview,
  selectAllScopes,
  selectScopesByWrite,
  tokenCount,
  tokenGroups,
  tokenScopeLabel,
  tokenScopeRange,
  tokenStatus,
  tokensState,
  toggleTokenScopes,
} from '../stores/tokens'

defineOptions({ name: 'TokensView' })

const minutes = Array.from({ length: 60 }, (_, index) => String(index).padStart(2, '0'))
const hours = minutes.slice(0, 24)
const expiresDateInput = ref(null)

function clearExpiry() {
  tokensState.expiresDate = ''
  tokensState.expiresHour = '00'
  tokensState.expiresMinute = '00'
  expiresDateInput.value.focus()
}

function createToken() {
  if (expiresDateInput.value.reportValidity()) return generateToken()
}

const preview = computed(() => scopePreview())
const scopeDialog = ref(null)
const editingRecord = ref(null)
const editedScopes = ref([])
const scopeError = ref('')
const savingScopes = ref(false)
const editableGroups = computed(catalogGroups)

async function openScopeEditor(record) {
  editingRecord.value = record
  editedScopes.value = [...(record.scopes || [])]
  scopeError.value = ''
  await nextTick()
  if (editingRecord.value) scopeDialog.value.showModal()
  loadCatalogIfNeeded()
}

async function submitScopeEditor() {
  const record = editingRecord.value
  if (savingScopes.value || !record || !editableGroups.value.length) return
  savingScopes.value = true
  scopeError.value = ''
  try {
    await saveTokenScopes(record.record_id, editedScopes.value)
    if (record === editingRecord.value) closeScopeEditor()
  } catch (error) {
    if (record === editingRecord.value) scopeError.value = error.message || String(error)
  } finally {
    savingScopes.value = false
  }
}

function closeScopeEditor() {
  if (scopeDialog.value?.open) scopeDialog.value.close()
  editingRecord.value = null
}

const showCustom = ref(false)
watch(() => tokensState.customToken, (value) => {
  if (!value) showCustom.value = false
})
watch(currentToken, closeScopeEditor)

let catalogInitialized = false

watch(() => tokensState.role, (role) => {
  applyRolePreset(role)
})

watch(() => publicCatalog.value, (catalog) => {
  if (!catalog) return
  const roles = catalog.roles || []
  if (!catalogInitialized) {
    catalogInitialized = true
    tokensState.role = catalog.default_role || 'user'
    applyRolePreset(tokensState.role)
    return
  }
  if (!roles.some((role) => role.key === tokensState.role)) {
    tokensState.role = catalog.default_role || 'user'
  } else {
    applyRolePreset(tokensState.role)
  }
}, { immediate: true })

watch(activeTab, closeScopeEditor)

const allowed = useTabAccess('tokens', ['token:read', 'token:write'], () => {
  loadCatalogIfNeeded()
  if (can('token:read')) loadTokens()
  if (can('token:write') && can('bucket:list')) loadTokenBuckets(true)
})
</script>

<style scoped>
.card-title {
  margin: 0 0 8px;
  font-size: 13px;
}

.tk-registry-toolbar .token-input {
  flex: 0 1 240px;
  min-width: 0;
}

.tk-registry-table {
  overflow-x: auto;
}

.tk-registry-table table {
  min-width: 650px;
}

.tk-env-admin {
  white-space: nowrap;
}

.tk-registry-help {
  margin: 8px 0 0;
}

.tk-row-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.tk-row-actions button {
  white-space: nowrap;
}

.tk-scope-dialog {
  box-sizing: border-box;
  width: min(580px, calc(100% - 32px));
  min-width: 0;
  padding: 0;
  border: 1px solid #dfe4ee;
  color: #303133;
}

.tk-scope-dialog::backdrop {
  background: rgb(26 34 51 / 45%);
}

.tk-scope-form {
  display: flex;
  flex-direction: column;
  max-height: min(720px, calc(100dvh - 32px));
}

.tk-scope-header,
.tk-scope-footer {
  padding: 14px 18px;
}

.tk-scope-header {
  background: #fff;
  color: inherit;
  border-bottom: 1px solid #ebeef5;
}

.tk-scope-header h3,
.tk-scope-header p {
  margin: 0;
  overflow-wrap: anywhere;
}

.tk-scope-header p {
  margin-top: 4px;
}

.tk-scope-options {
  min-height: 0;
  overflow: auto;
  padding: 12px 18px;
}

.tk-scope-options-group {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr));
  gap: 4px 12px;
  min-width: 0;
  margin: 0 0 8px;
  padding: 5px 0 10px;
  border: 0;
  border-bottom: 1px solid #ebeef5;
}

.tk-scope-options-group legend {
  padding: 0;
  font-size: 13px;
  font-weight: 600;
}

.tk-scope-options-group label {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  font-size: 13px;
}

.tk-scope-options-group label:has(:disabled) {
  color: #767d89;
}

.tk-scope-form .block-error {
  margin: 0 18px 10px;
}

.tk-scope-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
  border-top: 1px solid #ebeef5;
}

.tk-scope-footer > span {
  margin-right: auto;
}

.tk-catalog-group {
  margin-top: 8px;
}

.tk-catalog-group > strong {
  font-size: 13px;
}

.tk-catalog-group table {
  margin-top: 4px;
}

.tk-bucket-label {
  margin-right: 14px;
  white-space: nowrap;
}

.tk-scope-preview {
  font-weight: bold;
}

.tk-scope-preview.warn {
  color: #e6a23c;
}

.tk-public-list {
  margin-top: 4px;
  line-height: 1.7;
}

.block-error {
  display: block;
  margin-top: 4px;
  color: #f56c6c;
}
</style>
