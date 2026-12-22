/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - browser Host Library tests (library.host-browser-typescript)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (2. Dependency direction, 4. Host Contract, 7. Library Resource)
 *  Boundary: App Editer.md (22. Persistence Result Reflection, 31. Frontend Runtime Host, 31. Frontend Persistence Host)
 *
 *  The Persistence Host Conformance Vectors run through this Library in tools/primitive-app-editor/host-library-conformance.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { readdirSync, readFileSync } from 'fs';
import { FileAccess } from '../../../../../base/common/network.js';
import { join, resolve } from '../../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { FrontendRuntimeHost, IRuntimeFrameErrorEvent, IRuntimeFrameEvent, IRuntimePersistenceDiagnosticEvent } from '../../common/hostLibrary/web/typescript/host.js';
import { HOST_LIBRARY_ID, IBrowserHostOptions, IInitialStateRow, loadBrowserHost } from '../../common/hostLibrary/web/typescript/load.js';
import { createPersistenceTransport, IRuntimePersistenceTransport, performPersistenceBatch, PERSISTENCE_ENDPOINT } from '../../common/hostLibrary/web/typescript/persistence.js';
import { hostLibraryRegistry } from '../../common/hostLibrary/registry.js';
import { createTypescriptRuntimePrimitives } from '../../common/runtimeLibrary/runtimeLibraryPrimitives.js';
import { IRuntimePersistenceRequest } from '../../common/runtimeLibrary/typescript/frame.js';
import { RuntimeLibraryError } from '../../common/runtimeLibrary/typescript/support.js';

/** common/ in the source tree (the test may run from out/, where only compiled JavaScript exists). */
const commonDir = resolve(FileAccess.asFileUri('vs/workbench/contrib/primitiveAppEditor/common').fsPath).replaceAll('\\', '/').replace('/out/vs/', '/src/vs/');
const read = (path: string) => readFileSync(join(commonDir, path), 'utf8').replace(/\r\n/g, '\n');

const T = '00000000-0000-4000-8000-a00000000001';
const ROW = '00000000-0000-4000-8000-b00000000001';
const DRAWN = '00000000-0000-4000-8000-b00000000002';
const TIME = '00000000-0000-4000-8000-c00000000001';
const SAVED = '00000000-0000-4000-8000-c00000000002';
const LOADED = '00000000-0000-4000-8000-c00000000003';
const F_SET = '00000000-0000-4000-8000-f00000000001';
const F_SAVE = '00000000-0000-4000-8000-f00000000002';
const F_LOAD = '00000000-0000-4000-8000-f00000000003';
const B_TIME = '00000000-0000-4000-8000-d00000000001';
const B_SAVE = '00000000-0000-4000-8000-d00000000002';
const B_LOAD = '00000000-0000-4000-8000-d00000000003';
const B_BACKEND = '00000000-0000-4000-8000-d00000000004';
const RENDERER = '00000000-0000-4000-8000-e00000000001';

const saveRequest: IRuntimePersistenceRequest = { binding_uuid: B_SAVE, operation: 'save', key: 'slot', data: { hp: 3 } };
const loadRequest: IRuntimePersistenceRequest = { binding_uuid: B_LOAD, operation: 'load', key: 'slot' };
const saveOk = { binding_uuid: B_SAVE, operation: 'save', key: 'slot', status: 'ok' };

/**
 * application.definition.json: time -> TIME (tick), Save of { hp: 3 } -> SAVED (any input), Load -> LOADED (any event), a backend
 * Load, and a Renderer that draws another row. Without `persistence` only the tick Binding is in it.
 */
