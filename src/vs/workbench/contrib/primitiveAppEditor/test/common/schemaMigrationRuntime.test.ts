/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Generated Migration Runner and Schema Version Check (build.schema-migration-runtime)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. PostgreSQL Schema Migration),
 *  Deploy Configuration.md (5. Update Deploy, 7.2 E2E step 12). The real docker compose verification is
 *  tools/primitive-app-editor/e2e/migration.ts; the Application Migration Check on PostgreSQL is e2e/migration-check.ts.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { BuildExportConfigurationModel, IBuildExportPlanFile } from '../../common/buildExportConfiguration.js';
import { BuildValidationError, BuildValidationStage, IBuildAuthoringData, POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE } from '../../common/buildValidation.js';
import { BUILTIN_DEPLOY_TEMPLATE_ID, createDeployTemplateRegistry, DeployHost, projectDeployScaffold } from '../../common/deployProjection.js';
import { createFunctionPrimitiveExecutorCatalog } from '../../common/functionPrimitive.js';
import { projectPostgresqlApplicationOutput } from '../../common/postgresqlApplicationOutput.js';
import {
	generatePostgresqlDdl,
	generateSchemaHistoryInit,
	IPostgresqlSchemaRelease,
	POSTGRESQL_INIT_FILE,
	PostgresqlProjectionError,
	PostgresqlProjectionStage,
	projectPostgresqlSchema,
	projectSchemaMigrationFiles,
	SCHEMA_HISTORY_DDL,
	SCHEMA_MIGRATIONS_MANIFEST_FILE,
} from '../../common/postgresqlProjection.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { createSchemaSnapshot, ISchemaRelease, prepareSchemaRelease, SchemaReleaseRecordMode, serializeSchemaSnapshot, sha256OfText } from '../../common/schemaRelease.js';
import { createTableRegistryEntry, ITableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';
import { projectWebProgramApplicationOutput, WEB_PROGRAM_API_SCHEMA_MIGRATION_FILE } from '../../common/webProgramProjection.js';

const NOW = '2026-12-16T00:00:00.000Z';
const TABLE = '00000000-0000-4000-8000-000000000601';
const NAME = '00000000-0000-4000-8000-000000000611';
const SCORE = '00000000-0000-4000-8000-000000000612';
const LEVEL = '00000000-0000-4000-8000-000000000614';
const release = (seq: number) => `00000000-0000-4000-8000-0000000007${String(seq).padStart(2, '0')}`;

/** v1: items.member (name, score); v2 (Safe only): member -> player, score -> points, Column Add level. */
function tables(v2: boolean): ITableRegistryEntry[] {
	const columns = [
		{ uuid: NAME, index: 0, name: 'name', kind: TableColumnKind.Text, not_null: true, writable: true, searchable: false },
		{ uuid: SCORE, index: 1, name: v2 ? 'points' : 'score', kind: TableColumnKind.Int, not_null: false, writable: true, searchable: true },
		...(v2 ? [{ uuid: LEVEL, index: 2, name: 'level', kind: TableColumnKind.Int, not_null: false, writable: true, searchable: false }] : []),
	];
	return [createTableRegistryEntry({ uuid: TABLE, index: 0, schema: LogicalNamespace.Items, name: v2 ? 'player' : 'member', columns, created_at: NOW })];
}

/** The releases a Project records: baseline at v1, then (optionally) the Safe release to v2 (as the Registry Service would). */
function releases(count: 1 | 2): ISchemaRelease[] {
	const recorded: ISchemaRelease[] = [];
	for (let seq = 1; seq <= count; seq++) {
		const result = prepareSchemaRelease(recorded.at(-1), createSchemaSnapshot(tables(seq === 2), []), { mode: SchemaReleaseRecordMode.Build }, { uuid: release(seq), createdAt: NOW });
		recorded.push(result.release);
	}
	return recorded;
}

function authoring(v2: boolean, recorded: readonly ISchemaRelease[] | undefined): IBuildAuthoringData {
	return {
		tables: tables(v2), enums: [], relations: [], functions: [], bindings: [], dependencies: [], renderers: [], rendererBindings: [], assets: [], rawData: [],
		workingDirectoryPaths: [], executorCatalog: createFunctionPrimitiveExecutorCatalog(), schemaReleases: recorded, latestSchemaRelease: recorded?.at(-1),
	};
}

const configuration = (deploy = false): Record<string, unknown> => ({
	build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT,
	runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
	seed_data: { include: false, raw_data: { tables: [], exclude_rows: [] } },
	include: { assets: [], functions: [], scripts: [], config: [] },
	output_path: 'build/out',
	...(deploy ? { deploy: { template_id: BUILTIN_DEPLOY_TEMPLATE_ID, host: 'linux' } } : {}),
});

function asOutputRelease(entry: ISchemaRelease): IPostgresqlSchemaRelease {
	return { seq: entry.seq, uuid: entry.uuid, snapshot: serializeSchemaSnapshot(entry.snapshot), snapshot_sha256: entry.snapshot_sha256, migration_sql: entry.migration_sql, migration_sha256: entry.migration_sha256 };
}

const content = (files: readonly { path: string; content?: string }[], path: string) => files.find(file => file.path === path)?.content;

suite('Primitive App Editor - Generated Migration Runner and Schema Version Check', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('001_init_postgresql.sql = the latest release schema + primitive_app.schema_history + the latest release baseline row (init)', () => {
		const recorded = releases(2);
		const { result } = projectPostgresqlApplicationOutput(authoring(true, recorded), configuration());
		const init = content(result.files, POSTGRESQL_INIT_FILE)!;
		assert.ok(init.startsWith(generatePostgresqlDdl(projectPostgresqlSchema(tables(true)))));
		assert.ok(init.includes(SCHEMA_HISTORY_DDL));
		const latest = recorded[1];
		assert.ok(init.includes(`VALUES (2, '${latest.uuid}', '${latest.snapshot_sha256}', '${latest.migration_sha256}', 'init');`));
		assert.strictEqual(init.match(/INSERT INTO "primitive_app"\."schema_history"/g)?.length, 1, 'only the latest release is the baseline row');
		assert.ok(SCHEMA_HISTORY_DDL.includes(`CHECK ("mode" IN ('init', 'migrate', 'adopt'))`));
	});

	test('api/Migrations/: manifest of every release in seq order, frozen <seq>.sql (seq >= 2) and canonical <seq>.snapshot.json matching their sha256', () => {
		const recorded = releases(2);
		const { result } = projectPostgresqlApplicationOutput(authoring(true, recorded), configuration());
		const manifest = JSON.parse(content(result.files, SCHEMA_MIGRATIONS_MANIFEST_FILE)!);
		assert.deepStrictEqual(manifest, recorded.map(entry => ({
			seq: entry.seq, uuid: entry.uuid, snapshot_sha256: entry.snapshot_sha256, snapshot_file: `${entry.seq}.snapshot.json`,
			migration_file: entry.seq === 1 ? null : `${entry.seq}.sql`, migration_sha256: entry.migration_sha256,
		})));
		assert.strictEqual(content(result.files, 'api/Migrations/2.sql'), recorded[1].migration_sql);
		assert.strictEqual(content(result.files, 'api/Migrations/1.sql'), undefined, 'the baseline has no Migration SQL');
		assert.strictEqual(sha256OfText(''), recorded[0].migration_sha256);
		for (const entry of recorded) {
			assert.strictEqual(sha256OfText(content(result.files, `api/Migrations/${entry.seq}.snapshot.json`)!), entry.snapshot_sha256);
		}
		assert.ok(recorded[1].migration_sql.includes('RENAME TO "player"') && recorded[1].migration_sql.includes('RENAME COLUMN "score" TO "points"'));
		// Deterministic: the same releases give byte-identical files; paths are sorted.
		const again = projectPostgresqlApplicationOutput(authoring(true, recorded), configuration()).result.files;
		assert.deepStrictEqual(again, result.files);
		assert.deepStrictEqual(result.files.map(file => file.path), [...result.files.map(file => file.path)].sort());
	});

	test('without a recorded release the Output has the Schema History table but no row (the Build command records the baseline first)', () => {
		const { result } = projectPostgresqlApplicationOutput(authoring(false, undefined), configuration());
		const init = content(result.files, POSTGRESQL_INIT_FILE)!;
		assert.ok(init.includes(SCHEMA_HISTORY_DDL) && !init.includes('INSERT INTO "primitive_app"'));
		assert.deepStrictEqual(JSON.parse(content(result.files, SCHEMA_MIGRATIONS_MANIFEST_FILE)!), []);
	});

	test('malformed release lists are rejected (non-contiguous seq, empty SQL after the baseline, a list not ending at the latest release)', () => {
		const recorded = releases(2).map(asOutputRelease);
		const stage = (run: () => unknown) => {
			try { run(); } catch (error) { return error instanceof PostgresqlProjectionError ? error.stage : String(error); }
			return 'accepted';
		};
		assert.strictEqual(stage(() => projectSchemaMigrationFiles([recorded[1]])), PostgresqlProjectionStage.SchemaHistory);
		assert.strictEqual(stage(() => generateSchemaHistoryInit([recorded[0], { ...recorded[1], migration_sql: '' }])), PostgresqlProjectionStage.SchemaHistory);
		assert.strictEqual(stage(() => projectSchemaMigrationFiles([{ ...recorded[0], snapshot_sha256: 'x' }])), PostgresqlProjectionStage.SchemaHistory);
		const full = releases(2);
		let thrown: unknown;
		try {
			projectPostgresqlApplicationOutput({ ...authoring(true, full), latestSchemaRelease: full[0] }, configuration());
		} catch (error) {
			thrown = error;
		}
		assert.ok(thrown instanceof BuildValidationError && thrown.stage === BuildValidationStage.SchemaRelease, String(thrown));
	});

	test('api/SchemaMigration.cs: migrate --plan / --apply / --adopt, advisory lock, release chain, catalog checks, Migration connection fallback', () => {
		const { result } = projectWebProgramApplicationOutput(authoring(true, releases(2)), configuration());
		const runner = content(result.files, WEB_PROGRAM_API_SCHEMA_MIGRATION_FILE)!;
		for (const fragment of [
			'"--plan"', '"--apply"', '"--adopt"', 'pg_advisory_xact_lock', 'GetConnectionString("Migration")', 'GetConnectionString("Application")',
			'SchemaHistoryState.Newer', 'SchemaHistoryState.Diverged', 'VerifyCatalogAsync(connection, transaction, manifest.Find(applied)!.Snapshot',
			'VerifyCatalogAsync(connection, transaction, latest.Snapshot', 'await transaction.CommitAsync();', 'SET TRANSACTION READ ONLY',
			'SHA256.HashData', 'Migrations', 'manifest.json', 'error.MessageText',
		]) {
			assert.ok(runner.includes(fragment), `SchemaMigration.cs has ${fragment}`);
		}
		// The --adopt DDL is the same text as 001's Schema History (C# verbatim literal).
		assert.ok(runner.includes(`public const string Ddl = @"${SCHEMA_HISTORY_DDL.replaceAll('"', '""')}";`));
		// Detail can carry row values: only MessageText is written.
		assert.ok(!runner.includes('.Detail'));
	});

	test('Application Migration Check: an optional Module member, run after the catalog check and before any Migration SQL by --plan / --apply only', () => {
		const { result } = projectWebProgramApplicationOutput(authoring(true, releases(2)), configuration());
		const module = content(result.files, 'api/ApplicationModule.cs')!;
		// A default implementation without a reason: Modules written before the member existed compile and never reject.
		assert.match(module, /Task<IReadOnlyList<string>> CheckMigrationAsync\(ApplicationMigrationContext context, CancellationToken cancellation\) =>\s+Task\.FromResult<IReadOnlyList<string>>\(Array\.Empty<string>\(\)\);/);
		assert.ok(module.includes('record ApplicationMigrationContext(NpgsqlConnection Connection, NpgsqlTransaction Transaction, IConfiguration Configuration, int AppliedSeq, int TargetSeq);'));

		const runner = content(result.files, WEB_PROGRAM_API_SCHEMA_MIGRATION_FILE)!;
		const body = (from: string, to: string) => runner.slice(runner.indexOf(from), runner.indexOf(to));
		const inOrder = (text: string, fragments: string[]) => {
			let at = -1;
			for (const fragment of fragments) {
				const next = text.indexOf(fragment, at + 1);
				assert.ok(next > at, `'${fragment}' follows in order`);
				at = next;
			}
		};
		const call = 'await CheckApplicationAsync(connection, transaction, configuration, applied, ';
		inOrder(body('static async Task<int> PlanAsync(', 'static async Task<int> ApplyAsync('), ['SET TRANSACTION READ ONLY', 'case SchemaHistoryState.Current:', 'VerifyCatalogAsync(', call, 'release.MigrationSql', 'if (conflicts.Count > 0)', 'return 1;', 'return 0;']);
		inOrder(body('static async Task<int> ApplyAsync(', 'static async Task<int> AdoptAsync('), ['LockAsync(', 'case SchemaHistoryState.Current:', 'VerifyCatalogAsync(', call, 'if (conflicts.Count > 0)', 'throw new SchemaMigrationException(', 'Execute(connection, transaction, release.MigrationSql)', 'CommitAsync()']);
		assert.strictEqual(runner.split(call).length - 1, 2, 'only --plan and --apply call it');
		inOrder(body('static async Task<IReadOnlyList<string>> CheckApplicationAsync(', 'static string Describe('), ['ApplicationModules.Discover(', '$"SAVEPOINT {Savepoint}"', '"SET TRANSACTION READ ONLY"', 'module.CheckMigrationAsync(', '$"ROLLBACK TO SAVEPOINT {Savepoint}"']);
		assert.ok(!content(result.files, 'api/Program.cs')!.includes('CheckMigrationAsync'), 'the API start does not call it');
	});

	test('Program.cs: migrate runs before the server is built; the Schema Version Check refuses the start before anything reads PostgreSQL', () => {
		const { result } = projectWebProgramApplicationOutput(authoring(true, releases(2)), configuration());
		const program = content(result.files, 'api/Program.cs')!;
		const migrate = program.indexOf('if (args.Length > 0 && args[0] == "migrate")');
		const builder = program.indexOf('var builder = WebApplication.CreateBuilder(args);');
		const assetCheck = program.indexOf('app.Services.GetRequiredService<IAssetResolver>();');
		const versionCheck = program.indexOf('SchemaVersionCheck.RunAsync(');
		const firstEndpoint = program.indexOf('app.MapGet(');
		assert.ok(migrate >= 0 && migrate < builder);
		assert.ok(assetCheck >= 0 && assetCheck < versionCheck && versionCheck < firstEndpoint);
		assert.ok(program.slice(versionCheck, firstEndpoint).includes('Environment.ExitCode = 1;'));
		const csproj = content(result.files, 'api/PrimitiveApplication.Api.csproj')!;
		assert.ok(csproj.includes('<Content Include="Migrations/**" CopyToOutputDirectory="PreserveNewest" CopyToPublishDirectory="PreserveNewest" />'));
	});

	test('the Deploy Scaffold is unchanged: Migration runs through the existing ENTRYPOINT; only 001 / 002 are init scripts', () => {
		const { result, scaffold } = projectDeployScaffold(authoring(true, releases(2)), configuration(true), createDeployTemplateRegistry(), []);
		const dockerfile = scaffold.files.find(file => file.path === 'api/Dockerfile')!.content;
		assert.ok(dockerfile.includes('COPY api/ api/') && dockerfile.includes('ENTRYPOINT ["dotnet", "PrimitiveApplication.Api.dll"]'));
		const compose = scaffold.files.find(file => file.path === 'compose.yml')!.content;
		assert.ok(compose.includes('/docker-entrypoint-initdb.d/001_init_postgresql.sql') && !compose.includes('Migrations') && !compose.includes('migrate'));
		assert.ok(result.postgresql.files.some(file => file.path === 'api/Migrations/2.sql'));
	});

	test('Build re-plans after the record: the written plan carries a release appended by this Build (planWithSchemaReleases)', () => {
		const before = releases(1);
		const model = new BuildExportConfigurationModel(authoring(true, before), createDeployTemplateRegistry(), undefined, { templateId: BUILTIN_DEPLOY_TEMPLATE_ID, host: DeployHost.Linux });
		const preview = model.preview();
		assert.ok(preview.valid, preview.report.diagnostics.join('\n'));
		// The plan paths are under the Selection's output_path.
		const file = (plan: readonly IBuildExportPlanFile[], path: string) => plan.find(entry => entry.path.endsWith(`/${path}`)) as { content?: string } | undefined;
		assert.strictEqual(JSON.parse(file(preview.plan, 'api/Migrations/manifest.json')!.content!).length, 1);
		assert.strictEqual(file(preview.plan, 'api/Migrations/2.sql'), undefined);
		// The Build command records the Safe-only release 2, then the plan is derived again from the recorded releases.
		const after = releases(2);
		const plan = model.planWithSchemaReleases(after);
		assert.strictEqual(JSON.parse(file(plan, 'api/Migrations/manifest.json')!.content!).length, 2);
		assert.strictEqual(file(plan, 'api/Migrations/2.sql')!.content, after[1].migration_sql);
		assert.ok(file(plan, POSTGRESQL_INIT_FILE)!.content!.includes(`VALUES (2, '${after[1].uuid}'`));
		// A list that no longer validates is refused (nothing written).
		assert.throws(() => model.planWithSchemaReleases([after[1]]));
	});
});
