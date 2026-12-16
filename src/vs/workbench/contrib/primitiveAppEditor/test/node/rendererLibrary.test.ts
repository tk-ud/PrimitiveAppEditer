/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Renderer Contract / Renderer Library Registry / Renderer Conformance editor runner (renderer.library-contract,
 *  renderer.library-react: react Presentation registration, Library Resource and dependency rule)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (27. Renderer Library, 27. Renderer Library Registry,
 *  27. Renderer Conformance, 27. Application Canvas Projection)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { readdirSync, readFileSync } from 'fs';
import { join, resolve } from '../../../../../base/common/path.js';
import { FileAccess } from '../../../../../base/common/network.js';
import { hasKey } from '../../../../../base/common/types.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { AssetKind, createAsset } from '../../common/assetRegistry.js';
import { debugCanvasViewport, IDebugCanvas, layoutDebugCanvas } from '../../common/debugViewer.js';
import { createPrimitiveRendererExecutorCatalog, primitiveRendererDefinitions, validateCoreRendererLibrary } from '../../common/rendererPrimitive.js';
import { IRendererProjectionInput, RendererRuntimeError } from '../../common/rendererRuntime.js';
import {
	comparableRendererProjection, IRendererConformanceCase, IRendererConformanceVectorFile, isRendererConformanceError,
	rendererConformanceCategory, validateRendererConformanceVectorFile,
} from '../../common/rendererLibrary/conformance.js';
import { IRendererPresentationSemantics, rendererCanvas, rendererContracts } from '../../common/rendererLibrary/contract.js';
import { IRendererAssetDescriptor, RendererInputs, RendererProjectionError } from '../../common/rendererLibrary/projection/typescript/support.js';
import {
	IRendererLibraryRegistryEntry, IRendererLibraryValidateContext, RendererLibraryResolveFailure, rendererLibraryRegistry,
	rendererLibraryTypescriptModules, resolveRendererPresentation, resolveRendererProjection, resolveRendererProjectionImplementation,
	validateRendererLibraryRegistry,
} from '../../common/rendererLibrary/registry.js';
import { rendererLibraryResources } from '../../common/rendererLibrary/rendererLibraryResources.js';

/** rendererLibrary/ in the source tree (the test may run from out/, where only compiled JavaScript exists). */
const libraryDir = resolve(FileAccess.asFileUri('vs/workbench/contrib/primitiveAppEditor/common/rendererLibrary').fsPath)
	.replaceAll('\\', '/').replace('/out/vs/', '/src/vs/');

const catalogExecutors = primitiveRendererDefinitions.map(definition => definition.executor);

function context(overrides: Partial<IRendererLibraryValidateContext> = {}): IRendererLibraryValidateContext {
	return {
		resources: rendererLibraryResources, catalogExecutors, contracts: rendererContracts, definitions: primitiveRendererDefinitions,
		typescriptModules: rendererLibraryTypescriptModules, ...overrides,
	};
}

function withEntry(executor: string, change: (entry: IRendererLibraryRegistryEntry) => IRendererLibraryRegistryEntry): IRendererLibraryRegistryEntry[] {
	return rendererLibraryRegistry.map(entry => entry.executor === executor ? change(entry) : entry);
}

function messages(registry: readonly IRendererLibraryRegistryEntry[], overrides: Partial<IRendererLibraryValidateContext> = {}): string[] {
	return validateRendererLibraryRegistry(registry, context(overrides)).map(diagnostic => `${diagnostic.executor}: ${diagnostic.message}`);
}

function listSources(dir: string, extension: string): string[] {
	return readdirSync(dir, { recursive: true, withFileTypes: true })
		.filter(entry => entry.isFile() && entry.name.endsWith(extension))
		.map(entry => join(entry.parentPath, entry.name));
}

function readVectorFiles(): { readonly file: string; readonly raw: unknown }[] {
	const dir = join(libraryDir, 'vectors');
	return readdirSync(dir).filter(name => name.endsWith('.json')).sort().map(file => ({ file, raw: JSON.parse(readFileSync(join(dir, file), 'utf8')) }));
}

/** The Host resource a vector runner hands to the Projection (Host specific; never compared with the vectors). */
const vectorResource = (uuid: string) => `vector-resource:${uuid}`;