function application(persistence = true) {
	const address = (column_uuid: string, row_uuid = ROW) => ({ table_uuid: T, row_uuid, column_uuid });
	const target = (column: string) => ({ address: address(column), merge: { kind: 'overwrite' } });
	const key = { key: { source: 'constant', value: 'slot' } };
	const functions = [
		{ uuid: F_SET, name: 'set', executor: 'Set', input: [{ name: 'value', kind: 'double' }], constructor: [], parameters: [], output: { kind: 'double' } },
		{ uuid: F_SAVE, name: 'save', executor: 'Save', input: [{ name: 'data', kind: 'json' }], constructor: [], parameters: [{ name: 'key', kind: 'text' }], output: { kind: 'bool' } },
		{ uuid: F_LOAD, name: 'load', executor: 'Load', input: [], constructor: [], parameters: [{ name: 'key', kind: 'text' }], output: { kind: 'json' } },
	];
	const bindings = [
		{ uuid: B_TIME, index: 0, function: { uuid: F_SET }, constructor: {}, execution: { kind: 'tick', contexts: ['frontend'] }, inputs: { value: { source: 'time' } }, parameters: {}, target: target(TIME) },
		{ uuid: B_SAVE, index: 1, function: { uuid: F_SAVE.toUpperCase() }, constructor: {}, execution: { kind: 'input', contexts: ['frontend'] }, inputs: { data: { source: 'constant', value: { hp: 3 } } }, parameters: key, target: target(SAVED) },
		{ uuid: B_LOAD, index: 2, function: { uuid: F_LOAD }, constructor: {}, execution: { kind: 'event', contexts: ['frontend'] }, inputs: {}, parameters: key, target: target(LOADED) },
		{ uuid: B_BACKEND, index: 3, function: { uuid: F_LOAD }, constructor: {}, execution: { kind: 'event', contexts: ['backend'] }, inputs: {}, parameters: key, target: target(LOADED) },
	];
	return {
		tables: [{
			uuid: T, schema: 'items', name: 'subject',
			columns: [{ uuid: null, name: 'uuid', kind: 'uuid' }, { uuid: TIME, name: 'time', kind: 'double' }, { uuid: SAVED, name: 'saved', kind: 'bool' }, { uuid: LOADED, name: 'loaded', kind: 'json' }],
		}],
		functions,
		bindings: {
			functions: persistence ? bindings : bindings.filter(({ uuid }) => uuid === B_TIME || uuid === B_BACKEND),
			dependencies: [],
			renderers: [{ uuid: RENDERER, bindings: { value: { address: address(TIME, DRAWN) }, again: { address: address(TIME, ROW) }, label: { value: 'text' } } }],
		},
	};
}

/** A monotonic clock and display: `frame(ms)` advances the clock and shows one display frame. */
class Display {
	now = 1000;
	private next = 1;
	readonly pending = new Map<number, () => void>();
	readonly clock = { now: () => this.now };
	readonly scheduler = {
		request: (callback: () => void) => { this.pending.set(this.next, callback); return this.next++; },
		cancel: (handle: unknown) => { this.pending.delete(handle as number); },
	};

	frame(ms = 10): void {
		this.now += ms;
		const callbacks = [...this.pending.values()];
		this.pending.clear();
		callbacks.forEach(callback => callback());
	}
}

const flush = () => new Promise<void>(resolve => setImmediate(resolve));

/** An endpoint whose answers the test gives one by one. */
class Endpoint implements IRuntimePersistenceTransport {
	readonly sent: (readonly IRuntimePersistenceRequest[])[] = [];
	private readonly waiting: { resolve(value: unknown): void; reject(error: unknown): void }[] = [];

	send(requests: readonly IRuntimePersistenceRequest[]): Promise<unknown> {
		this.sent.push(requests);
		return new Promise((resolve, reject) => this.waiting.push({ resolve, reject }));
	}

	async answer(results: unknown): Promise<void> {
		this.waiting.shift()!.resolve(results);
		await flush();
	}

	async fail(message: string): Promise<void> {
		this.waiting.shift()!.reject(new Error(message));
		await flush();
	}
}

const primitives = createTypescriptRuntimePrimitives();
const values = { uuid: ROW, time: 0, saved: false, loaded: null };

async function start(change: Partial<IBrowserHostOptions> = {}) {
	const display = new Display();
	const endpoint = new Endpoint();
	const host = await loadBrowserHost({
		definition: application(), primitives, readInitialRow: async () => values, persistence: endpoint, clock: display.clock, scheduler: display.scheduler, ...change,
	});
	const frames: IRuntimeFrameEvent[] = [];
	const errors: IRuntimeFrameErrorEvent[] = [];
	const diagnostics: IRuntimePersistenceDiagnosticEvent[] = [];
	host.onFrame(event => frames.push(event));
	host.onError(event => errors.push(event));
	host.onPersistenceDiagnostic(event => diagnostics.push(event));
	return { display, endpoint, host, frames, errors, diagnostics };
}

const property = (host: FrontendRuntimeHost, column: string) => host.state.entities.find(({ row_uuid }) => row_uuid === ROW)!.properties[column];

