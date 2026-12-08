/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - State Primitives in a Runtime frame (function.primitive-state)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. State Primitive); boundary: 17. Catalog Primitive Rules,
 *  15. Kind Variable, 15. Registry Conformance, 21. Merge Dispatch, 22. Execute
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

const PLAYER = '00000000-0000-4000-8000-0000000000a4';
const ROW = '00000000-0000-4000-8000-0000000000b4';
const HP = '00000000-0000-4000-8000-0000000000c4';
const FLAG = '00000000-0000-4000-8000-0000000000c5';
const NAME = '00000000-0000-4000-8000-0000000000c6';
const DATA = '00000000-0000-4000-8000-0000000000c7';
const now = () => new Date('2026-12-08T00:00:00Z');
const at = (column: string) => ({ table_uuid: PLAYER, row_uuid: ROW, column_uuid: column });
const state = (column: string): IFunctionBindingArgument => ({ source: 'state', address: at(column) } as IFunctionBindingArgument);
const constant = (value: unknown): IFunctionBindingArgument => ({ source: 'constant', value } as IFunctionBindingArgument);

/** A Function Definition Declaration (Registry name != executor, defaults omitted; Set T given as a concrete kind). */
interface IDeclaration {
	readonly name: string;
	readonly executor: string;
	readonly input: readonly { name: string; kind: string }[];
	readonly constructor: readonly { name: string; kind: string }[];
	readonly parameters: readonly { name: string; kind: string }[];
	readonly output: { kind: string };
}

const declarations: readonly IDeclaration[] = [
	{ name: 'heal', executor: 'Add', constructor: [], input: [{ name: 'value', kind: 'double' }], parameters: [{ name: 'amount', kind: 'double' }], output: { kind: 'double' } },
	{ name: 'limit_hp', executor: 'Clamp', constructor: [], input: [{ name: 'x', kind: 'double' }], parameters: [{ name: 'min', kind: 'double' }, { name: 'max', kind: 'double' }], output: { kind: 'double' } },
	{ name: 'flip', executor: 'Toggle', constructor: [], input: [{ name: 'value', kind: 'bool' }], parameters: [], output: { kind: 'bool' } },
	{ name: 'is_alive', executor: 'Compare', input: [{ name: 'a', kind: 'double' }], constructor: [{ name: 'op', kind: 'text' }], parameters: [{ name: 'b', kind: 'double' }, { name: 'epsilon', kind: 'double' }], output: { kind: 'bool' } },
	{ name: 'set_hp', executor: 'Set', constructor: [], input: [{ name: 'value', kind: 'double' }], parameters: [], output: { kind: 'double' } },
	{ name: 'set_name', executor: 'Set', constructor: [], input: [{ name: 'value', kind: 'text' }], parameters: [], output: { kind: 'text' } },
	{ name: 'set_data', executor: 'Set', constructor: [], input: [{ name: 'value', kind: 'json' }], parameters: [], output: { kind: 'json' } },
];

interface IBinding {
	readonly fn: string;
	readonly constructorValues?: Record<string, unknown>;
	readonly inputs: Record<string, IFunctionBindingArgument>;
	readonly parameters?: Record<string, IFunctionBindingArgument>;
	readonly target: string;
	readonly merge: 'overwrite' | 'overlay';
}

