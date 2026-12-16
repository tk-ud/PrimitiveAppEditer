/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - TypeScript Runtime Library: conformance runner, Frontend Runtime Host, Library Resource (runtime.library-typescript)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Generated Function Runtime, 22. Runtime Contract,
 *  22. Runtime Conformance)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { readdirSync, readFileSync } from 'fs';
import { FileAccess } from '../../../../../base/common/network.js';
import { join, resolve } from '../../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { createTypescriptRuntimePrimitives } from '../../common/runtimeLibrary/runtimeLibraryPrimitives.js';
import { runtimeLibraryResources } from '../../common/runtimeLibrary/runtimeLibraryResources.js';
import {
	checkRuntimeConformanceVectorFile,
	IRuntimeConformanceCase,
	IRuntimeConformanceFrame,
	IRuntimeConformanceFrameResult,
	IRuntimeConformanceReject,
	IRuntimeConformanceState,
	IRuntimeConformanceVectorFile,
	runtimeConformanceValueEquals,
	uncoveredRuntimeConformanceCases,
} from '../../common/runtimeLibrary/runtimeConformance.js';
import { IRuntimeBindingInput, IRuntimeDefinition } from '../../common/runtimeLibrary/typescript/definition.js';
import { IRuntimeFrameInput, IRuntimeFrameResult, IRuntimePersistenceRequest } from '../../common/runtimeLibrary/typescript/frame.js';
import { FrontendRuntimeHost, IRuntimeFrameErrorEvent, IRuntimeFrameEvent, IRuntimePersistenceDiagnosticEvent } from '../../common/runtimeLibrary/typescript/host.js';
import { IRuntimePersistenceTransport, performPersistenceBatch } from '../../common/runtimeLibrary/typescript/persistence.js';
import { RuntimePrimitiveTable } from '../../common/runtimeLibrary/typescript/load.js';
import { Runtime } from '../../common/runtimeLibrary/typescript/runtime.js';
import { RuntimeLibraryError } from '../../common/runtimeLibrary/typescript/support.js';

/** runtimeLibrary/ in the source tree (the test may run from out/, where only compiled JavaScript exists). */
const libraryDir = resolve(FileAccess.asFileUri('vs/workbench/contrib/primitiveAppEditor/common/runtimeLibrary').fsPath)
	.replaceAll('\\', '/').replace('/out/vs/', '/src/vs/');
const vectorDir = join(libraryDir, 'vectors');
const vectorFiles = readdirSync(vectorDir).filter(file => file.endsWith('.json')).sort();
const vectors: readonly { readonly file: string; readonly raw: unknown }[] = vectorFiles.map(file => ({ file, raw: JSON.parse(readFileSync(join(vectorDir, file), 'utf8')) }));

const primitives = createTypescriptRuntimePrimitives();

// #region typescript runner

function isFrameReject(expect: IRuntimeConformanceFrame['expect']): expect is { readonly reject: IRuntimeConformanceReject } {
	return (expect as { readonly reject?: unknown }).reject !== undefined;
}

function assertConforms(actual: unknown, expected: unknown, where: string): void {
	if (!runtimeConformanceValueEquals(actual, expected)) {
		assert.fail(`${where}\n  actual:   ${JSON.stringify(actual)}\n  expected: ${JSON.stringify(expected)}`);
	}
}

/** A reject is compared by kind and binding uuids only, never by message. */
function assertReject(error: unknown, expected: IRuntimeConformanceReject, where: string): void {
	assert.ok(error instanceof RuntimeLibraryError, `${where}: not a Runtime Library reject: ${error instanceof Error ? error.stack : String(error)}`);
	assert.deepStrictEqual({ kind: error.kind, bindings: [...error.bindings] }, { kind: expected.kind, bindings: [...expected.bindings].sort() }, `${where}: ${error.message}`);
}

const addressKey = (target: { readonly table_uuid: string; readonly row_uuid: string; readonly column_uuid: string }) => `${target.table_uuid}/${target.row_uuid}/${target.column_uuid}`;

function sortTargets(targets: IRuntimeConformanceFrameResult['targets']): IRuntimeConformanceFrameResult['targets'] {
	return [...targets].sort((a, b) => addressKey(a) < addressKey(b) ? -1 : addressKey(a) > addressKey(b) ? 1 : 0);
}

function sortEntities(state: IRuntimeConformanceState): IRuntimeConformanceState {
	return { ...state, entities: [...state.entities].sort((a, b) => a.row_uuid < b.row_uuid ? -1 : a.row_uuid > b.row_uuid ? 1 : 0) };
}

