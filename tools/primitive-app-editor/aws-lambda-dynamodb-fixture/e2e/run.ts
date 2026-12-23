#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - AWS Lambda / DynamoDB fixture, external Build and E2E (library.aws-lambda-dynamodb-release-fixture)
 *  Specification SSOT: docs/primitive-app-editor/AWS Lambda DynamoDB Library.md (10. external Build fixture, 11. Verification)
 *
 *  Usage: node --experimental-strip-types tools/primitive-app-editor/aws-lambda-dynamodb-fixture/e2e/run.ts <releases directory>
 *
 *  `<releases directory>` holds the Artifacts of `library-release/release/run.ts check --out`: a version that is in the Ledger but not
 *  published yet cannot be downloaded. No Editor and none of its sources is used. The function runs in the Lambda image provided.al2023
 *  under its Runtime Interface Emulator, on DynamoDB Local: a pass is a result of the emulators, not of AWS.
 *  Needs docker, dotnet 8 and Chromium (PAE_E2E_CHROMIUM = its path; default: the one playwright-core installed).
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTrx, reportProblems } from '../../library-release/release/reports.ts';
import { startGateway, startSite, TOKEN } from './gateway.ts';

const LAMBDA_IMAGE = 'public.ecr.aws/lambda/provided:al2023';
const DYNAMODB_IMAGE = 'amazon/dynamodb-local:3.3.2';

const releases = resolve(process.argv[2] ?? 'releases');
const e2e = dirname(fileURLToPath(import.meta.url));
const tools = resolve(e2e, '../..');
const work = mkdtempSync(join(tmpdir(), 'pae-aws-lambda-dynamodb-'));
/** The Application Repository: only what an Application copies from the fixture. */
const application = join(work, 'application');
const label = `pae-e2e=${basename(work)}`;

// #region Processes

interface IRunOptions { readonly cwd?: string; readonly env?: NodeJS.ProcessEnv }

/** Asynchronous, so that independent steps run at the same time. The output is printed when the command ends. */
async function run(command: string, args: readonly string[], { cwd = application, env }: IRunOptions = {}): Promise<string> {
	const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
	let [stdout, output] = ['', ''];
	child.stdout.setEncoding('utf8').on('data', text => { stdout += text; output += text; });
	child.stderr.setEncoding('utf8').on('data', text => output += text);
	const code = await new Promise((done, reject) => child.once('error', reject).once('close', done));
	console.log(`> ${[command, ...args].join(' ')}\n${output}`);
	assert.equal(code, 0, `${command} ended with ${code}`);
	return stdout.trim();
}

const docker = (...args: string[]) => run('docker', args, { cwd: work });

async function publishedPort(container: string, port: number): Promise<string> {
	return `http://127.0.0.1:${(await docker('port', container, `${port}/tcp`)).split('\n')[0].split(':').at(-1)}`;
}

async function retry<T>(what: string, attempt: () => Promise<T>): Promise<T> {
	for (let count = 0; ; count++) {
		try {
			return await attempt();
		} catch (error) {
			if (count === 100) {
				throw new Error(`${what} does not answer`, { cause: error });
			}
			await new Promise(done => setTimeout(done, 200));
		}
	}
}

// #endregion

// #region Comparison with the Editor Runtime

interface IState { readonly entities: readonly { readonly row_uuid: string }[]; readonly functions: object }
interface IResult { readonly executed: unknown; readonly targets: readonly { readonly table_uuid: string; readonly row_uuid: string; readonly column_uuid: string }[]; readonly persistence: unknown; readonly diagnostics: unknown }
interface IFrame { readonly input: object; readonly expect: { readonly ok: boolean; readonly result?: IResult; readonly state: IState } }
interface IEditorRun { readonly initial: IState; readonly frames: readonly IFrame[]; readonly canvas?: readonly object[] }

const editor: Readonly<Record<'backend' | 'frontend', readonly IEditorRun[]>> = JSON.parse(readFileSync(join(e2e, 'editor-runtime.json'), 'utf8'));

const sorted = <T>(items: readonly T[], key: (item: T) => string) => [...items].sort((a, b) => key(a) < key(b) ? -1 : 1);
const stateOf = ({ entities, functions }: IState) => ({ entities: sorted(entities, ({ row_uuid }) => row_uuid), functions });
const resultOf = ({ executed, targets, persistence, diagnostics }: IResult) =>
	({ executed, targets: sorted(targets, target => `${target.table_uuid}/${target.row_uuid}/${target.column_uuid}`), persistence, diagnostics });

