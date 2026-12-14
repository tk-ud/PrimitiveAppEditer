/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Noise (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Math Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, FunctionPrimitiveError, requireFiniteDouble, doubleOrDefault, requireFiniteResult, doubleOf, xInput, doubleOutput } from './support.js';

/** Noise `seed` range: integer, `-2^31 <= seed < 2^31`. */
export const NOISE_SEED_MIN = -2147483648;
export const NOISE_SEED_MAX_EXCLUSIVE = 2147483648;
/** Noise lattice limit: `|frequency * x| >= 2^31 - 1` fails Evaluate. */
export const NOISE_LATTICE_LIMIT = 2147483647;

/**
 * Noise hash (32bit unsigned, multiplication wraps at 2^32; `i` / `seed` as 32bit two's complement):
 * ```text
 * h = (i * 374761393 + seed * 668265263) mod 2^32
 * h = ((h xor (h >>> 13)) * 1274126177) mod 2^32
 * h = h xor (h >>> 16)
 * ```
 */
export function noiseHash(i: number, seed: number): number {
	let h = (Math.imul(i | 0, 374761393) + Math.imul(seed | 0, 668265263)) >>> 0;
	h = Math.imul((h ^ (h >>> 13)) >>> 0, 1274126177) >>> 0;
	return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Noise: deterministic 1D value noise; the same seed / x returns the same value in Runtime and Build.
 * `Noise(seed)`, `Evaluate(x, amplitude, frequency) -> double`.
 * ```text
 * s = frequency * x; i0 = floor(s), i1 = i0 + 1, t = s - i0
 * r(i) = hash(i, seed) / 4294967295 * 2 - 1
 * u = t * t * (3 - 2 * t)
 * y = amplitude * (r(i0) + (r(i1) - r(i0)) * u)
 * ```
 */
export class Noise {

	private readonly _seed: number;

	constructor(seed: number) {
		if (!Number.isInteger(seed) || seed < NOISE_SEED_MIN || seed >= NOISE_SEED_MAX_EXCLUSIVE) {
			throw new FunctionPrimitiveError(`noise: seed ${String(seed)} must be an integer with -2^31 <= seed < 2^31`);
		}
		this._seed = seed;
	}

	evaluate(x: number, amplitude: number, frequency: number): number {
		const s = frequency * x;
		if (!(Math.abs(s) < NOISE_LATTICE_LIMIT)) {
			throw new FunctionPrimitiveError(`noise: |frequency * x| = ${String(Math.abs(s))} must be less than 2^31 - 1`);
		}
		const i0 = Math.floor(s);
		const i1 = i0 + 1;
		const t = s - i0;
		const r0 = noiseHash(i0, this._seed) / 4294967295 * 2 - 1;
		const r1 = noiseHash(i1, this._seed) / 4294967295 * 2 - 1;
		const u = t * t * (3 - 2 * t);
		return requireFiniteResult(amplitude * (r0 + (r1 - r0) * u), 'noise');
	}
}

export const noiseDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'noise',
	executor: 'Noise',
	formula: 's = frequency * x; i0 = floor(s), i1 = i0 + 1, t = s - i0; r(i) = hash(i, seed) / 4294967295 * 2 - 1; u = t * t * (3 - 2 * t); y = amplitude * (r(i0) + (r(i1) - r(i0)) * u)',
	signature: 'Noise(seed); Evaluate(x, amplitude, frequency) -> double',
	input: xInput,
	constructor: Object.freeze([doubleOf('seed', 0)]),
	parameters: Object.freeze([doubleOf('amplitude', 1), doubleOf('frequency', 1)]),
	output: doubleOutput,
});

/** Evaluates a Noise with the Registry-shaped arguments; an absent seed / parameter takes the Code Primitive default. */
export function evaluateNoise(values: PrimitiveArguments): number {
	return new Noise(doubleOrDefault(values.seed, 0, 'noise: seed')).evaluate(
		requireFiniteDouble(values.x, 'noise: x'),
		doubleOrDefault(values.amplitude, 1, 'noise: amplitude'),
		doubleOrDefault(values.frequency, 1, 'noise: frequency'),
	);
}

/** The Code Primitive of `Noise` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const noiseImplementation: IPrimitiveImplementation = Object.freeze({
	definition: noiseDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateNoise(args),
});
