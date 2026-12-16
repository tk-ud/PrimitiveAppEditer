/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - PostgreSQL Web Application Output Asset delivery (build.asset-web-integration)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Asset Resource Integration)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { sha256Hex } from '../../common/assetManifest.js';
import { AssetKind, createAsset, IAsset } from '../../common/assetRegistry.js';
import { BuildExportConfigurationModel, isBuildExportAssetFile } from '../../common/buildExportConfiguration.js';
import { IBuildExportFileSystem, writeBuildExport } from '../../common/buildExportWriter.js';
import {
	BuildAssetFileState,
	BuildValidationError,
	BuildValidationStage,
	IBuildAssetFile,
	IBuildAuthoringData,
	POSTGRESQL_WEB_APPLICATION_OUTPUT,
	POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
} from '../../common/buildValidation.js';
import { BUILTIN_DEPLOY_TEMPLATE_ID, createDeployTemplateRegistry } from '../../common/deployProjection.js';
import { createFunctionPrimitiveExecutorCatalog } from '../../common/functionPrimitive.js';
import { createRendererBindingEntry, createRendererRegistryEntry } from '../../common/rendererRegistry.js';
import { projectWebProgramApplicationOutput, WEB_PROGRAM_API_ASSET_RESOLVER_FILE, WEB_PROGRAM_UI_ASSETS_FILE } from '../../common/webProgramProjection.js';

const HERO = '00000000-0000-4000-8000-0000000004a1';
const HERO_UI = '00000000-0000-4000-8000-0000000004a2';
const UNSELECTED = '00000000-0000-4000-8000-0000000004a3';
const UNKNOWN = '00000000-0000-4000-8000-0000000004ff';
const RENDERER = '00000000-0000-4000-8000-0000000004e1';
const RBIND = '00000000-0000-4000-8000-0000000004e2';
const NOW = '2026-12-15T00:00:00.000Z';

/** Every byte value: a text conversion anywhere between the read and the write would change the content. */
const HERO_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, ...Array.from({ length: 256 }, (_, i) => i)]);
const HERO_UI_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe, 0x00]);

function assets(): IAsset[] {
	return [
		createAsset({ uuid: HERO, index: 0, name: 'hero', label: 'Hero', kind: AssetKind.Sprite, source: 'assets/image/hero.png', metadata: { frames: 1 } }),
		createAsset({ uuid: HERO_UI, index: 1, name: 'hero', kind: AssetKind.Image, source: 'assets/image/ui/hero.png' }),
		createAsset({ uuid: UNSELECTED, index: 2, name: 'unused', kind: AssetKind.Other, source: 'assets/other/unused.bin' }),
	];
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
		renderers: [createRendererRegistryEntry({ uuid: RENDERER, index: 0, name: 'hero_sprite', executor: 'Sprite', inputs: [{ name: 'position_x', kind: 'double' }, { name: 'position_y', kind: 'double' }, { name: 'scale', kind: 'double' }, { name: 'visible', kind: 'bool' }, { name: 'asset', kind: 'asset' }] }, undefined, now)],
		rendererBindings: [createRendererBindingEntry({ uuid: RBIND, renderer: { uuid: RENDERER }, bindings: { asset: { asset_uuid: HERO } } }, undefined, now)],
		assets: assets(),
		assetFiles: new Map<string, IBuildAssetFile>([
			['assets/image/hero.png', { state: BuildAssetFileState.File, bytes: HERO_BYTES }],
			['assets/image/ui/hero.png', { state: BuildAssetFileState.File, bytes: HERO_UI_BYTES }],
			['assets/other/unused.bin', { state: BuildAssetFileState.File, bytes: new Uint8Array([1]) }],
		]),
		rawData: [],
		workingDirectoryPaths: [],
		executorCatalog: createFunctionPrimitiveExecutorCatalog(),
		...overrides,
	};
}

function configuration(include: readonly string[] = [HERO, HERO_UI], deploy = false): Record<string, unknown> {
	return {
		build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT,
		runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
		seed_data: { include: false, raw_data: { tables: [], exclude_rows: [] } },
		include: { assets: include, functions: [], scripts: [], config: [] },
		output_path: 'build/app',
		...(deploy ? { deploy: { template_id: BUILTIN_DEPLOY_TEMPLATE_ID, host: 'linux' } } : {}),
	};
}

