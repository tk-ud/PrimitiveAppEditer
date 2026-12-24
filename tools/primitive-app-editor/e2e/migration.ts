#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Schema Migration E2E (build.schema-migration-runtime, Deploy Configuration.md 7.2 step 12)
 *  Usage (repo root, after `npm ci`): node --experimental-strip-types tools/primitive-app-editor/e2e/migration.ts
 *  Requires Docker Engine + Compose plugin on Linux. The harness (not the Editor) runs compose and the Migration Runner explicitly.
 *  The database volume is kept across every update: resetting it is never counted as success.
 *--------------------------------------------------------------------------------------------*/

import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const work = mkdtempSync(join(tmpdir(), 'pae-migration-'));
const jsOut = join(work, 'js');
const PASSWORD = 'e2e-password-not-secret';

/** Application Migration Check (build.application-migration-check): rejects while the Application owned table items.app_conflict exists. */
const CONFLICT_MODULE_CS = `using Npgsql;
using PrimitiveApplication.Api;

namespace MigrationE2E;

public sealed class ConflictModule : IApplicationModule
{
	public async Task<IReadOnlyList<string>> CheckMigrationAsync(ApplicationMigrationContext context, CancellationToken cancellation)
	{
		await using var command = new NpgsqlCommand("SELECT to_regclass('items.app_conflict') IS NOT NULL", context.Connection, context.Transaction);
		return (bool)(await command.ExecuteScalarAsync(cancellation))!
			? new[] { $"items.app_conflict blocks release {context.AppliedSeq} -> {context.TargetSeq}" }
			: Array.Empty<string>();
	}
}
`;
const logDir = process.env.PAE_E2E_LOG_DIR ? resolve(process.env.PAE_E2E_LOG_DIR, 'migration') : '';
if (logDir) { mkdirSync(logDir, { recursive: true }); }
const results: { name: string; ok: boolean }[] = [];

function step(name: string, ok: boolean, detail = '') {
	results.push({ name, ok });
	const line = `${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` - ${detail}` : ''}`;
	console.log(line);
	if (logDir) { appendFileSync(join(logDir, 'steps.log'), `${line}\n`); }
	if (!ok) { throw new Error(`Schema Migration E2E step failed: ${name}`); }
}

function run(cmd: string, args: string[], options: object = {}) {
	return spawnSync(cmd, args, { encoding: 'utf8', ...options });
}

const output = (r: { stdout?: string | null; stderr?: string | null }) => `${r.stdout ?? ''}${r.stderr ?? ''}`;

/** Docker Hub may be rate limited; fall back to public mirrors for library images and retag. */
function ensureImage(image: string) {
	if (run('docker', ['image', 'inspect', image]).status === 0) { return; }
	if (run('docker', ['pull', image]).status === 0) { return; }
	for (const prefix of ['mirror.gcr.io/library', 'public.ecr.aws/docker/library']) {
		const mirror = `${prefix}/${image}`;
		if (run('docker', ['pull', mirror]).status === 0) { run('docker', ['tag', mirror, image]); return; }
	}
}

/** One deployed Application: an output directory, its compose project and the adopted Compose YAML (never re-scaffolded). */
class Deploy {
	composeFile = '';
	readonly project: string;
	readonly dir: string;
	constructor(project: string, dir: string) { this.project = project; this.dir = dir; mkdirSync(dir, { recursive: true }); }

	compose(args: string[], timeout = 900_000) {
		return run('docker', ['compose', '-p', this.project, '-f', this.composeFile, ...args], { cwd: this.dir, timeout, env: { ...process.env, DB_PASSWORD: PASSWORD } });
	}

	/** Writes a Build's files. The Scaffold of a rebuild has sequenced names; the first deploy's Compose YAML stays adopted. */
	write(files: Record<string, string>, compose: string) {
		for (const [path, content] of Object.entries(files)) {
			mkdirSync(dirname(join(this.dir, path)), { recursive: true });
			writeFileSync(join(this.dir, path), content);
		}
		if (!this.composeFile) { this.composeFile = compose; }
	}

