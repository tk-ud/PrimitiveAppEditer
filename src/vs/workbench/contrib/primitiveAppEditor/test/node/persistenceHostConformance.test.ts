/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Persistence Host Conformance Vectors through the Editor Host on project.sqlite
 *  (runtime.persistence-host-conformance)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Persistence Host: Storage Operation, Persistence Scope,
 *  Verification: Persistence Host Conformance Vectors)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { promises as fs, readdirSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { FileAccess } from '../../../../../base/common/network.js';
import { join, resolve } from '../../../../../base/common/path.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { FileService } from '../../../../../platform/files/common/fileService.js';
import { DiskFileSystemProvider } from '../../../../../platform/files/node/diskFileSystemProvider.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import { EditorDdlMigrator } from '../../common/editorDdl.js';
import { editorDdlResources } from '../../common/editorDdlResources.js';
import { createSaveEvent, SaveDataJson } from '../../common/persistenceBoundary.js';
import { openProjectDirectory, ProjectOpenStatus } from '../../common/projectDirectory.js';
import { insertSaveEvent, listSaveDataCurrent, logsSaveDataPhysicalTable, ProjectSqliteStorage, quoteIdentifier, registryCurrentPhysicalTable, upsertSaveDataCurrentRow } from '../../common/projectSqlite.js';
import {
	checkPersistenceHostConformanceVectorFile,
	comparePersistenceHostConformanceResults,
	comparePersistenceHostConformanceStorage,
	IPersistenceHostConformanceCase,
	IPersistenceHostConformanceStorage,
	IPersistenceHostConformanceVectorFile,
	persistenceHostConformanceRequiredCases,
	uncoveredPersistenceHostConformanceCases,
} from '../../common/runtimeLibrary/persistenceHostConformance.js';
import { IRuntimePersistenceRequest } from '../../common/runtimeLoop.js';
import { IPersistenceScope, isValidPersistenceScope, performPersistenceRequests, PersistenceScopeMode, resolvePersistenceStoredKey } from '../../common/runtimePersistenceHost.js';
import { ProjectSqliteDatabaseFactory } from '../../node/projectSqliteDatabase.js';

/** runtimeLibrary/persistence-vectors in the source tree (the test may run from out/, where only compiled JavaScript exists). */
const vectorDir = join(resolve(FileAccess.asFileUri('vs/workbench/contrib/primitiveAppEditor/common/runtimeLibrary').fsPath)
	.replaceAll('\\', '/').replace('/out/vs/', '/src/vs/'), 'persistence-vectors');

const vectorFiles = readdirSync(vectorDir).filter(file => file.endsWith('.json')).sort();
const vectors: readonly { readonly file: string; readonly raw: unknown }[] = vectorFiles.map(file => ({ file, raw: JSON.parse(readFileSync(join(vectorDir, file), 'utf8')) }));

suite('Primitive App Editor - Persistence Host Conformance Vectors (Editor Host runner on project.sqlite)', () => {
	const disposables = new DisposableStore();
	const factory = new ProjectSqliteDatabaseFactory();
	const storages: ProjectSqliteStorage[] = [];
	let fileService: FileService;
	let tempRoot: string;

	setup(async () => {
		fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-persistence-host-conformance-'));
	});

	teardown(async () => {
		await Promise.all(storages.splice(0).map(storage => storage.close()));
		disposables.clear();
		await fs.rm(tempRoot, { recursive: true, force: true });
	});

	ensureNoDisposablesAreLeakedInTestSuite();

	/** A new project directory: project.sqlite created and migrated by the Editor DDL (registry.current / logs.savedata). */
	async function open(): Promise<ProjectSqliteStorage> {
		const storage = new ProjectSqliteStorage(factory);
		storages.push(storage);
		const migrator = new EditorDdlMigrator(storage, editorDdlResources);
		const done = async () => { };
		const result = await openProjectDirectory(fileService, URI.file(join(tempRoot, `project-${storages.length}`)), {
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
		return storage;
	}

	/** Initial Save Data Storage through the Storage functions of project.sqlite (Save Events first, then the currents). */
	async function seed(storage: ProjectSqliteStorage, initial: IPersistenceHostConformanceStorage): Promise<void> {
		await storage.database.transaction(async statements => {
			for (const event of initial.savedata) {
				await insertSaveEvent(statements, createSaveEvent(event.uuid, new Date(event.timestamptz)));
			}
			for (const row of initial.current) {
				const event = initial.savedata.find(candidate => candidate.uuid === row.saveId)!;
				await upsertSaveDataCurrentRow(statements, createSaveEvent(event.uuid, new Date(event.timestamptz)), { key: row.key, data: row.data as SaveDataJson }, () => row.uuid);
			}
		});
	}

	async function read(storage: ProjectSqliteStorage): Promise<IPersistenceHostConformanceStorage> {
		const savedata = (await storage.database.all(`SELECT "uuid", "timestamptz" FROM ${quoteIdentifier(logsSaveDataPhysicalTable)}`))
			.map(row => ({ uuid: String(row.uuid), timestamptz: String(row.timestamptz) }));
		const current = (await listSaveDataCurrent(storage.database)).map(row => ({ ...row }));
		return { savedata, current };
	}

	function fail(where: string, errors: readonly string[]): void {
		if (errors.length) {
			assert.fail(`${where}\n  ${errors.join('\n  ')}`);
		}
	}

	/** Runs one case on a fresh project.sqlite through the Editor Host's Storage Operation. Returns the number of batches run. */
	async function run(entry: IPersistenceHostConformanceCase, where: string): Promise<number> {
		const storage = await open();
		await seed(storage, entry.initial);
		fail(`${where}: initial Storage`, comparePersistenceHostConformanceStorage(await read(storage), entry.initial, {
			save_events: entry.initial.savedata.length,
			current: entry.initial.current,
		}));
		const scope: IPersistenceScope = entry.scope.mode === 'named' ? { mode: PersistenceScopeMode.Named, scope: entry.scope.scope } : { mode: PersistenceScopeMode.Application };
		let batches = 0;
		for (const [i, batch] of entry.batches.entries()) {
			const diagnostics: string[] = [];
			const results = await performPersistenceRequests(storage.database, structuredClone(batch.requests) as unknown as IRuntimePersistenceRequest[], {
				scope,
				onDiagnostic: (_request, message) => diagnostics.push(message),
			});
			fail(`${where} batch[${i}]: Persistence Results`, comparePersistenceHostConformanceResults(results.map(result => ({ ...result })), batch.results));
			// A Request refused for its Persistence Scope is reported in the diagnostics (in-process: status failed + diagnostics).
			const refused = batch.requests.filter(request => resolvePersistenceStoredKey(scope, request.key) === undefined).length;
			assert.strictEqual(diagnostics.length, refused, `${where} batch[${i}]: diagnostics of the refused Requests`);
			batches++;
		}
		fail(`${where}: Storage after the last batch`, comparePersistenceHostConformanceStorage(await read(storage), entry.initial, entry.expect));
		return batches;
	}

	test('vector files exist and pass the vector schema check', () => {
		assert.ok(vectors.length > 0, `no vector files in ${vectorDir}`);
		for (const { file, raw } of vectors) {
			assert.deepStrictEqual(checkPersistenceHostConformanceVectorFile(raw, file), [], file);
			assert.strictEqual((raw as IPersistenceHostConformanceVectorFile).group, file.replace(/\.json$/, ''), `${file}: group names the file`);
		}
	});

	test('the vectors cover every required case of 31. Persistence Host Verification', () => {
		assert.deepStrictEqual(uncoveredPersistenceHostConformanceCases(vectors.map(vector => vector.raw as IPersistenceHostConformanceVectorFile)), []);
		assert.strictEqual(new Set(persistenceHostConformanceRequiredCases).size, persistenceHostConformanceRequiredCases.length, 'required case ids are unique');
	});

	test('the schema check rejects malformed vectors', () => {
		const base = (vectors.find(vector => vector.file === 'storage.json')!.raw as IPersistenceHostConformanceVectorFile).cases[0];
		type Entry = Record<string, unknown> & {
			batches: { requests: Record<string, unknown>[]; results: Record<string, unknown>[] }[];
			expect: { current: Record<string, unknown>[] };
		};
		const broken = (mutate: (entry: Entry) => void) => {
			const entry = structuredClone(base) as unknown as Entry;
			mutate(entry);
			return checkPersistenceHostConformanceVectorFile({ version: 1, group: 'x', cases: [entry] });
		};
		assert.deepStrictEqual(broken(() => { }), []);
		assert.ok(broken(entry => { entry.covers = ['unknown.case']; }).length > 0, 'unknown covers id');
		assert.ok(broken(entry => { entry.batches = []; }).length > 0, 'no batch');
		assert.ok(broken(entry => { entry.scope = { mode: 'tenant' }; }).length > 0, 'unknown scope mode');
		assert.ok(broken(entry => { entry.scope = { mode: 'named' }; }).length > 0, 'named mode without scope member');
		assert.ok(broken(entry => { entry.batches[0].results = []; }).length > 0, 'one Result per Request');
		assert.ok(broken(entry => { entry.batches[0].results[0].key = 'other'; }).length > 0, 'a Result names its Request');
		assert.ok(broken(entry => { entry.batches[0].results[0].status = 'not_found'; }).length > 0, 'a save Result is ok | failed');
		assert.ok(broken(entry => { entry.batches[0].results[0].value = 1; }).length > 0, 'only a load ok Result has a value');
		assert.ok(broken(entry => { entry.batches[1].requests[0].data = 1; }).length > 0, 'a load Request has no data');
		assert.ok(broken(entry => {
			delete entry.batches[0].requests[0].data;
			entry.batches[0].requests.push({ ...entry.batches[1].requests[0] });
			entry.batches[0].results.push({ ...entry.batches[1].results[0] });
		}).length > 0, 'a Save without data is alone in its batch');
		assert.ok(broken(entry => { entry.initial = { savedata: [], current: [{ uuid: entry.batches[0].requests[0].binding_uuid, saveId: entry.batches[0].requests[0].binding_uuid, key: 'k', data: 1 }] }; }).length > 0, 'an initial current references an initial Save Event');
		assert.ok(broken(entry => { entry.expect.current.push(structuredClone(entry.expect.current[0])); }).length > 0, 'expected keys are unique');
		assert.ok(broken(entry => { entry.expect.current[0].uuid = { label: 'x' }; }).length > 0, 'identity is a UUID or { new }');
		assert.ok(broken(entry => { entry.extra = 1; }).length > 0, 'unknown member');
		assert.ok(checkPersistenceHostConformanceVectorFile({ version: 2, group: 'x', cases: [] }).length > 0, 'unknown version');
	});

	test('the Storage comparison: kept identities, fresh and consistent { new } labels, saveId -> Save Event, Save Event count', () => {
		const E0 = '00000000-0000-4000-8000-e00000000001';
		const E1 = '00000000-0000-4000-8000-e00000000002';
		const U0 = '00000000-0000-4000-8000-a00000000001';
		const U1 = '00000000-0000-4000-8000-a00000000002';
		const initial = { savedata: [{ uuid: E0, timestamptz: '2026-12-01T00:00:00.000Z' }], current: [{ uuid: U0, saveId: E0, key: 'k', data: 1 }] };
		const after = { savedata: [...initial.savedata, { uuid: E1, timestamptz: '2026-12-02T00:00:00.000Z' }], current: [{ uuid: U0, saveId: E1, key: 'k', data: 2 }] };
		assert.deepStrictEqual(comparePersistenceHostConformanceStorage(after, initial, { save_events: 2, current: [{ uuid: U0, saveId: { new: 's' }, key: 'k', data: 2 }] }), []);
		assert.ok(comparePersistenceHostConformanceStorage(after, initial, { save_events: 2, current: [{ uuid: { new: 'u' }, saveId: { new: 's' }, key: 'k', data: 2 }] }).length > 0, 'a kept uuid is not new');
		assert.ok(comparePersistenceHostConformanceStorage(after, initial, { save_events: 2, current: [{ uuid: U0, saveId: E0, key: 'k', data: 2 }] }).length > 0, 'saveId must be the new Save Event');
		assert.ok(comparePersistenceHostConformanceStorage(after, initial, { save_events: 1, current: [{ uuid: U0, saveId: { new: 's' }, key: 'k', data: 2 }] }).length > 0, 'Save Event count');
		assert.ok(comparePersistenceHostConformanceStorage(after, initial, { save_events: 2, current: [{ uuid: U0, saveId: { new: 's' }, key: 'k', data: '2' }] }).length > 0, 'data');
		const two = { savedata: after.savedata, current: [after.current[0], { uuid: U1, saveId: E1, key: 'j', data: 3 }] };
		assert.ok(comparePersistenceHostConformanceStorage(two, initial, { save_events: 2, current: [{ uuid: U0, saveId: { new: 'a' }, key: 'k', data: 2 }, { uuid: { new: 'j' }, saveId: { new: 'b' }, key: 'j', data: 3 }] }).length > 0, 'different labels must be different identities');
		assert.deepStrictEqual(comparePersistenceHostConformanceStorage(two, initial, { save_events: 2, current: [{ uuid: U0, saveId: { new: 'a' }, key: 'k', data: 2 }, { uuid: { new: 'j' }, saveId: { new: 'a' }, key: 'j', data: 3 }] }), []);
		const dangling = { savedata: initial.savedata, current: [{ uuid: U0, saveId: E1, key: 'k', data: 2 }] };
		assert.ok(comparePersistenceHostConformanceStorage(dangling, initial, { save_events: 1, current: [{ uuid: U0, saveId: { new: 's' }, key: 'k', data: 2 }] }).some(error => /does not reference/.test(error)), 'saveId -> Save Event');
		assert.ok(comparePersistenceHostConformanceStorage({ savedata: initial.savedata, current: [] }, initial, { save_events: 1, current: [] }).length === 0);
		assert.ok(comparePersistenceHostConformanceStorage({ savedata: initial.savedata, current: [] }, initial, { save_events: 1, current: initial.current }).length > 0, 'a missing key');
	});

	test('Persistence Scope key mapping: application keeps the key; named = scope + "/" + key; no valid scope -> refused', () => {
		assert.strictEqual(resolvePersistenceStoredKey({ mode: PersistenceScopeMode.Application }, 'slot1'), 'slot1');
		assert.strictEqual(resolvePersistenceStoredKey({ mode: PersistenceScopeMode.Named, scope: 'alice' }, 'slot1'), 'alice/slot1');
		for (const scope of [null, undefined, '', 'a/b', 'a b', '\u00e4', 'x'.repeat(65)]) {
			assert.strictEqual(resolvePersistenceStoredKey({ mode: PersistenceScopeMode.Named, scope }, 'slot1'), undefined, String(scope));
		}
		assert.ok(isValidPersistenceScope('Az09_.-'));
		assert.ok(isValidPersistenceScope('x'.repeat(64)));
		assert.ok(!isValidPersistenceScope(42));
	});

	test('a refused Request performs no Storage Operation even when the database would fail it', async () => {
		let touched = 0;
		const database = { transaction: async () => { touched++; throw new Error('storage unavailable'); } };
		const results = await performPersistenceRequests(database, [{ binding_uuid: '00000000-0000-4000-8000-b00000000001', operation: 'load', key: 'slot1' } as unknown as IRuntimePersistenceRequest], {
			scope: { mode: PersistenceScopeMode.Named, scope: null },
		});
		assert.deepStrictEqual(results.map(result => result.status), ['failed']);
		assert.strictEqual(touched, 0);
		// The application scope (default) is the Editor Preview behavior: the stored key is the Binding's key.
		const storage = await open();
		await performPersistenceRequests(storage.database, [{ binding_uuid: '00000000-0000-4000-8000-b00000000001', operation: 'save', key: 'slot1', data: 1 } as unknown as IRuntimePersistenceRequest]);
		assert.deepStrictEqual((await storage.database.all(`SELECT "key" FROM ${quoteIdentifier(registryCurrentPhysicalTable)}`)).map(row => row.key), ['slot1']);
	});

	// Every case is run on a real project.sqlite; none is rewritten or skipped.
	for (const { file, raw } of vectors) {
		for (const entry of (raw as IPersistenceHostConformanceVectorFile).cases) {
			test(`${file}: ${entry.name}`, async () => {
				const batches = await run(entry, `${file} '${entry.name}'`);
				assert.strictEqual(batches, entry.batches.length);
			});
		}
	}
});
