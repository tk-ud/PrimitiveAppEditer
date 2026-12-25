/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime Conformance Vectors (runtime.conformance-vectors)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (22. Runtime Contract, 22. Runtime Conformance)
 *  Boundary: App Editer.md (19. Source, 20. Plan / Order, 21. Merge Dispatch, 22. Persistence Result Reflection,
 *  24. Runtime State, 17. Primitive Library Conformance)
 *--------------------------------------------------------------------------------------------*/

/**
 * ```text
 * Runtime Conformance Vectors (runtimeLibrary/vectors/*.json)
 *   = Host-independent test data: Application Definition subset / Initial State / Frame Input sequence /
 *     per-frame expected Frame Result + Next State, or a Load reject / frame reject
 *   = every Runtime (Editor Runtime, generated TypeScript Runtime, generated C# Runtime) runs every case;
 *     cases are never rewritten or skipped and there are no Host-specific expectations
 * ```
 *
 * This module holds the vector format, its schema check, the required-case catalogue and the comparison rule. It does
 * not execute anything: each Runtime has its own runner (the Editor Runtime runner is test/node/runtimeConformance.test.ts).
 */

/** Vector file format version. */
export const RUNTIME_CONFORMANCE_VECTOR_VERSION = 1;

/**
 * The required cases of 22. Runtime Conformance. Every id must be covered (`covers`) by at least one case across the
 * vector files, and every `covers` entry must be one of these ids.
 */
export const runtimeConformanceRequiredCases: readonly string[] = Object.freeze([
	// Dependency order (chain / diamond / independent nodes by index).
	'order.chain', 'order.diamond', 'order.index',
	// Trigger (execution.kind) with and without key, and a frame where the trigger does not hold.
	'trigger.tick', 'trigger.input.key', 'trigger.input.any', 'trigger.event.key', 'trigger.event.any', 'trigger.not-fired',
	// The 7 sources.
	'source.constant', 'source.state', 'source.input', 'source.time', 'source.progress', 'source.event', 'source.function_output',
	// overwrite / overlay per Merge Dispatch kind.
	'merge.double.additive', 'merge.double.overwrite', 'merge.vector.additive', 'merge.quaternion.compose', 'merge.bool.overwrite', 'merge.text.overwrite', 'merge.json.overwrite', 'merge.json.overlay-reject',
	// Null Base State (21. Target Merge).
	'null-base.overwrite.double', 'null-base.overwrite.vector', 'null-base.overwrite.quaternion', 'null-base.overwrite.bool', 'null-base.overwrite.text', 'null-base.overwrite.json',
	'null-base.overwrite-overlay', 'null-base.overwrite-twice', 'null-base.overlay-reject', 'null-base.invalid-output-reject', 'null-base.no-output', 'null-base.persistence',
	// Frame rejects that leave the Runtime State unchanged.
	'reject.target-kind', 'reject.mid-plan',
	// Persistence Request and next-frame Result reflection.
	'persistence.request', 'persistence.ok', 'persistence.failed', 'persistence.not_found',
	// Load rejects.
	'load-reject.cycle', 'load-reject.unsaved-dependency', 'load-reject.persistence-producer',
]);

// #region Format

export interface IRuntimeConformanceAddress {
	readonly table_uuid: string;
	readonly row_uuid: string;
	readonly column_uuid: string;
}

/** Application Definition subset: `table_registry` (address resolution), `function_registry`, `function_binding`, `function_dependency`. */
export interface IRuntimeConformanceDefinition {
	readonly tables: readonly {
		readonly uuid: string;
		readonly name: string;
		readonly columns: readonly { readonly uuid: string; readonly index: number; readonly name: string; readonly kind: string }[];
	}[];
	readonly functions: readonly {
		readonly uuid: string;
		readonly name: string;
		readonly executor: string;
		readonly input: readonly { readonly name: string; readonly kind: string }[];
		readonly constructor: readonly { readonly name: string; readonly kind: string; readonly default?: unknown }[];
		readonly parameters: readonly { readonly name: string; readonly kind: string; readonly default?: unknown }[];
		readonly output: { readonly kind: string };
	}[];
	readonly bindings: readonly {
		readonly uuid: string;
		readonly index: number;
		readonly function: { readonly uuid: string };
		readonly constructor: Readonly<Record<string, unknown>>;
		readonly execution: { readonly kind: string };
		readonly inputs: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
		readonly parameters: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
		readonly target: { readonly address: IRuntimeConformanceAddress; readonly merge: { readonly kind: string } };
	}[];
	readonly dependencies: readonly {
		readonly uuid: string;
		readonly source_binding: { readonly uuid: string };
		readonly target_binding: { readonly uuid: string };
		readonly target_input: { readonly name: string };
	}[];
}

