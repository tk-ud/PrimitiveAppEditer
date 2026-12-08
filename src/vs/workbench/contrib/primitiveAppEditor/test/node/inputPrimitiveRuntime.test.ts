/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Input Primitives in Runtime frames (function.primitive-input)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Input Primitive); boundary: 17. Catalog Primitive Rules,
 *  19. Source, 22. Execute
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

const PLAYER = '00000000-0000-4000-8000-0000000000a5';
const ROW = '00000000-0000-4000-8000-0000000000b5';
const HELD = '00000000-0000-4000-8000-0000000000d1';
const PRESSED = '00000000-0000-4000-8000-0000000000d2';
const RELEASED = '00000000-0000-4000-8000-0000000000d3';
const HOLDING = '00000000-0000-4000-8000-0000000000d4';
const SPEED = '00000000-0000-4000-8000-0000000000d5';
const now = () => new Date('2026-12-08T00:00:00Z');
const at = (column: string) => ({ table_uuid: PLAYER, row_uuid: ROW, column_uuid: column });
const state = (column: string): IFunctionBindingArgument => ({ source: 'state', address: at(column) } as IFunctionBindingArgument);
const input = (key: string): IFunctionBindingArgument => ({ source: 'input', key } as IFunctionBindingArgument);
const constant = (value: unknown): IFunctionBindingArgument => ({ source: 'constant', value } as IFunctionBindingArgument);

/** Function Definition Declarations (Registry name != executor, defaults omitted). */
const declarations = [
	{ name: 'jump_down', executor: 'Key', constructor: [], input: [{ name: 'value', kind: 'json' }], parameters: [], output: { kind: 'bool' } },
	{ name: 'jump_edge', executor: 'Action', constructor: [{ name: 'phase', kind: 'text' }], input: [{ name: 'value', kind: 'json' }, { name: 'previous', kind: 'bool' }], parameters: [], output: { kind: 'bool' } },
	{ name: 'move_x', executor: 'Axis', constructor: [], input: [{ name: 'value', kind: 'json' }], parameters: [{ name: 'dead_zone', kind: 'double' }, { name: 'scale', kind: 'double' }], output: { kind: 'double' } },
	{ name: 'cursor', executor: 'Pointer', constructor: [], input: [{ name: 'value', kind: 'json' }], parameters: [], output: { kind: 'vector' } },
];

interface IBinding {
	readonly fn: string;
	readonly execution: 'tick' | 'input';
	readonly constructorValues?: Record<string, unknown>;
	readonly inputs: Record<string, IFunctionBindingArgument>;
	readonly parameters?: Record<string, IFunctionBindingArgument>;
	readonly target: string;
}

