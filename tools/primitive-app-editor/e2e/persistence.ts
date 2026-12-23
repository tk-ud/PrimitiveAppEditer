#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Save / Load E2E (build.persistence-host-frontend, Deploy Configuration.md 7.2 step 13)
 *  Usage (repo root, after `npm ci` and `npx playwright install chromium`):
 *    node --experimental-strip-types tools/primitive-app-editor/e2e/persistence.ts
 *  Requires Docker Engine + Compose plugin on Linux. The harness (not the Editor) runs compose explicitly; the Editor is not running.
 *  Specification: App Editer.md 31. Persistence Host (Frontend / Backend Persistence Host, Persistence Scope), 22. Persistence Result
 *  Reflection. The database volume is kept for the whole run: recreating it, or reading the Editor DB, is never counted as success
 *  (the Editor Preview reference below only gives the expected frames; every success is read from the generated Application).
 *--------------------------------------------------------------------------------------------*/

import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { canonical, readRows } from './runtime-check.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const work = mkdtempSync(join(tmpdir(), 'pae-persistence-'));
const jsOut = join(work, 'js');
const outDir = join(work, 'app');
const project = 'paepersistence';
const PASSWORD = 'e2e-password-not-secret';
const API = 'http://localhost:8080';
const UI = 'http://localhost:3000';
const PERSISTENCE = '/api/runtime/persistence';
const logDir = process.env.PAE_E2E_LOG_DIR ? resolve(process.env.PAE_E2E_LOG_DIR, 'persistence') : '';
if (logDir) { mkdirSync(logDir, { recursive: true }); }
const results: { name: string; ok: boolean }[] = [];

function step(name: string, ok: boolean, detail = '') {
	results.push({ name, ok });
	const line = `${ok ? 'PASS' : 'FAIL'}  ${name}${detail && !ok ? ` - ${detail}` : ''}`;
	console.log(line);
	if (logDir) { appendFileSync(join(logDir, 'steps.log'), `${line}${detail && ok ? ` - ${detail}` : ''}\n`); }
	if (!ok) { throw new Error(`Save / Load E2E step failed: ${name}`); }
}

function run(cmd: string, args: string[], options: object = {}) {
	return spawnSync(cmd, args, { encoding: 'utf8', ...options });
}

const output = (r: { stdout?: string | null; stderr?: string | null }) => `${r.stdout ?? ''}${r.stderr ?? ''}`;

let composeFile = '';
function compose(...args: string[]) {
	return run('docker', ['compose', '-p', project, '-f', composeFile, ...args], { cwd: outDir, timeout: 1_200_000, env: { ...process.env, DB_PASSWORD: PASSWORD } });
}

/** Docker Hub may be rate limited; fall back to public mirrors for library images and retag. */
function ensureImage(image: string) {
	if (run('docker', ['image', 'inspect', image]).status === 0) { return; }
	if (run('docker', ['pull', image]).status === 0) { return; }
	for (const prefix of ['mirror.gcr.io/library', 'public.ecr.aws/docker/library']) {
		const mirror = `${prefix}/${image}`;
		if (run('docker', ['pull', mirror]).status === 0) { run('docker', ['tag', mirror, image]); return; }
	}
}

async function waitFor<T>(label: string, probe: () => Promise<T | undefined>, attempts = 90): Promise<T> {
	for (let i = 0; i < attempts; i++) {
		try { const value = await probe(); if (value) { return value; } } catch { /* retry */ }
		await new Promise(r => setTimeout(r, 2000));
	}
	throw new Error(`timeout waiting for ${label}`);
}

async function api(path: string, init: RequestInit = {}): Promise<{ status: number; body: any; type: string }> {
	const response = await fetch(`${API}${path}`, init);
	const text = await response.text();
	let body: any; try { body = JSON.parse(text); } catch { body = text; }
	return { status: response.status, body, type: response.headers.get('content-type') ?? '' };
}

