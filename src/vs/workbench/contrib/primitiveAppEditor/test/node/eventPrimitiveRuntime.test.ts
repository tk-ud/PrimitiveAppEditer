/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Event Primitives in Runtime frames (function.primitive-event)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Event Primitive); boundary: 17. Catalog Primitive Rules,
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

const TIMER = '00000000-0000-4000-8000-0000000000a6';
const ROW = '00000000-0000-4000-8000-0000000000b6';
const FIRED = '00000000-0000-4000-8000-0000000000e1';
const OPENED = '00000000-0000-4000-8000-0000000000e2';
const GATED = '00000000-0000-4000-8000-0000000000e3';
const STARTED_AT = '00000000-0000-4000-8000-0000000000e4';
const DONE = '00000000-0000-4000-8000-0000000000e5';
const COUNT = '00000000-0000-4000-8000-0000000000e6';
const now = () => new Date('2026-12-08T00:00:00Z');
const at = (column: string) => ({ table_uuid: TIMER, row_uuid: ROW, column_uuid: column });
const state = (column: string): IFunctionBindingArgument => ({ source: 'state', address: at(column) } as IFunctionBindingArgument);
const event = (key: string): IFunctionBindingArgument => ({ source: 'event', key } as IFunctionBindingArgument);
const time = (): IFunctionBindingArgument => ({ source: 'time' } as IFunctionBindingArgument);
const constant = (value: unknown): IFunctionBindingArgument => ({ source: 'constant', value } as IFunctionBindingArgument);
const output = (binding: string): IFunctionBindingArgument => ({ source: 'function_output', function_binding_uuid: binding } as IFunctionBindingArgument);
const bindingUuid = (index: number) => `00000000-0000-4000-8000-0000000003${String(index).padStart(2, '0')}`;

/** Function Definition Declarations (Registry name != executor, defaults omitted). */
const declarations = [
	{ name: 'on_hit', executor: 'Trigger', constructor: [], input: [{ name: 'events', kind: 'json' }], parameters: [], output: { kind: 'bool' } },
	{ name: 'hit_gate', executor: 'Gate', constructor: [], input: [{ name: 'signal', kind: 'bool' }], parameters: [{ name: 'open', kind: 'bool' }], output: { kind: 'bool' } },
	{ name: 'cooldown', executor: 'Delay', constructor: [], input: [{ name: 'time', kind: 'double' }], parameters: [{ name: 'start', kind: 'double' }, { name: 'duration', kind: 'double' }], output: { kind: 'bool' } },
	{ name: 'ticks', executor: 'Repeat', constructor: [], input: [{ name: 'time', kind: 'double' }], parameters: [{ name: 'start', kind: 'double' }, { name: 'interval', kind: 'double' }], output: { kind: 'double' } },
];

interface IBinding {
	readonly fn: string;
	readonly execution: 'tick' | 'event';
	readonly inputs: Record<string, IFunctionBindingArgument>;
	readonly parameters?: Record<string, IFunctionBindingArgument>;
	readonly target: string;
}

