/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Bottom Panel Runtime State / Function Output / Event Log producers (workbench.runtime-output)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (14. Bottom Panel Output), App Editer.md (39. Bottom Panel)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { errorHandler, setUnexpectedErrorHandler } from '../../../../../base/common/errors.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { join } from '../../../../../base/common/path.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { FileService } from '../../../../../platform/files/common/fileService.js';
import { DiskFileSystemProvider } from '../../../../../platform/files/node/diskFileSystemProvider.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import { EditorDdlMigrator } from '../../common/editorDdl.js';
import { editorDdlResources } from '../../common/editorDdlResources.js';
import { FunctionBindingService, IFunctionBindingEntryInput } from '../../common/functionBinding.js';
import { FunctionDependencyService } from '../../common/functionDependency.js';
import { createFunctionPrimitiveExecutorCatalog, linearDefinition, loadDefinition, saveDefinition, toFunctionRegistryEntryInput } from '../../common/functionPrimitive.js';
import { createFunctionRegistryEntry, getFunctionRegistryInsert } from '../../common/functionRegistry.js';
import { openProjectDirectory, ProjectOpenStatus } from '../../common/projectDirectory.js';
import { LogicalNamespace, ProjectSqliteStorage } from '../../common/projectSqlite.js';
import { RawDataService } from '../../common/rawData.js';
import { RegistryService } from '../../common/registryService.js';
import { loadRuntimeExecutionPlan } from '../../common/runtimeExecutionPlan.js';
import { DataEditorSelection } from '../../common/dataEditor.js';
import { DebugViewer } from '../../common/debugViewer.js';
import { EnumRegistryIndex } from '../../common/enumRegistry.js';
import { IRuntimeFrameEvent, RuntimeLoop, RuntimePersistenceStatus } from '../../common/runtimeLoop.js';
import { RuntimeOutputProducer } from '../../common/runtimeOutput.js';
import { formatRuntimeValue } from '../../common/runtimeValueText.js';
import { BottomPanelOutput, BottomPanelSeverity, BottomPanelView } from '../../common/workbenchViews.js';
import { readTableRegistry, TableColumnKind } from '../../common/tableRegistry.js';
import { ProjectSqliteDatabaseFactory } from '../../node/projectSqliteDatabase.js';

const PLAYER = '00000000-0000-4000-8000-0000000000a2';
const FATIGUE = '00000000-0000-4000-8000-0000000000c1';
const NAME = '00000000-0000-4000-8000-0000000000c2';
const ROW = '00000000-0000-4000-8000-0000000000b1';
const FN = '00000000-0000-4000-8000-0000000000f1';
const SAVE = '00000000-0000-4000-8000-0000000000f2';
const LOAD = '00000000-0000-4000-8000-0000000000f3';
const PROFILE = '00000000-0000-4000-8000-0000000000c3';
const SAVED = '00000000-0000-4000-8000-0000000000c4';
const LOADED = '00000000-0000-4000-8000-0000000000c5';
const MISSING = '00000000-0000-4000-8000-0000000000c6';
const S = '00000000-0000-4000-8000-0000000000d2';
const L = '00000000-0000-4000-8000-0000000000d3';
const L2 = '00000000-0000-4000-8000-0000000000d4';
const A = '00000000-0000-4000-8000-0000000000d1';

const catalog = createFunctionPrimitiveExecutorCatalog();
const now = () => new Date('2026-10-15T00:00:00Z');
const address = { table_uuid: PLAYER, row_uuid: ROW, column_uuid: FATIGUE };
const at = (column: string) => ({ table_uuid: PLAYER, row_uuid: ROW, column_uuid: column });

