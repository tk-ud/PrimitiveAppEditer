#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Deploy E2E (completion.end-to-end, Deploy Configuration.md 7.2)
 *  Usage (repo root, after `npm ci`): node --experimental-strip-types tools/primitive-app-editor/e2e/run.ts
 *  Requires Docker Engine + Compose plugin on Linux. The harness (not the Editor) runs compose explicitly.
 *--------------------------------------------------------------------------------------------*/

import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkAssetOutput, checkBackendAssets, checkFrontendAssets } from './asset-check.ts';
import { type IDomRendererCanvas, readRendererCanvasInPage } from './renderer-check.ts';
import { checkBackendRuntime, checkFrontendRuntime, readRows } from './runtime-check.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const work = mkdtempSync(join(tmpdir(), 'pae-e2e-'));
const jsOut = join(work, 'js');
const outDir = join(work, 'app');
const project = 'paee2e';
const PASSWORD = 'e2e-password-not-secret';
const results: { name: string; ok: boolean }[] = [];
/** Opt-in diagnostics directory (PAE_E2E_LOG_DIR): step output and docker logs are written here before teardown. */
const logDir = process.env.PAE_E2E_LOG_DIR ? resolve(process.env.PAE_E2E_LOG_DIR) : '';
if (logDir) { mkdirSync(logDir, { recursive: true }); }

function step(name: string, ok: boolean, detail = '') {
	results.push({ name, ok });
	const line = `${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` - ${detail}` : ''}`;
	console.log(line);
	if (logDir) { appendFileSync(join(logDir, 'steps.log'), `${line}\n`); }
	if (!ok) { throw new Error(`E2E step failed: ${name}`); }
}

function run(cmd: string, args: string[], options: object = {}) {
	return spawnSync(cmd, args, { encoding: 'utf8', ...options });
}

function compose(composeFile: string, ...args: string[]) {
	return run('docker', ['compose', '-p', project, '-f', composeFile, ...args], { cwd: outDir, env: { ...process.env, DB_PASSWORD: PASSWORD } });
}

/** Docker Hub may be rate limited; fall back to the ECR public mirror for library images and retag. */
function ensureImage(image: string) {
	if (run('docker', ['image', 'inspect', image]).status === 0) { return; }
	if (run('docker', ['pull', image]).status === 0) { return; }
	for (const prefix of ['mirror.gcr.io/library', 'public.ecr.aws/docker/library']) {
		const mirror = `${prefix}/${image}`;
		if (run('docker', ['pull', mirror]).status === 0) { run('docker', ['tag', mirror, image]); return; }
	}
}

async function waitFor<T>(label: string, probe: () => Promise<T | undefined>, attempts = 60): Promise<T> {
	for (let i = 0; i < attempts; i++) {
		try { const value = await probe(); if (value) { return value; } } catch { /* retry */ }
		await new Promise(r => setTimeout(r, 2000));
	}
	throw new Error(`timeout waiting for ${label}`);
}

async function api(path: string, init?: RequestInit): Promise<{ status: number; body: any; type: string }> {
	const response = await fetch(`http://localhost:8080${path}`, init);
	const text = await response.text();
	let body: any; try { body = JSON.parse(text); } catch { body = text; }
	return { status: response.status, body, type: response.headers.get('content-type') ?? '' };
}