// #endregion

// #region Build

/** The commands of README.md, without a network: the cache of library-fetch is filled from the Artifacts. */
async function fetchLibraries(): Promise<void> {
	const { releases: ledger } = JSON.parse(readFileSync(join(releases, 'ledger.json'), 'utf8')) as { readonly releases: readonly { readonly id: string; readonly version: string; readonly sha256: string }[] };
	const cache = join(work, 'cache');
	mkdirSync(cache);
	for (const { id, version, sha256 } of ledger.filter(({ id }) => id !== 'library-fetch')) {
		copyFileSync(join(releases, `lib-${id}-v${version}`, `${id}-${version}.tar`), join(cache, `${sha256}.tar`));
	}
	const tool = ledger.findLast(({ id }) => id === 'library-fetch')!;
	const file = join(releases, `lib-library-fetch-v${tool.version}`, `library-fetch-${tool.version}.mjs`);
	assert.match(await run('sha256sum', [file]), new RegExp(`^${tool.sha256} `));
	await run(process.execPath, [file, 'fetch', '--lock', 'library.lock.json', '--out', 'libraries', '--cache', cache, '--offline', '--require', 'primitive-csharp:Save', '--require', 'primitive-typescript:Save']);
}

const manifest = (id: string) => JSON.parse(readFileSync(join(application, 'libraries', id, 'library.json'), 'utf8'));

function checkBackendProject(): void {
	const project = readFileSync(join(application, 'backend/Function.csproj'), 'utf8');
	const packages = Object.fromEntries([...project.matchAll(/<PackageReference Include="([^"]+)" Version="([^"]+)"/g)].map(([, name, version]) => [name, version]));
	assert.deepEqual(packages, { ...manifest('host-lambda-csharp').external_dependencies, ...manifest('storage-dynamodb-csharp').external_dependencies });
}

// #endregion

// #region Host Conformance Vectors

/**
 * The Host Conformance of host-library-conformance, compiled from the fetched sources and vectors only. Its function is published like
 * that of the Application, and every execution environment is a container of the Lambda image (lambda-rie.sh).
 */
async function runHostConformance(dynamodb: string): Promise<void> {
	const [conformance, sources] = [join(work, 'conformance'), join(work, 'sources')];
	for (const directory of ['host-library-conformance', 'storage-library-conformance']) {
		cpSync(join(tools, directory), join(conformance, directory), { recursive: true, filter: path => !['bin', 'obj'].includes(basename(path)) });
	}
	const place = (id: string, from: string, to: string) => cpSync(join(application, 'libraries', id, from), join(sources, to), { recursive: true });
	place('primitive-csharp', 'csharp', 'primitiveLibrary/csharp');
	place('runtime-csharp', 'csharp', 'runtimeLibrary/csharp');
	place('host-aspnetcore-csharp', 'aspnetcore', 'hostLibrary/aspnetcore');
	place('host-lambda-csharp', 'lambda', 'hostLibrary/lambda');
	place('storage-port-csharp', 'port', 'storageLibrary/port');
	place('storage-dynamodb-csharp', 'dynamodb', 'storageLibrary/dynamodb');
	place('host-contract', 'vectors', 'hostLibrary/vectors');
	// The vectors of the Host build their Application from one of the Runtime.
	place('runtime-contract', 'vectors', 'runtimeLibrary/vectors');
	place('host-contract', 'persistence-vectors', 'runtimeLibrary/persistence-vectors');
	const properties = [`-p:ContribDirectory=${sources}`, `-p:StorageLibraryDirectory=${join(sources, 'storageLibrary')}`];
	const published = join(work, 'conformance-function');
	const cwd = join(conformance, 'host-library-conformance');
	await run('dotnet', ['publish', 'lambda-function', '-c', 'Release', '-r', 'linux-x64', '--self-contained', 'true', '-p:InvariantGlobalization=true', ...properties, '-o', published], { cwd });
	const results = join(work, 'results');
	await run('dotnet', ['test', 'csharp-lambda', ...properties, '--logger', 'trx;LogFileName=report.trx', '--results-directory', results], {
		cwd,
		env: {
			PAE_DYNAMODB_ENDPOINT: dynamodb, PAE_LAMBDA_FUNCTION: join(published, 'PrimitiveAppEditor.LambdaFunction'), PAE_LAMBDA_RIE: join(e2e, 'lambda-rie.sh'),
			PAE_E2E_IMAGE: LAMBDA_IMAGE, PAE_E2E_LABEL: label, PAE_E2E_WORK: work,
		},
	});
	const report = parseTrx(readFileSync(join(results, 'report.trx'), 'utf8'));
	const vectors = ['hostLibrary/vectors', 'runtimeLibrary/persistence-vectors'].flatMap(directory => readdirSync(join(sources, directory)));
	assert.deepEqual(reportProblems(report, vectors), []);
	console.log(`Host Conformance on ${LAMBDA_IMAGE}: ${report.passed.length} passed, 0 failed, 0 skipped; ${vectors.length} vector files`);
}

