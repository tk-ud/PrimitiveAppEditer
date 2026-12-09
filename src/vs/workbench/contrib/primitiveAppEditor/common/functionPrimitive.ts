/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Function primitive contract and initial catalog (function.primitive)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (15. Function Definition Contract, 16. Linear, 17. Function Catalog,
 *  17. Math Primitive (Sin / Exp / Logistic / Noise), 17. State Primitive (Set / Add / Clamp / Toggle / Compare),
 *  17. Input Primitive (Key / Axis / Pointer / Action), 17. Spatial Primitive (Move / Rotate / Scale / Distance),
 *  17. Event Primitive (Trigger / Gate / Delay / Repeat), 17. Story Primitive (Dialogue / Choice / Branch / Flag),
 *  17. Data Primitive (Query / Filter / Aggregate / Snapshot),
 *  17. Catalog Primitive Rules,
 *  17. Persistence Primitive / Function Definition Contract (Save / Load))
 *--------------------------------------------------------------------------------------------*/

import {
	createFunctionExecutorCatalog,
	IFunctionExecutorCatalog,
	IFunctionRegistryArgument,
	IFunctionRegistryEntryInput,
	IFunctionRegistryInput,
	IFunctionRegistryOutput,
} from './functionRegistry.js';

/**
 * `Function Primitive = Code`. Each primitive carries the Function Definition Contract fields
 * (name, formula, constructor, signature, input, parameters, output, implementation). The
 * Registry (`function_registry`) holds only the registrable part of it; `formula`, `signature`
 * and `implementation` live in Code and are never completed from, or into, the Registry.
 */

// #region Contract

/** One Function Definition Contract record of a primitive implemented in Code. */
export interface IFunctionPrimitiveDefinition {
	readonly name: string;
	/** Registry `executor`: the Code class that runs the primitive. */
	readonly executor: string;
	readonly formula: string;
	readonly signature: string;
	readonly input: readonly IFunctionRegistryInput[];
	readonly constructor: readonly IFunctionRegistryArgument[];
	readonly parameters: readonly IFunctionRegistryArgument[];
	readonly output: IFunctionRegistryOutput;
	/** Kind Variables (15. Kind Variable): placeholder kind -> allowed concrete kinds. */
	readonly kindVariables?: Readonly<Record<string, readonly string[]>>;
}

export class FunctionPrimitiveError extends Error {
	constructor(message: string) {
		super(`Primitive App Editor function primitive: ${message}`);
		this.name = 'FunctionPrimitiveError';
	}
}

/**
 * The Registry input of a primitive definition. Only executor / input / constructor / parameters /
 * output are taken over; formula / signature / implementation stay in Code.
 */
export function toFunctionRegistryEntryInput(definition: IFunctionPrimitiveDefinition, index: number): IFunctionRegistryEntryInput {
	return {
		index,
		name: definition.name,
		executor: definition.executor,
		input: definition.input,
		constructor: definition.constructor,
		parameters: definition.parameters,
		output: definition.output,
	};
}

// #endregion

// #region Linear

/**
 * Linear: `y = ax + b`; with `subtract_b` the runtime formula is `y = ax - b`.
 * `Linear(subtractB)`, `Evaluate(a, x, b) -> double`.
 */
export class Linear {

	private readonly _subtractB: boolean;

	constructor(subtractB: boolean) {
		this._subtractB = subtractB;
	}

	evaluate(a: number, x: number, b: number): number {
		return a * x + (this._subtractB ? -b : b);
	}
}

export const linearDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'linear',
	executor: 'Linear',
	formula: 'y = ax + b',
	signature: 'Linear(subtractB); Evaluate(a, x, b) -> double',
	input: Object.freeze([Object.freeze({ name: 'x', kind: 'double' })]),
	constructor: Object.freeze([Object.freeze({ name: 'subtract_b', kind: 'bool', default: false })]),
	parameters: Object.freeze([
		Object.freeze({ name: 'a', kind: 'double', default: 1 }),
		Object.freeze({ name: 'b', kind: 'double', default: 0 }),
	]),
	output: Object.freeze({ kind: 'double' }),
});

/** Evaluates a Linear with the Registry-shaped arguments; absent values take the Registry defaults. */
export function evaluateLinear(values: { readonly subtract_b?: boolean; readonly a?: number; readonly x: number; readonly b?: number }): number {
	const subtractB = values.subtract_b ?? false;
	if (typeof subtractB !== 'boolean') {
		throw new FunctionPrimitiveError('linear: subtract_b must be a bool');
	}
	return new Linear(subtractB).evaluate(values.a ?? 1, values.x, values.b ?? 0);
}

// #endregion

// #region Math Primitive (Sin / Exp / Logistic / Noise)

/**
 * Math Primitives (17. Math Primitive): `double` input `x` -> `double`. Catalog Primitive Rules (17): Evaluate is a
 * pure function (no Function Instance state across frames, no Storage / Resolver / Renderer / Runtime Host access);
 * a `double` input / parameter must be a finite number and a non-finite result fails Evaluate, which rejects the
 * frame (22. Execute) instead of being completed with a default, 0 or null.
 */

/** `double` input / parameter value: a finite number. */
function requireFiniteDouble(value: unknown, where: string): number {
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		throw new FunctionPrimitiveError(`${where} must be a finite double (got ${typeof value === 'number' ? String(value) : typeof value})`);
	}
	return value;
}

/** An absent (`undefined`) `parameters` / `constructor` value takes the Code Primitive default (15. Registry Conformance). */
function doubleOrDefault(value: unknown, fallback: number, where: string): number {
	return value === undefined ? fallback : requireFiniteDouble(value, where);
}

/** Non-finite result (overflow / NaN) -> Evaluate fails. */
function requireFiniteResult(y: number, where: string): number {
	if (!Number.isFinite(y)) {
		throw new FunctionPrimitiveError(`${where}: result ${String(y)} is not a finite double`);
	}
	return y;
}

/** Sin: `y = amplitude * sin(frequency * x + phase) + offset` (radian). `Sin()`, `Evaluate(x, amplitude, frequency, phase, offset) -> double`. */
export class Sin {

	evaluate(x: number, amplitude: number, frequency: number, phase: number, offset: number): number {
		return requireFiniteResult(amplitude * Math.sin(frequency * x + phase) + offset, 'sin');
	}
}

/** Exp: `y = a * e^(k * x) + b`. `Exp()`, `Evaluate(a, k, x, b) -> double`; overflow -> Evaluate fails. */
export class Exp {

	evaluate(a: number, k: number, x: number, b: number): number {
		return requireFiniteResult(a * Math.exp(k * x) + b, 'exp');
	}
}

/** Logistic: `y = limit / (1 + e^(-steepness * (x - midpoint)))`. `Logistic()`, `Evaluate(x, limit, steepness, midpoint) -> double`. */
export class Logistic {

	evaluate(x: number, limit: number, steepness: number, midpoint: number): number {
		return requireFiniteResult(limit / (1 + Math.exp(-steepness * (x - midpoint))), 'logistic');
	}
}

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

const doubleOf = (name: string, value: number) => Object.freeze({ name, kind: 'double', default: value });
const xInput = Object.freeze([Object.freeze({ name: 'x', kind: 'double' })]);
const doubleOutput = Object.freeze({ kind: 'double' });

export const sinDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'sin',
	executor: 'Sin',
	formula: 'y = amplitude * sin(frequency * x + phase) + offset (radian)',
	signature: 'Sin(); Evaluate(x, amplitude, frequency, phase, offset) -> double',
	input: xInput,
	constructor: Object.freeze([]),
	parameters: Object.freeze([doubleOf('amplitude', 1), doubleOf('frequency', 1), doubleOf('phase', 0), doubleOf('offset', 0)]),
	output: doubleOutput,
});

export const expDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'exp',
	executor: 'Exp',
	formula: 'y = a * e^(k * x) + b',
	signature: 'Exp(); Evaluate(a, k, x, b) -> double',
	input: xInput,
	constructor: Object.freeze([]),
	parameters: Object.freeze([doubleOf('a', 1), doubleOf('k', 1), doubleOf('b', 0)]),
	output: doubleOutput,
});

export const logisticDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'logistic',
	executor: 'Logistic',
	formula: 'y = limit / (1 + e^(-steepness * (x - midpoint)))',
	signature: 'Logistic(); Evaluate(x, limit, steepness, midpoint) -> double',
	input: xInput,
	constructor: Object.freeze([]),
	parameters: Object.freeze([doubleOf('limit', 1), doubleOf('steepness', 1), doubleOf('midpoint', 0)]),
	output: doubleOutput,
});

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