function vectorHost(item: IRendererConformanceCase) {
	const assets = new Map((item.assets ?? []).map(asset => [asset.uuid, asset]));
	return {
		resolveAsset: (uuid: string): IRendererAssetDescriptor | undefined => {
			const asset = assets.get(uuid);
			return asset ? { uuid: asset.uuid, kind: asset.kind, resource: vectorResource(asset.uuid) } : undefined;
		},
	};
}

/** The Presentation semantics the Debug Viewer Application Canvas (workbench-dom) draws for one Projection (identity camera). */
function presentationOf(executor: string, output: unknown): { readonly semantics: IRendererPresentationSemantics; readonly image: string | undefined } {
	const canvas: IDebugCanvas = {
		camera: rendererCanvas.identityCamera,
		items: [{ binding_uuid: '00000000-0000-4000-8000-00000000b001', renderer_uuid: '00000000-0000-4000-8000-00000000c001', executor, output, entities: [] }],
	};
	const [item] = layoutDebugCanvas(canvas);
	const placement = { x: item.left - debugCanvasViewport.width / 2, y: item.top - debugCanvasViewport.height / 2, scale: item.scale };
	switch (item.kind) {
		case 'gauge': return { semantics: { visible: item.visible, gauge_ratio: item.gauge, text: item.text, placement }, image: item.image };
		case 'text': return { semantics: { visible: item.visible, text: item.text, placement }, image: item.image };
		default: return { semantics: { visible: item.visible, placement }, image: item.image };
	}
}

