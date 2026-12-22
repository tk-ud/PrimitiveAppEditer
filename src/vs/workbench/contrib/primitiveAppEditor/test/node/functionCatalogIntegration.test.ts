/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Function Catalog completion integration (function.catalog-integration)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Catalog Scope, 17. Catalog Primitive Rules);
 *  boundary: 15. Registry Conformance, 18. Executor Dispatch, 30. Function Definition Declaration,
 *  31. Build Validation, 31. Application Code Integration, 31. Primitive Library Integration (build.primitive-library-integration)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { join } from '../../../../../base/common/path.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { FileService } from '../../../../../platform/files/common/fileService.js';
import { DiskFileSystemProvider } from '../../../../../platform/files/node/diskFileSystemProvider.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import { BuildValidationError, BuildValidationStage, IBuildAuthoringData, POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE, validateBuild } from '../../common/buildValidation.js';
import { DataEditorSelection } from '../../common/dataEditor.js';
import { DebugViewer } from '../../common/debugViewer.js';
import { editorDdlResources } from '../../common/editorDdlResources.js';
import { EnumRegistryIndex, readEnumRegistry } from '../../common/enumRegistry.js';
import { FunctionBindingService, IFunctionBindingArgument, readFunctionBindings } from '../../common/functionBinding.js';
import { readFunctionDependencies } from '../../common/functionDependency.js';
import { dispatch, UnknownFunctionException } from '../../common/functionDispatcher.js';
import { createFunctionPrimitiveExecutorCatalog, functionCatalog, implementedFunctionPrimitives } from '../../common/functionPrimitive.js';
import { IFunctionRegistryEntry, readFunctionRegistry } from '../../common/functionRegistry.js';
import { ProjectOpenSession, ProjectOpenState } from '../../common/projectOpenSession.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { RawDataService } from '../../common/rawData.js';
import { readRelationRegistry } from '../../common/relationRegistry.js';
import { RegistryService } from '../../common/registryService.js';
import { loadRuntimeExecutionPlan } from '../../common/runtimeExecutionPlan.js';
import { RuntimeLoop, RuntimePersistenceStatus } from '../../common/runtimeLoop.js';
import { readTableRegistry, TableColumnKind } from '../../common/tableRegistry.js';
import { projectWebProgramApplicationOutput } from '../../common/webProgramProjection.js';
import { primitiveLibraryResources } from '../../common/primitiveLibrary/primitiveLibraryResources.js';
import { primitiveLibraryRegistry } from '../../common/primitiveLibrary/registry.js';
import { resolvePrimitiveLibraryIntegration } from '../../common/primitiveLibraryIntegration.js';
import { postgresqlWebApplicationExecutionContexts } from '../../common/hostStorageIntegration.js';
import { ProjectSqliteDatabaseFactory } from '../../node/projectSqliteDatabase.js';

const TABLE = '00000000-0000-4000-8000-0000000000a9';
const ROW = '00000000-0000-4000-8000-0000000000b9';
const now = () => new Date('2026-12-08T00:00:00Z');
const hex = (index: number) => index.toString(16).padStart(2, '0');
const columnUuid = (index: number) => `00000000-0000-4000-8000-0000000007${hex(index)}`;
const bindingUuid = (index: number) => `00000000-0000-4000-8000-0000000006${hex(index)}`;

/** The 32 Catalog primitives explicitly listed in 17. Function Catalog (the trailing `...` adds none). */
const CATALOG_SCOPE = [
	'Linear', 'Sin', 'Exp', 'Logistic', 'Noise',
	'Set', 'Add', 'Clamp', 'Toggle', 'Compare',
	'Key', 'Axis', 'Pointer', 'Action',
	'Move', 'Rotate', 'Scale', 'Distance',
	'Trigger', 'Gate', 'Delay', 'Repeat',
	'Dialogue', 'Choice', 'Branch', 'Flag',
	'Query', 'Filter', 'Aggregate', 'Snapshot',
	'Save', 'Load',
];

type Field = { readonly name: string; readonly kind: string; readonly default?: unknown };
interface IDeclaration {
	readonly name: string;
	readonly executor: string;
	readonly input: readonly Field[];
	readonly constructor: readonly Field[];
	readonly parameters: readonly Field[];
	readonly output: { readonly kind: string };
}

