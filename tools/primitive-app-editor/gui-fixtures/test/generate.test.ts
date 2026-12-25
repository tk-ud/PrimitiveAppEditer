/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - GUI Verification Fixture Generator tests (tooling.gui-fixtures)
 *  Specification SSOT: docs/primitive-app-editor/GUI Debug Tool.md (17. Verification Fixture)
 *  Run (repo root): node --experimental-strip-types --test tools/primitive-app-editor/gui-fixtures/test/generate.test.ts
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { buildDirectory, compileGenerator, repositoryRoot, typescriptCompiler, typescriptCompilerCommand } from '../compile.ts';

let generator: any;
let work: string;

before(async () => {
	generator = await import(pathToFileURL(compileGenerator()).href);
	work = mkdtempSync(join(tmpdir(), 'pae-gui-fixtures-'));
});

after(() => {
	rmSync(work, { recursive: true, force: true });
});

let counter = 0;
const fresh = (name: string) => join(work, `${name}-${counter++}`);
const silent = { log: () => { }, error: () => { } };

async function generate(fixture: string, options: { profile?: string; profileKind?: string } = {}) {
	const directory = fresh(fixture);
	const profile = options.profile ? fresh(`profile-${options.profile}`) : undefined;
	const argv = [fixture, directory, ...(profile ? ['--profile', profile] : []), ...(options.profileKind ? ['--profile-kind', options.profileKind] : [])];
	const code = await generator.main(argv, silent.log, silent.error);
	assert.equal(code, 0, `generate ${argv.join(' ')}`);
	return { directory, profile, inspection: await generator.inspectFixture(directory, profile) };
}

/** The compiled App Editor module `common/<name>.js` of the generator build (the same Services the Workbench uses). */
async function appEditorModule(path: string): Promise<any> {
	return import(pathToFileURL(join(buildDirectory, 'src', 'vs', 'workbench', 'contrib', 'primitiveAppEditor', ...path.split('/'))).href);
}

/**
 * Runs the existing Registry JSON Import (`importRegistryJson` through `RegistryService`) on a copy of a generated
 * Working Directory, as the Workbench Command does: the outcome and the Registry names afterwards.
 */
async function importIntoCopy(directory: string, file: string) {
	const copy = fresh('import-copy');
	cpSync(directory, copy, { recursive: true });
	const [{ FileService }, { DiskFileSystemProvider }, { NullLogService }, { URI }] = await Promise.all([
		import(pathToFileURL(join(buildDirectory, 'src', 'vs', 'platform', 'files', 'common', 'fileService.js')).href),
		import(pathToFileURL(join(buildDirectory, 'src', 'vs', 'platform', 'files', 'node', 'diskFileSystemProvider.js')).href),
		import(pathToFileURL(join(buildDirectory, 'src', 'vs', 'platform', 'log', 'common', 'log.js')).href),
		import(pathToFileURL(join(buildDirectory, 'src', 'vs', 'base', 'common', 'uri.js')).href),
	]);
	const { openProjectDirectory } = await appEditorModule('common/projectDirectory.js');
	const { ProjectSqliteStorage, listPhysicalTables } = await appEditorModule('common/projectSqlite.js');
	const { ProjectSqliteDatabaseFactory } = await appEditorModule('node/projectSqliteDatabase.js');
	const { EditorDdlMigrator } = await appEditorModule('common/editorDdl.js');
	const { editorDdlResources } = await appEditorModule('common/editorDdlResources.js');
	const { RegistryService } = await appEditorModule('common/registryService.js');
	const { importRegistryJson, RegistryJsonImportError } = await appEditorModule('common/registryJsonImport.js');
	const { readTableRegistry } = await appEditorModule('common/tableRegistry.js');
	const { readEnumRegistry } = await appEditorModule('common/enumRegistry.js');
	const { readRelationRegistry } = await appEditorModule('common/relationRegistry.js');
	const logService = new NullLogService();
	const fileService = new FileService(logService);
	fileService.registerProvider('file', new DiskFileSystemProvider(logService));
	const storage = new ProjectSqliteStorage(new ProjectSqliteDatabaseFactory());
	const migrator = new EditorDdlMigrator(storage, editorDdlResources);
	const done = async () => { };
	try {
		const opened = await openProjectDirectory(fileService, URI.file(copy), {
			createStorage: (context: unknown) => storage.createStorage(context),
			openStorage: (context: unknown) => storage.openStorage(context),
			editorDdlScan: (context: unknown) => migrator.editorDdlScan(context),
			schemaVersionResolve: (context: unknown) => migrator.schemaVersionResolve(context),
			migrationApply: (context: unknown) => migrator.migrationApply(context),
			registryLoad: done, functionScan: done, assetScan: done,
		});
		assert.equal(opened.status, 'ready');
		const database = storage.database;
		let reasons: { position: string; message: string }[] | undefined;
		try {
			await importRegistryJson(new RegistryService(database), readFileSync(join(copy, ...file.split('/')), 'utf8'));
		} catch (error) {
			assert.ok(error instanceof RegistryJsonImportError, String(error));
			reasons = [...(error as { reasons: { position: string; message: string }[] }).reasons];
		}
		const tables = await readTableRegistry(database);
		return {
			reasons,
			tables: tables.map((t: { uuid: string; name: string; columns: { uuid: string; name: string; kind: string; enum?: string | null }[] }) => [t.uuid, t.name, t.columns.map(c => [c.uuid, c.name, c.kind, c.enum ?? null])]),
			enums: (await readEnumRegistry(database)).map((e: { uuid: string; name: string; values: { value: string }[] }) => [e.uuid, e.name, e.values.map(v => v.value)]),
			relations: (await readRelationRegistry(database)).map((r: { uuid: string; name: string; main_table: string }) => [r.uuid, r.name, r.main_table]),
			physical: (await listPhysicalTables(database)).filter((name: string) => name.startsWith('items__')),
		};
	} finally {
		await storage.close();
	}
}

const PLAYER = '00000000-0000-4000-8000-000000000200';
const TEAM = '00000000-0000-4000-8000-000000000100';
const B1 = '00000000-0000-4000-8000-000000000600';
const B2 = '00000000-0000-4000-8000-000000000601';
const B3 = '00000000-0000-4000-8000-000000000602';

