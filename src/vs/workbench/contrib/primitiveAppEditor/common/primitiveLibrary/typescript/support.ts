/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript language support (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (15. Function Definition Contract, 15. Kind Variable,
 *  17. Catalog Primitive Rules, 17. Primitive Library, 22. Persistence Request)
 *  Self-contained: no import at all (no Editor module, Node built-in, npm package, Node-only global or DOM API), so the
 *  TypeScript implementation is imported by the Editor Preview (common layer) and integrated as source into a Web Frontend.
 *--------------------------------------------------------------------------------------------*/

// #region Contract types

/** One `input` / `constructor` / `parameters` element of a Function Definition Contract. `default` absent = no default. */
export interface IPrimitiveValue {
	readonly name: string;
	readonly kind: string;
	readonly default?: unknown;
}

/** `output` of a Function Definition Contract. */
export interface IPrimitiveOutput {
	readonly kind: string;
}

/**
 * One Function Definition Contract record of a Code Primitive (15): name, executor, formula, signature, input,
 * constructor, parameters, output and Kind Variables. It equals the language-independent contract (contract.ts).
 */
export interface IFunctionPrimitiveDefinition {
	readonly name: string;
	/** Registry `executor`: the Code Primitive Identity. */
	readonly executor: string;
	readonly formula: string;
	readonly signature: string;
	readonly input: readonly IPrimitiveValue[];
	readonly constructor: readonly IPrimitiveValue[];
	readonly parameters: readonly IPrimitiveValue[];
	readonly output: IPrimitiveOutput;
	/** Kind Variables (15. Kind Variable): placeholder kind -> allowed concrete kinds. */
	readonly kindVariables?: Readonly<Record<string, readonly string[]>>;
}

/** Registry-shaped arguments (constructor / input / parameters values keyed by their names; absent key = default). */
export type PrimitiveArguments = Readonly<Record<string, unknown>>;

/** Resolved Kind Variables of a Function Instance (Kind Variable name -> concrete kind, 15. Kind Variable). */
export type FunctionKindBindings = Readonly<Record<string, string>>;

/** A Code Primitive as the Dispatcher calls it: its definition and Evaluate over Registry-shaped arguments. */
export interface IPrimitiveImplementation {
	readonly definition: IFunctionPrimitiveDefinition;
	evaluate(args: PrimitiveArguments, kinds: FunctionKindBindings): unknown;
}

export class FunctionPrimitiveError extends Error {
	constructor(message: string) {
		super(`Primitive App Editor function primitive: ${message}`);
		this.name = 'FunctionPrimitiveError';
	}
}

// #endregion

// #region Value validation (17. Catalog Primitive Rules)

/** `double` input / parameter value: a finite number. */
export function requireFiniteDouble(value: unknown, where: string): number {
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		throw new FunctionPrimitiveError(`${where} must be a finite double (got ${typeof value === 'number' ? String(value) : typeof value})`);
	}
	return value;
}

/** An absent (`undefined`) `parameters` / `constructor` value takes the Code Primitive default (15. Registry Conformance). */
export function doubleOrDefault(value: unknown, fallback: number, where: string): number {
	return value === undefined ? fallback : requireFiniteDouble(value, where);
}

/** Non-finite result (overflow / NaN) -> Evaluate fails. */
export function requireFiniteResult(y: number, where: string): number {
	if (!Number.isFinite(y)) {
		throw new FunctionPrimitiveError(`${where}: result ${String(y)} is not a finite double`);
	}
	return y;
}

/** A JSON value: null / text / bool / finite number / array / plain object of JSON values. */
export function isJsonValue(value: unknown): boolean {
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

export function freezeDetachedJson(value: unknown): unknown {
	if (Array.isArray(value)) {
		return Object.freeze(value.map(freezeDetachedJson));
	}
	if (value !== null && typeof value === 'object') {
		return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, member]) => [key, freezeDetachedJson(member)])));
	}
	return value;
}

export function isFiniteNumberArray(value: unknown): value is readonly number[] {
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

// #endregion

// #region Shared operators and normalizations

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

/** `vector` input / parameter value: a non-empty array of finite numbers (detached, frozen). */
export function requireVector(value: unknown, where: string): readonly number[] {
	return requireValueOfKind('vector', value, where) as readonly number[];
}

export function requireSameDimension(a: readonly number[], b: readonly number[], where: string): void {
	if (a.length !== b.length) {
		throw new FunctionPrimitiveError(`${where}: element count mismatch (${a.length} and ${b.length})`);
	}
}

export function requireFiniteVector(components: readonly number[], where: string): readonly number[] {
	for (const component of components) {
		requireFiniteResult(component, where);
	}
	return Object.freeze(components);
}

/** index (Story): an integer-valued finite number. */
export function requireStoryIndex(value: unknown, where: string): number {
	const index = requireFiniteDouble(value, where);
	if (!Number.isInteger(index)) {
		throw new FunctionPrimitiveError(`${where} ${String(index)} must be an integer`);
	}
	return index;
}

// #endregion

// #region Data record helpers (17. Data Primitive)

/**
 * record comparison: scalar = text | finite number | bool | null; eq / ne = strict scalar match (same kind and value),
 * a record without the field (own key) does not match; lt / le / gt / ge hold only when both are numbers or both are
 * text (text as a Unicode code point sequence, ordered by code point, locale independent: 17. Primitive Library
 * Conformance), otherwise they do not hold.
 */
export type DataScalar = string | number | boolean | null;

export function isDataScalar(value: unknown): value is DataScalar {
	return value === null || typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value));
}