suite('Primitive App Editor - State Primitives through Declaration Scan -> Function Binding -> Runtime frame', () => {
	const disposables = new DisposableStore();
	const catalog = createFunctionPrimitiveExecutorCatalog();
	let tempRoot: string;
	let root: URI;
	let session: ProjectOpenSession;
	let functions: Map<string, IFunctionRegistryEntry>;

	setup(async () => {
		const fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-fstate-'));
		root = URI.file(join(tempRoot, 'game'));
		session = new ProjectOpenSession(fileService, new ProjectSqliteDatabaseFactory(), editorDdlResources, catalog);
		await fs.mkdir(join(tempRoot, 'game', 'functions'), { recursive: true });
		for (const declaration of declarations) {
			await fs.writeFile(join(tempRoot, 'game', 'functions', `${declaration.name}.function.json`), JSON.stringify(declaration, undefined, '\t'));
		}
		const opened = await session.open(root);
		assert.strictEqual(opened.state, ProjectOpenState.Ready);
		assert.deepStrictEqual(opened.functionScan?.diagnostics, [], 'every Declaration conforms to its Code Primitive');
		functions = new Map((await readFunctionRegistry(session.database!, catalog)).map(entry => [entry.name, entry]));
		assert.strictEqual(functions.size, declarations.length);
		await new RegistryService(session.database!).create({
			uuid: PLAYER, index: 0, schema: LogicalNamespace.Items, name: 'player', label: 'Player',
			columns: [
				{ uuid: HP, index: 0, name: 'hp', label: 'HP', kind: TableColumnKind.Double, not_null: false, writable: true, searchable: true },
				{ uuid: FLAG, index: 1, name: 'flag', label: 'Flag', kind: TableColumnKind.Bool, not_null: false, writable: true, searchable: true },
				{ uuid: NAME, index: 2, name: 'name', label: 'Name', kind: TableColumnKind.Text, not_null: false, writable: true, searchable: true },
				{ uuid: DATA, index: 3, name: 'data', label: 'Data', kind: TableColumnKind.Json, not_null: false, writable: true, searchable: false },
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
		await new RawDataService(session.database!).insert(PLAYER, { uuid: ROW, ...initial });
		const service = new FunctionBindingService(session.database!, catalog, { now });
		const uuids: string[] = [];
		for (const [index, binding] of bindings.entries()) {
			const uuid = `00000000-0000-4000-8000-0000000001${String(index).padStart(2, '0')}`;
			uuids.push(uuid);
			await service.insert({
				uuid, index, function: { uuid: functions.get(binding.fn)!.uuid }, constructor: binding.constructorValues ?? {}, execution: { kind: 'tick' },
				inputs: binding.inputs, parameters: binding.parameters ?? {}, target: { address: at(binding.target), merge: { kind: binding.merge } },
			});
		}
		const loaded = await loadRuntimeExecutionPlan(session.database!, catalog);
		const entity = () => loaded.state.entities.get(ROW)!.properties;
		return { ...loaded, uuids, loop: new RuntimeLoop(loaded.state, loaded.plan), get: (column: string) => entity().get(column) };
	}

	test('Add reads the current value through source: state and writes it by target overwrite', async () => {
		const { loop, get, plan } = await load({ hp: 95 }, [
			{ fn: 'heal', inputs: { value: state(HP) }, parameters: { amount: constant(4) }, target: HP, merge: 'overwrite' },
		]);
		assert.deepStrictEqual(plan[0].instance.parameter_defaults, { amount: 1 });
		loop.step({ time: 1, progress: 0 });
		assert.strictEqual(get(HP), 99);
		loop.step({ time: 2, progress: 0 });
		assert.strictEqual(get(HP), 103);
	});

	test('Clamp: Code Primitive default min with a constant max, written by overwrite', async () => {
		const { loop, get, state: runtime, uuids } = await load({ hp: 150 }, [
			{ fn: 'limit_hp', inputs: { x: state(HP) }, parameters: { max: constant(100) }, target: HP, merge: 'overwrite' },
		]);
		loop.step({ time: 1, progress: 0 });
		assert.strictEqual(get(HP), 100);
		assert.strictEqual(runtime.functions.get(uuids[0])!.output, 100);
		assert.strictEqual(loop.frames, 1);
	});

	test('Clamp min > max: the frame is rejected (atomic) and nothing is completed', async () => {
		const { loop, get, state: runtime, uuids } = await load({ hp: 5, flag: false }, [
			{ fn: 'flip', inputs: { value: state(FLAG) }, target: FLAG, merge: 'overwrite' },
			{ fn: 'limit_hp', inputs: { x: state(HP) }, parameters: { min: constant(10), max: constant(1) }, target: HP, merge: 'overwrite' },
		]);
		assert.throws(() => loop.step({ time: 1, progress: 0 }), /clamp: min 10 must not be greater than max 1/);
		assert.strictEqual(get(HP), 5);
		assert.strictEqual(get(FLAG), false, 'the Toggle of the same frame is not committed');
		assert.strictEqual(runtime.functions.get(uuids[0])!.output, undefined);
		assert.strictEqual(loop.frames, 0);
	});

	test('Toggle writes a bool Target by overwrite', async () => {
		const { loop, get, plan } = await load({ hp: 3, flag: false }, [
			{ fn: 'flip', inputs: { value: state(FLAG) }, target: FLAG, merge: 'overwrite' },
		]);
		loop.step({ time: 1, progress: 0 });
		assert.strictEqual(get(FLAG), true);
		loop.step({ time: 2, progress: 0 });
		assert.strictEqual(get(FLAG), false);
		assert.deepStrictEqual(plan[0].instance.kind_variables, {});
	});

	test('Compare: constructor op fixed by Constructor Bind with Code Primitive parameter defaults', async () => {
		const { loop, get, plan } = await load({ hp: 3, flag: false }, [
			{ fn: 'is_alive', constructorValues: { op: 'gt' }, inputs: { a: state(HP) }, target: FLAG, merge: 'overwrite' },
		]);
		assert.deepStrictEqual(plan[0].instance.constructor_values, { op: 'gt' });
		assert.deepStrictEqual(plan[0].instance.parameter_defaults, { b: 0, epsilon: 0 });
		loop.step({ time: 1, progress: 0 });
		assert.strictEqual(get(FLAG), true);
	});

	test('Compare: an op outside the enumeration rejects the frame', async () => {
		const { loop, get } = await load({ hp: 3, flag: false }, [
			{ fn: 'is_alive', constructorValues: { op: 'between' }, inputs: { a: state(HP) }, target: FLAG, merge: 'overwrite' },
		]);
		assert.throws(() => loop.step({ time: 1, progress: 0 }), /compare: op "between" must be one of/);
		assert.strictEqual(get(FLAG), false);
		assert.strictEqual(loop.frames, 0);
	});

	test('Compare: a negative epsilon rejects the frame', async () => {
		const { loop, get } = await load({ hp: 3, flag: true }, [
			{ fn: 'is_alive', inputs: { a: state(HP) }, parameters: { b: constant(3), epsilon: constant(-0.5) }, target: FLAG, merge: 'overwrite' },
		]);
		assert.throws(() => loop.step({ time: 1, progress: 0 }), /compare: epsilon -0.5 must not be negative/);
		assert.strictEqual(get(FLAG), true);
	});

	test('Set T = double: overlay dispatches to additive Merge; overwrite replaces', async () => {
		const { loop, get, plan } = await load({ hp: 10 }, [
			{ fn: 'set_hp', inputs: { value: constant(2) }, target: HP, merge: 'overlay' },
		]);
		assert.deepStrictEqual(plan[0].instance.kind_variables, { T: 'double' });
		loop.step({ time: 1, progress: 0 });
		assert.strictEqual(get(HP), 12, 'double overlay = additive (21. Merge Dispatch)');
	});

	test('Set T = double / text by overwrite', async () => {
		const { loop, get } = await load({ hp: 10, name: 'old' }, [
			{ fn: 'set_hp', inputs: { value: constant(50) }, target: HP, merge: 'overwrite' },
			{ fn: 'set_name', inputs: { value: constant('hero') }, target: NAME, merge: 'overwrite' },
		]);
		loop.step({ time: 1, progress: 0 });
		assert.strictEqual(get(HP), 50);
		assert.strictEqual(get(NAME), 'hero');
	});

	test('Set T = text: a value of another kind rejects the frame', async () => {
		const { loop, get } = await load({ name: 'old' }, [
			{ fn: 'set_name', inputs: { value: constant(7) }, target: NAME, merge: 'overwrite' },
		]);
		assert.throws(() => loop.step({ time: 1, progress: 0 }), /set: value must be text/);
		assert.strictEqual(get(NAME), 'old');
	});

	test('Set T = json: overwrite writes a detached value; the function output does not alias the Target', async () => {
		const payload = { level: 2, items: ['sword'] };
		const { loop, get, state: runtime, uuids } = await load({ data: { level: 1 } }, [
			{ fn: 'set_data', inputs: { value: constant(payload) }, target: DATA, merge: 'overwrite' },
		]);
		loop.step({ time: 1, progress: 0 });
		assert.deepStrictEqual(get(DATA), payload);
		const output = runtime.functions.get(uuids[0])!.output as typeof payload;
		assert.deepStrictEqual(output, payload);
		assert.ok(Object.isFrozen(output));
		assert.notStrictEqual(output, get(DATA));
	});

	test('Set T = json with merge overlay is rejected at Load (json accepts overwrite only)', async () => {
		await assert.rejects(load({ data: { level: 1 } }, [
			{ fn: 'set_data', inputs: { value: constant({ level: 2 }) }, target: DATA, merge: 'overlay' },
		]), /json output accepts merge.kind overwrite only/);
	});
});