type MathArguments = Readonly<Record<string, unknown>>;

/** Evaluates a Sin with the Registry-shaped arguments; absent parameters take the Code Primitive defaults. */
export function evaluateSin(values: MathArguments): number {
	return new Sin().evaluate(
		requireFiniteDouble(values.x, 'sin: x'),
		doubleOrDefault(values.amplitude, 1, 'sin: amplitude'),
		doubleOrDefault(values.frequency, 1, 'sin: frequency'),
		doubleOrDefault(values.phase, 0, 'sin: phase'),
		doubleOrDefault(values.offset, 0, 'sin: offset'),
	);
}

/** Evaluates an Exp with the Registry-shaped arguments; absent parameters take the Code Primitive defaults. */
export function evaluateExp(values: MathArguments): number {
	return new Exp().evaluate(
		doubleOrDefault(values.a, 1, 'exp: a'),
		doubleOrDefault(values.k, 1, 'exp: k'),
		requireFiniteDouble(values.x, 'exp: x'),
		doubleOrDefault(values.b, 0, 'exp: b'),
	);
}

/** Evaluates a Logistic with the Registry-shaped arguments; absent parameters take the Code Primitive defaults. */
export function evaluateLogistic(values: MathArguments): number {
	return new Logistic().evaluate(
		requireFiniteDouble(values.x, 'logistic: x'),
		doubleOrDefault(values.limit, 1, 'logistic: limit'),
		doubleOrDefault(values.steepness, 1, 'logistic: steepness'),
		doubleOrDefault(values.midpoint, 0, 'logistic: midpoint'),
	);
}

/** Evaluates a Noise with the Registry-shaped arguments; an absent seed / parameter takes the Code Primitive default. */
export function evaluateNoise(values: MathArguments): number {
	return new Noise(doubleOrDefault(values.seed, 0, 'noise: seed')).evaluate(
		requireFiniteDouble(values.x, 'noise: x'),
		doubleOrDefault(values.amplitude, 1, 'noise: amplitude'),
		doubleOrDefault(values.frequency, 1, 'noise: frequency'),
	);
}

// #endregion

// #region State Primitive (Set / Add / Clamp / Toggle / Compare)

/**
 * State Primitives (17. State Primitive) produce the value written to a Runtime State Target. The current value is read
 * through `source: state` and the write is done by the Function Binding `target` / `merge` (21); no State-specific
 * Runtime State field or Function Binding field exists. Catalog Primitive Rules (17) apply: pure Evaluate, finite
 * `double` values, an invalid value fails Evaluate (frame reject) instead of being completed.
 */

/** Kind Variable `T` of Set (15. Kind Variable): the allowed concrete kinds. */
export const SET_KIND_VARIABLE = 'T';
export const setKinds: readonly string[] = Object.freeze(['double', 'vector', 'quaternion', 'bool', 'text', 'json']);

function freezeDetachedJson(value: unknown): unknown {
	if (Array.isArray(value)) {
		return Object.freeze(value.map(freezeDetachedJson));
	}
	if (value !== null && typeof value === 'object') {
		return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, member]) => [key, freezeDetachedJson(member)])));
	}
	return value;
}

function isFiniteNumberArray(value: unknown): value is readonly number[] {
	return Array.isArray(value) && value.every(component => typeof component === 'number' && Number.isFinite(component));
}

/**
 * A `value` of the concrete kind `kind` (Catalog Primitive Rules value validation), detached from the caller:
 * double = finite number, vector = non-empty finite number array, quaternion = [x, y, z, w] finite numbers,
 * bool, text, json = JSON value (a detached copy, never aliasing Runtime Memory).
 */
export function requireValueOfKind(kind: string, value: unknown, where: string): unknown {
	switch (kind) {
		case 'double':
			return requireFiniteDouble(value, where);
		case 'vector':
			if (!isFiniteNumberArray(value) || value.length === 0) {
				throw new FunctionPrimitiveError(`${where} must be a vector (non-empty array of finite numbers)`);
			}
			return Object.freeze([...value]);
		case 'quaternion':
			if (!isFiniteNumberArray(value) || value.length !== 4) {
				throw new FunctionPrimitiveError(`${where} must be a quaternion ([x, y, z, w] of finite numbers)`);
			}
			return Object.freeze([...value]);
		case 'bool':
			if (typeof value !== 'boolean') {
				throw new FunctionPrimitiveError(`${where} must be a bool`);
			}
			return value;
		case 'text':
			if (typeof value !== 'string') {
				throw new FunctionPrimitiveError(`${where} must be text`);
			}
			return value;
		case 'json':
			if (value === undefined || !isJsonValue(value)) {
				throw new FunctionPrimitiveError(`${where} must be a JSON value`);
			}
			return freezeDetachedJson(JSON.parse(JSON.stringify(value)));
		default:
			throw new FunctionPrimitiveError(`${where}: kind '${String(kind)}' is not a supported value kind`);
	}
}

/**
 * Set: `output = value` (assignment; a json value is detached). `Set()`, `Evaluate(value) -> T`.
 * `T` is resolved to one concrete kind at registration (15. Kind Variable); the Function Instance carries it.
 * (Named `SetPrimitive` in Code so the module does not shadow the global `Set`; its executor is `Set`.)
 */
export class SetPrimitive {

	private readonly _kind: string;

	constructor(kind: string) {
		if (!setKinds.includes(kind)) {
			throw new FunctionPrimitiveError(`set: Kind Variable T resolved to '${String(kind)}' is not one of ${setKinds.join(' | ')}`);
		}
		this._kind = kind;
	}

	evaluate(value: unknown): unknown {
		return requireValueOfKind(this._kind, value, 'set: value');
	}
}

/** Add: `output = value + amount`. `Add()`, `Evaluate(value, amount) -> double`. */
export class Add {

	evaluate(value: number, amount: number): number {
		return requireFiniteResult(value + amount, 'add');
	}
}

/** Clamp: `output = min(max(x, min), max)`. `Clamp()`, `Evaluate(x, min, max) -> double`; min > max -> Evaluate fails. */
export class Clamp {

	evaluate(x: number, min: number, max: number): number {
		if (min > max) {
			throw new FunctionPrimitiveError(`clamp: min ${String(min)} must not be greater than max ${String(max)}`);
		}
		return Math.min(Math.max(x, min), max);
	}
}

/** Toggle: `output = not value`. `Toggle()`, `Evaluate(value) -> bool`. */
export class Toggle {

	evaluate(value: boolean): boolean {
		return !value;
	}
}

export const enum CompareOperator {
	Eq = 'eq',
	Ne = 'ne',
	Lt = 'lt',
	Le = 'le',
	Gt = 'gt',
	Ge = 'ge',
}

export const compareOperators: readonly string[] = Object.freeze([CompareOperator.Eq, CompareOperator.Ne, CompareOperator.Lt, CompareOperator.Le, CompareOperator.Gt, CompareOperator.Ge]);

/**
 * Compare: `eq = |a - b| <= epsilon`, `ne = not eq`, `lt / le / gt / ge` = `a < b` / `a <= b` / `a > b` / `a >= b`
 * (epsilon acts on eq / ne only). `Compare(op)`, `Evaluate(a, b, epsilon) -> bool`; an op outside the enumeration or
 * `epsilon < 0` fails Evaluate.
 */
export class Compare {

	private readonly _op: CompareOperator;

	constructor(op: unknown) {
		if (typeof op !== 'string' || !compareOperators.includes(op)) {
			throw new FunctionPrimitiveError(`compare: op ${JSON.stringify(op) ?? String(op)} must be one of ${compareOperators.join(' | ')}`);
		}
		this._op = op as CompareOperator;
	}

	evaluate(a: number, b: number, epsilon: number): boolean {
		if (epsilon < 0) {
			throw new FunctionPrimitiveError(`compare: epsilon ${String(epsilon)} must not be negative`);
		}
		switch (this._op) {
			case CompareOperator.Eq: return Math.abs(a - b) <= epsilon;
			case CompareOperator.Ne: return !(Math.abs(a - b) <= epsilon);
			case CompareOperator.Lt: return a < b;
			case CompareOperator.Le: return a <= b;
			case CompareOperator.Gt: return a > b;
			case CompareOperator.Ge: return a >= b;
		}
	}
}

const noArguments = Object.freeze([]);

