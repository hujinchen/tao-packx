# 5.42 Alpha 模块检查记录

检查版本为 `5.42.2026123009-alpha`。Android Vapor 已在 Windows 上用测试签名打出独立包和自定义基座。iOS Vapor 已验证资源导出、源码选择、注册表和工程生成，未用 Xcode 归档。两端都没有验证真机功能和第三方账号。

## 检查范围

以 HBuilderX Alpha 的 `uni-uts-v1/lib/ext-api/modules-vapor.json` 为准。110 个标识包含服务商、平台专用模块和推送渠道。按服务商实际配置方式逐项解析，并核对 [Android SDK](https://doc.dcloud.net.cn/uni-app-x/native/download/android.html) 的 AAR 和 [iOS SDK](https://doc.dcloud.net.cn/uni-app-x/native/download/ios.html) 的 Swift 源码。下表统计模块解析结果，不能用它推算真机通过率。

| 平台    | 可解析 | 其他平台或内部标识 | 未单独接入 |
| ------- | -----: | -----------------: | ---------: |
| Android |     97 |                  2 |         11 |
| iOS     |     93 |                  5 |         12 |

- Android 不包含 `uni-oauth-apple` 和 `uni-virtualPayment`。iOS 没有单独的 `uni-createIntersectionObserver`、`uni-createRequestPermissionListener`、`uni-installApk`、`uni-requestSystemPermission`、`uni-weixin-common` 源码。iOS 的可移动组件已在运行库中实现。
- 两端未接入 `uni-verify`、`uni-facialVerify` 和 9 个独立的 `uni-push-*` 标识（fcm、gp、hms、honor、mainland、meizu、oppo、vivo、xiaomi）。Android 国内基础通道通过 `uni-push.appid` 配置。iOS 还未接入 `uni-push`。
- 基础广告可选。5.42 比 5.41 多出的 `uniad-gromore-content-release.aar` 属于增强广告，不在 110 个独立标识内。GroMore 等增强渠道未接入。
- 普通 uni-app 单独使用传统离线 SDK。对比 HBuilderX 5.39、5.42 标准基座，Android 的功能和服务商名称、iOS 的内嵌 Framework 名称一致。本次未取得 5.42 传统离线 SDK，不能据此确认普通项目的构建兼容性。

## 实测与复现

1. 在 Vapor 字节码项目中放入 `swiper`、`picker`、`waterflow`、`canvas`、`rich-text`、`web-view`、`movable-area`、`movable-view` 和 `progress`。用 5.42 导出双端资源。修复前 iOS 在准备工程时报「iOS SDK 中未找到模块源码 uni-movable」。修复后按内置组件处理，并按选用的组件生成注册表。
2. 在 `app-android.distribute.modules` 添加 `uni-live-pusher: {}`。旧推流依赖引入 `support-compat:26.1.0`，与 AndroidX 的 `INotificationSideChannel` 等类重复。按官方工程启用 Jetifier 后，原 88 项组合构建成功。当前 Android Gradle 插件已弃用 Jetifier，升级到 10 前需重新检查推流 SDK。
3. 在上述组合中同时启用腾讯、高德定位及国内推送。两个定位库共用 `io.dcloud.nativeresouce`，默认会阻止合并清单。仅对 5.42 双定位组合将命名空间重复降为警告。独立包使用 GMS Cronet，调试基座使用非 GMS Cronet，各 90 项配置、arm64-v8a。两份包均通过签名、对齐、入口和资源校验，各 79 个 UTS 自动注册类与所选库一一对应。全量组合会带入敏感权限，测试配置不宜直接发布。
4. 对 iOS 的 85 项配置导出资源。用 Windows 的 `file` 和 LLVM 的 `llvm-objdump --macho --dylibs-used` 核对真机库和依赖，按 SDK 示例与官方基座的 `uts-config.json` 比较，24 个注册类均可在选中源码找到。此组合未加入高德、推送、一键登录或实人认证。高德仅验证了配置解析，需另备两个授权框架。扫码的 ML Kit 和腾讯地图 Pod 未在 Mac 安装验证。

Android 官方离线压缩包名中的编号为 `101760`。读取 `assets/uni-app-x-vapor.properties`，离线运行库和两份成品的 `innerVersion` 均为 `101765`，本机 HBuilderX Alpha 标准基座为 `101761`。三者的 `hxVersion` 均为 `5.42`。如遇运行差异，应在同一设备上对比。

详见 [Android 配置](android.md#vapor-原生模块)、[iOS 配置](ios.md#vapor-原生模块) 和 DCloud 的 [模块摇树与配置](https://doc.dcloud.net.cn/uni-app-x/collocation/manifest-modules.html)。
