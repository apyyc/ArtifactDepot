<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div v-if="presignState.visible" id="presignModal" class="modal-mask">
    <div class="modal" role="dialog" aria-modal="true" aria-label="生成签名链接">
      <h3 class="modal-title">生成签名链接</h3>
      <div class="muted modal-target" id="psTarget">{{ presignState.targetText }}</div>

      <div class="row">
        <label>类型:</label>
        <label><input v-model="presignState.mode" type="radio" name="psType" value="time" /> 按时效</label>
        <label style="margin-left:6px;"><input v-model="presignState.mode" type="radio" name="psType" value="count" /> 按次数</label>
        <label style="margin-left:6px;"><input v-model="presignState.mode" type="radio" name="psType" value="permanent" /> 永久</label>
      </div>

      <div v-if="presignState.mode === 'time'" id="psTimeRow" class="row" style="margin-top:8px;">
        <label>有效期:</label>
        <input
          id="psHours"
          v-model.number="presignState.hours"
          type="number"
          step="0.1"
          :min="presignState.hoursMin"
          :max="presignState.hoursMax"
          style="width:80px;"
        />
        <span class="muted">小时</span>
        <span class="muted" id="psTimeHint">（{{ presignState.hoursMin }}-{{ presignState.hoursMax }} 小时）</span>
      </div>

      <div v-if="presignState.mode === 'count'" id="psCountRow" class="row" style="margin-top:8px;">
        <label>次数:</label>
        <input
          id="psCount"
          v-model.number="presignState.count"
          type="number"
          :min="presignState.countMin"
          :max="presignState.countMax"
          style="width:80px;"
        />
        <span class="muted" id="psCountHint">（{{ presignState.countMin }}-{{ presignState.countMax }} 次）</span>
      </div>

      <div v-if="presignState.mode === 'permanent'" class="muted" id="psPermanentHint" style="margin-top:8px;">
        永久链接：不设次数与时效，可随时由管理员或创建者作废。
      </div>

      <div v-if="presignState.resultVisible" id="psResultRow" class="row" style="margin-top:12px;">
        <label>链接:</label>
        <input
          id="psResult"
          ref="resultInput"
          :value="presignState.result"
          readonly
          class="mono"
          style="flex:1; font-size:12px;"
          @focus="$event.target.select()"
        />
        <button class="ghost" type="button" @click="copyPresignResult">复制</button>
      </div>

      <div v-if="presignState.kind === 'dir'" class="muted" id="psKindHint" style="margin-top:8px;">
        目录链接：后台打包完成后，打开链接按「下载本目录」规则返回成品（唯一文件直下 / 其他 ZIP）。
      </div>

      <div v-if="presignState.noteVisible" class="muted" id="psPackageNote" style="margin-top:4px;">
        {{ presignState.note }}
      </div>

      <div class="row" style="margin-top:12px;">
        <button id="psGenBtn" type="button" :disabled="presignState.busy" @click="generatePresign">
          {{ presignState.busy ? '生成中…' : '生成' }}
        </button>
        <button class="ghost" type="button" @click="closePresign">关闭</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { nextTick, ref, watch } from 'vue'

import {
  closePresign,
  copyPresignResult,
  generatePresign,
  presignState,
} from '../stores/presign'

defineOptions({ name: 'PresignDialog' })

const resultInput = ref(null)

watch(() => presignState.resultVisible, async (visible) => {
  if (!visible) return
  await nextTick()
  if (resultInput.value) {
    resultInput.value.focus()
    resultInput.value.select()
  }
})
</script>

<style scoped>
.modal-title {
  margin: 0 0 8px;
  font-size: 15px;
}

.modal-target {
  margin-bottom: 10px;
}
</style>