const f = (name: string, kind: string, ...rest: [unknown?]): Field => rest.length ? { name, kind, default: rest[0] } : { name, kind };
const decl = (name: string, executor: string, input: Field[], constructor: Field[], parameters: Field[], output: string): IDeclaration =>
	({ name, executor, input, constructor, parameters, output: { kind: output } });

/**
 * One Function Definition Declaration per Catalog primitive, transcribed from the Registry examples of 16. Linear,
 * 17. Persistence Primitive and each 17. Category section (Set: Kind Variable T registered as double). The Registry
 * `name` differs from the executor (Human Identifier != Primitive select key, 18. Executor Dispatch).
 */
const DECLARATIONS: readonly IDeclaration[] = [
	decl('cat_linear', 'Linear', [f('x', 'double')], [f('subtract_b', 'bool', false)], [f('a', 'double', 1), f('b', 'double', 0)], 'double'),
	decl('cat_sin', 'Sin', [f('x', 'double')], [], [f('amplitude', 'double', 1), f('frequency', 'double', 1), f('phase', 'double', 0), f('offset', 'double', 0)], 'double'),
	decl('cat_exp', 'Exp', [f('x', 'double')], [], [f('a', 'double', 1), f('k', 'double', 1), f('b', 'double', 0)], 'double'),
	decl('cat_logistic', 'Logistic', [f('x', 'double')], [], [f('limit', 'double', 1), f('steepness', 'double', 1), f('midpoint', 'double', 0)], 'double'),
	decl('cat_noise', 'Noise', [f('x', 'double')], [f('seed', 'double', 0)], [f('amplitude', 'double', 1), f('frequency', 'double', 1)], 'double'),
	decl('cat_set', 'Set', [f('value', 'double')], [], [], 'double'),
	decl('cat_add', 'Add', [f('value', 'double')], [], [f('amount', 'double', 1)], 'double'),
	decl('cat_clamp', 'Clamp', [f('x', 'double')], [], [f('min', 'double', 0), f('max', 'double', 1)], 'double'),
	decl('cat_toggle', 'Toggle', [f('value', 'bool')], [], [], 'bool'),
	decl('cat_compare', 'Compare', [f('a', 'double')], [f('op', 'text', 'eq')], [f('b', 'double', 0), f('epsilon', 'double', 0)], 'bool'),
	decl('cat_key', 'Key', [f('value', 'json')], [], [], 'bool'),
	decl('cat_axis', 'Axis', [f('value', 'json')], [], [f('dead_zone', 'double', 0), f('scale', 'double', 1)], 'double'),
	decl('cat_pointer', 'Pointer', [f('value', 'json')], [], [], 'vector'),
	decl('cat_action', 'Action', [f('value', 'json'), f('previous', 'bool')], [f('phase', 'text', 'pressed')], [], 'bool'),
	decl('cat_move', 'Move', [f('position', 'vector'), f('velocity', 'vector')], [], [f('dt', 'double', 1)], 'vector'),
	decl('cat_rotate', 'Rotate', [f('angle', 'double')], [], [f('axis', 'vector', [0, 0, 1])], 'quaternion'),
	decl('cat_scale', 'Scale', [f('value', 'vector')], [], [f('factor', 'double', 1)], 'vector'),
	decl('cat_distance', 'Distance', [f('a', 'vector'), f('b', 'vector')], [], [], 'double'),
	decl('cat_trigger', 'Trigger', [f('events', 'json')], [], [], 'bool'),
	decl('cat_gate', 'Gate', [f('signal', 'bool')], [], [f('open', 'bool', true)], 'bool'),
	decl('cat_delay', 'Delay', [f('time', 'double')], [], [f('start', 'double', 0), f('duration', 'double', 0)], 'bool'),
	decl('cat_repeat', 'Repeat', [f('time', 'double')], [], [f('start', 'double', 0), f('interval', 'double', 1)], 'double'),
	decl('cat_dialogue', 'Dialogue', [f('lines', 'json')], [], [f('index', 'double', 0)], 'text'),
	decl('cat_choice', 'Choice', [f('options', 'json'), f('selection', 'double')], [], [], 'json'),
	decl('cat_branch', 'Branch', [f('condition', 'bool')], [], [f('when_true', 'text', ''), f('when_false', 'text', '')], 'text'),
	decl('cat_flag', 'Flag', [f('flags', 'json')], [], [f('name', 'text')], 'bool'),
	decl('cat_query', 'Query', [f('records', 'json')], [], [f('field', 'text'), f('value', 'json', null)], 'json'),
	decl('cat_filter', 'Filter', [f('records', 'json')], [f('op', 'text', 'eq')], [f('field', 'text'), f('value', 'json', null)], 'json'),
	decl('cat_aggregate', 'Aggregate', [f('records', 'json')], [f('op', 'text', 'count')], [f('field', 'text', ''), f('empty', 'double', 0)], 'double'),
	decl('cat_snapshot', 'Snapshot', [f('value', 'json')], [], [], 'json'),
	decl('cat_save', 'Save', [f('data', 'json')], [], [f('key', 'text')], 'bool'),
	decl('cat_load', 'Load', [], [], [f('key', 'text')], 'json'),
];

