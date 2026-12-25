/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime Conformance Vectors through the Editor Runtime (runtime.conformance-vectors)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (22. Runtime Contract, 22. Runtime Conformance)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { readdirSync, readFileSync } from 'fs';
import { FileAccess } from '../../../../../base/common/network.js';
import { join, resolve } from '../../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { createFunctionBindingEntry, IFunctionBindingEntryInput } from '../../common/functionBinding.js';
import { createFunctionDependencyEntry } from '../../common/functionDependency.js';
import { createFunctionPrimitiveExecutorCatalog } from '../../common/functionPrimitive.js';
import { createFunctionRegistryEntry, IFunctionRegistryEntryInput } from '../../common/functionRegistry.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import {
	checkRuntimeConformanceVectorFile,
	IRuntimeConformanceCase,
	IRuntimeConformanceFrame,
	IRuntimeConformanceFrameResult,
	IRuntimeConformanceReject,
	IRuntimeConformanceState,
	IRuntimeConformanceVectorFile,
	runtimeConformanceRequiredCases,
	runtimeConformanceValueEquals,
	uncoveredRuntimeConformanceCases,
} from '../../common/runtimeLibrary/runtimeConformance.js';
import { buildRuntimeExecutionPlan } from '../../common/runtimeExecutionPlan.js';
import { IRuntimeFrameInput, IRuntimeFrameResult, RuntimeLoop } from '../../common/runtimeLoop.js';
import { createRuntimeState, IRuntimeState, setRuntimeEntity } from '../../common/runtimeState.js';
import { createTableRegistryEntry } from '../../common/tableRegistry.js';

/** runtimeLibrary/vectors in the source tree (the test may run from out/, where only compiled JavaScript exists). */
const vectorDir = join(resolve(FileAccess.asFileUri('vs/workbench/contrib/primitiveAppEditor/common/runtimeLibrary').fsPath)
	.replaceAll('\\', '/').replace('/out/vs/', '/src/vs/'), 'vectors');

const vectorFiles = readdirSync(vectorDir).filter(file => file.endsWith('.json')).sort();
const vectors: readonly { readonly file: string; readonly raw: unknown }[] = vectorFiles.map(file => ({ file, raw: JSON.parse(readFileSync(join(vectorDir, file), 'utf8')) }));

const catalog = createFunctionPrimitiveExecutorCatalog();
const now = () => new Date('2026-12-15T00:00:00Z');

// #region Editor Runtime runner

/**
 * Load through the Editor Runtime: the Application Definition subset becomes the Registry / Binding / Dependency
 * entries (their own validation), the Initial State becomes the Runtime State entities, and runtime.execution-plan
 * (Validate -> Executor Resolve -> Constructor Bind -> Runtime Address Resolve -> Execution Plan) builds the plan.
 */
function load(entry: IRuntimeConformanceCase): RuntimeLoop {
	const { definition } = entry;
	const tables = definition.tables.map((table, index) => createTableRegistryEntry({
		uuid: table.uuid, index, schema: LogicalNamespace.Items, name: table.name,
		columns: table.columns.map(column => ({ ...column, not_null: false, writable: true, searchable: false })),
	}, undefined, now));
	const functions = definition.functions.map((fn, index) => createFunctionRegistryEntry({ ...fn, index } as IFunctionRegistryEntryInput, undefined, now));
	const bindings = definition.bindings.map(binding => createFunctionBindingEntry(binding as unknown as IFunctionBindingEntryInput, undefined, now));
	const dependencies = definition.dependencies.map(dependency => createFunctionDependencyEntry(dependency, undefined, now));
	const state = createRuntimeState();
	for (const entity of entry.initial_state.entities) {
		setRuntimeEntity(state, entity.table_uuid, entity.row_uuid, structuredClone(entity.properties));
	}
	const plan = buildRuntimeExecutionPlan(state, { functions, bindings, dependencies, tables, catalog });
	return new RuntimeLoop(state, plan);
}

/**
 * The binding uuids a reject of the Editor Runtime names: every binding of a cycle, otherwise the binding the
 * rejecting step / validation names first; none when the reject is not attributed to a binding. Only the uuids are
 * compared, never the message wording.
 */
function rejectedBindings(error: unknown, known: ReadonlySet<string>): string[] {
	const message = error instanceof Error ? error.message : String(error);
	const cycle = /cycle detected among bindings ((?:'[0-9a-f-]{36}'(?:, )?)+)/.exec(message);
	if (cycle) {
		return [...cycle[1].matchAll(/'([0-9a-f-]{36})'/g)].map(match => match[1]).sort();
	}
	const first = /binding '([0-9a-f-]{36})'/.exec(message);
	return first && known.has(first[1]) ? [first[1]] : [];
}

