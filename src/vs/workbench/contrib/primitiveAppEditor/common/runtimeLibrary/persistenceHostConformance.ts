/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Persistence Host Conformance Vectors (runtime.persistence-host-conformance)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Persistence Host: Storage Operation, Persistence Scope,
 *  Verification: Persistence Host Conformance Vectors)
 *  Boundary: App Editer.md (22. Persistence Request, 22. Persistence Result Reflection, 32. Runtime Save Data,
 *  32. Save Identity, 32. Transaction / Integrity)
 *--------------------------------------------------------------------------------------------*/

import { runtimeConformanceValueEquals } from './runtimeConformance.js';

/**
 * ```text
 * Persistence Host Conformance Vectors (runtimeLibrary/persistence-vectors/*.json)
 *   = Host-independent test data: initial Save Data Storage (registry.current / logs.savedata rows), Persistence Scope,
 *     Persistence Request batches (one committed frame each) with the expected Persistence Results, and the expected
 *     Storage state after the last batch (current uuid / key / data / saveId -> Save Event, Save Event count)
 *   = every Persistence Host (Editor Host on project.sqlite, C# Host on PostgreSQL, Frontend Host through the generated
 *     API endpoint) runs every case; cases are never rewritten or skipped and there are no Host-specific expectations
 * ```
 *
 * Identities a Host generates (a new `registry.current.uuid`, a new Save Identity) are not predictable, so the expected
 * Storage state names them by label: `{ "new": "<label>" }` is an identity that was not in the initial Storage, the same
 * label is the same identity and different labels are different identities. A literal UUID is an initial identity that
 * must be kept. This module holds the vector format, its schema check, the required-case catalogue and the Storage
 * comparison. It executes nothing: each Host has its own runner (the Editor Host runner is
 * test/node/persistenceHostConformance.test.ts).
 */

/** Vector file format version. */
export const PERSISTENCE_HOST_CONFORMANCE_VECTOR_VERSION = 1;

/**
 * The required cases of 31. Persistence Host Verification. Every id must be covered (`covers`) by at least one case across the
 * vector files, and every `covers` entry must be one of these ids.
 */
export const persistenceHostConformanceRequiredCases: readonly string[] = Object.freeze([
	// Save: a new key, the same key (uuid kept, new saveId), different keys.
	'save.new-key', 'save.same-key-update', 'save.different-keys',
	// Load: ok (value = data) / not_found (no row).
	'load.ok', 'load.not_found',
	// A failed Save is rolled back: no Save Event, no current change.
	'save.failed-rollback',
	// Request Order: Requests one by one; repeated Saves of one key -> the later Request is the final value.
	'order.request-order', 'order.repeated-save',
	// Persistence Scope: application stores the Binding's key; named stores scope + '/' + key; named without a valid scope is refused.
	'scope.application', 'scope.named-key', 'scope.named-refused',
]);

// #region Format

/** A Host-generated identity: not in the initial Storage; same label = same identity, different labels = different identities. */
export interface IPersistenceHostConformanceNewIdentity {
	readonly new: string;
}

export type PersistenceHostConformanceIdentity = string | IPersistenceHostConformanceNewIdentity;

export interface IPersistenceHostConformanceSaveEvent {
	readonly uuid: string;
	readonly timestamptz: string;
}

export interface IPersistenceHostConformanceCurrent {
	readonly uuid: string;
	readonly saveId: string;
	readonly key: string;
	readonly data: unknown;
}

export interface IPersistenceHostConformanceExpectedCurrent {
	readonly uuid: PersistenceHostConformanceIdentity;
	readonly saveId: PersistenceHostConformanceIdentity;
	readonly key: string;
	readonly data: unknown;
}

/** `{ mode: 'application' }`, or `{ mode: 'named', scope }` where `scope` is what the Application's provider returned (null = none). */
export type IPersistenceHostConformanceScope =
	| { readonly mode: 'application' }
	| { readonly mode: 'named'; readonly scope: string | null };

/** A Persistence Request of a frame. A `save` without `data` is a Request whose Storage Operation fails (no JSON value to store). */
export interface IPersistenceHostConformanceRequest {
	readonly binding_uuid: string;
	readonly operation: 'save' | 'load';
	readonly key: string;
	readonly data?: unknown;
}