export const setDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'set',
	executor: 'Set',
	formula: 'output = value (assignment; json output is a detached value)',
	signature: 'Set(); Evaluate(value) -> T',
	input: Object.freeze([Object.freeze({ name: 'value', kind: SET_KIND_VARIABLE })]),
	constructor: noArguments,
	parameters: noArguments,
	output: Object.freeze({ kind: SET_KIND_VARIABLE }),
	kindVariables: Object.freeze({ [SET_KIND_VARIABLE]: setKinds }),
});

export const addDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'add',
	executor: 'Add',
	formula: 'output = value + amount',
	signature: 'Add(); Evaluate(value, amount) -> double',
	input: Object.freeze([Object.freeze({ name: 'value', kind: 'double' })]),
	constructor: noArguments,
	parameters: Object.freeze([doubleOf('amount', 1)]),
	output: doubleOutput,
});

export const clampDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'clamp',
	executor: 'Clamp',
	formula: 'output = min(max(x, min), max)',
	signature: 'Clamp(); Evaluate(x, min, max) -> double',
	input: xInput,
	constructor: noArguments,
	parameters: Object.freeze([doubleOf('min', 0), doubleOf('max', 1)]),
	output: doubleOutput,
});

export const toggleDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'toggle',
	executor: 'Toggle',
	formula: 'output = not value',
	signature: 'Toggle(); Evaluate(value) -> bool',
	input: Object.freeze([Object.freeze({ name: 'value', kind: 'bool' })]),
	constructor: noArguments,
	parameters: noArguments,
	output: Object.freeze({ kind: 'bool' }),
});

export const compareDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'compare',
	executor: 'Compare',
	formula: 'eq = |a - b| <= epsilon, ne = not eq, lt = a < b, le = a <= b, gt = a > b, ge = a >= b (epsilon acts on eq / ne only)',
	signature: 'Compare(op); Evaluate(a, b, epsilon) -> bool',
	input: Object.freeze([Object.freeze({ name: 'a', kind: 'double' })]),
	constructor: Object.freeze([Object.freeze({ name: 'op', kind: 'text', default: CompareOperator.Eq })]),
	parameters: Object.freeze([doubleOf('b', 0), doubleOf('epsilon', 0)]),
	output: Object.freeze({ kind: 'bool' }),
});

/** Resolved Kind Variables of a Function Instance (Kind Variable name -> concrete kind, 15. Kind Variable). */
export type FunctionKindBindings = Readonly<Record<string, string>>;

/** Evaluates a Set: `kinds.T` is the concrete kind resolved at registration (absent -> Evaluate fails, no completion). */
export function evaluateSet(values: MathArguments, kinds: FunctionKindBindings = {}): unknown {
	return new SetPrimitive(kinds[SET_KIND_VARIABLE]).evaluate(values.value);
}

/** Evaluates an Add with the Registry-shaped arguments; an absent amount takes the Code Primitive default. */
export function evaluateAdd(values: MathArguments): number {
	return new Add().evaluate(requireFiniteDouble(values.value, 'add: value'), doubleOrDefault(values.amount, 1, 'add: amount'));
}

/** Evaluates a Clamp with the Registry-shaped arguments; absent min / max take the Code Primitive defaults. */
export function evaluateClamp(values: MathArguments): number {
	return new Clamp().evaluate(
		requireFiniteDouble(values.x, 'clamp: x'),
		doubleOrDefault(values.min, 0, 'clamp: min'),
		doubleOrDefault(values.max, 1, 'clamp: max'),
	);
}

/** Evaluates a Toggle with the Registry-shaped arguments. */
export function evaluateToggle(values: MathArguments): boolean {
	return new Toggle().evaluate(requireValueOfKind('bool', values.value, 'toggle: value') as boolean);
}

/** Evaluates a Compare with the Registry-shaped arguments; an absent op / b / epsilon takes the Code Primitive default. */
export function evaluateCompare(values: MathArguments): boolean {
	return new Compare(values.op === undefined ? CompareOperator.Eq : values.op).evaluate(
		requireFiniteDouble(values.a, 'compare: a'),
		doubleOrDefault(values.b, 0, 'compare: b'),
		doubleOrDefault(values.epsilon, 0, 'compare: epsilon'),
	);
}

// #endregion

// #region Input Primitive (Key / Axis / Pointer / Action)

/**
 * Input Primitives (17. Input Primitive) normalize an Application-defined frame input value, received through
 * `source: input` (key = Application-defined input name), into a Runtime value. The physical key / button / pointer
 * device mapping is the Application's responsibility (19. Source) and an absent frame input key keeps the existing
 * 22. Resolve Input contract; the primitives only accept the shapes below. Catalog Primitive Rules (17) apply: pure
 * Evaluate, the previous pressed state of Action is read through `source: state` (no Function Instance state), and an
 * invalid value fails Evaluate (frame reject) instead of being completed.
 */

/**
 * Key normalization (Key / Action): bool -> as is, finite number -> `value != 0`, anything else fails Evaluate.
 */
export function normalizeKeyInput(value: unknown, where: string): boolean {
	if (typeof value === 'boolean') {
		return value;
	}
	if (typeof value === 'number' && Number.isFinite(value)) {
		return value !== 0;
	}
	throw new FunctionPrimitiveError(`${where} must be a bool or a finite number (got ${typeof value === 'number' ? String(value) : value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value})`);
}

/** Key: `output = Key normalization(value)` (pressed or not). `Key()`, `Evaluate(value) -> bool`. */
export class Key {

	evaluate(value: unknown): boolean {
		return normalizeKeyInput(value, 'key: value');
	}
}

/**
 * Axis: `v = clamp(value, -1, 1)`, `output = (|v| < dead_zone ? 0 : v) * scale`. `Axis()`,
 * `Evaluate(value, dead_zone, scale) -> double`; value must be a finite number (bool / other fail),
 * `0 <= dead_zone < 1`, scale finite.
 */
export class Axis {

	evaluate(value: unknown, deadZone: number, scale: number): number {
		const x = requireFiniteDouble(value, 'axis: value');
		if (!(deadZone >= 0 && deadZone < 1)) {
			throw new FunctionPrimitiveError(`axis: dead_zone ${String(deadZone)} must satisfy 0 <= dead_zone < 1`);
		}
		const v = Math.min(Math.max(x, -1), 1);
		return requireFiniteResult((Math.abs(v) < deadZone ? 0 : v) * scale, 'axis');
	}
}

/**
 * Pointer: `output = [x, y]`. `Pointer()`, `Evaluate(value) -> vector` (2 elements); value is `[x, y]` or `{ x, y }`
 * with finite numbers x / y. Any other shape (other length, extra members, non-finite) fails Evaluate.
 */
export class Pointer {

	evaluate(value: unknown): readonly number[] {
		let x: unknown;
		let y: unknown;
		if (Array.isArray(value)) {
			if (value.length !== 2) {
				throw new FunctionPrimitiveError(`pointer: value must be [x, y] (got an array of length ${value.length})`);
			}
			[x, y] = value;
		} else if (value !== null && typeof value === 'object' && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
			const keys = Object.keys(value).sort();
			if (keys.length !== 2 || keys[0] !== 'x' || keys[1] !== 'y') {
				throw new FunctionPrimitiveError(`pointer: value must be { x, y } (got members ${JSON.stringify(keys)})`);
			}
			({ x, y } = value as { x: unknown; y: unknown });
		} else {
			throw new FunctionPrimitiveError('pointer: value must be [x, y] or { x, y }');
		}
		return Object.freeze([requireFiniteDouble(x, 'pointer: x'), requireFiniteDouble(y, 'pointer: y')]);
	}
}

export const enum ActionPhase {
	Pressed = 'pressed',
	Released = 'released',
	Held = 'held',
}

export const actionPhases: readonly string[] = Object.freeze([ActionPhase.Pressed, ActionPhase.Released, ActionPhase.Held]);

/**
 * Action: `current = Key normalization(value)`; `pressed = current and not previous`, `released = not current and
 * previous`, `held = current`. `Action(phase)`, `Evaluate(value, previous) -> bool`; `previous` is the previous frame's
 * pressed state (a Key output Target read through `source: state`, i.e. the frame-start Current State, 22). A phase
 * outside the enumeration or a non-bool previous fails Evaluate.
 */
export class Action {

	private readonly _phase: ActionPhase;

	constructor(phase: unknown) {
		if (typeof phase !== 'string' || !actionPhases.includes(phase)) {
			throw new FunctionPrimitiveError(`action: phase ${JSON.stringify(phase) ?? String(phase)} must be one of ${actionPhases.join(' | ')}`);
		}
		this._phase = phase as ActionPhase;
	}

