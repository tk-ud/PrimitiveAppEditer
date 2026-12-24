#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Application Migration Check integration test (build.application-migration-check)
 *  Usage (repo root, after `npm ci`): node --experimental-strip-types tools/primitive-app-editor/e2e/migration-check.ts
 *  Requires the .NET 8 SDK (NuGet restore of Npgsql) and the host's PostgreSQL server binaries (postgres-host.ts). No Docker.
 *  The generated api/ project is built without a Module and with test Modules whose behavior each case selects by configuration, and
 *  `migrate` runs against a fresh database per case. Release 2 is a Table Remove, so a wrongly executed Migration loses data.
 *  Specification: App Editer.md 31. PostgreSQL Schema Migration, Application Migration Check.
 *--------------------------------------------------------------------------------------------*/

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startPostgres } from './postgres-host.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const work = mkdtempSync(join(tmpdir(), 'pae-migration-check-'));
let failures = 0;

function check(name: string, ok: boolean, detail = '') {
	console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `\n${detail}`}`);
	if (!ok) { failures++; }
}

/**
 * Checks.Alpha / Checks.Beta print a line when they are called and then do what `Check:Alpha` / `Check:Beta` selects. Alpha is declared
 * last, so only the FullName order calls it first. Existing is a Module written before the check existed: it only registers services.
 */
const MODULES_CS = `using Npgsql;
using PrimitiveApplication.Api;

namespace Checks;

public sealed class Existing : IApplicationModule
{
	public Existing()
	{
		Console.WriteLine("[module created]");
		if (Environment.GetEnvironmentVariable("CHECK_CONSTRUCTOR") == "throw") { throw new InvalidOperationException("secret-text"); }
	}

	public void ConfigureServices(IServiceCollection services, IConfiguration configuration) => Console.WriteLine("[services registered]");

	public void MapEndpoints(IEndpointRouteBuilder endpoints) => Console.WriteLine("[endpoints mapped]");
}

public sealed class Beta : CheckModule;

public sealed class Alpha : CheckModule;

