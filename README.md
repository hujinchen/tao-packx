<p align="center">
  <img src="desktop/logo.svg" width="84" alt="Tao PackX" />
</p>

<h1 align="center">Tao PackX</h1>

<p align="center"><strong>给 uni-app 和 uni-app x Vapor 开发者的本地打包工具</strong></p>
<p align="center">配置好环境和签名，点一次「开始打包」，在本机生成 Android APK 或 iOS IPA。</p>

<p align="center">
  <a href="https://github.com/hujinchen/tao-packx/releases/latest"><img alt="最新版本" src="https://img.shields.io/github/v/release/hujinchen/tao-packx" /></a>
  <a href="LICENSE"><img alt="MIT 许可证" src="https://img.shields.io/github/license/hujinchen/tao-packx" /></a>
  <a href="https://github.com/hujinchen/tao-packx/releases"><img alt="累计下载量" src="https://img.shields.io/github/downloads/hujinchen/tao-packx/total" /></a>
</p>

<p align="center">
  <a href="#下载桌面版">下载桌面版</a> · <a href="#快速开始">快速开始</a> · <a href="#使用文档">使用文档</a> · <a href="https://github.com/hujinchen/tao-packx/issues/new/choose">问题反馈</a>
</p>

![Tao PackX 桌面版的 Android 打包配置与构建进度](docs/images/desktop.png)

## 用 Tao PackX 能省哪些事？

- **第一次打 Android 包，不用装 Android Studio。** 在「环境设置」点「安装工具链」，Tao PackX 会下载并配置 JDK、Gradle 和 Android SDK。Vapor 项目还会按开发工具版本匹配 SDK。
- **本地构建，省去上传项目和云端排队的时间。** 直接选择项目目录，无需手动把资源复制到原生工程。构建进度和日志都在同一个窗口里。
- **[打包前检查](docs/desktop.md#打包前检查)。** 先核对模块、签名和输出目录。桌面端可取消下载或打包，也能[查看缓存并清理旧构建](docs/desktop.md#取消任务与管理缓存)。
- **切换项目，不用反复填表。** Android 按 AppID 生成可修改的测试包名，iOS 选择描述文件后自动填入固定的 Bundle ID。手填值、证书路径和输出目录按项目保存。在个人电脑上，还可以选择用系统加密记住 AppKey 和签名密码。
- **反复调页面，不用每次都打完整包。** 生成一次[自定义调试基座](docs/desktop.md#生成自定义调试基座)，就能在 HBuilderX 中真机运行，改页面、保存、看效果。更换 SDK 或改动原生模块、插件后再生成基座。

## 下载桌面版

| 电脑系统        | 处理器或芯片             | 安装包                                                                                                                   |
| --------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| Windows         | Intel / AMD 64 位（x64） | [下载 Windows 版（EXE）](https://github.com/hujinchen/tao-packx/releases/latest/download/TaoPackX-win-x64.exe)           |
| macOS 13 及以上 | Apple M 系列（arm64）    | [下载 Mac 版（Apple 芯片，DMG）](https://github.com/hujinchen/tao-packx/releases/latest/download/TaoPackX-mac-arm64.dmg) |
| macOS 13 及以上 | Intel（x64）             | [下载 Mac 版（Intel，DMG）](https://github.com/hujinchen/tao-packx/releases/latest/download/TaoPackX-mac-x64.dmg)        |

[GitHub Releases](https://github.com/hujinchen/tao-packx/releases) 提供各版本的安装包和 `SHA256SUMS.txt` 校验文件。当前 Windows 安装包未签名，Mac 应用仅使用临时签名，未经 Apple 公证，首次打开时系统可能会提示或阻止运行。

## 快速开始

安装桌面版后直接打开，**无需另装 Node.js，也不用敲命令**。先给要打包的项目装好依赖，再选择 Android 或 iOS，打开包含 `manifest.json` 的项目目录。

- **普通 uni-app** 可以先选项目试试[插件预检](docs/plugins.md)。不用先下载离线 SDK 或填写 AppKey，点「管理插件」就能查看哪些插件缺少离线包。仅支持云打包的插件可转到 HBuilderX 手动提交。
- **uni-app x Vapor** 想先在 Android 手机上试用，可以用「测试签名」[打出第一个 APK](docs/desktop.md#第一次打包-vapor-android-项目)，无需先准备自己的签名文件。

准备好下方对应的开发工具和签名后，在「环境设置」按提示安装或检查工具链。核对包名或 Bundle ID，选择「正式包」，点击「开始打包」。首次下载工具链或新增依赖时需要联网，首次构建 Android 请勾选「允许 Gradle 联网下载依赖」。

原生构建会执行插件代码，请只使用可信的项目和插件。调试基座仅供开发使用。

## 平台支持

| 目标                           | 构建电脑           | 签名准备                     |
| ------------------------------ | ------------------ | ---------------------------- |
| [Android APK](docs/android.md) | Windows x64 或 Mac | 测试签名或自有签名           |
| [iOS IPA](docs/ios.md)         | Mac，Xcode 26+     | 带私钥的证书和匹配的描述文件 |

- **uni-app x Vapor** 使用 HBuilder V 或 HBuilderX。
- **普通 uni-app Vue 2 / Vue 3** 使用 HBuilderX，另需匹配的传统离线 SDK 和 DCloud AppKey。Android 测试签名也要与 AppKey 匹配，iOS 还需要 CocoaPods。

## 使用文档

| 我想了解           | 详细说明                                                                                                                                     |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 配置环境、找到成品 | [桌面版操作](docs/desktop.md) · [SDK 匹配](docs/desktop.md#开发工具升级与-sdk-匹配) · [输出目录](docs/desktop.md#图标目录和文件名)           |
| 从命令行打包       | [准备工作](docs/desktop.md#命令行准备) · [Android](docs/android.md) · [iOS](docs/ios.md)                                                     |
| 真机运行           | [生成和使用自定义调试基座](docs/desktop.md#生成自定义调试基座)                                                                               |
| 使用原生插件       | [普通 uni-app 插件预检与离线包](docs/plugins.md) · [Vapor Android](docs/android.md#vapor-原生模块) · [Vapor iOS](docs/ios.md#vapor-原生模块) |
| 准备上架、对照云包 | [构建报告、发布前检查与云包对比](docs/build-baseline.md)                                                                                     |
| 排查报错           | [常见问题](docs/faq.md) · [提交问题](https://github.com/hujinchen/tao-packx/issues/new/choose)                                               |

## 本地开发

安装 Node.js 22.13 或更高版本，在仓库根目录运行以下命令。

```sh
npm ci
npm start
```

测试、桌面安装包构建和版本发布见[开发与发布指南](docs/development.md)。

## 参与贡献

欢迎[反馈问题或建议](https://github.com/hujinchen/tao-packx/issues/new/choose)。提交代码前请看[贡献指南](CONTRIBUTING.md)，版本变化见[更新日志](CHANGELOG.md)。涉及凭据或其他安全风险时请按[安全反馈指南](SECURITY.md)处理。

## 开源协议

Tao PackX 采用 [MIT 许可证](LICENSE)。Electron、运行时依赖、DCloud SDK 和第三方插件各自适用其许可或授权条款。使用和分发相关组件前请核对授权范围。