	evaluate(value: unknown, previous: unknown): boolean {
		const current = normalizeKeyInput(value, 'action: value');
		if (typeof previous !== 'boolean') {
			throw new FunctionPrimitiveError('action: previous must be a bool');
		}
		switch (this._phase) {
			case ActionPhase.Pressed: return current && !previous;
			case ActionPhase.Released: return !current && previous;
			case ActionPhase.Held: return current;
		}
	}
}

const jsonValueInput = Object.freeze({ name: 'value', kind: 'json' });

export const keyDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'key',
	executor: 'Key',
	formula: 'output = Key normalization(value) (bool -> as is, finite number -> value != 0, other -> Evaluate fails)',
	signature: 'Key(); Evaluate(value) -> bool',
	input: Object.freeze([jsonValueInput]),
	constructor: noArguments,
	parameters: noArguments,
	output: Object.freeze({ kind: 'bool' }),
});

export const axisDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'axis',
	executor: 'Axis',
	formula: 'v = clamp(value, -1, 1); output = (|v| < dead_zone ? 0 : v) * scale',
	signature: 'Axis(); Evaluate(value, dead_zone, scale) -> double',
	input: Object.freeze([jsonValueInput]),
	constructor: noArguments,
	parameters: Object.freeze([doubleOf('dead_zone', 0), doubleOf('scale', 1)]),
	output: doubleOutput,
});

export const pointerDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'pointer',
	executor: 'Pointer',
	formula: 'output = [x, y] (value = [x, y] or { x, y }, finite numbers)',
	signature: 'Pointer(); Evaluate(value) -> vector',
	input: Object.freeze([jsonValueInput]),
	constructor: noArguments,
	parameters: noArguments,
	output: Object.freeze({ kind: 'vector' }),
});

export const actionDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'action',
	executor: 'Action',
	formula: 'current = Key normalization(value); pressed = current and not previous, released = not current and previous, held = current',
	signature: 'Action(phase); Evaluate(value, previous) -> bool',
	input: Object.freeze([jsonValueInput, Object.freeze({ name: 'previous', kind: 'bool' })]),
	constructor: Object.freeze([Object.freeze({ name: 'phase', kind: 'text', default: ActionPhase.Pressed })]),
	parameters: noArguments,
	output: Object.freeze({ kind: 'bool' }),
});

/** Evaluates a Key with the Registry-shaped arguments. */
export function evaluateKey(values: MathArguments): boolean {
	return new Key().evaluate(values.value);
}

/** Evaluates an Axis with the Registry-shaped arguments; absent dead_zone / scale take the Code Primitive defaults. */
export function evaluateAxis(values: MathArguments): number {
	return new Axis().evaluate(
		values.value,
		doubleOrDefault(values.dead_zone, 0, 'axis: dead_zone'),
		doubleOrDefault(values.scale, 1, 'axis: scale'),
	);
}

/** Evaluates a Pointer with the Registry-shaped arguments. */
export function evaluatePointer(values: MathArguments): readonly number[] {
	return new Pointer().evaluate(values.value);
}

/** Evaluates an Action with the Registry-shaped arguments; an absent phase takes the Code Primitive default. */
export function evaluateAction(values: MathArguments): boolean {
	return new Action(values.phase === undefined ? ActionPhase.Pressed : values.phase).evaluate(values.value, values.previous);
}

// #endregion

// #region Spatial Primitive (Move / Rotate / Scale / Distance)

/**
 * Spatial Primitives (17. Spatial Primitive) work on `vector` / `quaternion` values; a quaternion is `[x, y, z, w]`
 * as in 21. Catalog Primitive Rules (17) apply: pure Evaluate (no Function Instance state across frames), a vector
 * is a non-empty finite number array (21. Normalize), a double is a finite number, and a dimension mismatch, an
 * invalid axis or a non-finite result fails Evaluate (frame reject) instead of being completed.
 */

/** `vector` input / parameter value: a non-empty array of finite numbers (detached, frozen). */
function requireVector(value: unknown, where: string): readonly number[] {
	return requireValueOfKind('vector', value, where) as readonly number[];
}

function requireSameDimension(a: readonly number[], b: readonly number[], where: string): void {
	if (a.length !== b.length) {
		throw new FunctionPrimitiveError(`${where}: element count mismatch (${a.length} and ${b.length})`);
	}
}

function requireFiniteVector(components: readonly number[], where: string): readonly number[] {
	for (const component of components) {
		requireFiniteResult(component, where);
	}
	return Object.freeze(components);
}

/** Move: `output = position + velocity * dt` (element-wise). `Move()`, `Evaluate(position, velocity, dt) -> vector`. */
export class Move {

	evaluate(position: readonly number[], velocity: readonly number[], dt: number): readonly number[] {
		requireSameDimension(position, velocity, 'move: position / velocity');
		return requireFiniteVector(position.map((p, i) => p + velocity[i] * dt), 'move');
	}
}

/**
 * Rotate: `n = axis / |axis|`, `output = [n.x * sin(angle / 2), n.y * sin(angle / 2), n.z * sin(angle / 2), cos(angle / 2)]`
 * (angle in radian). `Rotate()`, `Evaluate(axis, angle) -> quaternion`; an axis that is not 3 elements or has length 0
 * fails Evaluate.
 */
export class Rotate {

	evaluate(axis: readonly number[], angle: number): readonly number[] {
		if (axis.length !== 3) {
			throw new FunctionPrimitiveError(`rotate: axis must have 3 elements (got ${axis.length})`);
		}
		const length = Math.hypot(axis[0], axis[1], axis[2]);
		if (length === 0) {
			throw new FunctionPrimitiveError('rotate: axis must not have length 0');
		}
		if (!Number.isFinite(length)) {
			throw new FunctionPrimitiveError(`rotate: axis length ${String(length)} is not a finite double`);
		}
		const s = Math.sin(angle / 2);
		return requireFiniteVector([axis[0] / length * s, axis[1] / length * s, axis[2] / length * s, Math.cos(angle / 2)], 'rotate');
	}
}

/** Scale: `output = value * factor` (element-wise). `Scale()`, `Evaluate(value, factor) -> vector`. */
export class Scale {

	evaluate(value: readonly number[], factor: number): readonly number[] {
		return requireFiniteVector(value.map(component => component * factor), 'scale');
	}
}

/** Distance: `output = sqrt(sum_i (a_i - b_i)^2)`. `Distance()`, `Evaluate(a, b) -> double`; element count mismatch fails Evaluate. */
export class Distance {

	evaluate(a: readonly number[], b: readonly number[]): number {
		requireSameDimension(a, b, 'distance: a / b');
		return requireFiniteResult(Math.hypot(...a.map((component, i) => component - b[i])), 'distance');
	}
}

const vectorOf = (name: string) => Object.freeze({ name, kind: 'vector' });
const vectorOutput = Object.freeze({ kind: 'vector' });
/** Rotate `axis` default: the z axis. */
export const ROTATE_DEFAULT_AXIS: readonly number[] = Object.freeze([0, 0, 1]);

export const moveDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'move',
	executor: 'Move',
	formula: 'output = position + velocity * dt (element-wise)',
	signature: 'Move(); Evaluate(position, velocity, dt) -> vector',
	input: Object.freeze([vectorOf('position'), vectorOf('velocity')]),
	constructor: noArguments,
	parameters: Object.freeze([doubleOf('dt', 1)]),
	output: vectorOutput,
});

export const rotateDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'rotate',
	executor: 'Rotate',
	formula: 'n = axis / |axis|; output = [n.x * sin(angle / 2), n.y * sin(angle / 2), n.z * sin(angle / 2), cos(angle / 2)] (radian)',
	signature: 'Rotate(); Evaluate(axis, angle) -> quaternion',
	input: Object.freeze([Object.freeze({ name: 'angle', kind: 'double' })]),
	constructor: noArguments,
	parameters: Object.freeze([Object.freeze({ name: 'axis', kind: 'vector', default: ROTATE_DEFAULT_AXIS })]),
	output: Object.freeze({ kind: 'quaternion' }),
});

export const scaleDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'scale',
	executor: 'Scale',
	formula: 'output = value * factor (element-wise)',
	signature: 'Scale(); Evaluate(value, factor) -> vector',
	input: Object.freeze([vectorOf('value')]),
	constructor: noArguments,
	parameters: Object.freeze([doubleOf('factor', 1)]),
	output: vectorOutput,
});

