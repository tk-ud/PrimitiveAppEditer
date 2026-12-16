/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - PostgreSQL Save Data Storage: the project.sqlite Save Data is never exported (build.persistence-storage)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Persistence Host: Save Data Storage (PostgreSQL) Data,
 *  31. PostgreSQL Seed Data)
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
import { IBuildAuthoringData, IBuildRawDataTable, POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE } from '../../common/buildValidation.js';
import { EditorDdlMigrator } from '../../common/editorDdl.js';
import { editorDdlResources } from '../../common/editorDdlResources.js';
import { createFunctionPrimitiveExecutorCatalog, PersistenceOperation } from '../../common/functionPrimitive.js';
import { projectPostgresqlApplicationOutput } from '../../common/postgresqlApplicationOutput.js';
import { POSTGRESQL_INIT_FILE, POSTGRESQL_SEED_FILE } from '../../common/postgresqlProjection.js';
import { openProjectDirectory, ProjectOpenStatus } from '../../common/projectDirectory.js';
import { listSaveDataCurrent, LogicalNamespace, logsSaveDataPhysicalTable, ProjectSqliteStorage } from '../../common/projectSqlite.js';
import { RawDataService } from '../../common/rawData.js';
import { RegistryService } from '../../common/registryService.js';
import { performPersistenceRequests } from '../../common/runtimePersistenceHost.js';
import { readTableRegistry, TableColumnKind } from '../../common/tableRegistry.js';
import { projectWebProgramApplicationOutput } from '../../common/webProgramProjection.js';
import { ProjectSqliteDatabaseFactory } from '../../node/projectSqliteDatabase.js';

const PLAYER = '00000000-0000-4000-8000-0000000008a1';
const NAME = '00000000-0000-4000-8000-0000000008c1';
const ROW = '00000000-0000-4000-8000-0000000008b1';
const SAVE = '00000000-0000-4000-8000-0000000008d1';
const MARKER = 'save-data-only-marker';

suite('Primitive App Editor - PostgreSQL Save Data Storage: project.sqlite Save Data is not exported', () => {
	const disposables = new DisposableStore();
	const factory = new ProjectSqliteDatabaseFactory();
	const storages: ProjectSqliteStorage[] = [];
	let fileService: FileService;
	let tempRoot: string;

	setup(async () => {
		fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-persistence-storage-'));
	});

	teardown(async () => {
		await Promise.all(storages.splice(0).map(storage => storage.close()));
		disposables.clear();
		await fs.rm(tempRoot, { recursive: true, force: true });
	});

	ensureNoDisposablesAreLeakedInTestSuite();

	test('Seed / Definition / 001 carry no registry.current / logs.savedata rows while project.sqlite holds Editor Preview Save Data', async () => {
		const storage = new ProjectSqliteStorage(factory);
		storages.push(storage);
		const migrator = new EditorDdlMigrator(storage, editorDdlResources);
		const done = async () => { };
		const result = await openProjectDirectory(fileService, URI.file(join(tempRoot, 'game')), {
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
			columns: [{ uuid: NAME, index: 0, name: 'name', kind: TableColumnKind.Text, not_null: false, writable: true, searchable: false }],
		});
		await new RawDataService(storage.database).insert(PLAYER, { uuid: ROW, name: 'Alice' });

		// Editor Preview Save Data in project.sqlite (the Editor Host's Storage Operation).
		const saved = await performPersistenceRequests(storage.database, [{ binding_uuid: SAVE, operation: PersistenceOperation.Save, key: 'slot1', data: { marker: MARKER } }]);
		assert.strictEqual(saved[0].status, 'ok');
		assert.strictEqual((await listSaveDataCurrent(storage.database)).length, 1);
		assert.strictEqual((await storage.database.all(`SELECT "uuid" FROM "${logsSaveDataPhysicalTable}"`)).length, 1);

		// The Build Authoring Data as the Build command reads it: Raw Data of table_registry tables only.
		const tables = await readTableRegistry(storage.database);
		const rawData: IBuildRawDataTable[] = [];
		for (const table of tables) {
			const rows = await new RawDataService(storage.database).select(table.uuid);
			rawData.push({ table_uuid: table.uuid, rows: rows.map(row => ({ uuid: row.uuid, values: row.values })) });
		}
		const authoring: IBuildAuthoringData = {
			tables, enums: [], relations: [], functions: [], bindings: [], dependencies: [], renderers: [], rendererBindings: [], assets: [],
			rawData, workingDirectoryPaths: [], executorCatalog: createFunctionPrimitiveExecutorCatalog(),
		};
		const configuration = {
			build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT, runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
			seed_data: { include: true, raw_data: { tables: [PLAYER], exclude_rows: [] } },
			include: { assets: [], functions: [], scripts: [], config: [] }, output_path: 'build/out',
		};
		const postgresql = projectPostgresqlApplicationOutput(authoring, configuration).result;
		const seed = postgresql.files.find(file => file.path === POSTGRESQL_SEED_FILE)!.content;
		assert.ok(seed.includes(`'Alice'`), seed);
		assert.ok(!seed.includes(MARKER) && !/savedata|"current"|"registry"/.test(seed), seed);
		const init = postgresql.files.find(file => file.path === POSTGRESQL_INIT_FILE)!.content;
		assert.ok(init.includes('CREATE TABLE "registry"."current"') && init.includes('CREATE TABLE "logs"."savedata"'), 'the Storage exists, empty');
		assert.ok(!init.includes(MARKER) && !/INSERT INTO "(registry|logs)"/.test(init), 'no Save Data row is copied');
		for (const file of [...projectWebProgramApplicationOutput(authoring, configuration).result.files, ...postgresql.files]) {
			assert.ok(!file.content.includes(MARKER), `${file.path} carries project.sqlite Save Data`);
		}
	});
});
