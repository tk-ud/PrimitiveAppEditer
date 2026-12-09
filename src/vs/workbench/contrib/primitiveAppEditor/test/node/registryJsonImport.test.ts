/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Registry JSON Import on project.sqlite (editor.registry-json-import)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (6. Registry JSON Import, 6. Registry Validate,
 *  6. Transaction, 7. Generate), Editor UI.md (9. Registry JSON Import, 19)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { join } from '../../../../../base/common/path.js';
import { URI } from '../../../../../base/common/uri.js';
import { VSBuffer } from '../../../../../base/common/buffer.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { FileService } from '../../../../../platform/files/common/fileService.js';
import { DiskFileSystemProvider } from '../../../../../platform/files/node/diskFileSystemProvider.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import { EditorDdlMigrator } from '../../common/editorDdl.js';
import { editorDdlResources } from '../../common/editorDdlResources.js';
import { readEnumRegistry } from '../../common/enumRegistry.js';
import { openProjectDirectory, ProjectOpenStatus } from '../../common/projectDirectory.js';
import { IProjectSqliteDatabase, listPhysicalTables, LogicalNamespace, ProjectSqliteStorage } from '../../common/projectSqlite.js';
import {
	createRegistryJsonImportPlan,
	importRegistryJson,
	IRegistryJsonImportCounts,
	IRegistryJsonImportReason,
	readRegistryJsonImportFile,
	redactRegistryUuids,
	RegistryJsonImportError,
	RegistryJsonImportOutcomeKind,
	registryServiceReasonMessage,
	runRegistryJsonImport,
} from '../../common/registryJsonImport.js';
import { IRegistryImportPlan, IRegistryImportSnapshot, RegistryImportRejectedError, RegistryService } from '../../common/registryService.js';
import { readRelationRegistry } from '../../common/relationRegistry.js';
import { readTableRegistry, TableColumnKind } from '../../common/tableRegistry.js';
import { ProjectSqliteDatabaseFactory } from '../../node/projectSqliteDatabase.js';

const E1 = '00000000-0000-4000-8000-0000000000e1';
const T1 = '00000000-0000-4000-8000-0000000000a1';
const T2 = '00000000-0000-4000-8000-0000000000a2';
const C1 = '00000000-0000-4000-8000-0000000000c1';
const C2 = '00000000-0000-4000-8000-0000000000c2';
const C3 = '00000000-0000-4000-8000-0000000000c3';
const R1 = '00000000-0000-4000-8000-0000000000f1';
/** The n-th UUID the Registry Service generates in these tests. */
const generated = (n: number) => `00000000-0000-4000-8000-9${n.toString(16).padStart(11, '0')}`;
const NOW = new Date('2026-12-09T10:00:00.000Z');
const uuidPattern = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

function document(body: Record<string, unknown>): string {
	return JSON.stringify({ format: 'primitive-app-editor.registry', version: 1, ...body }, undefined, '\t');
}

function column(name: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
	return { name, kind: 'text', not_null: false, writable: true, searchable: false, ...extra };
}

