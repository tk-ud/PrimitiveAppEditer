/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Registry Column unique constraint and array kind on project.sqlite (registry.column-unique-array)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (8. table_registry, 8. Array, 8. Unique, 6. Column)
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
import { openProjectDirectory, ProjectOpenStatus } from '../../common/projectDirectory.js';
import { IProjectSqliteStatements, LogicalNamespace, ProjectSqliteStorage } from '../../common/projectSqlite.js';
import { RawDataError, RawDataService } from '../../common/rawData.js';
import {
	RegistryDdlStepKind,
	RegistryMigrationRejectedError,
	RegistryService,
	RegistryServiceError,
	resolveRegistryUniqueIndexName,
	validateRegistryPhysicalSchema,
} from '../../common/registryService.js';
import { RelationType } from '../../common/relationRegistry.js';
import { ITableRegistryColumnInput, ITableRegistryEntry, readTableRegistry, TableColumnKind, tableRegistryPhysicalTable } from '../../common/tableRegistry.js';
import { ProjectSqliteDatabaseFactory } from '../../node/projectSqliteDatabase.js';

const ITEM = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000a2';
const TAG = '00000000-0000-4000-8000-0000000000e1';
const CODE = '00000000-0000-4000-8000-0000000000c1';
const SCORES = '00000000-0000-4000-8000-0000000000c2';
const TAGS = '00000000-0000-4000-8000-0000000000c3';
const REFS = '00000000-0000-4000-8000-0000000000c4';
const PAYLOAD = '00000000-0000-4000-8000-0000000000c5';
const SERIAL = '00000000-0000-4000-8000-0000000000c6';
const R1 = '00000000-0000-4000-8000-0000000000b1';
const R2 = '00000000-0000-4000-8000-0000000000b2';
const R3 = '00000000-0000-4000-8000-0000000000b3';

function col(uuid: string, index: number, name: string, kind: TableColumnKind, extra: Partial<ITableRegistryColumnInput> = {}): ITableRegistryColumnInput {
	return { uuid, index, name, kind, not_null: false, writable: true, searchable: false, ...extra };
}

const itemColumns = (code: Partial<ITableRegistryColumnInput> = { unique: true }) => [
	col(CODE, 0, 'code', TableColumnKind.Text, code),
	col(SCORES, 1, 'scores', TableColumnKind.Array, { element_kind: TableColumnKind.Int }),
	col(TAGS, 2, 'tags', TableColumnKind.Array, { element_kind: TableColumnKind.Enum, enum: TAG }),
	col(REFS, 3, 'refs', TableColumnKind.Array, { element_kind: TableColumnKind.Uuid }),
];

