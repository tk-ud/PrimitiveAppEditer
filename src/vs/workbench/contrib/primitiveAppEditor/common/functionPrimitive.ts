/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Function primitive contract and initial catalog (function.primitive)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (15. Function Definition Contract, 16. Linear, 17. Function Catalog,
 *  17. Math Primitive (Sin / Exp / Logistic / Noise), 17. Catalog Primitive Rules,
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
 * The `executor` names that exist in Code, with each Code Primitive's Function Definition Contract, for
 * `function_registry` validation and Registry Conformance (15. Registry Conformance).
 */
export function createFunctionPrimitiveExecutorCatalog(): IFunctionExecutorCatalog {
	return createFunctionExecutorCatalog(implementedFunctionPrimitives);
}

// #endregion