/** Runs one case through the typescript Runtime Library and compares every frame. Returns the number of frames executed. */
function run(entry: IRuntimeConformanceCase, where: string, table: RuntimePrimitiveTable = primitives): number {
	let runtime: Runtime;
	try {
		runtime = new Runtime(entry.definition as unknown as IRuntimeDefinition, entry.initial_state, { primitives: table });
	} catch (error) {
		if (!entry.load) {
			throw new Error(`${where}: unexpected Load reject: ${error instanceof Error ? error.message : String(error)}`);
		}
		assertReject(error, entry.load.reject, `${where} Load`);
		return 0;
	}
	assert.ok(!entry.load, `${where}: expected a Load reject, but the Runtime loaded`);
	let executed = 0;
	for (const [i, frame] of (entry.frames ?? []).entries()) {
		const at = `${where} frame[${i}]`;
		const before = runtime.state;
		let result: IRuntimeFrameResult;
		try {
			// `null` time / progress stands for a non-finite value; the Runtime receives it as is (frame reject).
			result = runtime.step(frame.input as unknown as IRuntimeFrameInput);
		} catch (error) {
			if (!isFrameReject(frame.expect)) {
				throw new Error(`${at}: unexpected frame reject: ${error instanceof Error ? error.message : String(error)}`);
			}
			assertReject(error, frame.expect.reject, at);
			assertConforms(sortEntities(runtime.state), sortEntities(before), `${at}: a rejected frame must leave the Runtime State unchanged`);
			assertConforms(runtime.state, before, `${at}: a rejected frame must leave time / progress / input / events / functions unchanged`);
			executed++;
			continue;
		}
		if (isFrameReject(frame.expect)) {
			assert.fail(`${at}: expected a frame reject, but the frame committed`);
		}
		const expected = frame.expect.result;
		assertConforms(result.executed, expected.executed, `${at}: executed`);
		assertConforms(sortTargets(result.targets), sortTargets(expected.targets), `${at}: targets`);
		assertConforms(result.persistence, expected.persistence, `${at}: persistence`);
		assertConforms(result.diagnostics, expected.diagnostics, `${at}: diagnostics`);
		assertConforms(sortEntities(runtime.state), sortEntities(frame.expect.state), `${at}: Next State`);
		executed++;
	}
	return executed;
}

// #endregion

suite('Primitive App Editor - TypeScript Runtime Library: Runtime Conformance Vectors (typescript runner)', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('the runner reads the same vector files, which pass the schema check and cover every required case', () => {
		assert.ok(vectors.length > 0, `no vector files in ${vectorDir}`);
		for (const { file, raw } of vectors) {
			assert.deepStrictEqual(checkRuntimeConformanceVectorFile(raw, file), [], file);
		}
		assert.deepStrictEqual(uncoveredRuntimeConformanceCases(vectors.map(vector => vector.raw as IRuntimeConformanceVectorFile)), []);
	});

	test('Executor Resolve table: every Primitive Library Registry executor resolves to its typescript implementation', () => {
		assert.strictEqual(primitives.size, 32);
		for (const [executor, implementation] of primitives) {
			assert.strictEqual(implementation.definition.executor, executor);
		}
	});

	// Every case is run; none is rewritten or skipped, and every frame is counted.
	let total = 0;
	for (const { file, raw } of vectors) {
		for (const entry of (raw as IRuntimeConformanceVectorFile).cases) {
			test(`${file}: ${entry.name}`, () => {
				const frames = run(entry, `${file} '${entry.name}'`);
				assert.strictEqual(frames, entry.frames?.length ?? 0);
				total += frames;
			});
		}
	}

	test('every frame of every vector was executed by the typescript runner', () => {
		const expected = vectors.flatMap(vector => (vector.raw as IRuntimeConformanceVectorFile).cases).reduce((sum, entry) => sum + (entry.frames?.length ?? 0), 0);
		assert.ok(expected > 0);
		assert.strictEqual(total, expected);
	});

	test('Executor Resolve never falls back: an executor without a typescript implementation is a Load reject', () => {
		const entry = vectors.flatMap(vector => (vector.raw as IRuntimeConformanceVectorFile).cases).find(candidate => candidate.frames !== undefined)!;
		const executor = entry.definition.functions[0].executor;
		const table = new Map(primitives);
		table.delete(executor);
		assert.throws(() => new Runtime(entry.definition as unknown as IRuntimeDefinition, entry.initial_state, { primitives: table }),
			(error: unknown) => error instanceof RuntimeLibraryError && error.kind === 'load' && error.message.includes(executor));
	});
});

// #region Frontend Runtime Host

const T = '00000000-0000-4000-8000-a00000000001';
const R = '00000000-0000-4000-8000-b00000000001';
const C1 = '00000000-0000-4000-8000-c00000000001';
const C2 = '00000000-0000-4000-8000-c00000000002';
const F_SET = '00000000-0000-4000-8000-f00000000001';
const B_TIME = '00000000-0000-4000-8000-d00000000001';
const B_INPUT = '00000000-0000-4000-8000-d00000000002';
const B_EVENT = '00000000-0000-4000-8000-d00000000003';
const F_TRIGGER = '00000000-0000-4000-8000-f00000000002';
const C3 = '00000000-0000-4000-8000-c00000000003';

