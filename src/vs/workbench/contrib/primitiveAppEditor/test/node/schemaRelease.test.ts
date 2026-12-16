/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Schema Release on project.sqlite (build.schema-release)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. PostgreSQL Schema Migration)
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
import { BuildValidationError, BuildValidationStage, IBuildAuthoringData, POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE, validateBuild } from '../../common/buildValidation.js';
import { EditorDdlMigrator, readAppliedEditorDdlMigrations } from '../../common/editorDdl.js';
import { editorDdlResources } from '../../common/editorDdlResources.js';
import { readEnumRegistry } from '../../common/enumRegistry.js';
import { createFunctionPrimitiveExecutorCatalog } from '../../common/functionPrimitive.js';
import { openProjectDirectory, ProjectOpenStatus } from '../../common/projectDirectory.js';
import { listPhysicalTables, LogicalNamespace, ProjectSqliteStorage } from '../../common/projectSqlite.js';
import { RegistryService } from '../../common/registryService.js';
import {
	createSchemaSnapshot,
	generateSchemaMigrationSql,
	getSchemaSnapshotSha256,
	readLatestSchemaRelease,
	readSchemaReleases,
	recordBuildSchemaRelease,
	SchemaDecision,
	SchemaOperationClass,
	SchemaOperationKind,
	SchemaPlanWarningKind,
	SchemaReleaseError,
	SchemaReleaseRecordMode,
	schemaReleasePhysicalTable,
	sha256OfText,
} from '../../common/schemaRelease.js';
import { ITableRegistryColumnInput, ITableRegistryEntry, readTableRegistry, TableColumnKind } from '../../common/tableRegistry.js';
import { ProjectSqliteDatabaseFactory } from '../../node/projectSqliteDatabase.js';

const HP = '00000000-0000-4000-8000-0000000008c1';
const NOTE = '00000000-0000-4000-8000-0000000008c2';
const MOOD_COLUMN = '00000000-0000-4000-8000-0000000008c3';

function column(uuid: string | undefined, index: number, name: string, kind: TableColumnKind, extra: Partial<ITableRegistryColumnInput> = {}): ITableRegistryColumnInput {
	return { ...(uuid ? { uuid } : {}), index, name, kind, not_null: false, writable: true, searchable: false, ...extra };
}