/** Runs `body` with members of globalThis replaced. */
async function withGlobals(members: Record<string, unknown>, body: () => Promise<void>): Promise<void> {
	const before = Object.keys(members).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
	for (const [name, value] of Object.entries(members)) {
		Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
	}
	try {
		await body();
	} finally {
		for (const [name, descriptor] of before) {
			if (descriptor) {
				Object.defineProperty(globalThis, name, descriptor);
			} else {
				Reflect.deleteProperty(globalThis, name);
			}
		}
	}
}

suite('Primitive App Editor - Host Library: browser Host, Load', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const rejected = async (change: Partial<IBrowserHostOptions>, message: RegExp, bindings: readonly string[]) => {
		await assert.rejects(start(change), (error: unknown) => {
			assert.ok(error instanceof RuntimeLibraryError && error.kind === 'load', String(error));
			assert.match(error.message, message);
			assert.deepStrictEqual([...error.bindings], bindings);
			return true;
		});
	};

	test('every row the frontend Plan or a Renderer addresses is read once; the Host starts stopped', async () => {
		const rows: IInitialStateRow[] = [];
		const { host, display } = await start({ readInitialRow: async row => { rows.push(row); return { ...values, time: rows.length }; } });
		assert.deepStrictEqual(rows.map(({ table, row_uuid, bindings }) => [table.schema, table.name, row_uuid, bindings]), [
			['items', 'subject', ROW, [B_TIME, B_SAVE, B_LOAD, RENDERER]],
			['items', 'subject', DRAWN, [RENDERER]],
		]);
		assert.deepStrictEqual(host.runtime.plan, [B_TIME, B_SAVE, B_LOAD]);
		assert.deepStrictEqual(host.state.entities.map(({ row_uuid, properties }) => [row_uuid, properties]), [
			[ROW, { [TIME]: 1, [SAVED]: false, [LOADED]: null }], [DRAWN, { [TIME]: 2, [SAVED]: false, [LOADED]: null }],
		]);
		assert.deepStrictEqual([host.running, display.pending.size], [false, 0]);
		await host.step({ time: 1, progress: 0 });
		host.start();
		display.frame();
		host.stop();
		assert.strictEqual(rows.length, 2, 'no row is read after the Load');
	});

	test('a missing row, a failed read and a malformed Definition reject the Load', async () => {
		await rejected({ readInitialRow: async ({ row_uuid }) => row_uuid === DRAWN ? undefined : values }, /b00000000002' of table 'subject': the row does not exist/, [RENDERER]);
		await rejected({ readInitialRow: async () => { throw new Error('GET failed: 500'); } }, /b00000000001' of table 'subject': GET failed: 500/, [B_TIME, B_SAVE, B_LOAD, RENDERER]);
		await rejected({ readInitialRow: async () => 'text' as unknown as Record<string, unknown> }, /no row values/, [B_TIME, B_SAVE, B_LOAD, RENDERER]);
		await rejected({ definition: undefined }, /must be an object/, []);
		await rejected({ definition: { ...application(), tables: [] } }, /is not in the Application Definition/, [B_TIME, B_SAVE, B_LOAD, RENDERER]);
		let reads = 0;
		const readInitialRow = async () => { reads++; return values; };
		await rejected({ definition: { ...application(), tables: [{ uuid: T, name: 'subject', columns: [{ name: 'time' }] }] }, readInitialRow }, /column \[0\] uuid/, []);
		assert.strictEqual(reads, 0);
		await rejected({ primitives: new Map() }, /Set/, []);
	});

	test('a missing capability rejects the Load before a row is read; nothing takes its place', async () => {
		let reads = 0;
		const readInitialRow = async () => { reads++; return values; };
		await rejected({ persistence: undefined, readInitialRow }, new RegExp(`host capability unavailable: context frontend, capability persistence\\.remote, library ${HOST_LIBRARY_ID}`), [B_SAVE, B_LOAD]);
		await withGlobals({ requestAnimationFrame: undefined, cancelAnimationFrame: undefined }, () => rejected({ scheduler: undefined, readInitialRow }, /capability runtime\.frame_loop/, []));
		assert.strictEqual(reads, 0);
		// A Save / Load Binding of the backend only needs nothing of this Host.
		const { host } = await start({ definition: application(false), persistence: undefined });
		assert.deepStrictEqual(host.runtime.plan, [B_TIME]);
	});

	test('the defaults are performance.now and requestAnimationFrame of the browser', async () => {
		const display = new Display();
		await withGlobals({
			performance: { now: () => display.now },
			requestAnimationFrame(this: unknown, callback: (time: number) => void) { return display.scheduler.request(() => callback(123)); },
			cancelAnimationFrame: (handle: number) => display.scheduler.cancel(handle),
		}, async () => {
			const { host, frames } = await start({ clock: undefined, scheduler: undefined });
			host.start();
			display.frame(16);
			assert.deepStrictEqual(frames.map(({ input }) => input.time), [0.016]);
			host.stop();
			assert.strictEqual(display.pending.size, 0);
		});
	});
});

suite('Primitive App Editor - Host Library: browser Host, frames', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('one frame per display frame with the time since the first start; stop cancels the pending one', async () => {
		const { display, host, frames } = await start();
		host.start();
		host.start();
		assert.strictEqual(display.pending.size, 1);
		display.frame(16);
		display.frame(16);
		host.stop();
		assert.strictEqual(display.pending.size, 0);
		display.frame(16);
		host.start();
		display.frame(16);
		host.stop();
		assert.deepStrictEqual(frames.map(({ frame, input }) => [frame, input.time]), [[1, 0.016], [2, 0.032], [3, 0.064]]);
		assert.strictEqual(property(host, TIME), 0.064);
	});

	test('setInput / clearInput / emit / setProgress reach the next frame; events are consumed', async () => {
		const { display, host, frames } = await start();
		host.onFrame(({ frame }) => { if (frame === 1) { host.setInput('late', 1); } });
		host.start();
		const value = { deep: [1] };
		host.setInput('speed', value);
		value.deep.push(2);
		host.emit('jump', { height: 1 });
		host.emit('other');
		host.setProgress(0.5);
		display.frame();
		host.clearInput('speed');
		display.frame();
		host.stop();
		assert.deepStrictEqual(frames.map(({ input }) => [input.input, input.events, input.progress]), [
			[{ speed: { deep: [1] } }, [{ key: 'jump', payload: { height: 1 } }, { key: 'other' }], 0.5],
			[{ late: 1 }, [], 0.5],
		]);
		assert.throws(() => host.setProgress(Number.NaN), /finite/);
	});

	test('a frame reject keeps the Runtime State, stops the loop and tells the Application; start resumes', async () => {
		const definition = application();
		// On any event the Save reads an input the frame does not have.
		Object.assign(definition.bindings.functions[1], { execution: { kind: 'event', contexts: ['frontend'] }, inputs: { data: { source: 'input', key: 'data' } } });
		const { display, host, errors, endpoint } = await start({ definition });
		let running: boolean | undefined;
		host.onError(() => { running = host.running; });
		host.start();
		display.frame();
		const before = host.state;
		host.emit('load');
		display.frame();
		assert.ok(errors.length === 1 && errors[0].error instanceof RuntimeLibraryError && errors[0].error.kind === 'frame');
		assert.deepStrictEqual([running, host.running, display.pending.size, endpoint.sent.length], [false, false, 0, 0]);
		assert.deepStrictEqual(host.state, before);
		host.start();
		display.frame();
		host.stop();
		assert.deepStrictEqual([errors.length, host.runtime.frames, endpoint.sent.length], [1, 2, 0], 'the events of the rejected frame are not redelivered');
		await assert.rejects(host.step({ time: Number.NaN, progress: 0 }), RuntimeLibraryError);
		assert.strictEqual(errors.length, 2);
	});

	test('a failing listener changes no frame', async () => {
		const failures: unknown[] = [];
		const { host, frames } = await start({ onListenerError: error => failures.push(error) });
		const remove = host.onFrame(() => { throw new Error('observer'); });
		await host.step({ time: 1, progress: 0 });
		remove();
		await host.step({ time: 2, progress: 0 });
		assert.deepStrictEqual([failures.length, frames.length, host.state.time], [1, 2, 2]);
	});
});

