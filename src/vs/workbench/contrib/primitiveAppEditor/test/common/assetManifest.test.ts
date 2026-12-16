/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Target-independent Asset projection (build.asset-manifest)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Asset Resource Integration)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { VSBuffer } from '../../../../../base/common/buffer.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { joinPath } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { FileService } from '../../../../../platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '../../../../../platform/files/common/inMemoryFilesystemProvider.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import { createApplicationOutput } from '../../common/applicationOutput.js';
import {
	assetMediaType,
	assetResourceFileName,
	createAssetManifest,
	IAssetContextLayout,
	projectApplicationDefinitionAssets,
	readBuildAssetFiles,
	rejectAssetOutputCollisions,
	serializeAssetManifest,
	sha256Hex,
} from '../../common/assetManifest.js';
import { AssetKind, createAsset, IAsset } from '../../common/assetRegistry.js';
import {
	BuildAssetFileState,
	BuildValidationError,
	BuildValidationStage,
	IBuildAssetFile,
	IBuildAuthoringData,
	normalizeAssetSourcePath,
	POSTGRESQL_WEB_APPLICATION_OUTPUT,
	POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
	validateBuild,
} from '../../common/buildValidation.js';
import { createFunctionPrimitiveExecutorCatalog } from '../../common/functionPrimitive.js';
import { createRendererBindingEntry, createRendererRegistryEntry } from '../../common/rendererRegistry.js';
import { projectWebProgramApplicationOutput, WEB_PROGRAM_DEFINITION_FILE, webProgramAssetLayouts, webProgramAssetManifestFiles } from '../../common/webProgramProjection.js';
import { BuildExportConfigurationModel } from '../../common/buildExportConfiguration.js';
import { BUILTIN_DEPLOY_TEMPLATE_ID, createDeployTemplateRegistry } from '../../common/deployProjection.js';

const HERO = '00000000-0000-4000-8000-0000000003a1';
const HERO2 = '00000000-0000-4000-8000-0000000003a2';
const COPY = '00000000-0000-4000-8000-0000000003a3';
const BGM = '00000000-0000-4000-8000-0000000003a4';
const UNSELECTED = '00000000-0000-4000-8000-0000000003a5';
const GONE = '00000000-0000-4000-8000-0000000003a6';
const UNKNOWN = '00000000-0000-4000-8000-0000000003ff';
const RENDERER = '00000000-0000-4000-8000-0000000003e1';
const RBIND = '00000000-0000-4000-8000-0000000003e2';
const NOW = '2026-12-15T00:00:00.000Z';

const HERO_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const BGM_BYTES = new Uint8Array([0x4f, 0x67, 0x67, 0x53]);

function asset(uuid: string, index: number, name: string, kind: AssetKind, source: string, extra: { label?: string; metadata?: Record<string, unknown> } = {}): IAsset {
	return createAsset({ uuid, index, name, kind, source, ...extra });
}

/** Same file name `hero.png` under two directories (two UUIDs), a third Asset with the same content, audio, an unselected Asset. */
function assets(): IAsset[] {
	return [
		asset(BGM, 1, 'bgm', AssetKind.Audio, 'assets/audio/bgm.OGG', { metadata: { loop: true } }),
		asset(HERO2, 0, 'hero', AssetKind.Image, 'assets/image/ui/hero.png'),
		asset(HERO, 0, 'hero', AssetKind.Sprite, 'assets/image/hero.png', { label: 'Hero', metadata: { frames: [1, 2] } }),
		asset(COPY, 2, 'hero_copy', AssetKind.Image, 'assets/image/copy.png'),
		asset(UNSELECTED, 3, 'unused', AssetKind.Other, 'assets/other/unused.bin'),
	];
}

function files(overrides: [string, IBuildAssetFile][] = []): Map<string, IBuildAssetFile> {
	return new Map<string, IBuildAssetFile>([
		['assets/audio/bgm.OGG', { state: BuildAssetFileState.File, bytes: BGM_BYTES }],
		['assets/image/ui/hero.png', { state: BuildAssetFileState.File, bytes: new Uint8Array([9, 9]) }],
		['assets/image/hero.png', { state: BuildAssetFileState.File, bytes: HERO_BYTES }],
		['assets/image/copy.png', { state: BuildAssetFileState.File, bytes: HERO_BYTES.slice() }],
		['assets/other/unused.bin', { state: BuildAssetFileState.File, bytes: new Uint8Array([7]) }],
		...overrides,
	]);
}

