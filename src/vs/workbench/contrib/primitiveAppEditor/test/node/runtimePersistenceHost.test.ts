/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Persistence Save / Load over the Runtime Loop and its Runtime Host (editor.inspector-runtime-persistence-binding)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Persistence Primitive, 21. Merge Dispatch,
 *  22. Persistence Request, 22. Persistence Result Reflection, 32. Save / Load Operation)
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
import { EditorDdlMigrator } from '../../common/editorDdl.js';
import { editorDdlResources } from '../../common/editorDdlResources.js';
import { FunctionBindingService, IFunctionBindingEntryInput } from '../../common/functionBinding.js';
import { createFunctionPrimitiveExecutorCatalog, linearDefinition, loadDefinition, PersistenceOperation, saveDefinition, toFunctionRegistryEntryInput } from '../../common/functionPrimitive.js';
import { createFunctionRegistryEntry, getFunctionRegistryInsert } from '../../common/functionRegistry.js';
import { openProjectDirectory, ProjectOpenStatus } from '../../common/projectDirectory.js';
import { listSaveDataCurrent, LogicalNamespace, logsSaveDataPhysicalTable, ProjectSqliteStorage } from '../../common/projectSqlite.js';
import { RawDataService } from '../../common/rawData.js';
import { RegistryService } from '../../common/registryService.js';
import { loadRuntimeExecutionPlan } from '../../common/runtimeExecutionPlan.js';
import { RuntimeLoop, RuntimePersistenceStatus } from '../../common/runtimeLoop.js';
import { performPersistenceRequests, RuntimePersistenceHost } from '../../common/runtimePersistenceHost.js';
import { TableColumnKind } from '../../common/tableRegistry.js';
import { ProjectSqliteDatabaseFactory } from '../../node/projectSqliteDatabase.js';

const PLAYER = '00000000-0000-4000-8000-0000000000a2';
const PROFILE = '00000000-0000-4000-8000-0000000000c1';
const SAVED = '00000000-0000-4000-8000-0000000000c2';
const LOADED = '00000000-0000-4000-8000-0000000000c3';
const MISSING = '00000000-0000-4000-8000-0000000000c4';
const FATIGUE = '00000000-0000-4000-8000-0000000000c5';
const ROW = '00000000-0000-4000-8000-0000000000b1';
const LINEAR = '00000000-0000-4000-8000-0000000000f1';
const SAVE = '00000000-0000-4000-8000-0000000000f2';
const LOAD = '00000000-0000-4000-8000-0000000000f3';
const S = '00000000-0000-4000-8000-0000000000d1';
const L = '00000000-0000-4000-8000-0000000000d2';
const L2 = '00000000-0000-4000-8000-0000000000d3';
const X = '00000000-0000-4000-8000-0000000000d4';

const catalog = createFunctionPrimitiveExecutorCatalog();
const now = () => new Date('2026-11-29T00:00:00Z');
const at = (column: string) => ({ table_uuid: PLAYER, row_uuid: ROW, column_uuid: column });

/** Save: execution.kind input, data = state profile, key = constant (trimmed by the primitive), target = saved (bool). */
const save = (key: unknown = ' slot1 '): IFunctionBindingEntryInput => ({
	uuid: S, index: 0, function: { uuid: SAVE }, constructor: {}, execution: { kind: 'input' },
	inputs: { data: { source: 'state', address: at(PROFILE) } }, parameters: { key: { source: 'constant', value: key } },
	target: { address: at(SAVED), merge: { kind: 'overwrite' } },
});
/** Load: execution.kind event, key = constant, target = a json column (overwrite only). */
const load = (uuid: string, index: number, key: string, column: string, merge = 'overwrite'): IFunctionBindingEntryInput => ({
	uuid, index, function: { uuid: LOAD }, constructor: {}, execution: { kind: 'event' },
	inputs: {}, parameters: { key: { source: 'constant', value: key } },
	target: { address: at(column), merge: { kind: merge } },
});

