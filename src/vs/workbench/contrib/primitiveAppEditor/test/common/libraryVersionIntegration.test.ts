/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Library Version Integration of the Build tests (library.lock-build-integration)
 *  Specification SSOT: docs/primitive-app-editor/Library Release.md (7.1 Build in the Editor, 10. Verification)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { BuildExportConfigurationModel, isBuildExportApplicationCodeFile, librarySurfaceNodes } from '../../common/buildExportConfiguration.js';
import { BuildValidationError, BuildValidationStage, IBuildAuthoringData, POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE } from '../../common/buildValidation.js';
import { BUILTIN_DEPLOY_TEMPLATE_ID, createDeployTemplateRegistry } from '../../common/deployProjection.js';
import { createFunctionBindingEntry } from '../../common/functionBinding.js';
import { createFunctionPrimitiveExecutorCatalog, linearDefinition, saveDefinition, toFunctionRegistryEntryInput } from '../../common/functionPrimitive.js';
import { createFunctionRegistryEntry } from '../../common/functionRegistry.js';
import { buildReleaseArtifact, IReleaseDescriptor } from '../../common/libraryRelease/artifact.js';
import { buildBundledReleases, bundledLockArtifact, IBundledRelease } from '../../common/libraryRelease/bundledRelease.js';
import { ILibraryLock, LIBRARY_LOCK_DEFAULT_SOURCE, LIBRARY_LOCK_FILE, parseLibraryLock, resolveLibraryLock, serializeLibraryLock } from '../../common/libraryRelease/lock.js';
import { LIBRARY_LOCK_OUTPUT_FILE, LibraryVersionIntegrationError, validateBundledLibraryVersions, validateSelectedLibraryLock } from '../../common/libraryVersionIntegration.js';
import { primitiveLibraryResources } from '../../common/primitiveLibrary/primitiveLibraryResources.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { rendererContracts } from '../../common/rendererLibrary/contract.js';
import { createRendererBindingEntry, createRendererRegistryEntry } from '../../common/rendererRegistry.js';
import { runtimeLibraryResources } from '../../common/runtimeLibrary/runtimeLibraryResources.js';
import { sha256Hex } from '../../common/sha256.js';
import { createTableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';
import { IWebProgramProjection, projectWebProgramApplicationOutput } from '../../common/webProgramProjection.js';

const TABLE = '00000000-0000-4000-8000-0000000007a1';
const ROW = '00000000-0000-4000-8000-0000000007b1';
const VALUE = '00000000-0000-4000-8000-0000000007c1';
const DATA = '00000000-0000-4000-8000-0000000007c2';
const SAVED = '00000000-0000-4000-8000-0000000007c3';
const LINEAR = '00000000-0000-4000-8000-0000000007f1';
const SAVE = '00000000-0000-4000-8000-0000000007f2';
const GAUGE = '00000000-0000-4000-8000-0000000007e1';
const NOW = '2026-12-22T00:00:00.000Z';
const now = () => new Date(NOW);
const address = (column: string) => ({ table_uuid: TABLE, row_uuid: ROW, column_uuid: column });

const RENDERER = ['renderer-projection-typescript', 'renderer-react'];
const FRONTEND = ['primitive-typescript', 'runtime-typescript', 'host-browser-typescript'];
const BACKEND = ['primitive-csharp', 'runtime-csharp', 'host-aspnetcore-csharp', 'storage-port-csharp', 'storage-postgresql-csharp'];

interface IProjectOptions {
	readonly contexts?: readonly string[];
	readonly renderer?: boolean;
	readonly save?: boolean;
	readonly lock?: string;
}

function authoring({ contexts = ['backend', 'frontend'], renderer = true, save = false, lock }: IProjectOptions = {}): IBuildAuthoringData {
	const columns = ([[VALUE, 'value', TableColumnKind.Double], [DATA, 'data', TableColumnKind.Json], [SAVED, 'saved', TableColumnKind.Bool]] as const)
		.map(([uuid, name, kind], index) => ({ uuid, index, name, kind, not_null: false, writable: true, searchable: false }));
	const bindings = contexts.length === 0 ? [] : [save
		? createFunctionBindingEntry({
			uuid: '00000000-0000-4000-8000-0000000007d1', index: 0, function: { uuid: SAVE }, constructor: {}, execution: { kind: 'input', contexts },
			inputs: { data: { source: 'state', address: address(DATA) } }, parameters: { key: { source: 'constant', value: 'slot' } }, target: { address: address(SAVED), merge: { kind: 'overwrite' } },
		}, undefined, now)
		: createFunctionBindingEntry({
			uuid: '00000000-0000-4000-8000-0000000007d1', index: 0, function: { uuid: LINEAR }, constructor: {}, execution: { kind: 'tick', contexts },
			inputs: { x: { source: 'state', address: address(VALUE) } }, target: { address: address(VALUE), merge: { kind: 'overwrite' } },
		}, undefined, now)];
	const inputs = rendererContracts.find(contract => contract.executor === 'Gauge')!.inputs.map(input => ({ ...input }));
	return {
		tables: [createTableRegistryEntry({ uuid: TABLE, index: 0, schema: LogicalNamespace.Items, name: 'state', columns, created_at: NOW })],
		enums: [], relations: [],
		functions: [
			createFunctionRegistryEntry({ uuid: LINEAR, ...toFunctionRegistryEntryInput(linearDefinition, 0) }, undefined, now),
			createFunctionRegistryEntry({ uuid: SAVE, ...toFunctionRegistryEntryInput(saveDefinition, 1) }, undefined, now),
		],
		bindings, dependencies: [],
		renderers: [createRendererRegistryEntry({ uuid: GAUGE, index: 0, name: 'gauge', executor: 'Gauge', inputs }, undefined, now)],
		rendererBindings: renderer ? [createRendererBindingEntry({ uuid: '00000000-0000-4000-8000-0000000007e2', renderer: { uuid: GAUGE }, bindings: { value: { address: address(VALUE) } } }, undefined, now)] : [],
		assets: [], rawData: [{ table_uuid: TABLE, rows: [{ uuid: ROW, values: { [VALUE]: 1 } }] }],
		workingDirectoryPaths: ['config/app.json', ...(lock === undefined ? [] : [LIBRARY_LOCK_FILE])],
		libraryLock: lock,
		executorCatalog: createFunctionPrimitiveExecutorCatalog(),
	};
}

function configuration(config: readonly string[]): Record<string, unknown> {
	return {
		build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT, runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
		seed_data: { include: true, raw_data: { tables: [TABLE], exclude_rows: [] } },
		include: { assets: [], functions: [], scripts: [], config }, output_path: 'build/out',
	};
}

function project(options: IProjectOptions = {}, config: readonly string[] = options.lock === undefined ? [] : [LIBRARY_LOCK_FILE]): IWebProgramProjection {
	return projectWebProgramApplicationOutput(authoring(options), configuration(config)).result;
}

function outputLock(result: IWebProgramProjection): ILibraryLock {
	const parsed = parseLibraryLock(result.files.find(file => file.path === LIBRARY_LOCK_OUTPUT_FILE)!.content);
	assert.ok(parsed.ok);
	return parsed.value;
}

const releases = buildBundledReleases();

/** The Lock of `ids` at the bundled versions, with `edit` applied to its JSON. */
function lockOf(ids: readonly string[], edit: (lock: { contracts: Record<string, { version: string; sha256: string }>; libraries: Record<string, { version: string; sha256: string }> }) => void = () => { }): string {
	const entry = (id: string) => [id, { version: releases.get(id)!.version, sha256: releases.get(id)!.sha256 }];
	const lock = { schema: 1, contracts: Object.fromEntries(['function-contract', 'runtime-contract', 'renderer-contract', 'host-contract', 'storage-contract'].map(entry)), libraries: Object.fromEntries(ids.map(entry)) };
	edit(lock);
	return JSON.stringify(lock);
}

const ALL = [...FRONTEND, ...BACKEND, ...RENDERER];

function thrown(run: () => unknown): unknown {
	try {
		run();
	} catch (error) {
		return error;
	}
	assert.fail('expected an error');
}

function rejects(run: () => unknown, pattern: RegExp): void {
	const error = thrown(run);
	assert.ok(error instanceof BuildValidationError, String(error));
	assert.strictEqual(error.stage, BuildValidationStage.LibraryVersion);
	assert.match(error.message, pattern);
}

suite('Primitive App Editor - Library Version Integration (Library Release 7.1)', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('no Lock: library.lock.json records the integrated Libraries and their Contracts at the bundled versions', () => {
		const cases: [IProjectOptions, string[], string[]][] = [
			[{}, ALL, ['function-contract', 'host-contract', 'renderer-contract', 'runtime-contract', 'storage-contract']],
			[{ contexts: ['backend'], renderer: false }, [...BACKEND, ...RENDERER], ['function-contract', 'host-contract', 'renderer-contract', 'runtime-contract', 'storage-contract']],
			[{ contexts: ['frontend'], renderer: false }, [...FRONTEND, ...RENDERER], ['function-contract', 'host-contract', 'renderer-contract', 'runtime-contract']],
			// The Frontend Runtime (empty Plan) of a Renderer Binding, and its dependency.
			[{ contexts: [] }, [...FRONTEND, ...RENDERER], ['function-contract', 'host-contract', 'renderer-contract', 'runtime-contract']],
			[{ contexts: [], renderer: false }, RENDERER, ['renderer-contract']],
			// The backend Host and Storage perform a frontend Save.
			[{ contexts: ['frontend'], renderer: false, save: true }, ALL, ['function-contract', 'host-contract', 'renderer-contract', 'runtime-contract', 'storage-contract']],
		];
		for (const [options, libraries, contracts] of cases) {
			const lock = outputLock(project(options));
			assert.deepStrictEqual([...lock.libraries.keys()], [...libraries].sort(), JSON.stringify(options));
			assert.deepStrictEqual([...lock.contracts.keys()], contracts);
			assert.strictEqual(lock.source, LIBRARY_LOCK_DEFAULT_SOURCE);
			for (const [id, { version, sha256 }] of [...lock.contracts, ...lock.libraries]) {
				assert.deepStrictEqual([version, sha256], [releases.get(id)!.version, releases.get(id)!.sha256], id);
			}
			assert.ok(resolveLibraryLock(lock, { artifactOf: (id, version) => bundledLockArtifact(releases, id, version), sha256: sha256Hex }).ok, 'the record is a valid Lock');
		}
	});

	test('the recorded Libraries are the ones whose sources the Output carries', () => {
		for (const options of [{}, { contexts: ['backend'], renderer: false }, { contexts: ['frontend'], renderer: false }, { contexts: [], renderer: false }, { contexts: ['frontend'], renderer: false, save: true }] satisfies IProjectOptions[]) {
			const result = project(options);
			const has = (directory: string) => result.files.some(file => file.path.startsWith(directory));
			const carried = [
				['ui/lib/primitive-library/', 'primitive-typescript'], ['ui/lib/runtime/', 'runtime-typescript'], ['api/PrimitiveLibrary/', 'primitive-csharp'],
				['api/RuntimeCore/', 'runtime-csharp'], ['ui/lib/renderer-library/projection/', 'renderer-projection-typescript'], ['ui/lib/renderer-library/react/', 'renderer-react'],
				['ui/lib/primitive-host/', 'host-browser-typescript'], ['api/PrimitiveHost/', 'host-aspnetcore-csharp'],
				['api/PrimitiveStorage/Port/', 'storage-port-csharp'], ['api/PrimitiveStorage/PostgreSql/', 'storage-postgresql-csharp'],
			].filter(([directory]) => has(directory)).map(([, id]) => id);
			assert.deepStrictEqual([...outputLock(result).libraries.keys()], carried.sort(), JSON.stringify(options));
		}
	});

	test('library.lock.json is deterministic, and the other files do not depend on the Lock', () => {
		const without = project();
		const lock = lockOf(ALL);
		const reversed = lockOf([...ALL].reverse());
		assert.deepStrictEqual(project().files, without.files);
		assert.deepStrictEqual(project({ lock }).files, without.files);
		assert.deepStrictEqual(project({ lock: reversed }).files, without.files);
		const content = (path: string) => without.files.find(file => file.path === path)?.content;
		assert.strictEqual(content('api/PrimitiveLibrary/Linear.cs'), primitiveLibraryResources.find(resource => resource.path === 'csharp/Linear.cs')!.content);
		assert.strictEqual(content('ui/lib/runtime/runtime.ts'), runtimeLibraryResources.find(resource => resource.path === 'typescript/runtime.ts')!.content);
		const text = content(LIBRARY_LOCK_OUTPUT_FILE)!;
		assert.strictEqual(serializeLibraryLock(outputLock(without)), text, 'normalized');
		assert.ok(text.startsWith('{\n  "schema": 1,\n  "source": "https://') && text.endsWith('}\n'));
	});

	test('a matching Lock builds, also with more Libraries than the Build integrates; the Lock itself is copied as config', () => {
		const lock = lockOf([...ALL, 'primitive-dart']);
		const result = project({ lock });
		assert.deepStrictEqual(result.application, [{ path: `application/${LIBRARY_LOCK_FILE}`, source: LIBRARY_LOCK_FILE }]);
		assert.ok(!outputLock(result).libraries.has('primitive-dart'), 'only integrated Libraries are recorded');
		project({ lock: String(result.files.find(file => file.path === LIBRARY_LOCK_OUTPUT_FILE)!.content) });
	});

	test('an unselected Lock is not read', () => {
		assert.deepStrictEqual(project({ lock: '{ invalid' }, []).files, project().files);
	});

	test('Lock rejects: stage LibraryVersion', () => {
		const other = 'f'.repeat(64);
		rejects(() => project({ lock: lockOf(ALL, lock => { lock.libraries['primitive-csharp'].version = '1.1.0'; }) }),
			/config\/library\.lock\.json: version not bundled: primitive-csharp 1\.1\.0: this Editor bundles primitive-csharp 1\.0\.0; the version of the Lock is used by a Build outside the Editor/);
		rejects(() => project({ lock: lockOf(ALL, lock => { lock.contracts['runtime-contract'].version = '2.0.0'; }) }), /version not bundled: runtime-contract 2\.0\.0/);
		rejects(() => project({ lock: lockOf(ALL, lock => { lock.libraries['renderer-react'].sha256 = other; }) }),
			/artifact sha256 mismatch: renderer-react 1\.0\.0: .*; this Editor bundles renderer-react 1\.0\.0/);
		rejects(() => project({ lock: lockOf(ALL.filter(id => id !== 'runtime-csharp')) }), /missing dependency: runtime-csharp: the Build integrates this Library/);
		rejects(() => project({ lock: lockOf(ALL, lock => { delete lock.contracts['function-contract']; }) }), /missing dependency: primitive-csharp 1\.0\.0: it implements function-contract 1\.0\.0, but the Contract is not in the Lock/);
		rejects(() => project({ lock: lockOf(ALL, lock => { lock.libraries['primitive-go'] = { version: '1.0.0', sha256: other }; }) }), /artifact missing: primitive-go 1\.0\.0/);
		rejects(() => project({ lock: '{ invalid' }), /lock schema invalid: not valid JSON/);
		rejects(() => project({ lock: lockOf(ALL).replace('{"schema"', '{"schema":1,"schema"') }), /lock schema invalid: duplicate key 'schema'/);
		const unread = { ...authoring({ lock: lockOf(ALL) }), libraryLock: undefined };
		rejects(() => projectWebProgramApplicationOutput(unread, configuration([LIBRARY_LOCK_FILE])), /could not be read/);
	});

	test('a Lock file that does not exist is a Build Configuration reject', () => {
		const error = thrown(() => projectWebProgramApplicationOutput(authoring(), configuration([LIBRARY_LOCK_FILE])));
		assert.ok(error instanceof BuildValidationError && error.stage === BuildValidationStage.BuildConfiguration, String(error));
	});

	test('Contract conflict / not satisfied, dependency not satisfied and missing implementation rejects', () => {
		// The registered versions are consistent, so these need other bundled Artifacts.
		const bundle = (descriptors: readonly (Partial<IReleaseDescriptor> & { id: string; kind: string; version: string })[]) => new Map(descriptors.map((descriptor): [string, IBundledRelease] => {
			const common = descriptor.kind === 'contract' ? {} : { language: 'csharp', environments: ['dotnet'], depends_on: {}, symbols: [] };
			const bytes = buildReleaseArtifact({ ...common, ...descriptor }, [{ path: 'csharp/A.cs', content: descriptor.id }], sha256Hex);
			return [descriptor.id, { id: descriptor.id, version: descriptor.version, sha256: sha256Hex(bytes), bytes }];
		}));
		const validate = (bundled: ReadonlyMap<string, IBundledRelease>, required: { library: string; executor: string }[] = []) => {
			const entries = (contract: boolean) => new Map([...bundled].filter(([id]) => id.endsWith('-contract') === contract));
			validateSelectedLibraryLock(serializeLibraryLock({ schema: 1, source: LIBRARY_LOCK_DEFAULT_SOURCE, contracts: entries(true), libraries: entries(false) }), { libraries: ['a'], required }, bundled);
		};
		const contract = { id: 'x-contract', kind: 'contract', version: '1.1.0' };
		const library = (id: string, implemented: string, depends_on: Record<string, string> = {}) => ({ id, kind: 'function', version: '1.0.0', implements: { contract: 'x-contract', version: implemented }, depends_on });
		validate(bundle([contract, library('a', '1.1.0')]));
		for (const [bundled, pattern] of [
			[bundle([contract, library('a', '1.1.0'), library('b', '2.0.0')]), /contract version conflict: x-contract 1\.1\.0/],
			[bundle([contract, library('a', '1.0.0')]), /contract not satisfied: a 1\.0\.0/],
			[bundle([contract, library('a', '1.1.0', { b: '^1.1.0' }), library('b', '1.1.0')]), /dependency not satisfied: a 1\.0\.0: it depends on b \^1\.1\.0/],
		] as const) {
			const error = thrown(() => validate(bundled));
			assert.ok(error instanceof LibraryVersionIntegrationError, String(error));
			assert.match(error.message, pattern);
		}
		assert.match(String(thrown(() => validate(bundle([contract, library('a', '1.1.0')]), [{ library: 'a', executor: 'Sin' }]))), /missing implementation: a 1\.0\.0: the Library does not implement Sin/);
	});

	test('a Registry / Ledger diagnostic rejects', () => {
		validateBundledLibraryVersions();
		assert.match(String(thrown(() => validateBundledLibraryVersions([{ id: 'primitive-csharp', message: 'raise the version' }]))), /Library Release Registry \/ Ledger Validate: primitive-csharp: raise the version/);
		assert.match(String(thrown(() => validateBundledLibraryVersions([], [{ id: 'host-x', message: 'dependency cycle' }]))), /Host \/ Storage Library Registry Validate: host-x: dependency cycle/);
	});

	test('an unresolvable Binding is still rejected by Function Executor Validate', () => {
		const data = { ...authoring(), functions: [] };
		const error = thrown(() => projectWebProgramApplicationOutput(data, configuration([])));
		assert.ok(error instanceof BuildValidationError && error.stage === BuildValidationStage.FunctionExecutor, String(error));
	});

	test('the Validation shows whether the Lock is selected; a rejected Lock plans nothing', async () => {
		const state = (model: BuildExportConfigurationModel) => librarySurfaceNodes(model.preview().report.libraries!)[1];
		const model = new BuildExportConfigurationModel(authoring({ lock: lockOf(ALL) }), createDeployTemplateRegistry([]));
		assert.strictEqual(state(model).attrs?.['data-pae-state'], 'lock-selected', 'shown without a Deploy Template');
		model.selectTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
		const preview = model.preview();
		assert.ok(preview.valid, preview.report.diagnostics.join('\n'));
		assert.strictEqual(preview.plan.filter(file => file.path === `build/output/${LIBRARY_LOCK_OUTPUT_FILE}`).length, 1);
		assert.ok(preview.plan.every(file => file.path.startsWith('build/output/')), 'the Lock of the Working Directory is never written');
		assert.ok(preview.plan.some(file => isBuildExportApplicationCodeFile(file) && file.source === LIBRARY_LOCK_FILE));

		await model.setConfig(LIBRARY_LOCK_FILE, false);
		const node = state(model);
		assert.strictEqual(node.attrs?.['data-pae-state'], 'lock-not-selected');
		assert.match(node.children![0].text!, /not selected \(the bundled versions are used\)/);
		assert.deepStrictEqual(node.children![1].children!.map(child => child.attrs?.['data-pae-item']).slice(0, 6), ['function-contract', 'runtime-contract', 'renderer-contract', 'host-contract', 'storage-contract', 'primitive-typescript']);

		for (const withTemplate of [false, true]) {
			const rejected = new BuildExportConfigurationModel(authoring({ lock: lockOf(ALL, lock => { lock.libraries['primitive-csharp'].version = '9.0.0'; }) }), createDeployTemplateRegistry([]));
			if (withTemplate) {
				rejected.selectTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
			}
			const result = rejected.preview();
			assert.deepStrictEqual([result.valid, result.report.stage, result.report.libraries, result.plan], [false, BuildValidationStage.LibraryVersion, undefined, []]);
			assert.match(result.report.diagnostics.join('\n'), /version not bundled: primitive-csharp 9\.0\.0/);
			assert.ok(result.report.dependencies);
		}
	});
});
