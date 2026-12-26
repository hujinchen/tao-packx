# 常见问题

[返回首页](../README.md) · [环境配置](desktop.md) · [安全反馈](../SECURITY.md)

## Android 提示未配置 AppKey 或配置错误

普通 uni-app Android 启动时提示「未配置appkey或配置错误」，请将打包日志中的 AppID、包名和签名证书 SHA1 与 [DCloud AppKey 申请信息](https://nativesupport.dcloud.net.cn/AppDocs/usesdk/appkey.html) 逐项核对。APK 校验只能确认写入了所填的 AppKey，无法验证后台绑定关系。切换签名后，Android 通常不允许直接覆盖安装同包名的应用，卸载前请先备份数据。

## Android 安装后白屏

普通 uni-app Android 使用 `useLegacyPackaging = true`，安装时解压 Weex 原生库。旧包启动白屏时，请用更新后的工具重新打包。风险包仍需检查启动时是否调用了缺失的插件。

## 找不到 lib/jvm.cfg

Android 打包提示找不到 `lib/jvm.cfg` 时，在「环境设置」点击「安装工具链」或「检查工具链」，也可运行 `node setup.mjs`。工具会校验缓存的安装包，重新解压缺少关键文件的 JDK 或 Gradle，无需删除整个 `.local/`。

## 工作目录不可写

桌面端提示「工作目录不可写」时，可在「环境设置」中更换工作目录，或为当前用户授予该目录的修改权限。更换目录后可能需要重新安装工具链。优先使用当前账号可写的目录。

## 在哪里查看构建记录

桌面端任务结束后点「构建目录」。如果在创建原生工程前就失败了，请看运行日志。下面的路径都相对于工作目录的 `.local/build/`。

| 项目          | 正式包                          | 自定义调试基座                       |
| ------------- | ------------------------------- | ------------------------------------ |
| Vapor Android | `<包名>/<签名>/`                | `<包名>/<签名>-base/`                |
| 普通 Android  | `android-uniapp/<包名>/<签名>/` | `android-uniapp/<包名>/<签名>-base/` |
| Vapor iOS     | `ios/<Bundle ID>/`              | `ios-base/<Bundle ID>/`              |
| 普通 iOS      | `ios-uniapp/<Bundle ID>/`       | `ios-uniapp-base/<Bundle ID>/`       |

Android 的 `<签名>` 为 `test` 或 `signed`。实际跳过插件时追加 `-risk`，例如 `test-risk-base/`。签名报告为该目录内的 `signature.log`。iOS 目录保存工程和归档。这些文件可能含签名和第三方配置，请勿公开。清理旧记录请用[缓存管理](desktop.md#取消任务与管理缓存)。

## iOS 环境检查失败

两类项目都要求 Xcode 26 或更高版本。打开「环境设置」查看失败的命令和原因。普通 uni-app 如果在 `pod --version` 时报 Ruby 或 Gem 错误，请对照日志中的路径，在启动 Tao PackX 的环境中检查 `which pod`、`ruby -v` 和 `pod --version`。从桌面和终端启动时可能会使用不同的 Ruby。

## 插件预检有提醒，还能打包吗？

加密 UTS 提醒需要在资源导出后确认是否影响本次打包。缺少第三方原生实现时，可按[插件指南](plugins.md)处理。风险包可能无法启动，不能作为完整验收包。

## 为什么打包失败后还能看到文件？

旧文件可能仍在原目录。请核对本次日志中的「打包完成」和文件时间。参阅[正式包输出规则](desktop.md#图标目录和文件名)及[调试基座路径](desktop.md#生成自定义调试基座)。

## 如何反馈其他问题？

通过[问题模板](https://github.com/hujinchen/tao-packx/issues/new/choose)提供版本、系统、项目类型、操作步骤和脱敏的报错片段。请勿上传完整日志和签名材料。