	psql(sql: string): { ok: boolean; out: string } {
		const r = this.compose(['exec', '-T', 'database', 'psql', '-U', 'application', '-d', 'application', '-At', '-v', 'ON_ERROR_STOP=1', '-c', sql], 60_000);
		return { ok: r.status === 0, out: (r.stdout ?? '').trim() };
	}

	migrate(...args: string[]) {
		const r = this.compose(['run', '--rm', '-T', 'api', 'migrate', ...args]);
		return { status: r.status, out: output(r) };
	}

	/** The server (no arguments) through `compose run`: returns when it exits (a refused start), or times out when it serves. */
	serveOnce() {
		const r = this.compose(['run', '--rm', '-T', 'api'], 150_000);
		return { status: r.status, out: output(r) };
	}

	history(): string { return this.psql('SELECT string_agg(seq || \':\' || mode, \',\' ORDER BY seq) FROM primitive_app.schema_history').out; }

	diagnostics(name: string) {
		if (!logDir || !this.composeFile) { return; }
		writeFileSync(join(logDir, `${name}-compose-logs.log`), output(this.compose(['logs', '--no-color', '--timestamps'], 60_000)));
	}
}

async function waitFor<T>(label: string, probe: () => Promise<T | undefined>, attempts = 90): Promise<T> {
	for (let i = 0; i < attempts; i++) {
		try { const value = await probe(); if (value) { return value; } } catch { /* retry */ }
		await new Promise(r => setTimeout(r, 2000));
	}
	throw new Error(`timeout waiting for ${label}`);
}

async function api(path: string, init?: RequestInit): Promise<{ status: number; body: any }> {
	const response = await fetch(`http://localhost:8080${path}`, init);
	const text = await response.text();
	let body: any; try { body = JSON.parse(text); } catch { body = text; }
	return { status: response.status, body };
}

const json = (method: string, body: unknown) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

async function up(deploy: Deploy, label: string) {
	const r = deploy.compose(['up', '-d', 'database', 'api']);
	step(`${label}: docker compose -f ${deploy.composeFile} up -d`, r.status === 0, r.status === 0 ? '' : output(r).slice(-600));
	await waitFor(`${label} API`, async () => (await api('/api/definition')).status === 200 ? true : undefined);
}

