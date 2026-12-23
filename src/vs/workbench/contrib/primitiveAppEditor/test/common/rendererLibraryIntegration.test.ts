/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Renderer Library Integration of the Build (build.renderer-library-integration)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Renderer Library Integration)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { AssetKind, createAsset, IAsset } from '../../common/assetRegistry.js';
import { BuildExportConfigurationModel } from '../../common/buildExportConfiguration.js';
import { BuildAssetFileState, BuildValidationError, BuildValidationStage, IBuildAuthoringData, POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE, validateBuild } from '../../common/buildValidation.js';
import { BUILTIN_DEPLOY_TEMPLATE_ID, createDeployTemplateRegistry } from '../../common/deployProjection.js';
import { createFunctionPrimitiveExecutorCatalog } from '../../common/functionPrimitive.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { rendererContracts } from '../../common/rendererLibrary/contract.js';
import { IRendererLibraryRegistryEntry, rendererLibraryRegistry } from '../../common/rendererLibrary/registry.js';
import { rendererLibraryResources } from '../../common/rendererLibrary/rendererLibraryResources.js';
import {
	buildTargetRendererTargets,
	projectRendererLibraryFiles,
	RENDERER_LIBRARY_UI_DIRECTORY,
	rendererBuildLogNotes,
	RendererLibraryIntegrationError,
	usedCoreRendererExecutors,
	validateRendererLibraryIntegration,
} from '../../common/rendererLibraryIntegration.js';
import { createRendererBindingEntry, createRendererRegistryEntry, IRendererBindingEntry, IRendererRegistryEntry } from '../../common/rendererRegistry.js';
import { createTableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';
import { IWebProgramProjection, projectWebProgramApplicationOutput } from '../../common/webProgramProjection.js';

const TABLE = '00000000-0000-4000-8000-0000000006a1';
const ROW = '00000000-0000-4000-8000-0000000006b1';
const VALUE = '00000000-0000-4000-8000-0000000006c1';
const LABEL = '00000000-0000-4000-8000-0000000006c2';
const GAUGE = '00000000-0000-4000-8000-0000000006e1';
const TEXT = '00000000-0000-4000-8000-0000000006e2';
const SPRITE = '00000000-0000-4000-8000-0000000006e3';
const BADGE = '00000000-0000-4000-8000-0000000006e4';
const GAUGE_BINDING = '00000000-0000-4000-8000-0000000006d1';
const TEXT_BINDING = '00000000-0000-4000-8000-0000000006d2';
const SPRITE_BINDING = '00000000-0000-4000-8000-0000000006d3';
const BADGE_BINDING = '00000000-0000-4000-8000-0000000006d4';
const HERO = '00000000-0000-4000-8000-0000000006f1';
const SOUND = '00000000-0000-4000-8000-0000000006f2';
const NOW = '2026-12-16T00:00:00.000Z';
const now = () => new Date(NOW);

const BROWSER_REACT = buildTargetRendererTargets.get(POSTGRESQL_WEB_APPLICATION_OUTPUT)!;
const contractInputs = (executor: string) => rendererContracts.find(contract => contract.executor === executor)!.inputs.map(input => ({ ...input }));
const address = (column: string) => ({ address: { table_uuid: TABLE, row_uuid: ROW, column_uuid: column } });

function renderers(overrides: Partial<Record<string, { name: string; kind: string }[]>> = {}): IRendererRegistryEntry[] {
	return [
		createRendererRegistryEntry({ uuid: GAUGE, index: 0, name: 'gauge', executor: 'Gauge', inputs: overrides.Gauge ?? contractInputs('Gauge') }, undefined, now),
		createRendererRegistryEntry({ uuid: TEXT, index: 1, name: 'label', executor: 'Text', inputs: overrides.Text ?? contractInputs('Text') }, undefined, now),
		createRendererRegistryEntry({ uuid: SPRITE, index: 2, name: 'hero', executor: 'Sprite', inputs: overrides.Sprite ?? contractInputs('Sprite') }, undefined, now),
		createRendererRegistryEntry({ uuid: BADGE, index: 3, name: 'badge', executor: 'Badge', inputs: [{ name: 'value', kind: 'text' }] }, undefined, now),
	];
}

function bindings(which: readonly string[] = [GAUGE_BINDING, TEXT_BINDING, SPRITE_BINDING, BADGE_BINDING], asset = HERO): IRendererBindingEntry[] {
	const all = [
		createRendererBindingEntry({ uuid: GAUGE_BINDING, renderer: { uuid: GAUGE }, bindings: { value: address(VALUE) } }, undefined, now),
		createRendererBindingEntry({ uuid: TEXT_BINDING, renderer: { uuid: TEXT }, bindings: { value: address(LABEL) } }, undefined, now),
		createRendererBindingEntry({ uuid: SPRITE_BINDING, renderer: { uuid: SPRITE }, bindings: { position_x: address(VALUE), asset: { asset_uuid: asset } } }, undefined, now),
		createRendererBindingEntry({ uuid: BADGE_BINDING, renderer: { uuid: BADGE }, bindings: { value: address(LABEL) } }, undefined, now),
	];
	return all.filter(binding => which.includes(binding.uuid));
}

function assets(): IAsset[] {
	return [
		createAsset({ uuid: HERO, index: 0, name: 'hero', kind: AssetKind.Sprite, source: 'assets/image/hero.png' }),
		createAsset({ uuid: SOUND, index: 1, name: 'sound', kind: AssetKind.Audio, source: 'assets/audio/sound.wav' }),
	];
}

function authoring(overrides: Partial<IBuildAuthoringData> = {}): IBuildAuthoringData {
	const columns = [
		{ uuid: VALUE, index: 0, name: 'value', kind: TableColumnKind.Double, not_null: false, writable: true, searchable: false },
		{ uuid: LABEL, index: 1, name: 'label', kind: TableColumnKind.Text, not_null: false, writable: true, searchable: false },
	];
	return {
		enums: [],
		tables: [createTableRegistryEntry({ uuid: TABLE, index: 0, schema: LogicalNamespace.Items, name: 'render_check', columns, created_at: NOW })],
		relations: [],
		functions: [],
		bindings: [],
		dependencies: [],
		renderers: renderers(),
		rendererBindings: bindings(),
		assets: assets(),
		assetFiles: new Map([
			['assets/image/hero.png', { state: BuildAssetFileState.File, bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]) }],
			['assets/audio/sound.wav', { state: BuildAssetFileState.File, bytes: new Uint8Array([0x52, 0x49, 0x46, 0x46]) }],
		]),
		rawData: [{ table_uuid: TABLE, rows: [{ uuid: ROW, values: { [VALUE]: 0.5, [LABEL]: 'hello' } }] }],
		workingDirectoryPaths: ['functions/ui/application/renderers.tsx', 'functions/ui/lib/renderer-library/react/gauge.tsx'],
		executorCatalog: createFunctionPrimitiveExecutorCatalog(),
		...overrides,
	};
}

