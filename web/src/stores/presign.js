// Copyright 2026 apyyc
// SPDX-License-Identifier: Apache-2.0

import { reactive } from 'vue'

import { request } from '../api/client'
import { toast } from '../composables/useToast'
import { copyText } from '../utils/clipboard'
import { fmtSize } from '../utils/format'
import { browseState } from './browse'
import { dlActive } from './download'
import { hideProgress, showProgress, updateProgress } from './progress'
import { currentToken } from './session'

const DEFAULT_CONFIG = {
  count_min: 1,
  count_max: 10,
  expire_min_seconds: 60,
  expire_max_seconds: 604800,
}

const DEFAULT_PACKAGE = {
  supported: false,
  enabled: false,
  allow_directory: false,
}

export const presignState = reactive({
  visible: false,
  key: '',
  kind: 'file',
  targetText: '',
  config: { ...DEFAULT_CONFIG },
  packageConfig: { ...DEFAULT_PACKAGE },
  mode: 'time',
  count: 1,
  countMin: 1,
  countMax: 10,
  hours: 1,
  hoursMin: 0.1,
  hoursMax: 168,
  result: '',
  resultVisible: false,
  note: '',
  noteVisible: false,
  busy: false,
})

let packageTask = null

export function hoursRange(config = presignState.config) {
  const min = Math.max(0.1, Math.round((Number(config.expire_min_seconds) || 60) / 3600 * 10) / 10)
  const max = Math.max(min, Math.round((Number(config.expire_max_seconds) || 604800) / 3600 * 10) / 10)
  return { min, max }
}

export async function openPresign(key, kind) {
  const token = currentToken()
  if (!token) {
    toast('请先填写令牌', false)
    return
  }

  presignState.key = key
  presignState.kind = kind === 'dir' ? 'dir' : 'file'
  presignState.targetText = (presignState.kind === 'dir' ? '目录：' : '文件：') +
    browseState.bucket + ' / ' + key
  presignState.result = ''
  presignState.resultVisible = false
  presignState.note = ''
  presignState.noteVisible = false
  presignState.busy = false
  presignState.config = { ...DEFAULT_CONFIG }
  presignState.packageConfig = { ...DEFAULT_PACKAGE }

  try {
    const body = await request('/api/objects/signed-links/config')
    const data = (body && body.data) || {}
    presignState.config = { ...DEFAULT_CONFIG, ...data }
    if (data.package) {
      presignState.packageConfig = { supported: true, ...data.package }
    }
  } catch {
    // 旧服务端或接口异常：使用默认值；目录链接会按不支持处理
  }

  if (presignState.kind === 'dir') {
    if (!presignState.packageConfig.supported) {
      toast('当前服务端版本不支持目录打包链接：请重启/升级 ArtifactDepot 后重试', false)
      return
    }
    if (!presignState.packageConfig.allow_directory || !presignState.packageConfig.enabled) {
      toast('目录签名链接未启用（signed_links.allow_directory / package.enabled）', false)
      return
    }
  }

  const config = presignState.config
  const min = Math.max(1, Number(config.count_min) || 1)
  const max = Math.max(min, Number(config.count_max) || 10)
  const range = hoursRange(config)
  presignState.mode = 'time'
  presignState.count = min
  presignState.countMin = min
  presignState.countMax = max
  presignState.hours = Math.max(range.min, Math.min(1, range.max))
  presignState.hoursMin = range.min
  presignState.hoursMax = range.max
  presignState.visible = true
}

export function closePresign() {
  presignState.visible = false
}

export async function copyPresignResult() {
  if (!presignState.result) return
  const ok = await copyText(presignState.result)
  toast(ok ? '链接已复制' : presignState.result, ok)
}

async function revokeGeneratedLink(id, token) {
  if (!id) return
  try {
    await request('/api/objects/signed-links/' + encodeURIComponent(id) + '/revoke', {
      method: 'POST',
      token,
    })
  } catch {
    // 撤销失败也继续提示
  }
}

export async function generatePresign() {
  if (presignState.busy) return
  const token = currentToken()
  if (!token) {
    toast('请先填写令牌', false)
    return
  }
  const body = {
    bucket: browseState.bucket,
    key: presignState.key,
    mode: presignState.mode,
    kind: presignState.kind,
  }
  if (presignState.mode === 'count') {
    const count = parseInt(presignState.count, 10)
    const min = Number(presignState.countMin) || 1
    const max = Number(presignState.countMax) || 10
    if (Number.isNaN(count) || count < min || count > max) {
      toast('次数需在 ' + min + '-' + max + ' 之间', false)
      return
    }
    body.count = count
  } else if (presignState.mode === 'time') {
    const hours = parseFloat(presignState.hours)
    const seconds = Math.round(hours * 3600)
    const min = Number(presignState.config.expire_min_seconds) || 60
    const max = Number(presignState.config.expire_max_seconds) || 604800
    if (Number.isNaN(seconds) || seconds < min || seconds > max) {
      toast('时效需在 ' + (min / 3600) + '-' + (max / 3600) + ' 小时之间', false)
      return
    }
    body.expires = seconds
  }

  presignState.busy = true
  try {
    const response = await request('/api/objects/presign', {
      method: 'POST',
      token,
      body,
    })
    const data = (response && response.data) || {}
    presignState.result = window.location.origin + (data.url || '')
    presignState.resultVisible = true

    if (presignState.kind === 'dir') {
      if (data.kind !== 'dir' || !data.package) {
        await revokeGeneratedLink(data.id, token)
        presignState.result = ''
        presignState.resultVisible = false
        presignState.note = '当前服务端尚未支持目录打包（可能是旧进程）；请重启/升级 ArtifactDepot 后重试。本次创建的无效链接已尝试撤销。'
        presignState.noteVisible = true
        toast('服务端未更新，请重启 ArtifactDepot 后重试', false)
        return
      }
      presignState.note = '目录正在后台打包：完成后链接才能下载；进度见进度条。'
      presignState.noteVisible = true
      toast('链接已生成，正在后台打包')
      trackPackage(data.id, browseState.bucket + ' / ' + presignState.key + '/')
    } else {
      toast('链接已生成')
    }
  } catch (error) {
    toast(error.message || String(error), false)
  } finally {
    presignState.busy = false
  }
}

