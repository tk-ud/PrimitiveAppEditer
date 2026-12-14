/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Data Primitives in Runtime frames (function.primitive-data)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Data Primitive); boundary: 17. Catalog Primitive Rules,
 *  19. Source, 21. Merge Dispatch, 22. Execute / Persistence Request, 24. Runtime State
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
import { editorDdlResources } from '../../common/editorDdlResources.js';
import { FunctionBindingService, IFunctionBindingArgument } from '../../common/functionBinding.js';
import { FunctionDependencyService } from '../../common/functionDependency.js';
import { createFunctionPrimitiveExecutorCatalog } from '../../common/functionPrimitive.js';
import { IFunctionRegistryEntry, readFunctionRegistry } from '../../common/functionRegistry.js';
import { ProjectOpenSession, ProjectOpenState } from '../../common/projectOpenSession.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { RawDataService } from '../../common/rawData.js';
import { RegistryService } from '../../common/registryService.js';
import { loadRuntimeExecutionPlan } from '../../common/runtimeExecutionPlan.js';
import { RuntimeLoop } from '../../common/runtimeLoop.js';
import { TableColumnKind } from '../../common/tableRegistry.js';
import { ProjectSqliteDatabaseFactory } from '../../node/projectSqliteDatabase.js';

const SHOP = '00000000-0000-4000-8000-0000000000a8';
const ROW = '00000000-0000-4000-8000-0000000000b8';
const ITEMS = '00000000-0000-4000-8000-0000000000e1';
const FOUND = '00000000-0000-4000-8000-0000000000e2';
const CHEAP = '00000000-0000-4000-8000-0000000000e3';
const TOTAL = '00000000-0000-4000-8000-0000000000e4';
const COUNT = '00000000-0000-4000-8000-0000000000e5';
const SNAPSHOT = '00000000-0000-4000-8000-0000000000e6';
const LIMIT = '00000000-0000-4000-8000-0000000000e7';
const now = () => new Date('2026-12-08T00:00:00Z');
const at = (column: string) => ({ table_uuid: SHOP, row_uuid: ROW, column_uuid: column });
const state = (column: string): IFunctionBindingArgument => ({ source: 'state', address: at(column) } as IFunctionBindingArgument);
const constant = (value: unknown): IFunctionBindingArgument => ({ source: 'constant', value } as IFunctionBindingArgument);
const output = (binding: string): IFunctionBindingArgument => ({ source: 'function_output', function_binding_uuid: binding } as IFunctionBindingArgument);
const bindingUuid = (index: number) => `00000000-0000-4000-8000-0000000005${String(index).padStart(2, '0')}`;

/** Function Definition Declarations (Registry name != executor, defaults omitted). */
const declarations = [
	{ name: 'find_item', executor: 'Query', constructor: [], input: [{ name: 'records', kind: 'json' }], parameters: [{ name: 'field', kind: 'text' }, { name: 'value', kind: 'json' }], output: { kind: 'json' } },
	{ name: 'select_items', executor: 'Filter', constructor: [{ name: 'op', kind: 'text' }], input: [{ name: 'records', kind: 'json' }], parameters: [{ name: 'field', kind: 'text' }, { name: 'value', kind: 'json' }], output: { kind: 'json' } },
	{ name: 'summarize', executor: 'Aggregate', constructor: [{ name: 'op', kind: 'text' }], input: [{ name: 'records', kind: 'json' }], parameters: [{ name: 'field', kind: 'text' }, { name: 'empty', kind: 'double' }], output: { kind: 'double' } },
	{ name: 'capture', executor: 'Snapshot', constructor: [], input: [{ name: 'value', kind: 'json' }], parameters: [], output: { kind: 'json' } },
	{ name: 'replace_items', executor: 'Set', constructor: [], input: [{ name: 'value', kind: 'json' }], parameters: [], output: { kind: 'json' } },
];

interface IBinding {
	readonly fn: string;
	readonly constructorValues?: Record<string, unknown>;
	readonly execution?: string;
	readonly inputs: Record<string, IFunctionBindingArgument>;
	readonly parameters?: Record<string, IFunctionBindingArgument>;
	readonly target: string;
}

const inventory = [
	{ id: 'sword', price: 120, owned: true },
	{ id: 'potion', price: 10, owned: false },
	{ id: 'ether', price: 30, owned: false },
];