// #endregion

// #region E2E

const authorized = { headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' } };

/** Every Editor run in an execution environment of its own: Load, frames with the chain and the Target Merge, Save, Load. */
async function runBackend(gateway: string, restart: () => Promise<void>): Promise<void> {
	const request = async (method: string, path: string, body?: object, init: RequestInit = authorized) => {
		const response = await fetch(`${gateway}/api/runtime/${path}`, { ...init, method, body: body && JSON.stringify(body) });
		return { status: response.status, body: await response.json().catch(() => undefined) };
	};
	for (const [index, { initial, frames }] of editor.backend.entries()) {
		await restart();
		assert.equal((await request('GET', 'state', undefined, {})).status, 401, 'a request without an authorizer');
		assert.equal((await request('POST', 'persistence', { requests: [] }, {})).status, 401, 'a request without an authorizer');
		assert.deepEqual(stateOf((await request('GET', 'state')).body), initial, `backend run ${index}: Initial State`);
		for (const [number, { input, expect }] of frames.entries()) {
			const where = `backend run ${index} frame ${number}`;
			const { status, body } = await request('POST', 'frame', input);
			assert.equal(status, expect.ok ? 200 : 422, where);
			assert.deepEqual({ ok: status === 200, ...(status === 200 ? { result: resultOf(body) } : {}), state: stateOf((await request('GET', 'state')).body) }, expect, where);
		}
	}
	console.log(`backend: ${editor.backend.length} execution environments equal the Editor Runtime`);
}

/** Every Editor run as a page load of the static site: the browser Host calls the function only for Save / Load. */
async function runFrontend(site: string, gatewayRequests: string[], restart: () => Promise<void>): Promise<void> {
	const { chromium } = createRequire(join(application, 'package.json'))('playwright-core');
	const browser = await chromium.launch({ executablePath: process.env.PAE_E2E_CHROMIUM });
	try {
		for (const [index, { initial, frames, canvas }] of editor.frontend.entries()) {
			await restart();
			gatewayRequests.length = 0;
			const page = await browser.newPage();
			await page.goto(`${site}/#token=${TOKEN}`);
			await page.waitForSelector('[data-pae-renderer-canvas], [role=alert]');
			assert.deepEqual(stateOf(await page.evaluate('primitiveHost.state')), initial, `frontend run ${index}: Initial State`);
			for (const [number, { input, expect }] of frames.entries()) {
				const { state, ...frame } = await page.evaluate(async (input: object) => {
					const { primitiveHost: host } = globalThis as unknown as { readonly primitiveHost: { readonly state: IState; step(input: object): Promise<object> } };
					const frame = await host.step(input).then(result => ({ ok: true, result }), () => ({ ok: false }));
					return { ...frame, state: host.state };
				}, { time: number + 1, ...input });
				assert.deepEqual({ ok: frame.ok, ...(frame.ok ? { result: resultOf(frame.result) } : {}), state: stateOf(state) }, expect, `frontend run ${index} frame ${number}`);
			}
			await page.evaluate('primitiveHost.settled()');
			const drawn = await page.locator('[data-pae-item]').evaluateAll((elements: any[]) => elements.map(element => ({
				binding_uuid: element.dataset.paeItem, executor: element.dataset.paeRenderer, x: Number(element.dataset.paeX), y: Number(element.dataset.paeY),
				gauge_ratio: Number(element.querySelector('[data-pae-gauge-ratio]').dataset.paeGaugeRatio), text: element.querySelector('[data-pae-text]').textContent,
			})));
			assert.deepEqual(drawn, canvas, `frontend run ${index}: Canvas`);
			const batches = frames.filter(({ expect }) => (expect.result?.persistence as unknown[] | undefined)?.length).length;
			assert.deepEqual(gatewayRequests.filter(request => !request.startsWith('OPTIONS')), Array(batches).fill('POST /api/runtime/persistence'));
			await page.close();
		}
	} finally {
		await browser.close();
	}
	console.log(`frontend: ${editor.frontend.length} page loads equal the Editor Runtime and its Canvas`);
}

async function runEndToEnd(dynamodb: string, network: string): Promise<void> {
	const tables = { PrimitiveStorage__DynamoDb__CurrentTable: 'fixture.current', PrimitiveStorage__DynamoDb__LogTable: 'fixture.log', PrimitiveStorage__DynamoDb__RowsTable: 'fixture.rows' };
	const aws = { AWS_REGION: 'us-east-1', AWS_ACCESS_KEY_ID: 'e2eKey', AWS_SECRET_ACCESS_KEY: 'e2eSecret' };
	await run('npm', ['run', 'create-tables'], { env: { ...tables, ...aws, PrimitiveStorage__DynamoDb__ServiceUrl: dynamodb } });

	const variables = Object.entries({ ...tables, ...aws, PrimitiveStorage__DynamoDb__ServiceUrl: 'http://dynamodb:8000' }).flatMap(([name, value]) => ['-e', `${name}=${value}`]);
	let [invoke, container] = ['', ''];
	const restart = async () => {
		if (container) {
			await docker('rm', '-f', container);
		}
		// The image starts /var/runtime/bootstrap, which is where Lambda puts a custom runtime of the deployment package.
		container = await docker('run', '-d', '--label', label, '--network', network, '-p', '127.0.0.1::8080', '-v', `${join(application, 'build/function')}:/var/task:ro`, '-v', `${join(application, 'build/function')}:/var/runtime:ro`, ...variables, LAMBDA_IMAGE, 'function');
		invoke = await publishedPort(container, 8080);
		await retry('the emulator', () => fetch(invoke));
	};
	const gateway = await startGateway(() => invoke);
	const site = await startSite(join(application, 'build/site'));
	try {
		writeFileSync(join(application, 'build/site/config.json'), JSON.stringify({ api: gateway.url }));
		await runBackend(gateway.url, restart);
		await runFrontend(site.url, gateway.requests, restart);
	} catch (error) {
		if (container) {
			await docker('logs', container);
		}
		throw error;
	} finally {
		await Promise.all([gateway.close(), site.close()]);
	}
}

// #endregion

try {
	cpSync(dirname(e2e), application, { recursive: true, filter: path => !['e2e', 'generate', 'bin', 'obj', 'build', 'libraries', 'node_modules'].includes(basename(path)) });
	await fetchLibraries();
	checkBackendProject();

	const network = basename(work);
	const startDynamoDb = async () => {
		await docker('network', 'create', '--label', label, network);
		const url = await publishedPort(await docker('run', '-d', '--label', label, '--network', network, '--network-alias', 'dynamodb', '-p', '127.0.0.1::8000', DYNAMODB_IMAGE), 8000);
		await retry('DynamoDB Local', () => fetch(url));
		return url;
	};
	const [dynamodb] = await Promise.all([startDynamoDb(), docker('pull', '-q', LAMBDA_IMAGE)]);
	const endToEnd = async () => {
		await Promise.all([
			run('dotnet', ['publish', 'backend', '-c', 'Release', '-o', 'build/function']),
			run('npm', ['ci', '--ignore-scripts']).then(() => run('npm', ['run', 'build:frontend'])),
		]);
		await runEndToEnd(dynamodb, network);
	};
	// Settled, so that a failure of one does not take the containers of the other away.
	const outcomes = await Promise.allSettled([endToEnd(), runHostConformance(dynamodb)]);
	const failures = outcomes.flatMap(outcome => outcome.status === 'rejected' ? [outcome.reason] : []);
	if (failures.length > 0) {
		throw new AggregateError(failures, 'the fixture failed');
	}
	console.log('AWS Lambda / DynamoDB fixture passed on the emulators (Lambda Runtime Interface Emulator, DynamoDB Local; not AWS)');
} finally {
	const ids = (...args: string[]) => (spawnSync('docker', [...args, '-q', '--filter', `label=${label}`], { encoding: 'utf8' }).stdout ?? '').split('\n').filter(Boolean);
	const remove = (command: string[], found: string[]) => found.length > 0 && spawnSync('docker', [...command, ...found]);
	remove(['rm', '-f'], ids('ps', '-a'));
	remove(['network', 'rm'], ids('network', 'ls'));
	rmSync(work, { recursive: true, force: true });
}
