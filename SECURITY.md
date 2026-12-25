# 安全问题反馈

如果发现签名密码、AppKey 或私钥可能泄露，或者构建过程、下载文件、安装包可能被篡改，请避免在公开 Issue、PR 和评论中披露细节。

## 如何联系维护者

1. 登录 GitHub，打开[仓库的安全公告页](https://github.com/hujinchen/tao-packx/security/advisories)。如果有 **Report a vulnerability** 按钮，请用它提交私密报告。
2. 如果没有该按钮，使用[空白 Issue](https://github.com/hujinchen/tao-packx/issues/new) 只写「请维护者提供私密安全反馈渠道」。在维护者提供私密联系方式前，请保留具体信息。

私密报告中请说明受影响的 Tao PackX 版本或提交号、电脑系统、项目类型、目标平台、触发步骤和影响范围。请用虚构数据举例，无需提交真实密钥或业务源码。

## 分享材料前

- 日志、命令、截图中请替换账号、个人路径、AppKey、密码、令牌和私有仓库地址。
- 请勿上传 `.jks`、`.keystore`、`.p12`、`.mobileprovision`、私钥、`.env`、应用数据目录或工作目录的 `.local/`。构建记录与生成的原生工程也可能包含第三方配置。
- 如已误发凭据，尽快在对应平台撤销或更换，并联系维护者处理公开内容。仅删除公开文字无法收回已有副本。

普通报错可先看[常见问题](docs/faq.md)，再通过[问题模板](https://github.com/hujinchen/tao-packx/issues/new/choose)提交脱敏信息。
