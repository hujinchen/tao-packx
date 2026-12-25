# 更新日志

## [未发布](https://github.com/hujinchen/tao-packx/compare/v1.1.0...master)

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