/** time -> c1 (tick, contexts frontend), input 'speed' -> c2 (input, frontend + backend), events 'jump' -> c3 (event, backend only). */
function hostDefinition(): IRuntimeDefinition {
	const setDouble = { uuid: F_SET, name: 'set_double', executor: 'Set', input: [{ name: 'value', kind: 'double' }], constructor: [], parameters: [], output: { kind: 'double' } };
	const trigger = { uuid: F_TRIGGER, name: 'trigger', executor: 'Trigger', input: [{ name: 'events', kind: 'json' }], constructor: [], parameters: [], output: { kind: 'bool' } };
	const target = (column: string, merge = 'overwrite') => ({ address: { table_uuid: T, row_uuid: R, column_uuid: column }, merge: { kind: merge } });
	return {
		tables: [{ uuid: T, name: 'subject', columns: [{ uuid: C1, name: 'c1', kind: 'double' }, { uuid: C2, name: 'c2', kind: 'double' }, { uuid: C3, name: 'c3', kind: 'bool' }] }],
		functions: [setDouble, trigger],
		bindings: [
			{ uuid: B_TIME, index: 0, function: { uuid: F_SET }, constructor: {}, execution: { kind: 'tick', contexts: ['frontend'] }, inputs: { value: { source: 'time' } }, parameters: {}, target: target(C1) },
			{ uuid: B_INPUT, index: 1, function: { uuid: F_SET }, constructor: {}, execution: { kind: 'input', contexts: ['frontend', 'backend'] }, inputs: { value: { source: 'input', key: 'speed' } }, parameters: {}, target: target(C2, 'overlay') },
			{ uuid: B_EVENT, index: 2, function: { uuid: F_TRIGGER }, constructor: {}, execution: { kind: 'event', contexts: ['backend'] }, inputs: { events: { source: 'event', key: 'jump' } }, parameters: {}, target: target(C3) },
		],
		dependencies: [],
	};
}

const hostInitialState = { entities: [{ table_uuid: T, row_uuid: R, properties: { [C1]: 0, [C2]: 10, [C3]: false } }] };

/** A fake monotonic clock and display-frame scheduler: `frame(ms)` advances the clock and runs the pending callbacks. */
class FakeDisplay {
	now = 1000;
	private next = 1;
	readonly pending = new Map<number, () => void>();
	readonly clock = { now: () => this.now };
	readonly scheduler = {
		request: (callback: () => void) => { const handle = this.next++; this.pending.set(handle, callback); return handle; },
		cancel: (handle: unknown) => { this.pending.delete(handle as number); },
	};

	frame(ms: number): void {
		this.now += ms;
		const callbacks = [...this.pending.values()];
		this.pending.clear();
		for (const callback of callbacks) {
			callback();
		}
	}
}

function propertiesOf(host: FrontendRuntimeHost): Readonly<Record<string, unknown>> {
	return host.state.entities[0].properties;
}

