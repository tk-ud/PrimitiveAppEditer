#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Renderer E2E (build.renderer-library-integration, Deploy Configuration.md 7.2 step 14)
 *  Usage (repo root, after `npm ci` and `npx playwright install chromium`):
 *    node --experimental-strip-types tools/primitive-app-editor/e2e/renderer.ts
 *  Requires Docker Engine + Compose plugin on Linux. The harness (not the Editor) runs compose explicitly; the Editor is not running.
 *  Specification: App Editer.md 31. Renderer Library Integration. The Editor Preview reference (Editor Runtime + Debug Viewer
 *  Application Canvas) only gives the expected Presentation semantics; every success is read from the generated Application's DOM.
 *  Hand-written same-name Renderers, a JSON display, file presence or the Editor Preview alone are never counted as success.
 *--------------------------------------------------------------------------------------------*/

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { comparableSemantics, type IDomRendererCanvas, readRendererCanvasInPage } from './renderer-check.ts';
import { canonical, readRows } from './runtime-check.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const work = mkdtempSync(join(tmpdir(), 'pae-renderer-'));
const jsOut = join(work, 'js');
const outDir = join(work, 'app');
const project = 'paerenderer';
const PASSWORD = 'e2e-password-not-secret';
const API = 'http://localhost:8080';
const UI = 'http://localhost:3000';
const logDir = process.env.PAE_E2E_LOG_DIR ? resolve(process.env.PAE_E2E_LOG_DIR, 'renderer') : '';
if (logDir) { mkdirSync(logDir, { recursive: true }); }
const results: { name: string; ok: boolean }[] = [];

function step(name: string, ok: boolean, detail = '') {
	results.push({ name, ok });
	const line = `${ok ? 'PASS' : 'FAIL'}  ${name}${detail && !ok ? ` - ${detail}` : ''}`;
	console.log(line);
	if (logDir) { appendFileSync(join(logDir, 'steps.log'), `${line}${detail && ok ? ` - ${detail}` : ''}\n`); }
	if (!ok) { throw new Error(`Renderer E2E step failed: ${name}`); }
}

function run(cmd: string, args: string[], options: object = {}) {
	return spawnSync(cmd, args, { encoding: 'utf8', ...options });
}

const output = (r: { stdout?: string | null; stderr?: string | null }) => `${r.stdout ?? ''}${r.stderr ?? ''}`;
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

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

function writeOutput(files: Record<string, string>, assets: Record<string, Uint8Array> = {}) {
	for (const [path, content] of [...Object.entries(files), ...Object.entries(assets)]) {
		mkdirSync(dirname(join(outDir, path)), { recursive: true });
		writeFileSync(join(outDir, path), content);
	}
}

/** The generated Frontend Runtime Host the Application page /renderer-check exposes (the Host contract only). */
interface IRuntimeWindow {
	readonly __paeRuntime: {
		step(frame: unknown): Promise<unknown>;
		setInput(key: string, value: unknown): void;
		start(): void;
		stop(): void;
		onFrame(listener: (event: { readonly input: unknown }) => void): () => void;
	};
}

interface IBrowserRun {
	readonly before: IDomRendererCanvas;
	readonly stepped?: IDomRendererCanvas;
	readonly looped?: IDomRendererCanvas;
	/** The Frame Inputs of the Frame Loop frames (onFrame event.input). */
	readonly loopInputs?: unknown[];
	readonly requests: string[];
	readonly loadError?: string;
}

/**
 * Opens `path` in Chromium, waits for the Renderer Canvas (or a registration error), reads the DOM; with `drive`, runs the explicit
 * frame (step) and a Frame Loop after setInput (start / stop) through the Application's window.__paeRuntime and reads the DOM after each.
 */
