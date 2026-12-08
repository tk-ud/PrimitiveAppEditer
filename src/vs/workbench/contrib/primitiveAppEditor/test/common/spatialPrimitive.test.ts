/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Spatial Primitives Move / Rotate / Scale / Distance (function.primitive-spatial)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Spatial Primitive); boundary: 17. Catalog Primitive Rules,
 *  21. Merge Dispatch, 15. Registry Conformance, 18. Executor Dispatch
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { dispatch, UnknownFunctionException } from '../../common/functionDispatcher.js';
import {
	createFunctionPrimitiveExecutorCatalog,
	Distance,
	distanceDefinition,
	evaluateDistance,
	evaluateMove,
	evaluateRotate,
	evaluateScale,
	functionCatalog,
	functionPrimitiveDefaultOf,
	FunctionPrimitiveError,
	IFunctionPrimitiveDefinition,
	implementedFunctionPrimitives,
	Move,
	moveDefinition,
	Rotate,
	rotateDefinition,
	Scale,
	scaleDefinition,
	toFunctionRegistryEntryInput,
} from '../../common/functionPrimitive.js';
import { createFunctionRegistryEntry, isFunctionArgumentValueOfKind, validateFunctionRegistryConformance, validateFunctionRegistryExecutors } from '../../common/functionRegistry.js';
import { mergeTargetOutputs, TargetMergeValueKind } from '../../common/targetMerge.js';

/** The Registry example of 17. Spatial Primitive (`input` / `constructor` / `parameters` / `output`). */
const registryExamples: readonly (readonly [IFunctionPrimitiveDefinition, string, string, unknown])[] = [
	[moveDefinition, 'Move', 'Move(); Evaluate(position, velocity, dt) -> vector', {
		input: [{ name: 'position', kind: 'vector' }, { name: 'velocity', kind: 'vector' }], constructor: [],
		parameters: [{ name: 'dt', kind: 'double', default: 1 }], output: { kind: 'vector' },
	}],
	[rotateDefinition, 'Rotate', 'Rotate(); Evaluate(axis, angle) -> quaternion', {
		input: [{ name: 'angle', kind: 'double' }], constructor: [],
		parameters: [{ name: 'axis', kind: 'vector', default: [0, 0, 1] }], output: { kind: 'quaternion' },
	}],
	[scaleDefinition, 'Scale', 'Scale(); Evaluate(value, factor) -> vector', {
		input: [{ name: 'value', kind: 'vector' }], constructor: [],
		parameters: [{ name: 'factor', kind: 'double', default: 1 }], output: { kind: 'vector' },
	}],
	[distanceDefinition, 'Distance', 'Distance(); Evaluate(a, b) -> double', {
		input: [{ name: 'a', kind: 'vector' }, { name: 'b', kind: 'vector' }], constructor: [], parameters: [], output: { kind: 'double' },
	}],
];

/** Values that are not a vector (non-empty finite number array). */
const invalidVectors: readonly unknown[] = [undefined, null, 1, 'v', [], [NaN], [1, Infinity], [1, '2'], { x: 1 }, [[1]]];

function assertQuaternionClose(actual: readonly number[], expected: readonly number[], message?: string): void {
	assert.strictEqual(actual.length, 4, message);
	for (let i = 0; i < 4; i++) {
		assert.ok(Math.abs(actual[i] - expected[i]) < 1e-12, `${message ?? ''} [${i}] ${actual[i]} != ${expected[i]}`);
	}
}