suite('Primitive App Editor - TypeScript Runtime Library: Frontend Runtime Host', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	/** `context: 'all'` loads every Binding (no Context filter). */
	function createHost(context: 'frontend' | 'backend' | 'all' = 'frontend', display = new FakeDisplay()) {
		const runtime = new Runtime(hostDefinition(), hostInitialState, { primitives, context: context === 'all' ? undefined : context });
		const host = new FrontendRuntimeHost(runtime, { clock: display.clock, scheduler: display.scheduler });
		const frames: IRuntimeFrameEvent[] = [];
		const errors: IRuntimeFrameErrorEvent[] = [];
		host.onFrame(event => frames.push(event));
		host.onError(event => errors.push(event));
		return { display, runtime, host, frames, errors };
	}

	test('the Context Plan holds the Bindings whose contexts include the Context, in 20. Order', () => {
		assert.deepStrictEqual(new Runtime(hostDefinition(), hostInitialState, { primitives, context: 'frontend' }).plan, [B_TIME, B_INPUT]);
		assert.deepStrictEqual(new Runtime(hostDefinition(), hostInitialState, { primitives, context: 'backend' }).plan, [B_INPUT, B_EVENT]);
		assert.deepStrictEqual(new Runtime(hostDefinition(), hostInitialState, { primitives }).plan, [B_TIME, B_INPUT, B_EVENT]);
		const undefinedContext = hostDefinition();
		const bindings = undefinedContext.bindings.map((binding, i) => i === 0 ? { ...binding, execution: { kind: binding.execution.kind } } : binding);
		assert.throws(() => new Runtime({ ...undefinedContext, bindings }, hostInitialState, { primitives, context: 'frontend' }),
			(error: unknown) => error instanceof RuntimeLibraryError && error.kind === 'load' && error.bindings.join() === B_TIME);
	});

	test('Load reject: a referenced row missing from the Initial State does not start the Runtime', () => {
		assert.throws(() => new Runtime(hostDefinition(), { entities: [] }, { primitives, context: 'frontend' }),
			(error: unknown) => error instanceof RuntimeLibraryError && error.kind === 'load' && error.bindings.join() === B_TIME);
	});

	test('start runs one frame per display frame with monotonic time from the start; stop cancels the pending frame', () => {
		const { display, host, frames, runtime } = createHost();
		assert.strictEqual(host.running, false);
		host.start();
		host.start(); // no-op while running
		assert.strictEqual(display.pending.size, 1);
		display.frame(16);
		display.frame(16);
		assert.deepStrictEqual(frames.map(frame => [frame.frame, frame.input.time]), [[1, 0.016], [2, 0.032]]);
		assert.strictEqual(propertiesOf(host)[C1], 0.032);
		assert.strictEqual(runtime.frames, 2);
		host.stop();
		assert.strictEqual(host.running, false);
		assert.strictEqual(display.pending.size, 0);
		display.frame(16);
		assert.strictEqual(frames.length, 2, 'no frame after stop');
		host.start();
		display.frame(16);
		assert.strictEqual(frames[2].input.time, 0.064, 'time counts from the Runtime start, not from the restart');
	});

	test('setInput / clearInput / setProgress / emit: the frame captures a snapshot; events are consumed in arrival order', () => {
		const { display, host, frames } = createHost('all');
		host.start();
		host.setInput('speed', 2);
		host.setProgress(0.25);
		host.emit('jump', { height: 1 });
		host.emit('other');
		display.frame(10);
		const first = frames[0];
		assert.deepStrictEqual(first.input.input, { speed: 2 });
		assert.strictEqual(first.input.progress, 0.25);
		assert.deepStrictEqual(first.input.events, [{ key: 'jump', payload: { height: 1 } }, { key: 'other' }]);
		assert.deepStrictEqual(first.result.executed, [B_TIME, B_INPUT, B_EVENT]);
		assert.strictEqual(propertiesOf(host)[C2], 12, 'overlay: 10 + 2');
		assert.strictEqual(propertiesOf(host)[C3], true);
		display.frame(10);
		assert.deepStrictEqual(frames[1].input.events, [], 'events are consumed by the frame');
		assert.deepStrictEqual(frames[1].input.input, { speed: 2 }, 'input stays until cleared');
		host.clearInput('speed');
		display.frame(10);
		assert.deepStrictEqual(frames[2].result.executed, [B_TIME]);
		assert.strictEqual(host.state.progress, 0.25);
		assert.throws(() => host.setProgress(Number.NaN));
	});

	test('a change during a frame belongs to the next frame', () => {
		const { display, host, frames } = createHost();
		host.onFrame(event => { if (event.frame === 1) { host.setInput('speed', 5); } });
		host.start();
		display.frame(10);
		assert.deepStrictEqual(frames[0].input.input, {});
		display.frame(10);
		assert.deepStrictEqual(frames[1].input.input, { speed: 5 });
		assert.strictEqual(propertiesOf(host)[C2], 15);
	});

	test('frame reject: Runtime State unchanged, the loop stops, the Application is notified, events are not redelivered', () => {
		const definition = hostDefinition();
		// B_INPUT reads input 'speed' but triggers on any input: an input without 'speed' rejects the frame.
		const bindings = definition.bindings.map(binding => binding.uuid === B_INPUT ? { ...binding, execution: { kind: 'event', contexts: ['frontend'] } } : binding);
		const display = new FakeDisplay();
		const host = new FrontendRuntimeHost(new Runtime({ ...definition, bindings }, hostInitialState, { primitives, context: 'frontend' }), { clock: display.clock, scheduler: display.scheduler });
		const errors: IRuntimeFrameErrorEvent[] = [];
		let runningWhenNotified: boolean | undefined;
		host.onError(event => { errors.push(event); runningWhenNotified = host.running; });
		host.start();
		display.frame(10);
		const before = host.state;
		host.emit('go');
		display.frame(10);
		assert.strictEqual(errors.length, 1);
		assert.ok(errors[0].error instanceof RuntimeLibraryError && errors[0].error.kind === 'frame' && errors[0].error.bindings.join() === B_INPUT);
		assert.strictEqual(errors[0].frame, 2);
		assert.strictEqual(runningWhenNotified, false);
		assert.strictEqual(host.running, false);
		assert.strictEqual(display.pending.size, 0);
		assert.deepStrictEqual(host.state, before);
		host.start();
		display.frame(10);
		assert.strictEqual(errors.length, 1, 'the rejected frame events are not redelivered');
		assert.strictEqual(host.runtime.frames, 2);
	});

	test('step(frameInput) executes an explicit frame; a reject rejects and notifies', async () => {
		const { host, frames, errors } = createHost();
		const result = await host.step({ time: 5, progress: 0, input: { speed: 1 } });
		assert.deepStrictEqual(result.executed, [B_TIME, B_INPUT]);
		assert.strictEqual(frames.length, 1);
		assert.strictEqual(propertiesOf(host)[C1], 5);
		await assert.rejects(host.step({ time: Number.POSITIVE_INFINITY, progress: 0 }), (error: unknown) => error instanceof RuntimeLibraryError && error.kind === 'frame');
		assert.strictEqual(errors.length, 1);
		assert.strictEqual(host.state.time, 5);
	});

	test('Persistence Results handed to the Host are passed to the next loop frame and reflected into the Save target', () => {
		const F_SAVE = '00000000-0000-4000-8000-f00000000003';
		const B_SAVE = '00000000-0000-4000-8000-d00000000004';
		const definition = hostDefinition();
		const save = { uuid: F_SAVE, name: 'save', executor: 'Save', input: [{ name: 'data', kind: 'json' }], constructor: [], parameters: [{ name: 'key', kind: 'text' }], output: { kind: 'bool' } };
		const binding: IRuntimeBindingInput = {
			uuid: B_SAVE, index: 3, function: { uuid: F_SAVE }, constructor: {}, execution: { kind: 'event', contexts: ['frontend'] },
			inputs: { data: { source: 'constant', value: { score: 1 } } }, parameters: { key: { source: 'constant', value: ' slot ' } },
			target: { address: { table_uuid: T, row_uuid: R, column_uuid: C3 }, merge: { kind: 'overwrite' } },
		};
		const display = new FakeDisplay();
		const host = new FrontendRuntimeHost(new Runtime({ ...definition, functions: [...definition.functions, save], bindings: [...definition.bindings, binding] }, hostInitialState, { primitives, context: 'frontend' }), { clock: display.clock, scheduler: display.scheduler });
		const frames: IRuntimeFrameEvent[] = [];
		host.onFrame(event => frames.push(event));
		host.start();
		host.emit('save');
		display.frame(10);
		assert.deepStrictEqual(frames[0].result.persistence, [{ binding_uuid: B_SAVE, operation: 'save', key: 'slot', data: { score: 1 } }]);
		assert.strictEqual(propertiesOf(host)[C3], false, 'no Save target change in the frame that issued the Request');
		host.deliverPersistence([{ binding_uuid: B_SAVE, operation: 'save', key: 'slot', status: 'ok' }]);
		display.frame(10);
		assert.deepStrictEqual(frames[1].input.persistence, [{ binding_uuid: B_SAVE, operation: 'save', key: 'slot', status: 'ok' }]);
		assert.strictEqual(propertiesOf(host)[C3], true);
		display.frame(10);
		assert.strictEqual(frames[2].input.persistence, undefined, 'a Result is delivered once');
		host.stop();
	});

	test('a listener failure never changes the outcome of a frame', () => {
		const display = new FakeDisplay();
		const failures: unknown[] = [];
		const host = new FrontendRuntimeHost(new Runtime(hostDefinition(), hostInitialState, { primitives, context: 'frontend' }), { clock: display.clock, scheduler: display.scheduler, onListenerError: error => failures.push(error) });
		host.onFrame(() => { throw new Error('observer'); });
		const seen: number[] = [];
		const unsubscribe = host.onFrame(event => seen.push(event.frame));
		host.start();
		display.frame(10);
		unsubscribe();
		display.frame(10);
		assert.deepStrictEqual(seen, [1]);
		assert.strictEqual(failures.length, 2);
		assert.strictEqual(host.runtime.frames, 2);
		assert.strictEqual(host.running, true);
		host.stop();
	});

	test('the state read is detached from Runtime Memory', async () => {
		const { host } = createHost();
		await host.step({ time: 1, progress: 0, input: { speed: 1 } });
		const state = host.state as { input: Record<string, unknown> };
		state.input.speed = 99;
		assert.deepStrictEqual(host.state.input, { speed: 1 });
	});
});