suite('Primitive App Editor - Renderer Contract and Renderer Library Registry (27. Renderer Library)', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('contract.ts = the Primitive Renderer Catalog definitions; canvas constants = debugCanvasViewport', () => {
		assert.deepStrictEqual(rendererContracts.map(contract => contract.executor), ['Gauge', 'Sprite', 'Text']);
		for (const definition of primitiveRendererDefinitions) {
			const contract = rendererContracts.find(candidate => candidate.executor === definition.executor)!;
			assert.strictEqual(contract.name, definition.name);
			assert.deepStrictEqual(contract.inputs, definition.inputs);
			assert.deepStrictEqual(Object.keys(contract.projection.defaults).sort(), contract.executor === 'Sprite' ? ['asset', 'position_x', 'position_y', 'scale', 'visible'] : ['value']);
		}
		assert.deepStrictEqual(rendererContracts.find(contract => contract.executor === 'Sprite')!.assetKinds, ['image', 'sprite']);
		assert.deepStrictEqual({ width: rendererCanvas.width, height: rendererCanvas.height }, { ...debugCanvasViewport });
		assert.deepStrictEqual(rendererCanvas.identityCamera, { x: 0, y: 0, zoom: 1 });
	});

	test('the Registry holds Gauge / Sprite / Text with a typescript Projection and the workbench-dom / react Presentations, and passes Registry Validate', () => {
		assert.deepStrictEqual(rendererLibraryRegistry.map(entry => entry.executor), catalogExecutors);
		for (const entry of rendererLibraryRegistry) {
			const file = entry.executor.toLowerCase();
			assert.deepStrictEqual(entry.projections, [{ language: 'typescript', path: `projection/typescript/${file}.ts`, symbol: `${file}Renderer`, environments: ['editor', 'browser'] }]);
			assert.deepStrictEqual(entry.presentations, [
				{ framework: 'workbench-dom', environments: ['editor'] },
				{ framework: 'react', path: `presentation/react/${file}.tsx`, symbol: `${entry.executor}Renderer`, environments: ['browser'] },
			]);
		}
		assert.deepStrictEqual(validateCoreRendererLibrary(), []);
		assert.deepStrictEqual(messages(rendererLibraryRegistry), []);
	});

	test('Registry Validate rejects uniqueness, value, path, symbol, framework, Catalog and contract violations', () => {
		const gauge = rendererLibraryRegistry[0];
		assert.deepStrictEqual(messages([...rendererLibraryRegistry, gauge]).filter(message => message.includes('not unique in the Registry')).length >= 1, true);
		assert.ok(messages(withEntry('Gauge', entry => ({ ...entry, projections: [...entry.projections, entry.projections[0]] }))).some(message => message.includes('(executor, language) is not unique')));
		assert.ok(messages(withEntry('Gauge', entry => ({ ...entry, presentations: [...entry.presentations, entry.presentations[0]] }))).some(message => message.includes('(executor, framework) is not unique')));
		assert.ok(messages(withEntry('Gauge', entry => ({ ...entry, projections: [{ ...entry.projections[0], language: 'csharp' }] }))).some(message => message.includes(`language 'csharp' is not one of typescript`)));
		assert.ok(messages(withEntry('Gauge', entry => ({ ...entry, projections: [{ ...entry.projections[0], environments: ['dotnet'] }] }))).some(message => message.includes(`environment 'dotnet' is not allowed`)));
		assert.ok(messages(withEntry('Gauge', entry => ({ ...entry, presentations: [{ framework: 'workbench-dom', environments: ['browser'] }] }))).some(message => message.includes(`environment 'browser' is not allowed for workbench-dom`)));
		assert.ok(messages(withEntry('Gauge', entry => ({ ...entry, presentations: [{ framework: 'vue', environments: ['browser'] }] }))).some(message => message.includes(`framework 'vue' is not one of`)));
		assert.ok(messages(withEntry('Gauge', entry => ({ ...entry, projections: [{ ...entry.projections[0], path: 'projection/typescript/missing.ts' }] }))).some(message => message.includes('does not exist in the Library Resource')));
		assert.ok(messages(withEntry('Gauge', entry => ({ ...entry, projections: [{ ...entry.projections[0], symbol: 'textRenderer', path: 'projection/typescript/gauge.ts' }] }))).some(message => message.includes('does not export the projection')));
		assert.ok(messages(withEntry('Gauge', entry => ({ ...entry, projections: [{ ...entry.projections[0], path: 'projection/typescript/text.ts', symbol: 'textRenderer' }] }))).some(message => message.includes(`projects executor 'Text'`)));
		assert.ok(messages(withEntry('Gauge', entry => ({ ...entry, projections: [] }))).some(message => message.includes('no typescript projection')));
		assert.ok(messages(withEntry('Gauge', entry => ({ ...entry, presentations: [] }))).some(message => message.includes('no workbench-dom presentation')));
		assert.ok(messages(withEntry('Gauge', entry => ({ ...entry, presentations: entry.presentations.filter(presentation => presentation.framework !== 'react') }))).includes('Gauge: executor has no react presentation'));
		assert.ok(messages(withEntry('Gauge', entry => ({ ...entry, presentations: entry.presentations.map(presentation => presentation.framework === 'react' ? { ...presentation, environments: ['editor'] } : presentation) }))).some(message => message.includes(`environment 'editor' is not allowed for react`)));
		assert.ok(messages(withEntry('Gauge', entry => ({ ...entry, presentations: entry.presentations.map(presentation => presentation.framework === 'react' ? { framework: 'react', environments: ['browser'] } : presentation) }))).includes('Gauge: react presentation has no path / symbol'));
		assert.ok(messages(withEntry('Text', entry => ({ ...entry, presentations: entry.presentations.map(presentation => presentation.framework === 'react' ? { ...presentation, path: 'presentation/react/gauge.tsx' } : presentation) }))).some(message => message.includes(`path 'presentation/react/gauge.tsx' is not unique`)));
		assert.ok(messages(withEntry('Gauge', entry => ({ ...entry, presentations: [{ framework: 'workbench-dom', path: 'presentation/react/gauge.tsx', symbol: 'GaugeRenderer', environments: ['editor'] }] }))).some(message => message.includes('has no Library path / symbol')));
		assert.ok(messages(withEntry('Gauge', entry => ({ ...entry, presentations: entry.presentations.map(presentation => presentation.framework === 'react' ? { ...presentation, path: 'presentation/react/missing.tsx' } : presentation) }))).some(message => message.includes(`path 'presentation/react/missing.tsx' does not exist`)));
		assert.ok(messages(rendererLibraryRegistry, { resources: rendererLibraryResources.filter(resource => resource.path !== 'presentation/react/sprite.tsx') }).includes(`Sprite: path 'presentation/react/sprite.tsx' does not exist in the Library Resource`));
		assert.ok(messages(rendererLibraryRegistry.slice(1)).includes('Gauge: Catalog executor is missing from the Registry'));
		assert.ok(messages([...rendererLibraryRegistry, { ...gauge, executor: 'Particle' }]).includes('Particle: executor is not a Primitive Renderer Catalog executor'));
		const changedContract = rendererContracts.map(contract => contract.executor === 'Text' ? { ...contract, inputs: [{ name: 'value', kind: 'double' }] } : contract);
		assert.ok(messages(rendererLibraryRegistry, { contracts: changedContract }).includes('Text: contract.ts differs from the rendererPrimitive.ts definition (executor / name / inputs)'));
		assert.ok(messages(rendererLibraryRegistry, { definitions: primitiveRendererDefinitions.filter(definition => definition.executor !== 'Sprite') }).includes('Sprite: executor has no rendererPrimitive.ts definition'));
	});

	test('Resolve: Projection by environment, Presentation by framework and environment, no fallback', () => {
		for (const environment of ['editor', 'browser']) {
			const resolved = resolveRendererProjection('Sprite', environment);
			assert.ok(resolved.ok && resolved.implementation.path === 'projection/typescript/sprite.ts');
		}
		assert.deepStrictEqual(resolveRendererProjection('Sprite', 'dotnet'), { ok: false, reason: RendererLibraryResolveFailure.MissingImplementation });
		assert.deepStrictEqual(resolveRendererProjection('MyRenderer', 'browser'), { ok: false, reason: RendererLibraryResolveFailure.UnknownExecutor });
		const dom = resolveRendererPresentation('Gauge', 'editor', 'workbench-dom');
		assert.ok(dom.ok && dom.implementation.path === undefined);
		assert.deepStrictEqual(resolveRendererPresentation('Gauge', 'browser', 'workbench-dom'), { ok: false, reason: RendererLibraryResolveFailure.MissingImplementation });
		for (const executor of catalogExecutors) {
			const react = resolveRendererPresentation(executor, 'browser', 'react');
			assert.ok(react.ok && react.implementation.path === `presentation/react/${executor.toLowerCase()}.tsx` && react.implementation.symbol === `${executor}Renderer`, executor);
		}
		assert.deepStrictEqual(resolveRendererPresentation('Gauge', 'editor', 'react'), { ok: false, reason: RendererLibraryResolveFailure.MissingImplementation }, 'react declares browser only');
		assert.deepStrictEqual(resolveRendererPresentation('Gauge', 'browser', 'vue'), { ok: false, reason: RendererLibraryResolveFailure.MissingImplementation }, 'no fallback to another framework');
		assert.deepStrictEqual(resolveRendererPresentation('gauge', 'editor', 'workbench-dom'), { ok: false, reason: RendererLibraryResolveFailure.UnknownExecutor });
		assert.strictEqual(resolveRendererProjectionImplementation('Text', 'editor')?.executor, 'Text');
		assert.strictEqual(resolveRendererProjectionImplementation('Text', 'dotnet'), undefined);
	});
});