suite('Primitive App Editor - Host Library: browser Host, remote persistence', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('one batch in flight, in the order of the frames; a Result reaches the first frame after its response', async () => {
		const { display, endpoint, host, frames } = await start();
		host.start();
		host.setInput('save', true);
		display.frame();
		host.clearInput('save');
		host.emit('load');
		display.frame();
		display.frame();
		assert.deepStrictEqual(endpoint.sent, [[saveRequest]]);
		assert.strictEqual(property(host, SAVED), false);
		await endpoint.answer([saveOk]);
		assert.deepStrictEqual(endpoint.sent, [[saveRequest], [loadRequest]]);
		assert.strictEqual(property(host, SAVED), false);
		display.frame();
		assert.strictEqual(property(host, SAVED), true);
		await endpoint.answer([{ ...loadRequest, status: 'ok', value: { hp: 3 } }]);
		display.frame();
		display.frame();
		host.stop();
		assert.deepStrictEqual(property(host, LOADED), { hp: 3 });
		assert.deepStrictEqual(frames.map(({ input }) => input.persistence?.length ?? 0), [0, 0, 0, 1, 1, 0]);
	});

	test('step waits for the pending batches, also when steps are called without waiting for each other', async () => {
		const { endpoint, host, frames } = await start();
		const steps = [
			host.step({ time: 1, progress: 0, input: { save: true } }),
			host.step({ time: 2, progress: 0, events: ['load'] }),
			host.step({ time: 3, progress: 0 }),
		];
		await flush();
		assert.deepStrictEqual([frames.length, endpoint.sent.length], [1, 1]);
		await endpoint.answer([saveOk]);
		assert.deepStrictEqual([frames.length, endpoint.sent.length, property(host, SAVED)], [2, 2, true]);
		await endpoint.answer([{ ...loadRequest, status: 'not_found' }]);
		const [, , last] = await Promise.all(steps);
		assert.deepStrictEqual(last.diagnostics, [{ ...loadRequest, status: 'not_found' }]);
		assert.strictEqual(property(host, LOADED), null);
		await assert.rejects(host.step({ time: 4, progress: 0, persistence: [] }), /supplied by the Persistence Host/);
	});

	test('a failed batch fails all its Requests with one Diagnostic, is not sent again and does not hold the next one', async () => {
		const { endpoint, host, diagnostics } = await start();
		await host.step({ time: 1, progress: 0, input: { save: true }, events: ['load'] });
		await endpoint.fail('connection lost');
		assert.deepStrictEqual(diagnostics.map(({ requests, results, message }) => [requests, results.map(({ status }) => status), message]), [
			[[saveRequest, loadRequest], ['failed', 'failed'], 'Persistence endpoint: connection lost; the batch is failed'],
		]);
		assert.strictEqual(endpoint.sent.length, 1);
		const result = await host.step({ time: 2, progress: 0, input: { save: true } });
		assert.deepStrictEqual(result.diagnostics, [{ ...loadRequest, status: 'failed' }]);
		assert.strictEqual(property(host, SAVED), false);
		await endpoint.answer([saveOk]);
		await host.step({ time: 3, progress: 0 });
		assert.strictEqual(property(host, SAVED), true);
		assert.strictEqual(endpoint.sent.length, 2);
	});

	test('a rejected frame leaves its Results to the next frame', async () => {
		const { endpoint, host } = await start();
		await host.step({ time: 1, progress: 0, input: { save: true } });
		await endpoint.answer([saveOk]);
		await assert.rejects(host.step({ time: Number.NaN, progress: 0 }), RuntimeLibraryError);
		assert.strictEqual(property(host, SAVED), false);
		await host.step({ time: 2, progress: 0 });
		assert.strictEqual(property(host, SAVED), true);
	});

	test('a response that is not one valid Result per Request fails the batch', async () => {
		const answer = (results: unknown): IRuntimePersistenceTransport => ({ send: async () => results });
		const loadOk = { ...loadRequest, status: 'ok', value: 1 };
		assert.deepStrictEqual(await performPersistenceBatch(answer([loadOk, { ...saveOk, value: 1 }]), [loadRequest, saveRequest]), { results: [loadOk, saveOk] });
		for (const results of [undefined, {}, [], [loadOk], [{ ...saveOk }, loadOk], [{ ...loadRequest, status: 'ok' }, saveOk], [{ ...loadOk, status: 'done' }, saveOk], [loadOk, { ...saveOk, status: 'not_found' }], [loadOk, null]]) {
			const outcome = await performPersistenceBatch(answer(results), [loadRequest, saveRequest]);
			assert.ok(outcome.diagnostic, JSON.stringify(results));
			assert.deepStrictEqual(outcome.results.map(({ status }) => status), ['failed', 'failed']);
		}
	});

	test('the transport POSTs the batch once with the request options of the Application; anything but 2xx rejects', async () => {
		const calls: [string, RequestInit][] = [];
		let response = () => new Response(JSON.stringify({ results: [saveOk] }));
		await withGlobals({ fetch: async (url: string, init: RequestInit) => { calls.push([url, init]); return response(); } }, async () => {
			const transport = createPersistenceTransport('http://api', { method: 'GET', body: 'x', credentials: 'include', headers: { authorization: 'Bearer t', 'Content-Type': 'text/plain' } });
			assert.deepStrictEqual(await transport.send([saveRequest]), [saveOk]);
			const [[url, init]] = calls;
			assert.deepStrictEqual([url, init.method, init.credentials, init.cache, JSON.parse(init.body as string)], [`http://api${PERSISTENCE_ENDPOINT}`, 'POST', 'include', 'no-store', { requests: [saveRequest] }]);
			assert.deepStrictEqual([...init.headers as Headers], [['authorization', 'Bearer t'], ['content-type', 'application/json']]);

			for (const [body, status, message] of [
				[JSON.stringify({ title: 'Invalid', detail: 'requests[0]: key' }), 400, '400 requests[0]: key'],
				[JSON.stringify({ title: 'No scope' }), 403, '403 No scope'],
				['<html>', 500, '500 Broken'],
			] as const) {
				calls.length = 0;
				response = () => new Response(body, { status, statusText: 'Broken' });
				const outcome = await performPersistenceBatch(transport, [saveRequest]);
				assert.deepStrictEqual([outcome.results.map(result => result.status), outcome.diagnostic, calls.length], [['failed'], `Persistence endpoint: POST ${PERSISTENCE_ENDPOINT} failed: ${message}; the batch is failed`, 1]);
			}
			for (const body of ['null', '[]', 'not json']) {
				response = () => new Response(body);
				assert.ok((await performPersistenceBatch(transport, [saveRequest])).diagnostic, body);
			}
			response = () => { throw new TypeError('fetch failed'); };
			assert.match((await performPersistenceBatch(transport, [saveRequest])).diagnostic!, /fetch failed/);
		});
	});
});