suite('Primitive App Editor - Spatial Primitive (Move / Rotate / Scale / Distance)', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('Function Definition Contracts match the Registry examples and signatures of 17. Spatial Primitive', () => {
		for (const [definition, executor, signature, example] of registryExamples) {
			assert.strictEqual(definition.executor, executor);
			assert.strictEqual(definition.signature, signature);
			assert.deepStrictEqual({ input: definition.input, constructor: definition.constructor, parameters: definition.parameters, output: definition.output }, example);
			assert.strictEqual(definition.kindVariables, undefined, executor);
			assert.ok(implementedFunctionPrimitives.includes(definition), executor);
		}
		assert.deepStrictEqual(functionCatalog.Spatial, ['Move', 'Rotate', 'Scale', 'Distance']);
		assert.strictEqual(functionPrimitiveDefaultOf('Move', 'parameters', 'dt'), 1);
		assert.deepStrictEqual(functionPrimitiveDefaultOf('Rotate', 'parameters', 'axis'), [0, 0, 1]);
		assert.strictEqual(functionPrimitiveDefaultOf('Scale', 'parameters', 'factor'), 1);
	});

	test('Registry Conformance: the Registry examples conform with and without defaults (vector default included)', () => {
		const catalog = createFunctionPrimitiveExecutorCatalog();
		const definitions = [moveDefinition, rotateDefinition, scaleDefinition, distanceDefinition];
		const withDefaults = definitions.map((definition, index) => createFunctionRegistryEntry({ ...toFunctionRegistryEntryInput(definition, index), name: `my_${definition.name}` }));
		const withoutDefaults = definitions.map((definition, index) => createFunctionRegistryEntry({
			...toFunctionRegistryEntryInput(definition, index),
			name: `bare_${definition.name}`,
			parameters: definition.parameters.map(item => ({ name: item.name, kind: item.kind })),
		}));
		validateFunctionRegistryExecutors([...withDefaults, ...withoutDefaults], catalog);
		validateFunctionRegistryConformance([...withDefaults, ...withoutDefaults], catalog);

		for (const axis of [[], [0, 'z', 1], [0, null, 1], 1]) {
			const invalid = createFunctionRegistryEntry({ ...toFunctionRegistryEntryInput(rotateDefinition, 0), parameters: [{ name: 'axis', kind: 'vector', default: axis }] });
			assert.throws(() => validateFunctionRegistryConformance([invalid], catalog), /is not a vector value/, JSON.stringify(axis));
		}
		const wrongOutput = createFunctionRegistryEntry({ ...toFunctionRegistryEntryInput(rotateDefinition, 0), output: { kind: 'vector' } });
		assert.throws(() => validateFunctionRegistryConformance([wrongOutput], catalog), /contract mismatch/);
		const missingVelocity = createFunctionRegistryEntry({ ...toFunctionRegistryEntryInput(moveDefinition, 0), input: [{ name: 'position', kind: 'vector' }] });
		assert.throws(() => validateFunctionRegistryConformance([missingVelocity], catalog), /contract mismatch/);

		assert.ok(isFunctionArgumentValueOfKind('vector', [0, 0, 1]));
		assert.ok(!isFunctionArgumentValueOfKind('vector', []));
		assert.ok(!isFunctionArgumentValueOfKind('vector', [0, 0, Infinity]));
		assert.ok(isFunctionArgumentValueOfKind('quaternion', [0, 0, 0, 1]));
		assert.ok(!isFunctionArgumentValueOfKind('quaternion', [0, 0, 1]));
	});

	test('Move: output = position + velocity * dt element-wise (normal / boundary)', () => {
		assert.deepStrictEqual(new Move().evaluate([1, 2, 3], [0.5, -1, 2], 2), [2, 0, 7]);
		assert.deepStrictEqual(evaluateMove({ position: [1, 2], velocity: [3, 4] }), [4, 6], 'absent dt -> 1');
		assert.deepStrictEqual(evaluateMove({ position: [1, 2], velocity: [3, 4], dt: 0 }), [1, 2]);
		assert.deepStrictEqual(evaluateMove({ position: [5], velocity: [2], dt: -1.5 }), [2], '1-element vector');
		const position = Object.freeze([1, 1]);
		const output = evaluateMove({ position, velocity: [0, 0] });
		assert.notStrictEqual(output, position, 'output is detached from the input');
		assert.ok(Object.isFrozen(output));
	});

	test('Move: element count mismatch / invalid vector / invalid dt / non-finite result fail Evaluate', () => {
		assert.throws(() => evaluateMove({ position: [1, 2, 3], velocity: [1, 2] }), /move: position \/ velocity: element count mismatch \(3 and 2\)/);
		for (const value of invalidVectors) {
			assert.throws(() => evaluateMove({ position: value, velocity: [1] }), /move: position must be a vector/, JSON.stringify(value));
			assert.throws(() => evaluateMove({ position: [1], velocity: value }), /move: velocity must be a vector/, JSON.stringify(value));
		}
		for (const dt of [NaN, Infinity, '1', null, [1]]) {
			assert.throws(() => evaluateMove({ position: [1], velocity: [1], dt }), /move: dt must be a finite double/, String(dt));
		}
		assert.throws(() => evaluateMove({ position: [Number.MAX_VALUE], velocity: [Number.MAX_VALUE] }), /move: result Infinity is not a finite double/);
	});

	test('Rotate: axis-angle -> unit quaternion [x, y, z, w] (normal / boundary)', () => {
		const h = Math.SQRT1_2;
		assertQuaternionClose(evaluateRotate({ angle: Math.PI / 2 }), [0, 0, h, h], 'absent axis -> [0, 0, 1]');
		assertQuaternionClose(new Rotate().evaluate([2, 0, 0], Math.PI), [1, 0, 0, Math.cos(Math.PI / 2)], 'axis is normalized');
		assertQuaternionClose(evaluateRotate({ axis: [0, 3, 4], angle: Math.PI / 3 }), [0, 0.6 * 0.5, 0.8 * 0.5, Math.cos(Math.PI / 6)]);
		assert.deepStrictEqual(evaluateRotate({ axis: [1, 1, 1], angle: 0 }), [0, 0, 0, 1], 'angle 0 -> identity');
		assertQuaternionClose(evaluateRotate({ angle: 2 * Math.PI }), [0, 0, Math.sin(Math.PI), -1], 'angle 2π -> -identity');
		assertQuaternionClose(evaluateRotate({ angle: -Math.PI / 2 }), [0, 0, -h, h]);
		for (const angle of [0.1, 1, 3, -2.5]) {
			const q = evaluateRotate({ axis: [1, -2, 0.5], angle });
			assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-12, `unit length for angle ${angle}`);
		}
		assertQuaternionClose(evaluateRotate({ axis: [1e-300, 0, 0], angle: Math.PI }), [1, 0, 0, Math.cos(Math.PI / 2)], 'tiny non-zero axis');
		assert.ok(Object.isFrozen(evaluateRotate({ angle: 1 })));
	});

	test('Rotate: axis that is not 3 elements / length 0 / invalid angle fail Evaluate', () => {
		for (const axis of [[1], [1, 0], [1, 0, 0, 0]]) {
			assert.throws(() => evaluateRotate({ axis, angle: 1 }), /rotate: axis must have 3 elements/, JSON.stringify(axis));
		}
		assert.throws(() => evaluateRotate({ axis: [0, 0, 0], angle: 1 }), FunctionPrimitiveError);
		assert.throws(() => evaluateRotate({ axis: [0, 0, 0], angle: 1 }), /rotate: axis must not have length 0/);
		assert.throws(() => evaluateRotate({ axis: [-0, 0, 0], angle: 1 }), /rotate: axis must not have length 0/);
		assert.throws(() => evaluateRotate({ axis: [Number.MAX_VALUE, Number.MAX_VALUE, 0], angle: 1 }), /rotate: axis length Infinity is not a finite double/);
		for (const axis of invalidVectors.filter(value => value !== undefined)) {
			assert.throws(() => evaluateRotate({ axis, angle: 1 }), /rotate: axis must be a vector/, JSON.stringify(axis));
		}
		for (const angle of [undefined, NaN, Infinity, '1', true]) {
			assert.throws(() => evaluateRotate({ angle }), /rotate: angle must be a finite double/, String(angle));
		}
	});

	test('Scale: output = value * factor element-wise (normal / boundary / error)', () => {
		assert.deepStrictEqual(new Scale().evaluate([1, -2, 3], 2), [2, -4, 6]);
		assert.deepStrictEqual(evaluateScale({ value: [1.5, 2] }), [1.5, 2], 'absent factor -> 1');
		assert.deepStrictEqual(evaluateScale({ value: [1, 2], factor: 0 }), [0, 0]);
		assert.deepStrictEqual(evaluateScale({ value: [4], factor: -0.5 }), [-2]);
		for (const value of invalidVectors) {
			assert.throws(() => evaluateScale({ value, factor: 2 }), /scale: value must be a vector/, JSON.stringify(value));
		}
		for (const factor of [NaN, -Infinity, '2', null]) {
			assert.throws(() => evaluateScale({ value: [1], factor }), /scale: factor must be a finite double/, String(factor));
		}
		assert.throws(() => evaluateScale({ value: [Number.MAX_VALUE], factor: 2 }), /scale: result Infinity is not a finite double/);
	});

	test('Distance: output = sqrt(Σ (a_i - b_i)^2) (normal / boundary / error)', () => {
		assert.strictEqual(new Distance().evaluate([0, 0], [3, 4]), 5);
		assert.strictEqual(evaluateDistance({ a: [1, 2, 3], b: [1, 2, 3] }), 0);
		assert.strictEqual(evaluateDistance({ a: [-2], b: [3] }), 5, '1-element vector');
		assert.strictEqual(evaluateDistance({ a: [1, 2, 2], b: [0, 0, 0] }), 3);
		assert.strictEqual(evaluateDistance({ a: [1e200, 0], b: [0, 0] }), 1e200, 'no intermediate overflow');
		assert.throws(() => evaluateDistance({ a: [1, 2], b: [1, 2, 3] }), /distance: a \/ b: element count mismatch \(2 and 3\)/);
		for (const value of invalidVectors) {
			assert.throws(() => evaluateDistance({ a: value, b: [1] }), /distance: a must be a vector/, JSON.stringify(value));
			assert.throws(() => evaluateDistance({ a: [1], b: value }), /distance: b must be a vector/, JSON.stringify(value));
		}
		assert.throws(() => evaluateDistance({ a: [Number.MAX_VALUE], b: [-Number.MAX_VALUE] }), /distance: result Infinity is not a finite double/);
	});

	test('Merge Dispatch: Move / Scale vector outputs overlay additively, Rotate quaternions compose', () => {
		const moved = mergeTargetOutputs(TargetMergeValueKind.Vector, [1, 1], [{ merge: 'overlay', value: evaluateMove({ position: [0, 0], velocity: [1, 2] }) }]);
		assert.deepStrictEqual(moved, [2, 3]);
		const quarter = evaluateRotate({ angle: Math.PI / 2 });
		const composed = mergeTargetOutputs(TargetMergeValueKind.Quaternion, [0, 0, 0, 1], [{ merge: 'overlay', value: quarter }, { merge: 'overlay', value: quarter }]) as readonly number[];
		assertQuaternionClose(composed, [0, 0, 1, Math.cos(Math.PI / 2)], 'two quarter turns about z compose to a half turn');
	});

	test('Dispatcher selects Spatial Primitives by executor; Registry names stay unknown; Evaluate is pure', () => {
		assert.deepStrictEqual(dispatch('Move', { position: [1], velocity: [2], dt: 3 }), [7]);
		assert.deepStrictEqual(dispatch('Rotate', { axis: [1, 0, 0], angle: 0 }), [0, 0, 0, 1]);
		assert.deepStrictEqual(dispatch('Scale', { value: [1, 2], factor: 3 }), [3, 6]);
		assert.strictEqual(dispatch('Distance', { a: [0, 0], b: [3, 4] }), 5);
		for (const name of ['move', 'rotate', 'scale', 'distance', 'Dialogue']) {
			assert.throws(() => dispatch(name, { value: [1] }), UnknownFunctionException, name);
		}
		const position = [1, 2];
		const args = Object.freeze({ position, velocity: [1, 1], dt: 1 });
		assert.deepStrictEqual(dispatch('Move', args), dispatch('Move', args), 'no Function Instance state across calls');
		assert.deepStrictEqual(position, [1, 2], 'input is not mutated');
	});
});
