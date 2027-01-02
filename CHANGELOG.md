# 更新日志

## [1.8.0](https://github.com/hujinchen/tao-packx/compare/v1.7.0...v1.8.0)

- 补齐[普通 uni-app Android 推送](docs/android.md#普通-uni-app-推送)的六家国内厂商、海外 UniPush FCM 和独立 Firebase FCM。修正独立 FCM 服务类名，支持识别 5.42 Alpha 官方解压目录。
- Vapor 接入 Android 和 iOS 一键登录、实人认证，以及 Android 六家国内厂商推送、FCM 和 iOS UniPush。增加渠道互斥、包名和 APNs 签名检查。见[配置与验证范围](docs/vapor-services.md)。
- 固定 [Vapor 5.42 Alpha](docs/sdk-5.42.md) 双端 SDK 下载地址和校验值，补齐高德定位配置。
- 修复 Vapor Android 使用 `uni-swiper` 时未按所选 SDK 接入交叉观察器模块的问题。
- 修复 Android 直播推流依赖冲突、后台音频和画布依赖缺失，以及两端平台配置中的空广告节点仍引入广告库的问题。
- 修复 iOS 可移动组件、扫码、画布、视频、WebView、加载组件、通讯录、热更新和微信商家转账的依赖或注册遗漏，补充 Apple 登录及按模块生成的用途说明。

## [1.7.0](https://github.com/hujinchen/tao-packx/compare/v1.6.0...v1.7.0)

- 修复 Vapor Android 和 iOS 将空的 `uni-ad: {}` 误判为启用广告的问题。空配置不再接入广告库，填写了空 `unionid` 时仍会提示补全。

## [1.6.0](https://github.com/hujinchen/tao-packx/compare/v1.5.0...v1.6.0)

- Vapor 独立 APK 压缩原生库并过滤开发版运行文件。双端安装包去除资源清单中的构建参数，报告保留构建时的模块列表。
- Vapor iOS 按媒体模块补齐相机、麦克风及相册用途说明。独立包默认关闭文件共享，调试基座继续开启。
- 普通 Android 按启用的功能与服务商生成注册，修复残留配置带入个验依赖和项目移除权限不生效的问题。普通 Android 和 iOS 会过滤导出资源中的插件开发文件。
- 普通 iOS 可从同应用的已签名 IPA 复用支付宝回调、读取项目的一键登录 ID，并根据微信通用链接配置关联域名。
- APK 和 IPA 旁自动生成本地构建报告。命令行支持 `--compare` 对比云包和 `--release` 拦截有发布阻断项的包。
- 修复 Android 打包把项目填写的最低版本 21 提升到 23 的问题。普通 uni-app 和 Vapor 都优先使用项目配置，遇到版本或架构冲突时提示原因，并在交付前核对 APK 的最低版本、目标版本和架构。

## [1.5.0](https://github.com/hujinchen/tao-packx/compare/v1.3.1...v1.5.0)

- 桌面版可生成 Android 自有签名，自动填入签名配置并展示证书指纹。
- 打包成功后展示 APK 和 IPA 详情。Android 支持将本次 APK 安装到连接的设备，多台可用时可选择目标。
- 检查和构建失败时，在进度下方显示常见依赖、清单、签名及描述文件错误的处理建议。
- Vapor iOS 扩大原生服务支持范围，接入系统和腾讯定位、腾讯地图、微信登录/支付/分享及支付宝支付。
- 普通 uni-app Android 和 iOS 支持 UniPush 国内基础推送，并可配置推送参数；iOS 会按描述文件配置 APNs 环境。
- 普通 uni-app 原生插件支持更多 Android 依赖声明，以及 iOS CocoaPods 依赖、源和 Git 仓库。
- 扩展普通 uni-app Android 与 iOS 的原生插件兼容范围，并完善相关构建校验。

## [1.3.1](https://github.com/hujinchen/tao-packx/compare/v1.3.0...v1.3.1)

- Android 支持在首次打包前生成测试签名。安装工具链后，可在桌面版点击「生成测试签名」并复制 SHA1，用于申请 DCloud AppKey。命令行可用 `--test-certificate`，已有测试签名会直接复用。
- 普通 uni-app 预检会提前提示未适配的服务商、微信 AppID 缺失或冲突、一键登录参数缺失和 iOS 微信 Universal Links 缺失。Vapor Android 也会在导出前检查个推 AppID 和推送通道配置。
- Android 打包前检查版本码、最低系统版本和目标 SDK 版本。普通 uni-app 还会检查离线插件声明的设备架构（ABI）是否兼容，以及 Maven 依赖格式是否正确。
- 修复部分 uni-app x 项目被误判为 Vapor 的问题。明确关闭 Vapor 或选择 `nativecode` 时会提前提示并停止打包，无法判断时会在导出后确认是否为 Vapor 字节码。
- 修复 Vapor Android 忽略项目 `targetSdkVersion` 的问题。未配置时仍默认使用 36，打包后会核对 APK 中的实际目标版本。
- 修复 Vapor Android 已填写 `uni-getLocation.tencent.key` 仍提示缺少腾讯定位密钥的问题。

## [1.3.0](https://github.com/hujinchen/tao-packx/releases/tag/v1.3.0) · 2026-12-26

- 新增桌面版「打包前检查」和命令行 `--check`，提前检查模块、输出目录和本地签名，显示 Android 证书指纹。普通 uni-app 插件预检会列出当前平台未适配的官方模块。
- 桌面版支持取消检查、下载和构建，可打开本次构建目录，在「环境设置」查看缓存占用并清理旧构建和下载包。
- 桌面版自动下载工具链和 Vapor SDK 时显示当前文件的下载进度。
- 桌面版在任务中途清空日志后显示「等待新日志…」，收到新输出后自动继续显示。修复清空日志后可能漏掉打包失败原因提示的问题。
- 安装 Android 工具链时优先从国内镜像下载 Gradle，失败或校验不符时自动换源，最后尝试官方地址。
- iOS 桌面版自动读取描述文件，固定的 Bundle ID 自动填入并锁定，与项目配置冲突时显示两个值。通配符描述文件允许手填。命令行未指定 Bundle ID 且项目未配置时也可使用描述文件的固定值。
- Android 统一按 AppID 生成测试包名，不再读取 `manifest.json` 中的包名或为 Tao Unix 指定固定包名。桌面版记住自定义包名，支持恢复默认值、查看证书指纹和有效期。
- 修复切换项目、平台或打包类型后显示旧结果的问题。风险提示和正式包文件名以实际跳过的插件为准。
- Vapor 在导出后检查必需入口和字节码。APK 按完整路径校验文件，并核对版本名，避免把同名前缀的备份文件当成有效资源。
- 修复命令行相对工作目录导致 Android 构建失败的问题。两种 iOS 项目统一检查 Xcode 26 及以上版本，切换打包类型时不再重复检测工具。日常自动检查增加 macOS。

## [1.2.0](https://github.com/hujinchen/tao-packx/releases/tag/v1.2.0) · 2026-12-25

- 桌面版和命令行自动读取 `manifest.json` 中的 Android 和 iOS 图标，按尺寸复用已有图片，缺少的尺寸自动补齐。
- 桌面版支持预览图标，按项目和平台记住手动选择的图标，可一键恢复项目配置。图标文件缺失时会显示提示。
- Android 桌面入口明确指定应用名称和图标。未配置图标时，APK 内置默认图标，普通 uni-app 的启动加载动画与桌面共用图标。
- 桌面端在安装工具链前检查工作目录写入权限，出错时提示如何更换目录或调整权限。
- 调整 GitHub Release 下载说明，按系统和芯片标注安装包，提供 SHA-256 校验文件。
- 增加贡献与安全反馈指南、Issue 和 PR 模板及自动检查。首页增加桌面截图，详细说明按任务拆分。
- 桌面版随打包引擎附带 Tao PackX 的 MIT 许可证。

## [1.1.0](https://github.com/hujinchen/tao-packx/releases/tag/v1.1.0) · 2026-12-25

- 支持普通 uni-app 和 uni-app x Vapor 在本机生成 Android APK、iOS IPA 和自定义调试基座。
- 根据开发工具版本匹配 Vapor SDK，检查工具链完整性。
- 支持普通 uni-app 原生插件预检、离线包导入、Android 插件占位符和风险打包。
- 桌面端按项目保存打包选项，可使用系统加密记住 AppKey 和签名密码。
- 通过 GitHub Actions 构建 Windows x64 和两种 Mac 架构的桌面安装包。
