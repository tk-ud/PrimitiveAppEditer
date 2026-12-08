/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - State Primitives Set / Add / Clamp / Toggle / Compare (function.primitive-state)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. State Primitive); boundary: 17. Catalog Primitive Rules,
 *  15. Kind Variable, 15. Registry Conformance, 18. Executor Dispatch
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { dispatch, UnknownFunctionException } from '../../common/functionDispatcher.js';
import {
	Add,
	addDefinition,
	Clamp,
	clampDefinition,
	Compare,
	compareDefinition,
	createFunctionPrimitiveExecutorCatalog,
	evaluateAdd,
	evaluateClamp,
	evaluateCompare,
	evaluateLinear,
	evaluateSet,
	evaluateSin,
	functionPrimitiveDefaultOf,
	FunctionPrimitiveError,
	IFunctionPrimitiveDefinition,
	implementedFunctionPrimitives,
	setDefinition,
	setKinds,
	SetPrimitive,
	toFunctionRegistryEntryInput,
	Toggle,
	toggleDefinition,
} from '../../common/functionPrimitive.js';
import {
	checkFunctionRegistryConformance,
	createFunctionRegistryEntry,
	resolveFunctionKindVariables,
	validateFunctionRegistryConformance,
	validateFunctionRegistryExecutors,
} from '../../common/functionRegistry.js';

/** The Registry example of 17. State Primitive (`input` / `constructor` / `parameters` / `output`), Set with T placeholder. */
const registryExamples: readonly (readonly [IFunctionPrimitiveDefinition, string, string, unknown])[] = [
	[setDefinition, 'Set', 'Set(); Evaluate(value) -> T', {
		input: [{ name: 'value', kind: 'T' }], constructor: [], parameters: [], output: { kind: 'T' },
	}],
	[addDefinition, 'Add', 'Add(); Evaluate(value, amount) -> double', {
		input: [{ name: 'value', kind: 'double' }], constructor: [], parameters: [{ name: 'amount', kind: 'double', default: 1 }], output: { kind: 'double' },
	}],
	[clampDefinition, 'Clamp', 'Clamp(); Evaluate(x, min, max) -> double', {
		input: [{ name: 'x', kind: 'double' }], constructor: [],
		parameters: [{ name: 'min', kind: 'double', default: 0 }, { name: 'max', kind: 'double', default: 1 }], output: { kind: 'double' },
	}],
	[toggleDefinition, 'Toggle', 'Toggle(); Evaluate(value) -> bool', {
		input: [{ name: 'value', kind: 'bool' }], constructor: [], parameters: [], output: { kind: 'bool' },
	}],
	[compareDefinition, 'Compare', 'Compare(op); Evaluate(a, b, epsilon) -> bool', {
		input: [{ name: 'a', kind: 'double' }], constructor: [{ name: 'op', kind: 'text', default: 'eq' }],
		parameters: [{ name: 'b', kind: 'double', default: 0 }, { name: 'epsilon', kind: 'double', default: 0 }], output: { kind: 'bool' },
	}],
];

/** A Set Registry entry with T resolved to `kind`. */
function setEntry(kind: string, outputKind: string = kind) {
	return createFunctionRegistryEntry({ index: 0, name: `set_${kind}`, executor: 'Set', input: [{ name: 'value', kind }], constructor: [], parameters: [], output: { kind: outputKind } });
}

const invalidDoubles: readonly unknown[] = [undefined, null, NaN, Infinity, -Infinity, '1', true, [1]];