export const distanceDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'distance',
	executor: 'Distance',
	// allow-any-unicode-next-line
	formula: 'output = sqrt(Σ (a_i - b_i)^2)',
	signature: 'Distance(); Evaluate(a, b) -> double',
	input: Object.freeze([vectorOf('a'), vectorOf('b')]),
	constructor: noArguments,
	parameters: noArguments,
	output: doubleOutput,
});

/** Evaluates a Move with the Registry-shaped arguments; an absent dt takes the Code Primitive default. */
export function evaluateMove(values: MathArguments): readonly number[] {
	return new Move().evaluate(
		requireVector(values.position, 'move: position'),
		requireVector(values.velocity, 'move: velocity'),
		doubleOrDefault(values.dt, 1, 'move: dt'),
	);
}

/** Evaluates a Rotate with the Registry-shaped arguments; an absent axis takes the Code Primitive default. */
export function evaluateRotate(values: MathArguments): readonly number[] {
	return new Rotate().evaluate(
		values.axis === undefined ? ROTATE_DEFAULT_AXIS : requireVector(values.axis, 'rotate: axis'),
		requireFiniteDouble(values.angle, 'rotate: angle'),
	);
}

/** Evaluates a Scale with the Registry-shaped arguments; an absent factor takes the Code Primitive default. */
export function evaluateScale(values: MathArguments): readonly number[] {
	return new Scale().evaluate(requireVector(values.value, 'scale: value'), doubleOrDefault(values.factor, 1, 'scale: factor'));
}

/** Evaluates a Distance with the Registry-shaped arguments. */
export function evaluateDistance(values: MathArguments): number {
	return new Distance().evaluate(requireVector(values.a, 'distance: a'), requireVector(values.b, 'distance: b'));
}

// #endregion

// #region Event Primitive (Trigger / Gate / Delay / Repeat)

/**
 * Event Primitives (17. Event Primitive) output the signal that holds in the frame from an event list, a bool signal or
 * the frame time. Catalog Primitive Rules (17) apply: pure Evaluate (no Function Instance state across frames); frame-to-
 * frame state such as a start time is kept in a Target and read through `source: state` or given as a parameter; the
 * frame time arrives through `source: time` in the Runtime Host unit (not interpreted); the event list arrives through
 * `source: event` (the frame's events named `key`, in arrival order, empty when none). An invalid value fails Evaluate
 * (frame reject) instead of being completed.
 */

/** Trigger: `output = (number of events > 0)`. `Trigger()`, `Evaluate(events) -> bool`; events that are not an array fail Evaluate. */
export class Trigger {

	evaluate(events: unknown): boolean {
		if (!Array.isArray(events)) {
			throw new FunctionPrimitiveError(`trigger: events must be an array (got ${events === null ? 'null' : typeof events})`);
		}
		if (!isJsonValue(events)) {
			throw new FunctionPrimitiveError('trigger: events must be a JSON value');
		}
		return events.length > 0;
	}
}

/** Gate: `output = signal and open`. `Gate()`, `Evaluate(signal, open) -> bool`. */
export class Gate {

	evaluate(signal: boolean, open: boolean): boolean {
		return signal && open;
	}
}

/** Delay: `output = (time - start >= duration)`. `Delay()`, `Evaluate(time, start, duration) -> bool`; duration < 0 fails Evaluate. */
export class Delay {

	evaluate(time: number, start: number, duration: number): boolean {
		if (duration < 0) {
			throw new FunctionPrimitiveError(`delay: duration ${String(duration)} must not be negative`);
		}
		return requireFiniteResult(time - start, 'delay') >= duration;
	}
}

/**
 * Repeat: `time < start -> 0`, `time >= start -> floor((time - start) / interval)` (completed intervals).
 * `Repeat()`, `Evaluate(time, start, interval) -> double`; interval <= 0 fails Evaluate.
 */
export class Repeat {

	evaluate(time: number, start: number, interval: number): number {
		if (!(interval > 0)) {
			throw new FunctionPrimitiveError(`repeat: interval ${String(interval)} must be greater than 0`);
		}
		if (time < start) {
			return 0;
		}
		return requireFiniteResult(Math.floor((time - start) / interval), 'repeat');
	}
}

const boolOutput = Object.freeze({ kind: 'bool' });
const timeInput = Object.freeze([Object.freeze({ name: 'time', kind: 'double' })]);

export const triggerDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'trigger',
	executor: 'Trigger',
	formula: 'output = (number of events > 0) (events = the frame events of key, source: event)',
	signature: 'Trigger(); Evaluate(events) -> bool',
	input: Object.freeze([Object.freeze({ name: 'events', kind: 'json' })]),
	constructor: noArguments,
	parameters: noArguments,
	output: boolOutput,
});

export const gateDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'gate',
	executor: 'Gate',
	formula: 'output = signal and open',
	signature: 'Gate(); Evaluate(signal, open) -> bool',
	input: Object.freeze([Object.freeze({ name: 'signal', kind: 'bool' })]),
	constructor: noArguments,
	parameters: Object.freeze([Object.freeze({ name: 'open', kind: 'bool', default: true })]),
	output: boolOutput,
});

export const delayDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'delay',
	executor: 'Delay',
	formula: 'output = (time - start >= duration)',
	signature: 'Delay(); Evaluate(time, start, duration) -> bool',
	input: timeInput,
	constructor: noArguments,
	parameters: Object.freeze([doubleOf('start', 0), doubleOf('duration', 0)]),
	output: boolOutput,
});

export const repeatDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'repeat',
	executor: 'Repeat',
	formula: 'time < start -> output = 0; time >= start -> output = floor((time - start) / interval)',
	signature: 'Repeat(); Evaluate(time, start, interval) -> double',
	input: timeInput,
	constructor: noArguments,
	parameters: Object.freeze([doubleOf('start', 0), doubleOf('interval', 1)]),
	output: doubleOutput,
});

/** Evaluates a Trigger with the Registry-shaped arguments. */
export function evaluateTrigger(values: MathArguments): boolean {
	return new Trigger().evaluate(values.events);
}

/** Evaluates a Gate with the Registry-shaped arguments; an absent open takes the Code Primitive default. */
export function evaluateGate(values: MathArguments): boolean {
	return new Gate().evaluate(
		requireValueOfKind('bool', values.signal, 'gate: signal') as boolean,
		values.open === undefined ? true : requireValueOfKind('bool', values.open, 'gate: open') as boolean,
	);
}

/** Evaluates a Delay with the Registry-shaped arguments; absent start / duration take the Code Primitive defaults. */
export function evaluateDelay(values: MathArguments): boolean {
	return new Delay().evaluate(
		requireFiniteDouble(values.time, 'delay: time'),
		doubleOrDefault(values.start, 0, 'delay: start'),
		doubleOrDefault(values.duration, 0, 'delay: duration'),
	);
}

/** Evaluates a Repeat with the Registry-shaped arguments; absent start / interval take the Code Primitive defaults. */
export function evaluateRepeat(values: MathArguments): number {
	return new Repeat().evaluate(
		requireFiniteDouble(values.time, 'repeat: time'),
		doubleOrDefault(values.start, 0, 'repeat: start'),
		doubleOrDefault(values.interval, 1, 'repeat: interval'),
	);
}

// #endregion

// #region Story Primitive (Dialogue / Choice / Branch / Flag)

/**
 * Story Primitives (17. Story Primitive) select a display / branch value from Application-defined Story Data (json /
 * text). The story content, progression rules and the meaning of flags are Application Responsibility and are not
 * interpreted. Catalog Primitive Rules (17) apply: pure Evaluate (no Function Instance state across frames); the
 * progression position (index) and the flags are kept in Targets and read through `source: state`; an index /
 * selection must be an integer-valued finite number; a json output is detached from its input; an invalid value fails
 * Evaluate (frame reject) instead of being completed. Out of range index / selection is a Formula value, not an error.
 */

/** index (Story): an integer-valued finite number. */
function requireStoryIndex(value: unknown, where: string): number {
	const index = requireFiniteDouble(value, where);
	if (!Number.isInteger(index)) {
		throw new FunctionPrimitiveError(`${where} ${String(index)} must be an integer`);
	}
	return index;
}

/** Dialogue: `0 <= index < length(lines) -> lines[index]`, otherwise `""` (end of dialogue). `Dialogue()`, `Evaluate(lines, index) -> text`. */
export class Dialogue {