/** records: a JSON array of JSON objects (anything else fails Evaluate). */
export function requireRecords(value: unknown, where: string): readonly Readonly<Record<string, unknown>>[] {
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
export function requireDataField(value: unknown, where: string): string {
	if (typeof value !== 'string') {
		throw new FunctionPrimitiveError(`${where}: field must be text`);
	}
	if (value === '') {
		throw new FunctionPrimitiveError(`${where}: field must not be empty`);
	}
	return value;
}

/** value: a scalar (text | finite number | bool | null); an absent value takes the Code Primitive default null. */
export function requireDataScalar(value: unknown, where: string): DataScalar {
	if (value === undefined) {
		return null;
	}
	if (!isDataScalar(value)) {
		throw new FunctionPrimitiveError(`${where}: value must be a scalar (text | finite number | bool | null)`);
	}
	return value;
}

export function fieldOf(record: Readonly<Record<string, unknown>>, field: string): { readonly present: boolean; readonly value: unknown } {
	return Object.prototype.hasOwnProperty.call(record, field) ? { present: true, value: record[field] } : { present: false, value: undefined };
}

export function dataEquals(record: Readonly<Record<string, unknown>>, field: string, value: DataScalar): boolean {
	const member = fieldOf(record, field);
	return member.present && isDataScalar(member.value) && member.value === value;
}

export function dataCompare(op: CompareOperator, record: Readonly<Record<string, unknown>>, field: string, value: DataScalar): boolean {
	switch (op) {
		case CompareOperator.Eq: return dataEquals(record, field, value);
		case CompareOperator.Ne: return !dataEquals(record, field, value);
	}
	const member = fieldOf(record, field);
	const left = member.value;
	if (!member.present || !((typeof left === 'number' && typeof value === 'number' && Number.isFinite(left)) || (typeof left === 'string' && typeof value === 'string'))) {
		return false;
	}
	const order = typeof left === 'number' ? (left < (value as number) ? -1 : left > (value as number) ? 1 : 0) : compareTextCodePoints(left as string, value as string);
	switch (op) {
		case CompareOperator.Lt: return order < 0;
		case CompareOperator.Le: return order <= 0;
		case CompareOperator.Gt: return order > 0;
		case CompareOperator.Ge: return order >= 0;
	}
}

/**
 * The Library's text order (17. Primitive Library Conformance text rule, 17. Data Primitive record comparison):
 * this function implements code point order. Both texts are read as Unicode code point sequences and compared code
 * point by code point (locale independent); on an equal prefix the text with fewer code points sorts first.
 *
 * The JavaScript string relational operators (<, >) are NOT this order: they compare UTF-16 code units. The two
 * orders differ only when a code point outside the BMP (U+10000 and above, a surrogate pair) is compared with a code
 * point in U+E000-U+FFFF, e.g. U+FF5E vs U+1F600:
 *   compareTextCodePoints: U+FF5E < U+1F600 (the Library's order)
 *   operators (<, >):      U+1F600 < U+FF5E (code unit 0xD83D < 0xFF5E; not used by the Library)
 * Returns a negative number, 0 or a positive number.
 */
export function compareTextCodePoints(left: string, right: string): number {
	let i = 0;
	let j = 0;
	while (i < left.length && j < right.length) {
		const a = left.codePointAt(i)!;
		const b = right.codePointAt(j)!;
		if (a !== b) {
			return a < b ? -1 : 1;
		}
		i += a > 0xFFFF ? 2 : 1;
		j += b > 0xFFFF ? 2 : 1;
	}
	return (i < left.length ? 1 : 0) - (j < right.length ? 1 : 0);
}

// #endregion

// #region Persistence Request (22. Persistence Request)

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

/** A JSON value, detached from the caller (the Persistence Request never aliases Runtime Memory). */
export function requirePersistenceJson(value: unknown, where: string): unknown {
	if (value === undefined || !isJsonValue(value)) {
		throw new FunctionPrimitiveError(`${where}: data must be a JSON value`);
	}
	return JSON.parse(JSON.stringify(value));
}

// #endregion

// #region Contract element builders

export const noArguments: readonly IPrimitiveValue[] = Object.freeze([]);
export const doubleOf = (name: string, value: number): IPrimitiveValue => Object.freeze({ name, kind: 'double', default: value });
export const textOf = (name: string, value: string): IPrimitiveValue => Object.freeze({ name, kind: 'text', default: value });
export const vectorOf = (name: string): IPrimitiveValue => Object.freeze({ name, kind: 'vector' });
export const xInput: readonly IPrimitiveValue[] = Object.freeze([Object.freeze({ name: 'x', kind: 'double' })]);
export const timeInput: readonly IPrimitiveValue[] = Object.freeze([Object.freeze({ name: 'time', kind: 'double' })]);
export const jsonValueInput: IPrimitiveValue = Object.freeze({ name: 'value', kind: 'json' });
export const recordsInput: readonly IPrimitiveValue[] = Object.freeze([Object.freeze({ name: 'records', kind: 'json' })]);
export const dataMatchParameters: readonly IPrimitiveValue[] = Object.freeze([Object.freeze({ name: 'field', kind: 'text' }), Object.freeze({ name: 'value', kind: 'json', default: null })]);
export const doubleOutput: IPrimitiveOutput = Object.freeze({ kind: 'double' });
export const boolOutput: IPrimitiveOutput = Object.freeze({ kind: 'bool' });
export const textOutput: IPrimitiveOutput = Object.freeze({ kind: 'text' });
export const jsonOutput: IPrimitiveOutput = Object.freeze({ kind: 'json' });
export const vectorOutput: IPrimitiveOutput = Object.freeze({ kind: 'vector' });

// #endregion