function configuration(overrides: { assets?: string[]; functions?: string[] } = {}): Record<string, unknown> {
	return {
		build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT,
		runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
		seed_data: { include: true, raw_data: { tables: [TABLE], exclude_rows: [] } },
		include: { assets: overrides.assets ?? [HERO, SOUND], functions: overrides.functions ?? ['functions/ui/application/renderers.tsx'], scripts: [], config: [] },
		output_path: 'build/out',
	};
}

function project(data: IBuildAuthoringData = authoring(), input: Record<string, unknown> = configuration()): IWebProgramProjection {
	return projectWebProgramApplicationOutput(data, input).result;
}

function file(result: IWebProgramProjection, path: string): string {
	const found = result.files.find(candidate => candidate.path === path);
	assert.ok(found, `missing ${path}`);
	return found.content;
}

/** The error `run` throws (explicit try / catch: the browser test assert treats a validation function as a class). */
function thrown(run: () => unknown): unknown {
	try {
		run();
	} catch (error) {
		return error;
	}
	assert.fail('expected an error');
}

function rejects(run: () => unknown, stage: BuildValidationStage, pattern: RegExp): void {
	const error = thrown(run);
	assert.ok(error instanceof BuildValidationError && error.stage === stage && pattern.test(error.message), String(error));
}