suite('Primitive App Editor - Registry JSON Import on project.sqlite', () => {
	const disposables = new DisposableStore();
	const factory = new ProjectSqliteDatabaseFactory();
	const storages: ProjectSqliteStorage[] = [];
	let fileService: FileService;
	let tempRoot: string;
	let root: URI;

	setup(async () => {
		fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-registry-json-import-'));
		root = URI.file(join(tempRoot, 'app'));
	});

	teardown(async () => {
		await Promise.all(storages.splice(0).map(storage => storage.close()));
		disposables.clear();
		await fs.rm(tempRoot, { recursive: true, force: true });
	});

	ensureNoDisposablesAreLeakedInTestSuite();

	async function open(): Promise<IProjectSqliteDatabase> {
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
		return storage.database;
	}

	function service(database: IProjectSqliteDatabase): RegistryService {
		let n = 0;
		return new RegistryService(database, { generateUuid: () => generated(n++), now: () => NOW });
	}

	async function snapshot(database: IProjectSqliteDatabase) {
		return {
			tables: await readTableRegistry(database),
			enums: await readEnumRegistry(database),
			relations: await readRelationRegistry(database),
			physical: await listPhysicalTables(database),
		};
	}

	async function rejection(run: () => Promise<unknown>): Promise<readonly IRegistryJsonImportReason[]> {
		try {
			await run();
		} catch (error) {
			assert.ok(error instanceof RegistryJsonImportError, String(error));
			return error.reasons;
		}
		assert.fail('expected the Import to be rejected');
	}

	/** An existing Registry: table customer (code text) and enum rank. */
	async function seed(registry: RegistryService) {
		const customer = (await registry.create({ index: 0, schema: LogicalNamespace.Items, name: 'customer', columns: [{ index: 0, name: 'code', kind: TableColumnKind.Text, not_null: false, writable: true, searchable: false }] })).entry!;
		const rank = (await registry.createEnum({ index: 0, name: 'rank', values: [{ value: 'a' }] })).entry!;
		return { customer, rank };
	}

	test('a valid file registers enum -> table -> relation entries and their physical tables in one transaction (uuid kept / generated, index after the existing entries, created_at = registration time)', async () => {
		const database = await open();
		const registry = service(database);
		const { customer, rank } = await seed(registry);
		const result = await importRegistryJson(registry, document({
			enum_registry: [{ uuid: E1, name: 'status', label: 'Status', values: [{ value: 'open', label: 'Open' }, { value: 'closed' }], group_tags: ['order'] }],
			table_registry: [
				{ uuid: T1, schema: 'items', name: 'order', label: 'Order', columns: [column('customer_id', { uuid: C1, kind: 'uuid' }), column('status', { uuid: C2, kind: 'enum', enum: E1, not_null: true }), column('code', { unique: true }), column('ranks', { kind: 'array', element_kind: 'enum', enum: rank.uuid })] },
				{ schema: 'logs', name: 'order_event', columns: [column('payload', { kind: 'json' })] },
			],
			relation_registry: [{ uuid: R1, name: 'order_customer', main_table: T1, relations: [{ join_table: customer.uuid, main_column: { column_uuid: C1 }, join_column: { row_identity: true }, relation_type: 'left' }] }],
		}));
		assert.deepStrictEqual(result.enums.map(e => [e.uuid, e.index, e.name, e.created_at]), [[E1, 1, 'status', NOW.toISOString()]]);
		assert.deepStrictEqual(result.tables.map(t => [t.uuid, t.index, t.name, t.created_at]), [[T1, 1, 'order', NOW.toISOString()], [generated(5), 2, 'order_event', NOW.toISOString()]]);
		assert.deepStrictEqual(result.tables[0].columns.map(c => [c.uuid, c.index, c.name]), [[C1, 0, 'customer_id'], [C2, 1, 'status'], [generated(3), 2, 'code'], [generated(4), 3, 'ranks']]);
		assert.deepStrictEqual(result.relations.map(r => [r.uuid, r.index, r.name]), [[R1, 0, 'order_customer']]);

		const after = await snapshot(database);
		assert.deepStrictEqual(after.tables.map(t => t.name), ['customer', 'order', 'order_event']);
		assert.deepStrictEqual(after.enums.map(e => e.name), ['rank', 'status']);
		assert.deepStrictEqual(after.relations.map(r => r.name), ['order_customer']);
		assert.ok(['items__customer', 'items__order', 'logs__order_event'].every(table => after.physical.includes(table)), after.physical.join());
		// seed generated 0..2 (customer, its column, rank); Import generates in file order.
		// The UNIQUE INDEX of `code` was created by the same DDL Migration as a single Registry Service INSERT.
		assert.strictEqual((await database.all(`SELECT "name" FROM pragma_index_list('items__order') WHERE "origin" = 'c'`)).length, 1);
	});

	test('an invalid entry after valid ones rolls the whole Import back: no Registry entry and no physical table is left', async () => {
		const database = await open();
		const registry = service(database);
		await seed(registry);
		const before = await snapshot(database);
		const reasons = await rejection(() => importRegistryJson(registry, document({
			enum_registry: [{ uuid: E1, name: 'status', values: [{ value: 'open' }] }],
			table_registry: [
				{ uuid: T1, schema: 'items', name: 'order', columns: [column('status', { kind: 'enum', enum: E1 })] },
				{ uuid: T2, schema: 'items', name: 'line', columns: [column('qty', { kind: 'int' }), column('Bad Name')] },
			],
		})));
		assert.strictEqual(reasons.length, 1);
		assert.strictEqual(reasons[0].position, 'table_registry[1].columns[1]');
		assert.ok(!uuidPattern.test(reasons[0].message), reasons[0].message);
		assert.deepStrictEqual(await snapshot(database), before, 'Registry and Physical Tables unchanged');

		// Two tables of the file resolving to one Physical Table: the second is rejected by Registry Validate, nothing is left.
		const collision = await rejection(() => importRegistryJson(registry, document({ table_registry: [{ schema: 'items', name: 'dup', columns: [] }, { schema: 'items', name: 'dup', columns: [] }] })));
		assert.strictEqual(collision[0].position, 'table_registry[1]');
		assert.deepStrictEqual(await snapshot(database), before);
	});

	test('the same file twice: the second Import is rejected and the Registry is unchanged (Import only adds)', async () => {
		const database = await open();
		const registry = service(database);
		const text = document({
			enum_registry: [{ uuid: E1, name: 'status', values: [{ value: 'open' }] }],
			table_registry: [{ uuid: T1, schema: 'items', name: 'order', columns: [column('status', { uuid: C1, kind: 'enum', enum: E1 })] }],
		});
		await importRegistryJson(registry, text);
		const before = await snapshot(database);
		const reasons = await rejection(() => importRegistryJson(registry, text));
		assert.deepStrictEqual(reasons.map(r => r.position), ['enum_registry[0].uuid', 'table_registry[0].uuid', 'table_registry[0].columns[0].uuid']);
		assert.ok(reasons.every(r => !uuidPattern.test(r.message)));
		assert.deepStrictEqual(await snapshot(database), before);

		// The same file without uuids is rejected by the Registry Service (Physical Table collision), not re-imported.
		const anonymous = document({ table_registry: [{ schema: 'items', name: 'order', columns: [] }] });
		const collision = await rejection(() => importRegistryJson(registry, anonymous));
		assert.strictEqual(collision[0].position, 'table_registry[0]');
		assert.deepStrictEqual(await snapshot(database), before);
	});

	/**
	 * Contract: Import has no validation rule of its own for the Registry. Each fixture is accepted by the Import format
	 * check, rejected by the Registry Service through Import, and its reason is the message of the same Registry
	 * Service INSERT called directly (UUIDs replaced by names), at the entry position.
	 */
	test('every Registry Validate rule reached through Import reports the Registry Service message at the file position', async () => {
		const database = await open();
		const registry = service(database);
		const { customer } = await seed(registry);
		const linked = (await registry.create({ uuid: T2, index: 1, schema: LogicalNamespace.Items, name: 'linked', columns: [
			{ uuid: C1, index: 0, name: 'payload', kind: TableColumnKind.Json, not_null: false, writable: true, searchable: false },
			{ uuid: C2, index: 1, name: 'label', kind: TableColumnKind.Text, not_null: false, writable: true, searchable: false },
			{ uuid: C3, index: 2, name: 'ref', kind: TableColumnKind.Uuid, not_null: false, writable: true, searchable: false },
		] })).entry!;
		const join = (main: Record<string, unknown>, joined: Record<string, unknown>, relationType = 'inner') => ({ relation_registry: [{ uuid: R1, name: 'r', main_table: linked.uuid, relations: [{ join_table: customer.uuid, main_column: main, join_column: joined, relation_type: relationType }] }] });
		const fixtures: { readonly rule: string; readonly body: Record<string, unknown>; readonly position: string }[] = [
			{ rule: 'table name', body: { table_registry: [{ schema: 'items', name: 'Bad-Name', columns: [] }] }, position: 'table_registry[0]' },
			{ rule: 'schema items | logs', body: { table_registry: [{ schema: 'other', name: 'x', columns: [] }] }, position: 'table_registry[0]' },
			{ rule: 'Physical Table collision with the Registry', body: { table_registry: [{ schema: 'items', name: 'customer', columns: [] }] }, position: 'table_registry[0]' },
			{ rule: 'column name', body: { table_registry: [{ schema: 'items', name: 'x', columns: [column('ok'), column('Bad Name')] }] }, position: 'table_registry[0].columns[1]' },
			{ rule: 'reserved row identity column', body: { table_registry: [{ schema: 'items', name: 'x', columns: [column('uuid')] }] }, position: 'table_registry[0].columns[0]' },
			{ rule: 'duplicate physical column', body: { table_registry: [{ schema: 'items', name: 'x', columns: [column('a'), column('a')] }] }, position: 'table_registry[0].columns[0]' },
			{ rule: 'kind', body: { table_registry: [{ schema: 'items', name: 'x', columns: [column('a', { kind: 'string' })] }] }, position: 'table_registry[0].columns[0]' },
			{ rule: 'array element_kind', body: { table_registry: [{ schema: 'items', name: 'x', columns: [column('a', { kind: 'array' })] }] }, position: 'table_registry[0].columns[0]' },
			{ rule: 'unique on json', body: { table_registry: [{ schema: 'items', name: 'x', columns: [column('a', { kind: 'json', unique: true })] }] }, position: 'table_registry[0].columns[0]' },
			{ rule: 'enum required for kind enum', body: { table_registry: [{ schema: 'items', name: 'x', columns: [column('a', { kind: 'enum', enum: null })] }] }, position: 'table_registry[0].columns[0]' },
			{ rule: 'enum value non-empty', body: { enum_registry: [{ name: 'e', values: [{ value: '' }] }] }, position: 'enum_registry[0]' },
			{ rule: 'enum value unique', body: { enum_registry: [{ name: 'e', values: [{ value: 'a' }, { value: 'a' }] }] }, position: 'enum_registry[0]' },
			{ rule: 'name required', body: { enum_registry: [{ values: [] }] }, position: 'enum_registry[0]' },
			{ rule: 'array / json column is not joined', body: join({ column_uuid: C1 }, { column_uuid: customer.columns[0].uuid }), position: 'relation_registry[0].relations[0]' },
			{ rule: 'Row Identity counterpart is kind uuid', body: join({ column_uuid: C2 }, { row_identity: true }), position: 'relation_registry[0].relations[0]' },
			{ rule: 'not both Row Identity', body: join({ row_identity: true }, { row_identity: true }), position: 'relation_registry[0].relations[0]' },
			{ rule: 'column_uuid or row_identity', body: join({ column_uuid: C3, row_identity: true }, { row_identity: true }), position: 'relation_registry[0].relations[0]' },
			{ rule: 'relation_type', body: join({ column_uuid: C3 }, { row_identity: true }, 'cross'), position: 'relation_registry[0].relations[0]' },
		];
		const before = await snapshot(database);
		const existing: IRegistryImportSnapshot = { tables: before.tables, enums: before.enums, relations: before.relations };
		const names = new Map<string, string>([[customer.uuid, 'customer'], [linked.uuid, 'linked'], [R1, 'r'], [C1, 'payload'], [C2, 'label'], [C3, 'ref'], [customer.columns[0].uuid, 'code']]);
		for (const fixture of fixtures) {
			const text = document(fixture.body);
			// The Import format accepts the file: the rule is not an Import rule.
			const plan: IRegistryImportPlan = createRegistryJsonImportPlan(readRegistryJsonImportFile(text), existing);
			const reasons = await rejection(() => importRegistryJson(registry, text));
			// The same INSERT through the Registry Service directly.
			const [item] = [...plan.enums, ...plan.tables, ...plan.relations];
			const direct = await (plan.enums.length ? registry.createEnum(plan.enums[0].entry) : plan.tables.length ? registry.create(plan.tables[0].entry) : registry.createRelation(plan.relations[0].entry)).then(() => undefined, (error: Error) => error);
			assert.ok(direct, `${fixture.rule}: the Registry Service rejects the entry`);
			assert.deepStrictEqual(reasons, [{ position: fixture.position, message: redactRegistryUuids(registryServiceReasonMessage(direct.message), names) }], fixture.rule);
			assert.ok(item.position === fixture.position || fixture.position.startsWith(`${item.position}.`), fixture.rule);
			assert.ok(!uuidPattern.test(`${reasons[0].position} ${reasons[0].message}`) && !reasons[0].message.includes('<unresolved>'), `${fixture.rule}: ${reasons[0].message}`);
			assert.deepStrictEqual(await snapshot(database), before, `${fixture.rule}: Registry unchanged`);
		}
	});

	test('contract: the Import rejection of a Registry rule comes from RegistryService.importRegistry, the transaction of the Registry Service', async () => {
		const database = await open();
		const registry = service(database);
		const calls: string[] = [];
		const spy = {
			importRegistry: async (prepare: Parameters<RegistryService['importRegistry']>[0]) => {
				calls.push('importRegistry');
				try {
					return await registry.importRegistry(prepare);
				} catch (error) {
					calls.push(error instanceof RegistryImportRejectedError ? `rejected ${error.position}` : 'other');
					throw error;
				}
			},
		};
		await rejection(() => importRegistryJson(spy, document({ table_registry: [{ schema: 'items', name: 'x', columns: [column('uuid')] }] })));
		assert.deepStrictEqual(calls, ['importRegistry', 'rejected table_registry[0]']);
	});

	test('Explorer command on a Working Directory .json file: confirmation with relative path and counts, Cancel does nothing, files outside the Working Directory or not .json are rejected', async () => {
		const database = await open();
		const registry = service(database);
		const file = URI.file(join(root.fsPath, 'registry', 'order.json'));
		await fileService.writeFile(file, VSBuffer.fromString(document({
			enum_registry: [{ uuid: E1, name: 'status', values: [{ value: 'open' }] }],
			table_registry: [{ schema: 'items', name: 'order', columns: [column('status', { kind: 'enum', enum: E1 })] }, { schema: 'items', name: 'line', columns: [] }],
		})));
		const confirmations: [string, IRegistryJsonImportCounts][] = [];
		let answer = false;
		const host = {
			root,
			registry,
			readFile: async (resource: URI) => (await fileService.readFile(resource)).value.buffer,
			confirm: async (relativePath: string, counts: IRegistryJsonImportCounts) => { confirmations.push([relativePath, counts]); return answer; },
		};
		const before = await snapshot(database);
		const cancelled = await runRegistryJsonImport(file, host);
		assert.deepStrictEqual(cancelled, { kind: RegistryJsonImportOutcomeKind.Cancelled, relativePath: 'registry/order.json' });
		assert.deepStrictEqual(confirmations, [['registry/order.json', { tables: 2, enums: 1, relations: 0 }]]);
		assert.deepStrictEqual(await snapshot(database), before);

		answer = true;
		const imported = await runRegistryJsonImport(file, host);
		assert.strictEqual(imported.kind, RegistryJsonImportOutcomeKind.Imported);
		assert.deepStrictEqual(imported.kind === RegistryJsonImportOutcomeKind.Imported && imported.result.tables.map(t => t.name), ['order', 'line']);
		assert.ok((await listPhysicalTables(database)).includes('items__order'));

		// The imported file is input only: changing it does not change the Registry.
		await fileService.writeFile(file, VSBuffer.fromString('{}'));
		assert.deepStrictEqual((await readTableRegistry(database)).map(t => t.name), ['order', 'line']);

		const again = await runRegistryJsonImport(file, host);
		assert.strictEqual(again.kind, RegistryJsonImportOutcomeKind.Rejected);

		const outside = URI.file(join(tempRoot, 'outside.json'));
		await fileService.writeFile(outside, VSBuffer.fromString(document({ table_registry: [{ schema: 'items', name: 'z', columns: [] }] })));
		assert.deepStrictEqual(await runRegistryJsonImport(outside, host), { kind: RegistryJsonImportOutcomeKind.Rejected, relativePath: undefined, reasons: [{ position: '(file)', message: 'the file is not in the Project Working Directory' }] });
		const text = URI.file(join(root.fsPath, 'notes.txt'));
		await fileService.writeFile(text, VSBuffer.fromString(document({ table_registry: [{ schema: 'items', name: 'z', columns: [] }] })));
		assert.deepStrictEqual(await runRegistryJsonImport(text, host), { kind: RegistryJsonImportOutcomeKind.Rejected, relativePath: 'notes.txt', reasons: [{ position: '(file)', message: 'the file is not a .json file' }] });
		assert.deepStrictEqual((await readTableRegistry(database)).map(t => t.name), ['order', 'line']);
	});
});