export interface IPersistenceHostConformanceResult {
	readonly binding_uuid: string;
	readonly operation: 'save' | 'load';
	readonly key: string;
	readonly status: 'ok' | 'failed' | 'not_found';
	readonly value?: unknown;
}

/** The Persistence Requests of one committed frame, processed in Request Order, and their expected Results (Request order). */
export interface IPersistenceHostConformanceBatch {
	readonly requests: readonly IPersistenceHostConformanceRequest[];
	readonly results: readonly IPersistenceHostConformanceResult[];
}

export interface IPersistenceHostConformanceStorage {
	readonly savedata: readonly IPersistenceHostConformanceSaveEvent[];
	readonly current: readonly IPersistenceHostConformanceCurrent[];
}

export interface IPersistenceHostConformanceCase {
	readonly name: string;
	readonly covers: readonly string[];
	readonly scope: IPersistenceHostConformanceScope;
	readonly initial: IPersistenceHostConformanceStorage;
	readonly batches: readonly IPersistenceHostConformanceBatch[];
	/** The Storage after the last batch: every `registry.current` row (by key, order-independent) and the Save Event count. */
	readonly expect: {
		readonly save_events: number;
		readonly current: readonly IPersistenceHostConformanceExpectedCurrent[];
	};
}

export interface IPersistenceHostConformanceVectorFile {
	readonly version: number;
	readonly group: string;
	readonly cases: readonly IPersistenceHostConformanceCase[];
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

const has = (value: Record<string, unknown>, key: string) => Object.prototype.hasOwnProperty.call(value, key);
const json: Check = (value, where, errors) => { if (!isJson(value)) { errors.push(`${where}: must be a JSON value`); } };
const text: Check = (value, where, errors) => { if (typeof value !== 'string' || value === '') { errors.push(`${where}: must be non-empty text`); } };
const uuid: Check = (value, where, errors) => { if (typeof value !== 'string' || !UUID.test(value)) { errors.push(`${where}: must be a lower-case UUID`); } };
const count: Check = (value, where, errors) => { if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) { errors.push(`${where}: must be a non-negative int`); } };
const timestamp: Check = (value, where, errors) => { if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) { errors.push(`${where}: must be an ISO 8601 timestamp`); } };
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

/** A strict object: every `required` member present, no member outside `required` / `optional`. */
function object(required: Record<string, Check>, optional: Record<string, Check> = {}): Check {
	return (value, where, errors) => {
		if (!isRecord(value)) {
			errors.push(`${where}: must be an object`);
			return;
		}
		for (const [key, check] of Object.entries(required)) {
			if (!has(value, key)) {
				errors.push(`${where}: missing '${key}'`);
			} else {
				check(value[key], `${where}.${key}`, errors);
			}
		}
		for (const [key, element] of Object.entries(value)) {
			if (has(required, key)) {
				continue;
			}
			if (has(optional, key)) {
				optional[key](element, `${where}.${key}`, errors);
			} else {
				errors.push(`${where}: unknown member '${key}'`);
			}
		}
	};
}

const identity: Check = (value, where, errors) => {
	if (isRecord(value)) {
		object({ new: text })(value, where, errors);
	} else {
		uuid(value, where, errors);
	}
};

const scope: Check = (value, where, errors) => {
	if (isRecord(value) && value.mode === 'named') {
		object({ mode: oneOf('named'), scope: (s, at, out) => { if (s !== null && typeof s !== 'string') { out.push(`${at}: must be text or null`); } } })(value, where, errors);
	} else {
		object({ mode: oneOf('application', 'named') })(value, where, errors);
	}
};

const request: Check = (value, where, errors) => {
	object({ binding_uuid: uuid, operation: oneOf('save', 'load'), key: text }, { data: json })(value, where, errors);
	if (isRecord(value) && value.operation === 'load' && has(value, 'data')) {
		errors.push(`${where}: a load Request has no 'data'`);
	}
};

