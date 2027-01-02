# 打包 Android APK

[返回首页](../README.md) · [桌面版与环境配置](desktop.md) · [常见问题](faq.md)

Windows x64 和 Mac 均可构建。桌面版选 Android，选择项目并核对包名，配置开发工具、工具链和签名后点击「开始打包」。首次打包或新增原生依赖时勾选「允许 Gradle 联网下载依赖」。要在 HBuilderX 中真机运行，见[生成自定义调试基座](desktop.md#生成自定义调试基座)。

## 命令行

在 Tao PackX 源码根目录运行命令。请先完成[命令行准备](desktop.md#命令行准备)，再按项目类型选择一组命令。

只想[检查配置](desktop.md#打包前检查)时，在打包命令末尾加 `--check`。例如 `node packx.mjs "D:\App\我的项目" --check`。已有签名时可直接在日志中核对证书指纹。

### uni-app x Vapor

```powershell
node setup.mjs
node packx.mjs "D:\App\我的项目" --online
```

`node setup.mjs` 为 Vapor 项目安装 JDK、Gradle、Android SDK 和 Vapor SDK。工具链装好后只需执行打包命令。命令行默认让 Gradle 离线构建，首次打包或新增原生依赖时加 `--online`。

### 普通 uni-app

使用 HBuilderX 和[对应版本的传统离线 SDK](desktop.md#项目类型和环境依赖)。选择包含 `SDK/libs` 的目录。普通 uni-app 实际打包前请在当前终端设置 `TAO_PACKX_APPKEY` 环境变量。也可用 `--appkey` 传入，但明文可能留在命令历史中。命令行不会记住 AppKey。

```powershell
node setup.mjs --project-type uni-app --sdk "D:\DCloud\Android-SDK"
node packx.mjs "D:\App\demo" --sdk "D:\DCloud\Android-SDK" --online
```

首次申请 AppKey 时，可在安装工具链后运行 `node packx.mjs "D:\App\demo" --test-certificate`，无需先填 AppKey 或导出资源。若打包时自定义包名，此处也要加相同的 `--package`。命令会显示 AppID、包名、SHA1、SHA256 和证书有效期。已有测试签名会直接复用。

请核对 AppID、包名和签名证书 SHA1 与 DCloud AppKey 的绑定关系。即使用测试签名也要匹配。需要第三方原生插件时，先[预检并导入离线包](plugins.md)。

## 包名和签名

- **包名** 普通 uni-app 和 uni-app x 都按 AppID 生成测试包名。例如 `__UNI__DEMO` 对应 `dev.taopackx.app__uni__demo`。桌面版可以直接修改，命令行用 `--package com.example.demo` 指定。更新已发布的应用时，请填写原包名并核对签名。
- **测试签名** 默认使用工作目录下的 `.local/android-user/debug.keystore`，默认生成 Release APK，调试基座需另加 `--debug-base`。
- **新建自有签名** 选择项目并安装工具链后，点「自有签名 → 生成自有签名」。填写别名和至少 8 位的密码，确认后选择新的 `.p12` 文件路径。新证书有效期约 30 年，证书名称使用密钥别名。工具会自动填入文件、别名和两个相同的密码，并展开证书指纹。请妥善备份文件、别名和密码。更新已发布的应用时请沿用原签名。
- **使用已有签名** 桌面版选好签名文件、填写别名和证书库密码后，可展开「证书指纹」查看 SHA1、SHA256 和有效期。命令行在打包命令后加 `--sign`，并提前在当前终端设置 `TAO_PACKX_STORE`（签名文件路径）、`TAO_PACKX_ALIAS`（别名）、`TAO_PACKX_STORE_PASSWORD`（证书库密码）和 `TAO_PACKX_KEY_PASSWORD`（密钥密码）。不要把密码写进仓库。
- **Tao Unix 示例** 如果 `tao-unix` 与本仓库同级，且依赖已缓存，Windows 上可以双击 [pack-tao-unix.cmd](../pack-tao-unix.cmd)。脚本按 AppID 生成测试包名，使用项目里的 Tao 图标。

[图标、目录和文件名](desktop.md#图标目录和文件名)

## Android 版本设置

在项目的 `manifest.json` 里配置最低版本 `minSdkVersion`、目标版本 `targetSdkVersion` 和设备架构 `abiFilters`。例如普通 uni-app 项目填写最低版本 21，打包时会保留 21。两类项目都用 API 36 编译，目标版本不能低于最低版本或高于 36。

- 普通 uni-app 读取 `app-plus.distribute.android`。未填最低版本时，按 [DCloud 的说明](https://uniapp.dcloud.net.cn/tutorial/app-android-minsdkversion.html)从 21 起。
- Vapor 优先读取 `app-android.distribute`，缺少的字段依次取自 `app.distribute.android` 和本次导出的配置。[Vapor 默认最低版本](https://doc.dcloud.net.cn/uni-app-x/collocation/manifest-android.html#minsdkversion)为 23。

项目明确指定的最低版本或架构与依赖冲突时，打包会停止并提示冲突项。比如 Vapor 5.39 的基础库要求最低版本 23，项目填 21 时需要先解决兼容性问题。未指定最低版本时，会考虑插件声明的最低版本要求。

缺少目标版本和架构配置时，Tao PackX 沿用目标版本 36 和 `arm64-v8a`、`armeabi-v7a` 两种架构作为候选，架构按依赖支持范围取交集。请在构建日志里核对 `minSdk`、`targetSdk` 和 `ABI`。打包完成后，工具会校验 APK 内的这三项，再交付文件。

## 普通 uni-app 模块和权限

普通项目保留 SDK 基础功能，按 `app-plus.modules` 和当前平台的 `sdkConfigs` 生成扩展注册。仅填写一键登录占位符不会引入个验 SDK。打包后会核对注册文件和所选功能的类。MP3 录音依赖随 `Record` 加入。

查看[构建报告](build-baseline.md)中的 `permissionSources`，可以找出成品权限对应的项目配置、模块或原生库。项目根目录的 `AndroidManifest.xml` 优先于 `nativeResources/android/AndroidManifest.xml` 和自动声明。需要移除权限时使用[原生清单的移除指令](https://uniapp.dcloud.net.cn/tutorial/app-nativeresource-android.html#removepermissions)，并在真机上测试相关功能。

有 `msa_mdid_1.0.13.aar` 时优先使用它，否则使用 SDK 中的 `oaid_sdk`。默认排除前者附带的 `READ_PHONE_STATE` 及个验附带的 `MODIFY_PHONE_STATE`。项目、插件清单或其他本地 AAR 明确声明时保留。仅由远程 Maven 依赖申请的这两项权限如确有需要，请在项目中明确声明。报告的 `excludedPermissions` 列出工具自动排除的项。

## 普通 uni-app 推送

在 `app-plus.modules` 启用 `"Push": {}`。国内 UniPush、海外 UniPush 和独立 FCM 三选一。下面示例是 **`app-plus.distribute.sdkConfigs.push` 的完整内容**。首次构建请允许 Gradle 联网。

### 国内 UniPush

按需保留厂商节点。只使用个推基础通道时，保留 `appid`、`appkey`、`appsecret` 即可。

```json
{
	"unipush": {
		"version": "2",
		"offline": true,
		"appid": "个推应用 ID",
		"appkey": "个推客户端 Key",
		"appsecret": "个推客户端 Secret",
		"hms": { "appid": "华为应用 ID" },
		"honor": { "appid": "荣耀应用 ID" },
		"mi": { "appid": "小米应用 ID", "appkey": "小米应用 Key" },
		"meizu": { "appid": "魅族应用 ID", "appkey": "魅族应用 Key" },
		"vivo": { "appid": "vivo 应用 ID", "appkey": "vivo 应用 Key" },
		"oppo": { "appkey": "OPPO 应用 Key", "appsecret": "OPPO 应用 Secret" }
	}
}
```

- 小米使用 HBuilderX 的 `mi`，兼容 `xiaomi`。启用华为时，将 AppGallery Connect 下载的 `agconnect-services.json` 放在 `nativeResources/android/`，核对最终包名和华为 AppID。还需在 UniPush 后台开通并配置对应厂商。
- 也可保留空的厂商节点，把客户端参数作为字符串放进 `nativeResources/android/manifestPlaceholders.json`。个推使用 `plus.unipush.appid`、`plus.unipush.appkey`、`plus.unipush.appsecret`。厂商使用[同一套占位符](vapor-services.md#android)。同时启用一键登录时，另填 `oauth.univerify.appid` 或 `GY_APP_ID`。

### 海外 UniPush 与独立 FCM

两种方式都需要将 Firebase 下载的 `google-services.json` 放在 `nativeResources/android/`，其中应包含最终 Android 包名对应的客户端。

通过个推接入 FCM 时，移除所有国内厂商节点，按下方内容填写。

```json
{
	"unipush": {
		"appid": "海外个推应用 ID",
		"appkey": "个推客户端 Key",
		"appsecret": "个推客户端 Secret",
		"fcm": {}
	}
}
```

直接使用 Firebase 时，将整个 `sdkConfigs.push` 设为 `{ "fcm": {} }`。这个 Android 专用配置无需个推参数，会注册独立的 FCM 消息服务。普通 iOS 仍使用 UniPush 和 APNs。两端共用 `unipush` 时，iOS 只读取个推参数。

安装包和原生构建缓存包含客户端参数，勿在项目中放入服务端密钥。发布前使用真实签名、匹配的 AppKey 和服务账号验证注册、离线收信和通知点击。FCM 需在具备 Google Play 服务的设备上验证。详见 [DCloud 推送模块配置](https://nativesupport.dcloud.net.cn/AppDocs/usemodule/androidModuleConfig/push.html)和 [5.42 实测记录](sdk-5.42.md#普通-uni-app-android-推送)。

## Vapor 原生模块

独立 APK 压缩原生库，安装时由系统解压。这样可减小下载体积，安装后的占用仍包含解压的库。独立包排除开发版运行文件，按目标架构保留运行快照和通用运行文件。调试基座继续包含开发版运行文件。

支持网络、图片、音视频、相机、扫码、文件、WebView 等模块。第三方服务需要自行配置账号、包名和签名。下表中的字段位于 `app-android.distribute.modules` 下。

| 服务               | 关键配置                                                                                                                                                                                  |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 定位和地图         | 系统定位用 `uni-location.system`。高德定位用 `uni-location.amap.key`（5.41+），腾讯定位可用 `uni-location.tencent.key` 或 `uni-getLocation.tencent.key`，腾讯地图用 `uni-map.tencent.key` |
| 支付               | 支付宝用 `uni-payment.alipay`，微信支付填写 `uni-payment.wxpay.appid`                                                                                                                     |
| 微信登录和分享     | 填写 `uni-oauth.weixin.appid`、`uni-share.weixin.appid`，同一应用的微信支付、登录和分享要用一致的 AppID                                                                                   |
| 一键登录和实人认证 | 一键登录填写 `uni-verify.appid`，实人认证启用 `uni-facialVerify: {}`                                                                                                                      |
| 推送               | `uni-push.appid` 启用国内基础通道，可选六家国内厂商或单独选 FCM。见[认证与推送配置](vapor-services.md#android)                                                                            |

项目原生资源放在 `nativeResources/android/`，项目清单放在根目录的 `AndroidManifest.xml`。工具会接入插件源码、本地库和 Maven 依赖。复杂 Gradle 脚本、私有仓库认证暂未适配。

5.42 同时选择高德和腾讯定位时，两个定位库声明了相同的命名空间。仅在这一组合下，Gradle 会把命名空间重复降为警告，需留意其他插件的同类警告。直播推流使用七牛旧版依赖，打包时自动开启 Jetifier。首次使用推流、后台音频或高德定位时请允许 Gradle 联网。详见 [5.42 检查记录](sdk-5.42.md)。

### 基础广告

在项目的 `manifest.json` 中添加以下配置。已有模块配置时，把 `uni-ad` 加到原有的 `modules` 里。

```json
{
	"app": {
		"distribute": {
			"modules": {
				"uni-ad": { "unionid": "你的联盟 ID" }
			}
		}
	}
}
```

`app.distribute.modules` 同时启用 Android 和 iOS。只想启用 Android 时，把 `uni-ad` 放在 `app-android.distribute.modules` 下。联盟 ID 从 [uni-ad 后台](https://uniad.dcloud.net.cn/)首页取得。`uni-ad: {}` 视为未启用广告，不会接入广告库；填写了 `unionid` 字段但值为空时，打包会提示补填。

工具按 [DCloud 的 Android 离线接入说明](https://doc.dcloud.net.cn/uni-app-x/native/modules/android/uni-ad.html)加入基础广告库。当前不接入优量汇、GroMore 等增强广告渠道。广告库不会默认放开全局 HTTP，也不会自动加入读取手机状态的权限。可在构建报告中核对成品权限。