suite('Primitive App Editor - Registry Column unique / array on project.sqlite', () => {
	const disposables = new DisposableStore();
	const factory = new ProjectSqliteDatabaseFactory();
	const storages: ProjectSqliteStorage[] = [];
	let fileService: FileService;
	let tempRoot: string;
	let root: URI;

	setup(async () => {
		fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-unique-array-'));
		root = URI.file(join(tempRoot, 'game'));
	});

	teardown(async () => {
		await Promise.all(storages.splice(0).map(storage => storage.close()));
		disposables.clear();
		await fs.rm(tempRoot, { recursive: true, force: true });
	});

	ensureNoDisposablesAreLeakedInTestSuite();

	async function open(): Promise<{ storage: ProjectSqliteStorage; loaded: readonly ITableRegistryEntry[] }> {
		const storage = new ProjectSqliteStorage(factory);
		storages.push(storage);
		const migrator = new EditorDdlMigrator(storage, editorDdlResources);
		let loaded: readonly ITableRegistryEntry[] = [];
		const done = async () => { };
		const result = await openProjectDirectory(fileService, root, {
			createStorage: context => storage.createStorage(context),
			openStorage: context => storage.openStorage(context),
			editorDdlScan: context => migrator.editorDdlScan(context),
			schemaVersionResolve: context => migrator.schemaVersionResolve(context),
			migrationApply: context => migrator.migrationApply(context),
			registryLoad: async () => { loaded = await readTableRegistry(storage.database); },
			functionScan: done,
			assetScan: done,
		});
		assert.strictEqual(result.status, ProjectOpenStatus.Ready);
		return { storage, loaded };
	}

	async function setupItem() {
		const { storage } = await open();
		const registry = new RegistryService(storage.database);
		await registry.createEnum({ uuid: TAG, index: 0, name: 'tag', values: [{ value: 'red' }, { value: 'blue' }] });
		const item = (await registry.create({ uuid: ITEM, index: 0, schema: LogicalNamespace.Items, name: 'item', columns: itemColumns() })).entry!;
		return { storage, db: storage.database, registry, item, raw: new RawDataService(storage.database) };
	}

	async function indexes(db: IProjectSqliteStatements, table: string): Promise<string[]> {
		return (await db.all(`SELECT "name", "unique", "origin" FROM pragma_index_list(?) WHERE "origin" <> 'pk' ORDER BY "name"`, [table]))
			.map(row => `${String(row.name)} unique=${row.unique} origin=${String(row.origin)}`);
	}

	const codeIndex = resolveRegistryUniqueIndexName({ uuid: ITEM }, { uuid: CODE });

	test('CREATE projects unique as a SQLite UNIQUE INDEX and array as TEXT; the Registry stores unique / element_kind and reloads unchanged', async () => {
		const { storage, db, item } = await setupItem();
		assert.deepStrictEqual(item.columns.map(c => [c.name, c.kind, c.element_kind, c.unique, c.enum]), [
			['code', 'text', null, true, null],
			['scores', 'array', 'int', false, null],
			['tags', 'array', 'enum', false, TAG],
			['refs', 'array', 'uuid', false, null],
		]);
		assert.deepStrictEqual((await db.all(`SELECT "name", "type" FROM pragma_table_info('items__item') ORDER BY "cid"`)).map(row => `${row.name} ${row.type}`), ['uuid TEXT', 'code TEXT', 'scores TEXT', 'tags TEXT', 'refs TEXT']);
		assert.deepStrictEqual(await indexes(db, 'items__item'), [`${codeIndex} unique=1 origin=c`]);
		assert.deepStrictEqual((await db.all(`SELECT "name" FROM pragma_index_info(?)`, [codeIndex])).map(row => row.name), ['code']);
		const stored = JSON.parse(String((await db.get(`SELECT "columns" FROM "${tableRegistryPhysicalTable}" WHERE "uuid" = ?`, [ITEM]))!.columns));
		assert.deepStrictEqual(stored.map((c: { unique: boolean; element_kind: string | null }) => [c.unique, c.element_kind]), [[true, null], [false, 'int'], [false, 'enum'], [false, 'uuid']]);

		await storage.close();
		const reopened = await open();
		assert.deepStrictEqual(reopened.loaded, [item]);
		await validateRegistryPhysicalSchema(reopened.storage.database, reopened.loaded);
	});

	test('a column stored before unique / element_kind existed is completed with unique: false / element_kind: null', async () => {
		const { db } = await setupItem();
		const row = await db.get(`SELECT "columns" FROM "${tableRegistryPhysicalTable}" WHERE "uuid" = ?`, [ITEM]);
		const legacy = JSON.parse(String(row!.columns)).filter((c: { name: string }) => c.name === 'code').map((c: Record<string, unknown>) => {
			const { unique: _unique, element_kind: _elementKind, ...rest } = c;
			return rest;
		});
		await db.run(`DROP INDEX "${codeIndex}"`);
		await db.run(`ALTER TABLE "items__item" DROP COLUMN "scores"`);
		await db.run(`ALTER TABLE "items__item" DROP COLUMN "tags"`);
		await db.run(`ALTER TABLE "items__item" DROP COLUMN "refs"`);
		await db.run(`UPDATE "${tableRegistryPhysicalTable}" SET "columns" = ? WHERE "uuid" = ?`, [JSON.stringify(legacy), ITEM]);
		const [entry] = await readTableRegistry(db);
		assert.deepStrictEqual(entry.columns.map(c => [c.name, c.unique, c.element_kind]), [['code', false, null]]);
		await validateRegistryPhysicalSchema(db, [entry]);
	});

	test('Raw Data: array values are validated element by element and stored as JSON lists; duplicates of a unique column are rejected before the save', async () => {
		const { db, raw } = await setupItem();
		const inserted = await raw.insert(ITEM, { uuid: R1, code: 'A-1', scores: [3, 1, 2], tags: ['red', 'blue'], refs: [R2.toUpperCase()] });
		assert.deepStrictEqual(inserted.row.values, { [CODE]: 'A-1', [SCORES]: [3, 1, 2], [TAGS]: ['red', 'blue'], [REFS]: [R2] });
		assert.deepStrictEqual(await db.get(`SELECT "scores", "tags", "refs" FROM "items__item"`), { scores: '[3,1,2]', tags: '["red","blue"]', refs: `["${R2}"]` });
		const empty = await raw.insert(ITEM, { uuid: R2, code: null, scores: [] });
		assert.deepStrictEqual(empty.row.values[SCORES], [], 'an empty List is a value');
		await raw.insert(ITEM, { uuid: R3, code: null }); // null (absent) is never a duplicate

		const reject = (promise: Promise<unknown>, pattern: RegExp) => assert.rejects(promise, (error: Error) => error instanceof RawDataError && pattern.test(error.message));
		await reject(raw.insert(ITEM, { code: 'A-1' }), /column 'code' is unique: "A-1" is already held by row '00000000-0000-4000-8000-0000000000b1'/);
		await reject(raw.update(ITEM, R2, { code: 'A-1' }), /is unique/);
		await reject(raw.upsert(ITEM, { uuid: R3, code: 'A-1' }), /is unique/);
		await reject(raw.upsert(ITEM, { uuid: '00000000-0000-4000-8000-0000000000b9', code: 'A-1' }), /is unique/);
		await raw.update(ITEM, R1, { code: 'A-1' }); // a Row keeps its own value
		await reject(raw.insert(ITEM, { scores: [1, null] }), /kind 'array' of 'int'/);
		await reject(raw.insert(ITEM, { scores: [1.5] }), /kind 'array' of 'int'/);
		await reject(raw.insert(ITEM, { scores: 1 }), /kind 'array' of 'int'/);
		await reject(raw.insert(ITEM, { scores: [[1]] }), /kind 'array' of 'int'/);
		await reject(raw.insert(ITEM, { tags: ['green'] }), /kind 'array' of 'enum'/);
		await reject(raw.insert(ITEM, { refs: ['nope'] }), /kind 'array' of 'uuid'/);
		assert.deepStrictEqual((await raw.select(ITEM)).map(row => row.uuid), [R1, R2, R3]);
		assert.deepStrictEqual((await raw.select(ITEM, { where: { scores: [3, 1, 2] } })).map(row => row.uuid), [R1]);
		// The physical UNIQUE INDEX enforces the constraint in storage as well.
		await assert.rejects(db.run(`UPDATE "items__item" SET "code" = 'A-1' WHERE "uuid" = ?`, [R2]), /UNIQUE/);
	});

	test('UNIQUE CHANGE: duplicated existing data rejects the migration with ROLLBACK; unique -> false drops the index; rename / Type migration / DELETE keep the projection valid', async () => {
		const { db, registry, raw } = await setupItem();
		const notUnique = (await registry.alter({ uuid: ITEM, index: 0, schema: LogicalNamespace.Items, name: 'item', columns: itemColumns({ unique: false }) }));
		assert.deepStrictEqual(notUnique.ddl.map(step => step.kind === RegistryDdlStepKind.Statement ? step.sql : step.kind), [`DROP INDEX "${codeIndex}"`]);
		assert.deepStrictEqual(await indexes(db, 'items__item'), []);
		await raw.insert(ITEM, { uuid: R1, code: 'dup' });
		await raw.insert(ITEM, { uuid: R2, code: 'dup' });
		await raw.insert(ITEM, { uuid: R3, code: null });
		await raw.insert(ITEM, { code: null });

		const snapshot = async () => ({ registry: await readTableRegistry(db), indexes: await indexes(db, 'items__item'), rows: await db.all(`SELECT * FROM "items__item" ORDER BY "uuid"`) });
		const before = await snapshot();
		await assert.rejects(registry.alter({ ...notUnique.entry!, columns: itemColumns({ unique: true }) }),
			(error: Error) => error instanceof RegistryMigrationRejectedError && /column 'code' cannot be unique: "dup" is held by 2 rows/.test(error.message));
		assert.deepStrictEqual(await snapshot(), before, 'Registry and DDL roll back together');

		await raw.update(ITEM, R2, { code: 'other' });
		const unique = await registry.alter({ ...notUnique.entry!, columns: itemColumns({ unique: true }) });
		assert.deepStrictEqual(unique.ddl.map(step => step.kind), [RegistryDdlStepKind.UniqueIndex]);
		assert.deepStrictEqual(await indexes(db, 'items__item'), [`${codeIndex} unique=1 origin=c`]);

		// Rename keeps the index (named by Machine Identity); a Type migration (rebuild) creates it again.
		const renamed = (await registry.alter({ ...unique.entry!, name: 'goods', columns: unique.entry!.columns.map(c => c.uuid === CODE ? { ...c, name: 'sku' } : c) })).entry!;
		assert.deepStrictEqual(await indexes(db, 'items__goods'), [`${codeIndex} unique=1 origin=c`]);
		const retyped = await registry.alter({ ...renamed, columns: renamed.columns.map(c => c.uuid === SCORES ? { ...c, element_kind: TableColumnKind.Double } : c) });
		assert.ok(retyped.ddl.some(step => step.kind === RegistryDdlStepKind.Rebuild), 'element_kind change is a Type migration');
		assert.deepStrictEqual(await indexes(db, 'items__goods'), [`${codeIndex} unique=1 origin=c`]);
		await validateRegistryPhysicalSchema(db, await readTableRegistry(db));
		await assert.rejects(raw.update(ITEM, R2, { sku: 'dup' }), /is unique/);

		// DELETE of a unique column drops its index first (SQLite cannot drop an indexed column).
		const deleted = await registry.alter({ ...retyped.entry!, columns: retyped.entry!.columns.filter(c => c.uuid !== CODE) });
		assert.deepStrictEqual(deleted.ddl.map(step => step.kind === RegistryDdlStepKind.Statement ? step.sql : step.kind), [`DROP INDEX "${codeIndex}"`, 'ALTER TABLE "items__goods" DROP COLUMN "sku"']);
		assert.deepStrictEqual(await indexes(db, 'items__goods'), []);

		// ADD of a unique column: existing rows are NULL, so the index is created.
		const added = await registry.alter({ ...deleted.entry!, columns: [...deleted.entry!.columns, col(SERIAL, 9, 'serial', TableColumnKind.Int, { unique: true })] });
		assert.deepStrictEqual(added.ddl.map(step => step.kind), [RegistryDdlStepKind.Statement, RegistryDdlStepKind.UniqueIndex]);
		await validateRegistryPhysicalSchema(db, await readTableRegistry(db));
	});

	test('KIND CHANGE to / from array migrates valid lists and rejects invalid existing data', async () => {
		const { db, registry, raw } = await setupItem();
		const item = (await registry.alter({ uuid: ITEM, index: 0, schema: LogicalNamespace.Items, name: 'item', columns: [...itemColumns(), col(PAYLOAD, 4, 'payload', TableColumnKind.Json)] })).entry!;
		await raw.insert(ITEM, { uuid: R1, payload: [1, 2], scores: [7] });
		await raw.insert(ITEM, { uuid: R2, payload: null, scores: [] });
		const withPayload = (payload: Partial<ITableRegistryColumnInput>, scores: Partial<ITableRegistryColumnInput> = { element_kind: TableColumnKind.Int }) =>
			({ ...item, columns: item.columns.map(c => c.uuid === PAYLOAD ? { ...c, ...payload } : c.uuid === SCORES ? { ...c, ...scores } : c) });

		// json -> array<int>: a JSON List of ints is an array value.
		await registry.alter(withPayload({ kind: TableColumnKind.Array, element_kind: TableColumnKind.Int }));
		assert.deepStrictEqual((await raw.select(ITEM)).map(row => row.values[PAYLOAD]), [[1, 2], null]);
		// array<int> -> array<text>: number elements become text; array<int> -> array<bool> rejects.
		await registry.alter(withPayload({ kind: TableColumnKind.Array, element_kind: TableColumnKind.Text }));
		assert.deepStrictEqual((await raw.select(ITEM)).map(row => row.values[PAYLOAD]), [['1', '2'], null]);
		await assert.rejects(registry.alter(withPayload({ kind: TableColumnKind.Array, element_kind: TableColumnKind.Bool })), RegistryMigrationRejectedError);
		// array<text> -> array<enum>: elements must be values of the referenced enum.
		await assert.rejects(registry.alter(withPayload({ kind: TableColumnKind.Array, element_kind: TableColumnKind.Enum, enum: TAG })), RegistryMigrationRejectedError);
		await raw.update(ITEM, R1, { payload: ['red'] });
		await registry.alter(withPayload({ kind: TableColumnKind.Array, element_kind: TableColumnKind.Enum, enum: TAG }));
		// array -> json keeps the List; array -> text rejects (a List is not text).
		await registry.alter(withPayload({ kind: TableColumnKind.Json, element_kind: null, enum: null }));
		assert.deepStrictEqual((await raw.select(ITEM)).map(row => row.values[PAYLOAD]), [['red'], null]);
		await assert.rejects(registry.alter(withPayload({}, { kind: TableColumnKind.Text, element_kind: null })), RegistryMigrationRejectedError);
		// not_null array: not_null applies to the List itself, an empty List satisfies it; a missing List rejects.
		await registry.alter(withPayload({ kind: TableColumnKind.Json, element_kind: null, enum: null }, { element_kind: TableColumnKind.Int, not_null: true }));
		await assert.rejects(raw.insert(ITEM, { code: 'x' }), /scores' is not_null/);
		await raw.insert(ITEM, { uuid: R3, scores: [] });
		await validateRegistryPhysicalSchema(db, await readTableRegistry(db));
	});

	test('Registry Validate: json / array cannot be unique, element_kind only for array (no nesting), array / json cannot be Relation columns', async () => {
		const { registry, raw } = await setupItem();
		const rejects = (columns: ITableRegistryColumnInput[], pattern: RegExp) => assert.rejects(registry.create({ uuid: OTHER, index: 1, schema: LogicalNamespace.Items, name: 'other', columns }), (error: Error) => error instanceof RegistryServiceError && pattern.test(error.message));
		await rejects([col(CODE, 0, 'data', TableColumnKind.Json, { unique: true })], /kind 'json' cannot be unique/);
		await rejects([col(CODE, 0, 'list', TableColumnKind.Array, { element_kind: TableColumnKind.Int, unique: true })], /kind 'array' cannot be unique/);
		await rejects([col(CODE, 0, 'list', TableColumnKind.Array)], /kind 'array' requires element_kind/);
		await rejects([col(CODE, 0, 'list', TableColumnKind.Array, { element_kind: 'array' })], /requires element_kind/);
		await rejects([col(CODE, 0, 'list', TableColumnKind.Array, { element_kind: 'json' })], /requires element_kind/);
		await rejects([col(CODE, 0, 'name', TableColumnKind.Text, { element_kind: TableColumnKind.Int })], /element_kind is only set for kind 'array'/);
		await rejects([col(CODE, 0, 'list', TableColumnKind.Array, { element_kind: TableColumnKind.Enum })], /requires an enum_registry.uuid/);
		await rejects([col(CODE, 0, 'list', TableColumnKind.Array, { element_kind: TableColumnKind.Enum, enum: OTHER })], /missing enum_registry entry/);
		await rejects([col(CODE, 0, 'list', TableColumnKind.Array, { element_kind: TableColumnKind.Int, enum: TAG })], /enum is only set/);

		// An enum referenced by an array of enum cannot be deleted; its NEW values must still hold the stored elements.
		await raw.insert(ITEM, { uuid: R1, tags: ['blue'] });
		await assert.rejects(registry.dropEnum(TAG), /referenced by table 'item' column 'tags'/);
		await assert.rejects(registry.alterEnum({ uuid: TAG, index: 0, name: 'tag', values: [{ value: 'red' }] }), RegistryMigrationRejectedError);

		await registry.create({ uuid: OTHER, index: 1, schema: LogicalNamespace.Items, name: 'other', columns: [col(PAYLOAD, 0, 'payload', TableColumnKind.Json)] });
		await assert.rejects(registry.createRelation({ index: 0, main_table: ITEM, relations: [{ join_table: OTHER, main_column: { column_uuid: REFS }, join_column: { row_identity: true }, relation_type: RelationType.Left }] }), /array \/ json column and cannot be joined/);
		await assert.rejects(registry.createRelation({ index: 0, main_table: OTHER, relations: [{ join_table: ITEM, main_column: { column_uuid: PAYLOAD }, join_column: { column_uuid: CODE }, relation_type: RelationType.Left }] }), /array \/ json column and cannot be joined/);
	});

	test('Physical Schema Validate rejects a missing UNIQUE INDEX and any index the Registry does not project', async () => {
		const { db } = await setupItem();
		const registry = await readTableRegistry(db);
		await db.exec(`DROP INDEX "${codeIndex}"`);
		await assert.rejects(validateRegistryPhysicalSchema(db, registry), /column 'code' is unique in the Registry but has no UNIQUE INDEX/);
		await db.exec(`CREATE INDEX "${codeIndex}" ON "items__item" ("code")`);
		await assert.rejects(validateRegistryPhysicalSchema(db, registry), /has the index/);
		await db.exec(`DROP INDEX "${codeIndex}"`);
		await db.exec(`CREATE UNIQUE INDEX "${codeIndex}" ON "items__item" ("scores")`);
		await assert.rejects(validateRegistryPhysicalSchema(db, registry), /is not the UNIQUE INDEX of column 'code'/);
		await db.exec(`DROP INDEX "${codeIndex}"`);
		await db.exec(`CREATE UNIQUE INDEX "${codeIndex}" ON "items__item" ("code") WHERE "code" <> ''`);
		await assert.rejects(validateRegistryPhysicalSchema(db, registry), /has the index/);
		await db.exec(`DROP INDEX "${codeIndex}"`);
		await db.exec(`CREATE UNIQUE INDEX "${codeIndex}" ON "items__item" ("code")`);
		await db.exec(`CREATE UNIQUE INDEX "extra" ON "items__item" ("scores")`);
		await assert.rejects(validateRegistryPhysicalSchema(db, registry), /has the index 'extra'/);
		await db.exec(`DROP INDEX "extra"`);
		await validateRegistryPhysicalSchema(db, registry);
	});

	test('expand() creates the UNIQUE INDEX of a table it projects', async () => {
		const { db } = await setupItem();
		await db.exec(`DROP TABLE "items__item"`);
		const expanded = await new RegistryService(db).expand();
		assert.deepStrictEqual(expanded.created, ['items__item']);
		assert.deepStrictEqual(await indexes(db, 'items__item'), [`${codeIndex} unique=1 origin=c`]);
	});
});