describe('gui-fixtures: fixtures', () => {

	test('empty-project / project-open: openProjectDirectory initialized Editor DDL only, re-open is Ready (Open mode)', async () => {
		for (const fixture of ['empty-project', 'project-open']) {
			const { directory, inspection } = await generate(fixture);
			assert.equal(inspection.openMode, 'open');
			assert.equal(inspection.manifest.fixture, fixture);
			assert.equal(inspection.manifest.generator, 'tooling.gui-fixtures');
			assert.deepEqual([inspection.tables, inspection.enums, inspection.relations, inspection.functions, inspection.bindings, inspection.renderers, inspection.assets, inspection.programs], [[], [], [], [], [], [], [], []]);
			assert.deepEqual(inspection.executionPlan, { ok: true, order: [] });
			assert.deepEqual(readdirSync(directory).sort(), ['assets', 'build', 'config', 'fixture.manifest.json', 'functions', 'project.sqlite', 'scripts']);
		}
	});

	test('registry-duplicate-name: two tables displayed as Enemy with different columns, one row each', async () => {
		const { inspection } = await generate('registry-duplicate-name');
		assert.deepEqual(inspection.tables.map((t: { label: string }) => t.label), ['Enemy', 'Enemy']);
		assert.notEqual(inspection.tables[0].uuid, inspection.tables[1].uuid);
		const [a, b] = inspection.tables;
		assert.notDeepEqual(a.columns, b.columns);
		assert.deepEqual([a.rows.length, b.rows.length], [1, 1]);
		assert.deepEqual(Object.keys(inspection.manifest.tables), ['Enemy#1', 'Enemy#2']);
		assert.equal(inspection.manifest.tables['Enemy#1'].rows[0], a.rows[0].uuid);
	});

	test('seeded-project: tables / enum / relation / raw data / Linear / B1+B2 with saved dependency / Gauge / files', async () => {
		const { directory, inspection } = await generate('seeded-project');
		const player = inspection.tables.find((t: { uuid: string }) => t.uuid === PLAYER);
		const team = inspection.tables.find((t: { uuid: string }) => t.uuid === TEAM);
		assert.deepEqual(player.columns.map((c: { kind: string }) => c.kind), ['text', 'int', 'double', 'bool', 'date', 'timestamp', 'json', 'enum', 'uuid', 'text']);
		assert.deepEqual(player.columns.filter((c: { writable: boolean }) => !c.writable).map((c: { name: string }) => c.name), ['serial']);
		assert.equal(player.rows.length, 3);
		assert.equal(team.rows.length, 2);
		assert.deepEqual(team.columns.map((c: { kind: string }) => c.kind), ['text', 'uuid']);
		assert.deepEqual(inspection.enums.map((e: { name: string; values: string[] }) => [e.name, e.values]), [['job', ['warrior', 'mage']]]);
		assert.deepEqual(inspection.relations, [inspection.manifest.relations['player->team']]);
		// every player.team value is a team.id (the relation joins)
		const teamIds = new Set(team.rows.map((r: { values: Record<string, unknown> }) => r.values[inspection.manifest.tables.team.columns.id]));
		assert.ok(player.rows.every((r: { values: Record<string, unknown> }) => teamIds.has(r.values[inspection.manifest.tables.player.columns.team])));
		assert.deepEqual(inspection.functions, ['Linear:00000000-0000-4000-8000-000000000500']);
		assert.deepEqual(inspection.bindings, [B1, B2]);
		assert.deepEqual(inspection.dependencies, [`${B1}->${B2}.x`]);
		assert.deepEqual(inspection.executionPlan, { ok: true, order: [B1, B2] }, 'Load / Build / Preview normal case');
		// execution.contexts is explicit on every binding (App Editer.md §19 Execution Context; GUI Debug Tool.md §17).
		assert.deepEqual(inspection.bindingContexts, { [B1]: ['backend'], [B2]: ['backend'] });
		assert.deepEqual(inspection.manifest.function_binding_contexts, { B1: ['backend'], B2: ['backend'] });
		assert.deepEqual(inspection.renderers, ['Gauge:00000000-0000-4000-8000-000000000800']);
		assert.deepEqual(inspection.rendererBindings, [inspection.manifest.renderer_bindings['Gauge.value<-player.fatigue']]);
		assert.deepEqual(inspection.assets, ['image:assets/image/goblin.png']);
		assert.deepEqual(inspection.programs, ['linear.ts', 'player.ts']);
		for (const file of ['assets/image/goblin.png', 'functions/linear.ts', 'functions/player.ts', 'scripts/setup.ts', 'config/app.json']) {
			assert.ok(existsSync(join(directory, file)), file);
		}
		assert.deepEqual(inspection.manifest.files, ['assets/image/goblin.png', 'functions/linear.ts', 'functions/player.ts', 'scripts/setup.ts', 'config/app.json']);
	});

	test('seeded-project passes the existing Build Validation with the built-in Deploy Template (Load / Build / Preview normal case)', async () => {
		const { inspection } = await generate('seeded-project');
		assert.deepEqual(inspection.buildValidation, { valid: true, diagnostics: [] });
	});

	test('seeded-project without functions/linear.ts still passes Build Validation (Core Primitive Linear resolves from the Primitive Library, App Editer.md §31)', async () => {
		const { directory } = await generate('seeded-project');
		rmSync(join(directory, 'functions', 'linear.ts'));
		const inspection = await generator.inspectFixture(directory);
		assert.deepEqual(inspection.buildValidation, { valid: true, diagnostics: [] });
	});

	test('functions/linear.ts is a TypeScript Program of executor Linear (y = ax + b)', async () => {
		const { directory } = await generate('seeded-project');
		const program = await import(pathToFileURL(join(directory, 'functions', 'linear.ts')).href);
		assert.equal(program.evaluate(2, 3, 1), 7);
		assert.equal(program.evaluate(2, 3, 1, true), 5);
	});

	test('seeded-project-pending-dependency: seeded-project + B3 without function_dependency -> Load / Build reject', async () => {
		const { inspection } = await generate('seeded-project-pending-dependency');
		assert.deepEqual(inspection.bindings, [B1, B2, B3]);
		assert.deepEqual(inspection.bindingContexts, { [B1]: ['backend'], [B2]: ['backend'], [B3]: ['backend'] });
		assert.deepEqual(inspection.manifest.function_binding_contexts, { B1: ['backend'], B2: ['backend'], B3: ['backend'] });
		assert.deepEqual(inspection.dependencies, [`${B1}->${B2}.x`]);
		assert.equal(inspection.executionPlan.ok, false);
		assert.match(inspection.executionPlan.error, /without a function_dependency/);
		// The Program exists, so Build rejects at the Dependency stage (not at Function Executor Validate).
		assert.equal(inspection.buildValidation.valid, false);
		assert.equal(inspection.buildValidation.stage, 'Dependency Validate');
	});

	test('seeded-project-b: one table whose name and row count differ from seeded-project', async () => {
		const { inspection } = await generate('seeded-project-b');
		assert.equal(inspection.tables.length, 1);
		const [table] = inspection.tables;
		assert.ok(!['player', 'team'].includes(table.name));
		assert.ok(![3, 2].includes(table.rows.length));
	});

	test('declared-function-project: item (1 row) + Declaration functions/linear.function.json + non-Declaration functions/notes.ts, function_registry empty', async () => {
		const { directory, inspection } = await generate('declared-function-project');
		assert.deepEqual(inspection.tables.map((t: { name: string; columns: { name: string; kind: string }[]; rows: unknown[] }) => [t.name, t.columns.map(c => `${c.name}:${c.kind}`), t.rows.length]), [['item', ['name:text'], 1]]);
		assert.deepEqual(inspection.manifest.tables.item.rows, [inspection.tables[0].rows[0].uuid]);
		// The generator never registers a Function; the (non-registering) re-open keeps function_registry empty.
		assert.deepEqual([inspection.functions, inspection.bindings, inspection.relations, inspection.enums], [[], [], [], []]);
		assert.deepEqual(inspection.manifest.functions, {});
		assert.deepEqual(inspection.programs, ['linear.function.json', 'notes.ts']);
		// The Function Scan (Declaration Parse + Executor Resolve) accepts exactly the Declaration, not notes.ts.
		assert.deepEqual(inspection.declarations, ['functions/linear.function.json:linear:Linear']);
		assert.deepEqual(inspection.manifest.files, ['functions/linear.function.json', 'functions/notes.ts']);
		assert.equal(readFileSync(join(directory, 'functions', 'linear.function.json'), 'utf8'), generator.linearDeclarationDocument());
		assert.ok(!existsSync(join(directory, 'functions', 'linear.ts')));

		// Opened as the Workbench does (Function Scan registration), the Declaration is registered; notes.ts is not.
		const registered = await generator.inspectFixture(directory, undefined, { registerDeclarations: true });
		assert.deepEqual(registered.functions, ['Linear:linear:functions/linear.function.json']);
	});

	test('uuid-relation-project: account / member / verification, enum role, Relation account_ref on the account Row Identity', async () => {
		const { inspection } = await generate('uuid-relation-project');
		const table = (name: string) => inspection.tables.find((t: { name: string }) => t.name === name);
		const kinds = (name: string) => table(name).columns.map((c: { name: string; kind: string }) => `${c.name}:${c.kind}`);
		assert.deepEqual(inspection.tables.map((t: { name: string }) => t.name).sort(), ['account', 'member', 'verification']);
		assert.deepEqual(kinds('account'), ['name:text', 'code:text']);
		assert.deepEqual(kinds('member'), ['user:uuid']);
		assert.deepEqual(kinds('verification'), ['target:uuid']);
		assert.deepEqual([table('account').rows.length, table('member').rows.length, table('verification').rows.length], [2, 1, 1]);
		assert.deepEqual(inspection.enums.map((e: { name: string; values: string[] }) => [e.name, e.values]), [['role', ['admin', 'normal']]]);

		// manifest: the Row Identity of every account row (GUI Map inputs are transcribed from it).
		const accountRows = inspection.manifest.tables.account.rows;
		assert.deepEqual([...accountRows].sort(), table('account').rows.map((r: { uuid: string }) => r.uuid));
		assert.equal(accountRows.length, 2);
		// member.user references account Row 1 by its Row Identity; verification.target is empty (no Relation).
		const member = inspection.manifest.tables.member;
		assert.equal(table('member').rows[0].values[member.columns.user], accountRows[0]);
		const verification = inspection.manifest.tables.verification;
		assert.equal(table('verification').rows[0].values[verification.columns.target] ?? null, null);

		// Relation account_ref (label 'Account Ref'): main member.user = account Row Identity; nothing on verification.
		assert.deepEqual(inspection.relations, [inspection.manifest.relations.account_ref]);
		assert.deepEqual(inspection.relationDetails, [{
			uuid: inspection.manifest.relations.account_ref, name: 'account_ref', label: 'Account Ref', main_table: inspection.manifest.tables.member.uuid,
			relations: [{ join_table: inspection.manifest.tables.account.uuid, main_column: { column_uuid: member.columns.user }, join_column: { row_identity: true } }],
		}]);
	});

	test('dependency-declaration-project: item (1 row) + config/application.dependencies.json (1 NuGet / 1 npm, exact), integrated by the Build Validation', async () => {
		const { directory, inspection } = await generate('dependency-declaration-project');
		assert.deepEqual(inspection.tables.map((t: { name: string; columns: { name: string; kind: string }[]; rows: unknown[] }) => [t.name, t.columns.map(c => `${c.name}:${c.kind}`), t.rows.length]), [['item', ['name:text'], 1]]);
		assert.deepEqual(inspection.manifest.tables.item.rows, [inspection.tables[0].rows[0].uuid]);
		assert.deepEqual([inspection.functions, inspection.bindings, inspection.relations, inspection.enums, inspection.renderers], [[], [], [], [], []]);
		assert.deepEqual(inspection.manifest.files, ['config/application.dependencies.json']);
		const text = readFileSync(join(directory, 'config', 'application.dependencies.json'), 'utf8');
		assert.equal(text, generator.applicationDependencyDeclarationDocument());
		const declaration = JSON.parse(text);
		assert.deepEqual(Object.keys(declaration).sort(), ['npm', 'nuget']);
		assert.deepEqual(Object.keys(declaration.npm), ['dependencies']);
		const versions = [...Object.values(declaration.nuget), ...Object.values(declaration.npm.dependencies)] as string[];
		assert.equal(Object.keys(declaration.nuget).length, 1);
		assert.equal(Object.keys(declaration.npm.dependencies).length, 1);
		for (const version of versions) {
			assert.match(version, /^\d+\.\d+\.\d+$/);
		}
		// The existing Build Validation (built-in Template, include.config selects the declaration) accepts and integrates it.
		assert.deepEqual([inspection.buildValidation.valid, inspection.buildValidation.diagnostics], [true, []]);
		const dependencies = inspection.buildDependencies;
		assert.equal(dependencies.declarationNotSelected, false);
		assert.deepEqual(dependencies.entries.filter((entry: string) => entry.startsWith('declared:')), [
			'declared:nuget:PrimitiveAppEditor.Fixture.Declared@1.0.0',
			'declared:npm.dependencies:primitive-app-editor-fixture-declared@1.0.0',
		]);
		// Not a generated dependency name (the validator would reject it; the declared names stay distinct).
		const generated = dependencies.entries.filter((entry: string) => entry.startsWith('generated:')).map((entry: string) => entry.split(':')[2].split('@')[0].toLowerCase());
		assert.ok(generated.length > 0);
		for (const name of ['primitiveappeditor.fixture.declared', 'primitive-app-editor-fixture-declared']) {
			assert.ok(!generated.includes(name), name);
		}
	});

	test('existing fixtures are unchanged: no application dependency declaration outside dependency-declaration-project', async () => {
		for (const fixture of generator.fixtureNames.filter((name: string) => name !== 'dependency-declaration-project')) {
			const { directory, inspection } = await generate(fixture);
			assert.ok(!existsSync(join(directory, 'config', 'application.dependencies.json')), fixture);
			assert.ok(!inspection.buildDependencies?.entries.some((entry: string) => entry.startsWith('declared:')), fixture);
		}
	});

	test('registry-import-project: empty Registry + config/registry-import.json (enum / 2 tables / relation, fixed uuids) and config/registry-import-invalid.json', async () => {
		const { directory, inspection } = await generate('registry-import-project');
		// The fixture never imports: the Registry stays empty (empty-project + files).
		assert.deepEqual([inspection.tables, inspection.enums, inspection.relations, inspection.functions, inspection.bindings, inspection.renderers], [[], [], [], [], [], []]);
		assert.deepEqual([inspection.manifest.tables, inspection.manifest.enums, inspection.manifest.relations], [{}, {}, {}]);
		assert.deepEqual(inspection.manifest.files, ['config/registry-import.json', 'config/registry-import-invalid.json']);
		const valid = readFileSync(join(directory, 'config', 'registry-import.json'), 'utf8');
		assert.equal(valid, generator.registryImportDocumentText());
		const document = JSON.parse(valid);
		assert.deepEqual([document.format, document.version], ['primitive-app-editor.registry', 1]);
		assert.deepEqual(document.enum_registry.map((e: { name: string; values: { value: string }[] }) => [e.name, e.values.map(v => v.value)]), [['priority', ['low', 'high']]]);
		assert.deepEqual(document.table_registry.map((t: { name: string; schema: string; columns: { name: string; kind: string }[] }) => [t.schema, t.name, t.columns.map(c => `${c.name}:${c.kind}`)]), [
			['items', 'task', ['title:text', 'priority:enum', 'owner:uuid']],
			['items', 'owner', ['name:text']],
		]);
		const U = generator.REGISTRY_IMPORT_UUIDS;
		assert.equal(document.table_registry[0].columns[1].enum, U.priority);
		assert.deepEqual(document.relation_registry, [{
			uuid: U.taskOwnerRelation, name: 'task_owner', label: 'Task Owner', main_table: U.task,
			relations: [{ join_table: U.owner, main_column: { column_uuid: U.taskOwner }, join_column: { row_identity: true }, relation_type: 'inner' }],
		}]);
		// Every referenced entry / column has a fixed uuid.
		for (const uuid of [U.priority, U.task, U.owner, U.taskOwner]) {
			assert.match(uuid, /^00000000-0000-4000-8000-000000000f[0-9a-f]{2}$/);
		}
		const invalid = JSON.parse(readFileSync(join(directory, 'config', 'registry-import-invalid.json'), 'utf8'));
		assert.equal(readFileSync(join(directory, 'config', 'registry-import-invalid.json'), 'utf8'), generator.registryImportInvalidDocumentText());
		assert.equal(invalid.enum_registry.length, 1);
		assert.equal(invalid.table_registry[0].columns[1].name, 'Bad Name');
		assert.equal(invalid.relation_registry, undefined);
	});

	test('registry-import-project: the existing Registry JSON Import registers the valid file and rejects the invalid one at table_registry[0].columns[1] without a partial registration', async () => {
		const { directory } = await generate('registry-import-project');
		const U = generator.REGISTRY_IMPORT_UUIDS;
		const imported = await importIntoCopy(directory, 'config/registry-import.json');
		assert.equal(imported.reasons, undefined);
		assert.deepEqual(imported.enums, [[U.priority, 'priority', ['low', 'high']]]);
		assert.deepEqual(imported.tables, [
			[U.task, 'task', [[U.taskTitle, 'title', 'text', null], [U.taskPriority, 'priority', 'enum', U.priority], [U.taskOwner, 'owner', 'uuid', null]]],
			[U.owner, 'owner', [[U.ownerName, 'name', 'text', null]]],
		]);
		assert.deepEqual(imported.relations, [[U.taskOwnerRelation, 'task_owner', U.task]]);
		assert.deepEqual(imported.physical.sort(), ['items__owner', 'items__task']);

		const rejected = await importIntoCopy(directory, 'config/registry-import-invalid.json');
		assert.equal(rejected.reasons?.length, 1);
		assert.equal(rejected.reasons![0].position, 'table_registry[0].columns[1]');
		assert.doesNotMatch(rejected.reasons![0].message, /[0-9a-f]{8}-[0-9a-f]{4}-/i);
		assert.deepEqual([rejected.tables, rejected.enums, rejected.relations, rejected.physical], [[], [], [], []]);
	});

	test('existing fixtures are unchanged: no Registry JSON Import file outside registry-import-project', async () => {
		for (const fixture of generator.fixtureNames.filter((name: string) => name !== 'registry-import-project')) {
			const { directory, inspection } = await generate(fixture);
			for (const file of ['registry-import.json', 'registry-import-invalid.json']) {
				assert.ok(!existsSync(join(directory, 'config', file)), `${fixture}: ${file}`);
			}
			assert.ok(!inspection.manifest.files.some((file: string) => file.startsWith('config/registry-import')), fixture);
		}
	});

	test('runtime-readonly-column-project: enum ticket_status + table ticket (status / opened_on not_null, writable=false), no Raw Data Row', async () => {
		const { inspection } = await generate('runtime-readonly-column-project');
		const ticketStatus = '00000000-0000-4000-8000-000000001000';
		const ticket = '00000000-0000-4000-8000-000000001010';
		assert.deepEqual(inspection.enums, [{ uuid: ticketStatus, name: 'ticket_status', values: ['open', 'closed'] }]);
		assert.deepEqual(inspection.tables, [{
			uuid: ticket, name: 'ticket', label: 'Ticket',
			columns: [
				{ name: 'title', label: 'Title', kind: 'text', enum: null, not_null: true, writable: true },
				{ name: 'status', label: 'Status', kind: 'enum', enum: ticketStatus, not_null: true, writable: false },
				{ name: 'opened_on', label: 'Opened On', kind: 'date', enum: null, not_null: true, writable: false },
			],
			rows: [],
		}]);
		assert.deepEqual([inspection.relations, inspection.functions, inspection.bindings, inspection.renderers, inspection.assets, inspection.programs], [[], [], [], [], [], []]);

		// manifest: the fixed UUIDs GUI Map inputs are transcribed from.
		assert.deepEqual(inspection.manifest.enums, { ticket_status: { uuid: ticketStatus, values: ['open', 'closed'] } });
		assert.deepEqual(inspection.manifest.tables, {
			ticket: {
				uuid: ticket, name: 'ticket', label: 'Ticket', rows: [],
				columns: { title: '00000000-0000-4000-8000-000000001011', status: '00000000-0000-4000-8000-000000001012', opened_on: '00000000-0000-4000-8000-000000001013' },
			},
		});
		assert.deepEqual(inspection.manifest.files, []);
	});

	test('existing fixtures are unchanged: no ticket table / ticket_status enum outside runtime-readonly-column-project', async () => {
		for (const fixture of generator.fixtureNames.filter((name: string) => name !== 'runtime-readonly-column-project')) {
			const { inspection } = await generate(fixture);
			assert.ok(!inspection.tables.some((t: { name: string }) => t.name === 'ticket'), fixture);
			assert.ok(!inspection.enums.some((e: { name: string }) => e.name === 'ticket_status'), fixture);
		}
	});

	const EMPLOYEE = '00000000-0000-4000-8000-000000001100';
	const EMPLOYEE_ROW = '00000000-0000-4000-8000-000000001110';
	const employeeColumns = { name: '00000000-0000-4000-8000-000000001101', kana: '00000000-0000-4000-8000-000000001102', score: '00000000-0000-4000-8000-000000001103', active: '00000000-0000-4000-8000-000000001104' };
	const employeeTable = {
		uuid: EMPLOYEE, name: 'employee', label: 'Employee',
		columns: [
			{ name: 'name', label: 'Name', kind: 'text', enum: null, not_null: true, writable: true },
			{ name: 'kana', label: 'Kana', kind: 'text', enum: null, not_null: false, writable: true },
			{ name: 'score', label: 'Score', kind: 'double', enum: null, not_null: false, writable: true },
			{ name: 'active', label: 'Active', kind: 'bool', enum: null, not_null: false, writable: true },
		],
		rows: [{ uuid: EMPLOYEE_ROW, values: { [employeeColumns.name]: 'Alice', [employeeColumns.kana]: null, [employeeColumns.score]: null, [employeeColumns.active]: null } }],
	};
	const employeeManifest = { employee: { uuid: EMPLOYEE, name: 'employee', label: 'Employee', columns: employeeColumns, rows: [EMPLOYEE_ROW] } };
	const setBinding = (uuid: string, name: string, column: string, value: unknown, merge: string) => ({
		uuid, function: `Set:${name}`, kind: 'tick',
		inputs: { value: { source: 'constant', value } },
		target: { address: { table_uuid: EMPLOYEE, row_uuid: EMPLOYEE_ROW, column_uuid: column }, merge: { kind: merge } },
	});
	const SET_KANA = '00000000-0000-4000-8000-000000001130';
	const SET_SCORE = '00000000-0000-4000-8000-000000001131';
	const SET_ACTIVE = '00000000-0000-4000-8000-000000001132';

	test('null-target-overwrite-project: employee row with null kana / score / active, three Set bindings overwrite them; a Preview Step commits, Raw Data unchanged', async () => {
		const { directory, inspection } = await generate('null-target-overwrite-project');
		assert.deepEqual(inspection.tables, [employeeTable]);
		assert.deepEqual(inspection.bindingDetails, [
			setBinding(SET_KANA, 'Set Kana', employeeColumns.kana, 'Seed Employee', 'overwrite'),
			setBinding(SET_SCORE, 'Set Score', employeeColumns.score, 2.5, 'overwrite'),
			setBinding(SET_ACTIVE, 'Set Active', employeeColumns.active, true, 'overwrite'),
		]);
		assert.deepEqual(inspection.bindingContexts, { [SET_KANA]: ['backend'], [SET_SCORE]: ['backend'], [SET_ACTIVE]: ['backend'] });
		assert.deepEqual(inspection.manifest.tables, employeeManifest);
		assert.deepEqual(inspection.manifest.functions, { 'Set Kana': '00000000-0000-4000-8000-000000001120', 'Set Score': '00000000-0000-4000-8000-000000001121', 'Set Active': '00000000-0000-4000-8000-000000001122' });
		assert.deepEqual(inspection.manifest.function_bindings, { 'Set Kana->employee.kana': SET_KANA, 'Set Score->employee.score': SET_SCORE, 'Set Active->employee.active': SET_ACTIVE });
		assert.deepEqual([inspection.enums, inspection.relations, inspection.dependencies, inspection.renderers, inspection.assets, inspection.programs, inspection.manifest.files], [[], [], [], [], [], [], []]);
		assert.deepEqual(inspection.buildValidation, { valid: true, diagnostics: [] });

		const target = (column: string) => `${EMPLOYEE}/${EMPLOYEE_ROW}/${column}`;
		assert.deepEqual(await generator.previewFixtureStep(directory), {
			ok: true, targets: { [target(employeeColumns.kana)]: 'Seed Employee', [target(employeeColumns.score)]: 2.5, [target(employeeColumns.active)]: true },
		});
		assert.deepEqual((await generator.inspectFixture(directory)).tables, [employeeTable]);
	});

	test('null-target-overlay-project: the same table / row, one Set Score binding with overlay; a Preview Step is rejected naming the column UUID', async () => {
		const { directory, inspection } = await generate('null-target-overlay-project');
		assert.deepEqual(inspection.tables, [employeeTable]);
		assert.deepEqual(inspection.bindingDetails, [setBinding(SET_SCORE, 'Set Score', employeeColumns.score, 2.5, 'overlay')]);
		assert.deepEqual(inspection.bindingContexts, { [SET_SCORE]: ['backend'] });
		assert.deepEqual(inspection.manifest.tables, employeeManifest);
		assert.deepEqual(inspection.manifest.functions, { 'Set Score': '00000000-0000-4000-8000-000000001121' });
		assert.deepEqual(inspection.manifest.function_bindings, { 'Set Score->employee.score': SET_SCORE });

		const step = await generator.previewFixtureStep(directory);
		assert.equal(step.ok, false);
		assert.match(step.error, new RegExp(`${employeeColumns.score}.*base`));
	});

	test('required-bool-project: table task (title text / done bool, both not_null), no Raw Data Row', async () => {
		const { inspection } = await generate('required-bool-project');
		const task = '00000000-0000-4000-8000-000000001200';
		assert.deepEqual(inspection.tables, [{
			uuid: task, name: 'task', label: 'Task',
			columns: [
				{ name: 'title', label: 'Title', kind: 'text', enum: null, not_null: true, writable: true },
				{ name: 'done', label: 'Done', kind: 'bool', enum: null, not_null: true, writable: true },
			],
			rows: [],
		}]);
		assert.deepEqual([inspection.enums, inspection.relations, inspection.functions, inspection.bindings, inspection.renderers, inspection.assets, inspection.programs], [[], [], [], [], [], [], []]);
		assert.deepEqual(inspection.manifest.tables, {
			task: { uuid: task, name: 'task', label: 'Task', rows: [], columns: { title: '00000000-0000-4000-8000-000000001201', done: '00000000-0000-4000-8000-000000001202' } },
		});
	});

	test('existing fixtures are unchanged: no employee / task table or Set Function outside the null-target / required-bool fixtures', async () => {
		const added = ['null-target-overwrite-project', 'null-target-overlay-project', 'required-bool-project'];
		for (const fixture of generator.fixtureNames.filter((name: string) => !added.includes(name))) {
			const { inspection } = await generate(fixture);
			assert.ok(!inspection.tables.some((t: { name: string }) => ['employee', 'task'].includes(t.name)), fixture);
			assert.ok(!inspection.functions.some((f: string) => f.startsWith('Set:')), fixture);
		}
	});

	test('the same input yields the same fixture (fixed UUID / timestamp)', async () => {
		for (const fixture of generator.fixtureNames) {
			const first = await generate(fixture);
			const second = await generate(fixture);
			assert.deepEqual(second.inspection, first.inspection, fixture);
			assert.equal(readFileSync(join(second.directory, 'fixture.manifest.json'), 'utf8'), readFileSync(join(first.directory, 'fixture.manifest.json'), 'utf8'));
		}
	});
});

