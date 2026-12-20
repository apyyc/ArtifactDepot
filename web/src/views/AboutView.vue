<!-- Copyright 2026 apyyc
     SPDX-License-Identifier: Apache-2.0 -->

<template>
  <div id="sec-about">
    <section class="card intro">
      <div class="row">
        <h2>ArtifactDepot</h2>
        <span v-if="publicCatalog?.version">运行版本 {{ publicCatalog.version }}</span>
        <span class="badge">Apache-2.0</span>
      </div>
      <h3>轻量级、自托管的文件存储与数据中转服务</h3>
      <p>在自己的服务器上搭建文件仓库，通过网页或桌面客户端管理和分享文件，也可以通过 HTTP API 让不同程序自动交换数据。</p>
      <div class="row actions">
        <a v-for="[label, path] in links" :key="label" :href="repo + path"
           target="_blank" rel="noopener noreferrer">{{ label }} ↗</a>
      </div>
    </section>

    <section class="card">
      <h3>核心功能</h3>
      <ul class="features">
        <li v-for="[title, detail, icon] in features" :key="title">
          <strong>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                 stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path :d="icon" />
            </svg>
            {{ title }}
          </strong>
          {{ detail }}
        </li>
      </ul>
    </section>

    <section class="card">
      <h3>应用场景</h3>
      <ul class="uses">
        <li v-for="[title, detail] in uses" :key="title">
          <strong>{{ title }}</strong>
          {{ detail }}
        </li>
      </ul>
    </section>

    <section class="card">
      <h3>开源与项目信息</h3>
      <dl>
        <dt>项目作者</dt><dd>apyyc</dd>
        <dt>开源协议</dt><dd>Apache License 2.0</dd>
        <dt>项目地址</dt><dd><a :href="repo" target="_blank" rel="noopener noreferrer">{{ repo }}</a></dd>
        <dt>联系方式</dt><dd><a href="mailto:2479511984@qq.com">2479511984@qq.com</a></dd>
      </dl>
      <h3>项目理念</h3>
      <p>我们希望通过开源降低搭建文件服务的门槛，让个人、团队和公益组织都能自主选择数据存放在哪里、与谁分享。欢迎在 GitHub 上提出建议、报告问题或贡献代码。</p>
      <small>Copyright © 2026 apyyc</small>
    </section>
  </div>
</template>

<script setup>
import { publicCatalog } from '../stores/session'

const repo = 'https://github.com/apyyc/ArtifactDepot'
const links = [
  ['GitHub 项目主页', ''],
  ['使用文档', '#readme'],
  ['更新日志', '/blob/main/CHANGELOG.md'],
  ['问题反馈', '/issues'],
]

const features = [
  ['文件存储', '按存储桶和目录组织文件。', 'M3 5h7l2 3h9v12H3z'],
  ['大文件传输', '分片并发传输，支持断点续传。', 'M7 20V4l-4 4m4-4 4 4m6-4v16l4-4m-4 4-4-4'],
  ['文件分享', '生成限时、限次或永久签名链接。', 'M10 14l4-4m-3-3 3-3a5 5 0 0 1 7 7l-3 3m-5 3-3 3a5 5 0 0 1-7-7l3-3'],
  ['权限管理', '按操作、存储桶和路径授权。', 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 5v2'],
  ['多端使用', '提供网页、桌面和命令行工具。', 'M2 4h20v13H2zM12 17v4m-4 0h8'],
  ['API 集成', '通过 HTTP API 接入自动化任务。', 'M7 7l-5 5 5 5m10-10 5 5-5 5M14 4l-4 16'],
  ['操作审计', '追踪上传、下载和删除等操作。', 'M5 3h14v18H5zM9 8h6m-6 4h6m-6 4h4'],
  ['私有化部署', '支持 Docker 和 Podman 部署。', 'M3 4h18v6H3zM3 14h18v6H3zM7 7h1m-1 10h1'],
]

const uses = [
  ['个人文件中转', '在办公室上传大文件，回家后继续下载。'],
  ['数据备份', '保存数据库备份包、个人资料和项目归档。'],
  ['临时文件分享', '给收件人发送限时下载链接。'],
  ['团队资源共享', '按项目分配成员的目录访问权限。'],
  ['开发与测试', '集中分发安装包、编译产物和测试报告。'],
  ['自动化工作流', '让下游任务自动获取上一步生成的文件。'],
  ['音视频制作', '在剪辑和渲染设备之间传递素材、字幕和成片。'],
  ['AI 应用', '存放模型、数据集和生成结果。'],
  ['数据采集与处理', '汇集多台设备导出的数据，供分析程序读取。'],
  ['家庭服务器与 NAS', '为家庭照片和文档提供统一的分享入口。'],
]
</script>

<style scoped>
#sec-about { font-size: 14px; line-height: 1.65; color: #526176; overflow-wrap: anywhere; }
.card { padding: 20px; }
.intro { background: linear-gradient(110deg, #fff, #eff6ff); }
h2, h3, strong { margin: 0; color: #1f2937; }
h2 { font-size: 26px; }
h3 { font-size: 17px; }
p { margin: 8px 0 16px; }
a { color: #1764b6; }
a:hover { text-decoration: underline; }
.badge { background: #dfedff; color: #195da5; font-size: 12px; border-radius: 4px; padding: 2px 8px; }
.actions a { padding: 6px 12px; background: white; border: 1px solid #cddff5; border-radius: 5px; }
.actions a:first-child { background: #1764b6; color: white; }
ul { display: grid; gap: 14px; margin: 14px 0 0; padding: 0; list-style: none; }
.features { grid-template-columns: repeat(4, 1fr); }
.features li { text-wrap: balance; background: #f5f8fc; padding: 12px; border-radius: 6px; }
strong { display: flex; align-items: center; gap: 6px; margin-bottom: 3px; }
svg { color: #1764b6; }
.uses { grid-template-columns: repeat(2, 1fr); }
dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 16px; margin: 12px 0 20px; }
dd { margin: 0; }
@media (max-width: 850px) {
  .features { grid-template-columns: repeat(2, 1fr); }
}
@media (max-width: 600px) {
  .card { padding: 14px; }
  .features, .uses { grid-template-columns: 1fr; }
}
</style>