	evaluate(lines: unknown, index: number): string {
		if (!Array.isArray(lines) || !lines.every(line => typeof line === 'string')) {
			throw new FunctionPrimitiveError('dialogue: lines must be an array of text');
		}
		const position = requireStoryIndex(index, 'dialogue: index');
		return position >= 0 && position < lines.length ? lines[position] : '';
	}
}

/**
 * Choice: `0 <= selection < length(options) -> options[selection]`, otherwise `null` (not selected).
 * `Choice()`, `Evaluate(options, selection) -> json`; the selected option is detached from options.
 */
export class Choice {

	evaluate(options: unknown, selection: number): unknown {
		if (!Array.isArray(options)) {
			throw new FunctionPrimitiveError(`choice: options must be an array (got ${options === null ? 'null' : typeof options})`);
		}
		if (!isJsonValue(options)) {
			throw new FunctionPrimitiveError('choice: options must be a JSON value');
		}
		const position = requireStoryIndex(selection, 'choice: selection');
		return position >= 0 && position < options.length ? requireValueOfKind('json', options[position], 'choice: option') : null;
	}
}

/** Branch: `output = condition ? when_true : when_false`. `Branch()`, `Evaluate(condition, when_true, when_false) -> text`. */
export class Branch {

	evaluate(condition: boolean, whenTrue: string, whenFalse: string): string {
		return condition ? whenTrue : whenFalse;
	}
}

/**
 * Flag: `output = (flags has name as its own key and that value is true)`. `Flag()`, `Evaluate(flags, name) -> bool`;
 * flags must be a JSON object (null / array / others fail Evaluate); name is trimmed and an empty name fails Evaluate.
 */
export class Flag {

	evaluate(flags: unknown, name: unknown): boolean {
		if (flags === null || typeof flags !== 'object' || Array.isArray(flags) || !isJsonValue(flags)) {
			throw new FunctionPrimitiveError(`flag: flags must be a JSON object (got ${flags === null ? 'null' : Array.isArray(flags) ? 'array' : typeof flags})`);
		}
		if (typeof name !== 'string') {
			throw new FunctionPrimitiveError('flag: name must be text');
		}
		const key = name.trim();
		if (key === '') {
			throw new FunctionPrimitiveError('flag: name must not be empty');
		}
		return Object.prototype.hasOwnProperty.call(flags, key) && (flags as Record<string, unknown>)[key] === true;
	}
}

const textOutput = Object.freeze({ kind: 'text' });
const textOf = (name: string, value: string) => Object.freeze({ name, kind: 'text', default: value });

export const dialogueDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'dialogue',
	executor: 'Dialogue',
	formula: '0 <= index < length(lines) -> output = lines[index]; otherwise -> output = "" (end of dialogue)',
	signature: 'Dialogue(); Evaluate(lines, index) -> text',
	input: Object.freeze([Object.freeze({ name: 'lines', kind: 'json' })]),
	constructor: noArguments,
	parameters: Object.freeze([doubleOf('index', 0)]),
	output: textOutput,
});

export const choiceDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'choice',
	executor: 'Choice',
	formula: '0 <= selection < length(options) -> output = options[selection]; otherwise -> output = null (not selected)',
	signature: 'Choice(); Evaluate(options, selection) -> json',
	input: Object.freeze([Object.freeze({ name: 'options', kind: 'json' }), Object.freeze({ name: 'selection', kind: 'double' })]),
	constructor: noArguments,
	parameters: noArguments,
	output: Object.freeze({ kind: 'json' }),
});

export const branchDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'branch',
	executor: 'Branch',
	formula: 'output = condition ? when_true : when_false',
	signature: 'Branch(); Evaluate(condition, when_true, when_false) -> text',
	input: Object.freeze([Object.freeze({ name: 'condition', kind: 'bool' })]),
	constructor: noArguments,
	parameters: Object.freeze([textOf('when_true', ''), textOf('when_false', '')]),
	output: textOutput,
});

export const flagDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'flag',
	executor: 'Flag',
	formula: 'output = (flags has name as its own key and that value is true)',
	signature: 'Flag(); Evaluate(flags, name) -> bool',
	input: Object.freeze([Object.freeze({ name: 'flags', kind: 'json' })]),
	constructor: noArguments,
	parameters: Object.freeze([Object.freeze({ name: 'name', kind: 'text' })]),
	output: boolOutput,
});

/** Evaluates a Dialogue with the Registry-shaped arguments; an absent index takes the Code Primitive default. */
export function evaluateDialogue(values: MathArguments): string {
	return new Dialogue().evaluate(values.lines, values.index === undefined ? 0 : requireStoryIndex(values.index, 'dialogue: index'));
}

/** Evaluates a Choice with the Registry-shaped arguments. */
export function evaluateChoice(values: MathArguments): unknown {
	return new Choice().evaluate(values.options, requireStoryIndex(values.selection, 'choice: selection'));
}

/** Evaluates a Branch with the Registry-shaped arguments; absent when_true / when_false take the Code Primitive default "". */
export function evaluateBranch(values: MathArguments): string {
	return new Branch().evaluate(
		requireValueOfKind('bool', values.condition, 'branch: condition') as boolean,
		values.when_true === undefined ? '' : requireValueOfKind('text', values.when_true, 'branch: when_true') as string,
		values.when_false === undefined ? '' : requireValueOfKind('text', values.when_false, 'branch: when_false') as string,
	);
}

/** Evaluates a Flag with the Registry-shaped arguments (name has no default: an absent name fails Evaluate). */
export function evaluateFlag(values: MathArguments): boolean {
	return new Flag().evaluate(values.flags, values.name);
}

// #endregion

// #region Data Primitive (Query / Filter / Aggregate / Snapshot)

/**
 * Data Primitives (17. Data Primitive) operate on json values in Runtime Memory only (records = an array of JSON
 * objects) passed through `source: state / input / function_output`. They never access SQLite / registry.current /
 * Storage, never issue a Resolver Request / Dynamic Resolve and never read Storage per frame; Storage values reach them
 * only through Load (17. Persistence Primitive) into Runtime State. Catalog Primitive Rules (17) apply: pure Evaluate,
 * a json output is detached from its input, an invalid value fails Evaluate (frame reject).
 *
 * record comparison: scalar = text | finite number | bool | null; eq / ne = strict scalar match (same kind and value),
 * a record without the field (own key) does not match; lt / le / gt / ge hold only when both are numbers or both are
 * text (text in UTF-16 code unit order), otherwise they do not hold.
 */

type DataScalar = string | number | boolean | null;

function isDataScalar(value: unknown): value is DataScalar {
	return value === null || typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value));
}

/** records: a JSON array of JSON objects (anything else fails Evaluate). */
function requireRecords(value: unknown, where: string): readonly Readonly<Record<string, unknown>>[] {
	if (!Array.isArray(value)) {
		throw new FunctionPrimitiveError(`${where}: records must be an array of objects (got ${value === null ? 'null' : typeof value})`);
	}
	for (const [index, record] of value.entries()) {
		if (record === null || typeof record !== 'object' || Array.isArray(record)) {
			throw new FunctionPrimitiveError(`${where}: records[${index}] must be an object (got ${record === null ? 'null' : Array.isArray(record) ? 'array' : typeof record})`);
		}
	}
	if (!isJsonValue(value)) {
		throw new FunctionPrimitiveError(`${where}: records must be a JSON value`);
	}
	return value;
}

/** field: non-empty text (the record key, matched exactly). */
function requireDataField(value: unknown, where: string): string {
	if (typeof value !== 'string') {
		throw new FunctionPrimitiveError(`${where}: field must be text`);
	}
	if (value === '') {
		throw new FunctionPrimitiveError(`${where}: field must not be empty`);
	}
	return value;
}

/** value: a scalar (text | finite number | bool | null); an absent value takes the Code Primitive default null. */
function requireDataScalar(value: unknown, where: string): DataScalar {
	if (value === undefined) {
		return null;
	}
	if (!isDataScalar(value)) {
		throw new FunctionPrimitiveError(`${where}: value must be a scalar (text | finite number | bool | null)`);
	}
	return value;
}

function fieldOf(record: Readonly<Record<string, unknown>>, field: string): { readonly present: boolean; readonly value: unknown } {
	return Object.prototype.hasOwnProperty.call(record, field) ? { present: true, value: record[field] } : { present: false, value: undefined };
}

function dataEquals(record: Readonly<Record<string, unknown>>, field: string, value: DataScalar): boolean {
	const member = fieldOf(record, field);
	return member.present && isDataScalar(member.value) && member.value === value;
}

