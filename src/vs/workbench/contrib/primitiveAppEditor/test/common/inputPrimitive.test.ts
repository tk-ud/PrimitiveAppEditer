/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Input Primitives Key / Axis / Pointer / Action (function.primitive-input)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Input Primitive); boundary: 17. Catalog Primitive Rules,
 *  15. Registry Conformance, 18. Executor Dispatch
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { dispatch, UnknownFunctionException } from '../../common/functionDispatcher.js';
import {
	Action,
	actionDefinition,
	actionPhases,
	Axis,
	axisDefinition,
	createFunctionPrimitiveExecutorCatalog,
	evaluateAction,
	evaluateAxis,
	evaluateKey,
	evaluatePointer,
	functionCatalog,
	functionPrimitiveDefaultOf,
	FunctionPrimitiveError,
	IFunctionPrimitiveDefinition,
	implementedFunctionPrimitives,
	Key,
	keyDefinition,
	normalizeKeyInput,
	Pointer,
	pointerDefinition,
	toFunctionRegistryEntryInput,
} from '../../common/functionPrimitive.js';
import { createFunctionRegistryEntry, validateFunctionRegistryConformance, validateFunctionRegistryExecutors } from '../../common/functionRegistry.js';

/** The Registry example of 17. Input Primitive (`input` / `constructor` / `parameters` / `output`). */
const registryExamples: readonly (readonly [IFunctionPrimitiveDefinition, string, string, unknown])[] = [
	[keyDefinition, 'Key', 'Key(); Evaluate(value) -> bool', {
		input: [{ name: 'value', kind: 'json' }], constructor: [], parameters: [], output: { kind: 'bool' },
	}],
	[axisDefinition, 'Axis', 'Axis(); Evaluate(value, dead_zone, scale) -> double', {
		input: [{ name: 'value', kind: 'json' }], constructor: [],
		parameters: [{ name: 'dead_zone', kind: 'double', default: 0 }, { name: 'scale', kind: 'double', default: 1 }], output: { kind: 'double' },
	}],
	[pointerDefinition, 'Pointer', 'Pointer(); Evaluate(value) -> vector', {
		input: [{ name: 'value', kind: 'json' }], constructor: [], parameters: [], output: { kind: 'vector' },
	}],
	[actionDefinition, 'Action', 'Action(phase); Evaluate(value, previous) -> bool', {
		input: [{ name: 'value', kind: 'json' }, { name: 'previous', kind: 'bool' }],
		constructor: [{ name: 'phase', kind: 'text', default: 'pressed' }], parameters: [], output: { kind: 'bool' },
	}],
];

/** Values outside Key normalization (bool / finite number). */
const invalidKeyValues: readonly unknown[] = [undefined, null, NaN, Infinity, -Infinity, '1', 'true', [1], { pressed: true }];