const deploys: Deploy[] = [];
try {
	// The fixture: Registry versions -> Schema Release record (Registry Service semantics) -> Build -> files.
	const localTsc = join(root, 'node_modules/.bin/tsc');
	run(existsSync(localTsc) ? localTsc : 'tsc', ['--outDir', jsOut, '--rootDir', root, '--module', 'esnext', '--target', 'es2022', '--moduleResolution', 'bundler', '--skipLibCheck', '--noEmitOnError', 'false', '--experimentalDecorators', '--types', 'node', join(root, 'tools/primitive-app-editor/e2e/migration-fixture.ts')]);
	const fixtureJs = join(jsOut, 'tools/primitive-app-editor/e2e/migration-fixture.js');
	step('Fixture compiles (tsc emit)', existsSync(fixtureJs));
	writeFileSync(join(jsOut, 'package.json'), '{"type":"module"}');
	const { MigrationProject, decided, preFeatureInit } = await import(pathToFileURL(fixtureJs).href);
	const project = new MigrationProject();

	// --- Initial deploy (release 1, baseline) ---
	const v1 = await project.build();
	step('Build v1 records the baseline: 001 creates primitive_app.schema_history with release 1 (init); api/Migrations/manifest.json lists it',
		project.releases.length === 1 && v1.files['001_init_postgresql.sql'].includes('CREATE TABLE IF NOT EXISTS "primitive_app"."schema_history"') && /VALUES \(1, '[0-9a-f-]{36}', '[0-9a-f]{64}', '[0-9a-f]{64}', 'init'\)/.test(v1.files['001_init_postgresql.sql'])
		&& JSON.parse(v1.files['api/Migrations/manifest.json']).length === 1 && v1.files['api/Migrations/1.snapshot.json'] !== undefined);
	const again = await project.build();
	step('Rebuild at the same Registry records nothing and the Output is byte-identical (deterministic)', project.releases.length === 1 && JSON.stringify(again.files) === JSON.stringify(v1.files));

	ensureImage('postgres:16.4');
	const main = new Deploy('paemigration', join(work, 'app'));
	deploys.push(main);
	main.write(v1.files, v1.compose);
	const build1 = main.compose(['build', 'api']);
	step('docker compose build (v1)', build1.status === 0, build1.status === 0 ? '' : output(build1).slice(-1500));
	run('docker', ['tag', `${main.project}-api`, `${main.project}-api:v1`]);
	await up(main, 'Initial deploy v1');
	step('Initial deploy: schema_history = 1:init', main.history() === '1:init', main.history());
	const inserted: string[] = [];
	for (const row of [{ name: 'alice', score: 10, note: 'first' }, { name: 'bob', score: 20, note: null }, { name: 'carol', score: 30, note: 'third' }]) {
		const r = await api('/api/tables/items/member', json('POST', row));
		inserted.push(r.body?.uuid);
		step(`v1 insert ${row.name}`, r.status === 201, JSON.stringify(r.body));
	}
	// Application owned objects (outside every Snapshot): the Migration never changes or removes them.
	step('Application owned objects created by the operator (table + extra column + index)', main.psql('CREATE TABLE items.app_owned (x int); INSERT INTO items.app_owned VALUES (7); ALTER TABLE items.member ADD COLUMN app_extra text; UPDATE items.member SET app_extra = \'kept\'; CREATE INDEX app_note_idx ON items.member (note);').ok);

	// --- Release 2: Safe (table / column rename, Column Add) + Conditional accept (name unique) ---
	project.version = 'v2';
	let buildRefused = '';
	try { await project.build(); } catch (error) { buildRefused = String(error); }
	step('Build v2 without Decisions is refused (Conditional needs accept) and records nothing', buildRefused.includes('Conditional') && project.releases.length === 1, buildRefused.split('\n')[0]);
	const recorded2 = await project.recordSchemaRelease(decided(project.acceptConditionals()));
	step('Release 2 recorded with the Decision accept (Build / Export Configuration Surface)', recorded2.status === 'recorded' && recorded2.release.seq === 2, recorded2.release.migration_sql.split('\n').filter((line: string) => line.startsWith('ALTER')).join(' | '));
	const v2 = await project.build(Object.keys(v1.files));
	step('Build v2: manifest lists releases 1..2 with the frozen 2.sql; the adopted Compose YAML is not re-scaffolded', JSON.parse(v2.files['api/Migrations/manifest.json']).length === 2 && v2.files['api/Migrations/2.sql'] === project.releases[1].migration_sql && v2.compose !== 'compose.yml', v2.compose);
	main.write(v2.files, v2.compose);
	// Update Deploy (Deploy Configuration.md 5): build -> stop api ui -> migrate --plan -> migrate --apply -> up -d.
	const build2 = main.compose(['build', 'api']);
	step('Update Deploy 3: docker compose build (v2)', build2.status === 0, build2.status === 0 ? '' : output(build2).slice(-1500));
	step('Update Deploy 4: docker compose stop api ui', main.compose(['stop', 'api', 'ui']).status === 0);
	const newOnOld = main.serveOnce();
	step('Schema Version Check: the new API on the old schema refuses to start (non-zero, migrate guidance)', newOnOld.status !== 0 && newOnOld.out.includes('Schema Version Check') && newOnOld.out.includes('migrate --plan') && !newOnOld.out.includes('Now listening'), newOnOld.out.split('\n').filter(line => line.includes('Schema Version Check')).join(' ').slice(0, 300));
	const plan2 = main.migrate('--plan');
	step('Update Deploy 5: migrate --plan lists release 2 and does not change the database', plan2.status === 0 && plan2.out.includes('release 2') && plan2.out.includes('RENAME') && main.history() === '1:init', plan2.out.slice(0, 400));
	const apply2 = main.migrate('--apply');
	step('Update Deploy 6: migrate --apply -> release 2', apply2.status === 0 && main.history() === '1:init,2:migrate', main.history());
	const rerun = main.migrate('--apply');
	step('Re-running migrate --apply at the latest release is a no-op', rerun.status === 0 && rerun.out.includes('nothing to apply') && main.history() === '1:init,2:migrate', rerun.out.split('\n').find(line => line.startsWith('migrate')) ?? '');
	await up(main, 'Update Deploy 7 (v2)');
	const rows2 = await api('/api/tables/items/player');
	const byName = (rows: any[]) => Object.fromEntries((rows ?? []).map((row: any) => [row.name, row]));
	const kept = byName(rows2.body);
	step('Existing rows are kept on the new schema (renamed table / column, new column NULL)',
		rows2.status === 200 && rows2.body.length === 3 && kept.alice?.points === 10 && kept.bob?.points === 20 && kept.bob?.note === null && kept.carol?.note === 'third' && kept.alice?.level === null && kept.alice?.uuid === inserted[0], JSON.stringify(rows2.body));
	const insert2 = await api('/api/tables/items/player', json('POST', { name: 'dave', points: 40, level: 2 }));
	const update2 = await api(`/api/tables/items/player/${inserted[0]}`, json('PUT', { level: 5 }));
	const duplicate = await api('/api/tables/items/player', json('POST', { name: 'alice' }));
	const read2 = await api(`/api/tables/items/player/${inserted[0]}`);
	const delete2 = await api(`/api/tables/items/player/${insert2.body?.uuid}`, { method: 'DELETE' });
	step('CRUD on the new schema (insert / update / read / delete; the accepted unique name -> 409)', insert2.status === 201 && update2.status === 204 && read2.body?.level === 5 && duplicate.status === 409 && delete2.status === 204, `${insert2.status} ${update2.status} ${duplicate.status} ${delete2.status}`);
	step('Application owned objects are untouched (table, extra column carried by the rename, index)',
		main.psql('SELECT x FROM items.app_owned').out === '7' && main.psql('SELECT count(*) FROM items.player WHERE app_extra = \'kept\'').out === '3' && main.psql('SELECT count(*) FROM pg_indexes WHERE indexname = \'app_note_idx\'').out === '1');
	const oldImage = run('docker', ['run', '--rm', '--network', `${main.project}_default`, '-e', `ConnectionStrings__Application=Host=database;Database=application;Username=application;Password=${PASSWORD}`, `${main.project}-api:v1`], { timeout: 150_000 });
	step('Schema Version Check: the old API (v1 image) on the new schema refuses to start', oldImage.status !== null && oldImage.status !== 0 && output(oldImage).includes('Schema Version Check') && !output(oldImage).includes('Now listening'), output(oldImage).split('\n').filter(line => line.includes('Schema Version Check')).join(' ').slice(0, 300));

	// --- Refused changes: Destructive without a Decision, Rejected ---
	project.version = 'drop-note';
	let dropRefused = '';
	try { await project.build(); } catch (error) { dropRefused = String(error); }
	let dropValidate = '';
	try { project.validate(); } catch (error) { dropValidate = String(error); }
	let dropUndecided = '';
	try { await project.recordSchemaRelease(decided({})); } catch (error) { dropUndecided = String(error); }
	step('Destructive Column Remove without the Decision drop: Build and the record are refused, nothing recorded', dropRefused.includes('Destructive') && dropValidate.includes('Schema Release Validate') && dropUndecided.includes('Decision') && project.releases.length === 2, dropRefused.split('\n')[0]);
	project.version = 'points-text';
	let rejected = '';
	try { await project.recordSchemaRelease(decided(project.acceptConditionals())); } catch (error) { rejected = String(error); }
	let rejectedBuild = '';
	try { await project.build(); } catch (error) { rejectedBuild = String(error); }
	step('Rejected kind change (int -> text): the record and Build are refused, nothing recorded', rejected.includes('Rejected') && rejectedBuild.includes('Rejected') && project.releases.length === 2, rejected.split('\n')[0]);

	// --- Release 3: Conditional accept (note NOT NULL) violated by an existing row -> whole Migration rolled back ---
	project.version = 'v3';
	const recorded3 = await project.recordSchemaRelease(decided(project.acceptConditionals()));
	project.applicationCode = { 'functions/ConflictModule.cs': CONFLICT_MODULE_CS };
	const v3 = await project.build(Object.keys({ ...v1.files, ...v2.files }));
	step('Release 3 recorded (accept) and built', recorded3.release.seq === 3 && JSON.parse(v3.files['api/Migrations/manifest.json']).length === 3);
	main.write(v3.files, v3.compose);
	step('Update Deploy: build (v3) and stop api ui', main.compose(['build', 'api']).status === 0 && main.compose(['stop', 'api', 'ui']).status === 0);
	const dataBefore = main.psql('SELECT string_agg(uuid || \'|\' || name || \'|\' || coalesce(note, \'NULL\') || \'|\' || coalesce(points::text, \'NULL\'), \',\' ORDER BY name) FROM items.player').out;
	// Application Migration Check: the Application Module of v3 rejects while its conflict exists; nothing is executed.
	const columns = () => main.psql('SELECT string_agg(attname || attnotnull, \',\' ORDER BY attnum) FROM pg_attribute WHERE attrelid = \'items.player\'::regclass AND attnum > 0').out;
	const columnsBefore = columns();
	step('The Application has a conflict (items.app_conflict)', main.psql('CREATE TABLE items.app_conflict (x int)').ok);
	const reason = 'MigrationE2E.ConflictModule: items.app_conflict blocks release 2 -> 3';
	const rejectedPlan = main.migrate('--plan');
	const rejectedApply = main.migrate('--apply');
	step('Application Migration Check: migrate --plan and --apply print the reason and exit non-zero; no DDL, data and schema_history unchanged',
		rejectedPlan.status === 1 && rejectedPlan.out.includes(reason) && rejectedApply.status === 1 && rejectedApply.out.includes(reason) && !rejectedApply.out.includes('migrate --apply: release 3')
		&& columns() === columnsBefore && main.history() === '1:init,2:migrate' && main.psql('SELECT string_agg(uuid || \'|\' || name || \'|\' || coalesce(note, \'NULL\') || \'|\' || coalesce(points::text, \'NULL\'), \',\' ORDER BY name) FROM items.player').out === dataBefore,
		rejectedApply.out.split('\n').filter(line => line.includes('failed') || line.includes('ConflictModule')).join(' ').slice(0, 300));
	step('The conflict is resolved: migrate --plan succeeds', main.psql('DROP TABLE items.app_conflict').ok && main.migrate('--plan').status === 0);
	const violation = main.migrate('--apply');
	const notNull = main.psql('SELECT attnotnull FROM pg_attribute WHERE attrelid = \'items.player\'::regclass AND attname = \'note\'').out;
	step('Conditional violation (NULL note -> NOT NULL): migrate --apply fails and rolls back; data and schema_history unchanged',
		violation.status !== 0 && violation.out.includes('note') && main.history() === '1:init,2:migrate' && notNull === 'f' && main.psql('SELECT string_agg(uuid || \'|\' || name || \'|\' || coalesce(note, \'NULL\') || \'|\' || coalesce(points::text, \'NULL\'), \',\' ORDER BY name) FROM items.player').out === dataBefore,
		violation.out.split('\n').filter(line => line.includes('failed')).join(' ').slice(0, 300));
	const stillOld = main.serveOnce();
	step('After the rolled back Migration the new API still refuses to start (database at release 2)', stillOld.status !== 0 && stillOld.out.includes('release 2'), stillOld.out.split('\n').filter(line => line.includes('Schema Version Check')).join(' ').slice(0, 300));
	step('The operator fixes the data (Application responsibility)', main.psql('UPDATE items.player SET note = \'filled\' WHERE note IS NULL').ok);
	const apply3 = main.migrate('--apply');
	step('migrate --apply -> release 3', apply3.status === 0 && main.history() === '1:init,2:migrate,3:migrate', main.history());
	await up(main, 'Update Deploy (v3)');
	const missingNote = await api('/api/tables/items/player', json('POST', { name: 'erin' }));
	const withNote = await api('/api/tables/items/player', json('POST', { name: 'erin', note: 'n' }));
	const rows3 = await api('/api/tables/items/player');
	step('v3 CRUD: the NOT NULL note is enforced (400) and rows are kept', missingNote.status === 400 && withNote.status === 201 && rows3.body.length === 4 && byName(rows3.body).bob?.note === 'filled', `${missingNote.status} ${withNote.status} ${rows3.body.length}`);
	main.diagnostics('main');
	main.compose(['down', '-v'], 300_000);

	// --- --adopt: a deploy made before Schema Migration (its 001 had no Schema History) updated to the current Output ---
	const legacy = new Deploy('paemigrationadopt', join(work, 'adopt'));
	deploys.push(legacy);
	legacy.write({ ...v1.files, '001_init_postgresql.sql': preFeatureInit() }, v1.compose);
	step('Pre-feature deploy: database initialized from the DDL-only 001 (no schema_history)', legacy.compose(['up', '-d', '--wait', 'database']).status === 0 && legacy.psql('SELECT to_regclass(\'primitive_app.schema_history\') IS NULL').out === 't' && legacy.psql('INSERT INTO items.member (uuid, name, score, note) VALUES (gen_random_uuid(), \'zed\', 1, \'legacy\')').ok);
	legacy.write(v3.files, v3.compose);
	step('docker compose build (current Output) on the pre-feature deploy', legacy.compose(['build', 'api']).status === 0);
	const unregistered = legacy.migrate('--apply');
	const refusedStart = legacy.serveOnce();
	step('Without Schema History: migrate --apply and the API start are refused (guidance to --adopt)', unregistered.status !== 0 && unregistered.out.includes('--adopt') && refusedStart.status !== 0 && refusedStart.out.includes('--adopt'), unregistered.out.split('\n').filter(line => line.includes('failed')).join(' ').slice(0, 300));
	const wrongAdopt = legacy.migrate('--adopt', '2');
	step('--adopt 2 is refused: the catalog does not satisfy release 2 (nothing registered)', wrongAdopt.status !== 0 && legacy.psql('SELECT to_regclass(\'primitive_app.schema_history\') IS NULL').out === 't', wrongAdopt.out.split('\n').filter(line => line.includes('failed') || line.includes('missing')).slice(0, 3).join(' '));
	const adopt = legacy.migrate('--adopt', '1');
	step('--adopt 1 registers the pre-feature deploy as release 1 (catalog satisfies the Snapshot)', adopt.status === 0 && legacy.history() === '1:adopt', legacy.history());
	const applyAdopted = legacy.migrate('--apply');
	step('migrate --apply after --adopt -> release 3 with the pre-feature row kept', applyAdopted.status === 0 && legacy.history() === '1:adopt,2:migrate,3:migrate' && legacy.psql('SELECT name || \':\' || points || \':\' || note FROM items.player').out === 'zed:1:legacy', `${legacy.history()} ${legacy.psql('SELECT name, points, note FROM items.player').out}`);
	await up(legacy, 'Adopted deploy (v3)');
	legacy.diagnostics('adopt');

	console.log(`\nSchema Migration E2E passed: ${results.length} checks`);
} catch (error) {
	console.error(String(error));
	for (const deploy of deploys) { deploy.diagnostics(deploy.project); }
	process.exitCode = 1;
} finally {
	for (const deploy of deploys) {
		if (deploy.composeFile) { deploy.compose(['down', '-v', '--remove-orphans'], 300_000); }
	}
	run('docker', ['image', 'rm', '-f', 'paemigration-api:v1']);
}
