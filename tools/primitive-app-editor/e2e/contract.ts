#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - generated C# contract test (build.web-program-value-conformance, registry.column-unique-array)
 *  Usage (repo root, after `npm ci`): node --experimental-strip-types tools/primitive-app-editor/e2e/contract.ts
 *  Requires the .NET 8 SDK (NuGet restore of Npgsql). No Docker / PostgreSQL: the generated Request Validation
 *  and Response Value code is compiled as is and exercised against the generated Application Definition.
 *  Specification: App Editer.md 31. Request Validation / 8. Date / Timestamp / 11. Usage / 8. Array / 8. Unique.
 *--------------------------------------------------------------------------------------------*/

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const work = mkdtempSync(join(tmpdir(), 'pae-contract-'));
const jsOut = join(work, 'js');
const outDir = join(work, 'app');
let failures = 0;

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
	const { buildDeployFiles }: any = await import(pathToFileURL(fixtureJs).href);
	const { files } = buildDeployFiles();
	for (const [path, content] of Object.entries(files as Record<string, string>)) {
		mkdirSync(dirname(join(outDir, path)), { recursive: true });
		writeFileSync(join(outDir, path), content);
	}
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
	console.log(failures === 0 ? '\nContract OK' : `\nContract FAILED: ${failures} check(s)`);
	process.exitCode = failures === 0 ? 0 : 1;
} catch (error: any) {
	console.error(String(error?.stack ?? error));
	process.exitCode = 1;
} finally {
	rmSync(work, { recursive: true, force: true });
}