const records = [{ id: 'sword', price: 120 }, { id: 'potion', price: 10 }, { id: 'ether', price: 30 }];
const constant = (value: unknown): IFunctionBindingArgument => ({ source: 'constant', value } as IFunctionBindingArgument);
const time = (): IFunctionBindingArgument => ({ source: 'time' } as IFunctionBindingArgument);
const input = (key: string): IFunctionBindingArgument => ({ source: 'input', key } as IFunctionBindingArgument);
const event = (key: string): IFunctionBindingArgument => ({ source: 'event', key } as IFunctionBindingArgument);

interface ICase {
	readonly constructorValues?: Record<string, unknown>;
	readonly inputs: Record<string, IFunctionBindingArgument>;
	readonly parameters?: Record<string, IFunctionBindingArgument>;
	/** The Registry-shaped arguments the Runtime resolves for the frame (Dispatcher Argument Dispatch). */
	readonly args?: Record<string, unknown>;
	/** The value written to the Target by the first Preview frame (Save / Load: by the Result frame). */
	readonly expected: unknown;
}

/** The frame input of the Preview frame: Application-defined input names, frame events and frame time. */
const FRAME = { time: 2, progress: 0, input: { jump: 1, horizontal: 0.5, cursor: { x: 3, y: 4 }, fire: true }, events: ['hit'] };

/** One binding per primitive, with the Formula value of 17 for the Preview frame. */
const CASES: Readonly<Record<string, ICase>> = {
	Linear: { inputs: { x: constant(2) }, parameters: { a: constant(3), b: constant(1) }, expected: 7 },
	Sin: { inputs: { x: constant(0) }, parameters: { offset: constant(0.5) }, expected: 0.5 },
	Exp: { inputs: { x: constant(0) }, parameters: { b: constant(2) }, expected: 3 },
	Logistic: { inputs: { x: constant(0) }, parameters: { limit: constant(4) }, expected: 2 },
	Noise: { constructorValues: { seed: 7 }, inputs: { x: constant(0.25) }, args: { seed: 7, x: 0.25, amplitude: 1, frequency: 1 }, expected: undefined },
	Set: { inputs: { value: constant(5) }, expected: 5 },
	Add: { inputs: { value: constant(2) }, parameters: { amount: constant(3) }, expected: 5 },
	Clamp: { inputs: { x: constant(5) }, expected: 1 },
	Toggle: { inputs: { value: constant(true) }, expected: false },
	Compare: { constructorValues: { op: 'gt' }, inputs: { a: constant(2) }, parameters: { b: constant(1) }, expected: true },
	Key: { inputs: { value: input('jump') }, expected: true },
	Axis: { inputs: { value: input('horizontal') }, parameters: { scale: constant(2) }, expected: 1 },
	Pointer: { inputs: { value: input('cursor') }, expected: [3, 4] },
	Action: { inputs: { value: input('fire'), previous: constant(false) }, expected: true },
	Move: { inputs: { position: constant([0, 0]), velocity: constant([1, 2]) }, parameters: { dt: constant(2) }, expected: [2, 4] },
	Rotate: { inputs: { angle: constant(0) }, expected: [0, 0, 0, 1] },
	Scale: { inputs: { value: constant([1, 2]) }, parameters: { factor: constant(3) }, expected: [3, 6] },
	Distance: { inputs: { a: constant([0, 0]), b: constant([3, 4]) }, expected: 5 },
	Trigger: { inputs: { events: event('hit') }, expected: true },
	Gate: { inputs: { signal: constant(true) }, expected: true },
	Delay: { inputs: { time: time() }, parameters: { start: constant(0), duration: constant(1.5) }, expected: true },
	Repeat: { inputs: { time: time() }, parameters: { interval: constant(0.5) }, expected: 4 },
	Dialogue: { inputs: { lines: constant(['hello', 'bye']) }, parameters: { index: constant(1) }, expected: 'bye' },
	Choice: { inputs: { options: constant([{ go: 'left' }, { go: 'right' }]), selection: constant(1) }, expected: { go: 'right' } },
	Branch: { inputs: { condition: constant(true) }, parameters: { when_true: constant('yes'), when_false: constant('no') }, expected: 'yes' },
	Flag: { inputs: { flags: constant({ met: true }) }, parameters: { name: constant('met') }, expected: true },
	Query: { inputs: { records: constant(records) }, parameters: { field: constant('id'), value: constant('potion') }, expected: records[1] },
	Filter: { constructorValues: { op: 'lt' }, inputs: { records: constant(records) }, parameters: { field: constant('price'), value: constant(50) }, expected: [records[1], records[2]] },
	Aggregate: { constructorValues: { op: 'sum' }, inputs: { records: constant(records) }, parameters: { field: constant('price') }, expected: 160 },
	Snapshot: { inputs: { value: constant({ a: [1, 2] }) }, expected: { a: [1, 2] } },
	Save: { inputs: { data: constant({ hp: 80 }) }, parameters: { key: constant('slot1') }, expected: true },
	Load: { inputs: {}, parameters: { key: constant('slot1') }, expected: { hp: 80 } },
};

