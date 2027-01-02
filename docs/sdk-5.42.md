# 5.42 Alpha 模块检查记录

检查版本为 `5.42.2026123009-alpha`。Android Vapor 已在 Windows 上用测试签名打出独立包和自定义基座，并在一台 Android 真机上验证三个独立包的冷启动。iOS Vapor 已验证资源导出、源码选择、注册表和工程生成，未用 Xcode 归档。两端均未使用真实服务账号验证取号、活体认证或消息送达。

## 检查范围

以 HBuilderX Alpha 的 `uni-uts-v1/lib/ext-api/modules-vapor.json` 为准。110 个标识包含服务商、平台专用模块和推送渠道。按服务商实际配置方式逐项解析，并核对 [Android SDK](https://doc.dcloud.net.cn/uni-app-x/native/download/android.html) 的 AAR 和 [iOS SDK](https://doc.dcloud.net.cn/uni-app-x/native/download/ios.html) 的 Swift 源码。下表统计模块解析结果，不能用它推算真机通过率。

| 平台    | 可解析 | 其他平台或内部标识 | 未单独接入 |
| ------- | -----: | -----------------: | ---------: |
| Android |    108 |                  2 |          0 |
| iOS     |     96 |                 14 |          0 |

- Android 不包含 `uni-oauth-apple` 和 `uni-virtualPayment`。iOS 没有单独的 `uni-createIntersectionObserver`、`uni-createRequestPermissionListener`、`uni-installApk`、`uni-requestSystemPermission`、`uni-weixin-common` 源码。iOS 的可移动组件已在运行库中实现。
- 两端均可解析 `uni-verify`、`uni-facialVerify` 和 `uni-push`。9 个 `uni-push-*` 标识（fcm、gp、hms、honor、mainland、meizu、oppo、vivo、xiaomi）是 Android 通道配置，归入 `uni-push`。iOS 通过 APNs 推送，这 9 个标识计入其他平台。详见[认证与推送配置](vapor-services.md)。
- 基础广告可选。5.42 比 5.41 多出的 `uniad-gromore-content-release.aar` 属于增强广告，不在 110 个独立标识内。GroMore 等增强渠道未接入。
- 上表只统计 Vapor。普通 uni-app 的 Android 推送已使用对应版本的传统 SDK 单独构建，普通 iOS 尚未用 5.42 归档。

## 实测与复现

1. 在 Vapor 字节码项目中放入 `swiper`、`picker`、`waterflow`、`canvas`、`rich-text`、`web-view`、`movable-area`、`movable-view` 和 `progress`。用 5.42 导出双端资源。修复前 iOS 在准备工程时报「iOS SDK 中未找到模块源码 uni-movable」。修复后按内置组件处理，并按选用的组件生成注册表。
2. 在 `app-android.distribute.modules` 添加 `uni-live-pusher: {}`。旧推流依赖引入 `support-compat:26.1.0`，与 AndroidX 的 `INotificationSideChannel` 等类重复。按官方工程启用 Jetifier 后，原 88 项组合构建成功。当前 Android Gradle 插件已弃用 Jetifier，升级到 10 前需重新检查推流 SDK。
3. 在上述组合中同时启用腾讯、高德定位及国内推送。两个定位库共用 `io.dcloud.nativeresouce`，默认会阻止合并清单。仅对 5.42 双定位组合将命名空间重复降为警告。独立包使用 GMS Cronet，调试基座使用非 GMS Cronet，各 90 项配置、arm64-v8a。两份包均通过签名、对齐、入口和资源校验，各 79 个 UTS 自动注册类与所选库一一对应。全量组合会带入敏感权限，测试配置不宜直接发布。
4. 对 iOS 的 85 项配置导出资源。用 Windows 的 `file` 和 LLVM 的 `llvm-objdump --macho --dylibs-used` 核对真机库和依赖，按 SDK 示例与官方基座的 `uts-config.json` 比较，24 个注册类均可在选中源码找到。此组合未加入高德、推送、一键登录或实人认证。高德仅验证了配置解析，需另备两个授权框架。扫码的 ML Kit 和腾讯地图 Pod 未在 Mac 安装验证。

5. 使用模拟服务参数，在 Android 上分别构建「一键登录和实人认证」「两项认证加六家国内厂商」「两项认证加 FCM」「仅 FCM」四个独立包，以及国内六厂商加两项认证的调试基座。核对 APK 的 DEX 类、UTS 注册、配置和渠道隔离。修复前 FCM 与一键登录同时启用时构建成功，但成品缺少 `GtcManager`。修复后含一键登录的包均包含该类，纯 FCM 包不包含个验和实人认证实现。前三个独立包在 PPG-AN00 上均可冷启动，未调用业务接口。国内组合还需核实后台定位和查询应用列表权限的实际用途。
6. 将 iOS 三个模块一起导出并生成 Xcode 工程。核对 63 个 Swift 源文件、6 个注册类、实人认证的 10 个框架和 4 个资源包、个验资源、Pod 依赖声明和模拟描述文件能力。未在 Mac 上执行 `pod install`、链接、归档和 APNs 真机验证。

Android 官方离线压缩包名中的编号为 `101760`。读取 `assets/uni-app-x-vapor.properties`，离线运行库和第 3 项中两份成品的 `innerVersion` 均为 `101765`，本机 HBuilderX Alpha 标准基座为 `101761`。三者的 `hxVersion` 均为 `5.42`。如遇运行差异，应在同一设备上对比。

详见 [Android 配置](android.md#vapor-原生模块)、[iOS 配置](ios.md#vapor-原生模块) 和 DCloud 的 [模块摇树与配置](https://doc.dcloud.net.cn/uni-app-x/collocation/manifest-modules.html)。

## 普通 uni-app Android 推送

使用 [DCloud 官方传统 SDK](https://nativesupport.dcloud.net.cn/AppDocs/download/android.html) 和同版本 HBuilderX 导出 Vue 3 资源。5.42 Alpha 的压缩包为 `Android-SDK@5.42.82709_20261231.zip`，发布日期与编译器日期相差一天。工具已支持直接选择原名解压目录。

在 5.39 正式版和 5.42 Alpha 各构建 5 个 arm64-v8a 独立 APK，分别为国内基础推送、国内六厂商加一键登录、海外 UniPush FCM 加一键登录、仅海外 UniPush FCM、独立 Firebase FCM。5.42 另为两种带一键登录的组合构建了调试基座。已核对签名、资源版本、DEX 类定义、推送注册、合并清单和渠道隔离。

- 海外 UniPush 使用 `aps-unipush-gp-release.aar` 和 `aps-igexin-fcm-release.aar`。统一 `GETUI_APP_ID` 和 `GETUI_APPID` 以解决 `PUSH_APPID` 合并冲突，一键登录保留独立的 `GY_APP_ID`。
- 两版独立 FCM 的 `aps-fcm-release.aar` 都把接收服务写成了 `io.dcloud.feature.aps.fcm.FCMVendorService`。成品清单移除该项，注册实际存在的 `io.dcloud.feature.fcm.FCMVendorService`。
- 测试使用模拟参数和测试签名，未验证真实服务送达。国内个推 SDK 会引入后台定位、查询应用列表等权限，个验还会引入修改系统设置权限，请按[构建报告](build-baseline.md)核对。配置示例见[普通 uni-app 推送](android.md#普通-uni-app-推送)。