const result: Check = (value, where, errors) => {
	object({ binding_uuid: uuid, operation: oneOf('save', 'load'), key: text, status: oneOf('ok', 'failed', 'not_found') }, { value: json })(value, where, errors);
	if (isRecord(value) && has(value, 'value') && !(value.operation === 'load' && value.status === 'ok')) {
		errors.push(`${where}: only a load ok Result has a 'value'`);
	}
	if (isRecord(value) && value.operation === 'save' && value.status === 'not_found') {
		errors.push(`${where}: a save Result is ok | failed`);
	}
};

const batch: Check = (value, where, errors) => {
	object({ requests: list(request), results: list(result) })(value, where, errors);
	if (isRecord(value) && Array.isArray(value.requests) && Array.isArray(value.results)) {
		if (value.requests.length !== value.results.length) {
			errors.push(`${where}: one Result per Request is required`);
		}
		// A Host that validates the whole batch first (the generated API endpoint) fails every Request of a batch with a
		// failing Save, so a Save without data is kept alone in its batch: the expectation is the same on every Host.
		if (value.requests.length > 1 && value.requests.some(req => isRecord(req) && req.operation === 'save' && !has(req, 'data'))) {
			errors.push(`${where}: a save Request without 'data' must be the only Request of its batch`);
		}
		value.requests.forEach((req, i) => {
			const res = (value.results as unknown[])[i];
			if (isRecord(req) && isRecord(res) && (req.binding_uuid !== res.binding_uuid || req.operation !== res.operation || req.key !== res.key)) {
				errors.push(`${where}.results[${i}]: must name the binding_uuid / operation / key of requests[${i}]`);
			}
		});
	}
};

const storage = object({
	savedata: list(object({ uuid, timestamptz: timestamp })),
	current: list(object({ uuid, saveId: uuid, key: text, data: json })),
});

const conformanceCase: Check = (value, where, errors) => {
	object({
		name: text,
		covers: list(oneOf(...persistenceHostConformanceRequiredCases)),
		scope,
		initial: storage,
		batches: list(batch),
		expect: object({ save_events: count, current: list(object({ uuid: identity, saveId: identity, key: text, data: json })) }),
	})(value, where, errors);
	if (!isRecord(value)) {
		return;
	}
	if (!Array.isArray(value.batches) || value.batches.length === 0) {
		errors.push(`${where}.batches: must not be empty`);
	}
	const initial = isRecord(value.initial) ? value.initial : {};
	const events = new Set((Array.isArray(initial.savedata) ? initial.savedata : []).filter(isRecord).map(event => event.uuid));
	const keys = new Set<unknown>();
	for (const [i, row] of (Array.isArray(initial.current) ? initial.current : []).entries()) {
		if (isRecord(row)) {
			if (!events.has(row.saveId)) {
				errors.push(`${where}.initial.current[${i}].saveId: must reference an initial Save Event`);
			}
			if (keys.has(row.key)) {
				errors.push(`${where}.initial.current[${i}].key: duplicate key (UNIQUE key)`);
			}
			keys.add(row.key);
		}
	}
	const expected = isRecord(value.expect) && Array.isArray(value.expect.current) ? value.expect.current : [];
	const expectedKeys = new Set<unknown>();
	for (const [i, row] of expected.entries()) {
		if (isRecord(row)) {
			if (expectedKeys.has(row.key)) {
				errors.push(`${where}.expect.current[${i}].key: duplicate key (UNIQUE key)`);
			}
			expectedKeys.add(row.key);
		}
	}
};

const vectorFile = object({
	version: (value, where, errors) => { if (value !== PERSISTENCE_HOST_CONFORMANCE_VECTOR_VERSION) { errors.push(`${where}: must be ${PERSISTENCE_HOST_CONFORMANCE_VECTOR_VERSION}`); } },
	group: text,
	cases: list(conformanceCase),
});