function dataCompare(op: CompareOperator, record: Readonly<Record<string, unknown>>, field: string, value: DataScalar): boolean {
	switch (op) {
		case CompareOperator.Eq: return dataEquals(record, field, value);
		case CompareOperator.Ne: return !dataEquals(record, field, value);
	}
	const member = fieldOf(record, field);
	const left = member.value;
	if (!member.present || !((typeof left === 'number' && typeof value === 'number' && Number.isFinite(left)) || (typeof left === 'string' && typeof value === 'string'))) {
		return false;
	}
	switch (op) {
		case CompareOperator.Lt: return left < value;
		case CompareOperator.Le: return left <= value;
		case CompareOperator.Gt: return left > value;
		case CompareOperator.Ge: return left >= value;
	}
}

/** Query: `output = the first record whose field eq value` (null when none). `Query()`, `Evaluate(records, field, value) -> json`. */
export class Query {

	evaluate(records: unknown, field: unknown, value: unknown): unknown {
		const rows = requireRecords(records, 'query');
		const key = requireDataField(field, 'query');
		const scalar = requireDataScalar(value, 'query');
		const found = rows.find(record => dataEquals(record, key, scalar));
		return found === undefined ? null : requireValueOfKind('json', found, 'query: record');
	}
}

/**
 * Filter: `output = the records whose field satisfies op against value` (original order, detached).
 * `Filter(op)`, `Evaluate(records, field, value) -> json`; op is one of eq | ne | lt | le | gt | ge.
 */
export class Filter {

	private readonly _op: CompareOperator;

	constructor(op: unknown) {
		if (typeof op !== 'string' || !compareOperators.includes(op)) {
			throw new FunctionPrimitiveError(`filter: op ${JSON.stringify(op) ?? String(op)} must be one of ${compareOperators.join(' | ')}`);
		}
		this._op = op as CompareOperator;
	}

	evaluate(records: unknown, field: unknown, value: unknown): unknown {
		const rows = requireRecords(records, 'filter');
		const key = requireDataField(field, 'filter');
		const scalar = requireDataScalar(value, 'filter');
		return requireValueOfKind('json', rows.filter(record => dataCompare(this._op, record, key, scalar)), 'filter: output');
	}
}

export const enum AggregateOperator {
	Count = 'count',
	Sum = 'sum',
	Min = 'min',
	Max = 'max',
	Average = 'average',
}

export const aggregateOperators: readonly string[] = Object.freeze([AggregateOperator.Count, AggregateOperator.Sum, AggregateOperator.Min, AggregateOperator.Max, AggregateOperator.Average]);

/**
 * Aggregate: count = number of records; sum = total of the field values (0 when empty); min / max / average of the
 * field values (`empty` when empty). `Aggregate(op)`, `Evaluate(records, field, empty) -> double`. For every op
 * except count the field is required and a record whose field value is not a finite number fails Evaluate.
 */
export class Aggregate {

	private readonly _op: AggregateOperator;

	constructor(op: unknown) {
		if (typeof op !== 'string' || !aggregateOperators.includes(op)) {
			throw new FunctionPrimitiveError(`aggregate: op ${JSON.stringify(op) ?? String(op)} must be one of ${aggregateOperators.join(' | ')}`);
		}
		this._op = op as AggregateOperator;
	}

	evaluate(records: unknown, field: unknown, empty: number): number {
		const rows = requireRecords(records, 'aggregate');
		if (typeof field !== 'string') {
			throw new FunctionPrimitiveError('aggregate: field must be text');
		}
		const bound = requireFiniteDouble(empty, 'aggregate: empty');
		if (this._op === AggregateOperator.Count) {
			return rows.length;
		}
		const key = requireDataField(field, `aggregate (${this._op})`);
		const values = rows.map((record, index) => {
			const member = fieldOf(record, key);
			if (!member.present || typeof member.value !== 'number' || !Number.isFinite(member.value)) {
				throw new FunctionPrimitiveError(`aggregate (${this._op}): records[${index}].${key} must be a finite number`);
			}
			return member.value;
		});
		let result: number;
		switch (this._op) {
			case AggregateOperator.Sum:
				result = values.reduce((total, value) => total + value, 0);
				break;
			case AggregateOperator.Min:
				result = values.length === 0 ? bound : Math.min(...values);
				break;
			case AggregateOperator.Max:
				result = values.length === 0 ? bound : Math.max(...values);
				break;
			case AggregateOperator.Average:
				result = values.length === 0 ? bound : values.reduce((total, value) => total + value, 0) / values.length;
				break;
		}
		if (!Number.isFinite(result)) {
			throw new FunctionPrimitiveError(`aggregate (${this._op}): result ${String(result)} is not finite`);
		}
		return result;
	}
}

/** Snapshot: `output = a detached copy of value` (fixes the value of the evaluated frame). `Snapshot()`, `Evaluate(value) -> json`. */
export class Snapshot {

	evaluate(value: unknown): unknown {
		return requireValueOfKind('json', value, 'snapshot: value');
	}
}

const jsonOutput = Object.freeze({ kind: 'json' });
const recordsInput = Object.freeze([Object.freeze({ name: 'records', kind: 'json' })]);
const dataMatchParameters = Object.freeze([Object.freeze({ name: 'field', kind: 'text' }), Object.freeze({ name: 'value', kind: 'json', default: null })]);

export const queryDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'query',
	executor: 'Query',
	formula: 'output = the first record of records whose field eq value (null when none)',
	signature: 'Query(); Evaluate(records, field, value) -> json',
	input: recordsInput,
	constructor: noArguments,
	parameters: dataMatchParameters,
	output: jsonOutput,
});

export const filterDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'filter',
	executor: 'Filter',
	formula: 'output = the records whose field satisfies op against value (original order)',
	signature: 'Filter(op); Evaluate(records, field, value) -> json',
	input: recordsInput,
	constructor: Object.freeze([Object.freeze({ name: 'op', kind: 'text', default: CompareOperator.Eq })]),
	parameters: dataMatchParameters,
	output: jsonOutput,
});

export const aggregateDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'aggregate',
	executor: 'Aggregate',
	formula: 'count = length(records); sum = total of field (0 when empty); min / max / average of field (empty when empty)',
	signature: 'Aggregate(op); Evaluate(records, field, empty) -> double',
	input: recordsInput,
	constructor: Object.freeze([Object.freeze({ name: 'op', kind: 'text', default: AggregateOperator.Count })]),
	parameters: Object.freeze([Object.freeze({ name: 'field', kind: 'text', default: '' }), doubleOf('empty', 0)]),
	output: doubleOutput,
});

export const snapshotDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'snapshot',
	executor: 'Snapshot',
	formula: 'output = a detached copy of value (fixes the value of the evaluated frame)',
	signature: 'Snapshot(); Evaluate(value) -> json',
	input: Object.freeze([Object.freeze({ name: 'value', kind: 'json' })]),
	constructor: noArguments,
	parameters: noArguments,
	output: jsonOutput,
});

/** Evaluates a Query with the Registry-shaped arguments (field has no default; an absent value takes null). */
export function evaluateQuery(values: MathArguments): unknown {
	return new Query().evaluate(values.records, values.field, values.value);
}

/** Evaluates a Filter with the Registry-shaped arguments; an absent op takes "eq" and an absent value null. */
export function evaluateFilter(values: MathArguments): unknown {
	return new Filter(values.op === undefined ? CompareOperator.Eq : values.op).evaluate(values.records, values.field, values.value);
}

/** Evaluates an Aggregate with the Registry-shaped arguments; absent op / field / empty take "count" / "" / 0. */
export function evaluateAggregate(values: MathArguments): number {
	return new Aggregate(values.op === undefined ? AggregateOperator.Count : values.op).evaluate(
		values.records,
		values.field === undefined ? '' : values.field,
		doubleOrDefault(values.empty, 0, 'aggregate: empty'),
	);
}

/** Evaluates a Snapshot with the Registry-shaped arguments. */
export function evaluateSnapshot(values: MathArguments): unknown {
	return new Snapshot().evaluate(values.value);
}

// #endregion

// #region Persistence Primitive (Save / Load)

/**
 * Save / Load never touch Storage: executing one issues a Persistence Request to the Runtime Host
 * (22. Persistence Request). Their output is the Runtime Host's Persistence Result, reflected into the
 * binding's target in the next frame (22. Persistence Result Reflection), so they have no synchronous
 * Function Output and are never a `function_output` producer.
 */
export const enum PersistenceOperation {
	Save = 'save',
	Load = 'load',
}