// #region Frontend Persistence Host

const F_SAVE = '00000000-0000-4000-8000-f00000000013';
const F_LOAD = '00000000-0000-4000-8000-f00000000014';
const B_SAVE = '00000000-0000-4000-8000-d00000000013';
const B_LOAD = '00000000-0000-4000-8000-d00000000014';
const C_DATA = '00000000-0000-4000-8000-c00000000013';
const C_SAVED = '00000000-0000-4000-8000-c00000000014';
const C_LOADED = '00000000-0000-4000-8000-c00000000015';

/** Save (input 'save') of the data column under key 'slot' -> saved (bool); Load (event 'load') of 'slot' -> loaded (json). */
function persistenceDefinition(): IRuntimeDefinition {
	const save = { uuid: F_SAVE, name: 'save', executor: 'Save', input: [{ name: 'data', kind: 'json' }], constructor: [], parameters: [{ name: 'key', kind: 'text' }], output: { kind: 'bool' } };
	const load = { uuid: F_LOAD, name: 'load', executor: 'Load', input: [], constructor: [], parameters: [{ name: 'key', kind: 'text' }], output: { kind: 'json' } };
	const at = (column: string) => ({ table_uuid: T, row_uuid: R, column_uuid: column });
	return {
		tables: [{ uuid: T, name: 'subject', columns: [{ uuid: C_DATA, name: 'data', kind: 'json' }, { uuid: C_SAVED, name: 'saved', kind: 'bool' }, { uuid: C_LOADED, name: 'loaded', kind: 'json' }] }],
		functions: [save, load],
		bindings: [
			{ uuid: B_SAVE, index: 0, function: { uuid: F_SAVE }, constructor: {}, execution: { kind: 'input', contexts: ['frontend'] }, inputs: { data: { source: 'state', address: at(C_DATA) } }, parameters: { key: { source: 'constant', value: 'slot' } }, target: { address: at(C_SAVED), merge: { kind: 'overwrite' } } },
			{ uuid: B_LOAD, index: 1, function: { uuid: F_LOAD }, constructor: {}, execution: { kind: 'event', contexts: ['frontend'] }, inputs: {}, parameters: { key: { source: 'constant', value: 'slot' } }, target: { address: at(C_LOADED), merge: { kind: 'overwrite' } } },
		],
		dependencies: [],
	};
}

