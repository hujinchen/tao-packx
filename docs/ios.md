# 打包 iOS IPA

[返回首页](../README.md) · [桌面版与环境配置](desktop.md) · [常见问题](faq.md)

仅支持 Mac。先打开完整的 Xcode 26 或更高版本，完成首次配置并安装 iOS 平台组件。确认钥匙串中的签名证书带有私钥。

在桌面版切换到 iOS，选好项目后，再选择与证书、应用能力及分发方式匹配的描述文件。固定的 Bundle ID 会自动填入并锁定，优先于项目配置。使用通配符描述文件时，核对或填写符合范围的具体 ID，再点击「开始打包」。

开发包和 Ad Hoc 包只能安装到描述文件登记的设备。App Store 包通过 App Store Connect 分发。桌面版选择「正式包」表示独立安装包，分发方式仍取决于描述文件。生成[自定义调试基座](desktop.md#生成自定义调试基座)时，请使用可安装到设备的签名，不能使用 App Store 描述文件。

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

从云打包切换时，请检查 `app-plus.distribute.sdkConfigs` 中已启用的服务。云端能生成安装包时，本地仍可能缺少以下配置。

- **支付宝支付** 填写 `payment.alipay.scheme`，或填写支付宝开放平台的 `payment.alipay.appid` 按 [DCloud 的规则](https://nativesupport.dcloud.net.cn/AppDocs/usemodule/iOSModuleConfig/pay.html)生成回调。也可在 `Info.plist` 的 `CFBundleURLTypes` 中配置 `alixpay`，或使用 `ios.urltypes` 里唯一的 `alix` 加数字的回调。工具会检查冲突。
- **一键登录** 优先读取 `oauth.univerify.appid`，其次读取 `Info.plist` 中的 `DCloudConfig.univerify.appid`，均未填时复用同项目 `nativeResources/android/manifestPlaceholders.json` 的 `GY_APP_ID`。请确认是当前应用的[一键登录离线 ID](https://nativesupport.dcloud.net.cn/AppDocs/usemodule/iOSModuleConfig/oauth.html)，推送 ID 不能代替它。
- **微信登录、支付和分享** 多个微信服务共用一致的 `appid` 和 HTTPS `UniversalLinks`。工具会合并对应的 `applinks` 域名，检查描述文件和最终签名。网站关联文件与微信后台仍需自行配置。

已有可信的同应用云包而源码没有支付宝配置时，在 Mac 的普通 iOS 打包或预检命令中加 `--alipay-from-ipa /path/to/cloud.ipa --bundle com.example.demo`。工具验签并核对 AppID 和 Bundle ID，只读取唯一的 `alixpay` 回调供本次使用，不回写项目，也不会导入云包里的插件、密钥或证书。

普通 uni-app iOS 支持系统定位，第三方地图服务暂未适配。使用 UniPush 国内基础推送还需在 Apple 开发者账号配置 APNs 能力，并选择带推送能力的描述文件。

[图标、目录和文件名](desktop.md#图标目录和文件名)

## Vapor 原生模块

支持网络、图片选择与预览、音视频、相机、文件、WebView 等模块。工具会编译插件源码并接入自带的 Frameworks 和 Libs，合并项目根目录、`nativeResources/ios/` 和插件中的 `Info.plist`、`UTS.entitlements` 和 `PrivacyInfo.xcprivacy`。

启用 `uni-media`（含 `uni-chooseMedia` 等引入的依赖）时，自动补齐相机、麦克风、相册读取和写入的中文用途说明。项目已有文案优先。发布前请在 `app-ios.distribute.privacyDescription` 或 `Info.plist` 中写明实际使用场景，按应用真实行为配置隐私清单。独立包默认关闭文件共享，可在 `Info.plist` 设置 `UIFileSharingEnabled`。调试基座始终开启。

默认最低系统版本为 iOS 15，插件要求更高时取最高值。微信登录、支付和分享在 `app-ios.distribute.modules` 对应服务节点配置 `appid` 和 `universalLink`。支付宝支付建议明确填写回调 `scheme` 或 `appid`，并核对最终回调地址。

Vapor iOS 支持系统定位、腾讯定位和腾讯地图。定位需在 `Info.plist` 或 `privacyDescription` 中填写 `NSLocationWhenInUseUsageDescription`。腾讯服务使用项目模块配置中的 `uni-location.tencent`、`uni-getLocation.tencent` 或 `uni-map.tencent`，并填写腾讯位置服务 Key。腾讯地图和声明了 Pod 依赖的插件还需要 CocoaPods。