suite('Primitive App Editor - Host Library: browser Host, sources', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const entry = hostLibraryRegistry.find(({ id }) => id === HOST_LIBRARY_ID)!;
	const directory = `hostLibrary/${entry.resource}`;
	const names = readdirSync(join(commonDir, directory)).sort();
	const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').split('\n').filter(line => line.trim() !== '').join('\n');

	test('the Library depends only on itself and the typescript Runtime Library, and keeps nothing in the browser', () => {
		assert.deepStrictEqual(names, ['host.ts', 'load.ts', 'persistence.ts']);
		for (const name of names) {
			const code = withoutComments(read(`${directory}/${name}`));
			const modules = [...code.matchAll(/\bfrom '([^']+)'/g)].map(match => match[1]);
			assert.ok(modules.length > 0 && modules.every(module => /^(\.|\.\.\/\.\.\/\.\.\/runtimeLibrary\/typescript)\/[a-z]+\.js$/.test(module)), `${name}: ${modules}`);
			// Those two leave the Runtime Library with library.host-storage-build-integration.
			assert.ok(!modules.some(module => /runtimeLibrary\/typescript\/(host|persistence)\.js$/.test(module)), name);
			assert.doesNotMatch(code, /\b(require|import)\s*\(|\b(localStorage|sessionStorage|indexedDB|caches|document|window|process|Buffer|setTimeout|setInterval|WebSocket|XMLHttpRequest)\b/, name);
		}
	});

	test('the Library keeps the contract of the Host the Build outputs until the Build uses this Library', () => {
		const code = (path: string) => withoutComments(read(path)).split('\n').filter(line => !line.startsWith('import ')).join('\n');
		const wait = '\t\twhile (this.inFlight) {\n\t\t\tawait this.inFlight;\n\t\t}\n\t\tconst persistence = this.takePersistence();';
		const host = code(`${directory}/host.ts`);
		assert.ok(host.includes(wait));
		assert.strictEqual(host.replace(wait, '\t\tawait this.settled();\n\t\tconst persistence = this.takePersistence();'), code('runtimeLibrary/typescript/host.ts'));
		assert.ok(code(`${directory}/persistence.ts`).startsWith(code('runtimeLibrary/typescript/persistence.ts')));
		const generated = read('generatedFunctionRuntime.ts');
		assert.ok(generated.includes(`RUNTIME_PERSISTENCE_ENDPOINT = '${PERSISTENCE_ENDPOINT}'`));
	});
});
