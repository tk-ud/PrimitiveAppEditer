/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Generated Function Runtime integration (build.generated-runtime-integration)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Generated Function Runtime);
 *  boundary: 22. Runtime Contract, 31. Primitive Library Integration, 31. Application Code Integration
 *  library.host-storage-build-integration: Host Storage Library.md (10. Output paths)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { BuildValidationError, IBuildAuthoringData, POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE } from '../../common/buildValidation.js';
import { createFunctionBindingEntry, IFunctionBindingArgument, IFunctionBindingEntry } from '../../common/functionBinding.js';
import { createFunctionDependencyEntry, IFunctionDependencyEntry } from '../../common/functionDependency.js';
import { createFunctionPrimitiveExecutorCatalog, linearDefinition, loadDefinition, saveDefinition, sinDefinition, toFunctionRegistryEntryInput } from '../../common/functionPrimitive.js';
import { createFunctionRegistryEntry } from '../../common/functionRegistry.js';
import { FRONTEND_RUNTIME_HOST_FILE, RUNTIME_LIBRARY_API_DIRECTORY, RUNTIME_LIBRARY_UI_DIRECTORY, RUNTIME_UI_DEFINITION_FILE } from '../../common/generatedFunctionRuntime.js';
import { hostLibraryResources } from '../../common/hostLibrary/hostLibraryResources.js';
import { hostStorageOutputDirectories } from '../../common/hostStorageIntegration.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { createTypescriptRuntimePrimitives } from '../../common/runtimeLibrary/runtimeLibraryPrimitives.js';
import { runtimeLibraryResources } from '../../common/runtimeLibrary/runtimeLibraryResources.js';
import { IApplicationDefinitionTable, initialStateEntityOf, initialStateRowsOf, runtimeDefinitionOf } from '../../common/runtimeLibrary/typescript/application.js';
import { Runtime } from '../../common/runtimeLibrary/typescript/runtime.js';
import { storageLibraryResources } from '../../common/storageLibrary/storageLibraryResources.js';
import { createTableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';
import { projectWebProgramApplicationOutput, WEB_PROGRAM_DEFINITION_FILE } from '../../common/webProgramProjection.js';

const TABLE = '00000000-0000-4000-8000-0000000003a1';
const ROW = '00000000-0000-4000-8000-0000000003b1';
const BASE = '00000000-0000-4000-8000-0000000003c1';
const CHAINED = '00000000-0000-4000-8000-0000000003c2';
const ACCUM = '00000000-0000-4000-8000-0000000003c3';
const LINEAR = '00000000-0000-4000-8000-0000000003f1';
const UNUSED = '00000000-0000-4000-8000-0000000003f2';
const PRODUCER = '00000000-0000-4000-8000-0000000003d1';
const CONSUMER = '00000000-0000-4000-8000-0000000003d2';
const BACKEND_ONLY = '00000000-0000-4000-8000-0000000003d3';
const SAVE = '00000000-0000-4000-8000-0000000003f3';
const LOAD = '00000000-0000-4000-8000-0000000003f4';
const SAVE_BINDING = '00000000-0000-4000-8000-0000000003d4';
const LOAD_BINDING = '00000000-0000-4000-8000-0000000003d5';
const DATA = '00000000-0000-4000-8000-0000000003c4';
const SAVED = '00000000-0000-4000-8000-0000000003c5';
const LOADED = '00000000-0000-4000-8000-0000000003c6';
const NOW = '2026-12-15T00:00:00.000Z';
const now = () => new Date(NOW);

const address = (column: string) => ({ table_uuid: TABLE, row_uuid: ROW, column_uuid: column });

function linear(uuid: string, index: number, contexts: readonly string[], x: IFunctionBindingArgument, column: string, merge: 'overwrite' | 'overlay'): IFunctionBindingEntry {
	return createFunctionBindingEntry({
		uuid, index, function: { uuid: LINEAR }, constructor: {}, execution: { kind: 'tick', contexts },
		inputs: { x }, parameters: { a: { source: 'constant', value: 3 } }, target: { address: address(column), merge: { kind: merge } },
	}, undefined, now);
}

/** base (state) -> producer (overwrite chained) -> consumer (function_output, overlay accum) in both Contexts; one backend-only binding. */
function chain(contexts: readonly string[] = ['frontend', 'backend']): { readonly bindings: IFunctionBindingEntry[]; readonly dependencies: IFunctionDependencyEntry[] } {
	return {
		bindings: [
			linear(PRODUCER, 0, contexts, { source: 'state', address: address(BASE) }, CHAINED, 'overwrite'),
			linear(CONSUMER, 1, contexts, { source: 'function_output', function_binding_uuid: PRODUCER }, ACCUM, 'overlay'),
		],
		dependencies: [createFunctionDependencyEntry({ uuid: '00000000-0000-4000-8000-0000000003e1', source_binding: { uuid: PRODUCER }, target_binding: { uuid: CONSUMER }, target_input: { name: 'x' } }, undefined, now)],
	};
}

function authoring(bindings: readonly IFunctionBindingEntry[], dependencies: readonly IFunctionDependencyEntry[], workingDirectoryPaths: readonly string[] = []): IBuildAuthoringData {
	const columns = [[BASE, 'base'], [CHAINED, 'chained'], [ACCUM, 'accum']].map(([uuid, name], index) => ({ uuid, index, name, kind: TableColumnKind.Double, not_null: false, writable: true, searchable: false }));
	// Save / Load data and targets (31. Persistence Host tests).
	columns.push(...([[DATA, 'data', TableColumnKind.Json], [SAVED, 'saved', TableColumnKind.Bool], [LOADED, 'loaded', TableColumnKind.Json]] as const).map(([uuid, name, kind], index) => ({ uuid, index: index + 3, name, kind, not_null: false, writable: true, searchable: false })));
	return {
		tables: [createTableRegistryEntry({ uuid: TABLE, index: 0, schema: LogicalNamespace.Items, name: 'runtime_state', columns, created_at: NOW })],
		enums: [], relations: [],
		functions: [
			createFunctionRegistryEntry({ uuid: LINEAR, ...toFunctionRegistryEntryInput(linearDefinition, 0) }, undefined, now),
			// Not referenced by any binding: not read by the Runtime (its executor is not integrated in any Context).
			createFunctionRegistryEntry({ uuid: UNUSED, ...toFunctionRegistryEntryInput(sinDefinition, 1) }, undefined, now),
			createFunctionRegistryEntry({ uuid: SAVE, ...toFunctionRegistryEntryInput(saveDefinition, 2) }, undefined, now),
			createFunctionRegistryEntry({ uuid: LOAD, ...toFunctionRegistryEntryInput(loadDefinition, 3) }, undefined, now),
		],
		bindings, dependencies, renderers: [], rendererBindings: [], assets: [],
		rawData: [{ table_uuid: TABLE, rows: [{ uuid: ROW, values: { [BASE]: 2, [CHAINED]: 0, [ACCUM]: 10 } }] }],
		workingDirectoryPaths, executorCatalog: createFunctionPrimitiveExecutorCatalog(),
	};
}

const configuration = (functions: readonly string[] = []) => ({
	build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT, runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
	seed_data: { include: true, raw_data: { tables: [TABLE], exclude_rows: [] } },
	include: { assets: [], functions, scripts: [], config: [] }, output_path: 'build/out',
});

/** Save (input) / Load (event) of key 'slot1' in `contexts` (31. Persistence Host). */
function persistence(contexts: readonly string[]): IFunctionBindingEntry[] {
	return [
		createFunctionBindingEntry({
			uuid: SAVE_BINDING, index: 10, function: { uuid: SAVE }, constructor: {}, execution: { kind: 'input', contexts },
			inputs: { data: { source: 'state', address: address(DATA) } }, parameters: { key: { source: 'constant', value: 'slot1' } },
			target: { address: address(SAVED), merge: { kind: 'overwrite' } },
		}, undefined, now),
		createFunctionBindingEntry({
			uuid: LOAD_BINDING, index: 11, function: { uuid: LOAD }, constructor: {}, execution: { kind: 'event', contexts },
			inputs: {}, parameters: { key: { source: 'constant', value: 'slot1' } }, target: { address: address(LOADED), merge: { kind: 'overwrite' } },
		}, undefined, now),
	];
}

function project(bindings: readonly IFunctionBindingEntry[], dependencies: readonly IFunctionDependencyEntry[] = []) {
	return projectWebProgramApplicationOutput(authoring(bindings, dependencies), configuration()).result;
}

const HOST = hostStorageOutputDirectories['host-aspnetcore-csharp'];
const PORT = hostStorageOutputDirectories['storage-port-csharp'];
const POSTGRESQL = hostStorageOutputDirectories['storage-postgresql-csharp'];
const BROWSER = hostStorageOutputDirectories['host-browser-typescript'];
const REMOVED = /^api\/(?:BackendRuntime\.cs|RuntimePersistence\.cs|PersistenceHost\/)/;

suite('Primitive App Editor - Generated Function Runtime (31. Generated Function Runtime)', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('Output: the Runtime Library and Host of each Context with a Binding, copied verbatim, deterministic paths', () => {
		const { bindings, dependencies } = chain();
		const result = project([...bindings, linear(BACKEND_ONLY, 2, ['backend'], { source: 'constant', value: 1 }, BASE, 'overwrite')], dependencies);
		const content = (path: string) => result.files.find(file => file.path === path)?.content;
		for (const resource of runtimeLibraryResources.filter(candidate => candidate.language !== 'csharpPersistenceHost')) { // superseded by the Storage Library, not output
			const name = resource.path.slice(resource.path.lastIndexOf('/') + 1);
			const directory = resource.language === 'typescript' ? RUNTIME_LIBRARY_UI_DIRECTORY : RUNTIME_LIBRARY_API_DIRECTORY;
			assert.strictEqual(content(`${directory}${name}`), resource.content, `${resource.path} copied verbatim`);
		}
		assert.strictEqual(content(RUNTIME_UI_DEFINITION_FILE), content(WEB_PROGRAM_DEFINITION_FILE), 'the UI holds the same Application Definition');
		const frontend = content(FRONTEND_RUNTIME_HOST_FILE)!;
		assert.match(frontend, /runtimeDefinitionOf\(applicationDefinition, 'frontend'\)/);
		assert.match(frontend, /return loadBrowserHost\(\{\n\t\tdefinition: applicationDefinition,\n\t\tprimitives,/);
		assert.match(frontend, /\['Linear', linearImplementation\]/);
		const program = content('api/Program.cs')!;
		assert.match(program, /\["Linear"\] = global::PrimitiveAppEditor\.PrimitiveLibrary\.Linear\.EvaluateArguments/);
		const backend = program;
		for (const host of [frontend, backend]) {
			// The Plan is built by the Library at Load: no binding uuid, Plan, Source Resolve or Target Merge is generated as code.
			assert.ok(![PRODUCER, CONSUMER, BACKEND_ONLY].some(uuid => host.includes(uuid)), 'no binding is generated into the Host');
			assert.doesNotMatch(host, /orderPlan|function_output|overlay|\bmerge/i);
		}
		const load = program.indexOf('await app.LoadPrimitiveHostAsync();');
		assert.ok(load > program.indexOf('app.Services.GetRequiredService<FunctionRuntime>();') && load < program.indexOf('app.UseCors();') && load < program.indexOf('app.MapGet('), 'Load before any endpoint');
		assert.match(program.slice(load), /^[^}]*\}\ncatch \(Exception e\)\n\{[^}]*\{e\.Message\}[^}]*Environment\.ExitCode = 1;\n\treturn;/, 'a Load reject stops the startup');
		assert.ok(program.indexOf('app.MapPrimitiveHost();') > program.indexOf('app.UseAuthorization();'));
		assert.strictEqual(program.split('AddPrimitivePostgreSqlStorage()').length, 2, 'one Storage is registered');
		assert.doesNotMatch(program, /\.AllowAnonymous\(|\.RequireAuthorization\(/, 'the Application authorization policy applies');
		// Without a frontend Save / Load Binding the UI has no Persistence endpoint client.
		assert.doesNotMatch(frontend, /createPersistenceTransport|primitive-host\/persistence/);
		assert.strictEqual(JSON.stringify(project([...bindings, linear(BACKEND_ONLY, 2, ['backend'], { source: 'constant', value: 1 }, BASE, 'overwrite')], dependencies)), JSON.stringify(result), 'deterministic');
	});

	test('Output: the Host / Storage Libraries are copied to the paths of Host Storage Library 10.', () => {
		const result = project([...chain().bindings, ...persistence(['frontend', 'backend'])], chain().dependencies);
		const outputs = [
			[HOST, 'api/PrimitiveHost/', hostLibraryResources, 'aspnetcore/csharp/'], [PORT, 'api/PrimitiveStorage/Port/', storageLibraryResources, 'port/csharp/'],
			[POSTGRESQL, 'api/PrimitiveStorage/PostgreSql/', storageLibraryResources, 'postgresql/csharp/'], [BROWSER, 'ui/lib/primitive-host/', hostLibraryResources, 'web/typescript/'],
		] as const;
		for (const [directory, path, resources, source] of outputs) {
			assert.strictEqual(directory, path);
			const expected = resources.filter(resource => resource.path.startsWith(source)).map(resource => [
				`${path}${resource.path.slice(source.length)}`, resource.content.replaceAll('../../../runtimeLibrary/typescript/', '../runtime/'),
			]);
			assert.ok(expected.length > 0);
			assert.deepStrictEqual(result.files.filter(file => file.path.startsWith(path)).map(file => [file.path, file.content]), expected);
		}
		// Every relative import of the browser Host resolves inside the Output.
		for (const file of result.files.filter(candidate => candidate.path.startsWith(BROWSER))) {
			for (const [, specifier] of file.content.matchAll(/from '([^']+)\.js'/g)) {
				const target = specifier.startsWith('../runtime/') ? `${RUNTIME_LIBRARY_UI_DIRECTORY}${specifier.slice('../runtime/'.length)}` : `${BROWSER}${specifier.slice('./'.length)}`;
				assert.ok(result.files.some(candidate => candidate.path === `${target}.ts`), `${file.path}: ${specifier}`);
			}
		}
		assert.ok(!result.files.some(file => REMOVED.test(file.path)));
		assert.ok(result.files.filter(file => file.path.startsWith(RUNTIME_LIBRARY_API_DIRECTORY)).every(file => !/\bNpgsql\b|System\.Data|DbConnection/.test(file.content)));
	});

	test('Output: only the Contexts whose Host runs get a Runtime, Host and Storage', () => {
		const directories = (result: ReturnType<typeof project>) => [
			RUNTIME_LIBRARY_API_DIRECTORY, 'api/PrimitiveLibrary/', HOST, PORT, POSTGRESQL, RUNTIME_LIBRARY_UI_DIRECTORY, BROWSER, FRONTEND_RUNTIME_HOST_FILE, RUNTIME_UI_DEFINITION_FILE,
		].filter(directory => result.files.some(file => file.path.startsWith(directory)));
		const program = (result: ReturnType<typeof project>) => result.files.find(file => file.path === 'api/Program.cs')!.content;
		const API = [RUNTIME_LIBRARY_API_DIRECTORY, 'api/PrimitiveLibrary/', HOST, PORT, POSTGRESQL];
		const UI = [RUNTIME_LIBRARY_UI_DIRECTORY, BROWSER, FRONTEND_RUNTIME_HOST_FILE, RUNTIME_UI_DEFINITION_FILE];
		const composition = /PrimitiveHost|PrimitivePostgreSqlStorage/;

		const backendOnly = project([linear(BACKEND_ONLY, 0, ['backend'], { source: 'constant', value: 1 }, BASE, 'overwrite')]);
		assert.deepStrictEqual(directories(backendOnly), API);
		assert.match(program(backendOnly), composition);
		const frontendOnly = project(chain(['frontend']).bindings, chain(['frontend']).dependencies);
		assert.deepStrictEqual(directories(frontendOnly), UI);
		assert.doesNotMatch(program(frontendOnly), composition);
		const none = project([]);
		assert.deepStrictEqual(directories(none), []);
		assert.doesNotMatch(program(none), composition);

		// The backend Host serves the Persistence endpoint of a frontend Save / Load, with the Libraries it depends on and no executor.
		const frontendSave = project(persistence(['frontend']));
		assert.deepStrictEqual(directories(frontendSave), [...API, ...UI]);
		assert.deepStrictEqual(frontendSave.files.filter(file => file.path.startsWith('api/PrimitiveLibrary/')).map(file => file.path), ['api/PrimitiveLibrary/Support.cs']);
		assert.match(program(frontendSave), composition);
		assert.doesNotMatch(program(frontendSave), /EvaluateArguments/);
	});

	test('Persistence: a frontend Save / Load gives the browser Host the endpoint client', () => {
		const frontend = (contexts: readonly string[]) => project(persistence(contexts)).files.find(file => file.path === FRONTEND_RUNTIME_HOST_FILE)?.content;
		assert.match(frontend(['frontend', 'backend'])!, /\t\tpersistence: createPersistenceTransport\(API_BASE, options\.init\),/);
		assert.match(frontend(['frontend'])!, /IRuntimePersistenceDiagnosticEvent/);
		assert.doesNotMatch(frontend(['frontend'])!, /localStorage|sessionStorage|indexedDB|scope/i, 'no browser storage; the browser never names a scope');
		assert.strictEqual(frontend(['backend']), undefined);
	});

	test('Build Validation: Application code colliding with a Runtime Library / Host path is rejected (never overwritten)', () => {
		const { bindings, dependencies } = chain();
		for (const source of ['functions/ui/lib/runtime/frame.ts', 'functions/ui/lib/function-runtime.ts', 'functions/ui/application.definition.json', 'functions/ui/lib/primitive-host/Host.ts']) {
			let thrown: unknown;
			try {
				projectWebProgramApplicationOutput(authoring(bindings, dependencies, [source]), configuration([source]));
			} catch (error) {
				thrown = error;
			}
			assert.ok(thrown instanceof BuildValidationError && /collides with the generated file/.test(thrown.message), `${source}: ${thrown instanceof Error ? thrown.message : String(thrown)}`);
		}
	});

	test('Load: a Definition the Build accepted is Loaded by the Runtime Library in each Context from application.definition.json', () => {
		const { bindings, dependencies } = chain();
		const result = project([...bindings, linear(BACKEND_ONLY, 2, ['backend'], { source: 'constant', value: 1 }, BASE, 'overwrite')], dependencies);
		const application = JSON.parse(result.files.find(file => file.path === WEB_PROGRAM_DEFINITION_FILE)!.content);
		const table: IApplicationDefinitionTable = application.tables.find((candidate: IApplicationDefinitionTable) => candidate.uuid === TABLE);
		// The generated Table read API returns the row keyed by column name, including the row identity column.
		const row = { uuid: ROW, base: 2, chained: 0, accum: 10 };
		for (const [context, plan] of [['frontend', [PRODUCER, CONSUMER]], ['backend', [PRODUCER, CONSUMER, BACKEND_ONLY]]] as const) {
			const definition = runtimeDefinitionOf(application, context);
			assert.deepStrictEqual(definition.functions.map(entry => entry.uuid), [LINEAR], 'only the referenced function_registry entries');
			const rows = initialStateRowsOf(definition, context);
			assert.deepStrictEqual(rows, [{ table_uuid: TABLE, row_uuid: ROW, bindings: [...plan].sort() }]);
			const runtime = new Runtime(definition, { entities: rows.map(() => initialStateEntityOf(table, ROW, row)) }, { primitives: createTypescriptRuntimePrimitives(), context });
			assert.deepStrictEqual(runtime.plan, plan);
			const frame = runtime.step({ time: 0, progress: 0, input: {}, events: [] });
			assert.deepStrictEqual(frame.executed, plan);
			assert.deepStrictEqual(runtime.state.entities[0].properties, { [BASE]: context === 'backend' ? 3 : 2, [CHAINED]: 6, [ACCUM]: 10 + 18 });
		}
	});
});
