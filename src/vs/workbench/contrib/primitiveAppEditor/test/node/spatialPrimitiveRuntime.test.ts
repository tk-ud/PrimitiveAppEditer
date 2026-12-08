/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Spatial Primitives in Runtime frames (function.primitive-spatial)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Spatial Primitive); boundary: 17. Catalog Primitive Rules,
 *  21. Merge Dispatch, 22. Execute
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

const BODY = '00000000-0000-4000-8000-0000000000a6';
const ROW = '00000000-0000-4000-8000-0000000000b6';
const POSITION = '00000000-0000-4000-8000-0000000000e1';
const VELOCITY = '00000000-0000-4000-8000-0000000000e2';
const OFFSET = '00000000-0000-4000-8000-0000000000e3';
const ROTATION = '00000000-0000-4000-8000-0000000000e4';
const DISTANCE = '00000000-0000-4000-8000-0000000000e5';
const now = () => new Date('2026-12-08T00:00:00Z');
const at = (column: string) => ({ table_uuid: BODY, row_uuid: ROW, column_uuid: column });
const state = (column: string): IFunctionBindingArgument => ({ source: 'state', address: at(column) } as IFunctionBindingArgument);
const input = (key: string): IFunctionBindingArgument => ({ source: 'input', key } as IFunctionBindingArgument);
const constant = (value: unknown): IFunctionBindingArgument => ({ source: 'constant', value } as IFunctionBindingArgument);

/** Function Definition Declarations (Registry name != executor; Rotate keeps the Registry example axis default). */
const declarations = [
	{ name: 'step', executor: 'Move', constructor: [], input: [{ name: 'position', kind: 'vector' }, { name: 'velocity', kind: 'vector' }], parameters: [{ name: 'dt', kind: 'double' }], output: { kind: 'vector' } },
	{ name: 'turn', executor: 'Rotate', constructor: [], input: [{ name: 'angle', kind: 'double' }], parameters: [{ name: 'axis', kind: 'vector', default: [0, 0, 1] }], output: { kind: 'quaternion' } },
	{ name: 'half', executor: 'Scale', constructor: [], input: [{ name: 'value', kind: 'vector' }], parameters: [{ name: 'factor', kind: 'double' }], output: { kind: 'vector' } },
	{ name: 'range', executor: 'Distance', constructor: [], input: [{ name: 'a', kind: 'vector' }, { name: 'b', kind: 'vector' }], parameters: [], output: { kind: 'double' } },
];

interface IBinding {
	readonly fn: string;
	readonly inputs: Record<string, IFunctionBindingArgument>;
	readonly parameters?: Record<string, IFunctionBindingArgument>;
	readonly target: string;
	readonly merge?: 'overwrite' | 'overlay';
}

function assertVectorClose(actual: unknown, expected: readonly number[], message: string): void {
	assert.ok(Array.isArray(actual) && actual.length === expected.length, `${message}: ${JSON.stringify(actual)}`);
	expected.forEach((component, i) => assert.ok(Math.abs((actual as number[])[i] - component) < 1e-12, `${message} [${i}]: ${JSON.stringify(actual)} != ${JSON.stringify(expected)}`));
}