public abstract class CheckModule : IApplicationModule
{
	public async Task<IReadOnlyList<string>> CheckMigrationAsync(ApplicationMigrationContext context, CancellationToken cancellation)
	{
		async Task<object?> Sql(string sql)
		{
			await using var command = new NpgsqlCommand(sql, context.Connection, context.Transaction);
			return await command.ExecuteScalarAsync(cancellation);
		}
		var name = GetType().Name;
		var locks = await Sql("SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND pid = pg_backend_pid() AND granted");
		var member = await Sql("SELECT to_regclass('items.member') IS NOT NULL");
		Console.WriteLine($"[check {name} {context.AppliedSeq}->{context.TargetSeq} locks={locks} member={member} marker={context.Configuration["Check:Marker"]}]");
		switch (context.Configuration[$"Check:{name}"])
		{
			case "reasons":
				return new[] { $"first reason of {name}", $"second reason of {name}" };
			case "column":
				return (long)(await Sql("SELECT count(*) FROM information_schema.columns WHERE table_schema = 'items' AND table_name = 'member' AND column_name = 'app_extra'"))! > 0
					? new[] { "items.member has the runtime column app_extra" } : Array.Empty<string>();
			case "exception":
				throw new InvalidOperationException("secret-text");
			case "postgres":
				// Detail can carry row values.
				await Sql("DO $$ BEGIN RAISE EXCEPTION 'message text' USING DETAIL = 'secret-text'; END $$");
				break;
			case "wrapped":
				try { await Sql("SELECT * FROM items.not_there"); }
				catch (PostgresException error) { throw new InvalidOperationException("secret-text", error); }
				break;
			case "write":
				await Sql("INSERT INTO items.app_owned VALUES (99)");
				break;
			case "ddl":
				await Sql("CREATE TABLE items.app_created (x int)");
				break;
			case "read-write":
				await Sql("SET TRANSACTION READ WRITE");
				break;
			case "swallowed-write":
				try { await Sql("UPDATE items.member SET name = 'changed'"); }
				catch (PostgresException error) { Console.WriteLine($"[write refused {error.SqlState}]"); }
				break;
			case "session":
				await Sql("SET search_path = nowhere");
				break;
			case "commit":
				await context.Transaction.CommitAsync(cancellation);
				break;
			case "rollback":
				await context.Transaction.RollbackAsync(cancellation);
				break;
			case "null":
				return null!;
		}
		return Array.Empty<string>();
	}
}
`;

let postgres: Awaited<ReturnType<typeof startPostgres>> | undefined;
try {
	const jsOut = join(work, 'js');
	const localTsc = join(root, 'node_modules/.bin/tsc');
	spawnSync(existsSync(localTsc) ? localTsc : 'tsc', ['--outDir', jsOut, '--rootDir', root, '--module', 'esnext', '--target', 'es2022', '--moduleResolution', 'bundler', '--skipLibCheck', '--noEmitOnError', 'false', '--experimentalDecorators', '--types', 'node', join(root, 'tools/primitive-app-editor/e2e/migration-fixture.ts')], { encoding: 'utf8' });
	const fixtureJs = join(jsOut, 'tools/primitive-app-editor/e2e/migration-fixture.js');
	if (!existsSync(fixtureJs)) { throw new Error('fixture did not compile'); }
	writeFileSync(join(jsOut, 'package.json'), '{"type":"module"}');
	const { MigrationProject, decided } = await import(pathToFileURL(fixtureJs).href);

	// Release 1: items.member. Release 2: Table Remove member (Decision drop), Table Add archive.
	const project = new MigrationProject();
	const v1 = (await project.build()).files;
	project.version = 'archive';
	await project.recordSchemaRelease(decided(project.dropDestructives()));
	const plain = (await project.build()).files;
	project.applicationCode = { 'functions/Checks/Modules.cs': MODULES_CS };
	const modules = (await project.build()).files;
	check('Build: include.functions copies the Modules; every other file is the same as without them',
		modules['api/Application/Checks/Modules.cs'] === MODULES_CS && Object.keys(plain).every(path => path === 'application.definition.json' || plain[path] === modules[path]));
	check('Release 2 removes the Table member', modules['api/Migrations/2.sql'].includes('DROP TABLE "items"."member"'), modules['api/Migrations/2.sql']);

	const bins: Record<string, string> = {};
	for (const [name, files] of Object.entries({ v1, plain, modules })) {
		const dir = join(work, name);
		for (const [path, content] of Object.entries(files as Record<string, string>)) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			writeFileSync(join(dir, path), content);
		}
		if (name === 'v1') { continue; }
		bins[name] = join(dir, 'bin');
		const build = spawnSync('dotnet', ['build', '-c', 'Release', '-nologo', '-v', 'q', '-o', bins[name]], { cwd: join(dir, 'api'), encoding: 'utf8' });
		check(`${name}: the generated api/ project compiles`, build.status === 0, `${build.stdout}${build.stderr}`.slice(-2000));
		if (build.status !== 0) { throw new Error('the generated api/ project does not compile'); }
	}

	const cluster = postgres = await startPostgres(join(work, 'postgres'));
	const psql = (database: string, sql: string) => cluster.psql(['-At', '-c', `\\connect ${database}`, '-c', sql]).trim();

	/** A database deployed at release 1 with rows, an Application owned table and an extra column on the Table release 2 removes. */
	let databases = 0;
	function deploy(): string {
		const database = `case_${++databases}`;
		cluster.psql(['-c', `CREATE DATABASE ${database}`]);
		cluster.psql(['-c', `\\connect ${database}`, '-f', join(work, 'v1', '001_init_postgresql.sql')]);
		psql(database, `INSERT INTO items.member (uuid, name, score) VALUES ('00000000-0000-4000-8000-000000000001', 'alice', 10); ALTER TABLE items.member ADD COLUMN app_extra text; UPDATE items.member SET app_extra = 'kept'; CREATE TABLE items.app_owned (x int); INSERT INTO items.app_owned VALUES (7);`);
		return database;
	}
	/** Rows, columns, tables and the whole Schema History. */
	const state = (database: string) => psql(database, `SELECT (SELECT string_agg(h::text, ';' ORDER BY seq) FROM primitive_app.schema_history h) || '#' || (SELECT string_agg(table_name || '.' || column_name || ' ' || data_type, ',' ORDER BY table_name, ordinal_position) FROM information_schema.columns WHERE table_schema = 'items') || '#' || query_to_xml('SELECT * FROM items.member', true, false, '')::text || query_to_xml('SELECT * FROM items.app_owned', true, false, '')::text`);
	const applied = (database: string) => psql(database, `SELECT (SELECT string_agg(seq || ':' || mode, ',' ORDER BY seq) FROM primitive_app.schema_history) || ' ' || (to_regclass('items.member') IS NULL) || ' ' || (to_regclass('items.archive') IS NOT NULL) || ' ' || (SELECT string_agg(x::text, ',') FROM items.app_owned)`) === '1:init,2:migrate true true 7';

	function migrate(bin: string, database: string, args: string[], environment: Record<string, string> = {}) {
		const r = spawnSync('dotnet', [join(bins[bin], 'PrimitiveApplication.Api.dll'), 'migrate', ...args], {
			cwd: bins[bin], encoding: 'utf8', timeout: 60_000,
			env: { ...process.env, ConnectionStrings__Application: cluster.connection.replace('Database=application', `Database=${database}`), ...environment },
		});
		return { status: r.status, out: `${r.stdout}${r.stderr}` };
	}
	const calls = (out: string) => out.split('\n').filter(line => line.startsWith('[check ')).map(line => line.split(' ')[1]).join(',');

	// --- No Module / no reason: the Migration is unchanged ---
	{
		const database = deploy();
		const plan = migrate('plain', database, ['--plan']);
		const apply = migrate('plain', database, ['--apply']);
		check('No Module: --plan and --apply succeed', plan.status === 0 && apply.status === 0 && applied(database), plan.out + apply.out);

		const other = deploy();
		const before = state(other);
		const plan2 = migrate('modules', other, ['--plan'], { Check__Marker: 'from-configuration' });
		check('No reason: --plan succeeds, calls Alpha then Beta (FullName order) with the seqs and the configuration, and changes nothing',
			plan2.status === 0 && calls(plan2.out) === 'Alpha,Beta' && plan2.out.includes('[check Alpha 1->2 locks=0 member=True marker=from-configuration]') && state(other) === before, plan2.out);
		const withoutModules = (out: string) => out.split('\n').filter(line => !line.startsWith('[')).join('\n');
		check('No reason: the --plan output is the same as without a Module', withoutModules(plan2.out) === plan.out, plan2.out);
		const apply2 = migrate('modules', other, ['--apply']);
		check('No reason: --apply succeeds; the check ran under the advisory lock and before the Migration SQL',
			apply2.status === 0 && applied(other) && apply2.out.includes('[check Alpha 1->2 locks=1 member=True') && apply2.out.includes('[check Beta 1->2 locks=1 member=True'), apply2.out);
		check('No service registration, endpoint or Host is started', !/\[services registered\]|\[endpoints mapped\]|Now listening/.test(plan2.out + apply2.out), plan2.out + apply2.out);

		const reject = { Check__Alpha: 'reasons', Check__Beta: 'exception' };
		const again = migrate('modules', other, ['--apply'], reject);
		const planAgain = migrate('modules', other, ['--plan'], reject);
		check('Nothing pending: the Modules are not created or called', again.status === 0 && planAgain.status === 0 && !(again.out + planAgain.out).includes('['), again.out + planAgain.out);
	}
	{
		const database = deploy();
		psql(database, 'DROP SCHEMA primitive_app CASCADE');
		const adopt = migrate('modules', database, ['--adopt', '1'], { Check__Alpha: 'reasons' });
		check('--adopt: the Modules are not created or called', adopt.status === 0 && !adopt.out.includes('['), adopt.out);
	}
	{
		const database = deploy();
		psql(database, 'ALTER TABLE items.member DROP COLUMN score');
		const apply = migrate('modules', database, ['--apply']);
		check('The catalog check of the applied Release fails first: the Modules are not called', apply.status === 1 && apply.out.includes('does not match release 1') && !apply.out.includes('['), apply.out);
	}

	// --- Reject: nothing is executed ---
	const rejects: { name: string; environment: Record<string, string>; expect: string[]; calls?: string }[] = [
		{ name: 'reasons of several Modules', environment: { Check__Alpha: 'reasons', Check__Beta: 'reasons' }, expect: ['Checks.Alpha: first reason of Alpha\n  Checks.Alpha: second reason of Alpha\n  Checks.Beta: first reason of Beta\n  Checks.Beta: second reason of Beta'] },
		{ name: 'an exception (only its type is printed; the next Module still runs)', environment: { Check__Alpha: 'exception', Check__Beta: 'reasons' }, expect: ['Checks.Alpha: the check failed: System.InvalidOperationException\n', 'Checks.Beta: first reason of Beta'] },
		{ name: 'a PostgreSQL error (MessageText, no Detail; the next Module still runs)', environment: { Check__Alpha: 'postgres', Check__Beta: 'reasons' }, expect: ['Checks.Alpha: the check failed: Npgsql.PostgresException: message text\n', 'Checks.Beta: first reason of Beta'] },
		{ name: 'a wrapped PostgreSQL error', environment: { Check__Beta: 'wrapped' }, expect: ['Checks.Beta: the check failed: System.InvalidOperationException: relation "items.not_there" does not exist'] },
		{ name: 'a row write', environment: { Check__Beta: 'write' }, expect: ['Checks.Beta: the check failed: Npgsql.PostgresException: cannot execute INSERT in a read-only transaction'] },
		{ name: 'a DDL write', environment: { Check__Beta: 'ddl' }, expect: ['cannot execute CREATE TABLE in a read-only transaction'] },
		{ name: 'leaving read-only mode', environment: { Check__Alpha: 'read-write' }, expect: ['Checks.Alpha: the check failed: Npgsql.PostgresException: cannot set transaction read-write mode inside a read-only transaction'] },
		{ name: 'a check that commits the Migration transaction', environment: { Check__Alpha: 'commit' }, expect: ['Checks.Alpha: the check did not leave the Migration transaction usable'], calls: 'Alpha' },
		{ name: 'a check that rolls the Migration transaction back', environment: { Check__Alpha: 'rollback' }, expect: ['Checks.Alpha: the check did not leave the Migration transaction usable'], calls: 'Alpha' },
		{ name: 'a null result', environment: { Check__Alpha: 'null' }, expect: ['Checks.Alpha: the check failed: System.NullReferenceException'] },
		{ name: 'a Module that cannot be created', environment: { CHECK_CONSTRUCTOR: 'throw' }, expect: ['the Application Modules could not be created: System.InvalidOperationException'], calls: '' },
	];
	const rejected = deploy();
	const initial = state(rejected);
	for (const c of rejects) {
		for (const command of ['--plan', '--apply']) {
			const r = migrate('modules', rejected, [command], c.environment);
			check(`Reject (${command}): ${c.name}`,
				r.status === 1 && c.expect.every(text => r.out.includes(text)) && !r.out.includes('secret-text') && !r.out.includes('migrate --apply: release 2') && calls(r.out) === (c.calls ?? 'Alpha,Beta') && state(rejected) === initial, r.out);
		}
	}

	// --- Nothing the check does persists, and the Migration can write afterwards ---
	{
		const database = deploy();
		const r = migrate('modules', database, ['--apply'], { Check__Alpha: 'swallowed-write', Check__Beta: 'session' });
		check('A refused write that the Module handles, and a session setting, do not affect the Migration after the check', r.status === 0 && r.out.includes('[write refused 25006]') && applied(database), r.out);
	}

	// --- A runtime column on a removed Table: rejected until it is resolved ---
	{
		const environment = { Check__Alpha: 'column' };
		const reject = migrate('modules', rejected, ['--apply'], environment);
		check('Table Remove with a column outside the Snapshot: rejected, the Table, the column and its data are kept', reject.status === 1 && reject.out.includes('Checks.Alpha: items.member has the runtime column app_extra') && state(rejected) === initial && psql(rejected, 'SELECT app_extra FROM items.member') === 'kept', reject.out);
		psql(rejected, 'ALTER TABLE items.member DROP COLUMN app_extra');
		const plan = migrate('modules', rejected, ['--plan'], environment);
		const apply = migrate('modules', rejected, ['--apply'], environment);
		check('After the reason is resolved --plan and --apply succeed', plan.status === 0 && apply.status === 0 && applied(rejected), plan.out + apply.out);
	}

	// --- The API start does not call the check ---
	{
		const database = deploy();
		const r = spawnSync('dotnet', [join(bins.modules, 'PrimitiveApplication.Api.dll')], {
			cwd: bins.modules, encoding: 'utf8', timeout: 60_000,
			env: { ...process.env, ASPNETCORE_URLS: 'http://127.0.0.1:0', ConnectionStrings__Application: cluster.connection.replace('Database=application', `Database=${database}`) },
		});
		check('API start with a pending release: refused by the Schema Version Check without calling the check', r.status === 1 && r.stdout.includes('[services registered]') && `${r.stdout}${r.stderr}`.includes('Schema Version Check') && !r.stdout.includes('[check '), `${r.stdout}${r.stderr}`);
	}

	console.log(failures === 0 ? '\nApplication Migration Check OK' : `\nApplication Migration Check FAILED: ${failures} check(s)`);
	process.exitCode = failures === 0 ? 0 : 1;
} catch (error: any) {
	console.error(String(error?.stack ?? error));
	process.exitCode = 1;
} finally {
	postgres?.stop();
	rmSync(work, { recursive: true, force: true });
}