const post = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

interface IStorage { readonly events: number; readonly current: readonly { readonly uuid: string; readonly saveId: string; readonly key: string; readonly data: unknown }[] }

/** logs.savedata / registry.current of the deployed PostgreSQL (psql inside the database container). */
function storage(): IStorage {
	const psql = (sql: string) => {
		const r = compose('exec', '-T', 'database', 'psql', '-U', 'application', '-d', 'application', '-At', '-v', 'ON_ERROR_STOP=1', '-c', sql);
		if (r.status !== 0) { throw new Error(`psql failed: ${output(r)}`); }
		return (r.stdout ?? '').trim();
	};
	return {
		events: Number(psql('SELECT count(*) FROM "logs"."savedata"')),
		current: JSON.parse(psql(`SELECT coalesce(json_agg(json_build_object('uuid', "uuid", 'saveId', "saveId", 'key', "key", 'data', "data") ORDER BY "key"), '[]'::json) FROM "registry"."current"`)),
	};
}

const rowOf = (state: IStorage, key: string) => state.current.find(row => row.key === key);

/** Opens /persistence-check in Chromium and returns what the page computed in the browser, with every request URL it made. */
async function persistencePage(query: string): Promise<{ results: any; requests: string[] }> {
	const { chromium }: any = await import('playwright');
	const browser = await chromium.launch(process.env.PAE_E2E_CHROMIUM ? { executablePath: process.env.PAE_E2E_CHROMIUM } : {});
	try {
		const page = await browser.newPage();
		const requests: string[] = [];
		page.on('request', (r: any) => requests.push(`${r.method()} ${r.url()}`));
		await page.goto(`${UI}/persistence-check${query}`, { waitUntil: 'networkidle' });
		await page.waitForFunction(() => document.getElementById('persistence-results')?.textContent !== 'pending', undefined, { timeout: 90_000 });
		return { results: JSON.parse(await page.textContent('#persistence-results') ?? '{}'), requests };
	} finally {
		await browser.close();
	}
}

/** An Editor project.sqlite Save Data schema (Editor DDL 001_savedata.sql) on node:sqlite: the Editor Preview Host's Storage. */
async function editorDatabase(fixture: any) {
	const { DatabaseSync }: any = await import('node:sqlite');
	const db = new DatabaseSync(':memory:');
	db.exec(fixture.editorDdlResources.find((resource: any) => resource.name === '001_savedata.sql').sql);
	const statements = {
		exec: async (sql: string) => { db.exec(sql); },
		run: async (sql: string, params: unknown[] = []) => ({ changes: Number(db.prepare(sql).run(...params).changes) }),
		get: async (sql: string, params: unknown[] = []) => db.prepare(sql).get(...params),
		all: async (sql: string, params: unknown[] = []) => db.prepare(sql).all(...params),
	};
	return {
		async transaction<T>(work: (s: typeof statements) => Promise<T>): Promise<T> {
			db.exec('BEGIN');
			try { const value = await work(statements); db.exec('COMMIT'); return value; } catch (error) { db.exec('ROLLBACK'); throw error; }
		},
	};
}

/** Compares a browser run (/persistence-check) with the Editor Preview run of the same Frame Input sequence. */
function compareFrontend(page: any, expected: { initial: any; frames: any[] }, fixture: any, label: string) {
	step(`${label}: /persistence-check Loaded the frontend Runtime and executed every step`, page && !page.error && Array.isArray(page.stepped) && page.stepped.length === expected.frames.length, JSON.stringify(page).slice(0, 400));
	step(`${label}: the Loaded Runtime State equals the Editor Preview Initial State`, canonical(fixture.comparableFrame(false, undefined, page.initial).state) === canonical(expected.initial), canonical(page.initial).slice(0, 400));
	page.stepped.forEach((frame: any, i: number) => {
		const actual = fixture.comparableFrame(frame.ok, frame.result, frame.state);
		step(`${label}: step #${i + 1} equals the Editor Preview (Frame Result + Save / Load targets)`, canonical(actual) === canonical(expected.frames[i]), `${canonical(actual).slice(0, 700)}\n  vs ${canonical(expected.frames[i]).slice(0, 700)}`);
	});
	step(`${label}: no browser storage is used (localStorage / sessionStorage empty)`, page.browserStorage?.local === 0 && page.browserStorage?.session === 0, JSON.stringify(page.browserStorage));
}

