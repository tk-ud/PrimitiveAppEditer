/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Math Primitives Sin / Exp / Logistic / Noise (function.primitive-math)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Math Primitive); boundary: 17. Catalog Primitive Rules,
 *  15. Registry Conformance, 18. Executor Dispatch
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { dispatch } from '../../common/functionDispatcher.js';
import {
	createFunctionPrimitiveExecutorCatalog,
	evaluateExp,
	evaluateLogistic,
	evaluateNoise,
	evaluateSin,
	Exp,
	expDefinition,
	functionPrimitiveDefaultOf,
	FunctionPrimitiveError,
	IFunctionPrimitiveDefinition,
	Logistic,
	logisticDefinition,
	Noise,
	noiseDefinition,
	noiseHash,
	Sin,
	sinDefinition,
	toFunctionRegistryEntryInput,
} from '../../common/functionPrimitive.js';
import { checkFunctionRegistryConformance, createFunctionRegistryEntry, validateFunctionRegistryConformance, validateFunctionRegistryExecutors } from '../../common/functionRegistry.js';

/** Independent BigInt reference of the specified Noise hash (32bit unsigned, multiplication wrapping at 2^32). */
function referenceHash(i: number, seed: number): number {
	const m = BigInt(2) ** BigInt(32);
	const u32 = (value: bigint) => ((value % m) + m) % m;
	let h = u32(u32(BigInt(i)) * BigInt(374761393) + u32(BigInt(seed)) * BigInt(668265263));
	h = u32((h ^ (h >> BigInt(13))) * BigInt(1274126177));
	return Number(h ^ (h >> BigInt(16)));
}

function referenceNoise(x: number, amplitude: number, frequency: number, seed: number): number {
	const s = frequency * x;
	const i0 = Math.floor(s);
	const t = s - i0;
	const r = (i: number) => referenceHash(i, seed) / 4294967295 * 2 - 1;
	const u = t * t * (3 - 2 * t);
	return amplitude * (r(i0) + (r(i0 + 1) - r(i0)) * u);
}

/** The Registry example of 17. Math Primitive (`input` / `constructor` / `parameters` / `output`). */
const registryExamples: readonly (readonly [IFunctionPrimitiveDefinition, string, unknown])[] = [
	[sinDefinition, 'Sin', {
		input: [{ name: 'x', kind: 'double' }], constructor: [],
		parameters: [{ name: 'amplitude', kind: 'double', default: 1 }, { name: 'frequency', kind: 'double', default: 1 }, { name: 'phase', kind: 'double', default: 0 }, { name: 'offset', kind: 'double', default: 0 }],
		output: { kind: 'double' },
	}],
	[expDefinition, 'Exp', {
		input: [{ name: 'x', kind: 'double' }], constructor: [],
		parameters: [{ name: 'a', kind: 'double', default: 1 }, { name: 'k', kind: 'double', default: 1 }, { name: 'b', kind: 'double', default: 0 }],
		output: { kind: 'double' },
	}],
	[logisticDefinition, 'Logistic', {
		input: [{ name: 'x', kind: 'double' }], constructor: [],
		parameters: [{ name: 'limit', kind: 'double', default: 1 }, { name: 'steepness', kind: 'double', default: 1 }, { name: 'midpoint', kind: 'double', default: 0 }],
		output: { kind: 'double' },
	}],
	[noiseDefinition, 'Noise', {
		input: [{ name: 'x', kind: 'double' }], constructor: [{ name: 'seed', kind: 'double', default: 0 }],
		parameters: [{ name: 'amplitude', kind: 'double', default: 1 }, { name: 'frequency', kind: 'double', default: 1 }],
		output: { kind: 'double' },
	}],
];