export interface IRuntimeConformanceEntity {
	readonly table_uuid: string;
	readonly row_uuid: string;
	/** Property values keyed by `column_uuid`. */
	readonly properties: Readonly<Record<string, unknown>>;
}

/** Frame Input `{ time, progress, input, events, persistence? }`. `time` / `progress` may be `null` to express a non-finite value. */
export interface IRuntimeConformanceFrameInput {
	readonly time: number | null;
	readonly progress: number | null;
	readonly input?: Readonly<Record<string, unknown>>;
	readonly events?: readonly unknown[];
	readonly persistence?: readonly Readonly<Record<string, unknown>>[];
}

/** A reject is compared by kind and by the binding uuids it names (sorted; empty when no binding is responsible), never by message. */
export interface IRuntimeConformanceReject {
	readonly kind: 'load' | 'frame';
	readonly bindings: readonly string[];
}

export interface IRuntimeConformanceFrameResult {
	readonly executed: readonly string[];
	/** The merged value written to each Target (order-independent). */
	readonly targets: readonly (IRuntimeConformanceAddress & { readonly value: unknown })[];
	readonly persistence: readonly Readonly<Record<string, unknown>>[];
	readonly diagnostics: readonly Readonly<Record<string, unknown>>[];
}

/** Next State: target values (all entities), `functions[binding].output` (bindings with an output), time / progress / input / events. */
export interface IRuntimeConformanceState {
	readonly time: number;
	readonly progress: number;
	readonly input: Readonly<Record<string, unknown>>;
	readonly events: readonly unknown[];
	readonly entities: readonly IRuntimeConformanceEntity[];
	readonly functions: Readonly<Record<string, unknown>>;
}

export interface IRuntimeConformanceFrame {
	readonly input: IRuntimeConformanceFrameInput;
	/** A frame reject leaves the Runtime State unchanged (the state before the frame). */
	readonly expect: { readonly result: IRuntimeConformanceFrameResult; readonly state: IRuntimeConformanceState } | { readonly reject: IRuntimeConformanceReject };
}

/** One case: either a Load reject (`load`) or a frame sequence (`frames`). */
export interface IRuntimeConformanceCase {
	readonly name: string;
	readonly covers: readonly string[];
	readonly definition: IRuntimeConformanceDefinition;
	readonly initial_state: { readonly entities: readonly IRuntimeConformanceEntity[] };
	readonly load?: { readonly reject: IRuntimeConformanceReject };
	readonly frames?: readonly IRuntimeConformanceFrame[];
}

export interface IRuntimeConformanceVectorFile {
	readonly version: number;
	readonly group: string;
	readonly cases: readonly IRuntimeConformanceCase[];
}

// #endregion

// #region Schema check

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type Check = (value: unknown, where: string, errors: string[]) => void;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isJson(value: unknown): boolean {
	if (value === null || typeof value === 'string' || typeof value === 'boolean') {
		return true;
	}
	if (typeof value === 'number') {
		return Number.isFinite(value);
	}
	if (Array.isArray(value)) {
		return value.every(isJson);
	}
	return isRecord(value) && Object.values(value).every(isJson);
}