/** The backend frames (POST /api/runtime/frame) compared with the Editor Preview run of the same Frame Input sequence. */
async function backendFrames(frames: readonly any[], expected: { initial: any; frames: any[] }, fixture: any, label: string) {
	const initial = await api('/api/runtime/state');
	step(`${label}: the Loaded Runtime State equals the Editor Preview Initial State`, initial.status === 200 && canonical(fixture.comparableFrame(false, undefined, initial.body).state) === canonical(expected.initial), canonical(initial.body).slice(0, 400));
	const observed: any[] = [];
	for (const frame of frames) {
		const r = await api('/api/runtime/frame', post({ progress: frame.progress, input: frame.input, events: frame.events }));
		const state = await api('/api/runtime/state');
		observed.push(r.status === 200 ? { ok: true, result: r.body, state: state.body } : { ok: false, state: state.body });
	}
	observed.forEach((frame, i) => {
		const actual = fixture.comparableFrame(frame.ok, frame.result, frame.state);
		step(`${label}: POST /api/runtime/frame #${i + 1} equals the Editor Preview (Frame Result + Save / Load targets)`, canonical(actual) === canonical(expected.frames[i]), `${canonical(actual).slice(0, 700)}\n  vs ${canonical(expected.frames[i]).slice(0, 700)}`);
	});
	return observed;
}

function captureDiagnostics(error: string) {
	if (!logDir) { return; }
	writeFileSync(join(logDir, 'error.log'), error);
	if (composeFile) {
		writeFileSync(join(logDir, 'compose-ps.log'), output(compose('ps', '-a')));
		writeFileSync(join(logDir, 'compose-logs.log'), output(compose('logs', '--no-color', '--timestamps')));
	}
}