const persistenceInitialState = { entities: [{ table_uuid: T, row_uuid: R, properties: { [C_DATA]: { hp: 3 }, [C_SAVED]: false, [C_LOADED]: null } }] };

/** A transport whose responses the test releases one by one (`respond` / `fail`); `sent` records every batch in send order. */
class FakeTransport implements IRuntimePersistenceTransport {
	readonly sent: (readonly IRuntimePersistenceRequest[])[] = [];
	private readonly waiting: { resolve(value: unknown): void; reject(error: unknown): void }[] = [];
	readonly stored = new Map<string, unknown>();

	send(requests: readonly IRuntimePersistenceRequest[]): Promise<unknown> {
		this.sent.push(requests);
		return new Promise((resolve, reject) => this.waiting.push({ resolve, reject }));
	}

	get inFlight(): number {
		return this.waiting.length;
	}

	/** Answers the oldest batch like the endpoint (a Map as the Storage). */
	async respond(): Promise<void> {
		const requests = this.sent[this.sent.length - this.waiting.length];
		const results = requests.map(request => {
			if (request.operation === 'save') {
				this.stored.set(request.key, request.data);
				return { binding_uuid: request.binding_uuid, operation: 'save', key: request.key, status: 'ok' };
			}
			return this.stored.has(request.key)
				? { binding_uuid: request.binding_uuid, operation: 'load', key: request.key, status: 'ok', value: this.stored.get(request.key) }
				: { binding_uuid: request.binding_uuid, operation: 'load', key: request.key, status: 'not_found' };
		});
		this.waiting.shift()!.resolve(results);
		await flush();
	}

	async fail(error: unknown): Promise<void> {
		this.waiting.shift()!.reject(error);
		await flush();
	}

	async answer(value: unknown): Promise<void> {
		this.waiting.shift()!.resolve(value);
		await flush();
	}
}

/** Lets the pending promise reactions (the Host's batch completion) run. */
const flush = () => new Promise<void>(resolve => setImmediate(resolve));

/** A transport that answers at once like the endpoint (application mode). */
function immediateTransport(): FakeTransport & IRuntimePersistenceTransport {
	const transport = new FakeTransport();
	const send = transport.send.bind(transport);
	transport.send = requests => { const promise = send(requests); void transport.respond(); return promise; };
	return transport;
}