/** Target column kind of each Registry output kind (vector / quaternion values live in json columns). */
function targetKind(output: string): TableColumnKind {
	switch (output) {
		case 'double': return TableColumnKind.Double;
		case 'bool': return TableColumnKind.Bool;
		case 'text': return TableColumnKind.Text;
		default: return TableColumnKind.Json;
	}
}

/** Initial Target value of each Registry output kind (a Target holds a base value of its kind, 21. Merge Dispatch). */
const INITIAL: Readonly<Record<string, unknown>> = { double: 0, bool: false, text: '', json: null, vector: [0, 0], quaternion: [0, 0, 0, 1] };


suite('Primitive App Editor - Function Catalog completion integration (32 primitives: Declaration -> Binding -> Preview Runtime -> Build Validation)', () => {
	const disposables = new DisposableStore();
	const catalog = createFunctionPrimitiveExecutorCatalog();
	let tempRoot: string;
	let session: ProjectOpenSession;

	setup(async () => {
		const fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-fcatalog-'));
		session = new ProjectOpenSession(fileService, new ProjectSqliteDatabaseFactory(), editorDdlResources, catalog);
		await fs.mkdir(join(tempRoot, 'game', 'functions', 'catalog'), { recursive: true });
		for (const declaration of DECLARATIONS) {
			await fs.writeFile(join(tempRoot, 'game', 'functions', 'catalog', `${declaration.name}.function.json`), JSON.stringify(declaration, undefined, '\t'));
		}
	});

	teardown(async () => {
		await session.close();
		disposables.clear();
		await fs.rm(tempRoot, { recursive: true, force: true });
	});

	ensureNoDisposablesAreLeakedInTestSuite();

	test('implementedFunctionPrimitives, the executor catalog and the Dispatcher cover exactly the 32 listed Catalog primitives', () => {
		assert.deepStrictEqual(Object.values(functionCatalog).flat(), CATALOG_SCOPE, 'the Catalog lists 32 primitives; `...` adds none');
		assert.deepStrictEqual(implementedFunctionPrimitives.map(definition => definition.executor), CATALOG_SCOPE);
		assert.deepStrictEqual(Object.keys(CASES), CATALOG_SCOPE);
		assert.deepStrictEqual(DECLARATIONS.map(declaration => declaration.executor), CATALOG_SCOPE);
		for (const executor of CATALOG_SCOPE) {
			assert.ok(catalog.has(executor), `${executor} is in the executor catalog`);
			assert.ok(catalog.contractOf?.(executor), `${executor} has a Function Definition Contract`);
		}
		for (const outside of ['linear', 'Lerp', 'Random', 'Timer', 'Sum', '...', '']) {
			assert.ok(!catalog.has(outside), `${outside} is not a Code Primitive`);
			assert.throws(() => dispatch(outside, {}), UnknownFunctionException);
		}
		// Every executor resolves in the Dispatcher (an invalid argument fails Evaluate, never UnknownFunctionException).
		for (const executor of CATALOG_SCOPE) {
			try {
				dispatch(executor, {});
			} catch (error) {
				assert.ok(!(error instanceof UnknownFunctionException), `${executor} is dispatched`);
			}
		}
	});

	async function openAndBind() {
		const opened = await session.open(URI.file(join(tempRoot, 'game')));
		assert.strictEqual(opened.state, ProjectOpenState.Ready);
		assert.deepStrictEqual(opened.functionScan?.diagnostics, [], 'every Registry example Declaration conforms to its Code Primitive');
		const registered = await readFunctionRegistry(session.database!, catalog);
		assert.deepStrictEqual(registered.map(entry => entry.executor).sort(), [...CATALOG_SCOPE].sort(), 'Function Scan registers one entry per primitive');
		const byExecutor = new Map<string, IFunctionRegistryEntry>(registered.map(entry => [entry.executor, entry]));
		for (const entry of registered) {
			assert.strictEqual(entry.source, `functions/catalog/${entry.name}.function.json`);
		}

		await new RegistryService(session.database!).create({
			uuid: TABLE, index: 0, schema: LogicalNamespace.Items, name: 'catalog', label: 'Catalog',
			columns: DECLARATIONS.map((declaration, index) => ({
				uuid: columnUuid(index), index, name: declaration.executor.toLowerCase(), label: declaration.executor,
				kind: targetKind(declaration.output.kind), not_null: false, writable: true, searchable: targetKind(declaration.output.kind) !== TableColumnKind.Json,
			})),
		});
		const initial: Record<string, unknown> = { uuid: ROW };
		for (const declaration of DECLARATIONS) {
			initial[declaration.executor.toLowerCase()] = INITIAL[declaration.output.kind];
		}
		await new RawDataService(session.database!).insert(TABLE, initial);
		const bindings = new FunctionBindingService(session.database!, catalog, { now });
		for (const [index, executor] of CATALOG_SCOPE.entries()) {
			const item = CASES[executor];
			await bindings.insert({
				uuid: bindingUuid(index), index, function: { uuid: byExecutor.get(executor)!.uuid }, constructor: item.constructorValues ?? {}, execution: { kind: 'tick', contexts: ['frontend', 'backend'] },
				inputs: item.inputs, parameters: item.parameters ?? {},
				target: { address: { table_uuid: TABLE, row_uuid: ROW, column_uuid: columnUuid(index) }, merge: { kind: 'overwrite' } },
			});
		}
		return byExecutor;
	}

	test('every primitive: Function Scan registers its Declaration, a Function Binding binds it and the Debug Viewer Preview executes it in the Runtime Loop', async () => {
		await openAndBind();
		const { state, plan } = await loadRuntimeExecutionPlan(session.database!, catalog);
		assert.strictEqual(plan.length, CATALOG_SCOPE.length, 'every binding is planned');
		const tables = await readTableRegistry(session.database!);
		const viewer = new DebugViewer({ state, tables, enums: new EnumRegistryIndex(await readEnumRegistry(session.database!)), loop: new RuntimeLoop(state, plan) }, new DataEditorSelection());
		const value = (executor: string) => state.entities.get(ROW)!.properties.get(columnUuid(CATALOG_SCOPE.indexOf(executor)));

		// Request / Preview frame: every primitive runs once, in Execution Plan order.
		const first = viewer.preview(FRAME);
		assert.deepStrictEqual([...first.executed].sort(), CATALOG_SCOPE.map((_, index) => bindingUuid(index)).sort());
		for (const executor of CATALOG_SCOPE) {
			if (executor === 'Save' || executor === 'Load') {
				continue;
			}
			const item = CASES[executor];
			const expected = item.args ? dispatch(executor, item.args) : item.expected;
			assert.deepStrictEqual(value(executor), expected, `${executor} writes its Formula value through the Dispatcher`);
		}
		// Save / Load issue Persistence Requests for the Runtime Host; their Targets are unchanged in the Request frame.
		const save = bindingUuid(CATALOG_SCOPE.indexOf('Save'));
		const load = bindingUuid(CATALOG_SCOPE.indexOf('Load'));
		assert.deepStrictEqual(first.persistence.map(request => [request.binding_uuid, request.operation, request.key]), [[save, 'save', 'slot1'], [load, 'load', 'slot1']]);
		assert.strictEqual(value('Save'), false);
		assert.strictEqual(value('Load'), null);

		// Result frame: the Runtime Host's Persistence Results are reflected into the Save / Load Targets.
		viewer.preview({ ...FRAME, time: 3, persistence: [
			{ binding_uuid: save, operation: 'save', key: 'slot1', status: RuntimePersistenceStatus.Ok },
			{ binding_uuid: load, operation: 'load', key: 'slot1', status: RuntimePersistenceStatus.Ok, value: { hp: 80 } },
		] });
		assert.strictEqual(value('Save'), CASES.Save.expected);
		assert.deepStrictEqual(value('Load'), CASES.Load.expected);
		assert.strictEqual(viewer.frame().frame, 2);
	});

	async function authoring(): Promise<IBuildAuthoringData> {
		const database = session.database!;
		const tables = await readTableRegistry(database);
		return {
			tables,
			enums: await readEnumRegistry(database),
			relations: await readRelationRegistry(database),
			functions: await readFunctionRegistry(database, catalog),
			bindings: await readFunctionBindings(database),
			dependencies: await readFunctionDependencies(database),
			renderers: [],
			rendererBindings: [],
			assets: [],
			rawData: await Promise.all(tables.map(async table => ({ table_uuid: table.uuid, rows: await new RawDataService(database).select(table.uuid) }))),
			// Only the Function Definition Declarations: no Program of any Core Primitive exists in the Working Directory.
			workingDirectoryPaths: DECLARATIONS.map(declaration => `functions/catalog/${declaration.name}.function.json`).sort(),
			executorCatalog: catalog,
		};
	}

	function configuration(functions: readonly string[]): Record<string, unknown> {
		return {
			build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT,
			runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
			seed_data: { include: true, raw_data: { tables: [TABLE], exclude_rows: [] } },
			include: { assets: [], functions, scripts: [], config: [] },
			output_path: 'build/output',
		};
	}

	test('Build Validation Function Executor Validate resolves every primitive from the Primitive Library by Execution Context, with nothing in include.functions', async () => {
		await openAndBind();
		const data = await authoring();
		const { view } = validateBuild(data, configuration([]));
		assert.deepStrictEqual(view.functionPaths, []);
		// The binding without execution.contexts is rejected (never assigned a Context implicitly), naming binding / executor.
		for (const executor of ['Linear', 'Save']) {
			const index = CATALOG_SCOPE.indexOf(executor);
			const bindings = data.bindings.map(binding => binding.uuid === bindingUuid(index) ? { ...binding, execution: { kind: binding.execution.kind } } : binding);
			assert.throws(() => validateBuild({ ...data, bindings }, configuration([])), (error: unknown) =>
				error instanceof BuildValidationError && error.stage === BuildValidationStage.FunctionExecutor
				&& error.message.includes(`binding '${bindingUuid(index)}' executor '${executor}': execution context undefined`), `${executor} without contexts`);
		}
	});

	test('Build integrates the Primitive Library: every used executor in csharp (api/PrimitiveLibrary/) and typescript (ui/lib/primitive-library/), copied from the Library Resource', async () => {
		await openAndBind();
		const data = await authoring();
		const { result } = projectWebProgramApplicationOutput(data, configuration([]));
		assert.deepStrictEqual(result.application, [], 'no Application code implements a Core Primitive');
		const files = new Map(result.files.map(file => [file.path, file.content]));
		for (const entry of primitiveLibraryRegistry) {
			for (const [language, directory] of [['csharp', 'api/PrimitiveLibrary/'], ['typescript', 'ui/lib/primitive-library/']] as const) {
				const implementation = entry.implementations.find(candidate => candidate.language === language)!;
				const resource = primitiveLibraryResources.find(candidate => candidate.path === implementation.path)!;
				const path = `${directory}${implementation.path.slice(implementation.path.lastIndexOf('/') + 1)}`;
				assert.strictEqual(files.get(path), resource.content, `${entry.executor} ${language} is the Library Resource verbatim at ${path}`);
			}
		}
		assert.strictEqual(files.get('api/PrimitiveLibrary/Support.cs'), primitiveLibraryResources.find(resource => resource.path === 'csharp/Support.cs')!.content);
		assert.strictEqual(files.get('ui/lib/primitive-library/support.ts'), primitiveLibraryResources.find(resource => resource.path === 'typescript/support.ts')!.content);
		assert.ok(![...files.keys()].some(path => path.includes('dart')), 'the Dart Library is integrated into no Build Target');
		// FunctionRuntime resolves every Core Primitive by executor; no generated file implements an Application Function.
		const runtime = files.get('api/FunctionRuntime.cs')!;
		for (const executor of CATALOG_SCOPE) {
			assert.ok(runtime.includes(`["${executor}"] = global::PrimitiveAppEditor.PrimitiveLibrary.${executor}.EvaluateArguments`), `${executor} resolves to its Library implementation`);
			assert.doesNotMatch([...files.values()].join('\n'), new RegExp(`Executor\\s*=>\\s*"${executor}"`));
		}
		// The frontend table carries the same Constructor Bind values / parameter defaults as the Editor Runtime instance.
		const { plan } = await loadRuntimeExecutionPlan(session.database!, catalog);
		const functions = files.get('ui/lib/functions.ts')!;
		for (const step of plan) {
			assert.ok(functions.includes(`"${step.binding.uuid}": {\n\t\t"executor": "${step.definition.executor}"`), `${step.definition.executor} is a frontend binding`);
		}
		assert.doesNotMatch(functions, /fetch\(|https?:/, 'the frontend never requests a Primitive execution over HTTP');
	});

	test('the single-binding call contract gives the Editor Runtime result: Constructor Bind values + parameter defaults + resolved arguments (vector-conformant TypeScript)', async () => {
		await openAndBind();
		const data = await authoring();
		const resolved = resolvePrimitiveLibraryIntegration(data.bindings, data.functions, postgresqlWebApplicationExecutionContexts);
		const { plan } = await loadRuntimeExecutionPlan(session.database!, catalog);
		for (const step of plan) {
			const call = resolved.find(binding => binding.binding === step.binding.uuid)!;
			assert.deepStrictEqual(call.contexts.map(context => [context.context, context.language]), [['backend', 'csharp'], ['frontend', 'typescript']]);
			assert.deepStrictEqual({ ...call.constructor, ...call.parameters }, { ...step.instance.constructor_values, ...step.instance.parameter_defaults }, `${step.definition.executor} call table`);
			assert.deepStrictEqual(call.kinds, step.instance.kind_variables);
			const executor = step.definition.executor;
			const item = CASES[executor];
			const args = item.args ?? Object.fromEntries(Object.entries({ ...item.inputs, ...item.parameters }).filter(([, argument]) => argument.source === 'constant').map(([name, argument]) => [name, argument.value]));
			if (Object.values({ ...item.inputs, ...item.parameters }).some(argument => argument.source !== 'constant') && !item.args) {
				continue;
			}
			assert.deepStrictEqual(dispatch(executor, { ...call.constructor, ...call.parameters, ...args }, call.kinds), step.instance.invoke(args), `${executor}: same output as the Editor Runtime instance`);
		}
	});

	test('Linear / Save / Load regression: same executors, Registry examples and Persistence Request contract', () => {
		assert.strictEqual(dispatch('Linear', { x: 2, a: 3, b: 1 }), 7);
		assert.strictEqual(dispatch('Linear', { x: 2, a: 3, b: 1, subtract_b: true }), 5);
		assert.deepStrictEqual(dispatch('Save', { data: { hp: 1 }, key: 'slot' }), { operation: 'save', key: 'slot', data: { hp: 1 } });
		assert.deepStrictEqual(dispatch('Load', { key: 'slot' }), { operation: 'load', key: 'slot' });
	});
});
