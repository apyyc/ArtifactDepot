<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div id="sec-links">
    <div class="card">
    <div class="row">
      <label>令牌:</label>
      <TokenField
        :allowed="allowed"
        id="lkToken"
        placeholder="你的 api_token 或管理员令牌（可看全部链接；完整链接仅管理员/创建者可见）"
        style="width:380px;"
      />
      <button v-if="allowed" type="button" :disabled="linksState.loading" @click="loadLinks">
        {{ linksState.loading ? '查询中…' : '查询' }}
      </button>
    </div>

    <table v-if="allowed" id="lkTbl">
      <thead>
        <tr>
          <th>创建者</th>
          <th>文件</th>
          <th>时效</th>
          <th>剩余</th>
          <th>创建时间</th>
          <th>状态</th>
          <th>链接</th>
          <th>操作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-if="linksState.loaded && !linksState.items.length">
          <td colspan="8" class="muted">（无链接）</td>
        </tr>
        <tr v-for="link in linksState.items" :key="link.id">
          <td>{{ link.created_by }}</td>
          <td class="mono">
            {{ linkKeyText(link) }}
            <span v-if="link.kind === 'dir'" class="muted">目录 ZIP</span>
          </td>
          <td>{{ linkModeText(link) }}</td>
          <td>{{ linkRemainingText(link) }}</td>
          <td class="muted">{{ fmtTime(link.created_at) }}</td>
          <td>
            <span :style="linkStatusStyle(link)">{{ linkStatusText(link) }}</span>
            <span v-if="packageLabel(link)" class="muted">· 目录包：{{ packageLabel(link) }}</span>
          </td>
          <td>
            <a v-if="link.url" href="#" @click.prevent="copyLink(link)">复制链接</a>
            <template v-else>-</template>
          </td>
          <td>
            <a
              v-if="can('link:revoke') && linkCanRevoke(link)"
              href="#"
              style="color:#f56c6c;"
              @click.prevent="revoke(link)"
            >作废</a>
            <template v-else>-</template>
          </td>
        </tr>
      </tbody>
    </table>

    <div v-if="allowed" class="muted" style="margin-top:4px;">
      管理员可作废全部；普通用户只能作废自己创建的链接。作废后该链接立即失效。
    </div>
    </div>
  </div>
</template>

<script setup>
import { useTabAccess } from '../composables/useTabAccess'
import { can } from '../stores/session'
import { toast } from '../composables/useToast'
import {
  linkCanRevoke,
  linkKeyText,
  linkModeText,
  linkRemainingText,
  linkStatusStyle,
  linkStatusText,
  linksState,
  loadLinks,
  packageStateLabel,
  revokeLink,
} from '../stores/links'
import { copyText } from '../utils/clipboard'
import { fmtTime } from '../utils/format'
import TokenField from '../components/TokenField.vue'

defineOptions({ name: 'LinksView' })

const allowed = useTabAccess('links', ['link:list'], loadLinks)

function packageLabel(link) {
  if (link.kind !== 'dir') return ''
  return packageStateLabel(link.package_state)
}

async function copyLink(link) {
  if (!link.url) {
    toast('无链接', false)
    return
  }
  const ok = await copyText(window.location.origin + link.url)
  toast(ok ? '链接已复制' : window.location.origin + link.url, ok)
}

function revoke(link) {
  revokeLink(link.id)
}
</script>