suite('Primitive App Editor - State Primitive (Set / Add / Clamp / Toggle / Compare)', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('Function Definition Contracts match the Registry examples and signatures of 17. State Primitive', () => {
		for (const [definition, executor, signature, example] of registryExamples) {
			assert.strictEqual(definition.executor, executor);
			assert.strictEqual(definition.signature, signature);
			assert.deepStrictEqual({ input: definition.input, constructor: definition.constructor, parameters: definition.parameters, output: definition.output }, example);
		}
		assert.deepStrictEqual(setDefinition.kindVariables, { T: ['double', 'vector', 'quaternion', 'bool', 'text', 'json'] });
		assert.deepStrictEqual(setKinds, ['double', 'vector', 'quaternion', 'bool', 'text', 'json']);
		for (const definition of [addDefinition, clampDefinition, toggleDefinition, compareDefinition]) {
			assert.strictEqual(definition.kindVariables, undefined, definition.executor);
		}
		for (const executor of ['Set', 'Add', 'Clamp', 'Toggle', 'Compare']) {
			assert.ok(implementedFunctionPrimitives.some(d => d.executor === executor), executor);
		}
		assert.strictEqual(functionPrimitiveDefaultOf('Compare', 'constructor', 'op'), 'eq');
		assert.strictEqual(functionPrimitiveDefaultOf('Clamp', 'parameters', 'max'), 1);
	});

	test('Registry Conformance: the fixed contracts conform with Registry names != executor and omitted / reordered defaults', () => {
		const catalog = createFunctionPrimitiveExecutorCatalog();
		const entries = [addDefinition, clampDefinition, toggleDefinition, compareDefinition].map((definition, index) => createFunctionRegistryEntry({
			...toFunctionRegistryEntryInput(definition, index),
			name: `my_${definition.name}`,
			constructor: definition.constructor.map(item => ({ name: item.name, kind: item.kind })),
			parameters: [...definition.parameters].reverse().map(item => ({ name: item.name, kind: item.kind })),
		}));
		validateFunctionRegistryExecutors(entries, catalog);
		validateFunctionRegistryConformance(entries, catalog);
		const mismatch = createFunctionRegistryEntry({ ...toFunctionRegistryEntryInput(compareDefinition, 0), output: { kind: 'double' } });
		assert.throws(() => validateFunctionRegistryConformance([mismatch], catalog), /contract mismatch/);
		const badDefault = createFunctionRegistryEntry({ ...toFunctionRegistryEntryInput(compareDefinition, 0), constructor: [{ name: 'op', kind: 'text', default: 1 }] });
		assert.throws(() => validateFunctionRegistryConformance([badDefault], catalog), /default 1 is not a text value/);
	});

	test('Set Kind Variable T: every allowed kind conforms and resolves; a rejected kind / a split T is a Conformance violation', () => {
		const catalog = createFunctionPrimitiveExecutorCatalog();
		for (const kind of setKinds) {
			const entry = setEntry(kind);
			assert.deepStrictEqual(checkFunctionRegistryConformance(entry, setDefinition), [], kind);
			assert.deepStrictEqual(resolveFunctionKindVariables(entry, setDefinition), { T: kind });
			validateFunctionRegistryConformance([entry], catalog);
		}
		for (const kind of ['int', 'float', 'uuid', 'T', 'array']) {
			assert.throws(() => validateFunctionRegistryConformance([setEntry(kind)], catalog), /not an allowed kind of Kind Variable T/, kind);
		}
		assert.throws(() => validateFunctionRegistryConformance([setEntry('double', 'bool')], catalog), /Kind Variable T is resolved to 'bool' but already to 'double'/);
		assert.deepStrictEqual(resolveFunctionKindVariables(setEntry('double'), addDefinition), {});
	});

	test('Set: output = value for every allowed kind; json / vector / quaternion outputs are detached', () => {
		assert.strictEqual(evaluateSet({ value: 2.5 }, { T: 'double' }), 2.5);
		assert.strictEqual(evaluateSet({ value: -0 }, { T: 'double' }), -0);
		assert.strictEqual(evaluateSet({ value: true }, { T: 'bool' }), true);
		assert.strictEqual(evaluateSet({ value: '' }, { T: 'text' }), '');
		const vector = [1, 2, 3];
		const vectorOut = evaluateSet({ value: vector }, { T: 'vector' }) as number[];
		assert.deepStrictEqual(vectorOut, [1, 2, 3]);
		assert.notStrictEqual(vectorOut, vector);
		assert.deepStrictEqual(evaluateSet({ value: [7] }, { T: 'vector' }), [7]);
		// Formula output = value: the quaternion is passed as is (normalization belongs to Target Merge, 21).
		assert.deepStrictEqual(evaluateSet({ value: [0, 0, 0, 2] }, { T: 'quaternion' }), [0, 0, 0, 2]);
		const json = { level: 3, items: ['a', { n: null }] };
		const jsonOut = evaluateSet({ value: json }, { T: 'json' }) as typeof json;
		assert.deepStrictEqual(jsonOut, json);
		assert.notStrictEqual(jsonOut, json);
		assert.notStrictEqual(jsonOut.items, json.items);
		json.items.push('mutated');
		assert.deepStrictEqual(jsonOut.items, ['a', { n: null }], 'json output does not alias the input');
		assert.ok(Object.isFrozen(jsonOut) && Object.isFrozen(jsonOut.items));
		for (const scalar of [null, 0, 'x', false]) {
			assert.strictEqual(evaluateSet({ value: scalar }, { T: 'json' }), scalar);
		}
	});

	test('Set: a value that is not of the resolved kind, or an unresolved / rejected T, fails Evaluate', () => {
		const invalid: Readonly<Record<string, readonly unknown[]>> = {
			double: invalidDoubles,
			vector: [[], [1, NaN], [1, '2'], 1, undefined, null],
			quaternion: [[0, 0, 1], [0, 0, 0, 1, 0], [0, 0, Infinity, 1], undefined],
			bool: [0, 'true', null, undefined],
			text: [1, null, undefined, true],
			json: [undefined, NaN, Infinity, () => 1, new Date(0), { a: undefined }, [1, NaN]],
		};
		for (const [kind, values] of Object.entries(invalid)) {
			for (const value of values) {
				assert.throws(() => evaluateSet({ value }, { T: kind }), FunctionPrimitiveError, `${kind} ${String(value)}`);
			}
		}
		assert.throws(() => evaluateSet({ value: 1 }), /Kind Variable T resolved to 'undefined'/);
		assert.throws(() => evaluateSet({ value: 1 }, { T: 'int' }), /Kind Variable T resolved to 'int'/);
		assert.throws(() => new SetPrimitive('array'), FunctionPrimitiveError);
	});

	test('Add: normal, defaults, boundary and errors', () => {
		assert.strictEqual(evaluateAdd({ value: 2 }), 3, 'amount default 1');
		assert.strictEqual(evaluateAdd({ value: 2, amount: -5 }), -3);
		assert.strictEqual(evaluateAdd({ value: 0.1, amount: 0.2 }), 0.1 + 0.2);
		assert.strictEqual(new Add().evaluate(Number.MAX_VALUE, 0), Number.MAX_VALUE);
		assert.throws(() => evaluateAdd({ value: Number.MAX_VALUE, amount: Number.MAX_VALUE }), /add: result Infinity is not a finite double/);
		for (const value of invalidDoubles) {
			assert.throws(() => evaluateAdd({ value }), FunctionPrimitiveError, `value ${String(value)}`);
			if (value !== undefined) {
				assert.throws(() => evaluateAdd({ value: 1, amount: value }), FunctionPrimitiveError, `amount ${String(value)}`);
			}
		}
	});

	test('Clamp: normal, defaults, boundary and min > max rejected', () => {
		assert.strictEqual(evaluateClamp({ x: 0.5 }), 0.5);
		assert.strictEqual(evaluateClamp({ x: -2 }), 0);
		assert.strictEqual(evaluateClamp({ x: 2 }), 1);
		assert.strictEqual(evaluateClamp({ x: 0 }), 0);
		assert.strictEqual(evaluateClamp({ x: 1 }), 1);
		assert.strictEqual(evaluateClamp({ x: 7, min: -10, max: 5 }), 5);
		assert.strictEqual(evaluateClamp({ x: 7, min: 3, max: 3 }), 3, 'min = max is valid');
		assert.strictEqual(new Clamp().evaluate(-1e308, -1, 1), -1);
		assert.throws(() => evaluateClamp({ x: 0, min: 2, max: 1 }), /clamp: min 2 must not be greater than max 1/);
		assert.throws(() => evaluateClamp({ x: 0, min: 1.5 }), /min 1.5 must not be greater than max 1/);
		for (const value of invalidDoubles) {
			assert.throws(() => evaluateClamp({ x: value }), FunctionPrimitiveError);
			if (value !== undefined) {
				assert.throws(() => evaluateClamp({ x: 0, min: value }), FunctionPrimitiveError);
				assert.throws(() => evaluateClamp({ x: 0, max: value }), FunctionPrimitiveError);
			}
		}
	});

	test('Toggle: not value; a non-bool value fails Evaluate', () => {
		assert.strictEqual(new Toggle().evaluate(true), false);
		assert.strictEqual(dispatch('Toggle', { value: false }), true);
		assert.strictEqual(dispatch('Toggle', { value: true }), false);
		for (const value of [undefined, null, 0, 1, 'false', []]) {
			assert.throws(() => dispatch('Toggle', { value }), FunctionPrimitiveError, String(value));
		}
	});

	test('Compare: every op, epsilon on eq / ne only, boundary and errors', () => {
		const cmp = (op: string | undefined, a: number, b?: number, epsilon?: number) => evaluateCompare({ op, a, b, epsilon });
		assert.strictEqual(cmp(undefined, 0), true, 'op default eq, b default 0');
		assert.strictEqual(cmp('eq', 1, 1), true);
		assert.strictEqual(cmp('eq', 1, 1.1), false);
		assert.strictEqual(cmp('eq', 1, 1.5, 0.5), true, '|a - b| = epsilon is eq');
		assert.strictEqual(cmp('eq', 1, 1.5000001, 0.5), false);
		assert.strictEqual(cmp('ne', 1, 1.5, 0.5), false);
		assert.strictEqual(cmp('ne', 1, 2, 0.5), true);
		assert.strictEqual(cmp('lt', 1, 2), true);
		assert.strictEqual(cmp('lt', 2, 2), false);
		assert.strictEqual(cmp('le', 2, 2), true);
		assert.strictEqual(cmp('gt', 3, 2), true);
		assert.strictEqual(cmp('gt', 2, 2), false);
		assert.strictEqual(cmp('ge', 2, 2), true);
		// epsilon acts on eq / ne only.
		assert.strictEqual(cmp('lt', 2, 2.1, 1), true);
		assert.strictEqual(cmp('ge', 2, 2.1, 1), false);
		assert.strictEqual(cmp('le', 2.1, 2, 1), false);
		assert.strictEqual(cmp('eq', -Number.MAX_VALUE, Number.MAX_VALUE, 1), false, 'overflowing |a - b| is not equal');
		assert.strictEqual(new Compare('ge').evaluate(-0, 0, 0), true);

		for (const op of ['EQ', 'neq', '', '<', 1, null, true]) {
			assert.throws(() => evaluateCompare({ op, a: 0 }), /compare: op .* must be one of eq \| ne \| lt \| le \| gt \| ge/, String(op));
		}
		assert.throws(() => cmp('eq', 0, 0, -1e-12), /compare: epsilon -1e-12 must not be negative/);
		assert.throws(() => cmp('lt', 0, 0, -1), /must not be negative/, 'negative epsilon rejected for every op');
		for (const value of invalidDoubles) {
			assert.throws(() => evaluateCompare({ a: value }), FunctionPrimitiveError);
			if (value !== undefined) {
				assert.throws(() => evaluateCompare({ a: 0, b: value }), FunctionPrimitiveError);
				assert.throws(() => evaluateCompare({ a: 0, epsilon: value }), FunctionPrimitiveError);
			}
		}
	});

	test('Dispatcher selects State Primitives by executor; Registry names stay unknown; Evaluate is pure', () => {
		assert.strictEqual(dispatch('Set', { value: 4 }, { T: 'double' }), 4);
		assert.throws(() => dispatch('Set', { value: 4 }), FunctionPrimitiveError, 'Set without a resolved T is not completed');
		assert.strictEqual(dispatch('Add', { value: 4, amount: 2 }), 6);
		assert.strictEqual(dispatch('Clamp', { x: 4, min: 0, max: 3 }), 3);
		assert.strictEqual(dispatch('Compare', { op: 'gt', a: 4, b: 3, epsilon: 0 }), true);
		for (const name of ['set', 'add', 'clamp', 'toggle', 'compare', 'Unknown']) {
			assert.throws(() => dispatch(name, { x: 1 }), UnknownFunctionException, name);
		}
		const args = Object.freeze({ op: 'eq', a: 1, b: 1, epsilon: 0 });
		assert.strictEqual(dispatch('Compare', args), dispatch('Compare', args));
		assert.deepStrictEqual(args, { op: 'eq', a: 1, b: 1, epsilon: 0 });
	});

	test('existing primitives are unchanged (Issue #230 regression)', () => {
		assert.strictEqual(evaluateLinear({ x: 2, a: 3, b: 1 }), 7);
		assert.strictEqual(dispatch('Linear', { x: 2, a: 3, b: 1, subtract_b: true }), 5);
		assert.strictEqual(evaluateSin({ x: 0 }), 0);
		assert.deepStrictEqual(dispatch('Load', { key: 'slot' }), { operation: 'load', key: 'slot' });
		assert.deepStrictEqual(implementedFunctionPrimitives.map(d => d.executor), ['Linear', 'Sin', 'Exp', 'Logistic', 'Noise', 'Set', 'Add', 'Clamp', 'Toggle', 'Compare', 'Key', 'Axis', 'Pointer', 'Action', 'Move', 'Rotate', 'Scale', 'Distance', 'Trigger', 'Gate', 'Delay', 'Repeat', 'Dialogue', 'Choice', 'Branch', 'Flag', 'Query', 'Filter', 'Aggregate', 'Snapshot', 'Save', 'Load']);
	});
});