suite('Primitive App Editor - TypeScript Runtime Library: Frontend Persistence Host', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	function createPersistenceHost(transport: IRuntimePersistenceTransport, display = new FakeDisplay()) {
		const runtime = new Runtime(persistenceDefinition(), persistenceInitialState, { primitives, context: 'frontend' });
		const host = new FrontendRuntimeHost(runtime, { clock: display.clock, scheduler: display.scheduler, persistence: transport });
		const frames: IRuntimeFrameEvent[] = [];
		const diagnostics: IRuntimePersistenceDiagnosticEvent[] = [];
		host.onFrame(event => frames.push(event));
		host.onPersistenceDiagnostic(event => diagnostics.push(event));
		return { display, host, frames, diagnostics };
	}

	const property = (host: FrontendRuntimeHost, column: string) => host.state.entities[0].properties[column];

	test('loop: Requests are sent after the committed frame, one batch in flight, Results reach the first frame after the response', async () => {
		const transport = new FakeTransport();
		const { display, host, frames } = createPersistenceHost(transport);
		host.start();
		host.setInput('save', true);
		display.frame(10);
		assert.deepStrictEqual(transport.sent, [[{ binding_uuid: B_SAVE, operation: 'save', key: 'slot', data: { hp: 3 } }]], 'sent after the frame committed');
		host.clearInput('save');
		host.emit('load');
		display.frame(10);
		assert.strictEqual(transport.sent.length, 1, 'the second batch waits for the first response (one batch in flight)');
		assert.strictEqual(property(host, C_SAVED), false, 'no Save target change before the response');
		display.frame(10);
		assert.strictEqual(frames[2].input.persistence, undefined);
		await transport.respond();
		assert.strictEqual(transport.sent.length, 2, 'the next batch is sent after the previous response');
		assert.deepStrictEqual(transport.sent[1], [{ binding_uuid: B_LOAD, operation: 'load', key: 'slot' }]);
		assert.strictEqual(property(host, C_SAVED), false, 'the Result waits for the next frame');
		display.frame(10);
		assert.deepStrictEqual(frames[3].input.persistence, [{ binding_uuid: B_SAVE, operation: 'save', key: 'slot', status: 'ok' }]);
		assert.strictEqual(property(host, C_SAVED), true);
		await transport.respond();
		display.frame(10);
		assert.deepStrictEqual(property(host, C_LOADED), { hp: 3 });
		display.frame(10);
		assert.strictEqual(frames[5].input.persistence, undefined, 'a Result is delivered once');
		host.stop();
	});

	test('step(frameInput) waits for the pending batches: frame N Requests are reflected in frame N+1', async () => {
		const transport = immediateTransport();
		const { host } = createPersistenceHost(transport);
		const first = await host.step({ time: 1, progress: 0, input: { save: true } });
		assert.deepStrictEqual(first.persistence, [{ binding_uuid: B_SAVE, operation: 'save', key: 'slot', data: { hp: 3 } }]);
		assert.strictEqual(property(host, C_SAVED), false);
		const second = await host.step({ time: 2, progress: 0, events: ['load'] });
		assert.ok(second.targets.some(target => target.column_uuid === C_SAVED && target.value === true));
		assert.strictEqual(property(host, C_SAVED), true);
		await host.step({ time: 3, progress: 0 });
		assert.deepStrictEqual(property(host, C_LOADED), { hp: 3 });
		await assert.rejects(host.step({ time: 4, progress: 0, persistence: [] }), /persistence is supplied by the Persistence Host/);
	});

	test('a Load not_found leaves the target unchanged with a frame diagnostic', async () => {
		const { host } = createPersistenceHost(immediateTransport());
		await host.step({ time: 1, progress: 0, events: ['load'] });
		const result = await host.step({ time: 2, progress: 0 });
		assert.deepStrictEqual(result.diagnostics, [{ binding_uuid: B_LOAD, operation: 'load', key: 'slot', status: 'not_found' }]);
		assert.strictEqual(property(host, C_LOADED), null);
	});

	test('transport failure / 4xx / 5xx / an invalid response: every Request of the batch failed + a Diagnostic', async () => {
		const transport = new FakeTransport();
		const { host, diagnostics } = createPersistenceHost(transport);
		await host.step({ time: 1, progress: 0, input: { save: true }, events: ['load'] });
		await transport.fail(new Error('POST /api/runtime/persistence failed: 500'));
		assert.strictEqual(diagnostics.length, 1);
		assert.match(diagnostics[0].message, /failed: 500/);
		assert.deepStrictEqual(diagnostics[0].results.map(result => result.status), ['failed', 'failed']);
		const reflected = await host.step({ time: 2, progress: 0, input: { save: true } });
		assert.deepStrictEqual(reflected.diagnostics, [{ binding_uuid: B_LOAD, operation: 'load', key: 'slot', status: 'failed' }]);
		assert.strictEqual(property(host, C_SAVED), false, 'Save failed -> target false');
		await transport.answer({ results: 'not a list' });
		assert.strictEqual(diagnostics.length, 2);
		await host.step({ time: 3, progress: 0, input: { save: true } });
		await transport.answer([{ binding_uuid: B_LOAD, operation: 'save', key: 'slot', status: 'ok' }]);
		assert.strictEqual(diagnostics.length, 3, 'a Result naming another Request fails the batch');
	});

	test('a rejected frame keeps the pending Results for the next frame', async () => {
		const transport = immediateTransport();
		const display = new FakeDisplay();
		const definition = persistenceDefinition();
		// An extra frontend Binding reading input 'need' on any event rejects a frame whose events lack 'need' in input.
		const reject: IRuntimeBindingInput = { ...definition.bindings[0], uuid: '00000000-0000-4000-8000-d000000000ff', index: 2, execution: { kind: 'event', contexts: ['frontend'] }, inputs: { data: { source: 'input', key: 'need' } }, parameters: { key: { source: 'constant', value: 'other' } } };
		const host = new FrontendRuntimeHost(new Runtime({ ...definition, bindings: [...definition.bindings, reject] }, persistenceInitialState, { primitives, context: 'frontend' }), { clock: display.clock, scheduler: display.scheduler, persistence: transport });
		await host.step({ time: 1, progress: 0, input: { save: true } });
		await host.settled();
		await assert.rejects(host.step({ time: 2, progress: 0, events: ['go'] }), (error: unknown) => error instanceof RuntimeLibraryError && error.kind === 'frame');
		assert.strictEqual(property(host, C_SAVED), false);
		const next = await host.step({ time: 3, progress: 0 });
		assert.ok(next.targets.some(target => target.column_uuid === C_SAVED && target.value === true), 'the Save Result reached the frame after the reject');
	});

	test('without a persistence transport nothing is sent and step keeps the given persistence', async () => {
		const display = new FakeDisplay();
		const host = new FrontendRuntimeHost(new Runtime(persistenceDefinition(), persistenceInitialState, { primitives, context: 'frontend' }), { clock: display.clock, scheduler: display.scheduler });
		const first = await host.step({ time: 1, progress: 0, input: { save: true } });
		assert.strictEqual(first.persistence.length, 1);
		await host.step({ time: 2, progress: 0, persistence: [{ binding_uuid: B_SAVE, operation: 'save', key: 'slot', status: 'ok' }] });
		assert.strictEqual(property(host, C_SAVED), true);
	});

	test('performPersistenceBatch: Results are validated against the Requests (order, identity, status, load value)', async () => {
		const save = { binding_uuid: B_SAVE, operation: 'save' as const, key: 'slot', data: 1 };
		const load = { binding_uuid: B_LOAD, operation: 'load' as const, key: 'slot' };
		const answer = (value: unknown): IRuntimePersistenceTransport => ({ send: async () => value });
		const ok = await performPersistenceBatch(answer([{ ...load, status: 'ok', value: 1, extra: true }, { binding_uuid: B_SAVE, operation: 'save', key: 'slot', status: 'ok', value: 2 }]), [load, save]);
		assert.deepStrictEqual(ok, { results: [{ ...load, status: 'ok', value: 1 }, { binding_uuid: B_SAVE, operation: 'save', key: 'slot', status: 'ok' }] });
		for (const invalid of [undefined, [], [{ ...load, status: 'ok' }], [{ ...load, status: 'unknown' }], [{ binding_uuid: B_SAVE, operation: 'save', key: 'slot', status: 'not_found' }]]) {
			const requests = Array.isArray(invalid) && invalid[0]?.operation === 'save' ? [save] : [load];
			const outcome = await performPersistenceBatch(answer(invalid), requests);
			assert.ok(outcome.diagnostic, JSON.stringify(invalid));
			assert.deepStrictEqual(outcome.results.map(result => result.status), ['failed']);
		}
	});
});