suite('Primitive App Editor - Schema Release on project.sqlite (31. PostgreSQL Schema Migration)', () => {
	const disposables = new DisposableStore();
	const factory = new ProjectSqliteDatabaseFactory();
	const storages: ProjectSqliteStorage[] = [];
	let fileService: FileService;
	let tempRoot: string;
	let root: URI;
	let uuidCounter: number;

	setup(async () => {
		fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-schema-release-'));
		root = URI.file(join(tempRoot, 'game'));
		uuidCounter = 0;
	});

	teardown(async () => {
		await Promise.all(storages.splice(0).map(storage => storage.close()));
		disposables.clear();
		await fs.rm(tempRoot, { recursive: true, force: true });
	});

	ensureNoDisposablesAreLeakedInTestSuite();

	async function open(): Promise<ProjectSqliteStorage> {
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
		return storage;
	}

	function service(storage: ProjectSqliteStorage): RegistryService {
		return new RegistryService(storage.database, {
			generateUuid: () => `00000000-0000-4000-8000-${(++uuidCounter).toString(16).padStart(12, '0')}`,
			now: () => new Date(Date.UTC(2026, 11, 16, 0, 0, uuidCounter)),
		});
	}

	async function rows(storage: ProjectSqliteStorage) {
		return storage.database.all(`SELECT * FROM "${schemaReleasePhysicalTable}" ORDER BY "seq"`);
	}

	async function authoring(storage: ProjectSqliteStorage): Promise<IBuildAuthoringData> {
		return {
			tables: await readTableRegistry(storage.database), enums: await readEnumRegistry(storage.database),
			relations: [], functions: [], bindings: [], dependencies: [], renderers: [], rendererBindings: [], assets: [], rawData: [],
			workingDirectoryPaths: [], executorCatalog: createFunctionPrimitiveExecutorCatalog(),
			latestSchemaRelease: await readLatestSchemaRelease(storage.database),
		};
	}

	const configuration = { build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT, runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE, seed_data: { include: false, raw_data: { tables: [], exclude_rows: [] } }, include: { assets: [], functions: [], scripts: [], config: [] }, output_path: 'build/out' };

	async function player(registry: RegistryService): Promise<ITableRegistryEntry> {
		const mood = (await registry.createEnum({ index: 0, name: 'mood', values: [{ value: 'calm' }, { value: 'angry' }] })).entry!;
		return (await registry.create({ index: 0, schema: LogicalNamespace.Items, name: 'player', columns: [column(HP, 0, 'hp', TableColumnKind.Int, { not_null: true }), column(NOTE, 1, 'note', TableColumnKind.Text), column(MOOD_COLUMN, 2, 'mood', TableColumnKind.Enum, { enum: mood.uuid })] })).entry!;
	}

	test('014 Built-in DDL creates schema_release without changing applied resources; rows are append-only', async () => {
		const storage = await open();
		assert.deepStrictEqual((await readAppliedEditorDdlMigrations(storage.database)).map(migration => migration.name).slice(12), ['013_asset_registry.sql', '014_schema_release.sql']);
		assert.ok((await listPhysicalTables(storage.database)).includes('registry__schema_release'));
		assert.ok(!editorDdlResources.slice(0, 13).some(resource => resource.sql.includes('schema_release')), 'applied resources 001 - 013 are unchanged');

		const registry = service(storage);
		await player(registry);
		const baseline = await registry.recordSchemaRelease({ mode: SchemaReleaseRecordMode.Build });
		assert.deepStrictEqual([baseline.status, baseline.release.seq], ['recorded', 1]);
		const [row] = await rows(storage);
		assert.deepStrictEqual({ ...row, snapshot: undefined }, {
			seq: 1, uuid: baseline.release.uuid, created_at: baseline.release.created_at, snapshot: undefined, snapshot_sha256: baseline.release.snapshot_sha256,
			plan: '{}', migration_sql: '', migration_sha256: sha256OfText(''),
		});
		assert.strictEqual(sha256OfText(String(row.snapshot)), row.snapshot_sha256);

		await assert.rejects(storage.database.run(`UPDATE "${schemaReleasePhysicalTable}" SET "migration_sql" = 'x'`), /append-only: a recorded release is never updated/);
		await assert.rejects(storage.database.run(`DELETE FROM "${schemaReleasePhysicalTable}"`), /append-only: a recorded release is never deleted/);
		assert.deepStrictEqual(await rows(storage), [row]);

		// Recording the same Registry again appends nothing.
		assert.strictEqual((await registry.recordSchemaRelease({ mode: SchemaReleaseRecordMode.Build })).status, 'current');
		assert.strictEqual((await rows(storage)).length, 1);
	});

	test('rename of table / column / namespace through the Registry Service is recorded as a Safe Rename (no drop + create) by the Build command', async () => {
		const storage = await open();
		const registry = service(storage);
		const entry = await player(registry);
		const logs: string[] = [];
		await recordBuildSchemaRelease(registry, configuration, (text, severity) => logs.push(`${severity}: ${text}`));
		assert.match(logs[0], /^info: Schema Release 1 \(baseline\) recorded: snapshot [0-9a-f]{64}\.$/);

		await registry.alter({ ...entry, schema: LogicalNamespace.Logs, name: 'hero', columns: entry.columns.map(entry_ => entry_.uuid === NOTE ? { ...entry_, name: 'memo' } : entry_) });
		// Before the Build command records it, Schema Release Validate passes (Safe-only = automatic record).
		validateBuild(await authoring(storage), configuration);
		logs.length = 0;
		const result = (await recordBuildSchemaRelease(registry, configuration, (text, severity) => logs.push(`${severity}: ${text}`)))!;
		assert.deepStrictEqual([result.status, result.release.seq], ['recorded', 2]);
		assert.deepStrictEqual(result.plan!.operations.map(operation => [operation.op, operation.classification, operation.target]), [
			[SchemaOperationKind.TableSetSchema, SchemaOperationClass.Safe, 'logs.hero'],
			[SchemaOperationKind.TableRename, SchemaOperationClass.Safe, 'logs.hero'],
			[SchemaOperationKind.ColumnRename, SchemaOperationClass.Safe, 'logs.hero.memo'],
		]);
		const sql = result.release.migration_sql;
		assert.ok(sql.includes('ALTER TABLE "items"."player" SET SCHEMA "logs";') && sql.includes('ALTER TABLE "logs"."player" RENAME TO "hero";') && sql.includes('ALTER TABLE "logs"."hero" RENAME COLUMN "note" TO "memo";'), sql);
		assert.ok(!/DROP|CREATE TABLE/.test(sql), sql);
		assert.deepStrictEqual(logs.slice(1), ['info:   safe: table.set_schema logs.hero ("items" -> "logs")', 'info:   safe: table.rename logs.hero ("player" -> "hero")', 'info:   safe: column.rename logs.hero.memo ("note" -> "memo")']);

		const stored = await readSchemaReleases(storage.database);
		assert.deepStrictEqual(stored.map(release => [release.seq, release.migration_sql, release.migration_sha256]), [[1, '', sha256OfText('')], [2, sql, sha256OfText(sql)]]);
		assert.deepStrictEqual(stored[1].plan, result.plan);
		validateBuild(await authoring(storage), configuration);
	});

	test('a re-imported Registry with new uuids is Remove + Add: the Build command refuses it until drop is decided with the exact name', async () => {
		const storage = await open();
		const registry = service(storage);
		const entry = await player(registry);
		await registry.recordSchemaRelease({ mode: SchemaReleaseRecordMode.Build });
		await registry.drop(entry.uuid);
		const reimported = (await registry.create({ index: 0, schema: LogicalNamespace.Items, name: 'player', columns: entry.columns.map(entry_ => ({ ...entry_, uuid: undefined })) })).entry!;
		assert.notStrictEqual(reimported.uuid, entry.uuid);

		await assert.rejects(validateBuildAsync(storage), (error: Error) => error instanceof BuildValidationError && error.stage === BuildValidationStage.SchemaRelease && /destructive: table\.remove items\.player/.test(error.message));
		const logs: string[] = [];
		await assert.rejects(recordBuildSchemaRelease(registry, configuration, (text, severity) => logs.push(`${severity}: ${text}`)), (error: Error) => error instanceof SchemaReleaseError && /destructive: table\.remove items\.player needs 'drop'/.test(error.message));
		assert.ok(logs[0].startsWith('error: Primitive App Editor Schema Release: the Migration Plan has Conditional / Destructive operations'));
		assert.strictEqual((await rows(storage)).length, 1, 'nothing recorded');

		const removal = `table.remove:${entry.uuid}`;
		await assert.rejects(registry.recordSchemaRelease({ mode: SchemaReleaseRecordMode.Decided, decisions: { [removal]: { decision: SchemaDecision.Drop, confirm: 'player' } } }), /must confirm the name 'items\.player'/);
		assert.strictEqual((await rows(storage)).length, 1);
		const decided = await registry.recordSchemaRelease({ mode: SchemaReleaseRecordMode.Decided, decisions: { [removal]: { decision: SchemaDecision.Drop, confirm: 'items.player' } } });
		assert.deepStrictEqual(decided.plan!.operations.map(operation => [operation.op, operation.decision]), [[SchemaOperationKind.TableAdd, null], [SchemaOperationKind.TableRemove, SchemaDecision.Drop]]);
		assert.deepStrictEqual(decided.plan!.warnings.map(warning => warning.kind), [SchemaPlanWarningKind.SameNameRemoveAdd]);
		assert.ok(decided.release.migration_sql.indexOf('DROP TABLE "items"."player";') < decided.release.migration_sql.indexOf('CREATE TABLE "items"."player"'));
		validateBuild(await authoring(storage), configuration);
	});

	async function validateBuildAsync(storage: ProjectSqliteStorage): Promise<void> {
		validateBuild(await authoring(storage), configuration);
	}

	test('Build is rejected while Conditional Decisions are missing; Rejected changes are never recorded', async () => {
		const storage = await open();
		const registry = service(storage);
		const entry = await player(registry);
		await registry.recordSchemaRelease({ mode: SchemaReleaseRecordMode.Build });

		const conditional = (await registry.alter({ ...entry, columns: entry.columns.map(entry_ => entry_.uuid === NOTE ? { ...entry_, not_null: true } : entry_) })).entry!;
		await assert.rejects(validateBuildAsync(storage), (error: Error) => error instanceof BuildValidationError && error.stage === BuildValidationStage.SchemaRelease && /conditional: column\.not_null items\.player\.note/.test(error.message));
		await assert.rejects(recordBuildSchemaRelease(registry, configuration, () => { }), /column\.not_null items\.player\.note needs 'accept'/);
		await assert.rejects(registry.recordSchemaRelease({ mode: SchemaReleaseRecordMode.Decided }), /operations without a Decision/);
		await assert.rejects(registry.recordSchemaRelease({ mode: SchemaReleaseRecordMode.Build, decisions: { [`column.not_null:${entry.uuid}:${NOTE}`]: { decision: SchemaDecision.Accept } } }), /records without Decisions/);
		assert.strictEqual((await rows(storage)).length, 1);
		const accepted = await registry.recordSchemaRelease({ mode: SchemaReleaseRecordMode.Decided, decisions: { [`column.not_null:${entry.uuid}:${NOTE}`]: { decision: SchemaDecision.Accept } } });
		assert.ok(accepted.release.migration_sql.includes('ALTER TABLE "items"."player" ALTER COLUMN "note" SET NOT NULL;'));
		validateBuild(await authoring(storage), configuration);

		await registry.alter({ ...conditional, columns: conditional.columns.map(entry_ => entry_.uuid === HP ? { ...entry_, kind: TableColumnKind.Text } : entry_) });
		await assert.rejects(validateBuildAsync(storage), (error: Error) => error instanceof BuildValidationError && error.stage === BuildValidationStage.SchemaRelease && /rejected: column\.kind items\.player\.hp/.test(error.message));
		for (const mode of [SchemaReleaseRecordMode.Build, SchemaReleaseRecordMode.Decided]) {
			await assert.rejects(registry.recordSchemaRelease({ mode }), /Rejected operations/);
		}
		assert.strictEqual((await rows(storage)).length, 2);
	});

	test('the frozen Migration SQL is unchanged by a later generator call and survives reopen; determinism of snapshot / sha256 / SQL', async () => {
		const storage = await open();
		const registry = service(storage);
		const entry = await player(registry);
		await registry.recordSchemaRelease({ mode: SchemaReleaseRecordMode.Build });
		await registry.alter({ ...entry, columns: [...entry.columns, column(undefined, 3, 'level', TableColumnKind.Int, { searchable: true })] });
		const recorded = await registry.recordSchemaRelease({ mode: SchemaReleaseRecordMode.Build });
		const frozen = (await rows(storage))[1];

		// The same Registry yields the same Snapshot / sha256 / SQL.
		const tables = await readTableRegistry(storage.database);
		const enums = await readEnumRegistry(storage.database);
		assert.strictEqual(getSchemaSnapshotSha256(createSchemaSnapshot(tables, enums)), recorded.release.snapshot_sha256);
		const [baseline] = await readSchemaReleases(storage.database);
		assert.strictEqual(generateSchemaMigrationSql(baseline.snapshot, createSchemaSnapshot(tables, enums), recorded.plan!), recorded.release.migration_sql);

		// A later generator (here: a Required Runtime Schema the release did not have) produces other SQL for the same
		// release pair, but the recorded row is never rewritten.
		const later = generateSchemaMigrationSql(baseline.snapshot, createSchemaSnapshot(tables, enums, [{ id: 'core.test', ddl: 'CREATE TABLE "logs"."core_test" ("uuid" UUID);' }]), {
			...recorded.plan!, operations: [...recorded.plan!.operations, { id: 'runtime.add:core.test', op: SchemaOperationKind.RuntimeAdd, classification: SchemaOperationClass.Safe, table_uuid: null, column_uuid: null, target: 'core.test', from: null, to: null, decision: null }],
		}, [{ id: 'core.test', ddl: 'CREATE TABLE "logs"."core_test" ("uuid" UUID);' }]);
		assert.notStrictEqual(later, recorded.release.migration_sql);
		assert.strictEqual((await registry.recordSchemaRelease({ mode: SchemaReleaseRecordMode.Build })).status, 'current');
		assert.deepStrictEqual((await rows(storage))[1], frozen);

		await storage.close();
		const reopened = await open();
		assert.deepStrictEqual((await rows(reopened))[1], frozen);
		assert.deepStrictEqual((await readSchemaReleases(reopened.database)).map(release => release.seq), [1, 2]);

		// A tampered row is detected by its checksum on read (rows are written only by INSERT).
		await reopened.database.run(`DROP TRIGGER "registry__schema_release_no_update"`);
		await reopened.database.run(`UPDATE "${schemaReleasePhysicalTable}" SET "migration_sql" = 'tampered' WHERE "seq" = 2`);
		await assert.rejects(readSchemaReleases(reopened.database), /does not match its migration_sha256/);
	});

	test('an invalid Registry (projection rejected) records nothing', async () => {
		const storage = await open();
		const registry = service(storage);
		await player(registry);
		await registry.recordSchemaRelease({ mode: SchemaReleaseRecordMode.Build });
		await storage.database.run(`UPDATE "registry__table_registry" SET "name" = ?`, ['x'.repeat(70)]);
		await assert.rejects(registry.recordSchemaRelease({ mode: SchemaReleaseRecordMode.Build }), (error: Error) => error instanceof SchemaReleaseError && /exceeds 63 bytes/.test(error.message));
		assert.strictEqual((await rows(storage)).length, 1);
	});
});