describe('gui-fixtures: profiles', () => {

	test('clean: an empty user-data-dir, the Editor-wide Template Registry has only the built-in Template', async () => {
		const { profile, inspection } = await generate('empty-project', { profile: 'clean' });
		assert.deepEqual(readdirSync(profile!), []);
		assert.deepEqual(inspection.profileTemplates, [{ id: 'docker-compose-default', origin: 'builtin', valid: true }]);
		assert.deepEqual(inspection.manifest.profile, { name: 'clean', deploy_template_store: 'User/globalStorage/primitive-app-editor/deploy-templates', templates: {} });
	});

	test('invalid-template: one schema-violating user Template, listed Invalid by DeployTemplateService', async () => {
		const { profile, inspection } = await generate('empty-project', { profile: 'invalid', profileKind: 'invalid-template' });
		assert.deepEqual(inspection.profileTemplates, [
			{ id: 'docker-compose-default', origin: 'builtin', valid: true },
			{ id: 'fixture-invalid-template', origin: 'user', valid: false },
		]);
		const store = join(profile!, 'User', 'globalStorage', 'primitive-app-editor', 'deploy-templates');
		assert.deepEqual(readdirSync(store), ['fixture-invalid-template.yml']);
		assert.equal(readFileSync(join(store, 'fixture-invalid-template.yml'), 'utf8'), generator.invalidTemplateDocument());
	});

	test('invalid-github-actions-template: one schema-violating user GitHub Actions Template, listed Invalid by GitHubActionsTemplateService', async () => {
		const { profile, inspection } = await generate('empty-project', { profile: 'gha', profileKind: 'invalid-github-actions-template' });
		assert.deepEqual(inspection.profileGitHubActionsTemplates, [
			{ id: 'directory-tree-projection', origin: 'builtin', valid: true },
			{ id: 'fixture-invalid-github-actions-template', origin: 'user', valid: false },
		]);
		assert.deepEqual(inspection.profileTemplates, [{ id: 'docker-compose-default', origin: 'builtin', valid: true }], 'the Deploy Template Registry is untouched');
		const store = join(profile!, 'User', 'globalStorage', 'primitive-app-editor', 'github-actions-templates');
		assert.deepEqual(readdirSync(join(profile!, 'User', 'globalStorage', 'primitive-app-editor')), ['github-actions-templates'], 'only the GitHub Actions Template store is written');
		assert.deepEqual(readdirSync(store), ['fixture-invalid-github-actions-template.yml']);
		const document = readFileSync(join(store, 'fixture-invalid-github-actions-template.yml'), 'utf8');
		assert.equal(document, generator.invalidGitHubActionsTemplateDocument());
		assert.doesNotMatch(document, /^ {4}permissions: \{\}$/m, 'the Workflow has no top-level permissions');
		assert.deepEqual(inspection.manifest.profile, {
			name: 'invalid-github-actions-template', deploy_template_store: 'User/globalStorage/primitive-app-editor/deploy-templates', templates: {},
			github_actions_template_store: 'User/globalStorage/primitive-app-editor/github-actions-templates',
			github_actions_templates: { 'fixture-invalid-github-actions-template': 'fixture-invalid-github-actions-template.yml' },
		});
	});

	test('timezone-tokyo: clean + display time zone Asia/Tokyo in User/settings.json, read back by the Editor time zone resolution', async () => {
		const { profile, inspection } = await generate('seeded-project', { profile: 'tokyo', profileKind: 'timezone-tokyo' });
		assert.deepEqual(readdirSync(profile!), ['User']);
		assert.deepEqual(readdirSync(join(profile!, 'User')), ['settings.json']);
		const settings = JSON.parse(readFileSync(join(profile!, 'User', 'settings.json'), 'utf8'));
		assert.deepEqual(settings, { 'primitiveAppEditor.timestamp.timeZone': 'Asia/Tokyo' });
		const timeZone = await import(pathToFileURL(join(repositoryRoot, '.build/gui-fixtures/src/vs/workbench/contrib/primitiveAppEditor/common/timestampTimeZone.js')).href);
		assert.equal(timeZone.resolveDisplayTimeZone(settings[timeZone.TIMESTAMP_TIME_ZONE_SETTING]), 'Asia/Tokyo');
		// clean otherwise: only the built-in Template.
		assert.deepEqual(inspection.profileTemplates, [{ id: 'docker-compose-default', origin: 'builtin', valid: true }]);
		assert.deepEqual(inspection.manifest.profile, {
			name: 'timezone-tokyo', deploy_template_store: 'User/globalStorage/primitive-app-editor/deploy-templates', templates: {},
			settings: { 'primitiveAppEditor.timestamp.timeZone': 'Asia/Tokyo' },
		});
		// The Working Directory is the unchanged seeded-project (still the Build normal case).
		assert.equal(inspection.buildValidation.valid, true);
	});

	test('the invalid Template document violates only the port rule', async () => {
		const service = await import(pathToFileURL(join(repositoryRoot, '.build/gui-fixtures/src/vs/workbench/contrib/primitiveAppEditor/common/deployProjection.js')).href);
		assert.throws(() => service.parseDeployTemplate(generator.invalidTemplateDocument()), /port/);
	});
});