function authoring(overrides: Partial<IBuildAuthoringData> = {}): IBuildAuthoringData {
	const now = () => new Date(NOW);
	return {
		tables: [],
		enums: [],
		relations: [],
		functions: [],
		bindings: [],
		dependencies: [],
		renderers: [createRendererRegistryEntry({ uuid: RENDERER, index: 0, name: 'sprite_renderer', executor: 'Sprite', inputs: [{ name: 'position_x', kind: 'double' }, { name: 'position_y', kind: 'double' }, { name: 'scale', kind: 'double' }, { name: 'visible', kind: 'bool' }, { name: 'asset', kind: 'asset' }] }, undefined, now)],
		rendererBindings: [createRendererBindingEntry({ uuid: RBIND, renderer: { uuid: RENDERER }, bindings: { asset: { asset_uuid: HERO } } }, undefined, now)],
		assets: assets(),
		missingAssets: [asset(GONE, 4, 'gone', AssetKind.Image, 'assets/image/gone.png')],
		assetFiles: files(),
		rawData: [],
		workingDirectoryPaths: [],
		executorCatalog: createFunctionPrimitiveExecutorCatalog(),
		...overrides,
	};
}

function configuration(include: readonly string[] = [HERO, HERO2, COPY, BGM]): Record<string, unknown> {
	return {
		build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT,
		runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
		seed_data: { include: false, raw_data: { tables: [], exclude_rows: [] } },
		include: { assets: include, functions: [], scripts: [], config: [] },
		output_path: 'build/app',
	};
}

/** A sample two-Context layout (the PostgreSQL Web placement itself belongs to the Build target). */
const layouts: ReadonlyMap<string, IAssetContextLayout> = new Map([
	['frontend', { resource: (name: string) => `assets/${name}`, output: (name: string) => `ui/public/assets/${name}` }],
	['backend', { resource: (name: string) => `Assets/${name}`, output: (name: string) => `api/Assets/${name}` }],
]);

function project(data: IBuildAuthoringData = authoring(), include?: readonly string[]) {
	const { configuration: config, view } = validateBuild(data, configuration(include));
	return createApplicationOutput(view, config);
}

/** try / catch (not an assert.throws validator function, which the browser unit runner's assert treats as a constructor). */
function thrownBy(run: () => unknown): unknown {
	try {
		run();
	} catch (error) {
		return error;
	}
	return undefined;
}

function rejects(run: () => unknown, pattern: RegExp, stage: BuildValidationStage = BuildValidationStage.Asset): void {
	const error = thrownBy(run);
	assert.ok(error instanceof BuildValidationError, `expected a BuildValidationError, got ${String(error)}`);
	assert.strictEqual(error.stage, stage);
	assert.match(error.message, pattern);
}

