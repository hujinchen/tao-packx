const rules = [
	[
		/No space left on device|ENOSPC|not enough space on the disk/i,
		'磁盘空间不足。请在环境设置中查看缓存占用，或更换工作目录。'
	],
	[
		/No cached version|available for offline mode/i,
		'缺少离线依赖。请勾选「允许 Gradle 联网下载依赖」后重试。'
	],
	[
		/Duplicate class|defined multiple times/i,
		'多个依赖包含同一个类。请按日志中的类名和库名，检查插件与项目是否重复引入了同一个库。'
	],
	[
		/uses-sdk:minSdkVersion \d+ cannot be smaller than version \d+/i,
		'依赖要求的最低 Android 版本高于项目配置。请根据日志选择兼容的依赖，或确认设备支持范围后调整 manifest.json 中的 minSdkVersion。'
	],
	[
		/Manifest merger failed/i,
		'Android 清单合并失败。请根据日志中的属性和文件位置，核对项目与插件的 AndroidManifest.xml。'
	],
	[
		/SDK location not found|lib[\\/]jvm.cfg|Could not determine java version/i,
		'请打开「环境设置」，重新检查 Android 工具链。'
	],
	[
		/Keystore was tampered with|keystore password was incorrect|无法读取 Android 签名证书/i,
		'无法读取签名证书。请核对签名文件、别名和证书库密码。'
	],
	[
		/Failed to read key|Cannot recover key|UnrecoverableKeyException|No key with alias/i,
		'无法使用签名密钥。请核对密钥别名和密钥密码。'
	],
	[
		/No signing certificate|signing certificate .*not found|没有与描述文件匹配的有效签名证书/i,
		'请在 Mac 钥匙串中确认已导入匹配的签名证书及其私钥。'
	],
	[
		/No profiles for|requires a provisioning profile|provisioning profile .*?(?:doesn.t|does not|expired|invalid|not found|match|support)|描述文件与 Bundle ID 不匹配|描述文件已过期/i,
		'请核对 iOS 描述文件的有效期、Bundle ID、签名证书和应用能力，更新后重新选择。'
	],
	[
		/Could not resolve\s|Could not find [\w.-]+:[\w.-]+:|Could not (?:GET|HEAD|download) /i,
		'Gradle 无法获取依赖。请检查网络、仓库地址和日志中的依赖版本。'
	]
]

export function diagnose(output) {
	return rules.find(([pattern]) => pattern.test(output))?.[1]
}

export function installHint(output) {
	if (/INSTALL_FAILED_UPDATE_INCOMPATIBLE|signatures do not match/i.test(output))
		return '签名与手机上的应用不一致，请使用原签名重新打包。卸载旧应用会丢失数据。'
	if (output.includes('INSTALL_FAILED_VERSION_DOWNGRADE'))
		return '手机上的版本码更高，请提高 versionCode 后重新打包。'
	if (output.includes('INSTALL_FAILED_INSUFFICIENT_STORAGE'))
		return '手机存储空间不足，请清理后重试。'
	if (output.includes('INSTALL_FAILED_USER_RESTRICTED'))
		return '手机限制了安装，请检查 USB 安装权限并在手机上确认。'
	if (/INSTALL_FAILED_NO_MATCHING_ABIS|INSTALL_FAILED_OLDER_SDK/.test(output))
		return '请核对手机的处理器架构和 Android 版本是否符合安装包要求。'
	return output
}
