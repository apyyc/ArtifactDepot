# Copyright 2026 apyyc
# SPDX-License-Identifier: Apache-2.0

"""目录签名链接网页入口回归（Vue 源码静态标记）

网页脚本无法在 pytest 里执行 DOM，这里只做「入口/接口/元素」存在性断言，
避免后续重构把目录行入口、进度弹窗或轮询接口删掉。交互细节由 Vitest 覆盖。
"""


def test_dir_link_ui_markers(frontend_source):
    # 目录行：下载 / 签名链接（kind=dir）/ 删除
    assert "downloadDir" in frontend_source
    assert "openPresign" in frontend_source
    assert "'dir'" in frontend_source and "'file'" in frontend_source
    # 打包进度弹窗：取消打包 / 后台进行
    assert "trackPackage" in frontend_source and "pkgStateLabel" in frontend_source
    assert "/api/objects/signed-links/" in frontend_source and "/package" in frontend_source
    assert "/package/cancel" in frontend_source
    assert 'id="packageProgressTitle"' in frontend_source
    assert 'id="pkgCancelBtn"' in frontend_source and 'id="pkgBgBtn"' in frontend_source
    # 签名链接弹窗的目录提示 / 打包状态提示
    assert 'id="psKindHint"' in frontend_source and 'id="psPackageNote"' in frontend_source
    assert "package_state" in frontend_source and "目录 ZIP" in frontend_source
    # 旧版服务端（没有 package 配置/不认识 kind=dir）给出明确重启提示并撤销无效链接
    assert "当前服务端版本不支持目录打包链接" in frontend_source
    assert "data.kind !== 'dir'" in frontend_source
