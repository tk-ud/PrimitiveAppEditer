/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - PostgreSQL Save Data Storage (build.persistence-storage)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Persistence Host: Save Data Storage (PostgreSQL),
 *  31. PostgreSQL DDL: Required Runtime Schema, 31. Build Validation: Physical Schema Validate)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { writeBuildExport } from '../../common/buildExportWriter.js';
import {
	BuildValidationError, BuildValidationStage, IBuildAuthoringData, POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE, validateBuild,
} from '../../common/buildValidation.js';
import { createFunctionBindingEntry, IFunctionBindingEntry } from '../../common/functionBinding.js';
import { createFunctionPrimitiveExecutorCatalog, linearDefinition, loadDefinition, saveDefinition, toFunctionRegistryEntryInput } from '../../common/functionPrimitive.js';
import { createFunctionRegistryEntry, IFunctionRegistryEntry } from '../../common/functionRegistry.js';
import { projectPostgresqlApplicationOutput } from '../../common/postgresqlApplicationOutput.js';
import {
	generateSaveDataStorageDdl, POSTGRESQL_INIT_FILE, POSTGRESQL_SEED_FILE, PostgresqlProjectionError, postgresqlSaveDataStorage, validatePostgresqlReservedRelations,
} from '../../common/postgresqlProjection.js';
import { PERSISTENCE_SCOPE_APPLICATION_NOTE, persistenceBuildLogNotes } from '../../common/primitiveLibraryIntegration.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import {
	createSchemaSnapshot, generateSchemaMigrationSql, getSchemaSnapshotSha256, ISchemaSnapshot, planSchemaMigration, postgresqlRequiredRuntimeSchema, SchemaOperationClass, SchemaOperationKind,
} from '../../common/schemaRelease.js';
import { createTableRegistryEntry, ITableRegistryColumnInput, ITableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';
import { projectWebProgramApplicationOutput, WEB_PROGRAM_DEFINITION_FILE } from '../../common/webProgramProjection.js';

const NOW = '2026-12-16T00:00:00.000Z';
const now = () => new Date(NOW);
const TABLE = '00000000-0000-4000-8000-0000000007a1';
const LOG = '00000000-0000-4000-8000-0000000007a2';
const ROW = '00000000-0000-4000-8000-0000000007b1';
const VALUE = '00000000-0000-4000-8000-0000000007c1';
const DATA = '00000000-0000-4000-8000-0000000007c2';
const NOTE = '00000000-0000-4000-8000-0000000007c3';
const LINEAR = '00000000-0000-4000-8000-0000000007f1';
const SAVE = '00000000-0000-4000-8000-0000000007f2';
const LOAD = '00000000-0000-4000-8000-0000000007f3';
const S = '00000000-0000-4000-8000-0000000007d1';
const L = '00000000-0000-4000-8000-0000000007d2';
const X = '00000000-0000-4000-8000-0000000007d3';

/** The Save Data Storage DDL of App Editer.md 31. Persistence Host, verbatim. */
const SPECIFIED_DDL = `CREATE SCHEMA IF NOT EXISTS "registry";
CREATE SCHEMA IF NOT EXISTS "logs";
CREATE TABLE "logs"."savedata" (
	"uuid" UUID NOT NULL,
	"timestamptz" TIMESTAMPTZ NOT NULL,
	CONSTRAINT "pk_core_savedata" PRIMARY KEY ("uuid")
);
CREATE TABLE "registry"."current" (
	"uuid" UUID NOT NULL,
	"saveId" UUID NOT NULL,
	"key" TEXT NOT NULL,
	"data" JSONB NOT NULL,
	CONSTRAINT "pk_core_current" PRIMARY KEY ("uuid"),
	CONSTRAINT "uq_core_current_key" UNIQUE ("key")
);
`;

const functions: readonly IFunctionRegistryEntry[] = [
	createFunctionRegistryEntry({ uuid: LINEAR, ...toFunctionRegistryEntryInput(linearDefinition, 0) }, undefined, now),
	createFunctionRegistryEntry({ uuid: SAVE, ...toFunctionRegistryEntryInput(saveDefinition, 1) }, undefined, now),
	createFunctionRegistryEntry({ uuid: LOAD, ...toFunctionRegistryEntryInput(loadDefinition, 2) }, undefined, now),
];

const at = (column: string) => ({ table_uuid: TABLE, row_uuid: ROW, column_uuid: column });

const saveBinding = (contexts: readonly string[]): IFunctionBindingEntry => createFunctionBindingEntry({
	uuid: S, index: 0, function: { uuid: SAVE }, constructor: {}, execution: { kind: 'input', contexts },
	inputs: { data: { source: 'state', address: at(DATA) } }, parameters: { key: { source: 'constant', value: 'slot1' } },
	target: { address: at(NOTE), merge: { kind: 'overwrite' } },
}, undefined, now);

const loadBinding = (contexts: readonly string[]): IFunctionBindingEntry => createFunctionBindingEntry({
	uuid: L, index: 1, function: { uuid: LOAD }, constructor: {}, execution: { kind: 'event', contexts },
	inputs: {}, parameters: { key: { source: 'constant', value: 'slot1' } },
	target: { address: at(DATA), merge: { kind: 'overwrite' } },
}, undefined, now);

const linearBinding = (): IFunctionBindingEntry => createFunctionBindingEntry({
	uuid: X, index: 2, function: { uuid: LINEAR }, constructor: {}, execution: { kind: 'tick', contexts: ['frontend'] },
	inputs: { x: { source: 'constant', value: 2 } }, target: { address: at(VALUE), merge: { kind: 'overwrite' } },
}, undefined, now);

function column(uuid: string, index: number, name: string, kind: TableColumnKind, extra: Partial<ITableRegistryColumnInput> = {}): ITableRegistryColumnInput {
	return { uuid, index, name, kind, not_null: false, writable: true, searchable: false, ...extra };
}

function registry(logName = 'event'): ITableRegistryEntry[] {
	return [
		createTableRegistryEntry({
			uuid: TABLE, index: 0, schema: LogicalNamespace.Items, name: 'state', created_at: NOW,
			columns: [column(VALUE, 0, 'value', TableColumnKind.Double), column(DATA, 1, 'data', TableColumnKind.Json), column(NOTE, 2, 'saved', TableColumnKind.Bool)],
		}),
		createTableRegistryEntry({ uuid: LOG, index: 1, schema: LogicalNamespace.Logs, name: logName, created_at: NOW, columns: [] }),
	];
}

function authoring(bindings: readonly IFunctionBindingEntry[], tables = registry()): IBuildAuthoringData {
	return {
		tables, enums: [], relations: [], functions, bindings, dependencies: [], renderers: [], rendererBindings: [], assets: [],
		rawData: [{ table_uuid: TABLE, rows: [{ uuid: ROW, values: { [VALUE]: 0, [DATA]: { hp: 1 } } }] }],
		workingDirectoryPaths: [], executorCatalog: createFunctionPrimitiveExecutorCatalog(),
	};
}

const configuration = () => ({
	build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT, runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
	seed_data: { include: true, raw_data: { tables: [TABLE], exclude_rows: [] } },
	include: { assets: [], functions: [], scripts: [], config: [] }, output_path: 'build/out',
});

function thrownBy(run: () => unknown): unknown {
	try {
		run();
	} catch (error) {
		return error;
	}
	return undefined;
}

function initOf(data: IBuildAuthoringData): string {
	return projectPostgresqlApplicationOutput(data, configuration()).result.files.find(file => file.path === POSTGRESQL_INIT_FILE)!.content;
}

suite('Primitive App Editor - PostgreSQL Save Data Storage (31. Persistence Host)', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('001_init_postgresql.sql always carries the specified Save Data Storage DDL, deterministically, with or without Save / Load Bindings', () => {
		assert.strictEqual(generateSaveDataStorageDdl().replace(/^--.*\n/, ''), SPECIFIED_DDL);
		const without = initOf(authoring([linearBinding()]));
		const withBindings = initOf(authoring([saveBinding(['frontend', 'backend']), loadBinding(['frontend', 'backend'])]));
		for (const init of [without, withBindings]) {
			assert.ok(init.includes(SPECIFIED_DDL), init);
			assert.ok(!/FOREIGN KEY|REFERENCES/i.test(init), 'saveId is a Logical reference (no physical foreign key)');
			assert.strictEqual((init.match(/CREATE TABLE "(logs|registry)"\."[a-z]+"/g) ?? []).filter(statement => !statement.includes('"event"')).length, 2, 'no mutation history table');
			// Application DDL first, then the Required Runtime Schema (Save Data Storage, then Schema History).
			assert.ok(init.indexOf('CREATE TABLE "items"."state"') < init.indexOf(SPECIFIED_DDL));
			assert.ok(init.indexOf(SPECIFIED_DDL) < init.indexOf('"primitive_app"."schema_history"'));
		}
		// Adding / removing a Binding never changes the Core owned tables (same 001).
		assert.strictEqual(without, withBindings);
		assert.strictEqual(initOf(authoring([linearBinding()])), without);
	});

	test('Physical Schema Validate rejects an Application relation resolving to a Core reserved Save Data Storage relation', () => {
		assert.deepStrictEqual(postgresqlSaveDataStorage.map(table => [table.id, `${table.schema}.${table.name}`, table.relations]), [
			['core.savedata.event', 'logs.savedata', ['savedata', 'pk_core_savedata']],
			['core.savedata.current', 'registry.current', ['current', 'pk_core_current', 'uq_core_current_key']],
		]);
		for (const name of ['savedata', 'pk_core_savedata']) {
			const tables = registry(name);
			const refused = thrownBy(() => validateBuild(authoring([], tables), configuration()));
			assert.ok(refused instanceof BuildValidationError, `expected a BuildValidationError for logs.${name}, got ${String(refused)}`);
			assert.strictEqual(refused.stage, BuildValidationStage.PhysicalSchema);
			assert.match(refused.message, new RegExp(`table '${name}' resolves to the PostgreSQL relation 'logs\\.${name}' reserved by the Core Save Data Storage \\(logs\\.savedata\\)`));
			assert.ok(thrownBy(() => projectPostgresqlApplicationOutput(authoring([], tables), configuration())) instanceof BuildValidationError);
			assert.ok(thrownBy(() => validatePostgresqlReservedRelations(tables)) instanceof PostgresqlProjectionError, 'the projection itself never overwrites or renames');
		}
		// Not reserved: an items table named savedata / current, a logs table named current (registry is not an Application namespace).
		const items = registry();
		const allowed = [
			...items,
			createTableRegistryEntry({ uuid: '00000000-0000-4000-8000-0000000007a3', index: 2, schema: LogicalNamespace.Items, name: 'savedata', created_at: NOW, columns: [] }),
			createTableRegistryEntry({ uuid: '00000000-0000-4000-8000-0000000007a4', index: 3, schema: LogicalNamespace.Logs, name: 'current', created_at: NOW, columns: [] }),
		];
		validatePostgresqlReservedRelations(allowed);
		assert.ok(validateBuild(authoring([], allowed), configuration()));
	});

	test('Schema Snapshot runtime carries core.savedata.event / core.savedata.current; a release without them migrates them as Safe Table Add only', () => {
		assert.deepStrictEqual(postgresqlRequiredRuntimeSchema.map(entry => entry.id), ['core.savedata.event', 'core.savedata.current']);
		const tables = registry();
		const current = createSchemaSnapshot(tables, []);
		assert.deepStrictEqual(current.runtime, [{ id: 'core.savedata.current' }, { id: 'core.savedata.event' }]);

		// A release recorded before the Save Data Storage (runtime []) -> two Safe runtime.add operations.
		const old: ISchemaSnapshot = createSchemaSnapshot(tables, [], []);
		const release = { seq: 1, uuid: '00000000-0000-4000-8000-0000000007e1', snapshot: old, snapshot_sha256: getSchemaSnapshotSha256(old) };
		const plan = planSchemaMigration(release, current, []);
		assert.deepStrictEqual(plan.operations.map(operation => [operation.id, operation.op, operation.classification]), [
			['runtime.add:core.savedata.current', SchemaOperationKind.RuntimeAdd, SchemaOperationClass.Safe],
			['runtime.add:core.savedata.event', SchemaOperationKind.RuntimeAdd, SchemaOperationClass.Safe],
		]);
		const sql = generateSchemaMigrationSql(old, current, plan);
		for (const table of postgresqlSaveDataStorage) {
			assert.ok(sql.includes(table.ddl), sql);
		}
		assert.ok(!/DROP|ALTER TABLE "(logs"\."savedata|registry"\."current)"/.test(sql), 'no Remove / change of Core tables');

		// Equal runtime -> nothing; a release that has them never diffs to a Remove / change, even against an empty runtime.
		assert.deepStrictEqual(planSchemaMigration({ ...release, snapshot: current, snapshot_sha256: getSchemaSnapshotSha256(current) }, current, []).operations, []);
		assert.deepStrictEqual(planSchemaMigration({ ...release, snapshot: current, snapshot_sha256: getSchemaSnapshotSha256(current) }, old, []).operations, []);
	});

	test('Seed and application.definition.json tables carry only Application tables (no Save Data)', () => {
		const data = authoring([saveBinding(['frontend', 'backend']), loadBinding(['frontend', 'backend'])]);
		const { result } = projectPostgresqlApplicationOutput(data, configuration());
		const seed = result.files.find(file => file.path === POSTGRESQL_SEED_FILE)!.content;
		assert.ok(!/savedata|"current"|registry/.test(seed), seed);
		assert.deepStrictEqual(result.schema.tables.map(table => `${table.schema}.${table.name}`), ['items.state', 'logs.event']);
		const definitionFile = projectWebProgramApplicationOutput(data, configuration()).result.files.find(file => file.path.endsWith(WEB_PROGRAM_DEFINITION_FILE))!;
		const definition = JSON.parse(definitionFile.content) as { tables: readonly { name: string }[] };
		assert.deepStrictEqual(definition.tables.map(table => table.name).sort(), ['event', 'state']);
	});

	test('Function Executor Validate: Save / Load Bindings in frontend and backend pass the host capability on the PostgreSQL Web Application Output', () => {
		for (const contexts of [['frontend'], ['backend'], ['frontend', 'backend']]) {
			const { view } = validateBuild(authoring([saveBinding(contexts), loadBinding(contexts)]), configuration());
			assert.strictEqual(view.bindings.length, 2);
		}
	});

	test('Build Log: the application Persistence Scope note is written when a Save / Load Binding is built', async () => {
		assert.deepStrictEqual(persistenceBuildLogNotes([saveBinding(['backend'])], functions), [PERSISTENCE_SCOPE_APPLICATION_NOTE]);
		assert.deepStrictEqual(persistenceBuildLogNotes([linearBinding()], functions), []);
		assert.match(PERSISTENCE_SCOPE_APPLICATION_NOTE, /^Persistence Scope: application \(shared\)/);
		const logged: string[] = [];
		const fileSystem = { exists: async () => false, write: async () => { }, writeBytes: async () => { }, copy: async () => { } };
		await writeBuildExport([{ path: 'build/out/a.txt', content: 'a', scaffold: false }], fileSystem, text => logged.push(text), persistenceBuildLogNotes([loadBinding(['frontend'])], functions));
		assert.ok(logged.includes(PERSISTENCE_SCOPE_APPLICATION_NOTE), logged.join('\n'));
	});
});
