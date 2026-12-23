#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - generated C# contract test (build.web-program-value-conformance, registry.column-unique-array)
 *  Usage (repo root, after `npm ci`): node --experimental-strip-types tools/primitive-app-editor/e2e/contract.ts
 *  Requires the .NET 8 SDK (NuGet restore of Npgsql). No Docker / PostgreSQL: the generated Request Validation
 *  and Response Value code is compiled as is and exercised against the generated Application Definition.
 *  Specification: App Editer.md 31. Request Validation / 8. Date / Timestamp / 11. Usage / 8. Array / 8. Unique.
 *  build.application-auth-extension-contract: the full generated api/ project is built and run (no database) with and
 *  without a test-only Application Module registering framework-provided authentication (App Editer.md 31. Application
 *  Code Integration, Authentication / Authorization Extension).
 *  build.primitive-library-integration: the same api/ project executes Core Primitive bindings with the copied csharp Primitive
 *  Library (Linear / Filter vectors, no hand-written Application Function), answers 404 ProblemDetails for a frontend-only
 *  binding, and an Application Function whose Executor is a Core Primitive executor stops the startup (App Editer.md 31.
 *  Primitive Library Integration).
 *  build.generated-runtime-integration: the generated api/ project Loads its backend Runtime from PostgreSQL at startup, so it
 *  runs against a throwaway PostgreSQL cluster (the host's initdb / pg_ctl; no Docker) with the generated DDL and Seed applied.
 *  POST /api/runtime/frame equals the Editor Runtime, invalid bodies are 400, a frame reject 422, the runtime endpoints follow the
 *  Application authorization policy, and a missing Initial State row stops the startup (App Editer.md 31. Generated Function Runtime).
 *  build.persistence-host-backend: a Save / Load fixture Output (fixture.buildPersistenceFiles) runs on its own PostgreSQL cluster:
 *  the backend Runtime Instance performs frame N Requests after the commit and reflects them in frame N+1, POST
 *  /api/runtime/persistence refuses every invalid batch with 400 and the Storage unchanged, named mode (Application Module
 *  IPersistenceScopeProvider) separates scopes and refuses a missing scope with 403, and the Application authorization policy
 *  answers 401 / 403 with the Storage unchanged (App Editer.md 31. Persistence Host, persistence-check.ts).
 *  build.persistence-host-frontend: the typescript runner executes every Persistence Host Conformance Vector case through
 *  POST /api/runtime/persistence of the same generated api/ project (application / named mode) with the Frontend Persistence
 *  Host batch of the browser Host Library (persistence-vectors-check.ts).
 *  library.host-storage-build-integration: Builds whose Save / Load Bindings are frontend-only, backend-only and mixed all carry
 *  the Libraries of the backend Host, while the API Loads and publishes only what the Bindings need (Issue #371).
 *--------------------------------------------------------------------------------------------*/

import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkBackendRuntime } from './runtime-check.ts';
import { checkAssetOutput, checkBackendAssets } from './asset-check.ts';
import { checkPersistenceVectorsThroughEndpoint } from './persistence-vectors-check.ts';
import { checkBackendHostLibraries, checkBackendPersistence, checkNamedPersistence, checkPersistenceAuthorization, checkPersistenceEndpoint, checkPersistenceOutput, checkPublishedEndpoints, NAMED_SCOPE_MODULE_CS, POLICY_MODULE_CS } from './persistence-check.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const work = mkdtempSync(join(tmpdir(), 'pae-contract-'));
const jsOut = join(work, 'js');
const outDir = join(work, 'app');
let failures = 0;
let database: { connection: string; psql(args: string[]): string; stop(): void } | undefined;
let persistenceDatabase: { connection: string; psql(args: string[]): string; stop(): void } | undefined;

function check(name: string, ok: boolean, detail = '') {
	console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? ` - ${detail}` : ''}`);
	if (!ok) { failures++; }
}

const CONTRACT_CSPROJ = `<Project Sdk="Microsoft.NET.Sdk">
	<PropertyGroup>
		<OutputType>Exe</OutputType>
		<TargetFramework>net8.0</TargetFramework>
		<Nullable>enable</Nullable>
		<ImplicitUsings>enable</ImplicitUsings>
	</PropertyGroup>
	<ItemGroup>
		<PackageReference Include="Npgsql" Version="8.0.3" />
		<Compile Include="../api/ApplicationDefinition.cs" />
		<Compile Include="../api/RequestValidation.cs" />
		<Compile Include="../api/TableRuntime.cs" />
	</ItemGroup>
</Project>
`;

/** Runs the generated code over the cases given on stdin and prints the observed results as JSON. */
const CONTRACT_CS = `using System.Text.Json;
using PrimitiveApplication.Api;

var definition = ApplicationDefinition.Load(args[0]);
var table = definition.Find("items", "player")!;
using var cases = JsonDocument.Parse(Console.In.ReadToEnd());
var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
var validation = cases.RootElement.GetProperty("validate").EnumerateArray()
	.Select(c => RequestValidation.Validate(table, c.GetProperty("body"), c.GetProperty("insert").GetBoolean()).Keys.OrderBy(k => k, StringComparer.Ordinal).ToArray())
	.ToArray();
var response = new Dictionary<string, object?>
{
	["jsonObject"] = ResponseValue.FromDatabase("json", "{\\"a\\":[1,\\"x\\"]}"),
	["jsonArray"] = ResponseValue.FromDatabase("json", "[1,2]"),
	["jsonScalar"] = ResponseValue.FromDatabase("json", "\\"text\\""),
	["timestampUtc"] = ResponseValue.FromDatabase("timestamp", new DateTime(2026, 12, 1, 1, 0, 0, DateTimeKind.Utc)),
	["timestampFraction"] = ResponseValue.FromDatabase("timestamp", new DateTime(2026, 12, 1, 1, 0, 0, DateTimeKind.Utc).AddTicks(5_000_000)),
	["timestampOffset"] = ResponseValue.FromDatabase("timestamp", new DateTimeOffset(2026, 12, 1, 10, 0, 0, TimeSpan.FromHours(9))),
	["date"] = ResponseValue.FromDatabase("date", new DateTime(2026, 12, 1)),
	["dateOnly"] = ResponseValue.FromDatabase("date", new DateOnly(2026, 2, 28)),
	["text"] = ResponseValue.FromDatabase("text", "plain"),
	["arrayInt"] = ResponseValue.FromDatabase("array", "int", new long[] { 3, 1 }),
	["arrayEmpty"] = ResponseValue.FromDatabase("array", "text", Array.Empty<string>()),
	["arrayTimestamp"] = ResponseValue.FromDatabase("array", "timestamp", new[] { new DateTime(2026, 12, 1, 1, 0, 0, DateTimeKind.Utc) }),
	["arrayDate"] = ResponseValue.FromDatabase("array", "date", new[] { new DateTime(2026, 12, 1) }),
	["scalarViaArrayOverload"] = ResponseValue.FromDatabase("timestamp", null, new DateTime(2026, 12, 1, 1, 0, 0, DateTimeKind.Utc)),
};
var unique = cases.RootElement.GetProperty("constraints").EnumerateArray()
	.Select(c => RequestValidation.UniqueViolation(table, c.ValueKind == JsonValueKind.Null ? null : c.GetString())?.Keys.ToArray())
	.ToArray();
Console.WriteLine(JsonSerializer.Serialize(new { validation, response, unique }, options));
`;

/**
 * Test-only Application Module (Authentication / Authorization Extension): framework-provided BearerToken authentication
 * (shared framework, no extra package) and an Authorization FallbackPolicy requiring an authenticated user. The token
 * endpoint is the Application's own AllowAnonymous endpoint; nothing here is generated code.
 */
const AUTH_MODULE_CS = `using System.Security.Claims;
using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.AspNetCore.Authorization;

namespace PrimitiveApplication.Api.Application;

public sealed class ContractAuthModule : IApplicationModule
{
	public void ConfigureServices(IServiceCollection services, IConfiguration configuration)
	{
		services.AddAuthentication(BearerTokenDefaults.AuthenticationScheme).AddBearerToken();
		services.AddAuthorization(options => options.FallbackPolicy = new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());
	}

	public void MapEndpoints(IEndpointRouteBuilder endpoints)
	{
		endpoints.MapPost("/api/application/token", () => Results.SignIn(
			new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.Name, "contract")], BearerTokenDefaults.AuthenticationScheme)),
			authenticationScheme: BearerTokenDefaults.AuthenticationScheme)).AllowAnonymous();
		endpoints.MapGet("/api/application/me", (ClaimsPrincipal user) => Results.Ok(new { name = user.Identity?.Name }));
	}
}
`;

const UI_ORIGIN = 'http://localhost:3000';
const ROW = '00000000-0000-4000-8000-000000000001';

function freePort(): Promise<number> {
	return new Promise((resolvePort, reject) => {
		const server = createServer();
		server.once('error', reject);
		server.listen(0, '127.0.0.1', () => {
			const { port } = server.address() as { port: number };
			server.close(() => resolvePort(port));
		});
	});
}

const CLOSED_DATABASE = 'Host=127.0.0.1;Port=1;Database=none;Username=none;Password=none;Timeout=1';

/**
 * A throwaway PostgreSQL cluster from the host's PostgreSQL binaries (PAE_PG_BIN, else the newest /usr/lib/postgresql/<v>/bin, else
 * PATH): initdb (trust, 127.0.0.1 only) -> pg_ctl start -> database 'application'. As root the cluster runs as the 'postgres' user.
 */
async function startPostgres(dir: string) {
	const versions = existsSync('/usr/lib/postgresql') ? readdirSync('/usr/lib/postgresql').filter(v => /^\d+$/.test(v)).sort((a, b) => Number(b) - Number(a)) : [];
	const bin = process.env.PAE_PG_BIN ?? (versions.length > 0 ? `/usr/lib/postgresql/${versions[0]}/bin` : '');
	const tool = (name: string) => bin ? join(bin, name) : name;
	const asRoot = process.getuid?.() === 0;
	// Only the server tools run as 'postgres' (initdb refuses root); psql is a TCP client and runs as the caller.
	const run = (name: string, args: string[]) => {
		const result = asRoot && name !== 'psql' ? spawnSync('runuser', ['-u', 'postgres', '--', tool(name), ...args], { encoding: 'utf8' }) : spawnSync(tool(name), args, { encoding: 'utf8' });
		if (result.status !== 0) { throw new Error(`${name} ${args.join(' ')} failed: ${result.stdout}${result.stderr}${result.error ?? ''}`); }
		return result.stdout;
	};
	mkdirSync(dir, { recursive: true });
	if (asRoot) { chmodSync(dirname(dir), 0o711); spawnSync('chown', ['postgres', dir]); }
	const data = join(dir, 'data');
	const port = await freePort();
	run('initdb', ['-D', data, '-U', 'application', '--auth=trust', '-E', 'UTF8', '--no-sync']);
	run('pg_ctl', ['-D', data, '-l', join(dir, 'postgres.log'), '-w', '-o', `-p ${port} -k ${dir} -c listen_addresses=127.0.0.1`, 'start']);
	const psql = (database: string, args: string[]) => run('psql', ['-h', '127.0.0.1', '-p', String(port), '-U', 'application', '-d', database, '-v', 'ON_ERROR_STOP=1', '-q', ...args]);
	psql('postgres', ['-c', 'CREATE DATABASE application']);
	return {
		connection: `Host=127.0.0.1;Port=${port};Database=application;Username=application;Password=unused`,
		psql: (args: string[]) => psql('application', args),
		stop: () => { try { run('pg_ctl', ['-D', data, '-m', 'immediate', 'stop']); } catch { /* already stopped */ } },
	};
}

/** Builds the generated api/ project in `apiDir`, runs it with `connection` and hands its base URL to `probe`. */
async function withRunningApi(name: string, apiDir: string, connection: string, probe: (base: string) => Promise<void>) {
	const bin = buildApi(name, apiDir);
	if (!bin) { return; }
	const server = await startApi(name, bin, connection);
	try {
		await probe(server.base);
	} finally {
		server.stop();
	}
}

/** Builds the generated api/ project in `apiDir`; returns its output directory (undefined when it does not compile). */
function buildApi(name: string, apiDir: string): string | undefined {
	const bin = join(apiDir, 'bin-contract');
	const build = spawnSync('dotnet', ['build', '-c', 'Release', '-nologo', '-v', 'q', '-o', bin], { cwd: apiDir, encoding: 'utf8' });
	check(`${name}: generated api/ project compiles`, build.status === 0, `${build.stdout}${build.stderr}`.slice(-2000));
	return build.status === 0 ? bin : undefined;
}

/** Starts a built api/ project and waits until it listens. */
async function startApi(name: string, bin: string, connection: string): Promise<{ readonly base: string; stop(): void }> {
	const port = await freePort();
	const base = `http://127.0.0.1:${port}`;
	let log = '';
	const server = spawn('dotnet', [join(bin, 'PrimitiveApplication.Api.dll')], {
		cwd: bin,
		env: { ...process.env, ASPNETCORE_URLS: base, ASPNETCORE_ENVIRONMENT: 'Production', ConnectionStrings__Application: connection },
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	server.stdout.on('data', chunk => { log += chunk; });
	server.stderr.on('data', chunk => { log += chunk; });
	const deadline = Date.now() + 60_000;
	while (!log.includes('Now listening')) {
		if (server.exitCode !== null || Date.now() > deadline) { server.kill(); throw new Error(`${name}: API did not start\n${log.slice(-2000)}`); }
		await new Promise(r => setTimeout(r, 200));
	}
	return { base, stop: () => { server.kill(); } };
}

/** An Application Function that claims a Core Primitive executor: the generated API must refuse to start. */
const CORE_EXECUTOR_FUNCTION_CS = `using System.Text.Json;

namespace PrimitiveApplication.Api.Application;

public sealed class ShadowLinear : IApplicationFunction
{
	public string Executor => "Linear";

	public Task<JsonElement> InvokeAsync(FunctionInvocation invocation, CancellationToken cancellation) => Task.FromResult(JsonDocument.Parse("0").RootElement);
}
`;

/** Builds and starts the api/ project and expects it to exit before listening, with `message` in its output. */
async function checkStartupRejected(name: string, apiDir: string, message: string, connection = CLOSED_DATABASE) {
	const bin = join(apiDir, 'bin-contract');
	const build = spawnSync('dotnet', ['build', '-c', 'Release', '-nologo', '-v', 'q', '-o', bin], { cwd: apiDir, encoding: 'utf8' });
	check(`${name}: api/ project with the Application Function compiles`, build.status === 0, `${build.stdout}${build.stderr}`.slice(-2000));
	if (build.status !== 0) { return; }
	const port = await freePort();
	const run = spawnSync('dotnet', [join(bin, 'PrimitiveApplication.Api.dll')], {
		cwd: bin, encoding: 'utf8', timeout: 60_000,
		env: { ...process.env, ASPNETCORE_URLS: `http://127.0.0.1:${port}`, ASPNETCORE_ENVIRONMENT: 'Production', ConnectionStrings__Application: connection },
	});
	const log = `${run.stdout}${run.stderr}`;
	// An unhandled startup exception terminates the process (non-zero exit code, or SIGABRT from the .NET host).
	const stopped = (run.status !== null && run.status !== 0) || (run.signal !== null && run.signal !== 'SIGTERM');
	check(`${name}: startup is rejected before any endpoint is served`, stopped && !log.includes('Now listening') && log.includes(message), `${run.status} ${run.signal} ${log.slice(0, 1500)}`);
}

const canonicalJson = (value: unknown): string => JSON.stringify(value, (_key, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : v);

/** The Primitive Library Conformance vectors the fixture binds (Linear: math / constructor, Filter: json / code point order). */
function readVectors(): Record<string, unknown[]> {
	const dir = join(root, 'src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/vectors');
	return Object.fromEntries(['linear', 'filter'].map(file => {
		const vector = JSON.parse(readFileSync(join(dir, `${file}.json`), 'utf8'));
		return [vector.executor, vector.cases];
	}));
}

async function request(base: string, method: string, path: string, headers: Record<string, string> = {}, body?: unknown) {
	const response = await fetch(`${base}${path}`, { method, headers: body === undefined ? headers : { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
	return { status: response.status, headers: response.headers, text: await response.text() };
}

/** Generated endpoints (Table CRUD / Definition / Function), each with a request that needs no database to reach a non-auth result. */
const GENERATED_ENDPOINTS: { method: string; path: string; body?: unknown; reached: number }[] = [
	{ method: 'GET', path: '/api/definition', reached: 200 },
	{ method: 'POST', path: '/api/tables/items/player', body: [], reached: 400 },
	{ method: 'PUT', path: `/api/tables/items/player/${ROW}`, body: [], reached: 400 },
	{ method: 'GET', path: '/api/tables/items/unknown', reached: 404 },
	{ method: 'GET', path: `/api/tables/items/unknown/${ROW}`, reached: 404 },
	{ method: 'DELETE', path: `/api/tables/items/unknown/${ROW}`, reached: 404 },
	{ method: 'POST', path: '/api/functions/unknown-binding', body: {}, reached: 404 },
	// Generated Function Runtime (backend): the frame / state endpoints follow the same Application policy.
	{ method: 'POST', path: '/api/runtime/frame', body: [], reached: 400 },
	{ method: 'GET', path: '/api/runtime/state', reached: 200 },
];

async function checkPreflight(name: string, base: string) {
	const preflight = await request(base, 'OPTIONS', '/api/tables/items/player', { Origin: UI_ORIGIN, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' });
	check(`${name}: CORS preflight (OPTIONS) is answered by CORS -> 204 with CORS headers`,
		preflight.status === 204 && preflight.headers.get('access-control-allow-origin') === UI_ORIGIN && /authorization/i.test(preflight.headers.get('access-control-allow-headers') ?? '') && /GET/.test(preflight.headers.get('access-control-allow-methods') ?? ''),
		`${preflight.status} ${JSON.stringify(Object.fromEntries(preflight.headers))}`);
}

/** Request bodies and the error keys the generated Request Validation must report (all violations in one response). */
const VALIDATE: { name: string; insert: boolean; body: unknown; errors: string[] }[] = [
	{ name: 'valid insert: enum value, offset timestamp, date, json object', insert: true, body: { label: 'a', status: 'active', happened_at: '2026-12-01T10:00:00+09:00', day: '2026-12-01', payload: { k: [1] } }, errors: [] },
	{ name: 'valid: Z timestamp with fraction, json array / scalar', insert: true, body: { label: 'a', happened_at: '2026-12-01T01:00:00.1234567Z', payload: [1, 'two'] }, errors: [] },
	{ name: 'valid: json scalar and minute-precision timestamp', insert: false, body: { payload: 42, happened_at: '2026-12-01T10:00-05:00' }, errors: [] },
	{ name: 'enum value outside values[].value -> 400', insert: false, body: { status: 'unknown' }, errors: ['status'] },
	{ name: 'enum value is case-sensitive', insert: false, body: { status: 'Active' }, errors: ['status'] },
	{ name: 'enum non-string -> 400', insert: false, body: { status: 1 }, errors: ['status'] },
	{ name: 'zone-less timestamp -> 400 (never read as UTC)', insert: false, body: { happened_at: '2026-12-01T10:00:00' }, errors: ['happened_at'] },
	{ name: 'timestamp with a space separator -> 400', insert: false, body: { happened_at: '2026-12-01 10:00:00Z' }, errors: ['happened_at'] },
	{ name: 'date-only value in a timestamp column -> 400', insert: false, body: { happened_at: '2026-12-01' }, errors: ['happened_at'] },
	{ name: 'invalid calendar timestamp -> 400', insert: false, body: { happened_at: '2026-02-30T00:00:00Z' }, errors: ['happened_at'] },
	{ name: 'date with a time part -> 400', insert: false, body: { day: '2026-12-01T00:00:00Z' }, errors: ['day'] },
	{ name: 'date in another format -> 400', insert: false, body: { day: '12/01/2026' }, errors: ['day'] },
	{ name: 'invalid calendar date -> 400', insert: false, body: { day: '2026-02-30' }, errors: ['day'] },
	{ name: 'all violations in one response', insert: true, body: { status: 'x', happened_at: '2026-12-01T10:00:00', day: '2026-12-01T10:00' }, errors: ['day', 'happened_at', 'label', 'status'] },
	{ name: 'null enum / timestamp / date accepted for nullable columns', insert: false, body: { status: null, happened_at: null, day: null, payload: null }, errors: [] },
	// 8. Array: a JSON array whose every element is a value of element_kind (no null element); an empty array is a value.
	{ name: 'valid arrays: int / enum / offset timestamp elements, empty array, null array', insert: false, body: { scores: [3, -1], tags: ['active', 'retired'], seen: ['2026-12-01T10:00:00+09:00'], code: null }, errors: [] },
	{ name: 'empty array is a value', insert: false, body: { scores: [], tags: [] }, errors: [] },
	{ name: 'array element null -> 400', insert: false, body: { scores: [1, null] }, errors: ['scores'] },
	{ name: 'array element of another kind -> 400', insert: false, body: { scores: [1.5], seen: ['2026-12-01T10:00:00'] }, errors: ['scores', 'seen'] },
	{ name: 'array value that is not a JSON array -> 400', insert: false, body: { scores: 3, tags: 'active' }, errors: ['scores', 'tags'] },
	{ name: 'nested array -> 400', insert: false, body: { scores: [[1]] }, errors: ['scores'] },
	{ name: 'enum element outside values[].value -> 400', insert: false, body: { tags: ['active', 'unknown'] }, errors: ['tags'] },
];

const EXPECTED_RESPONSE = {
	jsonObject: { a: [1, 'x'] },
	jsonArray: [1, 2],
	jsonScalar: 'text',
	timestampUtc: '2026-12-01T01:00:00Z',
	timestampFraction: '2026-12-01T01:00:00.5Z',
	timestampOffset: '2026-12-01T01:00:00Z',
	date: '2026-12-01',
	dateOnly: '2026-02-28',
	text: 'plain',
	arrayInt: [3, 1],
	arrayEmpty: [],
	arrayTimestamp: ['2026-12-01T01:00:00Z'],
	arrayDate: ['2026-12-01'],
	scalarViaArrayOverload: '2026-12-01T01:00:00Z',
};

try {
	const localTsc = join(root, 'node_modules/.bin/tsc');
	spawnSync(existsSync(localTsc) ? localTsc : 'tsc', ['--outDir', jsOut, '--rootDir', root, '--module', 'esnext', '--target', 'es2022', '--moduleResolution', 'bundler', '--skipLibCheck', '--noEmitOnError', 'false', '--experimentalDecorators', '--types', 'node', join(root, 'tools/primitive-app-editor/e2e/fixture.ts')], { encoding: 'utf8' });
	const fixtureJs = join(jsOut, 'tools/primitive-app-editor/e2e/fixture.js');
	if (!existsSync(fixtureJs)) { throw new Error('fixture did not compile'); }
	writeFileSync(join(jsOut, 'package.json'), '{"type":"module"}');
	const fixture: any = await import(pathToFileURL(fixtureJs).href);
	const { buildDeployFiles, functionChecks, FRONTEND_ONLY } = fixture;
	const vectors = readVectors();
	const { files, assets } = buildDeployFiles([], vectors);
	const { checks } = functionChecks(vectors);
	for (const [path, content] of Object.entries(files as Record<string, string>)) {
		mkdirSync(dirname(join(outDir, path)), { recursive: true });
		writeFileSync(join(outDir, path), content);
	}
	for (const [path, bytes] of Object.entries(assets as Record<string, Uint8Array>)) {
		mkdirSync(dirname(join(outDir, path)), { recursive: true });
		writeFileSync(join(outDir, path), bytes);
	}
	checkAssetOutput({ files, assets }, buildDeployFiles([], vectors), fixture, check, root);
	const definition = JSON.parse(files['application.definition.json']);
	const player = definition.tables.find((t: any) => t.name === 'player');
	const statusValues = ['active', 'retired'];
	check('Definition: enum column (and array of enum) carries values[].value, other columns null', JSON.stringify(player.columns.map((c: any) => [c.name, c.enumValues])) === JSON.stringify([['uuid', null], ['fatigue', null], ['label', null], ['status', statusValues], ['payload', null], ['happened_at', null], ['day', null], ['code', null], ['scores', null], ['tags', statusValues], ['seen', null]]));
	check('Definition: array columns carry elementKind, the unique column its UNIQUE constraint', JSON.stringify(player.columns.filter((c: any) => c.elementKind !== null || c.unique).map((c: any) => [c.name, c.elementKind, c.unique, typeof c.uniqueConstraint])) === JSON.stringify([['code', null, true, 'string'], ['scores', 'int', false, 'object'], ['tags', 'enum', false, 'object'], ['seen', 'timestamp', false, 'object']]));
	const codeConstraint: string = player.columns.find((c: any) => c.name === 'code').uniqueConstraint;
	check('DDL: <element type>[] columns and the UNIQUE constraint of the unique column', files['001_init_postgresql.sql'].includes('"scores" BIGINT[]') && files['001_init_postgresql.sql'].includes('"tags" TEXT[]') && files['001_init_postgresql.sql'].includes('"seen" TIMESTAMPTZ[]') && files['001_init_postgresql.sql'].includes(`ADD CONSTRAINT "${codeConstraint}" UNIQUE ("code");`));
	check('Seed: timestamp emitted as UTC ISO 8601 (Z)', files['002_seed_data.sql'].includes(`'2026-12-01T01:00:00Z'`) && !files['002_seed_data.sql'].includes('+09:00'));
	check('Seed: array values emitted as typed ARRAY literals (timestamp elements in UTC)', files['002_seed_data.sql'].includes(`ARRAY[3, 1]::BIGINT[], ARRAY['active']::TEXT[], ARRAY['2026-12-01T01:00:00Z']::TIMESTAMPTZ[]`));

	const contractDir = join(outDir, 'contract');
	mkdirSync(contractDir, { recursive: true });
	writeFileSync(join(contractDir, 'Contract.csproj'), CONTRACT_CSPROJ);
	writeFileSync(join(contractDir, 'Program.cs'), CONTRACT_CS);
	const build = spawnSync('dotnet', ['build', '-c', 'Release', '-nologo', '-v', 'q', '-o', join(contractDir, 'bin')], { cwd: contractDir, encoding: 'utf8' });
	check('generated C# (ApplicationDefinition / RequestValidation / TableRuntime) compiles', build.status === 0, `${build.stdout}${build.stderr}`.slice(-2000));
	if (build.status === 0) {
		const run = spawnSync('dotnet', [join(contractDir, 'bin/Contract.dll'), join(outDir, 'application.definition.json')], { encoding: 'utf8', input: JSON.stringify({ validate: VALIDATE.map(c => ({ insert: c.insert, body: c.body })), constraints: [codeConstraint, `pk_${'0'.repeat(32)}`, null] }) });
		if (run.status !== 0) { throw new Error(`contract run failed: ${run.stderr}`); }
		const observed = JSON.parse(run.stdout);
		VALIDATE.forEach((c, i) => check(`RequestValidation: ${c.name}`, JSON.stringify(observed.validation[i]) === JSON.stringify(c.errors), `errors=${JSON.stringify(observed.validation[i])}`));
		for (const [key, expected] of Object.entries(EXPECTED_RESPONSE)) {
			check(`ResponseValue: ${key} -> ${JSON.stringify(expected)}`, JSON.stringify(observed.response[key]) === JSON.stringify(expected), JSON.stringify(observed.response[key]));
		}
		check('UniqueViolation: the UNIQUE constraint of the unique column maps to its column (409 errors)', JSON.stringify(observed.unique[0]) === JSON.stringify(['code']), JSON.stringify(observed.unique));
		check('UniqueViolation: another constraint (primary key) / no constraint is not translated', observed.unique[1] === null && observed.unique[2] === null, JSON.stringify(observed.unique));
	}
	// build.application-auth-extension-contract: the full generated api/ project, run without a database.
	const plainApi = join(work, 'api-plain');
	const authApi = join(work, 'api-auth');
	const shadowApi = join(work, 'api-shadow');
	for (const target of [plainApi, authApi, shadowApi]) {
		cpSync(join(outDir, 'api'), target, { recursive: true });
		writeFileSync(join(target, 'PrimitiveApplication.Api.csproj'), files['api/PrimitiveApplication.Api.csproj'].replace(`../${'application.definition.json'}`, join(outDir, 'application.definition.json')));
	}
	mkdirSync(join(authApi, 'Application'), { recursive: true });
	writeFileSync(join(authApi, 'Application', 'ContractAuthModule.cs'), AUTH_MODULE_CS);
	mkdirSync(join(shadowApi, 'Application'), { recursive: true });
	writeFileSync(join(shadowApi, 'Application', 'ShadowLinear.cs'), CORE_EXECUTOR_FUNCTION_CS);

	// build.primitive-library-integration: no Application code implements a Core Primitive; the Library is copied.
	check('Primitive Library: csharp Linear / Filter / Support copied to api/PrimitiveLibrary/, no Application Function in api/Application/', ['api/PrimitiveLibrary/Linear.cs', 'api/PrimitiveLibrary/Filter.cs', 'api/PrimitiveLibrary/Support.cs'].every(path => files[path] !== undefined)
		&& !Object.keys(files).some(path => path.startsWith('api/Application/') && files[path].includes('IApplicationFunction')), Object.keys(files).filter(path => path.startsWith('api/')).join(', '));

	// build.generated-runtime-integration: the backend Runtime Loads its Initial State from PostgreSQL (DDL + Seed applied).
	database = await startPostgres(join(work, 'postgres'));
	database.psql(['-f', join(outDir, '001_init_postgresql.sql')]);
	database.psql(['-f', join(outDir, '002_seed_data.sql')]);
	const connection = database.connection;
	check('Generated Function Runtime: api/RuntimeCore/, api/PrimitiveHost/ and api/PrimitiveStorage/ are in the Output, composed by api/Program.cs', ['api/RuntimeCore/RuntimeInstance.cs', 'api/RuntimeCore/RuntimeApplication.cs', 'api/PrimitiveHost/BackendRuntimeHost.cs', 'api/PrimitiveStorage/Port/StoragePort.cs', 'api/PrimitiveStorage/PostgreSql/PostgreSqlStorage.cs'].every(path => files[path] !== undefined)
		&& files['api/Program.cs'].includes('app.MapPrimitiveHost();') && !/ExecutionPlan|TargetMerge/.test(files['api/Program.cs']));

	await withRunningApi('Auth (no Application registration)', plainApi, connection, async base => {
		for (const e of GENERATED_ENDPOINTS) {
			const r = await request(base, e.method, e.path, {}, e.body);
			check(`Auth (no Application registration): unauthenticated ${e.method} ${e.path} is not challenged -> ${e.reached}`, r.status === e.reached, `${r.status} ${r.text.slice(0, 200)}`);
		}
		await checkPreflight('Auth (no Application registration)', base);
		// Primitive Library Integration: backend Core Primitive execution (vectors) without any Application Function.
		for (const c of checks) {
			const r = await request(base, 'POST', `/api/functions/${c.binding}`, {}, c.args);
			const ok = c.expect.error
				? r.status === 400 && (r.headers.get('content-type') ?? '').includes('application/problem+json')
				: r.status === 200 && canonicalJson(JSON.parse(r.text)) === canonicalJson(c.expect.value);
			check(`Primitive Library (backend): ${c.name}`, ok, `${r.status} ${r.text.slice(0, 300)}`);
		}
		const frontendOnly = await request(base, 'POST', `/api/functions/${FRONTEND_ONLY}`, {}, { x: 1 });
		check('Primitive Library (backend): a binding whose contexts do not include backend -> 404 ProblemDetails', frontendOnly.status === 404 && (frontendOnly.headers.get('content-type') ?? '').includes('application/problem+json'), `${frontendOnly.status} ${frontendOnly.text.slice(0, 300)}`);
		await checkBackendRuntime(base, fixture, vectors, definition, check, 'Generated Function Runtime (backend)');
		// build.asset-web-integration: the built API reads the Asset Resources copied to its output through IAssetResolver.
		await checkBackendAssets(base, fixture, check, 'Asset (backend, IAssetResolver)');
	});

	await checkStartupRejected('Primitive Library (Application Function with a Core Primitive executor)', shadowApi, `uses the Core Primitive executor 'Linear'`);

	await withRunningApi('Auth (Application Module)', authApi, connection, async base => {
		for (const e of GENERATED_ENDPOINTS) {
			const r = await request(base, e.method, e.path, {}, e.body);
			check(`Auth (Application Module): unauthenticated ${e.method} ${e.path} -> 401`, r.status === 401, `${r.status} ${r.text.slice(0, 200)}`);
		}
		const me = await request(base, 'GET', '/api/application/me');
		check('Auth (Application Module): unauthenticated Application endpoint -> 401 (FallbackPolicy)', me.status === 401, String(me.status));
		const token = await request(base, 'POST', '/api/application/token');
		check('Auth (Application Module): Application AllowAnonymous endpoint issues a token -> 200', token.status === 200, `${token.status} ${token.text.slice(0, 200)}`);
		const bearer = token.status === 200 ? { Authorization: `Bearer ${JSON.parse(token.text).accessToken}` } : {};
		for (const e of GENERATED_ENDPOINTS) {
			const r = await request(base, e.method, e.path, bearer, e.body);
			check(`Auth (Application Module): authenticated ${e.method} ${e.path} reaches the endpoint -> ${e.reached}`, r.status === e.reached, `${r.status} ${r.text.slice(0, 200)}`);
		}
		const meAuthenticated = await request(base, 'GET', '/api/application/me', bearer);
		check('Auth (Application Module): authenticated Application endpoint -> 200', meAuthenticated.status === 200 && JSON.parse(meAuthenticated.text).name === 'contract', `${meAuthenticated.status} ${meAuthenticated.text}`);
		await checkPreflight('Auth (Application Module)', base);
	});

	// Load reject: a row the backend Plan addresses does not exist -> the API does not start (binding uuid and reason logged).
	database.psql(['-c', `DELETE FROM "items"."runtime_check" WHERE "uuid" = '${fixture.RUNTIME_ROW}'`]);
	await checkStartupRejected('Generated Function Runtime (backend Initial State row missing)', plainApi, fixture.RUNTIME_CHAIN, connection);

	// build.persistence-host-backend: the Save / Load fixture Output on its own PostgreSQL cluster (DDL + Seed applied).
	const persistenceFiles: Record<string, string> = fixture.buildPersistenceFiles();
	const persistenceOut = join(work, 'persistence');
	for (const [path, content] of Object.entries(persistenceFiles)) {
		mkdirSync(dirname(join(persistenceOut, path)), { recursive: true });
		writeFileSync(join(persistenceOut, path), content);
	}
	checkPersistenceOutput(persistenceFiles, check);
	checkBackendHostLibraries(persistenceFiles, check, 'Save / Load (mixed)');
	persistenceDatabase = await startPostgres(join(work, 'postgres-persistence'));
	persistenceDatabase.psql(['-f', join(persistenceOut, '001_init_postgresql.sql')]);
	persistenceDatabase.psql(['-f', join(persistenceOut, '002_seed_data.sql')]);
	const persistencePsql = persistenceDatabase.psql;
	const persistenceApis = { plain: join(work, 'persistence-plain'), named: join(work, 'persistence-named'), policy: join(work, 'persistence-policy') };
	for (const target of Object.values(persistenceApis)) {
		cpSync(join(persistenceOut, 'api'), target, { recursive: true });
		writeFileSync(join(target, 'PrimitiveApplication.Api.csproj'), persistenceFiles['api/PrimitiveApplication.Api.csproj'].replace('../application.definition.json', join(persistenceOut, 'application.definition.json')));
	}
	mkdirSync(join(persistenceApis.named, 'Application'), { recursive: true });
	writeFileSync(join(persistenceApis.named, 'Application', 'ContractScopeModule.cs'), NAMED_SCOPE_MODULE_CS);
	mkdirSync(join(persistenceApis.policy, 'Application'), { recursive: true });
	writeFileSync(join(persistenceApis.policy, 'Application', 'ContractPolicyModule.cs'), POLICY_MODULE_CS);
	await withRunningApi('Persistence Host (application mode)', persistenceApis.plain, persistenceDatabase.connection, async base => {
		await checkPublishedEndpoints(base, request, { runtime: true, persistence: true }, check, 'Save / Load (mixed)');
		await checkBackendPersistence(base, request, persistencePsql, fixture, check, 'Backend Persistence Host');
		await checkPersistenceEndpoint(base, request, persistencePsql, fixture, check, 'Persistence endpoint');
	});
	await withRunningApi('Persistence Host (named mode)', persistenceApis.named, persistenceDatabase.connection, async base => {
		await checkNamedPersistence(base, request, persistencePsql, fixture, check, 'Persistence Scope (named)');
	});
	await withRunningApi('Persistence Host (Application authorization policy)', persistenceApis.policy, persistenceDatabase.connection, async base => {
		await checkPersistenceAuthorization(base, request, persistencePsql, fixture, check, 'Persistence authorization');
	});

	// build.persistence-host-frontend: every Persistence Host Conformance Vector through the endpoint (typescript runner). Each case
	// starts the built API with the Build's Definition of the case (its frontend Save / Load Bindings) on a fresh Storage.
	const vectorBins = { application: join(persistenceApis.plain, 'bin-contract'), named: join(persistenceApis.named, 'bin-contract') };
	const vectorConnection = persistenceDatabase.connection;
	await checkPersistenceVectorsThroughEndpoint(root, fixture, persistencePsql, {
		async start(mode, definition) {
			writeFileSync(join(vectorBins[mode], 'application.definition.json'), definition);
			return startApi(`Persistence Host Conformance Vectors (${mode})`, vectorBins[mode], vectorConnection);
		},
	}, check, 'Persistence Host Conformance Vectors (typescript Frontend Persistence Host through POST /api/runtime/persistence)');

	// library.host-storage-build-integration (Issue #371): Save / Load Bindings in one Context only. Both start on the same Storage; then
	// the row of the Initial State is deleted, which only an API that Loads a backend Plan notices.
	const single = (['frontend', 'backend'] as const).map(context => {
		const name = `Save / Load (${context} only)`;
		const singleFiles: Record<string, string> = fixture.buildPersistenceFiles([], false, [context]);
		const out = join(work, `persistence-${context}`);
		for (const [path, content] of Object.entries(singleFiles)) {
			mkdirSync(dirname(join(out, path)), { recursive: true });
			writeFileSync(join(out, path), content);
		}
		checkBackendHostLibraries(singleFiles, check, name);
		return { context, name, api: join(out, 'api') };
	});
	for (const { context, name, api } of single) {
		await withRunningApi(name, api, vectorConnection, base => checkPublishedEndpoints(base, request, { runtime: context === 'backend', persistence: context === 'frontend' }, check, name));
	}
	persistencePsql(['-c', `DELETE FROM "items"."save_check" WHERE "uuid" = '${fixture.PERSISTENCE_ROW}'`]);
	const [frontendOnlySave, backendOnlySave] = single;
	await withRunningApi(`${frontendOnlySave.name}, Initial State row missing`, frontendOnlySave.api, vectorConnection, async base => {
		const save = { binding_uuid: fixture.PERSISTENCE_FRONTEND_SAVE, operation: 'save', key: fixture.PERSISTENCE_FRONTEND_KEY, data: 'frontend-only' };
		const r = await request(base, 'POST', '/api/runtime/persistence', {}, { requests: [save] });
		check(`${frontendOnlySave.name}: no backend Plan is Loaded, so the API starts without the Initial State row and performs a Save`, r.status === 200 && JSON.parse(r.text).results[0].status === 'ok', `${r.status} ${r.text.slice(0, 300)}`);
	});
	await checkStartupRejected(`${backendOnlySave.name}, Initial State row missing`, backendOnlySave.api, fixture.PERSISTENCE_BACKEND_SAVE, vectorConnection);

	console.log(failures === 0 ? '\nContract OK' : `\nContract FAILED: ${failures} check(s)`);
	process.exitCode = failures === 0 ? 0 : 1;
} catch (error: any) {
	console.error(String(error?.stack ?? error));
	process.exitCode = 1;
} finally {
	database?.stop();
	persistenceDatabase?.stop();
	rmSync(work, { recursive: true, force: true });
}