/** Save: runs on an input, data = state profile, key = constant (trimmed by the primitive), target = saved (bool). */
const save: IFunctionBindingEntryInput = {
	uuid: S, index: 0, function: { uuid: SAVE }, constructor: {}, execution: { kind: 'input' },
	inputs: { data: { source: 'state', address: at(PROFILE) } }, parameters: { key: { source: 'constant', value: ' slot1 ' } },
	target: { address: at(SAVED), merge: { kind: 'overwrite' } },
};
/** Load: runs on an event, key = constant, target = a json column. */
const load = (uuid: string, index: number, key: string, column: string): IFunctionBindingEntryInput => ({
	uuid, index, function: { uuid: LOAD }, constructor: {}, execution: { kind: 'event' },
	inputs: {}, parameters: { key: { source: 'constant', value: key } },
	target: { address: at(column), merge: { kind: 'overwrite' } },
});


function binding(uuid: string, index: number, inputs: Record<string, unknown> = { x: { source: 'state', address } }, extra: Record<string, unknown> = {}): IFunctionBindingEntryInput {
	return {
		uuid, index, function: { uuid: FN }, constructor: {}, execution: { kind: 'tick' },
		inputs: inputs as never, target: { address, merge: { kind: 'overwrite' } }, ...extra,
	};
}

