# 桌面版与环境配置

[下载桌面版](../README.md#下载桌面版) · [Android](android.md) · [iOS](ios.md) · [常见问题](faq.md)

安装桌面版后直接打开 Tao PackX，用现有项目就能试。打包时，工具会调用 HBuilder V 或 HBuilderX 导出资源，再调用 Gradle 或 Xcode 完成编译和签名。整个过程都能在桌面端查看进度，无需手动复制资源或打开原生工程。

## 第一次打包 Vapor Android 项目

如果你已经能在 HBuilder V 或 HBuilderX 中运行一个 uni-app x Vapor 项目，可以先用测试签名生成 APK。Windows x64 和 Mac 都可以，不需要安装 Android Studio。

1. **选项目。** 在「打包配置」选 Android，打开包含 `manifest.json` 的项目目录。确认项目类型显示为 uni-app x Vapor，核对自动填入的包名。
2. **装工具链。** 打开「环境设置」，确认开发工具路径，点击「安装工具链」。首次安装约需下载 900 MB。已有可用工具链时可以跳过这一步。
3. **生成 APK。** 保留「正式包」和「测试签名」，勾选「允许 Gradle 联网下载依赖」，点击「开始打包」。看到「打包完成」后，点「查看 APK」定位文件。

这里的「正式包」表示生成独立安装包。测试签名适合试装，发布应用请使用自己的签名。要在 HBuilderX 里边改边看，请选[自定义调试基座](#生成自定义调试基座)。

**用的是普通 uni-app？** 选好项目后，先点「管理插件」查看[预检结果](plugins.md)。这一步无需 SDK 和 AppKey。实际打包前请准备[对应版本的传统离线 SDK](#项目类型和环境依赖) 和 DCloud AppKey，Android 测试签名也要与 AppKey 匹配。

## 打包前准备

1. Vapor 项目可用 [HBuilder V](https://www.dcloud.io/hbuilderv.html) 或 HBuilderX，普通 uni-app 项目使用 HBuilderX。已有 HBuilderX 5.39 正式版可直接选择，无需另装 5.38 Alpha。
2. 给要打包的项目装好依赖，确认项目根目录里有 `manifest.json`。
3. 按目标平台准备环境，只需安装对应平台的工具链。下表中的 iOS 下载量适用于 Vapor。

| 想生成的文件 | 可以用的电脑                            | 还需要准备什么                                                                                                                                 |
| ------------ | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Android APK  | Windows x64 或 Mac（Intel、Apple 芯片） | 普通 uni-app 的测试签名也要与 AppKey 匹配。首次安装工具链约下载 900 MB                                                                         |
| iOS IPA      | Mac                                     | 打开完整的 Xcode 完成首次配置，安装 iOS 平台组件。钥匙串中要有带私钥的证书，还要准备匹配的 `.mobileprovision` 描述文件。首次下载 SDK 约 742 MB |

## 用桌面版打包

1. 在「打包配置」右上角选 Android 或 iOS。
2. 选择项目根目录，核对自动填入的包名或 Bundle ID、[应用图标](#图标目录和文件名)和输出目录。普通 uni-app 会自动预检插件，点击「管理插件」查看待处理项和提醒。
3. 打开「环境设置」，按项目类型选择 HBuilder V 或 HBuilderX 安装目录，Mac 选择整个 `.app`。工作目录可用默认值。普通 uni-app 本地打包还要选择对应的传统离线 SDK 并填写 DCloud AppKey。按界面提示安装工具链。
4. 按所选平台配置签名。
    - **Android** 普通 uni-app 需使用与 DCloud AppKey 绑定的签名，测试签名也要匹配。用自有签名时，选择签名文件，填写别名和两个密码。首次打包请勾选「允许 Gradle 联网下载依赖」。
    - **iOS** 选择描述文件，确认它与 Bundle ID、证书和应用能力匹配。工具会自动识别分发方式。
5. 在「打包类型」中选择「正式包」（默认）或「自定义调试基座」，点击「开始打包」或「生成调试基座」。成功后点「查看 APK」或「查看 IPA」即可定位文件。

**正式包在哪？** 用 `npm start` 启动时默认放在仓库的 `output/`。用安装版时默认放在系统下载目录的 `Tao PackX` 文件夹。手动选过输出目录后，以界面显示的路径为准。

## 下次打包还要重新配置吗？

同一个项目只改了业务代码，开发工具和签名都没变时，打开 Tao PackX，确认项目、平台和打包类型，补齐未保存的凭据，就能再次打包。工具会重新导出当前代码，不用手动替换上次的资源。

切换项目时，桌面版按项目目录、AppID 和项目类型恢复包名、签名方式、证书路径、别名、联网选项、输出目录、Bundle ID 和描述文件路径。手动选择的图标按项目和平台分别记住。风险打包每次都要重新勾选。

AppKey 和签名密码默认只用于本次打包。个人电脑可分别勾选「记住此项目的 AppKey」和「记住此签名的两个密码」，凭据经系统加密后保存在当前用户的应用数据目录。AppKey 按项目和平台区分，两个密码还会区分签名文件和别名。取消勾选会删除当前对应的保存记录。共用系统账号时请勿勾选。

## 项目类型和环境依赖

| 项目                    | 导出工具                | 需要用户准备的额外材料                                                                   | Tao PackX 自动准备                                      |
| ----------------------- | ----------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| uni-app x Vapor Android | HBuilder V 或 HBuilderX | Android 签名或测试签名                                                                   | JDK 21、Gradle 9.2.1、Android SDK 36、Vapor Android SDK |
| uni-app x Vapor iOS     | HBuilder V 或 HBuilderX | Mac、Xcode 26+、证书、描述文件                                                           | Vapor iOS SDK                                           |
| 普通 uni-app Android    | HBuilderX               | 对应版本的 DCloud Android 离线 SDK、DCloud AppKey、签名                                  | JDK 21、Gradle 8.14.3、Android SDK 36                   |
| 普通 uni-app iOS        | HBuilderX               | Mac、Xcode 26+、CocoaPods、对应版本的 DCloud iOS 离线 SDK、DCloud AppKey、证书、描述文件 | 工具只校验 SDK、Xcode 和 CocoaPods，不下载传统 SDK      |

普通 uni-app 的 Android 和 iOS 离线 SDK 需要用户从 [DCloud Android 离线 SDK 下载页](https://nativesupport.dcloud.net.cn/AppDocs/download/android.html) 和 [DCloud iOS 离线 SDK 下载页](https://nativesupport.dcloud.net.cn/AppDocs/download/ios.html) 下载并解压。Android 在 Tao PackX 中选择含 `SDK/libs` 的目录。iOS 选择同时含 `HBuilder-Hello`、`SDK` 和 `uniapp.podspec` 的目录，官方压缩包通常是解压目录下的 `SDK` 子目录。5.38 Alpha 对应版本是 `5.38.2026112503-alpha`，下载可能需要登录或提取码，请按官方页面的指引操作。

安装版已包含运行引擎。需要[从源码启动桌面版](development.md#从源码启动)时，请准备 Node.js 22.13 或更高版本。

## 开发工具升级与 SDK 匹配

- **Vapor** 根据 HBuilderX 的完整版本号或 HBuilder V 内置的 HBuilderX 版本选择 SDK。在安装工具链或打包时，先查本地缓存。5.38 Alpha（`5.38.2026112503-alpha`）和 5.39 正式版（`5.39.2026120809`）内置官方地址和 SHA-256 校验值。其他版本从 DCloud [Android](https://doc.dcloud.net.cn/uni-app-x/native/download/android.html) 或 [iOS](https://doc.dcloud.net.cn/uni-app-x/native/download/ios.html) 下载页查找对应版本的蒸汽模式直链，首次下载后记录 SHA-256 用于后续缓存校验。
- **缓存** 新版 SDK 保存在工作目录的 `.local/vapor-sdk/<平台>/<完整版本>/`，已安装的 5.38 旧目录仍可直接使用。升级后首次下载需要联网，`--online` 只控制 Gradle 依赖下载。导出时检查资源编译器版本、AppID 和更新时间。官网缺少精确匹配的直链、CLI 不支持目标平台或原生工程不兼容时会停止，不跨版本混用。
- **普通 uni-app** 仍需手动下载传统离线 SDK。桌面端按平台和完整版本记住所选路径。默认目录为 `.local/uniapp-sdk/android/<完整版本>/` 和 `.local/uniapp-sdk/ios/<完整版本>/SDK/`。切换版本后选择相应的传统 SDK 即可。

## 命令行准备

以下命令在 Tao PackX 仓库根目录运行。只用命令行时先执行一次 `npm ci --omit=dev`，已执行过 `npm ci` 可跳过。把示例路径换成自己的路径。

Tao PackX 会在 Windows 常用安装目录和 PATH、Mac 的应用程序目录查找 HBuilder V 和 HBuilderX。安装了多份时，在「环境设置」选择要用的目录。命令行可用 PowerShell 设置 `$env:HBUILDER_PATH = 'D:\HBuilderX'`，Mac 可用 `export HBUILDER_PATH=/Applications/HBuilderX.app`。旧变量 `HBUILDERV_PATH` 仍兼容。若 CLI 提示正在运行的 HBuilderX 与所选目录不符，请保存工作并退出另一版本再重试。

- [Android APK 构建命令和签名](android.md)
- [iOS IPA 构建命令和描述文件](ios.md)
- [普通 uni-app 插件预检](plugins.md)

## 图标、目录和文件名

桌面版和命令行默认读取 `manifest.json` 中当前平台的图标。桌面版显示「使用项目图标」和缩略图，鼠标悬停可查看预览图路径。Android 优先预览 `xxxhdpi`，iOS 优先预览 `appstore`。

- Android 按屏幕密度使用各自的图标。没有可用图标时，APK 会内置 Android 默认图标。桌面入口使用项目名称，普通 uni-app 的默认启动加载动画与桌面共用图标。
- iOS 分别使用 App Store、iPhone 和 iPad 对应的图标，包括通知、设置和搜索图标。
- 打包时直接复用尺寸匹配的 PNG，其他图片按需转为对应尺寸的 PNG。缺少的尺寸由同平台的应用图标补齐。配置的文件缺失或格式不支持时，界面和日志会提示。未配置可用的应用图标时沿用默认图标。
- 点击「选择」或「更换」可指定一张 PNG 或 JPEG，当前平台的所有尺寸都会从这张图生成。点击「恢复项目图标」即可撤销覆盖。没有项目图标时可恢复默认图标。这些操作不会修改 `manifest.json`。

命令行可加 `--icon static/icon.png` 覆盖当前平台的图标。相对路径从**要打包的项目根目录**算起，也可以传绝对路径。

命令行默认把仓库根目录作为工作目录，正式包放在工作目录的 `output/`。要换工作目录，在安装工具链前设置 `TAO_PACKX_HOME`，打包时保持相同的值。只想换成品位置，设置 `TAO_PACKX_OUTPUT` 即可。

| 文件名示例                                   | 含义                                             |
| -------------------------------------------- | ------------------------------------------------ |
| `com.example.demo-10000-test.apk`            | Android 测试签名，自有签名的后缀为 `-signed.apk` |
| `com.example.demo-10000-release-testing.ipa` | iOS Ad Hoc 包，后缀由描述文件决定                |

中间的 `10000` 是示例版本码。打包成功会替换同名文件。**打包失败时，上次生成的文件可能还在**，请以本次日志里的「打包完成」为准。

## 生成自定义调试基座

桌面版选择「自定义调试基座」后，输出目录固定为目标项目的 `unpackage/debug/`。命令行在对应平台的打包命令后加 `--debug-base` 即可。首次构建 Android 基座请允许 Gradle 联网下载调试依赖。以下以 Vapor Android 项目为例。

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
