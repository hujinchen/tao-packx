# Tao PackX · tao-packx

为 uni-app x 5.38 Vapor 字节码项目生成 Android Release APK 或 iOS IPA。Android 支持 Windows 和 macOS；iOS 需要 macOS、完整 Xcode 和有效的苹果签名资料。通过 HBuilder V 导出资源，使用匹配的 DCloud 原生 SDK 在本机构建，不调用云打包。

仓库源码已接入 iOS；下文现有 `1.1.0` 安装包是此前的 Android 版本，需要从当前源码重新构建桌面版才能使用 iOS 入口。

## 从旧版升级

新版使用独立的应用标识和设置目录。首次运行请在环境设置中重新选择原工作目录（包含 `.local` 的目录），以复用工具链和测试密钥。覆盖安装旧 APK 时，请手动填写原包名并沿用原签名。命令行脚本请改用 `packx.mjs` 和 `TAO_PACKX_` 前缀的环境变量。

## 桌面版安装

在 `dist` 下按系统选择安装包。桌面版自带 Node 运行时，仍需自行安装 [HBuilder V](https://www.dcloud.io/hbuilderv.html) **5.38.2026112503-alpha** 和项目自身依赖。

| 系统                  | 文件                           | 安装方式                                                |
| --------------------- | ------------------------------ | ------------------------------------------------------- |
| Windows 10、11 x64    | `TaoPackX-1.1.0-win-x64.exe`   | 双击运行安装向导                                        |
| macOS 13+，Intel      | `TaoPackX-1.1.0-mac-x64.zip`   | 用系统归档实用工具解压，拖动 Tao PackX.app 到“应用程序” |
| macOS 13+，Apple 芯片 | `TaoPackX-1.1.0-mac-arm64.zip` | 同上                                                    |

当前为内部测试包，Windows 未配置发布者签名，Mac 未用 Developer ID 签名和公证，系统可能拦截启动。可用同目录下的 `SHA256SUMS.txt` 核对文件。Windows 11 已使用 1.1.0 桌面构建产物中的引擎完成 APK 构建。Windows 10 未实机测试。两种 Mac 包已检查架构、执行权限、链接、资源和压缩包完整性，尚未实机运行。

### 首次打包

1. 打开右上角“环境设置”。Windows 选择 HBuilder V 安装目录，Mac 选择整个 `.app`。默认查找 `D:\HBuilderV-Alpha` 或 `/Applications/HBuilderV-Alpha.app`。可用 `HBUILDERV_PATH` 设置初始值。
2. **已有本工具的命令行环境时**，将工作目录选为包含 `.local` 的原工具根目录，例如 `D:\App\tao-packx`。这能复用 Gradle 缓存和旧的测试密钥。选到另一个空目录会生成新测试密钥，原 APK 可能无法覆盖安装。不要把工作目录选到应用安装目录或项目源码目录。
3. **新机器**可使用默认工作目录，点击“安装工具链”。首次下载约 900 MB，另需解压和 Gradle 缓存空间。工具链位于工作目录的 `.local`，Gradle 模板复制到 `.tao-packx-android`。Windows 默认工作目录在 `%APPDATA%\Tao PackX\workspace`，Mac 在 `~/Library/Application Support/Tao PackX/workspace`。
4. 选择项目目录，核对自动填写的 Android 包名，按需选择图标和输出目录。选择原 Tao Unix 示例项目时沿用快捷脚本的包名和图标。桌面版默认输出到用户下载目录的 `Tao PackX` 文件夹。
5. 选择测试签名或自有签名。自有签名需提供签名文件、密钥别名、证书库密码和密钥密码。应用会记录路径、包名、别名和联网选项，密码仅传给本次构建进程，重新打包需再次输入。
6. 第一次保持“允许 Gradle 联网下载依赖”勾选，点击“开始打包”。依赖齐全后可取消勾选。成功后点击“查看 APK”定位成品。构建时请勿同时用命令行打包同一项目。

## iOS 打包（Mac）

1. 安装完整 Xcode，首次打开完成许可和组件安装。在 Xcode → Settings → Components 中确认 iOS 平台支持可用；仅安装 Command Line Tools 不够。终端应使用正确的 `xcode-select` 开发者目录。
2. 在“钥匙串访问”导入苹果开发或分发证书，确保证书下包含私钥。从 Apple Developer 下载有效的 `.mobileprovision` 描述文件，Bundle ID、证书、能力和设备必须与应用匹配。工具不会创建或更新苹果账号、证书和描述文件。
3. 在“打包配置”右上角切换到 iOS，在“环境设置”中选择匹配的 HBuilder V 并安装工具链。首次下载约 742 MB 的 iOS Vapor SDK，校验 SHA-256 后存到工作目录 `.local/ios-sdk`，不需要 Android 工具链。
4. 选择项目，填写 Bundle ID、描述文件和输出目录，可选 PNG/JPEG 图标，点击“开始打包”。工具导出本次 iOS 资源，再编译原生模块、归档、签名导出 IPA，最后检查签名和应用资源。成功后点击“查看 IPA”。钥匙串首次使用私钥时可能需要系统授权。

分发方式从描述文件自动识别：开发包为 `debugging`，Ad Hoc 为 `release-testing`，企业内部分发为 `enterprise`，App Store 为 `app-store-connect`。开发包和 Ad Hoc 包只能安装到描述文件登记的设备；App Store 包需通过 App Store Connect / TestFlight / App Store 分发。iOS 没有工具自动生成的 Android 式测试签名。

命令行使用方式：

```sh
node setup.mjs --platform ios
node packx.mjs /path/to/project --platform ios \
  --bundle com.example.demo \
  --profile /path/to/app.mobileprovision \
  --icon static/icon.png
```

省略 `--bundle` 时读取项目 `app-ios.distribute.bundleId`（或 `bundleid`）；项目未配置时必须手动填写。`--profile` 必填。输出示例为 `output/com.example.demo-10000-release-testing.ipa`；桌面版与 Android 共用输出目录设置，也可用 `TAO_PACKX_OUTPUT` 指定。`--package`、`--online` 和 `--sign` 仅适用于 Android。同标识、版本和分发方式的成功构建会覆盖同名 IPA，失败保留上次成品。

当前支持基础模块，以及 SDK 自带源码和依赖的网络、图片选择与预览、视频、音频、相机、文件、WebView、Canvas 等模块；按导出 manifest 选择 Swift 源码和链接库。UTS 插件从本次导出的 `uni_modules/<插件>/utssdk/app-ios` 读取，编译 `src`，接入自带的 Frameworks、Libs、Resources、系统 frameworks、最低 iOS 版本和注册配置。插件之间根据 Swift import 建立依赖。

项目根目录、`nativeResources/ios` 和插件的 `Info.plist`、`UTS.entitlements`、`PrivacyInfo.xcprivacy` 会合并；项目及插件的 `Resources` 会复制到主应用。能力、隐私用途说明和第三方配置由项目提供。支付、地图/定位、登录、分享、推送、广告、认证等需要账号或专用原生配置的模块，以及依赖 CocoaPods 的插件尚未适配，会报错停止。付费加密 UTS 插件、App Extension 和自定义原生工程不在当前支持范围。

构建目录为 `.local/build/ios/<Bundle ID>`，包含生成的 Xcode 工程、原生配置、归档和中间产物，可能含第三方配置及本机路径，请勿公开。工具会将选择的描述文件复制到 macOS 的标准 Provisioning Profiles 目录供手动签名使用。打包同一项目请串行执行。

[官方 iOS 原生集成说明](https://doc.dcloud.net.cn/uni-app-x/native/use/ios.html) · [iOS SDK 下载](https://doc.dcloud.net.cn/uni-app-x/native/download/ios.html)

## 桌面版开发与构建

源码开发建议使用 Node.js 24 和 npm。安装后的桌面软件无需执行这些命令。

```sh
npm ci
npm start
npm test
```

- Windows 执行 `npm run dist:win` 生成 NSIS 安装程序。随后执行 `npm run dist:mac:zip`，使用刚生成的跨平台应用资源和校验过的两份官方 Electron Mac 运行时生成 ZIP。更新代码后必须先重新生成 Windows 资源。此路径要求应用运行依赖为纯 JavaScript。
- macOS 也可直接运行 `npm run dist:mac` 构建 x64、arm64 两份 DMG。公开分发前需在对应平台配置代码签名、Mac 公证并实机验证。APK 签名与桌面软件的发布者签名独立。
- `npm test` 自动运行 `tests/**/*.test.mjs`、`scripts/*.test.mjs` 和 `scripts/*.test.cjs`。其中桌面测试需要图形界面，在独立临时目录中运行，无需真实签名文件或 Android SDK。

## 命令行使用

双击 [pack-tao-unix.cmd](./pack-tao-unix.cmd)，成功后打开 `output`。也可以在工具目录执行以下命令。

```powershell
node packx.mjs ..\tao-unix --package dev.taopackx.taounix --icon static/image/tao-logo.png
```

生成 `output/dev.taopackx.taounix-10000-test.apk`。使用项目原有名称、版本、AppID 和 ABI，包名为独立测试包名。默认采用本机 Android 测试密钥签署 Release 版本，供内部安装验证。保留 `.local/android-user/debug.keystore` 才能用同一个签名覆盖安装。

同包名、版本码、签名模式的成功构建会覆盖同名 APK。失败会保留上次产物，以控制台的成功提示为准。请串行打包，避免同时写入同一项目的导出目录和 Gradle 缓存。

## 换项目

```powershell
node packx.mjs "D:\App\我的项目" --online
node packx.mjs "D:\App\我的项目" --package com.example.demo
```

- 项目目录应有 `manifest.json` 和已安装的项目依赖。工具通过无头 CLI 导入项目并重新导出，HBuilder V 会更新项目的 `unpackage` 产物。工具不改源码。
- `--package` 可覆盖项目的 `app-android.distribute.packagename` 或 `packageName`。未配置时，桌面端和 CLI 会按 AppID 生成 `dev.taopackx.app...` 测试包名，Tao Unix 使用与快捷脚本一致的测试包名。正式发布和使用第三方 SDK 时，请核对包名及签名是否与服务商后台一致。覆盖安装还要求签名匹配、版本码合适。
- `--icon` 可选，路径相对项目根目录或使用绝对路径。支持 PNG、JPEG，省略时使用 Android 默认图标。未自动转换各密度图标或启动图。
- 默认向 Gradle 传入 `--offline`。首次使用或增加原生依赖时，用 `--online` 下载缺少的依赖。此选项仍在本机生成 APK。HBuilder V 自身的联网行为不受 Gradle 参数控制。
- `--sign` 使用自有签名。通过当前进程的环境变量提供 `TAO_PACKX_STORE`（证书库路径）、`TAO_PACKX_ALIAS`、`TAO_PACKX_STORE_PASSWORD`、`TAO_PACKX_KEY_PASSWORD`。缺项即停止。请在可信环境中运行，不把密码写入仓库或命令行。输出文件名以 `-signed.apk` 结尾。

## 命令行环境准备

需要 Node.js 22.13+、系统自带的 curl 和 tar，以及前述版本的 HBuilder V。源码命令行首次使用需先执行 `npm ci --omit=dev` 安装解析 JSONC、XML、AAR 所用的运行依赖。桌面安装包已包含这些依赖。可用 `TAO_PACKX_HOME` 指定工作目录，`TAO_PACKX_OUTPUT` 指定 APK 输出目录。Mac 使用相同的 Node 命令，项目路径改为本机路径。

1. 运行 `node setup.mjs`，按系统和处理器选择 JDK、Build Tools 和 Platform Tools，联网下载并按固定 SHA-256 校验工具包，保存在 `.local`。不写系统环境变量。若校验失败，请核对下载文件和官方版本。
2. 用 `--online` 构建一次，缓存 Google Maven、Maven Central、JitPack 依赖。之后可以直接运行默认命令。
3. 在有图形界面的环境中运行 `npm test`，检查原生集成、包名、APK 校验规则和桌面功能。

工具链使用 JDK 21 运行 Gradle 9.2.1、AGP 9.0.1 和 DCloud 自动注册插件，Java 编译目标为 17。Android 默认最低 API 23，目标 API 36。升级 HBuilder V 时，需要同时核对原生 SDK、Gradle 插件和模块依赖。安装包、缓存和密钥均不应提交到版本库。

## Android 原生集成

桌面端与 CLI 共用同一套流程。选择已安装依赖的 uni-app x 5.38 Android Vapor 字节码项目即可构建，无需修改 Android 模板。仅打包可信项目和插件，构建会加载插件指定的 Maven 仓库、依赖、Gradle 插件和原生代码。首次添加依赖请允许联网。

- 从本次 HBuilder V 导出的 `unpackage/resources/app-android/uni_modules/<插件>/utssdk/app-android` 识别插件。每个插件生成独立 Android Library，编译 `src` 中的 Kotlin、Java，接入 DCloud KSP 自动注册。插件之间使用各插件 `package.json` 中的 `uni_modules.dependencies` 和导出源码的 import 建立依赖。
- 自动读取 `config.json` 的 `dependencies`、`project.repositories`、`project.plugins`、`project.dependencies`、`minSdkVersion`、`abis`、`hooksClass`、`components` 和 `utsMethodRegister`。支持 Maven 坐标字符串、带简单 implementation 或 api 声明的 source 对象、HTTPS 仓库 URL 和常规 Maven 仓库声明。复杂 Gradle 脚本、带排除闭包的 source、私有仓库认证及需额外配置文件的构建插件不保证可直接使用。
- 递归导入 `libs` 和 `jniLibs` 下的 AAR、JAR、`<ABI>/*.so`。内容相同的 AAR/JAR 只引入一次。最低 API 取 23、项目及插件声明的最大值。ABI 取项目、插件声明和本地 SO 支持架构的交集，包括本地 AAR 内的 JNI。无交集会报错。检查日志中的最终 ABI 和 minSdk，避免遗漏目标设备。
- Android 清单合并器按项目根目录 `AndroidManifest.xml`、应用模板、插件与依赖库的优先级合并。支持项目和插件的 permissions、插件清单的 package 转 namespace、项目清单的 tools:node 和 tools:replace。自动接入插件的 res、assets 和项目 `nativeResources/android/` 下的 res、assets、libs、jniLibs、manifestPlaceholders.json。清单和资源存在冲突时按 Gradle 日志调整项目或插件配置。
- 每次构建的实际配置写入 `.local/build/<包名>/<test 或 signed>/native/native.json`，可能含第三方 AppID、API Key 和本机路径，请勿公开。移除插件重新导出后，旧模块不会进入新 APK。

### DCloud 官方模块

按导出 manifest 的 `app-android.distribute.modules` 装配 SDK 和传递依赖。详见 [模块映射](./modules.mjs) 和 [Gradle 模板](./android/app/build.gradle)。支持图片、视频、音频、扫码、相机、WebView、富文本、文件、网络、Cronet、蓝牙、传感器、日历、定位、地图、支付、登录、分享、基础推送等。

| 服务           | 项目配置                                                                                                                                                          |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 定位和地图     | `uni-location.system` 使用系统定位。腾讯服务填写 `uni-location.tencent.key` 或 `uni-map.tencent.key`，共用 TencentMapSDK 元数据                                   |
| 支付           | `uni-payment.alipay` 或 `uni-payment.wxpay.appid`                                                                                                                 |
| 微信登录和分享 | `uni-oauth.weixin.appid`、`uni-share.weixin.appid`，同一应用的微信 appid 应一致                                                                                   |
| 国内基础推送   | 开启 `uni-push`，在 `nativeResources/android/manifestPlaceholders.json` 提供 `PUSH_APPID`。可用字符串 `dcloud_unipush_auto_notification` 控制自动通知，默认 false |

第三方服务的账号、密钥与签名绑定仍需由开发者提供。暂未适配厂商推送、FCM、广告、一键登录、实人认证和需要云端解密的插件。未提供对应 AAR 的模块会列出缺失文件并停止。此节描述 Android 模块；iOS 支持范围见上方说明。

## 验证

- 交付前检查 KSP 方法注册入口、apksigner、zipalign、aapt2 启动信息及 aapt 文件清单。签名报告在 `.local/build/<包名>/<test 或 signed>/signature.log`。Android v1 签名对 META-INF 元数据的提示会合并显示，请确认 v2 验证通过。
- 默认移除第三方库可能隐式添加的 READ_PHONE_STATE。项目、插件清单、权限列表或本地 AAR 显式声明时保留，项目仍可用 tools:node 移除。没有 NDK 时 Gradle 可能原样保留预编译 SO 的符号。个推 SDK 可能产生 D8 栈映射警告。
- Windows 以含两个 UTS 插件的示例项目完成跨盘构建，检查了 DEX、注册表、本地库、权限、资源、占位符、ABI 及移除插件后的重新打包。微信、腾讯地图、支付宝、个推使用测试配置验证构建，未验证真实账号调用。
- APK 静态检查不涵盖真机启动、模块行为和商店审核。发布前请核对包名、签名、权限、隐私和目标设备表现。

[资源导出命令](https://doc.dcloud.net.cn/hbuilderv/cli/publish-app-appResource.html) · [Vapor SDK 下载](https://doc.dcloud.net.cn/uni-app-x/native/download/android.html) · [原生集成指南](https://doc.dcloud.net.cn/uni-app-x/native/use/android.html) · [UTS 插件集成](https://doc.dcloud.net.cn/uni-app-x/native/use/androiduts.html) · [官方模块依赖](https://doc.dcloud.net.cn/uni-app-x/native/modules/android/others.html) · [Android 原生资源](https://uniapp.dcloud.net.cn/tutorial/app-nativeresource-android.html)