suite('Primitive App Editor - Input Primitives through Declaration Scan -> Function Binding -> Runtime frames', () => {
	const disposables = new DisposableStore();
	const catalog = createFunctionPrimitiveExecutorCatalog();
	let tempRoot: string;
	let session: ProjectOpenSession;
	let functions: Map<string, IFunctionRegistryEntry>;

	setup(async () => {
		const fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-finput-'));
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
		const bool = (uuid: string, index: number, name: string) => ({ uuid, index, name, label: name, kind: TableColumnKind.Bool, not_null: false, writable: true, searchable: true });
		await new RegistryService(session.database!).create({
			uuid: PLAYER, index: 0, schema: LogicalNamespace.Items, name: 'player', label: 'Player',
			columns: [
				bool(HELD, 0, 'jump_held'), bool(PRESSED, 1, 'jump_pressed'), bool(RELEASED, 2, 'jump_released'), bool(HOLDING, 3, 'jump_holding'),
				{ uuid: SPEED, index: 4, name: 'speed', label: 'Speed', kind: TableColumnKind.Double, not_null: false, writable: true, searchable: true },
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
			const uuid = `00000000-0000-4000-8000-0000000002${String(index).padStart(2, '0')}`;
			uuids.push(uuid);
			await service.insert({
				uuid, index, function: { uuid: functions.get(binding.fn)!.uuid }, constructor: binding.constructorValues ?? {}, execution: { kind: binding.execution },
				inputs: binding.inputs, parameters: binding.parameters ?? {}, target: { address: at(binding.target), merge: { kind: 'overwrite' } },
			});
		}
		const loaded = await loadRuntimeExecutionPlan(session.database!, catalog);
		const entity = () => loaded.state.entities.get(ROW)!.properties;
		return { ...loaded, uuids, loop: new RuntimeLoop(loaded.state, loaded.plan), get: (column: string) => entity().get(column) };
	}

	/** Key writes jump_held; Action (pressed / released / held) reads it back as previous through source: state. */
	const actionBindings: readonly IBinding[] = [
		// The Key binding runs first in Execution Plan order: previous still reads the frame-start Current State (22).
		{ fn: 'jump_down', execution: 'input', inputs: { value: input('jump') }, target: HELD },
		{ fn: 'jump_edge', execution: 'input', inputs: { value: input('jump'), previous: state(HELD) }, target: PRESSED },
		{ fn: 'jump_edge', execution: 'input', constructorValues: { phase: 'released' }, inputs: { value: input('jump'), previous: state(HELD) }, target: RELEASED },
		{ fn: 'jump_edge', execution: 'input', constructorValues: { phase: 'held' }, inputs: { value: input('jump'), previous: state(HELD) }, target: HOLDING },
	];

	test('Action edges across consecutive frames with execution.kind input and the Key target read back as previous', async () => {
		const { loop, get, plan } = await load({ jump_held: false, jump_pressed: false, jump_released: false, jump_holding: false }, actionBindings);
		assert.deepStrictEqual(plan[1].instance.constructor_values, { phase: 'pressed' }, 'absent phase -> Code Primitive default');
		const snapshot = () => ({ held: get(HELD), pressed: get(PRESSED), released: get(RELEASED), holding: get(HOLDING) });

		// value: bool / finite number (Key normalization) per frame.
		const frames: readonly (readonly [unknown, { held: boolean; pressed: boolean; released: boolean; holding: boolean }])[] = [
			[false, { held: false, pressed: false, released: false, holding: false }],
			[true, { held: true, pressed: true, released: false, holding: true }],
			[1, { held: true, pressed: false, released: false, holding: true }],
			[0.5, { held: true, pressed: false, released: false, holding: true }],
			[0, { held: false, pressed: false, released: true, holding: false }],
			[false, { held: false, pressed: false, released: false, holding: false }],
			[-1, { held: true, pressed: true, released: false, holding: true }],
			[false, { held: false, pressed: false, released: true, holding: false }],
		];
		for (const [index, [value, expected]] of frames.entries()) {
			const result = loop.step({ time: index + 1, progress: 0, input: { jump: value } });
			assert.strictEqual(result.executed.length, 4, `frame ${index + 1}`);
			assert.deepStrictEqual(snapshot(), expected, `frame ${index + 1} jump = ${String(value)}`);
		}
		assert.strictEqual(loop.frames, frames.length);
	});

	test('a frame without the input key does not trigger execution.kind input bindings (no change to Resolve Input)', async () => {
		const { loop, get } = await load({ jump_held: true, jump_pressed: true, jump_released: false, jump_holding: true }, actionBindings);
		assert.deepStrictEqual(loop.step({ time: 1, progress: 0, input: { fire: true } }).executed, []);
		assert.strictEqual(get(HELD), true);
		assert.strictEqual(get(PRESSED), true);
		assert.strictEqual(loop.step({ time: 2, progress: 0, input: { jump: true } }).executed.length, 4);
		assert.strictEqual(get(PRESSED), false, 'held from the previous frame: no new press edge');
	});

	test('execution.kind tick with an absent input key keeps the existing Resolve Input rejection', async () => {
		const { loop, get } = await load({ jump_held: false }, [
			{ fn: 'jump_down', execution: 'tick', inputs: { value: input('jump') }, target: HELD },
		]);
		assert.throws(() => loop.step({ time: 1, progress: 0 }), /frame input has no value 'jump'/);
		assert.strictEqual(get(HELD), false);
		assert.strictEqual(loop.frames, 0);
	});

	test('an input value outside Key normalization rejects the frame atomically', async () => {
		const { loop, get, state: runtime, uuids } = await load({ jump_held: false, jump_pressed: false, jump_released: false, jump_holding: false }, actionBindings);
		loop.step({ time: 1, progress: 0, input: { jump: true } });
		for (const value of ['pressed', null, [1], { down: true }]) {
			assert.throws(() => loop.step({ time: 2, progress: 0, input: { jump: value } }), /must be a bool or a finite number/, JSON.stringify(value));
		}
		assert.strictEqual(get(HELD), true);
		assert.strictEqual(get(PRESSED), true);
		assert.strictEqual(runtime.functions.get(uuids[0])!.output, true, 'outputs of the rejected frame are not committed');
		assert.strictEqual(loop.frames, 1);
	});

	test('Action: a phase outside the enumeration rejects the frame', async () => {
		const { loop, get } = await load({ jump_held: false, jump_pressed: false }, [
			{ fn: 'jump_edge', execution: 'input', constructorValues: { phase: 'down' }, inputs: { value: input('jump'), previous: state(HELD) }, target: PRESSED },
		]);
		assert.throws(() => loop.step({ time: 1, progress: 0, input: { jump: true } }), /action: phase "down" must be one of/);
		assert.strictEqual(get(PRESSED), false);
	});

	test('Axis normalizes the frame input with Code Primitive defaults and constant parameters', async () => {
		const { loop, get, plan } = await load({ speed: 0 }, [
			{ fn: 'move_x', execution: 'input', inputs: { value: input('move_x') }, parameters: { dead_zone: constant(0.2), scale: constant(5) }, target: SPEED },
		]);
		assert.deepStrictEqual(plan[0].instance.parameter_defaults, { dead_zone: 0, scale: 1 });
		loop.step({ time: 1, progress: 0, input: { move_x: 0.5 } });
		assert.strictEqual(get(SPEED), 2.5);
		loop.step({ time: 2, progress: 0, input: { move_x: -3 } });
		assert.strictEqual(get(SPEED), -5);
		loop.step({ time: 3, progress: 0, input: { move_x: 0.1 } });
		assert.strictEqual(get(SPEED), 0);
		assert.throws(() => loop.step({ time: 4, progress: 0, input: { move_x: true } }), /axis: value must be a finite double/);
		assert.strictEqual(get(SPEED), 0);
	});
});