try {
	// 1. Build Validation -> Application Output (+ Scaffold) of the Save / Load fixture with its Application code (/persistence-check).
	const localTsc = join(root, 'node_modules/.bin/tsc');
	run(existsSync(localTsc) ? localTsc : 'tsc', ['--outDir', jsOut, '--rootDir', root, '--module', 'esnext', '--target', 'es2022', '--moduleResolution', 'bundler', '--skipLibCheck', '--noEmitOnError', 'false', '--experimentalDecorators', '--types', 'node', join(root, 'tools/primitive-app-editor/e2e/fixture.ts')]);
	const fixtureJs = join(jsOut, 'tools/primitive-app-editor/e2e/fixture.js');
	step('Fixture compiles (tsc emit)', existsSync(fixtureJs));
	writeFileSync(join(jsOut, 'package.json'), '{"type":"module"}');
	const fixture: any = await import(pathToFileURL(fixtureJs).href);
	const files: Record<string, string> = fixture.buildPersistenceFiles([], true);
	step('Build is deterministic for the same input', JSON.stringify(fixture.buildPersistenceFiles([], true)) === JSON.stringify(files));
	composeFile = fixture.persistenceComposeFile(files);
	for (const [path, content] of Object.entries(files)) {
		mkdirSync(dirname(join(outDir, path)), { recursive: true });
		writeFileSync(join(outDir, path), content);
	}
	const host = files['ui/lib/function-runtime.ts'] ?? '';
	step('Frontend Persistence Host generated: ui/lib/primitive-host/persistence.ts, bound by ui/lib/function-runtime.ts (POST /api/runtime/persistence)',
		(files['ui/lib/primitive-host/persistence.ts'] ?? '').includes(PERSISTENCE) && host.includes('persistence: createPersistenceTransport(API_BASE, options.init)'));
	step('Backend Persistence Host generated (api/PrimitiveHost/ with POST /api/runtime/persistence, api/PrimitiveStorage/, composed by api/Program.cs)',
		files['api/PrimitiveStorage/PostgreSql/PostgreSqlStorage.cs'] !== undefined && (files['api/PrimitiveHost/PrimitiveHost.cs'] ?? '').includes(`MapPost("${PERSISTENCE}"`) && (files['api/Program.cs'] ?? '').includes('app.MapPrimitiveHost();'));
	const applicationCode = Object.keys(files).filter(path => path.startsWith('ui/app/persistence-check/') || path.startsWith('ui/application/') || path.startsWith('api/Application/')).map(path => files[path]).join('\n');
	step('Application code has no hand-written Core Storage / Persistence Host (no Save Data SQL, endpoint call or browser storage)',
		applicationCode.length > 0 && !/savedata|registry|INSERT|UPSERT|runtime\/persistence|localStorage\.setItem|indexedDB|Npgsql/i.test(applicationCode));
	step('Seed (002_seed_data.sql) carries no Save Data (registry.current / logs.savedata)', !/"registry"\."current"|"logs"\."savedata"/.test(files['002_seed_data.sql'] ?? ''));

	// 3-4. compose config / build / up -d (explicitly, by the harness).
	step('docker compose -f <YAML> config succeeds', compose('config', '-q').status === 0);
	for (const image of ['postgres:16.4', 'node:20.15-alpine']) { ensureImage(image); }
	const build = compose('build');
	step('docker compose build succeeds', build.status === 0, build.status === 0 ? '' : output(build).slice(-1500));
	const up = compose('up', '-d');
	step('docker compose up -d succeeds', up.status === 0, up.status === 0 ? '' : output(up).slice(-800));
	await waitFor('API /api/definition', async () => (await api('/api/definition')).status === 200 ? true : undefined);
	await waitFor('UI', async () => (await fetch(`${UI}/`)).status === 200 ? true : undefined);
	const empty = storage();
	step('PostgreSQL starts without Save Data (no Seed / project.sqlite Save Data copied)', empty.events === 0 && empty.current.length === 0, JSON.stringify(empty));
	const definition = JSON.parse(files['application.definition.json']);
	const rows = await readRows(API, definition);

	// Editor Preview reference (application mode): one Storage per Context, each run a new Runtime over it.
	const editorFrontend = await editorDatabase(fixture);
	const editorBackend = await editorDatabase(fixture);
	const expectFrontend = (frames: readonly unknown[]) => fixture.editorPersistenceRuns('frontend', rows, [frames], editorFrontend).then((runs: any[]) => runs[0]);
	const expectBackend = (frames: readonly unknown[]) => fixture.editorPersistenceRuns('backend', rows, [frames], editorBackend).then((runs: any[]) => runs[0]);

	// 13. Frontend (generated UI, browser): an unsaved key is not_found; Save -> Load; re-Save keeps the uuid.
	const unsaved = await persistencePage('?mode=load');
	compareFrontend(unsaved.results, await expectFrontend(fixture.PERSISTENCE_LOAD_FRAMES), fixture, 'Frontend (unsaved key)');
	step('Frontend: Load of an unsaved key -> not_found, target unchanged (frame diagnostic)',
		unsaved.results.stepped[1].result.diagnostics.some((d: any) => d.binding_uuid === fixture.PERSISTENCE_FRONTEND_LOAD && d.status === 'not_found'), JSON.stringify(unsaved.results.stepped[1].result));
	const first = await persistencePage('');
	compareFrontend(first.results, await expectFrontend(fixture.PERSISTENCE_SAVE_FRAMES), fixture, 'Frontend (Save -> Load)');
	const frontendRow = rowOf(storage(), fixture.PERSISTENCE_FRONTEND_KEY);
	step('Frontend: the Save is stored in PostgreSQL registry.current (application scope: stored key = Binding key)', frontendRow !== undefined && canonical(frontendRow.data) === canonical(fixture.PERSISTENCE_SEED_DATA), JSON.stringify(frontendRow));
	const loadedColumn = (state: any) => state.entities.find((entity: any) => entity.row_uuid === fixture.PERSISTENCE_ROW)?.properties?.[fixture.PERSISTENCE_FRONTEND_LOADED];
	step('Frontend: the Load value is reflected into the target in the frame after the Request (step N -> N+1)',
		loadedColumn(first.results.stepped[1].state) === null && canonical(loadedColumn(first.results.stepped[2].state)) === canonical(fixture.PERSISTENCE_SEED_DATA), JSON.stringify(first.results.stepped.map((frame: any) => loadedColumn(frame.state))));
	const looped: any[] = first.results.looped;
	const writes = (frame: any) => frame.result.targets.filter((t: any) => t.column_uuid === fixture.PERSISTENCE_FRONTEND_LOADED);
	step('Frontend (start): the Frame Loop sends the Load after the committed frame; frames before the response leave the target unchanged; the first frame after it reflects the Result',
		looped.length >= 2 && looped[0].result.persistence.length === 1 && looped.slice(0, -1).every((frame: any) => writes(frame).length === 0 && frame.input.persistence === undefined)
		&& canonical(looped.at(-1).input.persistence) === canonical([{ binding_uuid: fixture.PERSISTENCE_FRONTEND_LOAD, operation: 'load', key: fixture.PERSISTENCE_FRONTEND_KEY, status: 'ok', value: fixture.PERSISTENCE_SEED_DATA }])
		&& writes(looped.at(-1)).length === 1, JSON.stringify(looped.map((frame: any) => ({ input: frame.input, targets: frame.result.targets }))).slice(0, 800));
	const browserApi = first.requests.filter(r => r.includes(':8080'));
	step('Frontend: the browser requested only the Table read API (Initial State) and POST /api/runtime/persistence, never a frame endpoint',
		browserApi.every(r => /^GET .*\/api\/tables\//.test(r) || r === `POST ${API}${PERSISTENCE}` || r.startsWith('OPTIONS ')) && browserApi.filter(r => r === `POST ${API}${PERSISTENCE}`).length >= 3, browserApi.join(' '));
	const again = await persistencePage('');
	compareFrontend(again.results, await expectFrontend(fixture.PERSISTENCE_SAVE_FRAMES), fixture, 'Frontend (re-Save)');
	const resaved = storage();
	const frontendAgain = rowOf(resaved, fixture.PERSISTENCE_FRONTEND_KEY);
	step('Frontend: a same-key re-Save keeps registry.current uuid with a new saveId', frontendAgain?.uuid === frontendRow?.uuid && frontendAgain?.saveId !== frontendRow?.saveId && resaved.current.filter(row => row.key === fixture.PERSISTENCE_FRONTEND_KEY).length === 1, JSON.stringify(frontendAgain));

	// 13. Backend (POST /api/runtime/frame): unsaved key not_found, Save -> Load, re-Save keeps the uuid.
	const backendSequence = [...fixture.PERSISTENCE_LOAD_FRAMES, ...fixture.PERSISTENCE_SAVE_FRAMES];
	const backend = await backendFrames(backendSequence, await expectBackend(backendSequence), fixture, 'Backend');
	step('Backend: Load of an unsaved key -> not_found', backend[1].result.diagnostics.some((d: any) => d.binding_uuid === fixture.PERSISTENCE_BACKEND_LOAD && d.status === 'not_found'), JSON.stringify(backend[1].result));
	const backendStored = storage();
	const backendRow = rowOf(backendStored, fixture.PERSISTENCE_BACKEND_KEY);
	step('Backend: the Save is stored in PostgreSQL registry.current and the Load reflected the value', backendRow !== undefined && canonical(backendRow.data) === canonical(fixture.PERSISTENCE_SEED_DATA)
		&& canonical(backend[4].state.entities.find((e: any) => e.row_uuid === fixture.PERSISTENCE_ROW).properties[fixture.PERSISTENCE_LOADED]) === canonical(fixture.PERSISTENCE_SEED_DATA), JSON.stringify(backendRow));
	step('Backend: two Saves of the same key -> one registry.current row (uuid kept) and two Save Events', backendStored.current.filter(row => row.key === fixture.PERSISTENCE_BACKEND_KEY).length === 1 && backendStored.events === resaved.events + 2, `${backendStored.events} vs ${resaved.events}`);

	// The Persistence endpoint refuses an undeclared key / Binding with the Storage unchanged.
	const before = storage();
	const undeclared = [
		['an undeclared key', { requests: [{ binding_uuid: fixture.PERSISTENCE_FRONTEND_SAVE, operation: 'save', key: 'not-in-definition', data: 1 }] }],
		['an undeclared Binding', { requests: [{ binding_uuid: '00000000-0000-4000-8000-0000000005ff', operation: 'load', key: fixture.PERSISTENCE_FRONTEND_KEY }] }],
		['a backend-only Binding', { requests: [{ binding_uuid: fixture.PERSISTENCE_BACKEND_SAVE, operation: 'save', key: fixture.PERSISTENCE_BACKEND_KEY, data: 1 }] }],
	] as const;
	for (const [name, body] of undeclared) {
		const r = await api(PERSISTENCE, post(body));
		step(`POST ${PERSISTENCE} with ${name} -> 400 ProblemDetails, Storage unchanged`, r.status === 400 && r.type.includes('application/problem+json') && canonical(storage()) === canonical(before), `${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
	}

	// 13. docker compose restart (API and PostgreSQL): the same keys Load the saved values (volume kept, never recreated).
	const restart = compose('restart', 'api', 'database');
	step(`docker compose -f ${composeFile} restart api database succeeds`, restart.status === 0, output(restart).slice(-600));
	await waitFor('API after restart', async () => (await api('/api/runtime/state')).status === 200 ? true : undefined);
	step('After restart: the Save Data is kept in PostgreSQL (same rows, same Save Events)', canonical(storage()) === canonical(before));
	const reloaded = await persistencePage('?mode=load');
	compareFrontend(reloaded.results, await expectFrontend(fixture.PERSISTENCE_LOAD_FRAMES), fixture, 'Frontend after restart');
	step('Frontend after restart: Load of the saved key -> ok, the saved value in the target', canonical(loadedColumn(reloaded.results.stepped[1].state)) === canonical(fixture.PERSISTENCE_SEED_DATA), JSON.stringify(reloaded.results.stepped[1].state).slice(0, 400));
	const backendAfter = await backendFrames(fixture.PERSISTENCE_LOAD_FRAMES, await expectBackend(fixture.PERSISTENCE_LOAD_FRAMES), fixture, 'Backend after restart');
	step('Backend after restart: Load of the saved key -> ok, the saved value in the target',
		canonical(backendAfter[1].state.entities.find((e: any) => e.row_uuid === fixture.PERSISTENCE_ROW).properties[fixture.PERSISTENCE_LOADED]) === canonical(fixture.PERSISTENCE_SEED_DATA));

	// 13. named mode + Application authorization policy: the Application Module (IPersistenceScopeProvider = the authenticated user,
	// FallbackPolicy requiring a claim) is added and the api image rebuilt; the database volume is kept.
	const moduleFile = join(outDir, 'api/Application/E2EUserModule.cs');
	mkdirSync(dirname(moduleFile), { recursive: true });
	writeFileSync(moduleFile, fixture.PERSISTENCE_NAMED_MODULE_CS);
	const rebuild = compose('build', 'api');
	step('named mode: docker compose build api with the Application Module succeeds', rebuild.status === 0, output(rebuild).slice(-1500));
	const reup = compose('up', '-d', 'api');
	step('named mode: docker compose up -d api succeeds (database volume kept)', reup.status === 0, output(reup).slice(-600));
	await waitFor('API (named mode)', async () => (await api('/api/application/token?user=probe', { method: 'POST' })).status === 200 ? true : undefined);
	const named = storage();
	const token = async (user: string, claim: boolean) => (await api(`/api/application/token?user=${user}${claim ? '&claim=1' : ''}`, { method: 'POST' })).body.accessToken as string;
	const save = { requests: [{ binding_uuid: fixture.PERSISTENCE_FRONTEND_SAVE, operation: 'save', key: fixture.PERSISTENCE_FRONTEND_KEY, data: 'unauthorized' }] };
	const anonymous = await api(PERSISTENCE, post(save));
	step(`Authorization: unauthenticated POST ${PERSISTENCE} -> 401, Storage unchanged`, anonymous.status === 401 && canonical(storage()) === canonical(named), String(anonymous.status));
	const forbidden = await api(PERSISTENCE, post(save, { Authorization: `Bearer ${await token('mallory', false)}` }));
	step(`Authorization: POST ${PERSISTENCE} without the Application policy claim -> 403, Storage unchanged`, forbidden.status === 403 && canonical(storage()) === canonical(named), String(forbidden.status));
	const alice = await persistencePage('?user=alice&claim=1');
	step('named mode: alice Saves and Loads through the generated UI (Save ok, Load value reflected)', !alice.results.error && canonical(loadedColumn(alice.results.stepped[2].state)) === canonical(fixture.PERSISTENCE_SEED_DATA), JSON.stringify(alice.results).slice(0, 600));
	const afterAlice = storage();
	step('named mode: the stored key is scope + "/" + key (alice/fslot); the application-scope row is unchanged',
		rowOf(afterAlice, `alice/${fixture.PERSISTENCE_FRONTEND_KEY}`) !== undefined && canonical(rowOf(afterAlice, fixture.PERSISTENCE_FRONTEND_KEY)) === canonical(rowOf(named, fixture.PERSISTENCE_FRONTEND_KEY)), JSON.stringify(afterAlice.current.map(row => row.key)));
	const bob = await persistencePage('?user=bob&claim=1&mode=load');
	step('named mode: bob does not see alice\'s Save Data (Load -> not_found)', !bob.results.error && bob.results.stepped[1].result.diagnostics.some((d: any) => d.binding_uuid === fixture.PERSISTENCE_FRONTEND_LOAD && d.status === 'not_found') && loadedColumn(bob.results.stepped[1].state) === null, JSON.stringify(bob.results).slice(0, 600));
	step('named mode: bob\'s Load changed nothing in the Storage', canonical(storage()) === canonical(afterAlice));
	const bodyScope = await api(`${PERSISTENCE}`, post({ scope: 'alice', requests: [{ binding_uuid: fixture.PERSISTENCE_FRONTEND_LOAD, operation: 'load', key: fixture.PERSISTENCE_FRONTEND_KEY }] }, { Authorization: `Bearer ${await token('bob', true)}`, 'X-Persistence-Scope': 'alice' }));
	step('named mode: a body / header scope is ignored (bob still gets not_found for alice\'s key)', bodyScope.status === 200 && bodyScope.body.results[0].status === 'not_found', JSON.stringify(bodyScope.body));

	console.log(`\nSave / Load E2E OK: ${results.length} checks passed`);
} catch (error: any) {
	console.error(String(error?.stack ?? error));
	captureDiagnostics(String(error?.stack ?? error));
	process.exitCode = 1;
} finally {
	if (composeFile) { compose('down', '-v', '--remove-orphans'); }
	rmSync(work, { recursive: true, force: true });
}
