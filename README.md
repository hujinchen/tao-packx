# Tao PackX

Tao PackX 是一款开源的 **uni-app / uni-app x 本地打包工具**，支持在本机编译和签名 Android 与 iOS 应用。依赖云端专属插件的普通 uni-app 项目可从桌面端转到 HBuilderX 手动云打包。

uni-app x Vapor 项目支持 HBuilder V 和 HBuilderX。普通 uni-app Vue2/Vue3 项目使用 HBuilderX，并使用 DCloud 传统 Android/iOS 离线 SDK。HBuilderX 导出资源后，Gradle 或 Xcode 负责生成 Android Release APK 或 iOS IPA。首次下载工具链或新增依赖时需要联网。

项目还在开发中，以下步骤从源码开始。第一次使用建议先用桌面版。

## 打包前准备

1. 从源码运行需要 Node.js 22.13 及以上版本，安装版已包含运行引擎。Vapor 项目安装 [HBuilder V](https://www.dcloud.io/hbuilderv.html) 或 HBuilderX **`5.38.2026112503-alpha`**。普通 uni-app 项目必须使用 HBuilderX。工具会检查完整版本号。
2. 给要打包的项目装好依赖，确认项目根目录里有 `manifest.json`。
3. 按目标平台准备环境，只需安装对应平台的工具链。

| 想生成的文件 | 可以用的电脑                            | 还需要准备什么                                                                                                                                 |
| ------------ | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Android APK  | Windows x64 或 Mac（Intel、Apple 芯片） | 测试时可直接用工具生成的签名。首次安装工具链约下载 900 MB                                                                                      |
| iOS IPA      | Mac                                     | 打开完整的 Xcode 完成首次配置，安装 iOS 平台组件。钥匙串中要有带私钥的证书，还要准备匹配的 `.mobileprovision` 描述文件。首次下载 SDK 约 742 MB |

## 用桌面版打包

在 **Tao PackX 仓库根目录**运行以下命令。首次运行需要安装依赖，之后直接运行 `npm start` 即可。

```sh
npm ci
npm start
```

1. 在「打包配置」右上角选 Android 或 iOS。
2. 选择项目根目录，核对自动填入的包名或 Bundle ID。普通 uni-app 会自动预检插件，在「管理插件」中处理阻断项。按需选择图标和输出目录。
3. 打开「环境设置」，按项目类型选择 HBuilder V 或 HBuilderX 安装目录，Mac 选择整个 `.app`。工作目录可用默认值。普通 uni-app 本地打包还要选择对应的传统离线 SDK 并填写 DCloud AppKey。按界面提示安装工具链。
4. 按所选平台配置签名。
    - **Android** 可以直接选「测试签名」。用自有签名时，选择签名文件，填写别名和两个密码。桌面版不保存密码。首次打包请勾选「允许 Gradle 联网下载依赖」。
    - **iOS** 选择描述文件，确认它与 Bundle ID、证书和应用能力匹配。工具会自动识别分发方式。
5. 点击「开始打包」。成功后点「查看 APK」或「查看 IPA」即可定位文件。

**成品在哪？** 用 `npm start` 启动时默认放在仓库的 `output/`。用安装版时默认放在系统下载目录的 `Tao PackX` 文件夹。手动选过输出目录后，以界面显示的路径为准。

## 用命令行打包

以下命令也在 Tao PackX 仓库根目录运行。只用命令行时先执行一次 `npm ci --omit=dev`，已执行过 `npm ci` 可跳过。把示例路径换成自己的路径。

HBuilder V 默认位于 Windows 的 `D:\HBuilderV-Alpha` 或 Mac 的 `/Applications/HBuilderV-Alpha.app`。HBuilderX 默认位于 `D:\HBuilderX-Alpha`。装在其他位置时，桌面端可选择目录，命令行设置通用环境变量 `HBUILDER_PATH`，旧变量 `HBUILDERV_PATH` 仍兼容。

### 打包 APK

```powershell
node setup.mjs
node packx.mjs "D:\App\我的项目" --online
```

`node setup.mjs` 为 Vapor 项目安装 JDK、Gradle、Android SDK 和 Vapor SDK。普通 uni-app 的传统离线 SDK 需先从 DCloud 官方下载页取得并解压，再通过 `--sdk` 指定解压根目录。工具链装好后只需执行打包命令。命令行默认让 Gradle 离线构建，首次打包或新增原生依赖时加 `--online`。

- **包名** 默认读取 `manifest.json` 中的 `app-android.distribute.packagename` 或 `packageName`。没填时会尝试按 AppID 生成测试包名，也可以用 `--package com.example.demo` 指定。
- **测试签名** 默认使用工作目录下的 `.local/android-user/debug.keystore`，生成的仍是 Release APK。
- **自有签名** 在打包命令后加 `--sign`，并提前在当前终端设置 `TAO_PACKX_STORE`（签名文件路径）、`TAO_PACKX_ALIAS`（别名）、`TAO_PACKX_STORE_PASSWORD`（证书库密码）和 `TAO_PACKX_KEY_PASSWORD`（密钥密码）。不要把密码写进仓库。
- **Tao Unix 示例** 如果 `tao-unix` 与本仓库同级，且依赖已缓存，Windows 上可以双击 [pack-tao-unix.cmd](./pack-tao-unix.cmd)。脚本使用包名 `dev.taopackx.taounix` 和项目里的 Tao 图标。

### 打包 IPA（仅 Mac）

```sh
node setup.mjs --platform ios
node packx.mjs /path/to/project --platform ios \
  --bundle com.example.demo \
  --profile /path/to/app.mobileprovision
```

第一行安装 iOS SDK。每次打包都要提供 `--profile`。如果项目已配置 `app-ios.distribute.bundleId` 或 `bundleid`，可以省略 `--bundle`。工具会把描述文件复制到 Mac 的 Provisioning Profiles 目录供 Xcode 签名。

开发包和 Ad Hoc 包只能安装到描述文件登记的设备。App Store 包通过 App Store Connect 分发。

### 图标、目录和文件名

两个平台都可以加 `--icon static/icon.png`，支持 PNG 和 JPEG。相对路径从**要打包的项目根目录**算起，也可以传绝对路径。

命令行默认把仓库根目录作为工作目录，成品放在工作目录的 `output/`。要换工作目录，在安装工具链前设置 `TAO_PACKX_HOME`，打包时保持相同的值。只想换成品位置，设置 `TAO_PACKX_OUTPUT` 即可。

| 文件名示例                                   | 含义                                             |
| -------------------------------------------- | ------------------------------------------------ |
| `com.example.demo-10000-test.apk`            | Android 测试签名，自有签名的后缀为 `-signed.apk` |
| `com.example.demo-10000-release-testing.ipa` | iOS Ad Hoc 包，后缀由描述文件决定                |

中间的 `10000` 是示例版本码。打包成功会替换同名文件。**打包失败时，上次生成的文件可能还在**，请以本次日志里的「打包完成」为准。

## 原生模块和插件

以下 Android 和 iOS 模块说明适用于 uni-app x Vapor。普通 uni-app 的模块与第三方原生插件处理方式见本节末尾。工具按本次导出的模块配置和 UTS 插件打包。每次导出都会更新项目的 `unpackage/`，同一项目一次只运行一个打包任务。原生构建会执行插件代码，请只使用可信项目和插件。

### Android

支持网络、图片、音视频、相机、扫码、文件、WebView 等模块。第三方服务需要自行配置账号、包名和签名。下表中的字段位于 `app-android.distribute.modules` 下。

| 服务           | 关键配置                                                                                                                      |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 定位和地图     | 系统定位用 `uni-location.system`。腾讯定位或地图填写 `uni-location.tencent.key` 或 `uni-map.tencent.key`                      |
| 支付           | 支付宝用 `uni-payment.alipay`，微信支付填写 `uni-payment.wxpay.appid`                                                         |
| 微信登录和分享 | 填写 `uni-oauth.weixin.appid`、`uni-share.weixin.appid`，同一应用的微信支付、登录和分享要用一致的 AppID                       |
| 国内基础推送   | 填写 `uni-push.appid`，也可在 `nativeResources/android/manifestPlaceholders.json` 中配置 `PUSH_APPID`。暂不支持厂商推送和 FCM |

项目原生资源放在 `nativeResources/android/`，项目清单放在根目录的 `AndroidManifest.xml`。工具会接入插件源码、本地库和 Maven 依赖。复杂 Gradle 脚本、私有仓库认证、广告、一键登录和实人认证暂未适配。

如果插件限制了设备架构（ABI），打包时只保留项目和各原生库共同支持的架构。没有共同架构会停止打包。最低系统版本从 API 23 起，项目或插件要求更高时取最高值。两项都能在日志的 `Android minSdk` 和 `ABI` 处查看。

### iOS

支持网络、图片选择与预览、音视频、相机、文件、WebView 等模块。工具会编译插件源码并接入自带的 Frameworks 和 Libs，合并项目根目录、`nativeResources/ios/` 和插件中的 `Info.plist`、`UTS.entitlements` 和 `PrivacyInfo.xcprivacy`。隐私用途说明和应用能力需要项目自行配置。

默认最低系统版本为 iOS 15，插件要求更高时取最高值。支付、地图、定位、登录、分享、推送、广告、认证模块和依赖 CocoaPods 的插件暂不支持，启用后会停止打包。

### 普通 uni-app 插件预检和离线包管理

选择普通 uni-app 项目或切换平台后，点击「管理插件」查看当前平台的原生插件、UTS 插件和已声明的官方模块。预检无需先安装 SDK 或填写 AppKey。外部文件变更后可点「重新检测」。

- **阻断项**。项目在 `app-plus.nativePlugins` 中声明了当前平台的插件，但缺少离线库或注册配置有误。点击对应的「导入离线包」，选择已授权、已解压的插件目录。该目录应包含 `package.json` 和 `android/` 或 `ios/`。插件 ID、平台、注册信息和原生库检查通过后才会保存。云端购买记录不能代替离线包。
- **加密 UTS 提醒**。只根据源码目录无法确定插件是否参与本次构建。若 HBuilderX 实际导出的插件缺少 `index.kt` 或 `index.swift`，工具会停止打包。请按作者说明在 `uni_modules/<插件名>/` 安装授权源码版后重新打包。原生离线包导入按钮不适用于 UTS。
- **云打包**。如插件只支持云端，在「环境设置」中选择 HBuilderX，点击「管理插件 → 用 HBuilderX 打开项目」。在 HBuilderX 中选择「发行 → 原生 App-云打包」，核对账号、授权、签名和费用后自行提交。该入口只打开项目，不自动上传或提交。

导入只复制当前平台目录和 `package.json` 到工作目录的 `.local/plugins/`，保留项目源码。副本按项目路径、AppID、平台和插件 ID 隔离，优先于项目的 `nativeplugins/<插件名>/`。更新时先「移除副本」再导入。移除只将工作目录中的副本移至回收站，项目内插件恢复生效。请自行核对插件授权对应的包名、Bundle ID 和签名，预检无法验证授权或真机行为。

命令行可以单独预检，不导出资源、不构建。指定与桌面端相同的 `TAO_PACKX_HOME` 可复用导入的副本。存在阻断项或检查失败时退出码为 1，仅有提醒时为 0。

```sh
node packx.mjs /path/to/project --check-plugins --platform android
node packx.mjs /path/to/project --check-plugins --platform ios
```

## 开发和排查

- Android 打包提示找不到 `lib/jvm.cfg` 时，在「环境设置」点击「安装工具链」或「检查工具链」，也可运行 `node setup.mjs`。工具会校验缓存的安装包，重新解压缺少关键文件的 JDK 或 Gradle，无需删除整个 `.local/`。
- 工作目录的 `.local/` 保存工具链、缓存、测试密钥和构建记录。Android 签名报告在 `.local/build/<包名>/<test 或 signed>/signature.log`，iOS 工程和归档在 `.local/build/ios/<Bundle ID>/`。这些文件可能含密钥和第三方配置，请勿公开。
- 执行 `npm ci` 后可运行 `npm test` 和 `npm run format:check`。桌面测试需要图形界面。打包成功后仍需在目标设备上验证启动、权限和第三方服务。
- 构建 Tao PackX 桌面应用时，Windows 运行 `npm run dist:win` 生成安装程序，接着运行 `npm run dist:mac:zip` 可用本次资源生成 Mac ZIP。Mac 上运行 `npm run dist:mac` 生成 DMG。桌面应用构建结果在 `dist/`。

普通 uni-app 由 HBuilderX 导出 App 资源，参阅 [HBuilderX CLI 发布 App 资源](https://hx.dcloud.net.cn/cli/publish-app-appResource)。Vapor 可参阅 [HBuilder V 资源导出](https://doc.dcloud.net.cn/hbuilderv/cli/publish-app-appResource.html)、[Android 原生集成](https://doc.dcloud.net.cn/uni-app-x/native/use/android.html) 和 [iOS 原生集成](https://doc.dcloud.net.cn/uni-app-x/native/use/ios.html)。

## 项目类型和环境依赖

| 项目                    | 导出工具                           | 需要用户准备的额外材料                                                                   | Tao PackX 自动准备                                      |
| ----------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| uni-app x Vapor Android | HBuilder V 或 HBuilderX 5.38 Alpha | Android 签名或测试签名                                                                   | JDK 21、Gradle 9.2.1、Android SDK 36、Vapor Android SDK |
| uni-app x Vapor iOS     | HBuilder V 或 HBuilderX 5.38 Alpha | Mac、Xcode 26+、证书、描述文件                                                           | Vapor iOS SDK                                           |
| 普通 uni-app Android    | HBuilderX 5.38 Alpha               | 对应版本的 DCloud Android 离线 SDK、DCloud AppKey、签名                                  | JDK 21、Gradle 8.14.3、Android SDK 36                   |
| 普通 uni-app iOS        | HBuilderX 5.38 Alpha               | Mac、Xcode 26+、CocoaPods、对应版本的 DCloud iOS 离线 SDK、DCloud AppKey、证书、描述文件 | 工具只校验 SDK 和 Xcode，不下载传统 SDK                 |

普通 uni-app 的 Android 和 iOS 离线 SDK 需要用户从 [DCloud Android 离线 SDK 下载页](https://nativesupport.dcloud.net.cn/AppDocs/download/android.html) 和 [DCloud iOS 离线 SDK 下载页](https://nativesupport.dcloud.net.cn/AppDocs/download/ios.html) 下载并解压。Android 在 Tao PackX 中选择含 `SDK/libs` 的目录。iOS 选择同时含 `HBuilder-Hello`、`SDK` 和 `uniapp.podspec` 的目录，官方压缩包通常是解压目录下的 `SDK` 子目录。5.38 Alpha 对应版本是 `5.38.2026112503-alpha`，官方页面当前通过百度网盘或和彩云提供下载，可能需要登录或提取码，因此 Tao PackX 不代替用户下载、购买或授权。

Android Studio 是可选工具，不是 Tao PackX 的必需依赖。Android 构建由 Tao PackX 管理的 JDK、Gradle 和 Android SDK 完成。源码运行需要 Node.js 22.13 及以上，安装版已包含运行引擎。普通 uni-app 仍需要 HBuilderX 负责资源导出，不能只安装 Tao PackX 就打包。

普通 uni-app 命令行示例：

```powershell
node setup.mjs --project-type uni-app --sdk "D:\DCloud\Android-SDK"
node packx.mjs "D:\App\demo" --sdk "D:\DCloud\Android-SDK" --appkey "你的 DCloud AppKey" --online
```

普通 uni-app iOS 需要在 Mac 上执行，并把 `--sdk` 换成 iOS 离线 SDK 的 `SDK` 子目录。环境检查命令为 `node setup.mjs --platform ios --project-type uni-app --sdk "/path/to/iOS-SDK-root/SDK"`。AppKey 只在本次进程中使用，桌面端不会写入 `localStorage` 或配置文件。

使用第三方原生插件时，请按上文「普通 uni-app 插件预检和离线包管理」准备已授权的插件。Tao PackX 不代为登录、购买或下载私有插件。