function project(data: IBuildAuthoringData = authoring(), include?: readonly string[]) {
	return projectWebProgramApplicationOutput(data, configuration(include)).result;
}

function file(result: ReturnType<typeof project>, path: string): string {
	const found = result.files.find(candidate => candidate.path === path);
	assert.ok(found, `missing generated file ${path}`);
	return found.content;
}

/** In-memory Working Directory recording the raw bytes of every write. */
class BytesFileSystem implements IBuildExportFileSystem {
	readonly text = new Map<string, string>();
	readonly bytes = new Map<string, Uint8Array>();
	async exists(path: string): Promise<boolean> { return this.text.has(path) || this.bytes.has(path); }
	async write(path: string, content: string): Promise<void> { this.text.set(path, content); }
	async writeBytes(path: string, bytes: Uint8Array): Promise<void> { this.bytes.set(path, bytes.slice()); }
	async copy(): Promise<void> { throw new Error('no Application code in this test'); }
}

suite('Primitive App Editor - PostgreSQL Web Application Output Asset delivery (build.asset-web-integration)', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('Resources: ui/public/assets/<uuid><.ext> and api/Assets/<uuid><.ext> carry the source bytes; Manifests list the selected Assets only', () => {
		const result = project();
		assert.deepStrictEqual(result.assets.map(asset => [asset.path, asset.uuid]), [
			[`api/Assets/${HERO}.png`, HERO],
			[`api/Assets/${HERO_UI}.png`, HERO_UI],
			[`ui/public/assets/${HERO}.png`, HERO],
			[`ui/public/assets/${HERO_UI}.png`, HERO_UI],
		]);
		for (const asset of result.assets) {
			assert.deepStrictEqual([...asset.bytes], [...(asset.uuid === HERO ? HERO_BYTES : HERO_UI_BYTES)], asset.path);
		}
		const frontend = JSON.parse(file(result, 'ui/lib/asset-manifest.json')).assets;
		const backend = JSON.parse(file(result, 'api/Assets/asset-manifest.json')).assets;
		assert.deepStrictEqual(frontend.map((entry: { resource: string }) => entry.resource), [`assets/${HERO}.png`, `assets/${HERO_UI}.png`]);
		assert.deepStrictEqual(backend.map((entry: { resource: string }) => entry.resource), [`Assets/${HERO}.png`, `Assets/${HERO_UI}.png`]);
		assert.deepStrictEqual(frontend.map((entry: { sha256: string }) => entry.sha256), [sha256Hex(HERO_BYTES), sha256Hex(HERO_UI_BYTES)]);
		// The unselected Asset is nowhere in the Output.
		assert.ok(!result.assets.some(asset => asset.uuid === UNSELECTED) && !result.files.some(candidate => candidate.path.includes(UNSELECTED) || candidate.content.includes(UNSELECTED)));
	});

	test('no selected Asset: empty Manifests, no Resource; the resolvers are still generated (every uuid is unknown)', () => {
		const result = project(authoring({ rendererBindings: [] }), []);
		assert.deepStrictEqual(result.assets, []);
		assert.deepStrictEqual(JSON.parse(file(result, 'ui/lib/asset-manifest.json')), { assets: [] });
		assert.deepStrictEqual(JSON.parse(file(result, 'api/Assets/asset-manifest.json')), { assets: [] });
		assert.match(file(result, WEB_PROGRAM_UI_ASSETS_FILE), /const registry: [^\n]+ = \{\};/);
		assert.ok(file(result, WEB_PROGRAM_API_ASSET_RESOLVER_FILE).includes('public interface IAssetResolver'));
	});

	test('ui/lib/assets.ts: resolveAsset(uuid) -> descriptor from the frontend Manifest + Definition Registry values, basePath-aware url, AssetResolveError for an unknown uuid', () => {
		const assetsTs = file(project(), WEB_PROGRAM_UI_ASSETS_FILE);
		assert.ok(assetsTs.includes(`import manifest from './asset-manifest.json';`));
		assert.ok(assetsTs.includes('export function resolveAsset(uuid: string): AssetDescriptor {'));
		assert.ok(assetsTs.includes('export class AssetResolveError extends Error {'));
		assert.ok(assetsTs.includes('throw new AssetResolveError(String(uuid));'));
		assert.ok(assetsTs.includes('url: `${basePath}/${entry.resource}`') && assetsTs.includes(`const basePath: string = process.env.__NEXT_ROUTER_BASEPATH ?? '';`));
		const descriptor = /export interface AssetDescriptor \{([\s\S]*?)\n\}/.exec(assetsTs)![1];
		assert.deepStrictEqual([...descriptor.matchAll(/readonly (\w+):/g)].map(match => match[1]), ['uuid', 'kind', 'name', 'label', 'metadata', 'media_type', 'size', 'sha256', 'url']);
		const registry = JSON.parse(/const registry: [^=]+= ([\s\S]*?);\n/.exec(assetsTs)![1]);
		assert.deepStrictEqual(registry, { [HERO]: { name: 'hero', label: 'Hero', metadata: { frames: 1 } }, [HERO_UI]: { name: 'hero', label: '', metadata: {} } });
		// No Working Directory path, project.sqlite or fallback.
		assert.ok(!/assets\/image|project\.sqlite|fallback\(/.test(assetsTs));
	});

	test('ui/lib/renderers.tsx hands asset inputs to the Renderers through resolveAsset (resolved descriptor); an unresolved Asset is a render error notified to the Application', () => {
		const result = project();
		const renderers = file(result, 'ui/lib/renderers.tsx');
		assert.ok(renderers.includes(`import { AssetResolveError, resolveAsset } from './assets';`));
		// Core Renderer: the Projection Host resolves the Asset (resource = url); an unknown uuid cannot be resolved (Projection failure).
		assert.ok(renderers.includes('return Object.freeze({ uuid: asset.uuid, kind: asset.kind, resource: asset.url });'));
		assert.ok(renderers.includes('if (error instanceof AssetResolveError) {'));
		// Application Renderer: the resolveAsset descriptor, never the bare asset_uuid.
		assert.ok(renderers.includes(`values[name] = hasOwn(input, 'asset_uuid') ? resolveAsset((input as { readonly asset_uuid: string }).asset_uuid)`));
		assert.ok(renderers.includes('applicationRendererErrorHandler?.(binding_uuid, executor, reason);'));
		// Without Application renderers no handler is registered; with them the optional onRendererError export is the handler.
		assert.ok(file(result, 'ui/lib/application.ts').includes('export const applicationRendererErrorHandler: RendererErrorListener | undefined = undefined;'));
		const withRenderers = projectWebProgramApplicationOutput(authoring({ workingDirectoryPaths: ['functions/ui/application/renderers.tsx'] }), { ...configuration(), include: { assets: [HERO, HERO_UI], functions: ['functions/ui/application/renderers.tsx'], scripts: [], config: [] } }).result;
		const application = file(withRenderers, 'ui/lib/application.ts');
		assert.ok(application.includes(`import * as applicationRendererModule from '../application/renderers';`));
		assert.ok(application.includes(`applicationRendererMembers['onRendererError']`));
	});

	test('api: IAssetResolver (DI) over the publish base directory, AssetNotFoundException, Assets/ copied to the publish output, no Asset HTTP endpoint', () => {
		const result = project();
		const resolver = file(result, WEB_PROGRAM_API_ASSET_RESOLVER_FILE);
		assert.ok(resolver.includes('public interface IAssetResolver') && resolver.includes('AssetDescriptor Resolve(string uuid);'));
		assert.ok(resolver.includes('public Stream OpenRead() => File.OpenRead(path);'));
		assert.ok(resolver.includes('throw new AssetNotFoundException(uuid ?? string.Empty)'));
		assert.ok(resolver.includes('public const string ManifestPath = "Assets/asset-manifest.json";'));
		const program = file(result, 'api/Program.cs');
		assert.ok(program.includes('builder.Services.AddSingleton<IAssetResolver>(services => new AssetResolver(AppContext.BaseDirectory, services.GetRequiredService<ApplicationDefinition>()));'));
		assert.ok(program.includes('app.Services.GetRequiredService<IAssetResolver>();'));
		assert.ok(!/Map\w*\("\/(api\/)?assets/i.test(program), 'no Asset HTTP endpoint');
		const csproj = file(result, 'api/PrimitiveApplication.Api.csproj');
		assert.ok(csproj.includes('<Content Include="Assets/**" CopyToOutputDirectory="PreserveNewest" CopyToPublishDirectory="PreserveNewest" />'));
		assert.ok(csproj.includes('<Content Remove="Assets/**" />') && csproj.includes('<None Remove="Assets/**" />'));
	});

	test('rebuild from the same input is byte-identical (Manifests, Resources, resolvers); no Output refers to a source path or project.sqlite', () => {
		const first = project();
		const second = project(authoring({ assets: assets().reverse() }));
		assert.deepStrictEqual(second.files, first.files);
		assert.deepStrictEqual(second.assets.map(asset => [asset.path, [...asset.bytes]]), first.assets.map(asset => [asset.path, [...asset.bytes]]));
		for (const candidate of first.files) {
			assert.ok(!/assets\/image\/|assets\/other\/|project\.sqlite/.test(candidate.content), candidate.path);
		}
	});

	test('Build / Export writes the Resources byte for byte under output_path; the Scaffold never takes an Asset path', async () => {
		const model = new BuildExportConfigurationModel(authoring(), createDeployTemplateRegistry([]));
		model.selectTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
		// The Build / Export selection Control: the third Asset is not selected.
		await model.setAsset(UNSELECTED, false);
		const preview = model.preview();
		assert.strictEqual(preview.valid, true, preview.report.diagnostics.join('\n'));
		const assetFiles = preview.plan.filter(isBuildExportAssetFile);
		assert.ok(assetFiles.length > 0 && assetFiles.every(planned => planned.path.startsWith(`${model.outputPath}/`)));
		const fileSystem = new BytesFileSystem();
		await writeBuildExport(preview.plan, fileSystem, () => { });
		const output = model.outputPath;
		assert.deepStrictEqual([...fileSystem.bytes.get(`${output}/ui/public/assets/${HERO}.png`)!], [...HERO_BYTES]);
		assert.deepStrictEqual([...fileSystem.bytes.get(`${output}/api/Assets/${HERO_UI}.png`)!], [...HERO_UI_BYTES]);
		assert.ok(fileSystem.text.has(`${output}/ui/lib/asset-manifest.json`) && fileSystem.text.has(`${output}/api/Assets/asset-manifest.json`));
		const written = [...fileSystem.text.keys(), ...fileSystem.bytes.keys()];
		assert.deepStrictEqual(written.filter(path => path.includes(UNSELECTED)), []);
		// A second Export of the same input writes the same bytes again (Derived files are regenerated).
		const again = new BytesFileSystem();
		await writeBuildExport(model.preview().plan, again, () => { });
		assert.deepStrictEqual([...again.bytes].map(([path, bytes]) => [path, sha256Hex(bytes)]), [...fileSystem.bytes].map(([path, bytes]) => [path, sha256Hex(bytes)]));
	});

	test('references outside include.assets / Missing / an unknown Asset still reject at the Asset stage before anything is generated', () => {
		const rejects = (run: () => unknown, pattern: RegExp) => {
			let error: unknown;
			try {
				run();
			} catch (caught) {
				error = caught;
			}
			assert.ok(error instanceof BuildValidationError && error.stage === BuildValidationStage.Asset, String(error));
			assert.match(error.message, pattern);
		};
		rejects(() => project(authoring(), [HERO_UI]), /not in include\.assets/);
		rejects(() => project(authoring({ assets: assets().slice(1), missingAssets: [assets()[0]] })), new RegExp(`asset '${HERO}' is Missing`));
		rejects(() => project(authoring({ rendererBindings: [createRendererBindingEntry({ uuid: RBIND, renderer: { uuid: RENDERER }, bindings: { asset: { asset_uuid: UNKNOWN } } }, undefined, () => new Date(NOW))] }), [HERO]), /not in the Asset Registry/);
	});
});
