import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Xcode 原生工程格式；只生成本次构建所需的 target，无需额外工程生成器。
export function writeProject(dir, targets, deploymentTarget) {
	const objects = {}
	const path = join(dir, 'PackX.xcodeproj')
	const add = (isa, fields) => {
		const id = (Object.keys(objects).length + 1).toString(16).padStart(24, '0').toUpperCase()
		objects[id] = { isa, ...fields }
		return id
	}
	const file = (path, type, tree = '<absolute>') =>
		add('PBXFileReference', {
			path,
			sourceTree: /^(System|usr)\//.test(path) ? 'SDKROOT' : tree,
			...(type ? { lastKnownFileType: type } : {})
		})
	const products = add('PBXGroup', { children: [], name: 'Products', sourceTree: '<group>' })
	const group = add('PBXGroup', { children: [products], sourceTree: '<group>' })
	const configs = (settings) =>
		add('XCConfigurationList', {
			buildConfigurations: ['Debug', 'Release'].map((name) =>
				add('XCBuildConfiguration', { name, buildSettings: settings })
			),
			defaultConfigurationIsVisible: 0,
			defaultConfigurationName: 'Release'
		})
	const project = add('PBXProject', {
		attributes: { LastUpgradeCheck: '2600' },
		buildConfigurationList: configs({
			IPHONEOS_DEPLOYMENT_TARGET: deploymentTarget,
			SDKROOT: 'iphoneos',
			SWIFT_VERSION: '5.0',
			CLANG_ENABLE_MODULES: 'YES',
			CLANG_ENABLE_OBJC_ARC: 'YES'
		}),
		compatibilityVersion: 'Xcode 14.0',
		developmentRegion: 'en',
		knownRegions: ['en', 'Base'],
		mainGroup: group,
		productRefGroup: products,
		projectDirPath: '',
		projectRoot: '',
		targets: []
	})
	const appName = targets.find((t) => t.name === 'PackX' || t.name === 'UniAppX')?.name
	if (!appName) throw new Error('iOS 工程缺少主应用 target')
	const refs = new Map()
	for (const target of targets) {
		const app = target.name === appName
		const product = file(
			target.name + (app ? '.app' : '.framework'),
			app ? 'wrapper.application' : 'wrapper.framework',
			'BUILT_PRODUCTS_DIR'
		)
		objects[products].children.push(product)
		const id = add('PBXNativeTarget', {
			buildConfigurationList: configs({
				PRODUCT_NAME: target.name,
				PRODUCT_BUNDLE_IDENTIFIER: 'dev.taopackx.' + target.name,
				DEFINES_MODULE: 'YES',
				GENERATE_INFOPLIST_FILE: 'YES',
				SWIFT_OPTIMIZATION_LEVEL: '-O',
				ENABLE_USER_SCRIPT_SANDBOXING: 'NO',
				OTHER_LDFLAGS: ['$(inherited)', '-ObjC', '-lc++', '-lz', '-lsqlite3'],
				LD_RUNPATH_SEARCH_PATHS: [
					'$(inherited)',
					'@executable_path/Frameworks',
					'@loader_path/Frameworks'
				],
				TARGETED_DEVICE_FAMILY: '1,2',
				SUPPORTED_PLATFORMS: 'iphoneos',
				SUPPORTS_MACCATALYST: 'NO',
				ARCHS: 'arm64',
				...(app
					? {}
					: {
							SKIP_INSTALL: 'YES',
							CODE_SIGNING_ALLOWED: 'NO',
							BUILD_LIBRARY_FOR_DISTRIBUTION: 'YES',
							ENABLE_MODULE_VERIFIER: 'NO',
							SWIFT_INSTALL_OBJC_HEADER: 'YES'
						}),
				...target.settings
			}),
			buildPhases: [],
			buildRules: [],
			dependencies: [],
			name: target.name,
			productName: target.name,
			productReference: product,
			productType: 'com.apple.product-type.' + (app ? 'application' : 'framework')
		})
		refs.set(target.name, { id, product })
		objects[project].targets.push(id)
	}
	for (const target of targets) {
		const { id } = refs.get(target.name)
		const build = (ref, settings) =>
			add('PBXBuildFile', { fileRef: ref, ...(settings ? { settings } : {}) })
		const phase = (isa, files, extra = {}) => {
			objects[id].buildPhases.push(
				add(isa, {
					buildActionMask: 2147483647,
					files,
					runOnlyForDeploymentPostprocessing: 0,
					...extra
				})
			)
		}
		phase(
			'PBXSourcesBuildPhase',
			target.sources.map((p) => build(file(p)))
		)
		phase(
			'PBXResourcesBuildPhase',
			target.resources.map((p) =>
				build(
					file(
						p,
						p.endsWith('.xcassets')
							? 'folder.assetcatalog'
							: p.endsWith('.bundle')
								? 'wrapper.plug-in'
								: undefined
					)
				)
			)
		)
		const libraries = target.libraries.map((p) => file(p))
		for (const name of target.depends) {
			const dep = refs.get(name)
			if (!dep) throw new Error(target.name + ' 缺少 iOS 插件依赖 ' + name)
			libraries.push(dep.product)
			objects[id].dependencies.push(
				add('PBXTargetDependency', {
					target: dep.id,
					targetProxy: add('PBXContainerItemProxy', {
						containerPortal: project,
						proxyType: 1,
						remoteGlobalIDString: dep.id,
						remoteInfo: name
					})
				})
			)
		}
		phase(
			'PBXFrameworksBuildPhase',
			libraries.map((r) => build(r))
		)
		if (target.name === appName) {
			phase(
				'PBXCopyFilesBuildPhase',
				[
					...target.embed.map((p) => file(p)),
					...target.depends.map((n) => refs.get(n).product)
				].map((r) => build(r, { ATTRIBUTES: ['CodeSignOnCopy', 'RemoveHeadersOnCopy'] })),
				{ dstPath: '', dstSubfolderSpec: 10, name: 'Embed Frameworks' }
			)
		}
	}
	function encode(value) {
		if (Array.isArray(value)) return '(' + value.map(encode).join(',') + ')'
		if (value && typeof value === 'object')
			return (
				'{' +
				Object.entries(value)
					.map(([k, v]) => JSON.stringify(k) + '=' + encode(v) + ';')
					.join('\n') +
				'}'
			)
		return JSON.stringify(value)
	}
	mkdirSync(path, { recursive: true })
	writeFileSync(
		join(path, 'project.pbxproj'),
		'// !$*UTF8*$!\n' +
			encode({
				archiveVersion: 1,
				classes: {},
				objectVersion: 56,
				objects,
				rootObject: project
			})
	)
	const app = refs.get(appName)
	const schemes = join(path, 'xcshareddata/xcschemes')
	mkdirSync(schemes, { recursive: true })
	writeFileSync(
		join(schemes, 'PackX-Archive.xcscheme'),
		`<?xml version="1.0" encoding="UTF-8"?>
<Scheme LastUpgradeVersion="2600" version="1.7">
  <BuildAction parallelizeBuildables="YES" buildImplicitDependencies="YES"><BuildActionEntries>
    <BuildActionEntry buildForTesting="YES" buildForRunning="YES" buildForProfiling="YES" buildForArchiving="YES" buildForAnalyzing="YES"><BuildableReference BuildableIdentifier="primary" BlueprintIdentifier="${app.id}" BuildableName="${appName}.app" BlueprintName="${appName}" ReferencedContainer="container:PackX.xcodeproj"/></BuildActionEntry>
  </BuildActionEntries></BuildAction>
  <TestAction buildConfiguration="Debug" selectedDebuggerIdentifier="Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier="Xcode.DebuggerFoundation.Launcher.LLDB" shouldUseLaunchSchemeArgsEnv="YES"/>
  <LaunchAction buildConfiguration="Debug" selectedDebuggerIdentifier="Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier="Xcode.DebuggerFoundation.Launcher.LLDB" launchStyle="0" useCustomWorkingDirectory="NO" ignoresPersistentStateOnLaunch="NO" debugServiceExtension="internal" allowLocationSimulation="YES"/>
  <ProfileAction buildConfiguration="Release" shouldUseLaunchSchemeArgsEnv="YES" savedToolIdentifier="" useCustomWorkingDirectory="NO" debugDocumentVersioning="YES"/>
  <AnalyzeAction buildConfiguration="Debug"/>
  <ArchiveAction buildConfiguration="Release" revealArchiveInOrganizer="NO"/>
</Scheme>
`
	)
	return path
}