suite('Primitive App Editor - Persistence Save / Load (Runtime Loop + Runtime Host on project.sqlite)', () => {
	const disposables = new DisposableStore();
	const factory = new ProjectSqliteDatabaseFactory();
	const storages: ProjectSqliteStorage[] = [];
	let fileService: FileService;
	let tempRoot: string;
	let root: URI;

	setup(async () => {
		fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-runtime-persistence-'));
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
		const column = (uuid: string, index: number, name: string, kind: TableColumnKind) => ({ uuid, index, name, kind, not_null: false, writable: true, searchable: false });
		await new RegistryService(storage.database).create({
			uuid: PLAYER, index: 0, schema: LogicalNamespace.Items, name: 'player', label: 'Player',
			columns: [
				column(PROFILE, 0, 'profile', TableColumnKind.Json), column(SAVED, 1, 'saved', TableColumnKind.Bool),
				column(LOADED, 2, 'loaded', TableColumnKind.Json), column(MISSING, 3, 'missing', TableColumnKind.Json),
				column(FATIGUE, 4, 'fatigue', TableColumnKind.Double),
			],
		});
		for (const [uuid, definition, index] of [[LINEAR, linearDefinition, 0], [SAVE, saveDefinition, 1], [LOAD, loadDefinition, 2]] as const) {
			const insert = getFunctionRegistryInsert(createFunctionRegistryEntry({ uuid, ...toFunctionRegistryEntryInput(definition, index) }, undefined, now), catalog);
			await storage.database.run(insert.sql, insert.params);
		}
		await new RawDataService(storage.database).insert(PLAYER, { uuid: ROW, profile: { hp: 80, name: 'Alice' }, saved: false, loaded: { empty: true }, missing: { untouched: true }, fatigue: 1 });
		return { storage, bindings: new FunctionBindingService(storage.database, catalog, { now }) };
	}

	const saveEvents = async (storage: ProjectSqliteStorage) => (await storage.database.all(`SELECT "uuid" FROM "${logsSaveDataPhysicalTable}"`)).length;

	test('Save / Load issue Persistence Requests; the Runtime Host commits them and the next frame reflects the Results into the targets', async () => {
		const { storage, bindings } = await open();
		await bindings.insert(save());
		await bindings.insert(load(L, 1, 'slot1', LOADED));
		await bindings.insert(load(L2, 2, 'slot2', MISSING));
		const { state, plan } = await loadRuntimeExecutionPlan(storage.database, catalog);
		let id = 0;
		const host = new RuntimePersistenceHost(new RuntimeLoop(state, plan), storage.database, { now, generateUuid: () => `00000000-0000-4000-8000-${String(++id).padStart(12, '0')}` });
		const value = (column: string) => state.entities.get(ROW)!.properties.get(column);

		// frame 1 (Request frame): Save runs on an input; its target and Function Output stay unchanged.
		const first = await host.step({ time: 1, progress: 0, input: { save_button: 1 } });
		assert.deepStrictEqual(first.executed, [S]);
		assert.deepStrictEqual(first.persistence, [{ binding_uuid: S, operation: PersistenceOperation.Save, key: 'slot1', data: { hp: 80, name: 'Alice' } }]);
		assert.deepStrictEqual([value(SAVED), state.functions.get(S)!.output, first.targets.size], [false, undefined, 0]);
		// Runtime Host: one Save Event + registry.current UPSERT on key, committed after the frame.
		const [current] = await listSaveDataCurrent(storage.database);
		assert.deepStrictEqual([current.key, current.data, await saveEvents(storage)], ['slot1', { hp: 80, name: 'Alice' }, 1]);
		assert.deepStrictEqual(host.pendingResults, [{ binding_uuid: S, operation: PersistenceOperation.Save, key: 'slot1', status: RuntimePersistenceStatus.Ok }]);

		// frame 2 (Result frame of Save, Request frame of Load): saved = true; the Loads issue Requests only.
		const second = await host.step({ time: 2, progress: 0, events: ['load_requested'] });
		assert.deepStrictEqual(second.executed, [L, L2]);
		assert.deepStrictEqual(value(SAVED), true);
		assert.deepStrictEqual(value(LOADED), { empty: true });
		assert.deepStrictEqual(second.persistence.map(request => [request.binding_uuid, request.operation, request.key]), [[L, 'load', 'slot1'], [L2, 'load', 'slot2']]);

		// frame 3 (Result frame of Load): ok overwrites the json target; not_found leaves it and is a Diagnostic.
		const third = await host.step({ time: 3, progress: 0 });
		assert.deepStrictEqual(third.executed, []);
		assert.deepStrictEqual(value(LOADED), { hp: 80, name: 'Alice' });
		assert.deepStrictEqual(value(MISSING), { untouched: true });
		assert.deepStrictEqual(third.diagnostics, [{ binding_uuid: L2, operation: PersistenceOperation.Load, key: 'slot2', status: RuntimePersistenceStatus.NotFound }]);
		assert.deepStrictEqual(host.pendingResults, []);

		// A later Save of the same key UPSERTs the same current row (same uuid, new saveId) and adds one Save Event.
		state.entities.get(ROW)!.properties.set(PROFILE, { hp: 50 });
		await host.step({ time: 4, progress: 0, input: { save_button: 1 } });
		const [updated] = await listSaveDataCurrent(storage.database);
		assert.deepStrictEqual([updated.uuid, updated.data, await saveEvents(storage)], [current.uuid, { hp: 50 }, 2]);
		assert.notStrictEqual(updated.saveId, current.saveId);

		// Runtime Memory only: the Raw Data of the targets is not written by the loop.
		const rows = await new RawDataService(storage.database).select(PLAYER);
		assert.deepStrictEqual(rows.find(row => row.uuid === ROW)!.values[SAVED], false);
	});

	test('a rejected frame issues no Persistence Request; Save failed -> false; a Save / Load result never reaches a frame without its Result', async () => {
		const { storage, bindings } = await open();
		await bindings.insert(save());
		const { state, plan } = await loadRuntimeExecutionPlan(storage.database, catalog);
		const loop = new RuntimeLoop(state, plan);
		const host = new RuntimePersistenceHost(loop, storage.database, { now });

		// The data is not JSON: the frame rejects, the Request is discarded and nothing is stored.
		state.entities.get(ROW)!.properties.set(PROFILE, undefined);
		await assert.rejects(host.step({ time: 1, progress: 0, input: { save_button: 1 } }), /data must be a JSON value/);
		assert.deepStrictEqual([await saveEvents(storage), (await listSaveDataCurrent(storage.database)).length, state.time], [0, 0, 0]);

		// Save failed (ROLLBACK) -> target false; no Result -> target unchanged.
		state.entities.get(ROW)!.properties.set(SAVED, true);
		loop.step({ time: 2, progress: 0 });
		assert.strictEqual(state.entities.get(ROW)!.properties.get(SAVED), true);
		loop.step({ time: 3, progress: 0, persistence: [{ binding_uuid: S, operation: 'save', key: 'slot1', status: 'failed' }] });
		assert.strictEqual(state.entities.get(ROW)!.properties.get(SAVED), false);

		// A Result must name a Save / Load binding of the plan with its own operation and a known status.
		assert.throws(() => loop.step({ time: 4, progress: 0, persistence: [{ binding_uuid: L, operation: 'load', key: 'slot1', status: 'ok', value: 1 }] }), /does not name a Save \/ Load binding/);
		assert.throws(() => loop.step({ time: 4, progress: 0, persistence: [{ binding_uuid: S, operation: 'load', key: 'slot1', status: 'ok', value: 1 }] }), /does not match/);
		assert.throws(() => loop.step({ time: 4, progress: 0, persistence: [{ binding_uuid: S, operation: 'save', key: 'slot1', status: 'not_found' }] }), /not a save result/);
		assert.strictEqual(state.time, 3);
	});

	test('the Storage Operation of a Save is one transaction: a failure rolls back the Save Event', async () => {
		const { storage } = await open();
		const results = await performPersistenceRequests(storage.database, [
			{ binding_uuid: S, operation: PersistenceOperation.Save, key: 'slot1', data: undefined },
			{ binding_uuid: S, operation: PersistenceOperation.Save, key: 'slot1', data: [1, 2] },
			{ binding_uuid: L, operation: PersistenceOperation.Load, key: 'slot1' },
		], { now });
		assert.deepStrictEqual(results.map(result => [result.status, result.value]), [['failed', undefined], ['ok', undefined], ['ok', [1, 2]]]);
		assert.strictEqual(await saveEvents(storage), 1, 'the failed Save left no Save Event');
	});

	test('Save / Load bindings: empty key, non-bool / non-json target, json overlay and function_output of a Save / Load reject', async () => {
		const { storage, bindings } = await open();
		await assert.rejects(bindings.insert(save('   ')), /key' of function 'save' must be non-empty text/);
		await assert.rejects(bindings.insert({ ...save(), target: { address: at(FATIGUE), merge: { kind: 'overwrite' } } }), /must be a bool column/);
		await assert.rejects(bindings.insert(load(L, 1, 'slot1', LOADED, 'overlay')), /json output accepts merge.kind overwrite only/);
		await bindings.insert(save());
		await assert.rejects(bindings.insert({
			uuid: X, index: 3, function: { uuid: LINEAR }, constructor: {}, execution: { kind: 'tick' },
			inputs: { x: { source: 'function_output', function_binding_uuid: S } }, parameters: {},
			target: { address: at(FATIGUE), merge: { kind: 'overwrite' } },
		}), /cannot read the function_output of a save binding/);
		// The result of a Save is read through its target instead.
		await bindings.insert({
			uuid: X, index: 3, function: { uuid: LINEAR }, constructor: {}, execution: { kind: 'tick' },
			inputs: { x: { source: 'state', address: at(FATIGUE) } }, parameters: {},
			target: { address: at(FATIGUE), merge: { kind: 'overwrite' } },
		});
		assert.strictEqual((await loadRuntimeExecutionPlan(storage.database, catalog)).plan.length, 2);
	});
});