export function pkgStateLabel(state) {
  if (state.state === 'ready') return '已完成'
  if (state.state === 'failed') return '打包失败'
  if (state.state === 'cancelled') return '已取消'
  if (state.state === 'invalid') return '链接已失效'
  if ((state.phase === 'scanning' || state.state === 'scanning') &&
      !state.files_total && !state.bytes_total) {
    return '扫描目录中'
  }
  return state.state === 'queued' ? '排队中' : '打包中'
}

function pkgStopTimer(task) {
  if (task && task.timer) {
    clearTimeout(task.timer)
    task.timer = null
  }
}

function pkgShow(name) {
  showProgress({
    title: '正在打包目录',
    name: name || '',
    percent: 0,
    statusText: '准备打包…',
    hint: '打包在服务端后台进行；完成后链接即可下载。取消打包会作废该链接并删除包。',
    showCancelDownload: false,
    showPackageActions: true,
  })
}

function pkgRender(state) {
  const percent = Math.max(0, Math.min(100, Number(state.percent) || 0))
  const parts = [pkgStateLabel(state)]
  if (state.files_total) parts.push('文件 ' + (state.files_done || 0) + '/' + state.files_total)
  if (state.bytes_total) parts.push(fmtSize(state.bytes_done || 0) + ' / ' + fmtSize(state.bytes_total))
  parts.push(percent.toFixed(1) + '%')
  updateProgress({ percent, statusText: parts.join(' · ') })
}

export function trackPackage(linkId, name) {
  if (packageTask) pkgStopTimer(packageTask)
  packageTask = { linkId, timer: null, modalVisible: false }
  if (!dlActive()) {
    pkgShow(name)
    packageTask.modalVisible = true
  }
  pkgPoll()
}

async function pkgPoll() {
  const task = packageTask
  if (!task) return
  const token = currentToken()
  let state = null
  try {
    const body = await request(
      '/api/objects/signed-links/' + encodeURIComponent(task.linkId) + '/package',
      { token },
    )
    state = (body && body.data) || {}
  } catch (error) {
    if (packageTask !== task) return
    if (error && (error.status === 401 || error.status === 403 || error.status === 404)) {
      pkgFail(task, error.message || '无法查询打包状态')
      return
    }
    task.timer = setTimeout(pkgPoll, 1000)
    return
  }
  if (packageTask !== task) return

  if (task.modalVisible && dlActive()) task.modalVisible = false
  if (task.modalVisible) pkgRender(state)

  if (state.state === 'ready') {
    pkgDone(task)
    return
  }
  if (state.state === 'failed' || state.state === 'cancelled' || state.state === 'invalid') {
    pkgFail(task, state.error || '目录打包失败')
    return
  }
  task.timer = setTimeout(pkgPoll, 700)
}

function pkgDone(task) {
  if (packageTask !== task) return
  pkgStopTimer(task)
  if (task.modalVisible) hideProgress()
  packageTask = null
  presignState.note = '目录打包完成，链接现在可以下载了。'
  presignState.noteVisible = true
  toast('目录打包完成')
}

function pkgFail(task, message) {
  if (packageTask !== task) return
  pkgStopTimer(task)
  if (task.modalVisible) hideProgress()
  packageTask = null
  presignState.note = (message || '目录打包失败') + '（链接已作废，可重新生成）'
  presignState.noteVisible = true
  closePresign()
  toast(message || '目录打包失败，链接已作废', false)
}

export function hidePackageProgress() {
  if (!packageTask) return
  if (packageTask.modalVisible) hideProgress()
  packageTask.modalVisible = false
  toast('打包在后台继续，完成后会提示')
}

export async function cancelPackage() {
  const task = packageTask
  if (!task) return
  const token = currentToken()
  try {
    if (token) {
      await request(
        '/api/objects/signed-links/' + encodeURIComponent(task.linkId) + '/package/cancel',
        { method: 'POST', token },
      )
    }
  } catch {
    // 链接可能已失效：仍然清理本地状态
  }
  pkgStopTimer(task)
  if (task.modalVisible) hideProgress()
  packageTask = null
  closePresign()
  toast('已取消打包，链接已作废')
}
