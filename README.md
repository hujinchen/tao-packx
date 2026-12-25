# Tao PackX

Tao PackX 是一款开源的 **uni-app / uni-app x 本地打包工具**，支持在本机编译和签名 Android 与 iOS 应用。依赖云端专属插件的普通 uni-app 项目可从桌面端转到 HBuilderX 手动云打包。

uni-app x Vapor 项目支持 HBuilder V 和 HBuilderX。普通 uni-app Vue2/Vue3 项目使用 HBuilderX，并使用 DCloud 传统 Android/iOS 离线 SDK。开发工具导出资源后，Gradle 或 Xcode 负责生成正式包或供 HBuilderX 真机运行的自定义调试基座。首次下载工具链或新增依赖时需要联网。

## 下载桌面版

| 电脑系统        | 处理器或芯片             | 安装包                                                                                                                   |
| --------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| Windows         | Intel / AMD 64 位（x64） | [下载 Windows 版（EXE）](https://github.com/hujinchen/tao-packx/releases/latest/download/TaoPackX-win-x64.exe)           |
| macOS 13 及以上 | Apple M 系列（arm64）    | [下载 Mac 版（Apple 芯片，DMG）](https://github.com/hujinchen/tao-packx/releases/latest/download/TaoPackX-mac-arm64.dmg) |
| macOS 13 及以上 | Intel（x64）             | [下载 Mac 版（Intel，DMG）](https://github.com/hujinchen/tao-packx/releases/latest/download/TaoPackX-mac-x64.dmg)        |

不确定 Mac 用哪一版？打开苹果菜单 →「关于本机」，看到 Apple M 系列选 Apple 芯片版，看到 Intel 选 Intel 版。

[GitHub Releases](https://github.com/hujinchen/tao-packx/releases) 提供各版本的安装包和 `SHA256SUMS.txt` 校验文件。当前 Windows 安装包未签名，Mac 应用仅使用临时签名，未经 Apple 公证，首次打开时系统可能会提示或阻止运行。

## 打包前准备

1. 从源码运行需要 Node.js 22.13 及以上版本，安装版已包含运行引擎。Vapor 项目可用 [HBuilder V](https://www.dcloud.io/hbuilderv.html) 或 HBuilderX，普通 uni-app 项目使用 HBuilderX。已有 HBuilderX 5.39 正式版可直接选择，无需另装 5.38 Alpha。
2. 给要打包的项目装好依赖，确认项目根目录里有 `manifest.json`。
3. 按目标平台准备环境，只需安装对应平台的工具链。

| 想生成的文件 | 可以用的电脑                            | 还需要准备什么                                                                                                                                 |
| ------------ | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Android APK  | Windows x64 或 Mac（Intel、Apple 芯片） | 普通 uni-app 的测试签名也要与 AppKey 匹配。首次安装工具链约下载 900 MB                                                                         |
| iOS IPA      | Mac                                     | 打开完整的 Xcode 完成首次配置，安装 iOS 平台组件。钥匙串中要有带私钥的证书，还要准备匹配的 `.mobileprovision` 描述文件。首次下载 SDK 约 742 MB |

## 用桌面版打包

使用安装版时，直接打开 Tao PackX。从源码运行时，在 **Tao PackX 仓库根目录**执行以下命令。首次运行需要安装依赖，之后直接运行 `npm start` 即可。更新源码后，请退出并重新启动 Tao PackX，让桌面窗口和打包进程使用同一版本。

```sh
npm ci
npm start
```

1. 在「打包配置」右上角选 Android 或 iOS。
2. 选择项目根目录，核对自动填入的包名或 Bundle ID。普通 uni-app 会自动预检插件，点击「管理插件」查看待处理项和提醒。按需选择图标和输出目录。
3. 打开「环境设置」，按项目类型选择 HBuilder V 或 HBuilderX 安装目录，Mac 选择整个 `.app`。工作目录可用默认值。普通 uni-app 本地打包还要选择对应的传统离线 SDK 并填写 DCloud AppKey。按界面提示安装工具链。
4. 按所选平台配置签名。
    - **Android** 普通 uni-app 需使用与 DCloud AppKey 绑定的签名，测试签名也要匹配。用自有签名时，选择签名文件，填写别名和两个密码。首次打包请勾选「允许 Gradle 联网下载依赖」。
    - **iOS** 选择描述文件，确认它与 Bundle ID、证书和应用能力匹配。工具会自动识别分发方式。
5. 在「打包类型」中选择「正式包」（默认）或「自定义调试基座」，点击「开始打包」或「生成调试基座」。成功后点「查看 APK」或「查看 IPA」即可定位文件。

**正式包在哪？** 用 `npm start` 启动时默认放在仓库的 `output/`。用安装版时默认放在系统下载目录的 `Tao PackX` 文件夹。手动选过输出目录后，以界面显示的路径为准。

**哪些设置会保留？** 桌面版自动记住上次选择的项目和平台，按项目目录、AppID 和项目类型保存包名、签名方式、证书路径、别名、联网选项、图标、输出目录、Bundle ID 和描述文件路径。风险打包每次都要重新勾选。

AppKey 和签名密码默认只用于本次打包。个人电脑可分别勾选「使用系统加密记住」，加密后保存在当前用户的应用数据目录。AppKey 按项目和平台区分，两个密码还会区分签名文件和别名。Linux 需要 GNOME Keyring 或 KDE Wallet。取消勾选会删除当前对应的保存记录。共用系统账号时请勿勾选。

## 生成自定义调试基座

桌面版选择「自定义调试基座」后，输出目录固定为目标项目的 `unpackage/debug/`。命令行在原打包命令后加 `--debug-base` 即可。首次构建 Android 基座请允许 Gradle 联网下载调试依赖。

```powershell
node packx.mjs "D:\App\我的项目" --debug-base --online
```

普通 uni-app 仍需匹配的离线 SDK 和 AppKey。Android 的签名选择与打包类型相互独立，单选测试签名不会启用调试。iOS 需要 Mac 和可直接安装到目标设备的签名，Safari 调试请用开发证书。App Store 描述文件不能用于基座。

| 目标                    | 基座文件名                |
| ----------------------- | ------------------------- |
| 普通 uni-app Android    | `android_debug.apk`       |
| uni-app x Vapor Android | `android_debug_vapor.apk` |
| iOS 真机                | `iOS_debug.ipa`           |

每次成功生成都会覆盖项目中同名的基座，忽略 `TAO_PACKX_OUTPUT`，不改动正式包的输出设置。失败后可能留有旧基座，请核对本次日志。风险打包跳过的插件在基座中也不可用。

在 HBuilderX 中打开同一个项目，进入「运行 → 运行到手机或模拟器」，选择对应平台的「自定义基座 → 本地基座」。检查控制台日志，修改页面并保存，确认设备刷新。更换 SDK、增删原生模块或修改原生插件后请重新生成基座。**调试基座仅供开发使用，请勿发布。** 上线前切回「正式包」重新构建。

参阅 [HBuilderX 真机运行](https://uniapp.dcloud.net.cn/tutorial/run/run-app)、[普通 Android](https://nativesupport.dcloud.net.cn/AppDocs/usesdk/android)、[普通 iOS](https://nativesupport.dcloud.net.cn/AppDocs/usesdk/ios)、[Vapor Android](https://doc.dcloud.net.cn/uni-app-x/native/debug/android.html) 和 [Vapor iOS](https://doc.dcloud.net.cn/uni-app-x/native/debug/ios.html) 的离线配置说明。

## 用命令行打包

以下命令也在 Tao PackX 仓库根目录运行。只用命令行时先执行一次 `npm ci --omit=dev`，已执行过 `npm ci` 可跳过。把示例路径换成自己的路径。

Tao PackX 会在 Windows 常用安装目录和 PATH、Mac 的应用程序目录查找 HBuilder V 和 HBuilderX。安装了多份时，在「环境设置」选择要用的目录。命令行可用 PowerShell 设置 `$env:HBUILDER_PATH = 'D:\HBuilderX'`，Mac 可用 `export HBUILDER_PATH=/Applications/HBuilderX.app`。旧变量 `HBUILDERV_PATH` 仍兼容。若 CLI 提示正在运行的 HBuilderX 与所选目录不符，请保存工作并退出另一版本再重试。

### 开发工具升级与 SDK 匹配

- **Vapor** 根据 HBuilderX 的完整版本号或 HBuilder V 内置的 HBuilderX 版本选择 SDK。在安装工具链或打包时，先查本地缓存。5.38 Alpha（`5.38.2026112503-alpha`）和 5.39 正式版（`5.39.2026120809`）内置官方地址和 SHA-256 校验值。其他版本从 DCloud [Android](https://doc.dcloud.net.cn/uni-app-x/native/download/android.html) 或 [iOS](https://doc.dcloud.net.cn/uni-app-x/native/download/ios.html) 下载页查找对应版本的蒸汽模式直链，首次下载后记录 SHA-256 用于后续缓存校验。
- **缓存** 新版 SDK 保存在工作目录的 `.local/vapor-sdk/<平台>/<完整版本>/`，已安装的 5.38 旧目录仍可直接使用。升级后首次下载需要联网，`--online` 只控制 Gradle 依赖下载。导出时检查资源编译器版本、AppID 和更新时间。官网缺少精确匹配的直链、CLI 不支持目标平台或原生工程不兼容时会停止，不跨版本混用。
- **普通 uni-app** 仍需手动下载传统离线 SDK。桌面端按平台和完整版本记住所选路径。默认目录为 `.local/uniapp-sdk/android/<完整版本>/` 和 `.local/uniapp-sdk/ios/<完整版本>/SDK/`。切换版本后选择相应的传统 SDK 即可。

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

命令行默认把仓库根目录作为工作目录，正式包放在工作目录的 `output/`。要换工作目录，在安装工具链前设置 `TAO_PACKX_HOME`，打包时保持相同的值。只想换成品位置，设置 `TAO_PACKX_OUTPUT` 即可。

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

选择普通 uni-app 项目或切换平台后，工具会自动预检，无需先安装 SDK 或填写 AppKey。打开「管理插件」，先处理列表顶部的原生插件问题，再查看加密 UTS 提醒。其余本地插件和已声明的官方模块可以展开查看。

| 检测结果             | 处理方法                                                                                                                                                                                              |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 缺少原生插件离线包   | 点击插件旁的「插件市场」。免费插件可在详情页选择「下载 for 离线打包」。付费插件需向作者确认能否另行提供授权离线包。解压后点「导入离线包」，选择同时含 `package.json` 和 `android/` 或 `ios/` 的目录。 |
| 离线包配置错误       | 按提示核对插件 ID、平台、原生库和注册信息。修正项目文件后点「重新检测」。如需更换已导入的包，先「移除副本」再导入。                                                                                   |
| 加密 UTS 插件        | 若本次打包会用到该插件，点「插件市场」查看是否提供源码授权版。通过 HBuilderX 将授权源码导入 `uni_modules/<插件名>/` 后点「重新检测」。普通授权版仅支持传统云打包。                                    |
| 无法取得离线包或源码 | 在「环境设置」中选择 HBuilderX，点击「管理插件 → 用 HBuilderX 打开项目」。在「发行 → 原生 App-云打包」中核对账号、授权、签名和费用后手动提交。Tao PackX 只打开项目，不自动上传或提交。                |

「云端插件」表示项目配置的插件来源，免费插件也可能标记为云端。预检在本地完成，只有点击「插件市场」才会通过浏览器按插件 ID 打开 DCloud 详情页。云端购买记录不能代替离线包。参阅 [DCloud 原生插件说明](https://uniapp.dcloud.net.cn/plugin/native-plugin.html) 和 [UTS 插件授权说明](https://uniapp.dcloud.net.cn/plugin/publish.html)。

加密 UTS 提醒不会直接阻止本地打包。HBuilderX 导出资源后，工具会检查实际参与打包的插件。若缺少 `index.kt` 或 `index.swift` 等原生入口，且所有插件问题都可跳过，桌面端会列出缺失项，默认选中「取消打包」。选择「风险打包并继续」可沿用本次导出的资源，无需重新导出。已勾选风险打包时不会重复询问。

**风险包**。临时验证其他页面时，可在「管理插件」勾选「风险打包」，或在命令行加 `--allow-missing-plugins`。桌面端只在允许跳过时显示该选项，默认关闭，仅对本次打包生效。工具只会跳过缺少离线库的第三方插件和缺少原生入口的 UTS 插件。插件包注册错误、官方模块不兼容、SDK 缺失等问题仍会停止打包。风险包文件名带 `-risk`，日志会列出被跳过的插件。

风险包不保证只有对应功能不可用。业务代码调用缺失插件时通常会失败，但插件初始化、页面启动代码或全局混入也可能报错、导致页面退出或应用启动失败。它适合排查布局和其他不依赖插件的功能，不能作为完整验收包。

导入只复制当前平台目录和 `package.json` 到工作目录的 `.local/plugins/`，保留项目源码。副本按项目路径、AppID、平台和插件 ID 隔离，优先于项目的 `nativeplugins/<插件名>/`。移除只将工作目录中的副本移至回收站，项目内插件恢复生效。请自行核对插件授权对应的包名、Bundle ID 和签名，预检无法验证授权或真机行为。

Android 离线插件在 `package.json` 的 `_dp_nativeplugin.android.parameters` 中声明 `placeholder` 时，工具会将项目 `manifest.json` 中对应的插件参数传给 Gradle。例如，`lemonjk-FileSelect` 的 `appid_android` 应填写当前 Android 包名，打包时会自动写入 `LEMONJK_APPID` 占位符。

命令行可以单独预检，不导出资源、不构建。指定与桌面端相同的 `TAO_PACKX_HOME` 可复用导入的副本。存在阻断项、加密 UTS 提醒或检查失败时退出码为 1，避免把可能缺少原生实现的项目误当成完整可交付包。

```sh
node packx.mjs /path/to/project --check-plugins --platform android
node packx.mjs /path/to/project --check-plugins --platform ios
```

## 开发和排查

- 普通 uni-app Android 启动时提示「未配置appkey或配置错误」，请将打包日志中的 AppID、包名和签名证书 SHA1 与 [DCloud AppKey 申请信息](https://nativesupport.dcloud.net.cn/AppDocs/usesdk/appkey.html) 逐项核对。APK 校验只能确认写入了所填的 AppKey，无法验证后台绑定关系。切换签名后，Android 通常不允许直接覆盖安装同包名的应用，卸载前请先备份数据。
- 普通 uni-app Android 使用 `useLegacyPackaging = true`，安装时解压 Weex 原生库。旧包启动白屏时，请用更新后的工具重新打包。风险包仍需检查启动时是否调用了缺失的插件。
- Android 打包提示找不到 `lib/jvm.cfg` 时，在「环境设置」点击「安装工具链」或「检查工具链」，也可运行 `node setup.mjs`。工具会校验缓存的安装包，重新解压缺少关键文件的 JDK 或 Gradle，无需删除整个 `.local/`。
- 桌面端提示「工作目录不可写」时，可在「环境设置」中更换工作目录，或为当前用户授予该目录的修改权限。更换目录后可能需要重新安装工具链。Windows 用户也可退出 Tao PackX，右键点击应用图标，选择「以管理员身份运行」后重试。
- 工作目录的 `.local/` 保存工具链、缓存、测试密钥和构建记录。Android 签名报告在 `.local/build/<包名>/<test 或 signed>/signature.log`，iOS 工程和归档在 `.local/build/ios/<Bundle ID>/`。这些文件可能含密钥和第三方配置，请勿公开。
- 执行 `npm ci` 后可运行 `npm test` 和 `npm run format:check`。桌面测试需要图形界面。打包成功后仍需在目标设备上验证启动、权限和第三方服务。
- 构建 Tao PackX 桌面应用时，Windows 运行 `npm run dist:win` 生成安装程序，接着运行 `npm run dist:mac:zip` 可用本次资源生成 Mac ZIP。Mac 上运行 `npm run dist:mac` 生成 DMG。桌面应用构建结果在 `dist/`。

普通 uni-app 由 HBuilderX 导出 App 资源，参阅 [HBuilderX CLI 发布 App 资源](https://hx.dcloud.net.cn/cli/publish-app-appResource)。Vapor 可参阅 [HBuilder V 资源导出](https://doc.dcloud.net.cn/hbuilderv/cli/publish-app-appResource.html)、[Android 原生集成](https://doc.dcloud.net.cn/uni-app-x/native/use/android.html) 和 [iOS 原生集成](https://doc.dcloud.net.cn/uni-app-x/native/use/ios.html)。

### 发布桌面版到 GitHub

确认仓库已启用 GitHub Actions，且待发布的提交包含 [发布工作流](.github/workflows/release.yml)。标签格式为 `v主版本.次版本.修订号`，去掉 `v` 后必须与 `package.json` 的 `version` 一致。例如，当前提交的版本为 `1.1.0` 时，执行以下命令：

```sh
git tag v1.1.0
git push origin v1.1.0
```

在 [Actions](https://github.com/hujinchen/tao-packx/actions/workflows/release.yml) 查看进度。GitHub 分别在 Windows 和 macOS 上从标签对应的源码构建，三个安装包齐全后自动创建 Release。发布时去掉文件名中的版本号，让上方下载链接始终指向最新版。本地 `dist/` 不会上传。 每个发行版的下载表都指向该版本的安装包，Assets 中也会标明系统、芯片和文件类型。

后续发版先用 `npm version patch --no-git-tag-version` 同步更新 `package.json` 和 `package-lock.json` 的补丁版本，提交后再创建并推送对应的新标签。普通分支推送不会触发发布。

## 项目类型和环境依赖

| 项目                    | 导出工具                | 需要用户准备的额外材料                                                                   | Tao PackX 自动准备                                      |
| ----------------------- | ----------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| uni-app x Vapor Android | HBuilder V 或 HBuilderX | Android 签名或测试签名                                                                   | JDK 21、Gradle 9.2.1、Android SDK 36、Vapor Android SDK |
| uni-app x Vapor iOS     | HBuilder V 或 HBuilderX | Mac、Xcode 26+、证书、描述文件                                                           | Vapor iOS SDK                                           |
| 普通 uni-app Android    | HBuilderX               | 对应版本的 DCloud Android 离线 SDK、DCloud AppKey、签名                                  | JDK 21、Gradle 8.14.3、Android SDK 36                   |
| 普通 uni-app iOS        | HBuilderX               | Mac、Xcode 26+、CocoaPods、对应版本的 DCloud iOS 离线 SDK、DCloud AppKey、证书、描述文件 | 工具只校验 SDK、Xcode 和 CocoaPods，不下载传统 SDK      |

普通 uni-app 的 Android 和 iOS 离线 SDK 需要用户从 [DCloud Android 离线 SDK 下载页](https://nativesupport.dcloud.net.cn/AppDocs/download/android.html) 和 [DCloud iOS 离线 SDK 下载页](https://nativesupport.dcloud.net.cn/AppDocs/download/ios.html) 下载并解压。Android 在 Tao PackX 中选择含 `SDK/libs` 的目录。iOS 选择同时含 `HBuilder-Hello`、`SDK` 和 `uniapp.podspec` 的目录，官方压缩包通常是解压目录下的 `SDK` 子目录。5.38 Alpha 对应版本是 `5.38.2026112503-alpha`，官方页面当前通过百度网盘或和彩云提供下载，可能需要登录或提取码，因此 Tao PackX 不代替用户下载、购买或授权。

Android Studio 是可选工具，不是 Tao PackX 的必需依赖。Android 构建由 Tao PackX 管理的 JDK、Gradle 和 Android SDK 完成。源码运行需要 Node.js 22.13 及以上，安装版已包含运行引擎。普通 uni-app 仍需要 HBuilderX 负责资源导出，不能只安装 Tao PackX 就打包。

普通 uni-app 命令行示例：

```powershell
node setup.mjs --project-type uni-app --sdk "D:\DCloud\Android-SDK"
node packx.mjs "D:\App\demo" --sdk "D:\DCloud\Android-SDK" --appkey "你的 DCloud AppKey" --online
```

普通 uni-app iOS 需要在 Mac 上执行，并把 `--sdk` 换成 iOS 离线 SDK 的 `SDK` 子目录。环境检查命令为 `node setup.mjs --platform ios --project-type uni-app --sdk "/path/to/iOS-SDK-root/SDK"`。命令行不会记住 AppKey。

使用第三方原生插件时，请按上文「普通 uni-app 插件预检和离线包管理」准备已授权的插件。Tao PackX 不代为登录、购买或下载私有插件。