suite('Primitive App Editor - Spatial Primitives through Declaration Scan -> Function Binding -> Runtime frames', () => {
	const disposables = new DisposableStore();
	const catalog = createFunctionPrimitiveExecutorCatalog();
	let tempRoot: string;
	let session: ProjectOpenSession;
	let functions: Map<string, IFunctionRegistryEntry>;

	setup(async () => {
		const fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-fspatial-'));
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
		const json = (uuid: string, index: number, name: string) => ({ uuid, index, name, label: name, kind: TableColumnKind.Json, not_null: false, writable: true, searchable: true });
		await new RegistryService(session.database!).create({
			uuid: BODY, index: 0, schema: LogicalNamespace.Items, name: 'body', label: 'Body',
			columns: [
				json(POSITION, 0, 'position'), json(VELOCITY, 1, 'velocity'), json(OFFSET, 2, 'offset'), json(ROTATION, 3, 'rotation'),
				{ uuid: DISTANCE, index: 4, name: 'distance', label: 'Distance', kind: TableColumnKind.Double, not_null: false, writable: true, searchable: true },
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
		await new RawDataService(session.database!).insert(BODY, { uuid: ROW, ...initial });
		const service = new FunctionBindingService(session.database!, catalog, { now });
		const uuids: string[] = [];
		for (const [index, binding] of bindings.entries()) {
			const uuid = `00000000-0000-4000-8000-0000000003${String(index).padStart(2, '0')}`;
			uuids.push(uuid);
			await service.insert({
				uuid, index, function: { uuid: functions.get(binding.fn)!.uuid }, constructor: {}, execution: { kind: 'tick' },
				inputs: binding.inputs, parameters: binding.parameters ?? {}, target: { address: at(binding.target), merge: { kind: binding.merge ?? 'overwrite' } },
			});
		}
		const loaded = await loadRuntimeExecutionPlan(session.database!, catalog);
		const entity = () => loaded.state.entities.get(ROW)!.properties;
		return { ...loaded, uuids, loop: new RuntimeLoop(loaded.state, loaded.plan), get: (column: string) => entity().get(column) };
	}

	test('vector targets: Move overwrite from state, Scale additive overlay, Distance double across frames', async () => {
		const { loop, get, plan } = await load({ position: [0, 0], velocity: [2, 4], offset: [10, 10], distance: 0 }, [
			// position(n+1) = position(n) + velocity * dt (frame-start Current State, 22).
			{ fn: 'step', inputs: { position: state(POSITION), velocity: state(VELOCITY) }, parameters: { dt: constant(0.5) }, target: POSITION },
			// offset(n+1) = offset(n) + velocity * 0.5 (vector -> additive overlay, 21. Merge Dispatch).
			{ fn: 'half', inputs: { value: state(VELOCITY) }, parameters: { factor: constant(0.5) }, target: OFFSET, merge: 'overlay' },
			// distance = |position(n) - [0, 0]|.
			{ fn: 'range', inputs: { a: state(POSITION), b: constant([0, 0]) }, target: DISTANCE },
		]);
		assert.deepStrictEqual(plan[0].instance.parameter_defaults, { dt: 1 }, 'absent Registry default -> Code Primitive default');
		assert.deepStrictEqual(plan[1].instance.parameter_defaults, { factor: 1 });

		loop.step({ time: 1, progress: 0 });
		assert.deepStrictEqual(get(POSITION), [1, 2]);
		assert.deepStrictEqual(get(OFFSET), [11, 12]);
		assert.strictEqual(get(DISTANCE), 0, 'reads the frame-start position');
		loop.step({ time: 2, progress: 0 });
		assert.deepStrictEqual(get(POSITION), [2, 4]);
		assert.deepStrictEqual(get(OFFSET), [12, 14]);
		assert.strictEqual(get(DISTANCE), Math.hypot(1, 2));
		loop.step({ time: 3, progress: 0 });
		assert.deepStrictEqual(get(POSITION), [3, 6]);
		assert.strictEqual(get(DISTANCE), Math.hypot(2, 4));
		assert.strictEqual(loop.frames, 3);
	});

	test('vector target: two Move outputs overlay additively onto the Base State in Execution Plan order', async () => {
		const { loop, get } = await load({ position: [1, 1, 1] }, [
			{ fn: 'step', inputs: { position: constant([0, 0, 0]), velocity: constant([1, 0, 0]) }, target: POSITION, merge: 'overlay' },
			{ fn: 'step', inputs: { position: constant([0, 0, 0]), velocity: constant([0, 2, 0]) }, parameters: { dt: constant(2) }, target: POSITION, merge: 'overlay' },
		]);
		loop.step({ time: 1, progress: 0 });
		assert.deepStrictEqual(get(POSITION), [2, 5, 1]);
		loop.step({ time: 2, progress: 0 });
		assert.deepStrictEqual(get(POSITION), [3, 9, 1]);
	});

	test('quaternion target: Rotate composes under overlay (Registry default axis and constant axis)', async () => {
		const { loop, get, plan } = await load({ rotation: [0, 0, 0, 1] }, [
			{ fn: 'turn', inputs: { angle: input('turn') }, target: ROTATION, merge: 'overlay' },
		]);
		assert.deepStrictEqual(plan[0].instance.parameter_defaults, { axis: [0, 0, 1] }, 'Registry default axis');
		const h = Math.SQRT1_2;
		loop.step({ time: 1, progress: 0, input: { turn: Math.PI / 2 } });
		assertVectorClose(get(ROTATION), [0, 0, h, h], 'quarter turn about z');
		loop.step({ time: 2, progress: 0, input: { turn: Math.PI / 2 } });
		assertVectorClose(get(ROTATION), [0, 0, 1, 0], 'quarter * quarter = half turn');
		loop.step({ time: 3, progress: 0, input: { turn: -Math.PI } });
		assertVectorClose(get(ROTATION), [0, 0, 0, 1], 'back to identity');
	});

	test('quaternion target: Rotate about x then about y composes state * overlay in Execution Plan order', async () => {
		const { loop, get } = await load({ rotation: [0, 0, 0, 1] }, [
			{ fn: 'turn', inputs: { angle: constant(Math.PI / 2) }, parameters: { axis: constant([2, 0, 0]) }, target: ROTATION, merge: 'overlay' },
			{ fn: 'turn', inputs: { angle: constant(Math.PI / 2) }, parameters: { axis: constant([0, 5, 0]) }, target: ROTATION, merge: 'overlay' },
		]);
		loop.step({ time: 1, progress: 0 });
		// qx * qy with qx = [h, 0, 0, h], qy = [0, h, 0, h] (Hamilton product, [x, y, z, w]) = [0.5, 0.5, 0.5, 0.5].
		assertVectorClose(get(ROTATION), [0.5, 0.5, 0.5, 0.5], 'x then y');
	});

	test('dimension mismatch / invalid axis rejects the frame atomically (Runtime State unchanged)', async () => {
		const { loop, get, state: runtime, uuids } = await load({ position: [0, 0], velocity: [1, 1], rotation: [0, 0, 0, 1], distance: 0 }, [
			{ fn: 'step', inputs: { position: state(POSITION), velocity: input('velocity') }, target: POSITION },
			{ fn: 'turn', inputs: { angle: constant(1) }, parameters: { axis: input('axis') }, target: ROTATION, merge: 'overlay' },
			{ fn: 'range', inputs: { a: state(POSITION), b: input('origin') }, target: DISTANCE },
		]);
		loop.step({ time: 1, progress: 0, input: { velocity: [1, 1], axis: [0, 0, 1], origin: [0, 0] } });
		const committed = { position: get(POSITION), rotation: get(ROTATION), distance: get(DISTANCE) };
		assert.deepStrictEqual(committed.position, [1, 1]);
		const rejects: readonly (readonly [Record<string, unknown>, RegExp])[] = [
			[{ velocity: [1, 1, 1], axis: [0, 0, 1], origin: [0, 0] }, /move: position \/ velocity: element count mismatch/],
			[{ velocity: [1, 1], axis: [0, 0, 0], origin: [0, 0] }, /rotate: axis must not have length 0/],
			[{ velocity: [1, 1], axis: [0, 1], origin: [0, 0] }, /rotate: axis must have 3 elements/],
			[{ velocity: [1, 1], axis: [0, 0, 1], origin: [0, 0, 0] }, /distance: a \/ b: element count mismatch/],
			[{ velocity: [], axis: [0, 0, 1], origin: [0, 0] }, /move: velocity must be a vector/],
		];
		for (const [frameInput, expected] of rejects) {
			assert.throws(() => loop.step({ time: 2, progress: 0, input: frameInput }), expected, JSON.stringify(frameInput));
			assert.deepStrictEqual({ position: get(POSITION), rotation: get(ROTATION), distance: get(DISTANCE) }, committed, JSON.stringify(frameInput));
			assert.deepStrictEqual(runtime.functions.get(uuids[0])!.output, [1, 1], 'outputs of the rejected frame are not committed');
		}
		assert.strictEqual(loop.frames, 1);
	});
});