describe('gui-fixtures: CLI', () => {

	test('the repository TypeScript compiler is started as <node> tsc.js, never through the OS shell shim node_modules/.bin/tsc', () => {
		assert.ok(existsSync(typescriptCompiler), typescriptCompiler);
		assert.equal(typescriptCompiler, join(repositoryRoot, 'node_modules', 'typescript', 'lib', 'tsc.js'));
		const { command, args } = typescriptCompilerCommand(['--version']);
		assert.equal(command, process.execPath);
		assert.equal(args[0], typescriptCompiler);
		assert.ok(!args.some(arg => arg.includes(join('node_modules', '.bin'))));
		// Spawned without a shell, exactly as compileGenerator does (a .cmd shim would fail here on Windows).
		const result = spawnSync(command, args, { encoding: 'utf8', shell: false });
		assert.equal(result.error, undefined);
		assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
		assert.match(result.stdout, /^Version \d+\./);
	});

	test('refuses an existing directory (also an empty one) and writes nothing', async () => {
		const existing = fresh('existing');
		mkdirSync(existing);
		const errors: string[] = [];
		assert.equal(await generator.main(['seeded-project', existing], silent.log, (line: string) => errors.push(line)), 2);
		assert.match(errors.join('\n'), /already exists/);
		assert.deepEqual(readdirSync(existing), []);

		const file = fresh('file');
		writeFileSync(file, 'keep');
		assert.equal(await generator.main(['empty-project', file], silent.log, silent.error), 2);
		assert.equal(readFileSync(file, 'utf8'), 'keep');
	});

	test('refuses an existing profile user-data-dir before writing the fixture', async () => {
		const directory = fresh('project');
		const profile = fresh('profile');
		mkdirSync(profile);
		assert.equal(await generator.main(['empty-project', directory, '--profile', profile], silent.log, silent.error), 2);
		assert.ok(!existsSync(directory));
		assert.deepEqual(readdirSync(profile), []);
	});

	test('rejects unknown fixtures / profile kinds / options and nested directories', async () => {
		for (const argv of [
			['no-such-fixture', fresh('x')],
			['empty-project'],
			['empty-project', fresh('x'), '--profile'],
			['empty-project', fresh('x'), '--profile-kind', 'clean'],
			['empty-project', fresh('x'), '--profile', fresh('p'), '--profile-kind', 'broken'],
			['empty-project', fresh('x'), '--force'],
		]) {
			assert.equal(await generator.main(argv, silent.log, silent.error), 2, argv.join(' '));
		}
		const directory = fresh('nested');
		assert.equal(await generator.main(['empty-project', directory, '--profile', join(directory, 'profile')], silent.log, silent.error), 2);
		assert.ok(!existsSync(directory));
	});

	test('generate.ts runs end to end as a separate CLI process', () => {
		const directory = fresh('cli');
		const profile = fresh('cli-profile');
		const result = spawnSync(process.execPath, ['--experimental-strip-types', join(repositoryRoot, 'tools/primitive-app-editor/gui-fixtures/generate.ts'), 'seeded-project', directory, '--profile', profile, '--profile-kind', 'invalid-template'], { encoding: 'utf8' });
		assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
		const manifest = JSON.parse(readFileSync(join(directory, 'fixture.manifest.json'), 'utf8'));
		assert.equal(manifest.fixture, 'seeded-project');
		assert.equal(manifest.profile.name, 'invalid-template');
		const again = spawnSync(process.execPath, ['--experimental-strip-types', join(repositoryRoot, 'tools/primitive-app-editor/gui-fixtures/generate.ts'), 'seeded-project', directory], { encoding: 'utf8' });
		assert.equal(again.status, 2);
		assert.match(again.stderr, /already exists/);
	});
});

