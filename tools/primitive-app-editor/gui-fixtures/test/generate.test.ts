/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - GUI Verification Fixture Generator tests (tooling.gui-fixtures)
 *  Specification SSOT: docs/primitive-app-editor/GUI Debug Tool.md (17. Verification Fixture)
 *  Run (repo root): node --experimental-strip-types --test tools/primitive-app-editor/gui-fixtures/test/generate.test.ts
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { compileGenerator, repositoryRoot, typescriptCompiler, typescriptCompilerCommand } from '../compile.ts';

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

	test('seeded-project without functions/linear.ts is rejected by Build Function Executor Validate (the Program is what makes it valid)', async () => {
		const { directory } = await generate('seeded-project');
		rmSync(join(directory, 'functions', 'linear.ts'));
		const inspection = await generator.inspectFixture(directory);
		assert.equal(inspection.buildValidation.valid, false);
		assert.equal(inspection.buildValidation.stage, 'Function Executor Validate');
		assert.match(inspection.buildValidation.diagnostics.join('\n'), /executor 'Linear' has no Program/);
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
