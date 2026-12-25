# 参与贡献

欢迎提交问题、改进文档或修复打包行为。先查阅[常见问题](docs/faq.md)和[已有 Issue](https://github.com/hujinchen/tao-packx/issues)。涉及安全风险请按[安全反馈指南](SECURITY.md)私下联系。

## 从短期分支开始

`master` 是默认分支。每次改动从最新的 `master` 新建一个分支，完成后向 `master` 提交 Pull Request（PR）。无需长期维护 `develop`。

有仓库写权限时，在工作区干净的情况下运行以下命令。分支名按本次任务替换。

```sh
git switch master
git pull --ff-only origin master
git switch -c fix/android-icon
```

没有写权限时，先 Fork 并克隆自己的仓库。首次添加上游，之后从上游最新的 `master` 创建分支。

```sh
git remote add upstream https://github.com/hujinchen/tao-packx.git
git fetch upstream
git switch --no-track -c fix/android-icon upstream/master
```

分支名可以用 `feat/ios-export`、`fix/android-icon`、`docs/quick-start` 或 `chore/ci`。提交信息沿用仓库格式，例如 `fix(android): 修复图标路径解析`。有破坏性改动时说明影响和迁移方法。

## 验证改动

准备 Node.js 22.13 或更高版本，首次安装依赖运行 `npm ci`。在 Windows 或 macOS 图形桌面运行以下检查。

```sh
npm run format:check
npm test
```

- 修复缺陷时，尽量在 `tests/` 中补上能复现问题的测试。
- 修改界面时，用 `npm start` 验证交互。涉及原生构建时，在 PR 中分别说明电脑系统、项目类型、构建目标和真机验证情况。
- 用户可见的变化请同步更新[使用文档](README.md#使用文档)和[更新日志](CHANGELOG.md)的「未发布」部分。
- 只提交相关文件。测试用示例数据，避免提交真实项目、签名材料、SDK、插件离线包和构建目录。

## 提交 PR

本地提交后，在当前分支运行 `git push -u origin HEAD`，然后[创建 PR](https://github.com/hujinchen/tao-packx/compare)，目标选 `hujinchen/tao-packx` 的 `master`。一个 PR 尽量只处理一个主题，写明改动原因、验证结果和未验证项。

检查通过后由维护者合并。合并后可删除远端短期分支，下次开发前重新同步主分支。桌面版本由维护者按[开发与发布指南](docs/development.md)从合并后的提交打标签。