suite('Primitive App Editor - Asset projection / Manifest / Asset Resource Validate (build.asset-manifest)', () => {
	const disposables = new DisposableStore();
	teardown(() => disposables.clear());
	ensureNoDisposablesAreLeakedInTestSuite();

	test('SHA-256 matches the standard test vectors', () => {
		const text = (value: string) => new TextEncoder().encode(value);
		assert.strictEqual(sha256Hex(new Uint8Array()), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
		assert.strictEqual(sha256Hex(text('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
		assert.strictEqual(sha256Hex(text('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')), '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
		assert.strictEqual(sha256Hex(new Uint8Array(1000).fill(0x61)), '41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3');
	});

	test('media_type follows the fixed extension table; the output file name is <uuid><.ext> with a lower-case [a-z0-9]{1,16} ext only', () => {
		const table: [string, string][] = [
			['a.png', 'image/png'], ['a.JPG', 'image/jpeg'], ['a.jpeg', 'image/jpeg'], ['a.gif', 'image/gif'], ['a.webp', 'image/webp'], ['a.bmp', 'image/bmp'], ['a.svg', 'image/svg+xml'],
			['a.wav', 'audio/wav'], ['a.mp3', 'audio/mpeg'], ['a.ogg', 'audio/ogg'], ['a.ttf', 'font/ttf'], ['a.otf', 'font/otf'], ['a.woff', 'font/woff'], ['a.woff2', 'font/woff2'],
			['a.glsl', 'text/plain'], ['a.vert', 'text/plain'], ['a.frag', 'text/plain'], ['a.wgsl', 'text/plain'], ['a.bin', 'application/octet-stream'], ['noext', 'application/octet-stream'], ['.hidden', 'application/octet-stream'],
		];
		for (const [name, mediaType] of table) {
			assert.strictEqual(assetMediaType(`assets/other/${name}`), mediaType, name);
		}
		const upper = HERO.toUpperCase();
		assert.strictEqual(assetResourceFileName({ uuid: upper, source: 'assets/image/Hero.PNG' }), `${HERO}.png`);
		assert.strictEqual(assetResourceFileName({ uuid: HERO, source: 'assets/other/data' }), HERO);
		assert.strictEqual(assetResourceFileName({ uuid: HERO, source: 'assets/other/.hidden' }), HERO);
		assert.strictEqual(assetResourceFileName({ uuid: HERO, source: 'assets/other/a.tar-gz' }), HERO);
		assert.strictEqual(assetResourceFileName({ uuid: HERO, source: 'assets/other/a.abcdefghijklmnopq' }), HERO);
		assert.strictEqual(assetResourceFileName({ uuid: HERO, source: 'assets/other/a.abcdefghijklmnop' }), `${HERO}.abcdefghijklmnop`);
		assert.strictEqual(assetResourceFileName({ uuid: HERO, source: 'assets/dir.d/file' }), HERO);
	});

	test('Application Definition assets: Registry values of include.assets only, index then uuid order, no source; existing keys unchanged', () => {
		const output = project();
		assert.deepStrictEqual(projectApplicationDefinitionAssets(output.program.assets), [
			{ uuid: HERO, index: 0, name: 'hero', label: 'Hero', kind: 'sprite', metadata: { frames: [1, 2] } },
			{ uuid: HERO2, index: 0, name: 'hero', label: '', kind: 'image', metadata: {} },
			{ uuid: BGM, index: 1, name: 'bgm', label: '', kind: 'audio', metadata: { loop: true } },
			{ uuid: COPY, index: 2, name: 'hero_copy', label: '', kind: 'image', metadata: {} },
		]);

		const definition = projectWebProgramApplicationOutput(authoring(), configuration()).result.files.find(file => file.path === WEB_PROGRAM_DEFINITION_FILE)!.content;
		const parsed = JSON.parse(definition);
		assert.deepStrictEqual(Object.keys(parsed), ['tables', 'relations', 'functions', 'renderers', 'bindings', 'registry', 'assets']);
		assert.deepStrictEqual(parsed.assets.map((entry: { uuid: string }) => entry.uuid), [HERO, HERO2, BGM, COPY]);
		assert.deepStrictEqual(Object.keys(parsed.assets[0]), ['uuid', 'index', 'name', 'label', 'kind', 'metadata']);
		// No source / Working Directory path / project.sqlite, and no unselected / Missing Asset.
		assert.ok(!/assets\/|project\.sqlite|"source"/.test(JSON.stringify(parsed.assets)));
		assert.ok(!definition.includes(UNSELECTED) && !definition.includes(GONE));
		// Existing keys are the same as a Build without any selected Asset (the additive key only differs).
		const without = JSON.parse(projectWebProgramApplicationOutput(authoring({ rendererBindings: [] }), configuration([])).result.files.find(file => file.path === WEB_PROGRAM_DEFINITION_FILE)!.content);
		const withSame = JSON.parse(projectWebProgramApplicationOutput(authoring({ rendererBindings: [] }), configuration()).result.files.find(file => file.path === WEB_PROGRAM_DEFINITION_FILE)!.content);
		assert.deepStrictEqual(without.assets, []);
		for (const key of ['tables', 'relations', 'functions', 'renderers', 'bindings', 'registry']) {
			assert.deepStrictEqual(withSame[key], without[key], key);
		}
	});

	test('Manifest per Execution Context: entries in Definition order, same-name files and same content are distinct by UUID, unselected absent', () => {
		const { manifests, resources } = createAssetManifest(project().program, layouts);
		assert.deepStrictEqual([...manifests.keys()], ['backend', 'frontend']);
		const frontend = manifests.get('frontend')!;
		assert.deepStrictEqual(frontend, [
			{ uuid: HERO, kind: 'sprite', media_type: 'image/png', size: 7, sha256: sha256Hex(HERO_BYTES), resource: `assets/${HERO}.png` },
			{ uuid: HERO2, kind: 'image', media_type: 'image/png', size: 2, sha256: sha256Hex(new Uint8Array([9, 9])), resource: `assets/${HERO2}.png` },
			{ uuid: BGM, kind: 'audio', media_type: 'audio/ogg', size: 4, sha256: sha256Hex(BGM_BYTES), resource: `assets/${BGM}.ogg` },
			{ uuid: COPY, kind: 'image', media_type: 'image/png', size: 7, sha256: sha256Hex(HERO_BYTES), resource: `assets/${COPY}.png` },
		]);
		assert.deepStrictEqual(manifests.get('backend')!.map(entry => entry.resource), [`Assets/${HERO}.png`, `Assets/${HERO2}.png`, `Assets/${BGM}.ogg`, `Assets/${COPY}.png`]);
		// Same file name `hero.png` in two directories -> two UUIDs, two output paths; same content -> output per UUID (not merged).
		const paths = resources.map(resource => resource.path);
		assert.strictEqual(new Set(paths).size, 8);
		assert.ok(paths.includes(`ui/public/assets/${HERO}.png`) && paths.includes(`ui/public/assets/${HERO2}.png`) && paths.includes(`ui/public/assets/${COPY}.png`));
		assert.ok(!paths.some(path => path.includes(UNSELECTED)) && !frontend.some(entry => entry.uuid === UNSELECTED));
		// The Resource carries exactly the bytes that were hashed.
		for (const resource of resources) {
			const entry = manifests.get(resource.context)!.find(candidate => candidate.uuid === resource.uuid)!;
			assert.strictEqual(sha256Hex(resource.bytes), entry.sha256);
			assert.strictEqual(resource.bytes.byteLength, entry.size);
		}
		assert.strictEqual(resources.find(resource => resource.uuid === HERO)!.bytes, HERO_BYTES);
		rejectAssetOutputCollisions(resources, [{ path: 'ui/lib/api.ts', origin: 'generated code' }]);
	});

	test('identical input yields byte-identical Definition and Manifest, independent of Registry order', () => {
		const first = serializeAssetManifest(createAssetManifest(project().program, layouts).manifests.get('frontend')!);
		const reversed = serializeAssetManifest(createAssetManifest(project(authoring({ assets: assets().reverse(), assetFiles: new Map([...files()].reverse()) })).program, layouts).manifests.get('frontend')!);
		assert.strictEqual(first, reversed);
		assert.ok(first.startsWith('{\n\t"assets": [\n\t\t{\n\t\t\t"uuid": ') && first.endsWith(']\n}\n'));
		assert.deepStrictEqual(Object.keys(JSON.parse(first).assets[0]), ['uuid', 'kind', 'media_type', 'size', 'sha256', 'resource']);
		const definition = (data: IBuildAuthoringData) => projectWebProgramApplicationOutput(data, configuration()).result.files.find(file => file.path === WEB_PROGRAM_DEFINITION_FILE)!.content;
		assert.strictEqual(definition(authoring()), definition(authoring({ assets: assets().reverse() })));
	});

	test('Asset Resource Validate: Missing entry, missing file, directory, unreadable and unread sources reject with the asset uuid and reason', () => {
		rejects(() => validateBuild(authoring(), configuration([HERO, GONE])), new RegExp(`asset '${GONE}' is Missing: no file at source 'assets/image/gone.png'`));
		rejects(() => validateBuild(authoring({ assetFiles: files([['assets/image/hero.png', { state: BuildAssetFileState.Missing }]]) }), configuration()), new RegExp(`asset '${HERO}' source 'assets/image/hero.png' does not exist`));
		rejects(() => validateBuild(authoring({ assetFiles: files([['assets/image/copy.png', { state: BuildAssetFileState.Directory }]]) }), configuration()), new RegExp(`asset '${COPY}' .* is a directory`));
		rejects(() => validateBuild(authoring({ assetFiles: files([['assets/audio/bgm.OGG', { state: BuildAssetFileState.Unreadable, reason: 'EACCES' }]]) }), configuration()), new RegExp(`asset '${BGM}' .* could not be read: EACCES`));
		rejects(() => validateBuild(authoring({ assetFiles: undefined }), configuration([HERO])), new RegExp(`asset '${HERO}' source 'assets/image/hero.png' was not read`));
		// An unselected Asset is not validated (its file state does not matter).
		assert.ok(validateBuild(authoring({ assetFiles: files([['assets/other/unused.bin', { state: BuildAssetFileState.Missing }]]) }), configuration()));
		// A uuid unknown to the Asset Registry stays a Build Configuration Validate reject (existing rule).
		rejects(() => validateBuild(authoring(), configuration([HERO, UNKNOWN])), /not in the Asset Registry/, BuildValidationStage.BuildConfiguration);
	});

	test('Asset Resource Validate: a source that does not normalize below assets/ is rejected and not read', () => {
		const escapes = ['/etc/passwd', '../outside.png', 'assets/../functions/x.png', 'assets/image/../../x.png', 'C:/x.png', 'assets\\image\\x.png', 'functions/x.png', 'project.sqlite', 'assets'];
		for (const source of escapes) {
			assert.strictEqual(normalizeAssetSourcePath(source), undefined, source);
			const data = authoring({ assets: [asset(HERO, 0, 'hero', AssetKind.Sprite, source)], assetFiles: new Map([[source, { state: BuildAssetFileState.File, bytes: HERO_BYTES }]]) });
			rejects(() => validateBuild(data, configuration([HERO])), new RegExp(`asset '${HERO}' source .* is not a Working Directory relative path below assets/`));
		}
		assert.strictEqual(normalizeAssetSourcePath('assets/./image//hero.png'), 'assets/image/hero.png');
	});

	test('existing Asset Validate rejects are kept (Renderer Binding asset must be in the Registry and in include.assets)', () => {
		rejects(() => validateBuild(authoring(), configuration([HERO2])), /not in include\.assets/);
		const unknown = createRendererBindingEntry({ uuid: RBIND, renderer: { uuid: RENDERER }, bindings: { asset: { asset_uuid: UNKNOWN } } }, undefined, () => new Date(NOW));
		rejects(() => validateBuild(authoring({ rendererBindings: [unknown] }), configuration()), /not in the Asset Registry/);
	});

	test('output path collision (case-insensitive) with generated / Application code paths or another Asset output rejects', () => {
		const { resources } = createAssetManifest(project().program, layouts);
		rejects(() => rejectAssetOutputCollisions(resources, [{ path: `UI/Public/Assets/${HERO.toUpperCase()}.PNG`, origin: 'Application code' }]), new RegExp(`asset '${HERO}': output path 'ui/public/assets/${HERO}.png' collides with Application code`));
		rejects(() => rejectAssetOutputCollisions([...resources, { path: 'ui/lib/asset-manifest.json' }], [{ path: 'ui/lib/Asset-Manifest.json', origin: 'generated code' }]), /Asset Manifest: output path .* collides with generated code/);
		rejects(() => rejectAssetOutputCollisions([{ path: 'a/X.png', uuid: HERO }, { path: 'a/x.PNG', uuid: HERO2 }], []), new RegExp(`asset '${HERO2}'.*collides with asset '${HERO}' output`));
		const missingContent = { assets: [assets()[2]], assetContents: new Map<string, Uint8Array>() };
		rejects(() => createAssetManifest(missingContent, layouts), new RegExp(`asset '${HERO}' .* was not read`));
	});

	test('Build (validateBuild + PostgreSQL Web projection) rejects an Asset output path colliding, ignoring case, with Application code or a generated path as a stage Asset error', () => {
		const withCode = (path: string) => {
			const data = authoring({ workingDirectoryPaths: [path] });
			return { data, input: { ...configuration(), include: { assets: [HERO, HERO2, COPY, BGM], functions: [path], scripts: [], config: [] } } };
		};
		// functions/ui/<rest> maps to ui/<rest> (Application Code Integration): equal to the frontend Resource of HERO but for case.
		const resource = withCode(`functions/ui/public/assets/${HERO.toUpperCase()}.PNG`);
		rejects(() => projectWebProgramApplicationOutput(resource.data, resource.input), new RegExp(`asset '${HERO}': output path 'ui/public/assets/${HERO}\\.png' collides with Application code 'functions/ui/public/assets/${HERO.toUpperCase()}\\.PNG'`));
		const manifest = withCode('functions/ui/lib/Asset-Manifest.json');
		rejects(() => projectWebProgramApplicationOutput(manifest.data, manifest.input), /Asset Manifest: output path 'ui\/lib\/asset-manifest\.json' collides with Application code 'functions\/ui\/lib\/Asset-Manifest\.json'/);
		// The Build / Export Surface reports the same reject at the Asset stage (Export preview runs the Build).
		const model = new BuildExportConfigurationModel(resource.data, createDeployTemplateRegistry([]));
		model.selectTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
		const { report } = model.preview();
		assert.deepStrictEqual([report.valid, report.stage], [false, BuildValidationStage.Asset]);
		assert.match(report.diagnostics[0], new RegExp(`asset '${HERO}': output path .* collides with Application code`));
		// Not colliding (another name under ui/public/assets/, or the Asset not selected): the Build passes.
		const other = withCode('functions/ui/public/assets/logo.png');
		assert.ok(projectWebProgramApplicationOutput(other.data, other.input));
		const unselected = withCode(`functions/ui/public/assets/${UNSELECTED}.bin`);
		assert.ok(projectWebProgramApplicationOutput(unselected.data, unselected.input));
		// Every generated code path stays free of Asset outputs: below the Asset layout only the Manifests (text files) and the Resources (binary) appear.
		const files = projectWebProgramApplicationOutput(authoring(), configuration()).result.files.map(file => file.path.toLowerCase());
		const manifests = [...webProgramAssetManifestFiles.values()].map(path => path.toLowerCase());
		assert.ok(manifests.every(path => files.includes(path)) && !files.some(path => !manifests.includes(path) && (path.startsWith('ui/public/assets/') || path.startsWith('api/assets/'))));
		assert.deepStrictEqual([...webProgramAssetLayouts.keys()], ['frontend', 'backend']);
	});

	test('readBuildAssetFiles reads each source once through IFileService: file bytes, missing, directory; escaping sources are not read', async () => {
		const fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('mem', disposables.add(new InMemoryFileSystemProvider())));
		const root = URI.from({ scheme: 'mem', path: '/project' });
		await fileService.writeFile(joinPath(root, 'assets', 'image', 'hero.png'), VSBuffer.wrap(HERO_BYTES));
		await fileService.createFolder(joinPath(root, 'assets', 'image', 'dir.png'));
		await fileService.writeFile(joinPath(root, 'secret.png'), VSBuffer.fromString('x'));
		const read = await readBuildAssetFiles(fileService, root, [
			{ source: 'assets/image/hero.png' }, { source: 'assets/image/hero.png' }, { source: 'assets/image/none.png' }, { source: 'assets/image/dir.png' }, { source: 'assets/../secret.png' },
		]);
		assert.deepStrictEqual([...read.keys()], ['assets/image/hero.png', 'assets/image/none.png', 'assets/image/dir.png']);
		const hero = read.get('assets/image/hero.png')!;
		assert.ok(hero.state === BuildAssetFileState.File && sha256Hex(hero.bytes) === sha256Hex(HERO_BYTES));
		assert.deepStrictEqual(read.get('assets/image/none.png'), { state: BuildAssetFileState.Missing });
		assert.deepStrictEqual(read.get('assets/image/dir.png'), { state: BuildAssetFileState.Directory });
		// The read result feeds the Build: the hashed bytes are those of the Working Directory file.
		const data = authoring({ assets: [asset(HERO, 0, 'hero', AssetKind.Sprite, 'assets/image/hero.png')], assetFiles: read });
		const { manifests } = createAssetManifest(project(data, [HERO]).program, layouts);
		assert.strictEqual(manifests.get('frontend')![0].sha256, sha256Hex(HERO_BYTES));
	});
});
