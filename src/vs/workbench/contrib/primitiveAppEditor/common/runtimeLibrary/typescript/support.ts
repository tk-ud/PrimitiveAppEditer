/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime Library, TypeScript: shared support (runtime.library-typescript)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (22. Runtime Contract, 31. Generated Function Runtime)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

/** The two kinds of reject of the Runtime Contract: a Load reject (the Runtime does not start) or a frame reject. */
export type RuntimeRejectKind = 'load' | 'frame';

/**
 * A reject of the Runtime Library. `bindings` names the `function_binding.uuid`s the reject is attributed to (every
 * binding of a cycle, otherwise the one binding a rule names; empty when no binding is responsible). Conformance compares
 * `kind` and `bindings` only, never the message wording (22. Runtime Conformance).
 */
export class RuntimeLibraryError extends Error {
	readonly kind: RuntimeRejectKind;
	readonly bindings: readonly string[];

	constructor(kind: RuntimeRejectKind, message: string, bindings: readonly string[] = []) {
		super(`Primitive App Editor runtime library: ${kind} reject: ${message}`);
		this.name = 'RuntimeLibraryError';
		this.kind = kind;
		this.bindings = Object.freeze([...bindings].sort());
	}
}

export function loadReject(message: string, bindings: readonly string[] = []): RuntimeLibraryError {
	return new RuntimeLibraryError('load', message, bindings);
}

export function frameReject(message: string, bindings: readonly string[] = []): RuntimeLibraryError {
	return new RuntimeLibraryError('frame', message, bindings);
}

/** The message of any thrown value. */
export function messageOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A Machine Identity (UUID, compared case-insensitively). */
export function isUuid(value: unknown): value is string {
	return typeof value === 'string' && UUID.test(value);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function hasOwn(value: object, key: string): boolean {
	return Object.prototype.hasOwnProperty.call(value, key);
}

export function isFiniteNumber(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value);
}

export function isFiniteNumberArray(value: unknown): value is readonly number[] {
	return Array.isArray(value) && value.every(isFiniteNumber);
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

/**
 * A detached copy of a value held in Runtime State: arrays and plain objects are copied recursively, everything else is
 * kept as is. A reader of the state never aliases Runtime Memory.
 */
export function detach<T>(value: T): T {
	if (Array.isArray(value)) {
		return value.map(detach) as unknown as T;
	}
	if (typeof value === 'object' && value !== null) {
		const prototype = Object.getPrototypeOf(value);
		if (prototype === Object.prototype || prototype === null) {
			const copy: Record<string, unknown> = {};
			for (const [key, member] of Object.entries(value as Record<string, unknown>)) {
				copy[key] = detach(member);
			}
			return copy as T;
		}
	}
	return value;
}

/** Ordinal text order (code units), as the Editor Runtime orders UUIDs. */
export function compareText(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}
