<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div id="sec-audit">
    <div class="card">
      <h3 class="card-title">审计日志（谁在何时做了什么）</h3>
      <div class="row">
        <label for="audToken">访问令牌:</label>
        <TokenField :allowed="allowed" id="audToken" placeholder="需要 audit:read 权限" style="width:200px;" />
      </div>
      <div v-if="allowed" class="row">
        <input v-model="auditState.bucket" id="audBucket" placeholder="bucket（可空）" style="width:140px;" />
        <input v-model="auditState.key" id="audKey" placeholder="key（可空）" style="width:180px;" />
        <input v-model="auditState.actor" id="audActor" placeholder="操作者（可空）" style="width:120px;" />
        <input v-model="auditState.since" id="audSince" placeholder="起始时间（可空）" style="width:150px;" @keydown.enter.prevent="runAudit" />
        <button type="button" :disabled="auditState.loading" @click="runAudit">
          {{ auditState.loading ? '查询中…' : '查询' }}
        </button>
      </div>

      <table v-if="allowed">
        <thead>
          <tr>
            <th>时间</th>
            <th>动作</th>
            <th>Bucket</th>
            <th>Key</th>
            <th>操作者</th>
            <th>IP</th>
            <th title="仅可信代理 X-Forwarded-For 解析，未配置 trusted_proxies 时为空">代理IP</th>
            <th>大小</th>
          </tr>
        </thead>
        <tbody id="auditBody">
          <tr v-if="auditState.loaded && !auditState.rows.length">
            <td colspan="8" class="muted">（无记录）</td>
          </tr>
          <tr v-for="(row, index) in auditState.rows" :key="index">
            <td>{{ fmtTime(row.time) }}</td>
            <td>{{ row.action }}</td>
            <td>{{ row.bucket }}</td>
            <td class="mono">{{ row.key }}</td>
            <td>{{ row.actor }}</td>
            <td class="mono">{{ row.ip }}</td>
            <td class="mono">{{ row.public_ip || '' }}</td>
            <td>{{ fmtSize(row.size) }}</td>
          </tr>
        </tbody>
      </table>

      <div v-if="allowed" class="muted" style="margin-top:4px;">动作为 upload / download / delete / presign。</div>
    </div>
  </div>
</template>

<script setup>
import { useTabAccess } from '../composables/useTabAccess'
import TokenField from '../components/TokenField.vue'
import { auditState, runAudit } from '../stores/audit'
import { fmtSize, fmtTime } from '../utils/format'

defineOptions({ name: 'AuditView' })

const allowed = useTabAccess('audit', ['audit:read'], runAudit)
</script>

<style scoped>
.card-title {
  margin: 0 0 8px;
  font-size: 14px;
}
</style>