suite('Primitive App Editor - Renderer Library layout and Library Resource (27. Renderer Library)', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('drift check: the Library Resource equals the projection/typescript and presentation/react sources (vectors / contract / registry excluded)', () => {
		const source = (language: string) => (file: string) => ({ language, path: file.slice(libraryDir.length + 1).replaceAll('\\', '/'), content: readFileSync(file, 'utf8').replace(/\r\n/g, '\n') });
		const expected = [
			...listSources(join(libraryDir, 'projection', 'typescript'), '.ts').map(source('typescript')),
			...listSources(join(libraryDir, 'presentation', 'react'), '.tsx').map(source('react')),
		].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
		assert.deepStrictEqual(expected.map(source => source.path), [
			'presentation/react/gauge.tsx', 'presentation/react/sprite.tsx', 'presentation/react/support.tsx', 'presentation/react/text.tsx',
			'projection/typescript/gauge.ts', 'projection/typescript/sprite.ts', 'projection/typescript/support.ts', 'projection/typescript/text.ts',
		]);
		assert.deepStrictEqual(rendererLibraryResources.map(resource => ({ ...resource })), expected,
			'Library Resource drift: run node --experimental-strip-types tools/primitive-app-editor/renderer-library-resources/generate.ts');
		assert.ok(rendererLibraryResources.every(resource => resource.path.startsWith('projection/') || resource.path.startsWith('presentation/react/')));
		const generated = readFileSync(join(libraryDir, 'rendererLibraryResources.ts'), 'utf8');
		assert.match(generated, /GENERATED by tools\/primitive-app-editor\/renderer-library-resources\/generate\.ts/);
		assert.doesNotMatch(generated, /[^\x00-\x7f]/, 'the Resource is ASCII-only');
	});

	test('presentation/react/ imports only react and the projection/typescript sources; .tsx stays outside the Code OSS build', () => {
		const files = listSources(join(libraryDir, 'presentation', 'react'), '.tsx').map(file => file.replaceAll('\\', '/'));
		assert.deepStrictEqual(files.map(file => file.slice(file.lastIndexOf('/') + 1)).sort(), ['gauge.tsx', 'sprite.tsx', 'support.tsx', 'text.tsx']);
		assert.deepStrictEqual(listSources(join(libraryDir, 'presentation'), '.ts').filter(file => !file.endsWith('.tsx')), [], 'no *.ts in presentation/ (it would join the Code OSS build)');
		for (const file of files) {
			const source = readFileSync(file, 'utf8');
			const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
			const modules = [...code.matchAll(/^(?:import|export)[^;]*?from '([^']+)';/gm)].map(match => match[1]);
			assert.ok(modules.includes('react'), file);
			for (const module of modules) {
				assert.match(module, /^(react|\.\/[a-z]+\.js|\.\.\/\.\.\/projection\/typescript\/[a-z]+\.js)$/, `${file}: ${module}`);
			}
			assert.doesNotMatch(code, /\brequire\s*\(|\bimport\s*\(/, file);
			assert.doesNotMatch(code, /\b(process|Buffer|__dirname|__filename|window|document|navigator|globalThis|fetch|localStorage)\b(?!\s*[:=])/, file);
			const executor = file.endsWith('support.tsx') ? undefined : rendererLibraryRegistry.find(entry => file.endsWith(`/${entry.executor.toLowerCase()}.tsx`))!;
			if (executor) {
				assert.match(source, new RegExp(`export const ${executor.executor}Renderer: ICoreRendererPresentation<`), `${file}: exports the Registry symbol`);
				assert.match(source, new RegExp(`executor={'${executor.executor}'}`), `${file}: data-pae-renderer = executor`);
			}
		}
		const support = readFileSync(join(libraryDir, 'presentation', 'react', 'support.tsx'), 'utf8');
		for (const marker of ['data-pae-renderer={executor}', 'data-pae-item={binding_uuid}', 'data-pae-renderer-error={reason}']) {
			assert.ok(support.includes(marker), marker);
		}
		const constants = /rendererCanvasLayout = Object\.freeze\(\{\s*width: (\d+),\s*height: (\d+),\s*unplacedSpacing: (\d+),\s*camera: Object\.freeze\(\{ x: (\d+), y: (\d+), zoom: (\d+) \}\),/.exec(support);
		assert.ok(constants, 'support.tsx declares the canvas constants');
		assert.deepStrictEqual(constants.slice(1).map(Number), [rendererCanvas.width, rendererCanvas.height, rendererCanvas.unplacedSpacing, rendererCanvas.identityCamera.x, rendererCanvas.identityCamera.y, rendererCanvas.identityCamera.zoom], 'support.tsx canvas constants = contract.ts rendererCanvas');
		const tsconfig = readFileSync(join(libraryDir, '..', '..', '..', '..', '..', '..', 'tsconfig.json'), 'utf8');
		assert.match(tsconfig, /"\.\/vs\/\*\*\/\*\.ts"/);
		assert.doesNotMatch(tsconfig, /\*\.tsx/, 'src/tsconfig.json compiles *.ts only');
	});

	test('projection/typescript/ is self-contained: relative imports inside projection/typescript/ only, no Node-only global / DOM-only API', () => {
		const files = listSources(join(libraryDir, 'projection', 'typescript'), '.ts');
		assert.strictEqual(files.length, 4);
		for (const file of files) {
			const source = readFileSync(file, 'utf8');
			const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').replace(/'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g, '\'\'');
			for (const module of [...source.matchAll(/^(?:import|export)[^;]*?from '([^']+)';/gm)].map(match => match[1])) {
				assert.match(module, /^\.\/[a-z]+\.js$/, `${file}: ${module}`);
			}
			assert.doesNotMatch(code, /\brequire\s*\(|\bimport\s*\(/, file);
			assert.doesNotMatch(code, /\b(process|Buffer|__dirname|__filename|global|module|exports|window|document|navigator|globalThis|setTimeout|setInterval|fetch|localStorage)\b(?!\s*:)/, file);
		}
	});
});

suite('Primitive App Editor - Renderer Conformance Vectors, editor runner (27. Renderer Conformance)', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('every Registry executor has exactly one vectors file and every file passes the vector JSON schema check', () => {
		const files = readVectorFiles();
		assert.deepStrictEqual(files.map(({ file }) => file), ['gauge.json', 'sprite.json', 'text.json']);
		assert.deepStrictEqual(files.map(({ raw }) => (raw as IRendererConformanceVectorFile).executor).sort(), [...catalogExecutors].sort());
		for (const { file, raw } of files) {
			assert.deepStrictEqual(validateRendererConformanceVectorFile(raw, rendererContracts), [], file);
		}
	});

	test('vectors cover the required normal / default / boundary / error cases', () => {
		const names = new Map(readVectorFiles().map(({ raw }) => [(raw as IRendererConformanceVectorFile).executor, (raw as IRendererConformanceVectorFile).cases.map(item => item.name)]));
		const has = (executor: string, pattern: RegExp) => assert.ok(names.get(executor)!.some(name => pattern.test(name)), `${executor}: ${pattern}`);
		for (const executor of catalogExecutors) {
			for (const category of ['normal', 'default', 'boundary', 'error']) {
				assert.ok(names.get(executor)!.some(name => rendererConformanceCategory(name) === category), `${executor}: ${category}`);
			}
			has(executor, /^default: unbound/);
			has(executor, /^default: null/);
			has(executor, /^error: .*Asset bound to (a|the) state input/);
		}
		has('Gauge', /^boundary: below 0 clamps/);
		has('Gauge', /^boundary: above 1 clamps/);
		has('Gauge', /^error: non-finite/);
		has('Sprite', /^error: non-finite/);
		has('Sprite', /^boundary: scale 0/);
		has('Sprite', /^boundary: visible false/);
		has('Sprite', /^error: incompatible Asset kind/);
		has('Sprite', /^error: unresolved Asset/);
		has('Sprite', /^error: address .* asset input/);
		has('Text', /^error: number for text/);
	});

	test('the vector schema check rejects malformed files and cases', () => {
		const ok = { executor: 'Gauge', cases: [] as unknown[] };
		const check = (cases: unknown[]) => validateRendererConformanceVectorFile({ ...ok, cases }, rendererContracts);
		assert.deepStrictEqual(validateRendererConformanceVectorFile({ executor: 'Gauge' }, rendererContracts), ['file must be { executor, cases[] }']);
		assert.deepStrictEqual(validateRendererConformanceVectorFile({ executor: 'Particle', cases: [] }, rendererContracts), [`executor 'Particle' has no Renderer Contract`]);
		assert.ok(check([]).includes('no error case'));
		const presentation = { visible: true, gauge_ratio: 0.5, text: '0.5', placement: { x: 0, y: 0, scale: 1 } };
		assert.ok(check([{ name: 'nocategory', inputs: {}, expect: { error: true } }]).some(error => error.includes('has no category')));
		assert.ok(check([{ name: 'normal: a', inputs: { amount: { value: 1 } }, expect: { error: true } }]).some(error => error.includes(`input 'amount' is not a Gauge input`)));
		assert.ok(check([{ name: 'normal: a', inputs: { value: { value: 1, asset_uuid: 'x' } }, expect: { projection: { kind: 'gauge', value: 1 }, presentation } }]).some(error => error.includes('must be { value } or { asset_uuid }')));
		assert.ok(check([{ name: 'normal: a', inputs: {}, expect: { projection: { kind: 'text', value: null }, presentation } }]).some(error => error.includes(`kind 'gauge'`)));
		assert.ok(check([{ name: 'normal: a', inputs: {}, expect: { projection: { kind: 'gauge', value: null }, presentation: { ...presentation, color: 'red' } } }]).some(error => error.includes(`unknown presentation key 'color'`)));
		assert.ok(check([{ name: 'normal: a', inputs: {}, expect: { projection: { kind: 'gauge', value: null }, presentation: { ...presentation, gauge_ratio: 2 } } }]).some(error => error.includes('gauge_ratio must be a number in 0..1')));
		assert.ok(check([{ name: 'error: a', inputs: {}, expect: { projection: { kind: 'gauge', value: null }, presentation } }]).some(error => error.includes('an error case must expect { error: true }')));
		assert.ok(check([{ name: 'error: a', inputs: {}, expect: { error: true } }, { name: 'error: a', inputs: {}, expect: { error: true } }]).some(error => error.includes('is not unique')));
		assert.ok(check([{ name: 'error: a', inputs: {}, assets: [{ uuid: 'a' }], expect: { error: true } }]).some(error => error.includes('assets must be [{ uuid, kind }]')));
		const sprite = validateRendererConformanceVectorFile({
			executor: 'Sprite', cases: [{
				name: 'normal: a', inputs: {}, expect: {
					projection: { kind: 'sprite', position_x: 0, position_y: 0, scale: 1, visible: true, asset: { uuid: 'a', kind: 'image', resource: 'r' } },
					presentation: { visible: true, placement: { x: 0, y: 0, scale: 1 } },
				},
			}],
		}, rendererContracts);
		assert.ok(sprite.some(error => error.includes('projection asset must be { uuid, kind }')));
	});

	for (const { file, raw } of readVectorFiles()) {
		const vector = raw as IRendererConformanceVectorFile;
		test(`${vector.executor}: every case of vectors/${file} through the Registry projection and layoutDebugCanvas`, () => {
			const projection = resolveRendererProjectionImplementation(vector.executor, 'editor');
			assert.ok(projection, vector.executor);
			let executed = 0;
			for (const item of vector.cases) {
				const where = `${vector.executor} / ${item.name}`;
				const host = vectorHost(item);
				if (isRendererConformanceError(item.expect)) {
					assert.throws(() => projection.project(item.inputs as RendererInputs, host), RendererProjectionError, where);
					executed++;
					continue;
				}
				const output = projection.project(item.inputs as RendererInputs, host);
				assert.ok(Object.isFrozen(output), `${where}: frozen`);
				assert.deepStrictEqual(comparableRendererProjection(output), item.expect.projection, `${where}: projection`);
				const presentation = presentationOf(vector.executor, output);
				assert.deepStrictEqual(presentation.semantics, item.expect.presentation, `${where}: presentation`);
				const asset = (output as { readonly asset?: { readonly uuid: string } | null }).asset;
				assert.strictEqual(presentation.image, asset ? vectorResource(asset.uuid) : undefined, `${where}: Sprite image = the resolved Asset resource, none without an Asset`);
				executed++;
			}
			assert.strictEqual(executed, vector.cases.length, 'no case skipped');
		});

		test(`${vector.executor}: every case of vectors/${file} through the Editor Primitive Renderer Catalog (rendererPrimitive.ts)`, () => {
			const renderer = createPrimitiveRendererExecutorCatalog().get(vector.executor)!;
			let executed = 0;
			for (const item of vector.cases) {
				const where = `${vector.executor} / ${item.name}`;
				const assets = new Map((item.assets ?? []).map((asset, index) => [asset.uuid, createAsset({ uuid: asset.uuid, index, name: `asset${index}`, kind: asset.kind as AssetKind, source: `assets/${asset.kind}/a${index}.png` })]));
				const inputs: Record<string, IRendererProjectionInput> = {};
				for (const [name, input] of Object.entries(item.inputs)) {
					const kind = rendererContracts.find(contract => contract.executor === vector.executor)!.inputs.find(candidate => candidate.name === name)!.kind;
					if (hasKey(input, { asset_uuid: true })) {
						const asset = assets.get(input.asset_uuid);
						// The Editor Renderer Runtime rejects an Asset missing from the Asset Registry at Load; the Projection
						// then sees an Asset without a Host resource and rejects it as unresolved.
						inputs[name] = asset ? { kind, asset, resource: vectorResource(asset.uuid) } : { kind, asset: createAsset({ uuid: input.asset_uuid, index: 99, name: 'missing', kind: AssetKind.Image, source: 'assets/image/missing.png' }) };
					} else {
						inputs[name] = { kind, value: input.value };
					}
				}
				if (isRendererConformanceError(item.expect)) {
					assert.throws(() => renderer.project(inputs), RendererRuntimeError, where);
				} else {
					const output = renderer.project(inputs) as { readonly asset?: { readonly uuid: string; readonly source?: string; readonly resource?: string } | null };
					assert.deepStrictEqual(comparableRendererProjection(output), item.expect.projection, `${where}: projection`);
					if (output.asset) {
						assert.strictEqual(output.asset.source, assets.get(output.asset.uuid)!.source, `${where}: the Editor keeps the Asset source`);
						assert.strictEqual(output.asset.resource, vectorResource(output.asset.uuid), `${where}: resource`);
					}
					assert.deepStrictEqual(presentationOf(vector.executor, output).semantics, item.expect.presentation, `${where}: presentation`);
				}
				executed++;
			}
			assert.strictEqual(executed, vector.cases.length, 'no case skipped');
		});
	}
});