suite('Primitive App Editor - Math Primitive (Sin / Exp / Logistic / Noise)', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('Function Definition Contracts match the Registry examples and signatures of 17. Math Primitive', () => {
		for (const [definition, executor, example] of registryExamples) {
			assert.strictEqual(definition.executor, executor);
			assert.deepStrictEqual({ input: definition.input, constructor: definition.constructor, parameters: definition.parameters, output: definition.output }, example, executor);
		}
		assert.deepStrictEqual([sinDefinition, expDefinition, logisticDefinition, noiseDefinition].map(d => d.signature), [
			'Sin(); Evaluate(x, amplitude, frequency, phase, offset) -> double',
			'Exp(); Evaluate(a, k, x, b) -> double',
			'Logistic(); Evaluate(x, limit, steepness, midpoint) -> double',
			'Noise(seed); Evaluate(x, amplitude, frequency) -> double',
		]);
		assert.deepStrictEqual([functionPrimitiveDefaultOf('Noise', 'constructor', 'seed'), functionPrimitiveDefaultOf('Sin', 'parameters', 'frequency')], [0, 1]);
	});

	test('Registry Conformance: each definition registers, its executor exists in Code and it conforms', () => {
		const catalog = createFunctionPrimitiveExecutorCatalog();
		for (const [index, [definition]] of registryExamples.entries()) {
			const entry = createFunctionRegistryEntry(toFunctionRegistryEntryInput(definition, index));
			validateFunctionRegistryExecutors([entry], catalog);
			validateFunctionRegistryConformance([entry], catalog);
			assert.deepStrictEqual(checkFunctionRegistryConformance(entry, catalog.contractOf!(definition.executor)!), [], definition.executor);
		}
		// A Registry name (Human Identifier) differing from the executor, defaults omitted / overridden, parameters reordered.
		const wave = createFunctionRegistryEntry({
			index: 9, name: 'wave', executor: 'Sin', input: [{ name: 'x', kind: 'double' }], constructor: [],
			parameters: [{ name: 'offset', kind: 'double' }, { name: 'phase', kind: 'double' }, { name: 'frequency', kind: 'double', default: 2 }, { name: 'amplitude', kind: 'double' }],
			output: { kind: 'double' },
		});
		validateFunctionRegistryConformance([wave], catalog);
		const mismatch = createFunctionRegistryEntry({ index: 10, name: 'bad_noise', executor: 'Noise', input: [{ name: 'x', kind: 'double' }], constructor: [], parameters: [{ name: 'amplitude', kind: 'double' }, { name: 'frequency', kind: 'int' }], output: { kind: 'double' } });
		assert.throws(() => validateFunctionRegistryConformance([mismatch], catalog), /constructor 'seed' of the Code Primitive is missing; parameters 'frequency': kind 'int' does not match/);
	});

	test('Sin: y = amplitude * sin(frequency * x + phase) + offset (radian), defaults 1 / 1 / 0 / 0', () => {
		assert.strictEqual(evaluateSin({ x: Math.PI / 2 }), 1);
		assert.strictEqual(evaluateSin({ x: 0 }), 0);
		assert.strictEqual(evaluateSin({ x: 1, amplitude: 2, frequency: 3, phase: 0.5, offset: -1 }), 2 * Math.sin(3 * 1 + 0.5) - 1);
		assert.strictEqual(new Sin().evaluate(Math.PI / 4, 4, 2, 0, 10), 4 * Math.sin(Math.PI / 2) + 10);
		assert.throws(() => evaluateSin({ x: Math.PI / 2, offset: Number.MAX_VALUE, amplitude: Number.MAX_VALUE }), /sin: result Infinity is not a finite double/);
	});

	test('Exp: y = a * e^(k * x) + b, defaults 1 / 1 / 0; overflow fails Evaluate', () => {
		assert.strictEqual(evaluateExp({ x: 0 }), 1);
		assert.strictEqual(evaluateExp({ x: 1 }), Math.E);
		assert.strictEqual(evaluateExp({ x: 2, a: 3, k: -0.5, b: 4 }), 3 * Math.exp(-1) + 4);
		assert.strictEqual(new Exp().evaluate(2, 0, 123, 1), 3);
		assert.strictEqual(evaluateExp({ x: 709 }), Math.exp(709), 'largest finite e^x');
		assert.throws(() => evaluateExp({ x: 710 }), /exp: result Infinity is not a finite double/);
		assert.throws(() => evaluateExp({ x: 800, a: -1 }), /result -Infinity/);
		assert.throws(() => evaluateExp({ x: 800, a: 0 }), /result NaN/, '0 * Infinity is not completed to 0');
		assert.strictEqual(evaluateExp({ x: -1e6 }), 0, 'underflow to 0 is a finite result');
	});

	test('Logistic: y = limit / (1 + e^(-steepness * (x - midpoint))), defaults 1 / 1 / 0', () => {
		assert.strictEqual(evaluateLogistic({ x: 0 }), 0.5);
		assert.strictEqual(evaluateLogistic({ x: 3, limit: 10, steepness: 2, midpoint: 3 }), 5);
		assert.strictEqual(evaluateLogistic({ x: 1, limit: 4, steepness: 0.5, midpoint: -1 }), 4 / (1 + Math.exp(-0.5 * 2)));
		assert.strictEqual(new Logistic().evaluate(2, 1, 1, 0), 1 / (1 + Math.exp(-2)));
		assert.strictEqual(evaluateLogistic({ x: 1e6 }), 1);
		assert.strictEqual(evaluateLogistic({ x: -1e6 }), 0, 'e^(large) -> limit / Infinity = 0 is finite');
		assert.throws(() => evaluateLogistic({ x: Number.MAX_VALUE, midpoint: -Number.MAX_VALUE, steepness: 0 }), /logistic: result NaN/);
	});

	test('Noise hash: the specified 32bit hash, equal to the BigInt reference (wrap / two\'s complement / fixed values)', () => {
		const fixed: readonly (readonly [number, number, number])[] = [
			[0, 0, 0], [1, 0, 2182377942], [-1, 0, 2321422717], [0, 1, 3299714085], [5, 42, 1866220099], [-7, -123, 1185380258],
			[2147483646, 2147483647, 1115119114], [-2147483647, -2147483648, 2182377942],
		];
		for (const [i, seed, h] of fixed) {
			assert.strictEqual(noiseHash(i, seed), h, `hash(${i}, ${seed})`);
			assert.strictEqual(referenceHash(i, seed), h);
		}
		for (let i = -50; i <= 50; i++) {
			for (const seed of [0, 1, -1, 99991, -2147483648, 2147483647]) {
				assert.strictEqual(noiseHash(i * 7919, seed), referenceHash(i * 7919, seed));
			}
		}
	});

	test('Noise: fixed reference values, lattice points, determinism and amplitude / frequency', () => {
		const fixed: readonly (readonly [number, number, number, number, number])[] = [
			[0, 1, 1, 0, -1],
			[0.5, 1, 1, 0, -0.4918755389498257],
			[2.25, 1, 1, 0, -0.8674765915039406],
			[-3.7, 2, 0.5, 42, -0.9690822007027646],
			[1.5, 1, 3, -7, 0.22398204175382436],
			[10.1, 0.5, 1.3, 2147483647, 0.39566970656228645],
		];
		for (const [x, amplitude, frequency, seed, y] of fixed) {
			assert.strictEqual(evaluateNoise({ x, amplitude, frequency, seed }), y, `noise(${x}, ${amplitude}, ${frequency}, seed ${seed})`);
			assert.strictEqual(new Noise(seed).evaluate(x, amplitude, frequency), y);
		}
		// Lattice point (t = 0): y = amplitude * r(i0).
		for (const i of [-3, 0, 1, 7, 1000]) {
			assert.strictEqual(evaluateNoise({ x: i, seed: 5 }), referenceHash(i, 5) / 4294967295 * 2 - 1, `lattice ${i}`);
			assert.strictEqual(evaluateNoise({ x: i, seed: 5, amplitude: 3 }), 3 * (referenceHash(i, 5) / 4294967295 * 2 - 1));
		}
		// Defaults seed 0 / amplitude 1 / frequency 1; deterministic; r in [-1, 1].
		for (let x = -20; x <= 20; x += 0.37) {
			const y = evaluateNoise({ x });
			assert.strictEqual(y, referenceNoise(x, 1, 1, 0));
			assert.strictEqual(evaluateNoise({ x, seed: 0, amplitude: 1, frequency: 1 }), y);
			assert.ok(y >= -1 && y <= 1, `|noise(${x})| <= 1`);
			assert.strictEqual(evaluateNoise({ x: x / 4, frequency: 4, seed: 3 }), referenceNoise(x / 4, 1, 4, 3));
		}
		assert.notStrictEqual(evaluateNoise({ x: 0.5, seed: 1 }), evaluateNoise({ x: 0.5, seed: 2 }));
	});

	test('Noise: seed range / integer and the |frequency * x| < 2^31 - 1 limit', () => {
		assert.strictEqual(evaluateNoise({ x: 0.25, seed: -2147483648 }), referenceNoise(0.25, 1, 1, -2147483648));
		assert.strictEqual(evaluateNoise({ x: 0.25, seed: 2147483647 }), referenceNoise(0.25, 1, 1, 2147483647));
		for (const seed of [2147483648, -2147483649, 0.5, -1.25]) {
			assert.throws(() => evaluateNoise({ x: 1, seed }), /noise: seed .* must be an integer with -2\^31 <= seed < 2\^31/, String(seed));
			assert.throws(() => new Noise(seed), FunctionPrimitiveError);
		}
		assert.strictEqual(evaluateNoise({ x: 2147483646.5 }), referenceNoise(2147483646.5, 1, 1, 0), 'just below the limit');
		assert.strictEqual(evaluateNoise({ x: -2147483646.5 }), referenceNoise(-2147483646.5, 1, 1, 0));
		for (const [x, frequency] of [[2147483647, 1], [-2147483647, 1], [1073741824, 2], [1e300, 1e10]]) {
			assert.throws(() => evaluateNoise({ x, frequency }), /noise: \|frequency \* x\| = .* must be less than 2\^31 - 1/, `${x} * ${frequency}`);
		}
	});

	test('invalid values fail Evaluate and are never completed with a default, 0 or null', () => {
		const evaluators = [['sin', evaluateSin], ['exp', evaluateExp], ['logistic', evaluateLogistic], ['noise', evaluateNoise]] as const;
		for (const [name, evaluate] of evaluators) {
			for (const x of [undefined, null, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, '1', true, [1]]) {
				assert.throws(() => evaluate({ x }), new RegExp(`${name}: x must be a finite double`), `${name} x=${String(x)}`);
			}
		}
		for (const [args, evaluate, message] of [
			[{ x: 0, amplitude: Number.NaN }, evaluateSin, /sin: amplitude must be a finite double/],
			[{ x: 0, frequency: null }, evaluateSin, /sin: frequency must be a finite double/],
			[{ x: 0, phase: '0' }, evaluateSin, /sin: phase/],
			[{ x: 0, offset: Number.POSITIVE_INFINITY }, evaluateSin, /sin: offset/],
			[{ x: 0, a: false }, evaluateExp, /exp: a must be a finite double/],
			[{ x: 0, k: Number.NaN }, evaluateExp, /exp: k/],
			[{ x: 0, b: null }, evaluateExp, /exp: b/],
			[{ x: 0, limit: {} }, evaluateLogistic, /logistic: limit/],
			[{ x: 0, steepness: Number.NEGATIVE_INFINITY }, evaluateLogistic, /logistic: steepness/],
			[{ x: 0, midpoint: '0' }, evaluateLogistic, /logistic: midpoint/],
			[{ x: 0, amplitude: Number.NaN }, evaluateNoise, /noise: amplitude/],
			[{ x: 0, frequency: null }, evaluateNoise, /noise: frequency/],
			[{ x: 0, seed: null }, evaluateNoise, /noise: seed must be a finite double/],
			[{ x: 0, seed: Number.POSITIVE_INFINITY }, evaluateNoise, /noise: seed must be a finite double/],
		] as const) {
			assert.throws(() => (evaluate as (values: Record<string, unknown>) => number)(args), message);
			assert.throws(() => (evaluate as (values: Record<string, unknown>) => number)(args), FunctionPrimitiveError);
		}
	});

	test('the Dispatcher selects Sin / Exp / Logistic / Noise by executor and Evaluate is pure', () => {
		assert.strictEqual(dispatch('Sin', { x: Math.PI / 2, amplitude: 2, offset: 1 }), 3);
		assert.strictEqual(dispatch('Exp', { x: 0, a: 2, b: 1 }), 3);
		assert.strictEqual(dispatch('Logistic', { x: 0, limit: 8 }), 4);
		assert.strictEqual(dispatch('Noise', { x: 0.5, seed: 0 }), -0.4918755389498257);
		assert.throws(() => dispatch('Exp', { x: 710 }), FunctionPrimitiveError);
		// No state across calls: the same arguments return the same value in any order.
		const sequence = () => [0.1, 7.3, 0.1, -2].map(x => dispatch('Noise', { x, seed: 9 }));
		assert.deepStrictEqual(sequence(), sequence());
		assert.strictEqual(sequence()[0], sequence()[2]);
	});
});
