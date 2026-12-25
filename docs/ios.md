# 打包 iOS IPA

[返回首页](../README.md) · [桌面版与环境配置](desktop.md) · [常见问题](faq.md)

仅支持 Mac。先打开完整的 Xcode 26 或更高版本，完成首次配置并安装 iOS 平台组件。确认钥匙串中的签名证书带有私钥。桌面版选 iOS，选择项目后核对 Bundle ID，选择与证书、应用能力及分发方式匹配的描述文件，再点击「开始打包」。

开发包和 Ad Hoc 包只能安装到描述文件登记的设备。App Store 包通过 App Store Connect 分发。 生成[自定义调试基座](desktop.md#生成自定义调试基座)时，请使用可安装到设备的签名，不能使用 App Store 描述文件。

## 命令行

在 Tao PackX 源码根目录运行命令。请先完成[命令行准备](desktop.md#命令行准备)，再按项目类型选择一组命令。

### uni-app x Vapor

```sh
node setup.mjs --platform ios
node packx.mjs /path/to/project --platform ios \
  --bundle com.example.demo \
  --profile /path/to/app.mobileprovision
```

第一行安装 iOS SDK。每次打包都要提供 `--profile`。如果项目已配置 `app-ios.distribute.bundleId` 或 `bundleid`，可以省略 `--bundle`。工具会把描述文件复制到 Mac 的 Provisioning Profiles 目录供 Xcode 签名。

### 普通 uni-app

准备 HBuilderX、CocoaPods 和[对应版本的传统离线 SDK](desktop.md#项目类型和环境依赖)。将 `--sdk` 指向同时包含 `HBuilder-Hello`、`SDK` 和 `uniapp.podspec` 的目录。普通 uni-app 请预先在当前终端设置 `TAO_PACKX_APPKEY` 环境变量。也可用 `--appkey` 传入，但明文可能留在命令历史中。命令行不会记住 AppKey。

```sh
node setup.mjs --platform ios --project-type uni-app --sdk "/path/to/iOS-SDK-root/SDK"
node packx.mjs /path/to/project --platform ios \
  --sdk "/path/to/iOS-SDK-root/SDK" \
  --bundle com.example.demo \
  --profile /path/to/app.mobileprovision
```

如果已在 `app-plus.distribute.ios` 下填写 `bundleId` 或 `bundleid`，可省略 `--bundle`。每次都需要 `--profile`。使用第三方原生插件前请先[预检插件](plugins.md)。

[图标、目录和文件名](desktop.md#图标目录和文件名)

## Vapor 原生模块

支持网络、图片选择与预览、音视频、相机、文件、WebView 等模块。工具会编译插件源码并接入自带的 Frameworks 和 Libs，合并项目根目录、`nativeResources/ios/` 和插件中的 `Info.plist`、`UTS.entitlements` 和 `PrivacyInfo.xcprivacy`。隐私用途说明和应用能力需要项目自行配置。

默认最低系统版本为 iOS 15，插件要求更高时取最高值。支付、地图、定位、登录、分享、推送、广告、认证模块和依赖 CocoaPods 的插件暂不支持，启用后会停止打包。