// #endregion

// #endregion

// #region Layout and Library Resource

function listSources(directory: string, extension: string): string[] {
	return readdirSync(directory, { withFileTypes: true })
		.flatMap(entry => entry.isDirectory() ? listSources(join(directory, entry.name), extension) : entry.name.endsWith(extension) ? [join(directory, entry.name)] : [])
		.sort();
}

suite('Primitive App Editor - TypeScript Runtime Library: layout and Library Resource', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('typescript/ is self-contained: relative imports inside typescript/ only, no Node-only global / DOM-only API', () => {
		const files = listSources(join(libraryDir, 'typescript'), '.ts');
		assert.deepStrictEqual(files.map(file => file.slice(file.lastIndexOf('/') + 1)), ['application.ts', 'definition.ts', 'frame.ts', 'host.ts', 'load.ts', 'merge.ts', 'persistence.ts', 'runtime.ts', 'support.ts']);
		for (const file of files) {
			const source = readFileSync(file, 'utf8');
			const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').replace(/'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g, '\'\'');
			const modules = [...source.matchAll(/^(?:import|export)[^;]*?from '([^']+)';/gm)].map(match => match[1]);
			for (const module of modules) {
				assert.match(module, /^\.\/[a-z]+\.js$/, `${file}: ${module}`);
			}
			assert.doesNotMatch(code, /\brequire\s*\(|\bimport\s*\(/, file);
			assert.doesNotMatch(code, /\b(process|Buffer|__dirname|__filename|global|module|exports|window|document|navigator|globalThis|setTimeout|setInterval|fetch|localStorage|requestAnimationFrame|cancelAnimationFrame|performance|structuredClone|console)\b(?!\s*:)/, file);
		}
	});

	test('drift check: the Library Resource equals the language directory sources (sorted, vectors / runners excluded)', () => {
		const expected: { language: string; path: string; content: string }[] = [];
		for (const [language, extension] of [['typescript', '.ts'], ['csharp', '.cs'], ['csharpPersistenceHost', '.cs']] as const) {
			let files: string[];
			try {
				files = listSources(join(libraryDir, language), extension);
			} catch {
				continue;
			}
			for (const file of files) {
				expected.push({ language, path: file.slice(libraryDir.length + 1).replaceAll('\\', '/'), content: readFileSync(file, 'utf8').replace(/\r\n/g, '\n') });
			}
		}
		expected.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
		assert.ok(expected.length >= 7);
		assert.deepStrictEqual(runtimeLibraryResources.map(resource => ({ ...resource })), expected,
			'Runtime Library Resource drift: run node --experimental-strip-types tools/primitive-app-editor/runtime-library-resources/generate.ts');
		assert.ok(runtimeLibraryResources.every(resource => !resource.path.startsWith('vectors/') && resource.path !== 'runtimeConformance.ts'));
		const generated = readFileSync(join(libraryDir, 'runtimeLibraryResources.ts'), 'utf8');
		assert.match(generated, /GENERATED by tools\/primitive-app-editor\/runtime-library-resources\/generate\.ts/);
		assert.doesNotMatch(generated, /[^\x00-\x7f]/, 'the Resource is ASCII-only');
	});
});

// #endregion