suite('Primitive App Editor - Renderer Library Integration (31. Renderer Library Integration)', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('the used Core executors\' projection / react sources are output to ui/lib/renderer-library/ from the Library Resource; unused executors and the backend get nothing', () => {
		const result = project(authoring({ rendererBindings: bindings([GAUGE_BINDING, BADGE_BINDING]) }));
		const library = result.files.filter(candidate => candidate.path.startsWith(RENDERER_LIBRARY_UI_DIRECTORY)).map(candidate => candidate.path);
		assert.deepStrictEqual(library, [
			'ui/lib/renderer-library/projection/gauge.ts',
			'ui/lib/renderer-library/projection/support.ts',
			'ui/lib/renderer-library/react/gauge.tsx',
			'ui/lib/renderer-library/react/support.tsx',
		]);
		const resource = (path: string) => rendererLibraryResources.find(candidate => candidate.path === path)!.content;
		assert.strictEqual(file(result, 'ui/lib/renderer-library/projection/gauge.ts'), resource('projection/typescript/gauge.ts'));
		assert.strictEqual(file(result, 'ui/lib/renderer-library/projection/support.ts'), resource('projection/typescript/support.ts'));
		// Only the relative Projection import is rewritten to the output layout; everything else is the Library source.
		const gauge = file(result, 'ui/lib/renderer-library/react/gauge.tsx');
		assert.strictEqual(gauge, resource('presentation/react/gauge.tsx').split(`from '../../projection/typescript/`).join(`from '../projection/`));
		assert.ok(gauge.includes(`from '../projection/gauge.js'`) && !gauge.includes(`from '../../projection/typescript/`));
		assert.ok(file(result, 'ui/lib/renderer-library/react/support.tsx').includes(`from '../projection/support.js'`));
		assert.ok(!result.files.some(candidate => candidate.path.startsWith('api/') && /Renderer/.test(candidate.path)), 'no Renderer in the C# API');
		assert.ok(!result.files.some(candidate => /renderer-library\/(projection|react)\/(sprite|text)\./.test(candidate.path)));
	});

	test('the Output is deterministic and every used Core executor is integrated', () => {
		const first = project();
		assert.deepStrictEqual(project(), first);
		assert.deepStrictEqual(usedCoreRendererExecutors(renderers(), bindings()), ['Gauge', 'Sprite', 'Text']);
		const paths = first.files.map(candidate => candidate.path).filter(path => path.startsWith(RENDERER_LIBRARY_UI_DIRECTORY));
		assert.deepStrictEqual(paths, ['gauge.ts', 'sprite.ts', 'support.ts', 'text.ts'].map(name => `ui/lib/renderer-library/projection/${name}`)
			.concat(['gauge.tsx', 'sprite.tsx', 'support.tsx', 'text.tsx'].map(name => `ui/lib/renderer-library/react/${name}`)));
		assert.deepStrictEqual(projectRendererLibraryFiles(['Gauge', 'Sprite', 'Text'], BROWSER_REACT).map(candidate => candidate.path), paths);
	});

	test('an Application code path colliding with a Renderer Library output path is rejected (never overwritten)', () => {
		rejects(() => project(authoring(), configuration({ functions: ['functions/ui/application/renderers.tsx', 'functions/ui/lib/renderer-library/react/gauge.tsx'] })),
			BuildValidationStage.BuildConfiguration, /functions\/ui\/lib\/renderer-library\/react\/gauge\.tsx.*collides with the generated file 'ui\/lib\/renderer-library\/react\/gauge\.tsx'/);
	});

	test('ui/lib/renderers.tsx composes Core components from the Library and Application Renderers, rejects Core registrations, and has no JSON fallback', () => {
		const renderers = file(project(), 'ui/lib/renderers.tsx');
		assert.match(renderers, /^'use client';/);
		for (const [executor, module] of [['Gauge', 'gauge'], ['Sprite', 'sprite'], ['Text', 'text']]) {
			assert.ok(renderers.includes(`import { ${executor}Renderer } from './renderer-library/react/${module}';`), executor);
			assert.ok(renderers.includes(`\t${executor}: ${executor}Renderer,`), executor);
		}
		assert.ok(renderers.includes(`export const coreRendererExecutors: readonly string[] = ["Gauge","Sprite","Text"];`));
		assert.ok(renderers.includes(`import { applicationRendererComponents, applicationRendererErrorHandler } from './application';`));
		assert.ok(renderers.includes('export class RendererRegistrationError extends Error {'));
		assert.ok(renderers.includes('throw new RendererRegistrationError(conflicts);'));
		assert.ok(renderers.includes('export { RendererResolveError };'));
		assert.ok(renderers.includes(`data-pae-renderer-registration-error={configuration.error.executors.join(' ')}`));
		assert.ok(renderers.includes('return host.onFrame(() => setState(host.state));'), 'redraw on every frame completion');
		assert.ok(renderers.includes(`import applicationDefinition from '../application.definition.json';`));
		assert.ok(!/GenericRenderer|<pre|JSON\.stringify\(values/.test(renderers));
		// Only the used executors are imported.
		const gaugeOnly = file(project(authoring({ rendererBindings: bindings([GAUGE_BINDING]) })), 'ui/lib/renderers.tsx');
		assert.ok(gaugeOnly.includes(`import { GaugeRenderer } from './renderer-library/react/gauge';`) && !gaugeOnly.includes('SpriteRenderer') && !gaugeOnly.includes('TextRenderer'));
		assert.ok(gaugeOnly.includes(`export const coreRendererExecutors: readonly string[] = ["Gauge","Sprite","Text"];`), 'a registration of an unused Core executor is still rejected');
	});

	test('a Renderer-only Application gets ui/lib/runtime/ with an empty frontend Plan; the Initial State includes the Renderer Binding rows', () => {
		const result = project();
		assert.ok(file(result, 'ui/lib/runtime/runtime.ts').length > 0);
		assert.ok(file(result, 'ui/application.definition.json').length > 0);
		const host = file(result, 'ui/lib/function-runtime.ts');
		assert.ok(!host.includes('./primitive-library/'), 'no frontend Primitive');
		assert.ok(host.includes('return loadBrowserHost({'));
		const load = file(result, 'ui/lib/primitive-host/load.ts');
		assert.ok(load.includes('for (const row of initialStateRows(options.definition, definition)) {') && load.includes('for (const renderer of list(sections.renderers).filter(isRecord)) {'));
		const page = file(result, 'ui/app/page.tsx');
		assert.match(page, /^'use client';/);
		assert.ok(page.includes('loadFrontendRuntime().then(') && page.includes('<RendererCanvas host={host} />') && page.includes('applicationRoutes.map'));
		assert.ok(!page.includes('export const dynamic'), 'a client page exports no route segment config');
		assert.ok(!result.files.some(candidate => candidate.path === 'api/BackendRuntime.cs'), 'no backend Runtime for Renderers');
	});

	test('without Renderer Bindings no Runtime is added and the page lists the Application routes only', () => {
		const result = project(authoring({ rendererBindings: [] }));
		assert.ok(!result.files.some(candidate => candidate.path.startsWith('ui/lib/runtime/')));
		const page = file(result, 'ui/app/page.tsx');
		assert.ok(!page.includes('use client') && !page.includes('RendererCanvas') && page.includes('applicationRoutes.map'));
		const renderers = file(result, 'ui/lib/renderers.tsx');
		assert.ok(!renderers.includes('application.definition.json') && renderers.includes(`const definition: RendererSection = { renderers: [], bindings: { renderers: [] } };`));
		assert.deepStrictEqual(result.files.filter(candidate => candidate.path.startsWith(RENDERER_LIBRARY_UI_DIRECTORY)).map(candidate => candidate.path),
			['ui/lib/renderer-library/projection/support.ts', 'ui/lib/renderer-library/react/support.tsx']);
	});

	test('Renderer Validate: incompatible renderer contract (inputs) of a Core executor -> stage Renderer BuildValidationError naming binding / executor / reason', () => {
		rejects(() => validateBuild(authoring({ renderers: renderers({ Gauge: [{ name: 'value', kind: 'int' }] }) }), configuration()),
			BuildValidationStage.Renderer, new RegExp(`renderer binding '${GAUGE_BINDING}' executor 'Gauge': incompatible renderer contract`));
		rejects(() => validateBuild(authoring({ renderers: renderers({ Sprite: contractInputs('Sprite').filter(input => input.name !== 'visible') }) }), configuration()),
			BuildValidationStage.Renderer, new RegExp(`renderer binding '${SPRITE_BINDING}' executor 'Sprite': incompatible renderer contract`));
		// Input order is not part of the Contract.
		assert.ok(validateBuild(authoring({ renderers: renderers({ Sprite: [...contractInputs('Sprite')].reverse() }) }), configuration()));
	});

	test('Renderer Validate: a Sprite Asset of a kind other than image | sprite -> incompatible asset kind; a missing Asset stays an Asset Validate reject', () => {
		rejects(() => validateBuild(authoring({ rendererBindings: bindings(undefined, SOUND) }), configuration()),
			BuildValidationStage.Renderer, new RegExp(`renderer binding '${SPRITE_BINDING}' executor 'Sprite': incompatible asset kind \\(input 'asset' Asset '${SOUND}' kind 'audio' is not image \\| sprite\\)`));
		const missing = '00000000-0000-4000-8000-0000000006ff';
		rejects(() => validateBuild(authoring({ rendererBindings: bindings(undefined, missing) }), configuration()), BuildValidationStage.Asset, /not in the Asset Registry/);
		rejects(() => validateBuild(authoring(), configuration({ assets: [SOUND] })), BuildValidationStage.Asset, /not in include\.assets/);
	});

	test('Renderer Validate: missing implementation (Build Target Resolve) and Renderer Library Registry Validate reject; no fallback', () => {
		const withoutReact: IRendererLibraryRegistryEntry[] = rendererLibraryRegistry.map(entry => entry.executor === 'Text' ? { ...entry, presentations: entry.presentations.filter(presentation => presentation.framework !== 'react') } : entry);
		const input = { renderers: renderers(), rendererBindings: bindings(), assets: assets(), target: BROWSER_REACT, libraryDiagnostics: [] };
		const missing = thrown(() => validateRendererLibraryIntegration({ ...input, registry: withoutReact }));
		assert.ok(missing instanceof RendererLibraryIntegrationError, String(missing));
		assert.strictEqual(missing.message, `renderer binding '${TEXT_BINDING}' executor 'Text': missing implementation (no react presentation for browser in the Renderer Library Registry)`);
		assert.throws(() => validateRendererLibraryIntegration({ ...input, libraryDiagnostics: [{ executor: 'Gauge', message: 'executor has no react presentation' }] }),
			/Renderer Library Registry Validate: Gauge: executor has no react presentation/);
		assert.throws(() => projectRendererLibraryFiles(['Text'], BROWSER_REACT, rendererLibraryResources, withoutReact), /missing implementation/);
		validateRendererLibraryIntegration(input);
	});

	test('Application Renderer executors are not interpreted by the Build: accepted and listed in the Build Log', () => {
		assert.ok(validateBuild(authoring(), configuration()));
		assert.deepStrictEqual(rendererBuildLogNotes(renderers(), bindings()), ['Application Renderer: Badge']);
		assert.deepStrictEqual(rendererBuildLogNotes(renderers(), bindings([GAUGE_BINDING])), []);
		const model = new BuildExportConfigurationModel(authoring({ workingDirectoryPaths: ['functions/ui/application/renderers.tsx'] }), createDeployTemplateRegistry([]));
		model.selectTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
		const preview = model.preview();
		assert.ok(preview.valid, JSON.stringify(preview.report));
		assert.ok(preview.buildLog.includes('Application Renderer: Badge'), JSON.stringify(preview.buildLog));
	});
});