/** The Runtime State as the vector format sees it (Next State). */
function snapshot(state: IRuntimeState): IRuntimeConformanceState {
	const functions: Record<string, unknown> = {};
	for (const [uuid, slot] of state.functions) {
		if (slot.output !== undefined) {
			functions[uuid] = slot.output;
		}
	}
	return structuredClone({
		time: state.time,
		progress: state.progress,
		input: state.input,
		events: [...state.events],
		entities: [...state.entities].map(([row_uuid, entity]) => ({ table_uuid: entity.table_uuid, row_uuid, properties: Object.fromEntries(entity.properties) })),
		functions,
	});
}

function frameInput(input: IRuntimeConformanceFrame['input']): IRuntimeFrameInput {
	// `null` time / progress stands for a non-finite value; the Runtime receives it as is (frame reject).
	return structuredClone(input) as unknown as IRuntimeFrameInput;
}

function resultOf(result: IRuntimeFrameResult): IRuntimeConformanceFrameResult {
	return structuredClone({
		executed: [...result.executed],
		targets: [...result.targets].map(([key, value]) => {
			const [table_uuid, row_uuid, column_uuid] = key.split('/');
			return { table_uuid, row_uuid, column_uuid, value };
		}),
		persistence: result.persistence.map(request => ({ ...request })),
		diagnostics: result.diagnostics.map(diagnostic => ({ ...diagnostic })),
	});
}

function assertConforms(actual: unknown, expected: unknown, where: string): void {
	if (!runtimeConformanceValueEquals(actual, expected)) {
		assert.fail(`${where}\n  actual:   ${JSON.stringify(actual)}\n  expected: ${JSON.stringify(expected)}`);
	}
}

/** Targets are compared by address, independent of order. */
function sortTargets(targets: IRuntimeConformanceFrameResult['targets']): IRuntimeConformanceFrameResult['targets'] {
	const key = (target: IRuntimeConformanceFrameResult['targets'][number]) => `${target.table_uuid}/${target.row_uuid}/${target.column_uuid}`;
	return [...targets].sort((a, b) => key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);
}

function sortEntities(state: IRuntimeConformanceState): IRuntimeConformanceState {
	return { ...state, entities: [...state.entities].sort((a, b) => a.row_uuid < b.row_uuid ? -1 : a.row_uuid > b.row_uuid ? 1 : 0) };
}

function assertReject(error: unknown, expected: IRuntimeConformanceReject, known: ReadonlySet<string>, where: string): void {
	assert.deepStrictEqual(rejectedBindings(error, known), [...expected.bindings].sort(), `${where}: rejected bindings (${error instanceof Error ? error.message : String(error)})`);
}

function isFrameReject(expect: IRuntimeConformanceFrame['expect']): expect is { readonly reject: IRuntimeConformanceReject } {
	return (expect as { readonly reject?: unknown }).reject !== undefined;
}

/** Runs one case through the Editor Runtime and compares every frame. Returns the number of frames executed. */
function run(entry: IRuntimeConformanceCase, where: string): number {
	const known = new Set(entry.definition.bindings.map(binding => binding.uuid));
	let loop: RuntimeLoop;
	try {
		loop = load(entry);
	} catch (error) {
		if (!entry.load) {
			throw new Error(`${where}: unexpected Load reject: ${error instanceof Error ? error.message : String(error)}`);
		}
		assertReject(error, entry.load.reject, known, `${where} Load`);
		return 0;
	}
	assert.ok(!entry.load, `${where}: expected a Load reject, but the Execution Plan was built`);

	for (const [i, frame] of (entry.frames ?? []).entries()) {
		const at = `${where} frame[${i}]`;
		const expectedReject = isFrameReject(frame.expect) ? frame.expect.reject : undefined;
		const before = snapshot(loop.state);
		let result: IRuntimeFrameResult;
		try {
			result = loop.step(frameInput(frame.input));
		} catch (error) {
			if (!expectedReject) {
				throw new Error(`${at}: unexpected frame reject: ${error instanceof Error ? error.message : String(error)}`);
			}
			assertReject(error, expectedReject, known, at);
			// Atomicity: Runtime State unchanged, Persistence Requests discarded (no Frame Result).
			assertConforms(sortEntities(snapshot(loop.state)), sortEntities(before), `${at}: a rejected frame must leave the Runtime State unchanged`);
			continue;
		}
		if (expectedReject || isFrameReject(frame.expect)) {
			assert.fail(`${at}: expected a frame reject, but the frame committed`);
		}
		const expected = frame.expect.result;
		const actual = resultOf(result);
		assertConforms(actual.executed, expected.executed, `${at}: executed`);
		assertConforms(sortTargets(actual.targets), sortTargets(expected.targets), `${at}: targets`);
		assertConforms(actual.persistence, expected.persistence, `${at}: persistence`);
		assertConforms(actual.diagnostics, expected.diagnostics, `${at}: diagnostics`);
		assertConforms(sortEntities(snapshot(loop.state)), sortEntities(frame.expect.state), `${at}: Next State`);
	}
	return entry.frames?.length ?? 0;
}