const json: Check = (value, where, errors) => { if (!isJson(value)) { errors.push(`${where}: must be a JSON value`); } };
const text: Check = (value, where, errors) => { if (typeof value !== 'string' || value === '') { errors.push(`${where}: must be non-empty text`); } };
const uuid: Check = (value, where, errors) => { if (typeof value !== 'string' || !UUID.test(value)) { errors.push(`${where}: must be a lower-case UUID`); } };
const int: Check = (value, where, errors) => { if (typeof value !== 'number' || !Number.isSafeInteger(value)) { errors.push(`${where}: must be an int`); } };
const finiteOrNull: Check = (value, where, errors) => { if (value !== null && (typeof value !== 'number' || !Number.isFinite(value))) { errors.push(`${where}: must be a finite number or null`); } };
const finite: Check = (value, where, errors) => { if (typeof value !== 'number' || !Number.isFinite(value)) { errors.push(`${where}: must be a finite number`); } };
const oneOf = (...values: string[]): Check => (value, where, errors) => { if (typeof value !== 'string' || !values.includes(value)) { errors.push(`${where}: must be one of ${values.join(' | ')}`); } };

function list(item: Check): Check {
	return (value, where, errors) => {
		if (!Array.isArray(value)) {
			errors.push(`${where}: must be a list`);
			return;
		}
		value.forEach((element, i) => item(element, `${where}[${i}]`, errors));
	};
}

function map(item: Check): Check {
	return (value, where, errors) => {
		if (!isRecord(value)) {
			errors.push(`${where}: must be an object`);
			return;
		}
		for (const [key, element] of Object.entries(value)) {
			item(element, `${where}.${key}`, errors);
		}
	};
}

/** A strict object: every `required` member present, no member outside `required` / `optional`. */
function object(required: Record<string, Check>, optional: Record<string, Check> = {}): Check {
	return (value, where, errors) => {
		if (!isRecord(value)) {
			errors.push(`${where}: must be an object`);
			return;
		}
		for (const [key, check] of Object.entries(required)) {
			if (!Object.prototype.hasOwnProperty.call(value, key)) {
				errors.push(`${where}: missing '${key}'`);
			} else {
				check(value[key], `${where}.${key}`, errors);
			}
		}
		for (const [key, element] of Object.entries(value)) {
			if (Object.prototype.hasOwnProperty.call(required, key)) {
				continue;
			}
			if (Object.prototype.hasOwnProperty.call(optional, key)) {
				optional[key](element, `${where}.${key}`, errors);
			} else {
				errors.push(`${where}: unknown member '${key}'`);
			}
		}
	};
}

const address = object({ table_uuid: uuid, row_uuid: uuid, column_uuid: uuid });
const argument = object({ source: oneOf('constant', 'state', 'input', 'time', 'progress', 'event', 'function_output') }, { value: json, address, key: text, function_binding_uuid: uuid });
const argumentDefinition = object({ name: text, kind: text }, { default: json });
const entity = object({ table_uuid: uuid, row_uuid: uuid, properties: map(json) });
const reject = object({ kind: oneOf('load', 'frame'), bindings: list(uuid) });
const persistenceResult = object({ binding_uuid: uuid, operation: oneOf('save', 'load'), key: text, status: oneOf('ok', 'failed', 'not_found') }, { value: json });
const persistenceRequest = object({ binding_uuid: uuid, operation: oneOf('save', 'load'), key: text }, { data: json });

const definition = object({
	tables: list(object({ uuid, name: text, columns: list(object({ uuid, index: int, name: text, kind: text })) })),
	functions: list(object({ uuid, name: text, executor: text, input: list(object({ name: text, kind: text })), constructor: list(argumentDefinition), parameters: list(argumentDefinition), output: object({ kind: text }) })),
	bindings: list(object({
		uuid, index: int, function: object({ uuid }), constructor: map(json), execution: object({ kind: oneOf('tick', 'input', 'event') }),
		inputs: map(argument), parameters: map(argument), target: object({ address, merge: object({ kind: oneOf('overwrite', 'overlay') }) }),
	})),
	dependencies: list(object({ uuid, source_binding: object({ uuid }), target_binding: object({ uuid }), target_input: object({ name: text }) })),
});

const frameInput = object({ time: finiteOrNull, progress: finiteOrNull }, { input: map(json), events: list(json), persistence: list(persistenceResult) });
const frameResult = object({
	executed: list(uuid),
	targets: list(object({ table_uuid: uuid, row_uuid: uuid, column_uuid: uuid, value: json })),
	persistence: list(persistenceRequest),
	diagnostics: list(persistenceResult),
});
const nextState = object({ time: finite, progress: finite, input: map(json), events: list(json), entities: list(entity), functions: map(json) });