/** JSON text with object keys sorted: jsonb does not keep object key order, so json values are compared by content. */
const canonical = (value: unknown): string => JSON.stringify(value, (_key, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : v);

/** The Primitive Library Conformance vectors the fixture binds (App Editer.md 31. Primitive Library Integration). */
function readVectors(): Record<string, unknown[]> {
	const dir = join(root, 'src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/vectors');
	return Object.fromEntries(['linear', 'filter'].map(file => {
		const vector = JSON.parse(readFileSync(join(dir, `${file}.json`), 'utf8'));
		return [vector.executor, vector.cases];
	}));
}

/**
 * Opens the Application page /function-check in Chromium (Playwright) and returns the results its useEffect computed in the
 * browser, with every request URL the page made. PAE_E2E_CHROMIUM may point at a preinstalled Chromium executable.
 */
async function evaluateInBrowser(url: string, id = 'function-results'): Promise<{ results: any; requests: string[] }> {
	const { chromium }: any = await import('playwright');
	const browser = await chromium.launch(process.env.PAE_E2E_CHROMIUM ? { executablePath: process.env.PAE_E2E_CHROMIUM } : {});
	try {
		const page = await browser.newPage();
		const requests: string[] = [];
		page.on('request', (r: any) => requests.push(r.url()));
		await page.goto(url, { waitUntil: 'networkidle' });
		await page.waitForFunction((element: string) => document.getElementById(element)?.textContent !== 'pending', id, { timeout: 60_000 });
		const text = await page.textContent(`#${id}`);
		return { results: JSON.parse(text ?? '[]'), requests };
	} finally {
		await browser.close();
	}
}

/** Opens a page of the generated UI in Chromium and reads its Renderer Canvas from the DOM markers. */
async function renderedCanvas(url: string): Promise<IDomRendererCanvas> {
	const { chromium }: any = await import('playwright');
	const browser = await chromium.launch(process.env.PAE_E2E_CHROMIUM ? { executablePath: process.env.PAE_E2E_CHROMIUM } : {});
	try {
		const page = await browser.newPage();
		await page.goto(url, { waitUntil: 'networkidle' });
		await page.waitForFunction(() => document.querySelector('[data-pae-renderer-canvas], [data-pae-runtime-error]') !== null, undefined, { timeout: 60_000 });
		return await page.evaluate(readRendererCanvasInPage);
	} finally {
		await browser.close();
	}
}

const json = (method: string, body: unknown) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/** Capture `compose ps -a` and logs of all services (including build output of a failed step) before teardown. */
function captureDiagnostics(composeFile: string, error: string, buildOutput: string) {
	if (!logDir) { return; }
	const write = (name: string, r: { stdout?: string | null; stderr?: string | null }) => writeFileSync(join(logDir, name), `${r.stdout ?? ''}${r.stderr ?? ''}`);
	writeFileSync(join(logDir, 'error.log'), error);
	if (buildOutput) { writeFileSync(join(logDir, 'compose-build.log'), buildOutput); }
	if (composeFile) {
		write('compose-ps.log', compose(composeFile, 'ps', '-a'));
		write('compose-logs.log', compose(composeFile, 'logs', '--no-color', '--timestamps'));
	}
}

let composeFile = '';
let buildOutput = '';
try {
	// 1. Build Validation -> Application Output; 2. Dockerfile / Compose scaffold (never overwrites).
	const tsc = run(join(root, 'node_modules/.bin/tsc'), ['--outDir', jsOut, '--rootDir', root, '--module', 'esnext', '--target', 'es2022', '--moduleResolution', 'bundler', '--skipLibCheck', '--noEmitOnError', 'false', '--experimentalDecorators', '--types', 'node', join(root, 'tools/primitive-app-editor/e2e/fixture.ts')]);
	const fixtureJs = join(jsOut, 'tools/primitive-app-editor/e2e/fixture.js');
	// tsc reports type errors of unrelated Code OSS sources (non-zero status); only a missing emit is a harness failure.
	step('Fixture compiles (tsc emit)', existsSync(fixtureJs), existsSync(fixtureJs) ? '' : `${tsc.status}: ${(tsc.stdout ?? '')}${(tsc.stderr ?? '')}`.slice(-800));
	writeFileSync(join(jsOut, 'package.json'), '{"type":"module"}');
	const fixture: any = await import(pathToFileURL(fixtureJs).href);
	const { buildDeployFiles, functionChecks, BIND, FRONTEND_ONLY } = fixture;
	const vectors = readVectors();
	const { checks } = functionChecks(vectors);
	const first = buildDeployFiles([], vectors);
	step('Build Validation succeeds and Application Output + Scaffold are generated', Object.keys(first.files).length > 10 && first.files['001_init_postgresql.sql'] !== undefined, `${Object.keys(first.files).length} files`);
	const second = buildDeployFiles(Object.keys(first.files), vectors);
	step('Re-scaffold with existing files yields sequenced names and the same input is deterministic', second.compose === 'compose-001.yml' && JSON.stringify(buildDeployFiles([], vectors).files) === JSON.stringify(first.files), second.compose);
	// App Editer.md 31. Primitive Library Integration: no hand-written C# Function; the Library is copied per Execution Context.
	step('Primitive Library: Core Primitives have no Application Function; csharp / typescript Library copied (api/PrimitiveLibrary/, ui/lib/primitive-library/)',
		!Object.entries(first.files).some(([p, content]) => p.startsWith('api/Application/') && (content as string).includes('IApplicationFunction'))
		&& ['api/PrimitiveLibrary/Linear.cs', 'api/PrimitiveLibrary/Filter.cs', 'api/PrimitiveLibrary/Support.cs', 'ui/lib/primitive-library/linear.ts', 'ui/lib/primitive-library/filter.ts', 'ui/lib/primitive-library/support.ts', 'ui/lib/functions.ts'].every(p => first.files[p] !== undefined),
		`${checks.length} vector checks`);
	for (const [path, content] of Object.entries(first.files)) {
		mkdirSync(dirname(join(outDir, path)), { recursive: true });
		writeFileSync(join(outDir, path), content as string);
	}
	// 11. Asset Resource Integration: the Asset Resources are written byte for byte (the bytes the Manifest hashed).
	for (const [path, bytes] of Object.entries(first.assets as Record<string, Uint8Array>)) {
		mkdirSync(dirname(join(outDir, path)), { recursive: true });
		writeFileSync(join(outDir, path), bytes);
	}
	checkAssetOutput(first, buildDeployFiles([], vectors), fixture, step, root);
	composeFile = first.compose;
	step('Editor-independent Output excludes Editor modules', !Object.keys(first.files).some(p => p.includes('vs/workbench')));

	// 3. `docker compose -f <YAML> config` (password supplied via environment, never embedded).
	step('docker compose -f <YAML> config succeeds', compose(composeFile, 'config', '-q').status === 0);
	step('Secrets are not embedded in generated files', !(Object.values(first.files) as string[]).some(c => c.includes(PASSWORD)));

	// 4. Explicit build / up -d by the harness (the Editor never runs them).
	for (const image of ['postgres:16.4', 'node:20.15-alpine']) { ensureImage(image); }
	const build = compose(composeFile, 'build');
	buildOutput = `${build.stdout ?? ''}${build.stderr ?? ''}`;
	step('docker compose build succeeds', build.status === 0, build.status === 0 ? '' : (build.stderr ?? '').slice(-800));
	const up = compose(composeFile, 'up', '-d');
	step('docker compose up -d succeeds', up.status === 0, up.status === 0 ? '' : (up.stderr ?? '').slice(-800));

	// 5. DDL applied / Seed loaded; 6. API health, CRUD, validation, DB connection.
	const definition = await waitFor('API /api/definition', async () => { const r = await api('/api/definition'); return r.status === 200 ? r.body : undefined; });
	step('API health: /api/definition returns the Application Definition', Array.isArray(definition.tables) && definition.tables.some((t: any) => t.name === 'player'));
	const rows = await waitFor('seed rows', async () => { const r = await api('/api/tables/items/player'); return r.status === 200 && r.body.length > 0 ? r.body : undefined; });
	step('PostgreSQL DDL applied and Seed loaded (DB connection)', rows.some((r: any) => JSON.stringify(r).includes('seed-player')), `${rows.length} row(s)`);
	const created = await api('/api/tables/items/player', json('POST', { label: 'e2e-created', fatigue: 2.5 }));
	step('CRUD: create returns 201 with uuid', created.status === 201 && typeof created.body.uuid === 'string');
	const uuid = created.body.uuid;
	const fetched = await api(`/api/tables/items/player/${uuid}`);
	step('CRUD: read returns the created row', fetched.status === 200 && JSON.stringify(fetched.body).includes('e2e-created'));
	const updated = await api(`/api/tables/items/player/${uuid}`, json('PUT', { fatigue: 9 }));
	const afterUpdate = await api(`/api/tables/items/player/${uuid}`);
	step('CRUD: update persists', updated.status < 300 && afterUpdate.body.fatigue === 9, `fatigue=${afterUpdate.body.fatigue}`);
	const invalid = await api('/api/tables/items/player', json('POST', { fatigue: 'not-a-number' }));
	step('Validation: invalid input is 400 problem+json, not 500', invalid.status === 400 && invalid.type.includes('application/problem+json') && invalid.body.errors !== undefined);
	// Value conformance (App Editer.md 31. Request Validation / 8. Date / Timestamp / 11. Usage).
	const seeded = rows.find((r: any) => r.label === 'seed-player');
	step('Seed: timestamp is stored as UTC and returned as UTC ISO 8601 (Z)', seeded?.happened_at === '2026-12-01T01:00:00Z', `happened_at=${seeded?.happened_at}`);
	step('Seed: json is returned as a JSON value and date as YYYY-MM-DD', canonical(seeded?.payload) === canonical({ level: 3, tags: ['a'] }) && seeded?.day === '2026-12-01', `payload=${JSON.stringify(seeded?.payload)} day=${seeded?.day}`);
	const badValues = await api('/api/tables/items/player', json('POST', { label: 'bad', status: 'unknown', happened_at: '2026-12-01T10:00:00', day: '2026-12-01T00:00:00Z' }));
	step('Validation: enum outside values, zone-less timestamp and date with a time part are 400 in one response',
		badValues.status === 400 && badValues.type.includes('application/problem+json') && ['status', 'happened_at', 'day'].every(k => badValues.body.errors?.[k] !== undefined), JSON.stringify(badValues.body.errors));
	for (const payload of [[1, 'two', { three: 3 }], 'scalar', 42, { nested: { ok: true } }]) {
		const made = await api('/api/tables/items/player', json('POST', { label: 'conform', status: 'retired', payload, happened_at: '2026-12-01T10:00:00.5+09:00', day: '2026-02-28' }));
		const read = await api(`/api/tables/items/player/${made.body?.uuid}`);
		step(`Round trip: json ${JSON.stringify(payload)} / enum / timestamp (normalized to UTC) / date`, made.status === 201 && canonical(read.body.payload) === canonical(payload) && read.body.status === 'retired'
			&& read.body.happened_at === '2026-12-01T01:00:00.5Z' && read.body.day === '2026-02-28', JSON.stringify(read.body));
		await api(`/api/tables/items/player/${made.body?.uuid}`, { method: 'DELETE' });
	}
	// 8. Array / 8. Unique: seeded array values, array round trip, per-element 400, unique violation 409.
	step('Seed: array values are returned as JSON arrays (timestamp elements in UTC)', JSON.stringify(seeded?.scores) === '[3,1]' && JSON.stringify(seeded?.tags) === '["active"]' && JSON.stringify(seeded?.seen) === '["2026-12-01T01:00:00Z"]' && seeded?.code === 'P-1',
		`scores=${JSON.stringify(seeded?.scores)} tags=${JSON.stringify(seeded?.tags)} seen=${JSON.stringify(seeded?.seen)} code=${seeded?.code}`);
	const arrays = await api('/api/tables/items/player', json('POST', { label: 'arrays', code: 'P-2', scores: [], tags: ['retired', 'active'], seen: ['2026-12-01T10:00:00.5+09:00', '2026-12-02T00:00:00Z'] }));
	const arraysRead = await api(`/api/tables/items/player/${arrays.body?.uuid}`);
	step('Round trip: array (empty int / enum / timestamp elements normalized to UTC)', arrays.status === 201 && JSON.stringify(arraysRead.body.scores) === '[]' && JSON.stringify(arraysRead.body.tags) === '["retired","active"]'
		&& JSON.stringify(arraysRead.body.seen) === '["2026-12-01T01:00:00.5Z","2026-12-02T00:00:00Z"]', JSON.stringify(arraysRead.body));
	const badArray = await api('/api/tables/items/player', json('POST', { label: 'bad-array', scores: [1, null], tags: ['unknown'] }));
	step('Validation: null element / enum element outside values are 400 problem+json', badArray.status === 400 && badArray.type.includes('application/problem+json') && ['scores', 'tags'].every(k => badArray.body.errors?.[k] !== undefined), JSON.stringify(badArray.body.errors));
	const duplicate = await api('/api/tables/items/player', json('POST', { label: 'dup', code: 'P-1' }));
	step('Unique: duplicate value on POST is 409 problem+json with the column error', duplicate.status === 409 && duplicate.type.includes('application/problem+json') && duplicate.body.errors?.code !== undefined, `${duplicate.status} ${JSON.stringify(duplicate.body)}`);
	const duplicateUpdate = await api(`/api/tables/items/player/${arrays.body?.uuid}`, json('PUT', { code: 'P-1' }));
	step('Unique: duplicate value on PUT is 409 problem+json; null is never a duplicate', duplicateUpdate.status === 409 && duplicateUpdate.body.errors?.code !== undefined
		&& (await api(`/api/tables/items/player/${arrays.body?.uuid}`, json('PUT', { code: null }))).status === 204, `${duplicateUpdate.status} ${JSON.stringify(duplicateUpdate.body)}`);
	await api(`/api/tables/items/player/${arrays.body?.uuid}`, { method: 'DELETE' });
	const keep = await api('/api/tables/items/player', json('POST', { label: 'persist-me' }));
	const removed = await api(`/api/tables/items/player/${uuid}`, { method: 'DELETE' });
	step('CRUD: delete removes the row', removed.status < 300 && (await api(`/api/tables/items/player/${uuid}`)).status === 404);

	// 7. Next.js UI renders API results: the generated page Loads the Frontend Runtime Host (Initial State read through the API) and its
	// Renderer Canvas draws the Gauge Renderer Binding of the seeded player row (31. Renderer Library Integration).
	await waitFor('UI', async () => (await fetch('http://localhost:3000/')).status === 200 ? true : undefined);
	const canvas = await renderedCanvas('http://localhost:3000/');
	const seededGauge = canvas.items.find(item => item.executor === 'Gauge');
	step('Next.js UI is served and renders API data (Renderer Canvas: Gauge of the seeded row)', canvas.canvas && seededGauge?.text === '4242.5' && seededGauge.gauge_ratio === 1 && !canvas.json, JSON.stringify(canvas).slice(0, 400));

	// 31. Primitive Library Integration: the same bindings in the backend (C# API) and the frontend (browser, local evaluation).
	const backend: unknown[] = [];
	for (const c of checks) {
		const r = await api(`/api/functions/${c.binding}`, json('POST', c.args));
		backend.push(r.status === 200 ? { ok: true, value: r.body } : { ok: false, status: r.status });
		step(`Primitive Library (backend, C# API): ${c.name}`, c.expect.error ? r.status === 400 && r.type.includes('application/problem+json') : r.status === 200 && canonical(r.body) === canonical(c.expect.value), `${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
	}
	const frontendOnly = await api(`/api/functions/${FRONTEND_ONLY}`, json('POST', { x: 1 }));
	step('Primitive Library (backend): a frontend-only binding is 404 ProblemDetails', frontendOnly.status === 404 && frontendOnly.type.includes('application/problem+json'), `${frontendOnly.status}`);
	const browser = await evaluateInBrowser('http://localhost:3000/function-check');
	step('Primitive Library (frontend): /function-check evaluates in the browser with no request to the API (no fetch / HTTP for Primitives)',
		browser.results.length === checks.length + 1 && !browser.requests.some(u => u.includes(':8080') || u.includes('/api/functions')), browser.requests.join(' '));
	checks.forEach((c: any, i: number) => {
		const result = browser.results[i];
		step(`Primitive Library (frontend, browser): ${c.name}`, c.expect.error ? result?.ok === false : result?.ok === true && canonical(result.value) === canonical(c.expect.value), JSON.stringify(result).slice(0, 200));
		const b: any = backend[i];
		step(`Primitive Library: frontend and backend agree: ${c.name}`, c.expect.error ? result?.ok === false && b.ok === false : canonical(result.value) === canonical(b.value));
	});
	step('Primitive Library (frontend): a backend-only binding is not evaluated in the frontend', browser.results.at(-1)?.ok === false && String(browser.results.at(-1)?.error).includes(`'${BIND}' is not executed in the frontend`), JSON.stringify(browser.results.at(-1)));

	// 10. Generated Function Runtime (App Editer.md 31.): the Editor is not running; the generated Runtime of each Context executes the
	// fixture's function_output chain and its results equal the Editor Runtime for the same Definition / Initial State / Frame Inputs.
	const runtimeFiles = ['ui/lib/runtime/runtime.ts', 'ui/lib/runtime/application.ts', 'ui/lib/primitive-host/host.ts', 'ui/lib/primitive-host/load.ts', 'ui/lib/function-runtime.ts', 'ui/application.definition.json', 'api/RuntimeCore/RuntimeInstance.cs', 'api/RuntimeCore/RuntimeApplication.cs', 'api/PrimitiveHost/BackendRuntimeHost.cs', 'api/PrimitiveStorage/Port/StoragePort.cs', 'api/PrimitiveStorage/PostgreSql/PostgreSqlStorage.cs'];
	step('Generated Function Runtime: typescript / csharp Runtime Library and Host / Storage Libraries in the Output (ui/lib/runtime/, ui/lib/primitive-host/, api/RuntimeCore/, api/PrimitiveHost/, api/PrimitiveStorage/)', runtimeFiles.every(p => first.files[p] !== undefined), runtimeFiles.filter(p => first.files[p] === undefined).join(', '));
	const applicationCode = Object.keys(first.files).filter(p => p.startsWith('ui/app/runtime-check/') || p.startsWith('ui/application/')).map(p => first.files[p] as string).join('\n');
	step('Generated Function Runtime: the Application code has no hand-written Execution Plan / Source Resolve / Target Merge', !/loadRuntime|executeFrame|ExecutionPlan|initialStateRowsOf|runtimeDefinitionOf|merge|new Runtime\(/i.test(applicationCode));
	const definitionFile = JSON.parse(first.files['application.definition.json'] as string);
	const runtimeRows = await readRows('http://localhost:8080', definitionFile);
	const runtimeCheck = (name: string, ok: boolean, detail = '') => step(name, ok, detail);
	await checkBackendRuntime('http://localhost:8080', fixture, vectors, definitionFile, runtimeCheck, 'Generated Function Runtime (backend, POST /api/runtime/frame)');
	const runtimePage = await evaluateInBrowser('http://localhost:3000/runtime-check', 'runtime-results');
	checkFrontendRuntime(runtimePage.results, runtimeRows, fixture, vectors, runtimeCheck, 'Generated Function Runtime (frontend, browser step / start)');
	step('Generated Function Runtime (frontend): the browser requested only the generated Table read API (Initial State), never a frame / function endpoint',
		runtimePage.requests.filter(u => u.includes(':8080')).every(u => u.includes('/api/tables/')), runtimePage.requests.filter(u => u.includes(':8080')).join(' '));
	const backendInitial = fixture.editorRuntimeFrames(vectors, 'backend', runtimeRows, []).initial;

	// 11. Asset Resource Integration (App Editer.md 31.): with the Editor not running, the bytes reached through the generated UI's
	// resolveAsset(uuid).url and the generated API's IAssetResolver.OpenRead equal the Manifest sha256 and the Working Directory source.
	await checkBackendAssets('http://localhost:8080', fixture, step, 'Asset (backend, IAssetResolver)');
	const assetPage = await evaluateInBrowser('http://localhost:3000/asset-check', 'asset-results');
	await checkFrontendAssets('http://localhost:3000', assetPage, canvas, fixture, step, 'Asset (frontend, resolveAsset)');

	// 8. Application keeps running with no Editor process: the harness holds no Editor module state after this point.
	step('Application is standalone (compose services run without the Editor)', compose(composeFile, 'ps', '--status', 'running', '-q').stdout.trim().split('\n').length >= 3);

	// 9. Stop and restart: named volume keeps data.
	step('docker compose stop succeeds', compose(composeFile, 'stop').status === 0);
	step('docker compose start succeeds', compose(composeFile, 'start').status === 0);
	const persisted = await waitFor('persisted rows after restart', async () => { const r = await api('/api/tables/items/player'); return r.status === 200 && r.body.length > 0 ? r.body : undefined; });
	step('Persisted data survives stop / restart', JSON.stringify(persisted).includes('persist-me') && keep.status === 201);
	// 31. Generated Function Runtime: Runtime State is transient; the restarted API Loads the Initial State again.
	const reloaded = await waitFor('backend Runtime State after restart', async () => { const r = await api('/api/runtime/state'); return r.status === 200 ? r.body : undefined; });
	step('Generated Function Runtime (backend): after restart the Runtime State is the Initial State again (never persisted)',
		canonical(fixture.comparableFrame(false, undefined, reloaded).state) === canonical(backendInitial), canonical(reloaded.entities).slice(0, 400));
	console.log(`\nE2E OK: ${results.length} checks passed`);
} catch (error: any) {
	console.error(String(error?.stack ?? error));
	captureDiagnostics(composeFile, String(error?.stack ?? error), buildOutput);
	process.exitCode = 1;
} finally {
	if (composeFile) { compose(composeFile, 'down', '-v', '--remove-orphans'); }
	rmSync(work, { recursive: true, force: true });
}