// #endregion

suite('Primitive App Editor - Runtime Conformance Vectors (Editor Runtime runner)', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('vector files exist and pass the vector schema check', () => {
		assert.ok(vectors.length > 0, `no vector files in ${vectorDir}`);
		for (const { file, raw } of vectors) {
			assert.deepStrictEqual(checkRuntimeConformanceVectorFile(raw, file), [], file);
			assert.strictEqual((raw as IRuntimeConformanceVectorFile).group, file.replace(/\.json$/, ''), `${file}: group names the file`);
		}
	});

	test('the vectors cover every required case of 22. Runtime Conformance', () => {
		assert.deepStrictEqual(uncoveredRuntimeConformanceCases(vectors.map(vector => vector.raw as IRuntimeConformanceVectorFile)), []);
		// order 3 + trigger 6 + source 7 + merge 8 + reject 2 + persistence 4 + load-reject 3.
		assert.strictEqual(runtimeConformanceRequiredCases.length, 45);
		assert.strictEqual(new Set(runtimeConformanceRequiredCases).size, runtimeConformanceRequiredCases.length, 'required case ids are unique');
	});

	test('the schema check rejects malformed vectors', () => {
		const base = vectors.flatMap(vector => (vector.raw as IRuntimeConformanceVectorFile).cases).find(entry => entry.frames !== undefined)!;
		const broken = (mutate: (entry: Record<string, unknown>) => void) => {
			const entry = structuredClone(base) as unknown as Record<string, unknown>;
			mutate(entry);
			return checkRuntimeConformanceVectorFile({ version: 1, group: 'x', cases: [entry] });
		};
		assert.ok(broken(entry => { entry.covers = ['unknown.case']; }).length > 0, 'unknown covers id');
		assert.ok(broken(entry => { entry.load = { reject: { kind: 'load', bindings: [] } }; }).length > 0, 'load reject and frames together');
		assert.ok(broken(entry => { delete entry.frames; }).length > 0, 'neither load nor frames');
		assert.ok(broken(entry => { (entry.frames as Record<string, unknown>[])[0].expect = { reject: { kind: 'load', bindings: [] } }; }).length > 0, 'a frame reject must be kind frame');
		assert.ok(broken(entry => { (entry.frames as Record<string, unknown>[])[0].extra = 1; }).length > 0, 'unknown member');
		assert.ok(broken(entry => { ((entry.definition as Record<string, unknown[]>).bindings[0] as Record<string, unknown>).execution = { kind: 'always' }; }).length > 0, 'unknown execution.kind');
		assert.ok(checkRuntimeConformanceVectorFile({ version: 2, group: 'x', cases: [] }).length > 0, 'unknown version');
	});

	test('the comparison rule: JSON objects without key order, arrays in order, numbers exactly, absent = undefined member', () => {
		assert.ok(runtimeConformanceValueEquals({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 }));
		assert.ok(!runtimeConformanceValueEquals([1, 2], [2, 1]));
		assert.ok(!runtimeConformanceValueEquals(0.1 + 0.2, 0.3));
		assert.ok(!runtimeConformanceValueEquals('1', 1));
		assert.ok(runtimeConformanceValueEquals({ key: 'k', data: undefined }, { key: 'k' }));
		assert.ok(!runtimeConformanceValueEquals({ key: 'k' }, { key: 'k', data: null }));
	});

	// Every case is run; none is rewritten or skipped.
	for (const { file, raw } of vectors) {
		for (const entry of (raw as IRuntimeConformanceVectorFile).cases) {
			test(`${file}: ${entry.name}`, () => {
				const frames = run(entry, `${file} '${entry.name}'`);
				assert.strictEqual(frames, entry.frames?.length ?? 0);
			});
		}
	}
});