suite('Primitive App Editor - Input Primitive (Key / Axis / Pointer / Action)', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('Function Definition Contracts match the Registry examples and signatures of 17. Input Primitive', () => {
		for (const [definition, executor, signature, example] of registryExamples) {
			assert.strictEqual(definition.executor, executor);
			assert.strictEqual(definition.signature, signature);
			assert.deepStrictEqual({ input: definition.input, constructor: definition.constructor, parameters: definition.parameters, output: definition.output }, example);
			assert.strictEqual(definition.kindVariables, undefined, executor);
			assert.ok(implementedFunctionPrimitives.includes(definition), executor);
		}
		assert.deepStrictEqual(functionCatalog.Input, ['Key', 'Axis', 'Pointer', 'Action']);
		assert.deepStrictEqual(actionPhases, ['pressed', 'released', 'held']);
		assert.strictEqual(functionPrimitiveDefaultOf('Action', 'constructor', 'phase'), 'pressed');
		assert.strictEqual(functionPrimitiveDefaultOf('Axis', 'parameters', 'dead_zone'), 0);
		assert.strictEqual(functionPrimitiveDefaultOf('Axis', 'parameters', 'scale'), 1);
	});

	test('Registry Conformance: the fixed contracts conform with Registry names != executor and omitted defaults', () => {
		const catalog = createFunctionPrimitiveExecutorCatalog();
		const entries = [keyDefinition, axisDefinition, pointerDefinition, actionDefinition].map((definition, index) => createFunctionRegistryEntry({
			...toFunctionRegistryEntryInput(definition, index),
			name: `my_${definition.name}`,
			constructor: definition.constructor.map(item => ({ name: item.name, kind: item.kind })),
			parameters: [...definition.parameters].reverse().map(item => ({ name: item.name, kind: item.kind })),
		}));
		validateFunctionRegistryExecutors(entries, catalog);
		validateFunctionRegistryConformance(entries, catalog);
		const mismatch = createFunctionRegistryEntry({ ...toFunctionRegistryEntryInput(keyDefinition, 0), input: [{ name: 'value', kind: 'bool' }] });
		assert.throws(() => validateFunctionRegistryConformance([mismatch], catalog), /contract mismatch/);
		const missingPrevious = createFunctionRegistryEntry({ ...toFunctionRegistryEntryInput(actionDefinition, 0), input: [{ name: 'value', kind: 'json' }] });
		assert.throws(() => validateFunctionRegistryConformance([missingPrevious], catalog), /contract mismatch/);
	});

	test('Key normalization / Key: bool as is, finite number -> value != 0 (normal / boundary)', () => {
		assert.strictEqual(new Key().evaluate(true), true);
		assert.strictEqual(new Key().evaluate(false), false);
		assert.strictEqual(evaluateKey({ value: 1 }), true);
		assert.strictEqual(evaluateKey({ value: 0 }), false);
		assert.strictEqual(evaluateKey({ value: -0 }), false);
		assert.strictEqual(evaluateKey({ value: -1 }), true);
		assert.strictEqual(evaluateKey({ value: 0.25 }), true);
		assert.strictEqual(evaluateKey({ value: Number.MIN_VALUE }), true);
		assert.strictEqual(evaluateKey({ value: Number.MAX_VALUE }), true);
		assert.strictEqual(normalizeKeyInput(2, 'w'), true);
	});

	test('Key: any other value fails Evaluate (no completion)', () => {
		for (const value of invalidKeyValues) {
			assert.throws(() => evaluateKey({ value }), FunctionPrimitiveError, String(value));
		}
		assert.throws(() => evaluateKey({}), /key: value must be a bool or a finite number/);
	});

	test('Axis: clamp to [-1, 1], dead zone, scale (normal / boundary)', () => {
		const axis = new Axis();
		assert.strictEqual(axis.evaluate(0.5, 0, 1), 0.5);
		assert.strictEqual(axis.evaluate(3, 0, 1), 1);
		assert.strictEqual(axis.evaluate(-3, 0, 1), -1);
		assert.strictEqual(axis.evaluate(0.5, 0, 4), 2);
		assert.strictEqual(axis.evaluate(-2, 0, 10), -10);
		assert.strictEqual(axis.evaluate(0.1, 0.2, 5), 0, '|v| < dead_zone -> 0');
		assert.strictEqual(axis.evaluate(0.2, 0.2, 5), 1, '|v| = dead_zone is kept (strict <)');
		assert.strictEqual(axis.evaluate(-0.2, 0.2, 1), -0.2);
		assert.strictEqual(axis.evaluate(0.9, 0.99, 1), 0, 'dead_zone just below 1');
		assert.strictEqual(axis.evaluate(1, 0.99, 1), 1);
		assert.strictEqual(evaluateAxis({ value: 0.75 }), 0.75, 'defaults dead_zone = 0, scale = 1');
		assert.strictEqual(evaluateAxis({ value: 0.75, scale: -2 }), -1.5);
		assert.strictEqual(evaluateAxis({ value: 0, dead_zone: 0 }), 0);
	});

	test('Axis: non-finite / bool / other value, dead_zone outside [0, 1) or a non-finite parameter fails Evaluate', () => {
		for (const value of [...invalidKeyValues, true, false]) {
			assert.throws(() => evaluateAxis({ value }), FunctionPrimitiveError, String(value));
		}
		for (const dead_zone of [-0.01, 1, 1.5, NaN, Infinity, '0', null]) {
			assert.throws(() => evaluateAxis({ value: 0.5, dead_zone }), FunctionPrimitiveError, String(dead_zone));
		}
		for (const scale of [NaN, Infinity, -Infinity, '1', null, true]) {
			assert.throws(() => evaluateAxis({ value: 0.5, scale }), FunctionPrimitiveError, String(scale));
		}
		assert.throws(() => evaluateAxis({ value: 0.5, dead_zone: 1 }), /axis: dead_zone 1 must satisfy 0 <= dead_zone < 1/);
	});

	test('Pointer: [x, y] or { x, y } -> a detached 2-element vector (normal / boundary)', () => {
		const source = [3, -4];
		const output = new Pointer().evaluate(source);
		assert.deepStrictEqual(output, [3, -4]);
		assert.notStrictEqual(output, source);
		assert.ok(Object.isFrozen(output));
		source[0] = 99;
		assert.deepStrictEqual(output, [3, -4]);
		assert.deepStrictEqual(evaluatePointer({ value: { x: 0.5, y: 1.5 } }), [0.5, 1.5]);
		assert.deepStrictEqual(evaluatePointer({ value: { y: 2, x: 1 } }), [1, 2], 'member order does not matter');
		assert.deepStrictEqual(evaluatePointer({ value: [0, 0] }), [0, 0]);
		assert.deepStrictEqual(evaluatePointer({ value: [-Number.MAX_VALUE, Number.MAX_VALUE] }), [-Number.MAX_VALUE, Number.MAX_VALUE]);
	});

	test('Pointer: any other shape or a non-finite coordinate fails Evaluate', () => {
		const invalid: readonly unknown[] = [
			undefined, null, true, 1, 'x', [], [1], [1, 2, 3], [1, '2'], [NaN, 0], [0, Infinity], [null, 0],
			{}, { x: 1 }, { y: 1 }, { x: 1, y: 2, z: 3 }, { x: '1', y: 2 }, { x: 1, y: NaN }, { X: 1, Y: 2 }, new Date(0),
		];
		for (const value of invalid) {
			assert.throws(() => evaluatePointer({ value }), FunctionPrimitiveError, JSON.stringify(value) ?? String(value));
		}
	});

	test('Action: pressed / released / held edges from value and previous (all transitions)', () => {
		const table: readonly (readonly [unknown, boolean, boolean, boolean, boolean])[] = [
			// value, previous, pressed, released, held
			[false, false, false, false, false],
			[true, false, true, false, true],
			[true, true, false, false, true],
			[false, true, false, true, false],
			[1, false, true, false, true],
			[0, true, false, true, false],
			[-0.5, true, false, false, true],
		];
		for (const [value, previous, pressed, released, held] of table) {
			assert.strictEqual(new Action('pressed').evaluate(value, previous), pressed, `pressed ${String(value)} ${previous}`);
			assert.strictEqual(new Action('released').evaluate(value, previous), released, `released ${String(value)} ${previous}`);
			assert.strictEqual(new Action('held').evaluate(value, previous), held, `held ${String(value)} ${previous}`);
		}
		assert.strictEqual(evaluateAction({ value: true, previous: false }), true, 'absent phase -> Code Primitive default pressed');
		assert.strictEqual(evaluateAction({ phase: 'released', value: false, previous: true }), true);
	});

	test('Action: invalid phase, value or previous fails Evaluate', () => {
		for (const phase of ['Pressed', 'down', '', null, 1, true]) {
			assert.throws(() => evaluateAction({ phase, value: true, previous: false }), /action: phase .* must be one of pressed \| released \| held/, String(phase));
		}
		for (const value of invalidKeyValues) {
			assert.throws(() => evaluateAction({ value, previous: false }), FunctionPrimitiveError, String(value));
		}
		for (const previous of [undefined, null, 0, 1, 'false', [false]]) {
			assert.throws(() => evaluateAction({ value: true, previous }), /action: previous must be a bool/, String(previous));
		}
	});

	test('Dispatcher selects Input Primitives by executor; Registry names stay unknown; Evaluate is pure', () => {
		assert.strictEqual(dispatch('Key', { value: 1 }), true);
		assert.strictEqual(dispatch('Axis', { value: 2, dead_zone: 0.1, scale: 3 }), 3);
		assert.deepStrictEqual(dispatch('Pointer', { value: { x: 1, y: 2 } }), [1, 2]);
		assert.strictEqual(dispatch('Action', { phase: 'held', value: true, previous: true }), true);
		for (const name of ['key', 'axis', 'pointer', 'action', 'Dialogue']) {
			assert.throws(() => dispatch(name, { value: 1 }), UnknownFunctionException, name);
		}
		const args = Object.freeze({ phase: 'pressed', value: 1, previous: false });
		assert.strictEqual(dispatch('Action', args), dispatch('Action', args), 'no Function Instance state across calls');
		assert.deepStrictEqual(args, { phase: 'pressed', value: 1, previous: false });
	});
});