/** A Persistence Request as issued by the primitive (the Runtime Loop adds the `binding_uuid`). */
export interface IPersistencePrimitiveRequest {
	readonly operation: PersistenceOperation;
	/** `registry.current.key`: Application-defined current identity, trimmed. */
	readonly key: string;
	/** Save only: the JSON payload. */
	readonly data?: unknown;
}

/** `registry.current.key` of a Save / Load: text, canonical form = trimmed, empty after trim is invalid. */
export function normalizePersistenceKey(value: unknown, where: string): string {
	if (typeof value !== 'string') {
		throw new FunctionPrimitiveError(`${where}: key must be text (registry.current.key)`);
	}
	const key = value.trim();
	if (key === '') {
		throw new FunctionPrimitiveError(`${where}: key must not be empty (registry.current.key)`);
	}
	return key;
}

function isJsonValue(value: unknown): boolean {
	if (value === null || typeof value === 'string' || typeof value === 'boolean') {
		return true;
	}
	if (typeof value === 'number') {
		return Number.isFinite(value);
	}
	if (Array.isArray(value)) {
		return value.every(isJsonValue);
	}
	if (typeof value === 'object') {
		const prototype = Object.getPrototypeOf(value);
		return (prototype === Object.prototype || prototype === null) && Object.values(value as object).every(isJsonValue);
	}
	return false;
}

/** A JSON value, detached from the caller (the Persistence Request never aliases Runtime Memory). */
export function requirePersistenceJson(value: unknown, where: string): unknown {
	if (value === undefined || !isJsonValue(value)) {
		throw new FunctionPrimitiveError(`${where}: data must be a JSON value`);
	}
	return JSON.parse(JSON.stringify(value));
}

/** Save: `Save()`, `Evaluate(data, key) -> bool` (the bool is the Runtime Host's Storage commit result). */
export class Save {

	evaluate(data: unknown, key: unknown): IPersistencePrimitiveRequest {
		return Object.freeze({ operation: PersistenceOperation.Save, key: normalizePersistenceKey(key, 'save'), data: requirePersistenceJson(data, 'save') });
	}
}

/** Load: `Load()`, `Evaluate(key) -> json` (the json is the Runtime Host's `registry.current.data` of `key`). */
export class Load {

	evaluate(key: unknown): IPersistencePrimitiveRequest {
		return Object.freeze({ operation: PersistenceOperation.Load, key: normalizePersistenceKey(key, 'load') });
	}
}

export const saveDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'save',
	executor: 'Save',
	formula: 'Persistence Request { operation: save, key, data }; output = Runtime Host Storage commit result (true / false), reflected next frame',
	signature: 'Save(); Evaluate(data, key) -> bool',
	input: Object.freeze([Object.freeze({ name: 'data', kind: 'json' })]),
	constructor: Object.freeze([]),
	parameters: Object.freeze([Object.freeze({ name: 'key', kind: 'text' })]),
	output: Object.freeze({ kind: 'bool' }),
});

export const loadDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'load',
	executor: 'Load',
	formula: 'Persistence Request { operation: load, key }; output = Runtime Host registry.current data of key, reflected next frame',
	signature: 'Load(); Evaluate(key) -> json',
	input: Object.freeze([]),
	constructor: Object.freeze([]),
	parameters: Object.freeze([Object.freeze({ name: 'key', kind: 'text' })]),
	output: Object.freeze({ kind: 'json' }),
});

const persistenceOperations: ReadonlyMap<string, PersistenceOperation> = new Map([
	[saveDefinition.executor, PersistenceOperation.Save],
	[loadDefinition.executor, PersistenceOperation.Load],
]);

/** The Persistence operation of a Registry `executor`, or undefined for a primitive with a synchronous output. */
export function persistenceOperationOf(executor: string): PersistenceOperation | undefined {
	return persistenceOperations.get(executor);
}

/** Target column kind of a Save / Load binding: Save target = bool, Load target = json. */
export function persistenceTargetKind(operation: PersistenceOperation): 'bool' | 'json' {
	return operation === PersistenceOperation.Save ? 'bool' : 'json';
}

/** Evaluates a Save with the Registry-shaped arguments: the Persistence Request. */
export function evaluateSave(values: { readonly data?: unknown; readonly key?: unknown }): IPersistencePrimitiveRequest {
	return new Save().evaluate(values.data, values.key);
}

/** Evaluates a Load with the Registry-shaped arguments: the Persistence Request. */
export function evaluateLoad(values: { readonly key?: unknown }): IPersistencePrimitiveRequest {
	return new Load().evaluate(values.key);
}

// #endregion

// #region Catalog

/** Function Catalog categories and primitive names (the catalog list ends with an open `...`). */
export const functionCatalog: Readonly<Record<string, readonly string[]>> = Object.freeze({
	Math: Object.freeze(['Linear', 'Sin', 'Exp', 'Logistic', 'Noise']),
	State: Object.freeze(['Set', 'Add', 'Clamp', 'Toggle', 'Compare']),
	Input: Object.freeze(['Key', 'Axis', 'Pointer', 'Action']),
	Spatial: Object.freeze(['Move', 'Rotate', 'Scale', 'Distance']),
	Event: Object.freeze(['Trigger', 'Gate', 'Delay', 'Repeat']),
	Story: Object.freeze(['Dialogue', 'Choice', 'Branch', 'Flag']),
	Data: Object.freeze(['Query', 'Filter', 'Aggregate', 'Snapshot']),
	Persistence: Object.freeze(['Save', 'Load']),
});

/**
 * Primitives whose Function Definition Contract is specified and implemented in Code. Catalog
 * names without an entry here have no definition yet and are not completed.
 */
export const implementedFunctionPrimitives: readonly IFunctionPrimitiveDefinition[] = Object.freeze([
	linearDefinition, sinDefinition, expDefinition, logisticDefinition, noiseDefinition,
	setDefinition, addDefinition, clampDefinition, toggleDefinition, compareDefinition,
	keyDefinition, axisDefinition, pointerDefinition, actionDefinition,
	moveDefinition, rotateDefinition, scaleDefinition, distanceDefinition,
	triggerDefinition, gateDefinition, delayDefinition, repeatDefinition,
	dialogueDefinition, choiceDefinition, branchDefinition, flagDefinition,
	queryDefinition, filterDefinition, aggregateDefinition, snapshotDefinition,
	saveDefinition, loadDefinition,
]);

const implementedByExecutor: ReadonlyMap<string, IFunctionPrimitiveDefinition> = new Map(implementedFunctionPrimitives.map(definition => [definition.executor, definition]));

/** The Code Primitive selected by `executor` (Code Primitive Identity, 18. Executor Dispatch), if implemented. */
export function functionPrimitiveDefinitionOf(executor: string): IFunctionPrimitiveDefinition | undefined {
	return implementedByExecutor.get(executor);
}

/**
 * The Code Primitive `default` of a `constructor` / `parameters` element: used when the Registry entry gives no
 * default (15. Registry Conformance: absent default -> Code Primitive default).
 */
export function functionPrimitiveDefaultOf(executor: string, field: 'constructor' | 'parameters', name: string): unknown {
	return functionPrimitiveDefinitionOf(executor)?.[field].find(item => item.name === name)?.default;
}

/**
 * The text values a Code Primitive enumerates for one of its `constructor` elements (Catalog Primitive Rules: a text
 * selection value is one of the values the Primitive enumerates; any other value fails Evaluate). `undefined` when the
 * element is not an enumerated text value. The enumerations are the ones each Primitive validates against.
 */
export function functionPrimitiveConstructorValuesOf(executor: string, name: string): readonly string[] | undefined {
	return constructorEnumerations.get(executor)?.[name];
}

const constructorEnumerations: ReadonlyMap<string, Readonly<Record<string, readonly string[]>>> = new Map<string, Readonly<Record<string, readonly string[]>>>([
	[compareDefinition.executor, Object.freeze({ op: compareOperators })],
	[actionDefinition.executor, Object.freeze({ phase: actionPhases })],
	[filterDefinition.executor, Object.freeze({ op: compareOperators })],
	[aggregateDefinition.executor, Object.freeze({ op: aggregateOperators })],
]);

/**
 * The `executor` names that exist in Code, with each Code Primitive's Function Definition Contract, for
 * `function_registry` validation and Registry Conformance (15. Registry Conformance).
 */
export function createFunctionPrimitiveExecutorCatalog(): IFunctionExecutorCatalog {
	return createFunctionExecutorCatalog(implementedFunctionPrimitives);
}

// #endregion