suite('Primitive App Editor - Bottom Panel runtime output producers', () => {
	const disposables = new DisposableStore();
	const factory = new ProjectSqliteDatabaseFactory();
	const storages: ProjectSqliteStorage[] = [];
	let fileService: FileService;
	let tempRoot: string;
	let root: URI;

	setup(async () => {
		fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-runtime-output-'));
		root = URI.file(join(tempRoot, 'game'));
	});

	teardown(async () => {
		await Promise.all(storages.splice(0).map(storage => storage.close()));
		disposables.clear();
		await fs.rm(tempRoot, { recursive: true, force: true });
	});

	ensureNoDisposablesAreLeakedInTestSuite();

	async function open() {
		const storage = new ProjectSqliteStorage(factory);
		storages.push(storage);
		const migrator = new EditorDdlMigrator(storage, editorDdlResources);
		const done = async () => { };
		const result = await openProjectDirectory(fileService, root, {
			createStorage: context => storage.createStorage(context),
			openStorage: context => storage.openStorage(context),
			editorDdlScan: context => migrator.editorDdlScan(context),
			schemaVersionResolve: context => migrator.schemaVersionResolve(context),
			migrationApply: context => migrator.migrationApply(context),
			registryLoad: done,
			functionScan: done,
			assetScan: done,
		});
		assert.strictEqual(result.status, ProjectOpenStatus.Ready);
		await new RegistryService(storage.database).create({
			uuid: PLAYER, index: 0, schema: LogicalNamespace.Items, name: 'player', label: 'Player',
			columns: [
				{ uuid: NAME, index: 0, name: 'name', label: 'Name', kind: TableColumnKind.Text, not_null: false, writable: true, searchable: true },
				{ uuid: FATIGUE, index: 1, name: 'fatigue', label: 'Fatigue', kind: TableColumnKind.Double, not_null: false, writable: true, searchable: true },
				{ uuid: PROFILE, index: 2, name: 'profile', label: 'Profile', kind: TableColumnKind.Json, not_null: false, writable: true, searchable: false },
				{ uuid: SAVED, index: 3, name: 'saved', label: 'Saved', kind: TableColumnKind.Bool, not_null: false, writable: true, searchable: false },
				{ uuid: LOADED, index: 4, name: 'loaded', label: 'Loaded', kind: TableColumnKind.Json, not_null: false, writable: true, searchable: false },
				{ uuid: MISSING, index: 5, name: 'missing', label: 'Missing', kind: TableColumnKind.Json, not_null: false, writable: true, searchable: false },
			],
		});
		for (const [uuid, definition, index] of [[FN, linearDefinition, 0], [SAVE, saveDefinition, 1], [LOAD, loadDefinition, 2]] as const) {
			const insert = getFunctionRegistryInsert(createFunctionRegistryEntry({ uuid, ...toFunctionRegistryEntryInput(definition, index) }, undefined, now), catalog);
			await storage.database.run(insert.sql, insert.params);
		}
		const raw = new RawDataService(storage.database);
		await raw.insert(PLAYER, { uuid: ROW, name: 'Hero', fatigue: 2, profile: { hp: 80 }, saved: false, loaded: { empty: true }, missing: { untouched: true } });
		return {
			storage,
			bindings: new FunctionBindingService(storage.database, catalog, { now }),
			dependencies: new FunctionDependencyService(storage.database, { now }),
		};
	}

	const constants = (a: number, b: number) => ({ a: { source: 'constant', value: a }, b: { source: 'constant', value: b } });
	const texts = (output: BottomPanelOutput, view: BottomPanelView) => output.get(view).map(entry => entry.text);
	const uuidPattern = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

	async function connected(inserts: readonly IFunctionBindingEntryInput[] = [binding(A, 5, { x: { source: 'state', address } }, { constructor: { subtract_b: true }, parameters: constants(3, 1) })]) {
		const { storage, bindings } = await open();
		for (const insert of inserts) {
			await bindings.insert(insert);
		}
		const { state, plan } = await loadRuntimeExecutionPlan(storage.database, catalog);
		const tables = await readTableRegistry(storage.database);
		const loop = new RuntimeLoop(state, plan);
		const output = new BottomPanelOutput();
		return { storage, state, tables, loop, output, producer: new RuntimeOutputProducer(loop, tables, output) };
	}

	test('a committed frame writes Runtime State / Function Output / Event Log entries by display text, never UUID', async () => {
		const { loop, output, producer } = await connected();

		// 3*2-1 = 5 overwrites Fatigue of the 'Hero' row
		loop.step({ time: 1, progress: 0.5, input: { move: 1 }, events: ['hit', { key: 'jump', power: 2 }] });
		assert.deepStrictEqual(texts(output, BottomPanelView.RuntimeState), [
			'Frame 1: time 1, progress 0.5, 1 target(s) written',
			'Player · Hero · Fatigue = 5',
		]);
		assert.deepStrictEqual(texts(output, BottomPanelView.FunctionOutput), ['Frame 1: linear -> 5']);
		assert.deepStrictEqual(texts(output, BottomPanelView.EventLog), [
			'Frame 1: input move = 1',
			'Frame 1: event hit',
			'Frame 1: event jump {"power":2}',
		]);

		// The next frame starts from the Next State: 3*5-1 = 14; a frame without Input Capture is still logged
		loop.step({ time: 2, progress: 1 });
		assert.deepStrictEqual(texts(output, BottomPanelView.RuntimeState).slice(2), ['Frame 2: time 2, progress 1, 1 target(s) written', 'Player · Hero · Fatigue = 14']);
		assert.deepStrictEqual(texts(output, BottomPanelView.FunctionOutput).slice(1), ['Frame 2: linear -> 14']);
		assert.deepStrictEqual(texts(output, BottomPanelView.EventLog).slice(3), ['Frame 2: no input or event']);

		for (const view of [BottomPanelView.RuntimeState, BottomPanelView.FunctionOutput, BottomPanelView.EventLog]) {
			assert.ok(output.get(view).every(entry => !uuidPattern.test(entry.text) && entry.severity === BottomPanelSeverity.Info), view);
		}
		// Views own no producer: Console / Build Log / Diagnostics receive nothing from a committed frame
		assert.deepStrictEqual([output.get(BottomPanelView.Console), output.get(BottomPanelView.BuildLog), output.get(BottomPanelView.Diagnostics)], [[], [], []]);
		producer.dispose();
	});

	test('a rejected frame is reported and leaves the count; disconnect stops the producer; nothing reaches SQLite', async () => {
		const { storage, state, loop, output, producer } = await connected();
		const events: IRuntimeFrameEvent[] = [];
		const stop = loop.onDidStep(event => events.push(event));

		assert.throws(() => loop.step({ time: Number.NaN, progress: 0 }), /finite numbers/);
		assert.deepStrictEqual([loop.frames, events.length, events[0].frame, events[0].result, state.entities.get(ROW)!.properties.get(FATIGUE)], [0, 1, 1, undefined, 2]);
		assert.deepStrictEqual(output.get(BottomPanelView.RuntimeState).map(entry => [entry.text, entry.severity]), [['Frame 1 rejected; Runtime State unchanged', BottomPanelSeverity.Error]]);
		assert.match(texts(output, BottomPanelView.Diagnostics)[0], /finite numbers/);
		assert.deepStrictEqual(output.get(BottomPanelView.FunctionOutput), []);

		// An observer failure never rejects or undoes the frame
		const unexpected: unknown[] = [];
		const handler = errorHandler.getUnexpectedErrorHandler();
		setUnexpectedErrorHandler(error => unexpected.push(error));
		const throwing = loop.onDidStep(() => { throw new Error('observer'); });
		try {
			const result = loop.step({ time: 1, progress: 0 });
			assert.deepStrictEqual([result.executed, loop.frames, events[1].frame], [[A], 1, 1]);
		} finally {
			throwing();
			setUnexpectedErrorHandler(handler);
		}
		assert.deepStrictEqual(unexpected.map(error => (error as Error).message), ['observer']);

		// Disconnected: frames are no longer written
		const before = output.get(BottomPanelView.RuntimeState).length;
		producer.dispose();
		assert.strictEqual(producer.connected, false);
		loop.step({ time: 2, progress: 0 });
		assert.strictEqual(output.get(BottomPanelView.RuntimeState).length, before);
		stop();

		// Runtime Function Output != SQLite Write
		const rows = await new RawDataService(storage.database).select(PLAYER);
		assert.strictEqual(rows.find(row => row.uuid === ROW)!.values[FATIGUE], 2);
	});

	test('Direct Manipulation of the Debug Viewer is shown in the Runtime State view; Raw Data stays unchanged', async () => {
		const { storage, state, tables, loop, output, producer } = await connected();
		let disposed = 0;
		const tracked = new RuntimeOutputProducer(loop, tables, new BottomPanelOutput(), () => disposed++);
		tracked.dispose();
		tracked.dispose();
		assert.strictEqual(disposed, 1);

		const viewer = new DebugViewer({ state, tables, enums: new EnumRegistryIndex([]), loop, output: producer }, new DataEditorSelection());
		viewer.manipulate(address, 7);
		assert.deepStrictEqual(texts(output, BottomPanelView.RuntimeState), ['Direct Manipulation: Player · Hero · Fatigue = 7']);
		viewer.preview({ time: 1, progress: 0 });
		assert.deepStrictEqual(texts(output, BottomPanelView.RuntimeState).slice(1), ['Frame 1: time 1, progress 0, 1 target(s) written', 'Player · Hero · Fatigue = 20']);
		producer.dispose();
		viewer.manipulate(address, 8);
		assert.strictEqual(output.get(BottomPanelView.RuntimeState).length, 3);

		const rows = await new RawDataService(storage.database).select(PLAYER);
		assert.strictEqual(rows.find(row => row.uuid === ROW)!.values[FATIGUE], 2);
	});

	test('Save / Load Persistence Requests, consumed Persistence Results and unchanged Load targets are written by exact text, never UUID', async () => {
		const { storage, loop, output, producer } = await connected([save, load(L, 1, 'slot1', LOADED), load(L2, 2, 'slot2', MISSING)]);

		// Request frame of Save: the Function Output is the Save Persistence Request; no target is written.
		loop.step({ time: 1, progress: 0, input: { save_button: 1 } });
		assert.deepStrictEqual(texts(output, BottomPanelView.FunctionOutput), [`Frame 1: save -> save request 'slot1'`]);
		assert.deepStrictEqual(texts(output, BottomPanelView.RuntimeState), ['Frame 1: time 1, progress 0, 0 target(s) written']);
		assert.deepStrictEqual(texts(output, BottomPanelView.EventLog), ['Frame 1: input save_button = 1']);

		// Result frame of Save (ok -> true) and Request frame of both Loads.
		loop.step({ time: 2, progress: 0, events: ['load_requested'], persistence: [{ binding_uuid: S, operation: 'save', key: 'slot1', status: RuntimePersistenceStatus.Ok }] });
		assert.deepStrictEqual(texts(output, BottomPanelView.FunctionOutput).slice(1), [`Frame 2: load -> load request 'slot1'`, `Frame 2: load -> load request 'slot2'`]);
		assert.deepStrictEqual(texts(output, BottomPanelView.EventLog).slice(1), ['Frame 2: event load_requested', `Frame 2: save result of save 'slot1': ok`]);
		assert.deepStrictEqual(texts(output, BottomPanelView.RuntimeState).slice(1), ['Frame 2: time 2, progress 0, 1 target(s) written', 'Player · Hero · Saved = true']);

		// Result frame of both Loads: ok overwrites the target; not_found leaves it and is a Diagnostic (Warning).
		loop.step({
			time: 3, progress: 0, persistence: [
				{ binding_uuid: L, operation: 'load', key: 'slot1', status: RuntimePersistenceStatus.Ok, value: { hp: 80 } },
				{ binding_uuid: L2, operation: 'load', key: 'slot2', status: RuntimePersistenceStatus.NotFound },
			]
		});
		assert.deepStrictEqual(texts(output, BottomPanelView.FunctionOutput).slice(3), ['Frame 3: no function executed']);
		assert.deepStrictEqual(texts(output, BottomPanelView.EventLog).slice(3), [`Frame 3: load result of load 'slot1': ok`, `Frame 3: load result of load 'slot2': not_found`]);
		assert.deepStrictEqual(texts(output, BottomPanelView.RuntimeState).slice(3), ['Frame 3: time 3, progress 0, 1 target(s) written', 'Player · Hero · Loaded = {"hp":80}']);
		assert.deepStrictEqual(output.get(BottomPanelView.Diagnostics).map(entry => [entry.text, entry.severity]), [
			[`Frame 3: load 'slot2' of load returned not_found; the target is unchanged`, BottomPanelSeverity.Warning],
		]);

		// Save failed -> false (a target write, not a Diagnostic); Load failed leaves its target and is a Diagnostic.
		loop.step({
			time: 4, progress: 0, persistence: [
				{ binding_uuid: S, operation: 'save', key: 'slot1', status: RuntimePersistenceStatus.Failed },
				{ binding_uuid: L, operation: 'load', key: 'slot1', status: RuntimePersistenceStatus.Failed },
			]
		});
		assert.deepStrictEqual(texts(output, BottomPanelView.EventLog).slice(5), [`Frame 4: save result of save 'slot1': failed`, `Frame 4: load result of load 'slot1': failed`]);
		assert.deepStrictEqual(texts(output, BottomPanelView.RuntimeState).slice(5), ['Frame 4: time 4, progress 0, 1 target(s) written', 'Player · Hero · Saved = false']);
		assert.deepStrictEqual(output.get(BottomPanelView.Diagnostics).slice(1).map(entry => [entry.text, entry.severity]), [
			[`Frame 4: load 'slot1' of load returned failed; the target is unchanged`, BottomPanelSeverity.Warning],
		]);

		for (const view of [BottomPanelView.RuntimeState, BottomPanelView.FunctionOutput, BottomPanelView.EventLog, BottomPanelView.Diagnostics]) {
			assert.ok(output.get(view).every(entry => !uuidPattern.test(entry.text)), view);
		}
		producer.dispose();

		// The Persistence Results are reflected into Runtime Memory only; Raw Data stays unchanged.
		const rows = await new RawDataService(storage.database).select(PLAYER);
		assert.deepStrictEqual([rows[0].values[SAVED], rows[0].values[LOADED]], [false, { empty: true }]);
	});

	test('runtime values are shown as bounded display text', () => {
		assert.deepStrictEqual([formatRuntimeValue(undefined), formatRuntimeValue(1.5), formatRuntimeValue(true), formatRuntimeValue('a'), formatRuntimeValue({ a: [1] })], ['undefined', '1.5', 'true', '"a"', '{"a":[1]}']);
		const long = formatRuntimeValue('x'.repeat(500));
		assert.strictEqual(long.length, 200);
		assert.ok(long.endsWith('…'));
	});
});
