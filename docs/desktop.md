# 桌面版与环境配置

[下载桌面版](../README.md#下载桌面版) · [Android](android.md) · [iOS](ios.md) · [常见问题](faq.md)

安装桌面版后直接打开 Tao PackX，用现有项目就能试。打包时，工具会调用 HBuilder V 或 HBuilderX 导出资源，再调用 Gradle 或 Xcode 完成编译和签名。整个过程都能在桌面端查看进度，无需手动复制资源或打开原生工程。

## 第一次打包 Vapor Android 项目

如果你已经能在 HBuilder V 或 HBuilderX 中运行一个 uni-app x Vapor 项目，可以先用测试签名生成 APK。Windows x64 和 Mac 都可以，不需要安装 Android Studio。

1. **选项目。** 在「打包配置」选 Android，打开包含 `manifest.json` 的项目目录。核对自动填入的包名。若只显示 uni-app x，工具会在导出后确认是否为 Vapor 字节码。明确关闭 `uni-app-x.vapor` 或选择 `nativecode` 的项目无法打包。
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
2. 选择项目根目录，核对[应用图标](#图标目录和文件名)和输出目录。Android 还需核对包名。普通 uni-app 会自动预检插件，点击「管理插件」查看待处理项和提醒。
3. 打开「环境设置」，按项目类型选择 HBuilder V 或 HBuilderX 安装目录，Mac 选择整个 `.app`。工作目录可用默认值。普通 uni-app 本地打包还要选择对应的传统离线 SDK 并填写 DCloud AppKey。按界面提示安装工具链。
4. 按所选平台配置签名。
    - **Android** 普通 uni-app 需使用与 DCloud AppKey 绑定的签名，测试签名也要匹配。用自有签名时，选择签名文件，填写别名和两个密码。新应用可直接[生成自有签名](android.md#包名和签名)。首次打包请勾选「允许 Gradle 联网下载依赖」。
    - **iOS** 选择与证书和应用能力匹配的描述文件。固定的 Bundle ID 会自动填入并锁定。若与项目配置不同，界面会列出两个值，打包使用描述文件中的值。若要使用项目的 ID，请更换描述文件。
5. 选择「正式包」（默认）或「自定义调试基座」。可先点「打包前检查」核对配置，再点「开始打包」或「生成调试基座」。成功后点「查看 APK」或「查看 IPA」定位文件。进入原生构建后，还可以从结果区点「构建目录」查看[本次记录](faq.md#在哪里查看构建记录)。

自动下载工具链或 Vapor SDK 时，「构建进度」底部会显示当前文件名、已下载量和百分比。百分比按单个文件计算。服务器未提供文件大小时，只显示已下载量。

安装 Android 工具链时，Gradle 安装包优先从华为云下载。镜像连接超时、持续低速、下载失败或 SHA-256 校验不符时，依次尝试腾讯云和 Gradle 官方地址。所有来源都使用同一份官方校验值。此设置只影响 Gradle 安装包，项目依赖仍按各自的仓库配置下载。

**正式包在哪？** 用 `npm start` 启动时默认放在仓库的 `output/`。用安装版时默认放在系统下载目录的 `Tao PackX` 文件夹。手动选过输出目录后，以界面显示的路径为准。

## 打包结果与真机安装

成功后，右侧显示应用名、包名或 Bundle ID、版本号和版本码、架构、签名方式、文件名及大小。将鼠标停在文件名上可查看完整路径。风险包会列出本次跳过的插件。

右侧还会显示发布前检查结果。点击「查看 APK」或「查看 IPA」，同目录的 `.report.json` 是[本次构建报告](build-baseline.md)。出现「阻断」时仍可拿包做本地测试，请先处理日志列出的问题再准备上架。

Android 手机开启 USB 调试，连接电脑并在手机上允许调试。点击「安装到真机」会通过工作目录中的 adb 安装本次 APK，正式包和调试基座都可以安装。只有一台可用设备时直接安装，多台时按型号和设备编号选择。若手机弹出安装确认，请在手机上允许。更新同包名应用时请沿用原签名，工具不会自动卸载旧应用或强制降级。

检查或构建失败时，工具会在本机识别常见错误，例如依赖缺失、重复类、清单合并失败、签名错误或 iOS 描述文件不匹配。匹配到的建议显示在进度下方，原始报错保留在运行日志中。

## 打包前检查

按当前配置检查项目、模块兼容性、开发工具和签名，试写输出目录或调试基座目录。目录不存在时会创建。检查不会下载 SDK、导出资源或编译，正常打包也会自动执行这些检查。

- Android 已有签名时，可在签名区展开「证书指纹」查看 SHA1、SHA256 和有效期。首次申请 AppKey 时，装好工具链后选择「测试签名 → 生成测试签名」，用项目 AppID、当前包名和证书 SHA1 申请。已有证书会复用。预检不会生成证书，未提前生成时由 Gradle 在首次构建时创建。自有签名可检查证书库密码和别名，密钥密码要到实际签名时才能确认。
- iOS 检查 Xcode 版本、平台组件、描述文件、Bundle ID 和钥匙串中的签名身份。普通 uni-app 还检查 CocoaPods。
- 检查通过后，仍需在实际打包时验证导出资源、插件原生入口和依赖。普通 uni-app 的 AppKey 绑定关系需要自行在 DCloud 后台核对。

命令行在原打包命令末尾加 `--check`，保留平台、SDK、签名和基座选项。只想先了解普通 uni-app 的插件和模块兼容性，可单独运行 [`--check-plugins`](plugins.md#命令行预检)，无需先配置开发工具、SDK 或签名。

## 取消任务与管理缓存

安装工具链、下载 SDK、检查配置或打包时可点击取消。等界面显示「已取消」后再重试。上次成功交付的同名文件会保留。如果在解压时中断，重试会重新解压对应组件，可以复用已通过校验的下载包。

点击「清空日志」只清除当前显示的内容，任务会继续运行。有新输出时，日志会自动显示并滚动到底部。切换项目、平台或打包类型会清空本次进度和日志，需要留存时请先复制。

在「环境设置 → 缓存管理」查看当前工作目录中可识别的构建、下载包、工具链和 Gradle 依赖占用。按包名或 Bundle ID 清理旧构建会移走列出的构建目录及其中的归档、签名报告等文件。清理下载包后，再次安装或检查工具链可能要重新下载。两项操作均需确认，文件移到系统回收站。

工具链、已安装的 SDK、Gradle 依赖、测试签名和导入的插件会保留。列表中的占用量按文件大小统计，实际释放空间取决于文件系统和回收站状态。

## 下次打包还要重新配置吗？

同一个项目只改了业务代码，开发工具和签名都没变时，打开 Tao PackX，确认项目、平台和打包类型，补齐未保存的凭据，就能再次打包。工具会重新导出当前代码，不用手动替换上次的资源。

Android 默认按 AppID 生成测试包名，旁边标注「自动生成」。手动修改后标注「自定义」，下次打开同一项目时沿用。点击「恢复默认包名」即可撤销修改。更新已发布的应用时，请核对原包名和签名。

iOS 先显示项目的 Bundle ID，恢复或更换描述文件时会重新识别。只有通配符描述文件允许手填，例如 `com.example.*` 可填写 `com.example.demo`。桌面版优先恢复符合范围的手填值，其次使用符合范围的项目值。若两者都不符合，需要填写具体的 ID。以上操作不会改写 `manifest.json`。

点击「项目目录」右侧的「最近项目」，可在最近使用的 5 个项目间切换。列表保存在本机，按最近使用顺序更新。切换项目时，桌面版按项目目录、AppID 和项目类型恢复手动填写的标识、签名方式、证书路径、别名、联网选项、输出目录和描述文件路径。手动选择的图标按项目和平台分别记住。风险打包每次都要重新勾选。

AppKey 和签名密码默认只用于本次打包。个人电脑可分别勾选「记住此项目的 AppKey」和「记住此签名的两个密码」，凭据经系统加密后保存在当前用户的应用数据目录。AppKey 按项目和平台区分，两个密码还会区分签名文件和别名。取消勾选会删除当前对应的保存记录。共用系统账号时请勿勾选。

## 项目类型和环境依赖

| 项目                    | 导出工具                | 需要用户准备的额外材料                                                                   | Tao PackX 自动准备                                      |
| ----------------------- | ----------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| uni-app x Vapor Android | HBuilder V 或 HBuilderX | Android 签名或测试签名                                                                   | JDK 21、Gradle 9.2.1、Android SDK 36、Vapor Android SDK |
| uni-app x Vapor iOS     | HBuilder V 或 HBuilderX | Mac、Xcode 26+、证书、描述文件。腾讯地图或带 Pod 依赖的插件还需 CocoaPods                | Vapor iOS SDK                                           |
| 普通 uni-app Android    | HBuilderX               | 对应版本的 DCloud Android 离线 SDK、DCloud AppKey、签名                                  | JDK 21、Gradle 8.14.3、Android SDK 36                   |
| 普通 uni-app iOS        | HBuilderX               | Mac、Xcode 26+、CocoaPods、对应版本的 DCloud iOS 离线 SDK、DCloud AppKey、证书、描述文件 | 工具只校验 SDK、Xcode 和 CocoaPods，不下载传统 SDK      |

普通 uni-app 的 Android 和 iOS 离线 SDK 需要用户从 [DCloud Android 离线 SDK 下载页](https://nativesupport.dcloud.net.cn/AppDocs/download/android.html) 和 [DCloud iOS 离线 SDK 下载页](https://nativesupport.dcloud.net.cn/AppDocs/download/ios.html) 下载并解压。Android 在 Tao PackX 中选择含 `SDK/libs` 的目录。iOS 选择同时含 `HBuilder-Hello`、`SDK` 和 `uniapp.podspec` 的目录，官方压缩包通常是解压目录下的 `SDK` 子目录。5.38 Alpha 对应版本是 `5.38.2026112503-alpha`，下载可能需要登录或提取码，请按官方页面的指引操作。

安装版已包含运行引擎。需要[从源码启动桌面版](development.md#从源码启动)时，请准备 Node.js 22.13 或更高版本。

## 开发工具升级与 SDK 匹配

- **Vapor** 根据 HBuilderX 的完整版本号或 HBuilder V 内置的 HBuilderX 版本选择 SDK。在安装工具链或打包时，先查本地缓存。5.38 Alpha（`5.38.2026112503-alpha`）、5.39 正式版（`5.39.2026120809`）和 [5.42 Alpha](sdk-5.42.md)（`5.42.2026123009-alpha`）内置官方地址和 SHA-256 校验值。其他版本从 DCloud [Android](https://doc.dcloud.net.cn/uni-app-x/native/download/android.html) 或 [iOS](https://doc.dcloud.net.cn/uni-app-x/native/download/ios.html) 下载页查找对应版本的蒸汽模式直链，首次下载后记录 SHA-256 用于后续缓存校验。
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

命令行默认把仓库根目录作为工作目录，正式包放在工作目录的 `output/`。要换工作目录，在安装工具链前设置 `TAO_PACKX_HOME`，打包时指向同一目录。只想换成品位置，设置 `TAO_PACKX_OUTPUT` 即可。两者使用相对路径时都从执行命令的当前目录算起。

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