const frame: Check = (value, where, errors) => {
	object({ input: frameInput, expect: (expect, at, out) => {
		if (isRecord(expect) && Object.prototype.hasOwnProperty.call(expect, 'reject')) {
			object({ reject })(expect, at, out);
		} else {
			object({ result: frameResult, state: nextState })(expect, at, out);
		}
	} })(value, where, errors);
};

const conformanceCase: Check = (value, where, errors) => {
	object(
		{ name: text, covers: list(oneOf(...runtimeConformanceRequiredCases)), definition, initial_state: object({ entities: list(entity) }) },
		{ load: object({ reject }), frames: list(frame) },
	)(value, where, errors);
	if (isRecord(value)) {
		const hasLoad = value.load !== undefined;
		const hasFrames = Array.isArray(value.frames) && value.frames.length > 0;
		if (hasLoad === hasFrames) {
			errors.push(`${where}: exactly one of 'load' (a Load reject) or a non-empty 'frames' is required`);
		}
		if (isRecord(value.load) && isRecord(value.load.reject) && value.load.reject.kind !== 'load') {
			errors.push(`${where}.load.reject.kind: must be 'load'`);
		}
		for (const [i, element] of (Array.isArray(value.frames) ? value.frames : []).entries()) {
			const expect = isRecord(element) && isRecord(element.expect) ? element.expect : undefined;
			if (expect && isRecord(expect.reject) && expect.reject.kind !== 'frame') {
				errors.push(`${where}.frames[${i}].expect.reject.kind: must be 'frame'`);
			}
		}
	}
};

const vectorFile = object({ version: (value, where, errors) => { if (value !== RUNTIME_CONFORMANCE_VECTOR_VERSION) { errors.push(`${where}: must be ${RUNTIME_CONFORMANCE_VECTOR_VERSION}`); } }, group: text, cases: list(conformanceCase) });

/** Schema check of one vector file. Returns the violations (empty when the file conforms). */
export function checkRuntimeConformanceVectorFile(value: unknown, where = 'vector'): readonly string[] {
	const errors: string[] = [];
	vectorFile(value, where, errors);
	if (isRecord(value) && Array.isArray(value.cases)) {
		const names = new Set<string>();
		for (const element of value.cases) {
			if (isRecord(element) && typeof element.name === 'string') {
				if (names.has(element.name)) {
					errors.push(`${where}: duplicate case name '${element.name}'`);
				}
				names.add(element.name);
			}
		}
	}
	return Object.freeze(errors);
}

/** The required case ids not covered by any case of `files`. */
export function uncoveredRuntimeConformanceCases(files: readonly IRuntimeConformanceVectorFile[]): readonly string[] {
	const covered = new Set(files.flatMap(file => file.cases.flatMap(entry => entry.covers)));
	return Object.freeze(runtimeConformanceRequiredCases.filter(id => !covered.has(id)));
}

// #endregion

// #region Comparison

/**
 * 17. Primitive Library Conformance comparison: numbers as IEEE 754 binary64 (the vectors use only arithmetic, so they
 * are compared for equality), text by code points, JSON objects without key order, arrays in order. An object member
 * whose value is absent (`undefined`) is the same as no member.
 */
export function runtimeConformanceValueEquals(actual: unknown, expected: unknown): boolean {
	if (typeof expected === 'number') {
		return typeof actual === 'number' && actual === expected;
	}
	if (expected === null || typeof expected !== 'object') {
		return actual === expected;
	}
	if (Array.isArray(expected)) {
		return Array.isArray(actual) && actual.length === expected.length && expected.every((element, i) => runtimeConformanceValueEquals(actual[i], element));
	}
	if (typeof actual !== 'object' || actual === null || Array.isArray(actual)) {
		return false;
	}
	const actualKeys = Object.keys(actual).filter(key => (actual as Record<string, unknown>)[key] !== undefined);
	const expectedKeys = Object.keys(expected).filter(key => (expected as Record<string, unknown>)[key] !== undefined);
	return actualKeys.length === expectedKeys.length
		&& expectedKeys.every(key => Object.prototype.hasOwnProperty.call(actual, key) && runtimeConformanceValueEquals((actual as Record<string, unknown>)[key], (expected as Record<string, unknown>)[key]));
}

// #endregion
