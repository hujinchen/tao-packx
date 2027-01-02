# Vapor 一键登录、实人认证与推送

适用于 uni-app x Vapor 字节码项目。示例是各平台的 `distribute.modules` 内容，按需保留模块。请先在 DCloud 开发者中心开通对应服务，核对应用、包名或 Bundle ID、签名和渠道。**一键登录和推送分别使用各自的离线服务 AppID**，与项目的 `__UNI__...` 标识分开填写。

## Android

将以下配置合入 `manifest.json` 的 `app-android.distribute.modules`。只使用个推国内基础通道时，在 `uni-push` 下只保留 `appid`。首次拉取 Maven 依赖和构建插件时允许 Gradle 联网（命令行使用 `--online`）。

```json
{
	"uni-verify": { "appid": "个验应用 ID" },
	"uni-facialVerify": {},
	"uni-push": {
		"appid": "个推应用 ID",
		"hms": { "appid": "华为应用 ID" },
		"honor": { "appid": "荣耀应用 ID" },
		"xiaomi": { "appid": "小米应用 ID", "appkey": "小米应用 Key" },
		"meizu": { "appid": "魅族应用 ID", "appkey": "魅族应用 Key" },
		"vivo": { "appid": "vivo 应用 ID", "appkey": "vivo 应用 Key" },
		"oppo": { "appkey": "OPPO 应用 Key", "appsecret": "OPPO 应用 Secret" }
	}
}
```

- **华为** 还需从 AppGallery Connect 下载 `agconnect-services.json`，放在项目的 `nativeResources/android/`。包名和华为 AppID 需与构建配置一致。
- **FCM** 将整个 `uni-push` 节点换成 `"uni-push": { "appid": "个推应用 ID", "fcm": {} }`，将 Firebase 的 `google-services.json` 放在 `nativeResources/android/`。文件中需要有最终 Android 包名对应的客户端。FCM 和国内渠道不能同时启用。两者都可搭配一键登录和实人认证。
- **渠道别名** 兼容导出的 `uni-push-<渠道>`。其中 `mainland` 表示国内通道，`gp` 按 FCM 处理。启用厂商通道还需在 UniPush 后台配置对应厂商。

也可将 ID、Key 和 Secret 作为字符串放在 `nativeResources/android/manifestPlaceholders.json` 中，模块和所选渠道仍保留空对象。模块内填写的值优先。

| 模块或渠道 | 占位符                            |
| ---------- | --------------------------------- |
| 一键登录   | `GY_APP_ID`                       |
| 个推       | `PUSH_APPID`                      |
| 华为、荣耀 | `HUAWEI_APP_ID`、`HONOR_APP_ID`   |
| 小米       | `XIAOMI_APP_ID`、`XIAOMI_APP_KEY` |
| 魅族       | `MEIZU_APP_ID`、`MEIZU_APP_KEY`   |
| vivo       | `VIVO_APP_ID`、`VIVO_APP_KEY`     |
| OPPO       | `OPPO_APP_KEY`、`OPPO_APP_SECRET` |

## iOS

将以下配置合入 `app-ios.distribute.modules`。也可保留空模块，在项目根目录或 `nativeResources/ios/` 的 `Info.plist` 中配置 `geyan.appid` 和 `getui` 字典里的 `appid`、`appKey`、`appSecret`。

```json
{
	"uni-verify": { "appid": "个验应用 ID" },
	"uni-facialVerify": {},
	"uni-push": {
		"appid": "个推应用 ID",
		"appKey": "个推客户端 Key",
		"appSecret": "个推客户端 Secret"
	}
}
```

- 在 Mac 上安装 CocoaPods。一键登录和推送按需引入 `GYSDK` 和 `GTSDK`，共用 `GTCommonSDK` 的 noidfa 版本。
- 在 Apple 开发者后台为当前应用开启 Push Notifications，更新描述文件，并在推送后台配置匹配的 APNs 凭据。工具从描述文件读取 `aps-environment`，合并后台通知模式。描述文件已授权时一并写入 Access Wi-Fi Information 和 Time Sensitive Notifications。iOS 使用 APNs，国内厂商和 FCM 的节点只放在 Android 配置下。
- 实人认证使用离线 SDK 的阿里云框架和资源。相机和通知用途说明优先保留项目文案。请根据实际场景补充 `NSCameraUsageDescription` 和 `NSUserNotificationsUsageDescription`。

## 上线前验证

两端均兼容旧模块名 `uni-facialRecognitionVerify`。实人认证还需要服务端申请认证 ID 并查询认证结果。使用真实签名、已开通的服务和测试账号，分别验证蜂窝网络取号、认证成功与取消、推送注册、前后台收信与点击回调。FCM 需使用具备 Google Play 服务的设备。

原生配置、构建缓存和安装包可能包含客户端参数。请勿提交真实配置文件、分发测试缓存，或将服务端密钥和 APNs 私钥放入客户端。发布前核对相机、定位、通知等权限和隐私声明。

参考 [5.42 实测记录](sdk-5.42.md)、DCloud [Android 一键登录](https://doc.dcloud.net.cn/uni-app-x/native/modules/android/uni-verify.html)、[实人认证](https://doc.dcloud.net.cn/uni-app-x/native/modules/android/uni-facialRecognitionVerify.html)、[推送](https://doc.dcloud.net.cn/uni-app-x/native/modules/android/uni-push.html)和 [iOS 模块配置](https://doc.dcloud.net.cn/uni-app-x/native/modules/ios/modules.html#uni-push)。