describe('gui-fixtures: Fixture Plan (Per-Checkpoint Workspace)', () => {

	const plan = {
		version: 1,
		generator: 'tooling.gui-fixtures',
		fixtures: [
			{ checkpoint: 'cp.workbench.status-bar', fixture: 'seeded-project', path: 'cp.workbench.status-bar/seeded-project' },
			{ checkpoint: 'cp.workbench.project-switch', fixture: 'seeded-project', path: 'cp.workbench.project-switch/seeded-project' },
			{ checkpoint: 'cp.workbench.project-switch', fixture: 'seeded-project-b', path: 'cp.workbench.project-switch/seeded-project-b' },
			{ checkpoint: 'cp.build.a', fixture: 'empty-project', path: 'cp.build.a/empty-project+invalid-template', profile: { name: 'invalid-template', path: 'empty-project+invalid-template.user-data' } },
			{ checkpoint: 'cp.build.b', fixture: 'empty-project', path: 'cp.build.b/empty-project+invalid-template', profile: { name: 'invalid-template', path: 'empty-project+invalid-template.user-data' } },
		],
		profiles: [{ fixture: 'empty-project', name: 'invalid-template', path: 'empty-project+invalid-template.user-data' }],
	};

	function writePlan(value: unknown): string {
		const file = `${fresh('plan')}.json`;
		writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
		return file;
	}

	test('generates every planned Fixture into its own <root>/<checkpoint id>/<fixture>[+<profile>] with the checkpoint in the manifest', async () => {
		const root = fresh('plan-root');
		assert.equal(await generator.main(['--plan', writePlan(plan), root], silent.log, silent.error), 0);
		assert.deepEqual(readdirSync(root).sort(), ['cp.build.a', 'cp.build.b', 'cp.workbench.project-switch', 'cp.workbench.status-bar', 'empty-project+invalid-template.user-data']);
		for (const entry of plan.fixtures) {
			const directory = join(root, ...entry.path.split('/'));
			const inspection = await generator.inspectFixture(directory, entry.profile ? join(root, entry.profile.path) : undefined);
			assert.equal(inspection.manifest.checkpoint, entry.checkpoint, entry.path);
			assert.equal(inspection.manifest.fixture, entry.fixture, entry.path);
			assert.equal(inspection.openMode, 'open');
			if (entry.profile) {
				assert.equal(inspection.manifest.profile.name, 'invalid-template');
				assert.deepEqual(inspection.profileTemplates.filter((t: { origin: string }) => t.origin === 'user').map((t: { id: string; valid: boolean }) => [t.id, t.valid]), [['fixture-invalid-template', false]]);
			}
		}
		// the same fixture for two Checkpoints: two separate Working Directories with the same content
		const a = JSON.parse(readFileSync(join(root, 'cp.workbench.status-bar/seeded-project/fixture.manifest.json'), 'utf8'));
		const b = JSON.parse(readFileSync(join(root, 'cp.workbench.project-switch/seeded-project/fixture.manifest.json'), 'utf8'));
		assert.deepEqual({ ...a, checkpoint: undefined }, { ...b, checkpoint: undefined });
		assert.notEqual(a.checkpoint, b.checkpoint);
	});

	test('the step 7 Checkpoint fixtures (declared-function-project / uuid-relation-project / seeded-project+timezone-tokyo) build from a plan', async () => {
		const root = fresh('plan-step7');
		const step7 = {
			version: 1,
			generator: 'tooling.gui-fixtures',
			fixtures: [
				{ checkpoint: 'cp.function.declaration-registration', fixture: 'declared-function-project', path: 'cp.function.declaration-registration/declared-function-project' },
				{ checkpoint: 'cp.registry.relation-identity', fixture: 'uuid-relation-project', path: 'cp.registry.relation-identity/uuid-relation-project' },
				{ checkpoint: 'cp.data.value-display', fixture: 'seeded-project', path: 'cp.data.value-display/seeded-project+timezone-tokyo', profile: { name: 'timezone-tokyo', path: 'seeded-project+timezone-tokyo.user-data' } },
			],
			profiles: [{ fixture: 'seeded-project', name: 'timezone-tokyo', path: 'seeded-project+timezone-tokyo.user-data' }],
		};
		assert.equal(await generator.main(['--plan', writePlan(step7), root], silent.log, silent.error), 0);
		for (const entry of step7.fixtures) {
			const manifest = JSON.parse(readFileSync(join(root, ...entry.path.split('/'), 'fixture.manifest.json'), 'utf8'));
			assert.deepEqual([manifest.fixture, manifest.checkpoint], [entry.fixture, entry.checkpoint]);
		}
		assert.deepEqual(JSON.parse(readFileSync(join(root, 'seeded-project+timezone-tokyo.user-data', 'User', 'settings.json'), 'utf8')), { 'primitiveAppEditor.timestamp.timeZone': 'Asia/Tokyo' });
	});

	test('the Step 6 re-verification fixture (dependency-declaration-project) builds from a plan', async () => {
		const root = fresh('plan-step6');
		const step6 = {
			version: 1,
			generator: 'tooling.gui-fixtures',
			fixtures: [
				{ checkpoint: 'cp.build.application-dependencies', fixture: 'dependency-declaration-project', path: 'cp.build.application-dependencies/dependency-declaration-project' },
			],
			profiles: [],
		};
		assert.equal(await generator.main(['--plan', writePlan(step6), root], silent.log, silent.error), 0);
		const directory = join(root, 'cp.build.application-dependencies', 'dependency-declaration-project');
		const manifest = JSON.parse(readFileSync(join(directory, 'fixture.manifest.json'), 'utf8'));
		assert.deepEqual([manifest.fixture, manifest.checkpoint], ['dependency-declaration-project', 'cp.build.application-dependencies']);
		assert.equal(readFileSync(join(directory, 'config', 'application.dependencies.json'), 'utf8'), generator.applicationDependencyDeclarationDocument());
	});

	test('the Registry JSON Import fixture (registry-import-project) builds from a plan', async () => {
		const root = fresh('plan-registry-import');
		const plan = {
			version: 1,
			generator: 'tooling.gui-fixtures',
			fixtures: [
				{ checkpoint: 'cp.registry.json-import', fixture: 'registry-import-project', path: 'cp.registry.json-import/registry-import-project' },
			],
			profiles: [],
		};
		assert.equal(await generator.main(['--plan', writePlan(plan), root], silent.log, silent.error), 0);
		const directory = join(root, 'cp.registry.json-import', 'registry-import-project');
		const manifest = JSON.parse(readFileSync(join(directory, 'fixture.manifest.json'), 'utf8'));
		assert.deepEqual([manifest.fixture, manifest.checkpoint], ['registry-import-project', 'cp.registry.json-import']);
		assert.equal(readFileSync(join(directory, 'config', 'registry-import.json'), 'utf8'), generator.registryImportDocumentText());
		assert.equal(readFileSync(join(directory, 'config', 'registry-import-invalid.json'), 'utf8'), generator.registryImportInvalidDocumentText());
	});

	test('the Step 6 production verification fixture (runtime-readonly-column-project) builds from a plan', async () => {
		const root = fresh('plan-runtime-readonly');
		const plan = {
			version: 1,
			generator: 'tooling.gui-fixtures',
			fixtures: [
				{ checkpoint: 'cp.data.runtime-readonly-column-authoring', fixture: 'runtime-readonly-column-project', path: 'cp.data.runtime-readonly-column-authoring/runtime-readonly-column-project' },
			],
			profiles: [],
		};
		assert.equal(await generator.main(['--plan', writePlan(plan), root], silent.log, silent.error), 0);
		const inspection = await generator.inspectFixture(join(root, 'cp.data.runtime-readonly-column-authoring', 'runtime-readonly-column-project'));
		assert.deepEqual([inspection.manifest.fixture, inspection.manifest.checkpoint], ['runtime-readonly-column-project', 'cp.data.runtime-readonly-column-authoring']);
		assert.deepEqual(inspection.tables.map((t: { name: string; rows: unknown[] }) => [t.name, t.rows.length]), [['ticket', 0]]);
	});

	test('the Step 6 re-verification (04ea8ee) fixtures (null-target-overwrite / null-target-overlay / required-bool) build from a plan', async () => {
		const root = fresh('plan-04ea8ee');
		const planned = [
			['cp.debug-viewer.null-target-overwrite', 'null-target-overwrite-project', 'employee', 1, 3],
			['cp.debug-viewer.diagnostic-target-name', 'null-target-overlay-project', 'employee', 1, 1],
			['cp.inspector.bool-unset', 'required-bool-project', 'task', 0, 0],
		] as const;
		const plan = {
			version: 1,
			generator: 'tooling.gui-fixtures',
			fixtures: planned.map(([checkpoint, fixture]) => ({ checkpoint, fixture, path: `${checkpoint}/${fixture}` })),
			profiles: [],
		};
		assert.equal(await generator.main(['--plan', writePlan(plan), root], silent.log, silent.error), 0);
		for (const [checkpoint, fixture, table, rows, bindings] of planned) {
			const inspection = await generator.inspectFixture(join(root, checkpoint, fixture));
			assert.deepEqual([inspection.manifest.fixture, inspection.manifest.checkpoint], [fixture, checkpoint]);
			assert.deepEqual(inspection.tables.map((t: { name: string; rows: unknown[] }) => [t.name, t.rows.length]), [[table, rows]]);
			assert.equal(inspection.bindings.length, bindings, fixture);
		}
	});

	test('the root must be new: an existing (also empty) root is refused and nothing is written', async () => {
		const root = fresh('plan-existing');
		mkdirSync(root);
		assert.equal(await generator.main(['--plan', writePlan(plan), root], silent.log, silent.error), 2);
		assert.deepEqual(readdirSync(root), []);
	});

	test('rejects a malformed plan or one whose paths leave the layout (shared, escaping or renamed directories)', async () => {
		const bad = (change: (p: any) => void) => {
			const copy = JSON.parse(JSON.stringify(plan));
			change(copy);
			return copy;
		};
		for (const value of [
			'{',
			bad(p => { p.version = 2; }),
			bad(p => { p.generator = 'other'; }),
			bad(p => { p.fixtures[0].path = '../outside/seeded-project'; }),
			bad(p => { p.fixtures[0].path = 'cp.workbench.status-bar/other-name'; }),
			bad(p => { p.fixtures[1] = { ...p.fixtures[0] }; }),
			bad(p => { p.fixtures[0].checkpoint = '../cp'; p.fixtures[0].path = '../cp/seeded-project'; }),
			bad(p => { p.fixtures[0].fixture = 'no-such-fixture'; }),
			bad(p => { p.fixtures[3].profile.path = '../x.user-data'; }),
			bad(p => { p.profiles = []; }),
		]) {
			const root = fresh('plan-bad');
			assert.equal(await generator.main(['--plan', writePlan(value), root], silent.log, silent.error), 2, JSON.stringify(value));
			assert.ok(!existsSync(root));
		}
		for (const argv of [['--plan'], ['--plan', writePlan(plan)], ['--plan', writePlan(plan), fresh('r'), 'extra'], ['--plan', join(work, 'missing.json'), fresh('r')]]) {
			assert.equal(await generator.main(argv, silent.log, silent.error), 2, argv.join(' '));
		}
	});
});
