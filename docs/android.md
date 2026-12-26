# 打包 Android APK

[返回首页](../README.md) · [桌面版与环境配置](desktop.md) · [常见问题](faq.md)

Windows x64 和 Mac 均可构建。桌面版选 Android，选择项目并核对包名，配置开发工具、工具链和签名后点击「开始打包」。首次打包或新增原生依赖时勾选「允许 Gradle 联网下载依赖」。要在 HBuilderX 中真机运行，见[生成自定义调试基座](desktop.md#生成自定义调试基座)。

## 命令行

在 Tao PackX 源码根目录运行命令。请先完成[命令行准备](desktop.md#命令行准备)，再按项目类型选择一组命令。

只想[检查配置](desktop.md#打包前检查)时，在打包命令末尾加 `--check`。例如 `node packx.mjs "D:\App\我的项目" --check`。已有签名时可直接在日志中核对证书指纹。

### uni-app x Vapor

```powershell
node setup.mjs
node packx.mjs "D:\App\我的项目" --online
```

`node setup.mjs` 为 Vapor 项目安装 JDK、Gradle、Android SDK 和 Vapor SDK。工具链装好后只需执行打包命令。命令行默认让 Gradle 离线构建，首次打包或新增原生依赖时加 `--online`。

### 普通 uni-app

使用 HBuilderX 和[对应版本的传统离线 SDK](desktop.md#项目类型和环境依赖)。选择包含 `SDK/libs` 的目录。普通 uni-app 实际打包前请在当前终端设置 `TAO_PACKX_APPKEY` 环境变量。也可用 `--appkey` 传入，但明文可能留在命令历史中。命令行不会记住 AppKey。

```powershell
node setup.mjs --project-type uni-app --sdk "D:\DCloud\Android-SDK"
node packx.mjs "D:\App\demo" --sdk "D:\DCloud\Android-SDK" --online
```

首次申请 AppKey 时，可在安装工具链后运行 `node packx.mjs "D:\App\demo" --test-certificate`，无需先填 AppKey 或导出资源。若打包时自定义包名，此处也要加相同的 `--package`。命令会显示 AppID、包名、SHA1、SHA256 和证书有效期。已有测试签名会直接复用。

请核对 AppID、包名和签名证书 SHA1 与 DCloud AppKey 的绑定关系。即使用测试签名也要匹配。需要第三方原生插件时，先[预检并导入离线包](plugins.md)。

## 包名和签名

- **包名** 普通 uni-app 和 uni-app x 都按 AppID 生成测试包名。例如 `__UNI__DEMO` 对应 `dev.taopackx.app__uni__demo`。桌面版可以直接修改，命令行用 `--package com.example.demo` 指定。更新已发布的应用时，请填写原包名并核对签名。
- **测试签名** 默认使用工作目录下的 `.local/android-user/debug.keystore`，默认生成 Release APK，调试基座需另加 `--debug-base`。
- **新建自有签名** 选择项目并安装工具链后，点「自有签名 → 生成自有签名」。填写别名和至少 8 位的密码，确认后选择新的 `.p12` 文件路径。新证书有效期约 30 年，证书名称使用密钥别名。工具会自动填入文件、别名和两个相同的密码，并展开证书指纹。请妥善备份文件、别名和密码。更新已发布的应用时请沿用原签名。
- **使用已有签名** 桌面版选好签名文件、填写别名和证书库密码后，可展开「证书指纹」查看 SHA1、SHA256 和有效期。命令行在打包命令后加 `--sign`，并提前在当前终端设置 `TAO_PACKX_STORE`（签名文件路径）、`TAO_PACKX_ALIAS`（别名）、`TAO_PACKX_STORE_PASSWORD`（证书库密码）和 `TAO_PACKX_KEY_PASSWORD`（密钥密码）。不要把密码写进仓库。
- **Tao Unix 示例** 如果 `tao-unix` 与本仓库同级，且依赖已缓存，Windows 上可以双击 [pack-tao-unix.cmd](../pack-tao-unix.cmd)。脚本按 AppID 生成测试包名，使用项目里的 Tao 图标。

[图标、目录和文件名](desktop.md#图标目录和文件名)

## Android 版本设置

两类项目都用 API 36 编译。`targetSdkVersion` 默认 36，不能高于 36 或低于项目与插件实际要求的最低版本。工具的最低版本从 API 23 起。打包后会核对 APK 内的目标版本。

- 普通 uni-app 在 `app-plus.distribute.android` 下配置 `minSdkVersion` 和 `targetSdkVersion`。
- Vapor 优先读取 `app-android.distribute`，未填写的版本项沿用 `app.distribute.android`。

## Vapor 原生模块

支持网络、图片、音视频、相机、扫码、文件、WebView 等模块。第三方服务需要自行配置账号、包名和签名。下表中的字段位于 `app-android.distribute.modules` 下。

| 服务           | 关键配置                                                                                                                                                                                                                                                                                                                   |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 定位和地图     | 系统定位用 `uni-location.system`。腾讯定位可用 `uni-location.tencent.key` 或 `uni-getLocation.tencent.key`，腾讯地图用 `uni-map.tencent.key`                                                                                                                                                                               |
| 支付           | 支付宝用 `uni-payment.alipay`，微信支付填写 `uni-payment.wxpay.appid`                                                                                                                                                                                                                                                      |
| 微信登录和分享 | 填写 `uni-oauth.weixin.appid`、`uni-share.weixin.appid`，同一应用的微信支付、登录和分享要用一致的 AppID                                                                                                                                                                                                                    |
| 国内基础推送   | 启用 `Push` 模块后，在 `nativeResources/android/manifestPlaceholders.json` 中填写 `GETUI_APPID`、`plus.unipush.appid`、`plus.unipush.appkey` 和 `plus.unipush.appsecret`。也可在 `app-plus.distribute.sdkConfigs.push.unipush` 中设置 `appid`、`appkey` 和 `appsecret`。已接入 UniPush 基础通道，厂商推送和 FCM 仍未接入。 |

项目原生资源放在 `nativeResources/android/`，项目清单放在根目录的 `AndroidManifest.xml`。工具会接入插件源码、本地库和 Maven 依赖。复杂 Gradle 脚本、私有仓库认证、广告、一键登录和实人认证暂未适配。

如果插件限制了设备架构（ABI），打包时只保留项目和各原生库共同支持的架构。没有共同架构会停止打包。日志中可查看实际的 `minSdk`、`targetSdk` 和 `ABI`。