async function browse(path: string, drive: { readonly frame: unknown; readonly loopInput: Record<string, unknown> } | undefined): Promise<IBrowserRun> {
	const { chromium }: any = await import('playwright');
	const browser = await chromium.launch(process.env.PAE_E2E_CHROMIUM ? { executablePath: process.env.PAE_E2E_CHROMIUM } : {});
	try {
		const page = await browser.newPage();
		const requests: string[] = [];
		page.on('request', (r: any) => requests.push(`${r.method()} ${r.url()}`));
		await page.goto(`${UI}${path}`, { waitUntil: 'networkidle' });
		await page.waitForFunction(() => document.querySelector('[data-pae-renderer-canvas], [data-pae-renderer-registration-error], [data-pae-runtime-error], #renderer-load-error') !== null, undefined, { timeout: 90_000 });
		const loadError = await page.evaluate(() => document.querySelector('[data-pae-runtime-error], #renderer-load-error')?.textContent ?? undefined);
		await page.waitForTimeout(300);
		const before: IDomRendererCanvas = await page.evaluate(readRendererCanvasInPage);
		if (!drive || before.registrationError) {
			return { before, requests, loadError };
		}
		const beforeFrames = requests.length;
		await page.evaluate(async (frame: unknown) => { await (window as unknown as IRuntimeWindow).__paeRuntime.step(frame); }, drive.frame);
		await page.waitForTimeout(300);
		const stepped: IDomRendererCanvas = await page.evaluate(readRendererCanvasInPage);
		const loopInputs: unknown[] = await page.evaluate(async (input: Record<string, unknown>) => {
			const host = (window as unknown as IRuntimeWindow).__paeRuntime;
			const inputs: unknown[] = [];
			const unsubscribe = host.onFrame(event => inputs.push(event.input));
			for (const [key, value] of Object.entries(input)) { host.setInput(key, value); }
			host.start();
			await new Promise(r => setTimeout(r, 500));
			host.stop();
			unsubscribe();
			return inputs;
		}, drive.loopInput);
		await page.waitForTimeout(300);
		const looped: IDomRendererCanvas = await page.evaluate(readRendererCanvasInPage);
		return { before, stepped, looped, loopInputs, requests: requests.slice(0, beforeFrames).concat(requests.slice(beforeFrames).map(r => `frame: ${r}`)), loadError };
	} finally {
		await browser.close();
	}
}