suite('Primitive App Editor - Data Primitives through Declaration Scan -> Function Binding -> Runtime frames', () => {
	const disposables = new DisposableStore();
	const catalog = createFunctionPrimitiveExecutorCatalog();
	let tempRoot: string;
	let session: ProjectOpenSession;
	let functions: Map<string, IFunctionRegistryEntry>;

	setup(async () => {
		const fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-fdata-'));
		session = new ProjectOpenSession(fileService, new ProjectSqliteDatabaseFactory(), editorDdlResources, catalog);
		await fs.mkdir(join(tempRoot, 'game', 'functions'), { recursive: true });
		for (const declaration of declarations) {
			await fs.writeFile(join(tempRoot, 'game', 'functions', `${declaration.name}.function.json`), JSON.stringify(declaration, undefined, '\t'));
		}
		const opened = await session.open(URI.file(join(tempRoot, 'game')));
		assert.strictEqual(opened.state, ProjectOpenState.Ready);
		assert.deepStrictEqual(opened.functionScan?.diagnostics, [], 'every Declaration conforms to its Code Primitive');
		functions = new Map((await readFunctionRegistry(session.database!, catalog)).map(entry => [entry.name, entry]));
		assert.strictEqual(functions.size, declarations.length);
		const column = (uuid: string, index: number, name: string, kind: TableColumnKind) => ({ uuid, index, name, label: name, kind, not_null: false, writable: true, searchable: true });
		await new RegistryService(session.database!).create({
			uuid: SHOP, index: 0, schema: LogicalNamespace.Items, name: 'shop', label: 'Shop',
			columns: [
				column(ITEMS, 0, 'items', TableColumnKind.Json), column(FOUND, 1, 'found', TableColumnKind.Json), column(CHEAP, 2, 'cheap', TableColumnKind.Json),
				column(TOTAL, 3, 'total', TableColumnKind.Double), column(COUNT, 4, 'count', TableColumnKind.Double), column(SNAPSHOT, 5, 'snapshot', TableColumnKind.Json),
				column(LIMIT, 6, 'limit', TableColumnKind.Double),
			],
		});
	});

	teardown(async () => {
		await session.close();
		disposables.clear();
		await fs.rm(tempRoot, { recursive: true, force: true });
	});

	ensureNoDisposablesAreLeakedInTestSuite();

	async function load(initial: Record<string, unknown>, bindings: readonly IBinding[]) {
		await new RawDataService(session.database!).insert(SHOP, { uuid: ROW, ...initial });
		const service = new FunctionBindingService(session.database!, catalog, { now });
		const uuids: string[] = [];
		for (const [index, binding] of bindings.entries()) {
			const uuid = bindingUuid(index);
			uuids.push(uuid);
			await service.insert({
				uuid, index, function: { uuid: functions.get(binding.fn)!.uuid }, constructor: binding.constructorValues ?? {}, execution: { kind: binding.execution ?? 'tick' },
				inputs: binding.inputs, parameters: binding.parameters ?? {}, target: { address: at(binding.target), merge: { kind: 'overwrite' } },
			});
		}
		const dependencies = new FunctionDependencyService(session.database!, { now });
		for (const [index, binding] of bindings.entries()) {
			for (const [name, argument] of Object.entries(binding.inputs)) {
				if (argument.source === 'function_output') {
					await dependencies.insert({ source_binding: { uuid: argument.function_binding_uuid! }, target_binding: { uuid: uuids[index] }, target_input: { name } });
				}
			}
		}
		const loaded = await loadRuntimeExecutionPlan(session.database!, catalog);
		const entity = () => loaded.state.entities.get(ROW)!.properties;
		return { ...loaded, uuids, loop: new RuntimeLoop(loaded.state, loaded.plan), get: (column: string) => entity().get(column) };
	}

	test('Query writes the matching record (detached) and null when none to a json Target; no Persistence Request', async () => {
		const { loop, get, state: runtime, uuids, plan } = await load({ items: inventory, found: { id: 'stale' } }, [
			{ fn: 'find_item', inputs: { records: state(ITEMS) }, parameters: { field: constant('id'), value: constant('potion') }, target: FOUND },
		]);
		assert.deepStrictEqual(plan[0].instance.parameter_defaults, { value: null }, 'absent default -> Code Primitive default');
		const result = loop.step({ time: 1, progress: 0 });
		assert.deepStrictEqual(get(FOUND), { id: 'potion', price: 10, owned: false });
		assert.deepStrictEqual(result.persistence, [], 'Data Primitives issue no Persistence Request (no Storage access)');
		const produced = runtime.functions.get(uuids[0])!.output;
		assert.ok(Object.isFrozen(produced));
		assert.notStrictEqual(get(FOUND), (get(ITEMS) as unknown[])[1], 'the found Target does not alias the records Target');
		assert.deepStrictEqual(get(ITEMS), inventory, 'the records Target is not changed');
	});

	test('Query with no match overwrites the json Target with null', async () => {
		const { loop, get } = await load({ items: inventory, found: { id: 'stale' } }, [
			{ fn: 'find_item', inputs: { records: state(ITEMS) }, parameters: { field: constant('id'), value: constant('shield') }, target: FOUND },
		]);
		loop.step({ time: 1, progress: 0 });
		assert.strictEqual(get(FOUND), null);
	});

	test('Filter (op fixed by Constructor Bind, value from state) feeds Aggregate sum / count through function_output', async () => {
		const { loop, get, plan } = await load({ items: inventory, limit: 50, cheap: [], total: -1, count: -1 }, [
			{ fn: 'select_items', constructorValues: { op: 'lt' }, inputs: { records: state(ITEMS) }, parameters: { field: constant('price'), value: state(LIMIT) }, target: CHEAP },
			{ fn: 'summarize', constructorValues: { op: 'sum' }, inputs: { records: output(bindingUuid(0)) }, parameters: { field: constant('price') }, target: TOTAL },
			{ fn: 'summarize', inputs: { records: output(bindingUuid(0)) }, target: COUNT },
		]);
		assert.deepStrictEqual(plan.find(step => step.binding.uuid === bindingUuid(0))!.instance.constructor_values, { op: 'lt' });
		assert.deepStrictEqual(plan.find(step => step.binding.uuid === bindingUuid(2))!.instance.constructor_values, { op: 'count' }, 'absent op -> count');
		assert.deepStrictEqual(plan.find(step => step.binding.uuid === bindingUuid(2))!.instance.parameter_defaults, { field: '', empty: 0 });
		loop.step({ time: 1, progress: 0 });
		assert.deepStrictEqual(get(CHEAP), [{ id: 'potion', price: 10, owned: false }, { id: 'ether', price: 30, owned: false }]);
		assert.strictEqual(get(TOTAL), 40);
		assert.strictEqual(get(COUNT), 2);
	});

	test('Aggregate min with empty records writes empty (double Target)', async () => {
		const { loop, get } = await load({ items: [], total: 5 }, [
			{ fn: 'summarize', constructorValues: { op: 'min' }, inputs: { records: state(ITEMS) }, parameters: { field: constant('price'), empty: constant(-1) }, target: TOTAL },
		]);
		loop.step({ time: 1, progress: 0 });
		assert.strictEqual(get(TOTAL), -1);
	});

	test('Snapshot evaluated on input keeps the value of that frame while the source Target changes later', async () => {
		const { loop, get } = await load({ items: inventory, snapshot: null }, [
			{ fn: 'capture', execution: 'input', inputs: { value: state(ITEMS) }, target: SNAPSHOT },
			{ fn: 'replace_items', inputs: { value: constant([{ id: 'elixir', price: 500, owned: false }]) }, target: ITEMS },
		]);
		loop.step({ time: 1, progress: 0 });
		assert.strictEqual(get(SNAPSHOT), null, 'no input -> Snapshot not evaluated');
		loop.step({ time: 2, progress: 0, input: { capture: true } });
		const captured = get(SNAPSHOT);
		assert.deepStrictEqual(captured, [{ id: 'elixir', price: 500, owned: false }]);
		assert.notStrictEqual(captured, get(ITEMS), 'the snapshot Target does not alias the source Target');
		loop.step({ time: 3, progress: 0 });
		assert.strictEqual(get(SNAPSHOT), captured, 'Target kept when Snapshot is not evaluated');
	});

	const rejections: readonly (readonly [string, Record<string, unknown>, IBinding, RegExp])[] = [
		['Query non-array records', { items: { id: 'sword' } },
			{ fn: 'find_item', inputs: { records: state(ITEMS) }, parameters: { field: constant('id'), value: constant('sword') }, target: FOUND }, /query: records must be an array of objects/],
		['Query non-object record', { items: [{ id: 'sword' }, 'potion'] },
			{ fn: 'find_item', inputs: { records: state(ITEMS) }, parameters: { field: constant('id'), value: constant('sword') }, target: FOUND }, /query: records\[1\] must be an object/],
		['Query non-scalar value', { items: inventory },
			{ fn: 'find_item', inputs: { records: state(ITEMS) }, parameters: { field: constant('id'), value: constant({ id: 'sword' }) }, target: FOUND }, /query: value must be a scalar/],
		['Filter empty field', { items: inventory },
			{ fn: 'select_items', inputs: { records: state(ITEMS) }, parameters: { field: constant('') }, target: CHEAP }, /filter: field must not be empty/],
		['Aggregate sum over a non-number field', { items: [{ price: 1 }, { price: '2' }] },
			{ fn: 'summarize', constructorValues: { op: 'sum' }, inputs: { records: state(ITEMS) }, parameters: { field: constant('price') }, target: TOTAL }, /aggregate \(sum\): records\[1\]\.price must be a finite number/],
		['Aggregate average over a missing field', { items: [{ price: 1 }, {}] },
			{ fn: 'summarize', constructorValues: { op: 'average' }, inputs: { records: state(ITEMS) }, parameters: { field: constant('price') }, target: TOTAL }, /aggregate \(average\): records\[1\]\.price must be a finite number/],
		['Aggregate max without field', { items: [{ price: 1 }] },
			{ fn: 'summarize', constructorValues: { op: 'max' }, inputs: { records: state(ITEMS) }, target: TOTAL }, /aggregate \(max\): field must not be empty/],
	];
	for (const [label, initial, binding, error] of rejections) {
		test(`${label} rejects the frame atomically (Runtime State unchanged)`, async () => {
			const { loop, get, state: runtime, uuids } = await load({ found: 'kept', cheap: 'kept', total: 7, snapshot: 'kept', ...initial }, [
				{ fn: 'capture', inputs: { value: constant('changed') }, target: SNAPSHOT },
				binding,
			]);
			assert.throws(() => loop.step({ time: 1, progress: 0 }), error);
			assert.strictEqual(get(SNAPSHOT), 'kept');
			assert.strictEqual(get(FOUND), 'kept');
			assert.strictEqual(get(CHEAP), 'kept');
			assert.strictEqual(get(TOTAL), 7);
			assert.strictEqual(runtime.functions.get(uuids[0])!.output, undefined, 'outputs of the rejected frame are not committed');
			assert.strictEqual(loop.frames, 0);
		});
	}

	test('Data Primitive Code introduces no Storage / Resolver dependency (Catalog Primitive Rules, 17. Data Primitive Boundary)', async () => {
		// The Data Code Primitives live in the Primitive Library (17. Primitive Library): each module imports only the
		// language support of typescript/ (no SQLite / Storage / Resolver module) and its code never names Storage.
		const library = join(process.cwd(), 'src', 'vs', 'workbench', 'contrib', 'primitiveAppEditor', 'common', 'primitiveLibrary', 'typescript');
		const code: string[] = [];
		for (const file of ['query.ts', 'filter.ts', 'aggregate.ts', 'snapshot.ts']) {
			const source = await fs.readFile(join(library, file), 'utf8');
			const modules = [...source.matchAll(/^import[\s\S]*?from '([^']+)';/gm)].map(match => match[1]);
			assert.deepStrictEqual(modules, ['./support.js'], file);
			code.push(source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''));
		}
		const support = await fs.readFile(join(library, 'support.ts'), 'utf8');
		code.push(support.slice(support.indexOf('// #region Data record helpers'), support.indexOf('// #region Persistence Request')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''));
		assert.ok(code.join('\n').includes('class Query') && code.join('\n').includes('class Snapshot') && code.join('\n').includes('function requireRecords'));
		assert.doesNotMatch(code.join('\n'), /sqlite|registry\.current|storage|resolver|database|persistence/i);
		// A Data Primitive binding evaluates without any Storage operation: the frame returns no Persistence Request
		// (the Runtime Host performs no Storage Operation for it).
		const { loop, get } = await load({ items: inventory, total: 0 }, [
			{ fn: 'summarize', constructorValues: { op: 'max' }, inputs: { records: state(ITEMS) }, parameters: { field: constant('price') }, target: TOTAL },
		]);
		const result = loop.step({ time: 1, progress: 0 });
		assert.strictEqual(get(TOTAL), 120);
		assert.deepStrictEqual(result.persistence, []);
	});
});