suite('Primitive App Editor - Event Primitives through Declaration Scan -> Function Binding -> Runtime frames', () => {
	const disposables = new DisposableStore();
	const catalog = createFunctionPrimitiveExecutorCatalog();
	let tempRoot: string;
	let session: ProjectOpenSession;
	let functions: Map<string, IFunctionRegistryEntry>;

	setup(async () => {
		const fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-fevent-'));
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
			uuid: TIMER, index: 0, schema: LogicalNamespace.Items, name: 'timer', label: 'Timer',
			columns: [
				column(FIRED, 0, 'fired', TableColumnKind.Bool), column(OPENED, 1, 'opened', TableColumnKind.Bool), column(GATED, 2, 'gated', TableColumnKind.Bool),
				column(STARTED_AT, 3, 'started_at', TableColumnKind.Double), column(DONE, 4, 'done', TableColumnKind.Bool), column(COUNT, 5, 'count', TableColumnKind.Double),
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
		await new RawDataService(session.database!).insert(TIMER, { uuid: ROW, ...initial });
		const service = new FunctionBindingService(session.database!, catalog, { now });
		const uuids: string[] = [];
		for (const [index, binding] of bindings.entries()) {
			const uuid = bindingUuid(index);
			uuids.push(uuid);
			await service.insert({
				uuid, index, function: { uuid: functions.get(binding.fn)!.uuid }, constructor: {}, execution: { kind: binding.execution },
				inputs: binding.inputs, parameters: binding.parameters ?? {}, target: { address: at(binding.target), merge: { kind: 'overwrite' } },
			});
		}
		// function_output inputs are Edges of function_dependency (producer -> consumer input).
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

	test('Trigger reads the frame events of key (source: event) and Gate passes it while the opened Target is true', async () => {
		const { loop, get, plan } = await load({ fired: false, opened: true, gated: false }, [
			{ fn: 'on_hit', execution: 'tick', inputs: { events: event('hit') }, target: FIRED },
			{ fn: 'hit_gate', execution: 'tick', inputs: { signal: output(bindingUuid(0)) }, parameters: { open: state(OPENED) }, target: GATED },
		]);
		assert.deepStrictEqual(plan[1].instance.parameter_defaults, { open: true }, 'absent default -> Code Primitive default');
		const frames: readonly (readonly [readonly unknown[] | undefined, boolean])[] = [
			[undefined, false],
			[['hit'], true],
			[['miss'], false],
			[[{ key: 'hit', damage: 2 }, 'hit'], true],
			[[' hit'], false],
			[[], false],
		];
		for (const [index, [events, expected]] of frames.entries()) {
			loop.step({ time: index + 1, progress: 0, events });
			assert.strictEqual(get(FIRED), expected, `frame ${index + 1} fired`);
			assert.strictEqual(get(GATED), expected, `frame ${index + 1} gated (open = true)`);
		}
		assert.strictEqual(loop.frames, frames.length);
	});

	test('Gate closed by the Target (source: state) blocks the Trigger signal', async () => {
		const { loop, get } = await load({ fired: false, opened: false, gated: true }, [
			{ fn: 'on_hit', execution: 'event', inputs: { events: event('hit') }, target: FIRED },
			{ fn: 'hit_gate', execution: 'event', inputs: { signal: output(bindingUuid(0)) }, parameters: { open: state(OPENED) }, target: GATED },
		]);
		assert.deepStrictEqual(loop.step({ time: 1, progress: 0 }).executed, [], 'no event -> execution.kind event does not run');
		assert.strictEqual(loop.step({ time: 2, progress: 0, events: ['hit'] }).executed.length, 2);
		assert.strictEqual(get(FIRED), true);
		assert.strictEqual(get(GATED), false);
	});

	test('Delay / Repeat take frame time through source: time and the start time from a Target through source: state', async () => {
		const { loop, get } = await load({ started_at: 2, done: true, count: -1 }, [
			{ fn: 'cooldown', execution: 'tick', inputs: { time: time() }, parameters: { start: state(STARTED_AT), duration: constant(1.5) }, target: DONE },
			{ fn: 'ticks', execution: 'tick', inputs: { time: time() }, parameters: { start: state(STARTED_AT), interval: constant(0.5) }, target: COUNT },
		]);
		const frames: readonly (readonly [number, boolean, number])[] = [
			[0, false, 0],      // time < start
			[1.9, false, 0],
			[2, false, 0],      // time = start: elapsed 0
			[2.4, false, 0],
			[2.5, false, 1],    // one interval completed
			[3.4, false, 2],
			[3.5, true, 3],     // elapsed = duration
			[10, true, 16],
		];
		for (const [t, done, count] of frames) {
			loop.step({ time: t, progress: 0 });
			assert.strictEqual(get(DONE), done, `time ${t} done`);
			assert.strictEqual(get(COUNT), count, `time ${t} count`);
		}
		assert.strictEqual(get(STARTED_AT), 2, 'the start Target is not changed by Delay / Repeat');
	});

	test('Delay / Repeat with Code Primitive defaults (start 0, duration 0, interval 1)', async () => {
		const { loop, get, plan } = await load({ done: false, count: 0 }, [
			{ fn: 'cooldown', execution: 'tick', inputs: { time: time() }, target: DONE },
			{ fn: 'ticks', execution: 'tick', inputs: { time: time() }, target: COUNT },
		]);
		assert.deepStrictEqual(plan[0].instance.parameter_defaults, { start: 0, duration: 0 });
		assert.deepStrictEqual(plan[1].instance.parameter_defaults, { start: 0, interval: 1 });
		loop.step({ time: -0.5, progress: 0 });
		assert.strictEqual(get(DONE), false);
		assert.strictEqual(get(COUNT), 0);
		loop.step({ time: 2.75, progress: 0 });
		assert.strictEqual(get(DONE), true);
		assert.strictEqual(get(COUNT), 2);
	});

	const rejections: readonly (readonly [string, IBinding, RegExp])[] = [
		['Delay duration < 0', { fn: 'cooldown', execution: 'tick', inputs: { time: time() }, parameters: { duration: constant(-1) }, target: DONE }, /delay: duration -1 must not be negative/],
		['Repeat interval = 0', { fn: 'ticks', execution: 'tick', inputs: { time: time() }, parameters: { interval: constant(0) }, target: COUNT }, /repeat: interval 0 must be greater than 0/],
		['Repeat interval < 0', { fn: 'ticks', execution: 'tick', inputs: { time: time() }, parameters: { interval: constant(-2) }, target: COUNT }, /repeat: interval -2 must be greater than 0/],
		['Trigger non-array events', { fn: 'on_hit', execution: 'tick', inputs: { events: constant({ hit: true }) }, target: FIRED }, /trigger: events must be an array/],
	];
	for (const [label, binding, error] of rejections) {
		test(`${label} rejects the frame atomically (Runtime State unchanged)`, async () => {
			const { loop, get, state: runtime, uuids } = await load({ fired: false, done: false, count: 7 }, [
				{ fn: 'on_hit', execution: 'tick', inputs: { events: event('hit') }, target: FIRED },
				binding,
			]);
			assert.throws(() => loop.step({ time: 3, progress: 0, events: ['hit'] }), error);
			assert.strictEqual(get(FIRED), false);
			assert.strictEqual(get(DONE), false);
			assert.strictEqual(get(COUNT), 7);
			assert.strictEqual(runtime.functions.get(uuids[0])!.output, undefined, 'outputs of the rejected frame are not committed');
			assert.strictEqual(loop.frames, 0);
		});
	}
});