/** Schema check of one Persistence Host vector file. Returns the violations (empty when the file conforms). */
export function checkPersistenceHostConformanceVectorFile(value: unknown, where = 'vector'): readonly string[] {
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
export function uncoveredPersistenceHostConformanceCases(files: readonly IPersistenceHostConformanceVectorFile[]): readonly string[] {
	const covered = new Set(files.flatMap(file => file.cases.flatMap(entry => entry.covers)));
	return Object.freeze(persistenceHostConformanceRequiredCases.filter(id => !covered.has(id)));
}

// #endregion

// #region Comparison

/** Persistence Results in Request order, compared by the 22. Runtime Conformance value rule. */
export function comparePersistenceHostConformanceResults(actual: readonly unknown[], expected: readonly IPersistenceHostConformanceResult[]): readonly string[] {
	const errors: string[] = [];
	if (actual.length !== expected.length) {
		errors.push(`expected ${expected.length} Persistence Results, got ${actual.length}`);
	}
	expected.forEach((result, i) => {
		if (!runtimeConformanceValueEquals(actual[i], result)) {
			errors.push(`Persistence Result [${i}]: expected ${JSON.stringify(result)}, got ${JSON.stringify(actual[i])}`);
		}
	});
	return Object.freeze(errors);
}

/**
 * The Storage after the last batch against the expectation: the Save Event count, every `registry.current` row by key
 * (data by the value rule), literal identities kept, `{ new }` identities fresh and consistent per label, and every
 * `saveId` referencing a Save Event of `logs.savedata`.
 */
export function comparePersistenceHostConformanceStorage(
	actual: IPersistenceHostConformanceStorage,
	initial: IPersistenceHostConformanceStorage,
	expect: IPersistenceHostConformanceCase['expect'],
): readonly string[] {
	const errors: string[] = [];
	if (actual.savedata.length !== expect.save_events) {
		errors.push(`expected ${expect.save_events} Save Events, got ${actual.savedata.length}`);
	}
	const events = new Set(actual.savedata.map(event => event.uuid));
	for (const event of initial.savedata) {
		if (!events.has(event.uuid)) {
			errors.push(`initial Save Event '${event.uuid}' was removed`);
		}
	}
	for (const row of actual.current) {
		if (!events.has(row.saveId)) {
			errors.push(`registry.current '${row.key}' saveId '${row.saveId}' does not reference a logs.savedata Save Event`);
		}
	}
	const actualKeys = actual.current.map(row => row.key).sort();
	const expectedKeys = expect.current.map(row => row.key).sort();
	if (!runtimeConformanceValueEquals(actualKeys, expectedKeys)) {
		errors.push(`expected registry.current keys ${JSON.stringify(expectedKeys)}, got ${JSON.stringify(actualKeys)}`);
	}
	const initialIdentities = {
		uuid: new Set(initial.current.map(row => row.uuid)),
		saveId: new Set(initial.savedata.map(event => event.uuid)),
	};
	const labels = { uuid: new Map<string, string>(), saveId: new Map<string, string>() };
	for (const row of expect.current) {
		const found = actual.current.find(candidate => candidate.key === row.key);
		if (!found) {
			continue;
		}
		if (!runtimeConformanceValueEquals(found.data, row.data)) {
			errors.push(`registry.current '${row.key}' data: expected ${JSON.stringify(row.data)}, got ${JSON.stringify(found.data)}`);
		}
		for (const member of ['uuid', 'saveId'] as const) {
			const expected = row[member];
			const value = found[member];
			if (typeof expected === 'string') {
				if (value !== expected) {
					errors.push(`registry.current '${row.key}' ${member}: expected '${expected}', got '${value}'`);
				}
				continue;
			}
			if (initialIdentities[member].has(value)) {
				errors.push(`registry.current '${row.key}' ${member}: expected a new identity '${expected.new}', got the initial '${value}'`);
			}
			const bound = labels[member].get(expected.new);
			if (bound === undefined) {
				for (const [label, other] of labels[member]) {
					if (other === value) {
						errors.push(`registry.current '${row.key}' ${member}: labels '${label}' and '${expected.new}' resolved to the same identity '${value}'`);
					}
				}
				labels[member].set(expected.new, value);
			} else if (bound !== value) {
				errors.push(`registry.current '${row.key}' ${member}: label '${expected.new}' resolved to '${bound}' and '${value}'`);
			}
		}
	}
	return Object.freeze(errors);
}

// #endregion
