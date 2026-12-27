# 开发与发布

[返回首页](../README.md) · [贡献指南](../CONTRIBUTING.md) · [更新日志](../CHANGELOG.md)

## 从源码启动

在 Windows x64 或 Mac 上安装 Node.js 22.13 或更高版本，在仓库根目录运行以下命令。

```sh
npm ci
npm start
```

修改代码后退出并重启桌面端。只运行命令行时，可按[命令行准备](desktop.md#命令行准备)安装生产依赖。

## 代码入口

| 目录或文件                                                                                    | 用途                                           |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| [desktop](../desktop/)                                                                        | Electron 主进程、预加载脚本和界面              |
| [setup.mjs](../setup.mjs)、[platform.mjs](../platform.mjs)、[vapor-sdk.mjs](../vapor-sdk.mjs) | 环境检查、资源导出和工具链安装                 |
| [packx.mjs](../packx.mjs)、[project.mjs](../project.mjs)                                      | 命令行参数、项目识别和构建流程                 |
| [report.mjs](../report.mjs)                                                                   | 读取成品、追踪权限来源、比较云包和检查发布条件 |
| [android](../android/)、[android-uniapp](../android-uniapp/)                                  | Vapor 和普通 uni-app 的 Android 工程           |
| [ios.mjs](../ios.mjs)、[ios](../ios/)                                                         | iOS 工程和签名                                 |
| [uniapp-plugins.mjs](../uniapp-plugins.mjs)                                                   | 普通 uni-app 原生插件预检和导入                |

普通 uni-app 由 HBuilderX 导出 App 资源，参阅 [HBuilderX CLI 发布 App 资源](https://hx.dcloud.net.cn/cli/publish-app-appResource)。Vapor 可参阅 [HBuilder V 资源导出](https://doc.dcloud.net.cn/hbuilderv/cli/publish-app-appResource.html)、[Android 原生集成](https://doc.dcloud.net.cn/uni-app-x/native/use/android.html) 和 [iOS 原生集成](https://doc.dcloud.net.cn/uni-app-x/native/use/ios.html)。

## 本地验证

```sh
npm run format:check
npm test
```

[CI](../.github/workflows/ci.yml) 在推送到 `master` 和向它提交或更新 PR 时，在 Windows 和 macOS 上分别使用 Node.js 24 运行这两项检查。Electron 测试需要图形桌面。涉及打包时，请另外验证对应平台的原生构建和真机启动、权限及第三方服务。

升级 SDK 或调整原生模块时，按[云打包与本地打包对照](build-baseline.md)记录版本、样本条件和产物差异。未验证的功能单独列出。

## 构建桌面应用

构建 Tao PackX 桌面应用时，Windows 运行 `npm run dist:win` 生成安装程序，接着运行 `npm run dist:mac:zip` 可用本次资源生成 Mac ZIP。Mac 上运行 `npm run dist:mac` 生成 DMG。桌面应用构建结果在 `dist/`。

[electron-builder.yml](../electron-builder.yml) 将项目许可证放入 `resources/engine/LICENSE`（Mac 为 `Contents/Resources/engine/LICENSE`）。Windows 上生成的 Mac ZIP 复用整个引擎目录。引擎的运行时依赖及各自许可文件位于 `engine/node_modules/`。变更生产依赖时，请核对打包清单及依赖的许可文件。

## 发布桌面版到 GitHub

1. 在短期分支上更新版本。补丁版本可用 `npm version patch --no-git-tag-version` 同步修改 `package.json` 和 `package-lock.json`，将更新日志的「未发布」条目整理到新版本。
2. 提交 PR，检查通过并合并后，同步本地 `master`，核对待发布提交和版本号。只为未发布的新版本创建标签。下例使用 PowerShell。

```powershell
git switch master
git pull --ff-only origin master
$tag = 'v' + (node -p "require('./package.json').version")
git tag $tag
if ($?) { git push origin $tag }
```

3. 在 [Actions](https://github.com/hujinchen/tao-packx/actions/workflows/release.yml) 查看进度。核对 [Release](https://github.com/hujinchen/tao-packx/releases) 中的 Windows x64 EXE、Mac arm64 和 x64 DMG，以及 `SHA256SUMS.txt`。

[发布工作流](../.github/workflows/release.yml) 由 `v主版本.次版本.修订号` 标签触发，去掉 `v` 后必须与包版本一致。工作流从标签对应的源码构建，发布时去掉安装包文件名中的版本号，保持首页下载链接稳定。普通分支推送不会发布，也不会上传本地 `dist/`。