/** Compares the drawn Core Renderer Bindings with the Editor Preview Application Canvas (same Binding / input values / Asset). */
async function compareWithEditor(label: string, dom: IDomRendererCanvas, expected: readonly any[], fixture: any, manifest: Map<string, string>) {
	for (const reference of expected) {
		const item = dom.items.find(candidate => candidate.binding_uuid === reference.binding_uuid);
		step(`${label}: ${reference.executor} ${reference.binding_uuid.slice(-4)} is drawn by the Renderer Library (no error element)`, item !== undefined && item.error === undefined && item.executor === reference.executor, JSON.stringify(item));
		step(`${label}: ${reference.executor} ${reference.binding_uuid.slice(-4)} Presentation semantics = Editor Preview Application Canvas (${reference.executor === 'Gauge' ? 'fill ratio / value text' : reference.executor === 'Text' ? 'text' : 'position / scale / visible'})`,
			canonical(comparableSemantics(item!)) === canonical(comparableSemantics(reference)), `${canonical(comparableSemantics(item!))}\n  vs ${canonical(comparableSemantics(reference))}`);
		if (reference.executor === 'Sprite') {
			const source: Uint8Array = fixture.ASSET_SOURCES[reference.image];
			const response = await fetch(`${UI}${item!.image}`);
			const bytes = new Uint8Array(await response.arrayBuffer());
			const uuid = String(item!.image).replace(/^\/assets\//, '').replace(/\.png$/, '');
			step(`${label}: Sprite ${reference.binding_uuid.slice(-4)} image (${item!.image}) bytes SHA-256 = Asset Manifest = the Editor's Asset source (${reference.image})`,
				response.status === 200 && sha256(bytes) === manifest.get(uuid) && sha256(bytes) === sha256(source), `${response.status} ${sha256(bytes)} manifest ${manifest.get(uuid)} source ${sha256(source)}`);
		}
	}
	step(`${label}: no JSON display of the Renderer values`, !dom.json);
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
	// 1. Build Validation -> Application Output (+ Scaffold) of the Renderer fixture with its Application code (/renderer-check).
	const localTsc = join(root, 'node_modules/.bin/tsc');
	run(existsSync(localTsc) ? localTsc : 'tsc', ['--outDir', jsOut, '--rootDir', root, '--module', 'esnext', '--target', 'es2022', '--moduleResolution', 'bundler', '--skipLibCheck', '--noEmitOnError', 'false', '--experimentalDecorators', '--types', 'node', join(root, 'tools/primitive-app-editor/e2e/fixture.ts')]);
	const fixtureJs = join(jsOut, 'tools/primitive-app-editor/e2e/fixture.js');
	step('Fixture compiles (tsc emit)', existsSync(fixtureJs));
	writeFileSync(join(jsOut, 'package.json'), '{"type":"module"}');
	const fixture: any = await import(pathToFileURL(fixtureJs).href);

	// 14. Build rejects (Renderer Validate / Asset Validate): missing Asset, incompatible Asset kind, incompatible executor.
	const rejects = fixture.rendererBuildRejects();
	for (const [name, result] of Object.entries<any>(rejects)) {
		const expected = name.startsWith('missing Asset') ? 'Asset Validate' : 'Renderer Validate';
		const reason = name.startsWith('missing Asset') ? /is not in (the Asset Registry|include\.assets)/ : name.startsWith('incompatible Asset kind') ? /incompatible asset kind/ : /incompatible renderer contract/;
		step(`Build rejects ${name} (stage ${expected}, binding uuid / reason in the message)`, result.stage === expected && reason.test(result.message) && /renderer binding '[0-9a-f-]{36}'/.test(result.message), `${result.stage} ${result.message}`);
	}

	const built = fixture.buildRendererFiles('normal');
	step('Build is deterministic for the same input', canonical(fixture.buildRendererFiles('normal').files) === canonical(built.files));
	const files: Record<string, string> = built.files;
	composeFile = Object.keys(files).find(path => /^compose(-\d+)?\.yml$/.test(path))!;
	writeOutput(files, built.assets);
	step('Build Log lists the Application Renderer executor (the Build does not interpret Application code)', canonical(built.buildLog) === canonical([`Application Renderer: ${fixture.APPLICATION_RENDERER_EXECUTOR}`]), JSON.stringify(built.buildLog));
	const library = Object.keys(files).filter(path => path.startsWith('ui/lib/renderer-library/')).sort();
	step('Renderer Library integrated into ui/lib/renderer-library/ (projection + react of Gauge / Sprite / Text and their support)', canonical(library) === canonical([
		'ui/lib/renderer-library/projection/gauge.ts', 'ui/lib/renderer-library/projection/sprite.ts', 'ui/lib/renderer-library/projection/support.ts', 'ui/lib/renderer-library/projection/text.ts',
		'ui/lib/renderer-library/react/gauge.tsx', 'ui/lib/renderer-library/react/sprite.tsx', 'ui/lib/renderer-library/react/support.tsx', 'ui/lib/renderer-library/react/text.tsx',
	]), library.join(' '));
	step('No Renderer in the backend (C# API)', !Object.keys(files).some(path => path.startsWith('api/') && /renderer/i.test(path)) && !Object.entries(files).some(([path, content]) => path.startsWith('api/') && path.endsWith('.cs') && /RendererCanvas|renderer-library/.test(content)));
	step('Frontend Runtime generated for the Renderer Bindings (ui/lib/runtime/, ui/lib/primitive-host/, ui/lib/function-runtime.ts) with the Renderer rows in the Initial State',
		files['ui/lib/runtime/runtime.ts'] !== undefined && (files['ui/lib/function-runtime.ts'] ?? '').includes('loadBrowserHost({') && (files['ui/lib/primitive-host/load.ts'] ?? '').includes('for (const row of initialStateRows(options.definition, definition)) {'));
	const applicationCode = Object.keys(files).filter(path => path.startsWith('ui/app/renderer-check/') || path.startsWith('ui/application/')).map(path => files[path]).join('\n');
	step('Application code has no hand-written Core Renderer (no Gauge / Sprite / Text component, no projection) and no JSON display',
		applicationCode.length > 0 && !/\b(Gauge|Sprite|Text)\s*:|gauge_ratio|data-pae-|resolveAsset|JSON\.stringify|<pre/.test(applicationCode), applicationCode.slice(0, 300));
	step('Generated UI has no GenericRenderer / JSON fallback', !/GenericRenderer|JSON\.stringify\(values/.test(`${files['ui/lib/renderers.tsx']}${files['ui/app/page.tsx']}`));
	const manifest = new Map<string, string>(JSON.parse(files['ui/lib/asset-manifest.json']).assets.map((entry: any) => [entry.uuid, entry.sha256]));

	// 3-4. compose config / build / up -d (explicitly, by the harness). The Editor is not running.
	step('docker compose -f <YAML> config succeeds', compose('config', '-q').status === 0);
	for (const image of ['postgres:16.4', 'node:20.15-alpine']) { ensureImage(image); }
	const build = compose('build');
	step('docker compose build succeeds (next build type checks the integrated Library and the generated Renderer Canvas)', build.status === 0, build.status === 0 ? '' : output(build).slice(-3000));
	const up = compose('up', '-d');
	step('docker compose up -d succeeds', up.status === 0, up.status === 0 ? '' : output(up).slice(-800));
	await waitFor('API /api/definition', async () => (await fetch(`${API}/api/definition`)).status === 200 ? true : undefined);
	await waitFor('UI', async () => (await fetch(`${UI}/`)).status === 200 ? true : undefined);
	const definition = JSON.parse(files['application.definition.json']);
	const rows = await readRows(API, definition);

	// 14. Generated page (/) and the Application page (/renderer-check): same Renderer Binding / input values / Asset as the Editor Preview.
	const initialExpected = fixture.editorRendererCanvas(rows, []);
	const home = await browse('/', undefined);
	step('/ (generated page): the Renderer Canvas is drawn from the Frontend Runtime Host state', home.before.canvas && home.loadError === undefined, JSON.stringify(home.before).slice(0, 400));
	await compareWithEditor('/ (generated page)', home.before, initialExpected, fixture, manifest);
	const check = await browse('/renderer-check', { frame: fixture.RENDER_STEP_FRAME, loopInput: fixture.RENDER_LOOP_INPUT });
	await compareWithEditor('/renderer-check (Initial State)', check.before, initialExpected, fixture, manifest);
	const badge = check.before.items.find(item => item.binding_uuid === fixture.RENDER_BADGE_BINDING);
	step(`Application Renderer '${fixture.APPLICATION_RENDERER_EXECUTOR}' is drawn through the Application path (ui/application/renderers.tsx rendererComponents) with the Runtime State value`,
		badge !== undefined && badge.error === undefined && badge.executor === fixture.APPLICATION_RENDERER_EXECUTOR && badge.content === `badge:${fixture.RENDER_SEED.caption}`, JSON.stringify(badge));
	step('No Renderer error is notified for the valid configuration', check.before.notified.length === 0 && check.before.items.every(item => item.error === undefined), JSON.stringify(check.before.notified));

	// 14. Redraw after a frame (step) and after setInput + Frame Loop (start / stop): the Runtime State change is drawn.
	const steppedExpected = fixture.editorRendererCanvas(rows, [fixture.RENDER_STEP_FRAME]);
	await compareWithEditor('/renderer-check after step(frame)', check.stepped!, steppedExpected, fixture, manifest);
	step('step(frame) changed the drawn Gauge / Sprite (redraw on the frame completion)', canonical(check.stepped!.items) !== canonical(check.before.items));
	const loopInputs = check.loopInputs ?? [];
	// onFrame event.input = the Frame Input of the committed frame ({ time, progress, input, events }).
	step('setInput + start ran Frame Loop frames with the input snapshot', loopInputs.length > 0 && loopInputs.every((frame: any) => canonical(frame.input) === canonical(fixture.RENDER_LOOP_INPUT)), JSON.stringify(loopInputs).slice(0, 300));
	const loopedExpected = fixture.editorRendererCanvas(rows, [fixture.RENDER_STEP_FRAME, ...loopInputs]);
	await compareWithEditor('/renderer-check after setInput + Frame Loop', check.looped!, loopedExpected, fixture, manifest);
	const gauge = check.looped!.items.find(item => item.binding_uuid === fixture.RENDER_GAUGE_BINDING);
	step('Gauge after setInput(boost 1.5): fill ratio clamped to 1, value text 1.5', gauge?.gauge_ratio === 1 && gauge?.text === '1.5', JSON.stringify(gauge));
	const browserApi = check.requests.filter(r => r.includes(':8080'));
	step('The browser requested only the Table read API at Load (Initial State) and nothing during frames',
		browserApi.length > 0 && browserApi.every(r => /^GET .*\/api\/tables\//.test(r)) && !check.requests.some(r => r.startsWith('frame:') && r.includes(':8080')), check.requests.join(' ').slice(0, 600));

	// 14. Generated UI rejects: an Application registration of a Core executor, an executor without implementation (no JSON display).
	for (const variant of ['core-registration', 'missing-executor'] as const) {
		const rebuilt = fixture.buildRendererFiles(variant);
		const changed = Object.keys(rebuilt.files).filter(path => rebuilt.files[path] !== files[path]);
		step(`${variant}: the re-Build changes only the Application Renderer module`, canonical(changed) === canonical(['ui/application/renderers.tsx']), changed.join(' '));
		writeOutput({ 'ui/application/renderers.tsx': rebuilt.files['ui/application/renderers.tsx'] });
		const uiBuild = compose('build', 'ui');
		step(`${variant}: docker compose build ui succeeds`, uiBuild.status === 0, output(uiBuild).slice(-2000));
		const uiUp = compose('up', '-d', 'ui');
		step(`${variant}: docker compose up -d ui succeeds`, uiUp.status === 0, output(uiUp).slice(-600));
		await waitFor('UI (rebuilt)', async () => (await fetch(`${UI}/`)).status === 200 ? true : undefined);
		const page = await browse('/renderer-check', undefined);
		if (variant === 'core-registration') {
			step('core-registration: Application registration of the Core executor Gauge -> RendererRegistrationError; the Renderer Canvas is not drawn',
				page.before.registrationError?.executors === 'Gauge' && /RendererRegistrationError|Core executor 'Gauge'/.test(page.before.registrationError.message) && !page.before.canvas && page.before.items.length === 0, JSON.stringify(page.before).slice(0, 500));
			step('core-registration: the Application is notified (onRendererError) and nothing is shown as JSON',
				page.before.notified.some(n => n.executor === 'Gauge' && n.binding_uuid === '' && n.reason.includes('Gauge')) && !page.before.json, JSON.stringify(page.before.notified));
		} else {
			const missing = page.before.items.find(item => item.binding_uuid === fixture.RENDER_BADGE_BINDING);
			step(`missing-executor: the Binding of '${fixture.APPLICATION_RENDERER_EXECUTOR}' (no implementation) is an error element (RendererResolveError: missing implementation)`,
				missing?.error?.startsWith('missing implementation') === true && missing.executor === fixture.APPLICATION_RENDERER_EXECUTOR, JSON.stringify(missing));
			step('missing-executor: the Application is notified (onRendererError with the binding uuid) and nothing is shown as JSON',
				page.before.notified.some(n => n.binding_uuid === fixture.RENDER_BADGE_BINDING && n.executor === fixture.APPLICATION_RENDERER_EXECUTOR && n.reason.startsWith('missing implementation')) && !page.before.json, JSON.stringify(page.before.notified));
			await compareWithEditor('missing-executor: the other Core Renderer Bindings', page.before, initialExpected, fixture, manifest);
		}
	}

	// 8. The Application runs with no Editor process (the harness holds no Editor module state between the reference and the DOM).
	step('Application is standalone (compose services run without the Editor)', compose('ps', '--status', 'running', '-q').stdout.trim().split('\n').length >= 3);
	console.log(`\nRenderer E2E OK: ${results.length} checks passed`);
} catch (error: any) {
	console.error(String(error?.stack ?? error));
	captureDiagnostics(String(error?.stack ?? error));
	process.exitCode = 1;
} finally {
	if (composeFile) { compose('down', '-v', '--remove-orphans'); }
	rmSync(work, { recursive: true, force: true });
}
