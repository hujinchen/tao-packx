# 打包 iOS IPA

[返回首页](../README.md) · [桌面版与环境配置](desktop.md) · [常见问题](faq.md)

仅支持 Mac。先打开完整的 Xcode 26 或更高版本，完成首次配置并安装 iOS 平台组件。确认钥匙串中的签名证书带有私钥。

在桌面版切换到 iOS，选好项目后，再选择与证书、应用能力及分发方式匹配的描述文件。固定的 Bundle ID 会自动填入并锁定，优先于项目配置。使用通配符描述文件时，核对或填写符合范围的具体 ID，再点击「开始打包」。

开发包和 Ad Hoc 包只能安装到描述文件登记的设备。App Store 包通过 App Store Connect 分发。 生成[自定义调试基座](desktop.md#生成自定义调试基座)时，请使用可安装到设备的签名，不能使用 App Store 描述文件。

## 命令行

在 Tao PackX 源码根目录运行命令。请先完成[命令行准备](desktop.md#命令行准备)，再按项目类型选择一组命令。

在下方打包命令末尾加 `--check` 可先[检查配置](desktop.md#打包前检查)。保留 `--profile`，工具会读取描述文件并匹配钥匙串中的签名身份。实际打包时才会复制描述文件和归档。

命令行优先使用 `--bundle`，其次读取项目配置。两者都没填时，使用描述文件中的固定 ID。通配符描述文件需要提供具体的 ID。指定值或项目值与描述文件不匹配时，命令行会报错。

### uni-app x Vapor

```sh
node setup.mjs --platform ios
node packx.mjs /path/to/project --platform ios \
  --profile /path/to/app.mobileprovision
```

第一行安装 iOS SDK。项目配置读取 `app-ios.distribute` 下的 `bundleId` 或 `bundleid`。工具会把描述文件复制到 Mac 的 Provisioning Profiles 目录供 Xcode 签名。

### 普通 uni-app

准备 HBuilderX、CocoaPods 和[对应版本的传统离线 SDK](desktop.md#项目类型和环境依赖)。将 `--sdk` 指向同时包含 `HBuilder-Hello`、`SDK` 和 `uniapp.podspec` 的目录。普通 uni-app 请预先在当前终端设置 `TAO_PACKX_APPKEY` 环境变量。也可用 `--appkey` 传入，但明文可能留在命令历史中。命令行不会记住 AppKey。

```sh
node setup.mjs --platform ios --project-type uni-app --sdk "/path/to/iOS-SDK-root/SDK"
node packx.mjs /path/to/project --platform ios \
  --sdk "/path/to/iOS-SDK-root/SDK" \
  --profile /path/to/app.mobileprovision
```

项目配置读取 `app-plus.distribute.ios` 下的 `bundleId` 或 `bundleid`。使用第三方原生插件前请先[预检插件](plugins.md)。

[图标、目录和文件名](desktop.md#图标目录和文件名)

## Vapor 原生模块

支持网络、图片选择与预览、音视频、相机、文件、WebView 等模块。工具会编译插件源码并接入自带的 Frameworks 和 Libs，合并项目根目录、`nativeResources/ios/` 和插件中的 `Info.plist`、`UTS.entitlements` 和 `PrivacyInfo.xcprivacy`。隐私用途说明和应用能力需要项目自行配置。

默认最低系统版本为 iOS 15，插件要求更高时取最高值。Vapor 支持系统定位、微信登录/支付/分享和支付宝支付。微信配置放在 `app-ios.distribute.modules` 对应服务节点中，必须提供 `appid` 和 `universalLink`。支付宝需提供 `scheme` 或 `appid`。普通 uni-app iOS 支持系统定位、微信登录/支付/分享、支付宝支付和 UniPush 基础模块，推送还需在 Apple 开发者账号配置 APNs 能力。

Vapor iOS 支持系统定位、腾讯定位和腾讯地图。腾讯服务使用项目模块配置中的 `uni-location.tencent`、`uni-getLocation.tencent` 或 `uni-map.tencent`，并填写腾讯位置服务 Key。普通 uni-app iOS 目前支持系统定位，第三方地图服务暂未适配。
