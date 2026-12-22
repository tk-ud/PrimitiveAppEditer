/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Storage Conformance Vectors, format check (library.host-storage-contract)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (5.1 Storage Conformance Vectors)
 *  Boundary: App Editer.md (31. Persistence Host: Storage Operation, 32. Runtime Save Data)
 *--------------------------------------------------------------------------------------------*/

import { storedKeyLength } from './contract.js';

/**
 * ```text
 * Storage Conformance Vectors (storageLibrary/vectors/*.json)
 *   = Host-independent test data: initial Storage, a series of storage-contract operations with their expected results, and
 *     the expected Storage state after the last one, in the logical model (registry.current / logs.savedata / table rows)
 *   = every Storage adapter runs every case through the Storage Port; cases are never rewritten or skipped and there are
 *     no Storage-specific expectations
 * ```
 *
 * A Storage generates new identities, so `expect.current` names them by label: `{ "new": "<label>" }` is an identity that was
 * not in the initial Storage; one label is one identity and different labels are different identities. A literal UUID is an
 * initial identity that must be kept. `state.initial_read` changes nothing: `initial.tables` is also the expected state.
 *
 * This module checks the format and the coverage. It executes nothing: the runners are under
 * tools/primitive-app-editor/storage-library-conformance.
 */

export const STORAGE_CONFORMANCE_VECTOR_VERSION = 1;

/** The cases 5.1 requires: each must be covered by at least one vector case, and `covers` names nothing else. */
export const storageConformanceRequiredCases: readonly string[] = Object.freeze([
	'save.new-key', 'save.same-key-update', 'save.different-keys', 'save.repeated-final-value', 'save.failed-no-save-event',
	'load.ok', 'load.not_found',
	'value.object', 'value.array', 'value.scalar', 'value.number-boundary', 'value.unicode',
	'key.length-boundary', 'key.opaque', 'key.scope-separation',
	'initial_read.ok', 'initial_read.not_found',
]);

// #region Format

export type StorageConformanceIdentity = string | { readonly new: string };

export interface IStorageConformanceAddress {
	readonly table: string;
	readonly row: string;
	readonly column: string;
}

/** An Application Table by Machine Identity. `name` / `kind` are for an adapter whose runner has to create a physical table. */
export interface IStorageConformanceTable {
	readonly uuid: string;
	readonly name: string;
	readonly columns: readonly { readonly uuid: string; readonly name: string; readonly kind: string }[];
	/** `values` = column Machine Identity -> value, for every column. */
	readonly rows: readonly { readonly uuid: string; readonly values: Readonly<Record<string, unknown>> }[];
}

export type StorageConformanceStep =
	| { readonly operation: 'savedata.save'; readonly stored_key: string; readonly data: unknown; readonly status: 'ok' | 'failed' }
	| { readonly operation: 'savedata.load'; readonly stored_key: string; readonly status: 'ok' | 'not_found' | 'failed'; readonly value?: unknown }
	| {
		readonly operation: 'state.initial_read';
		readonly addresses: readonly IStorageConformanceAddress[];
		readonly status: 'ok' | 'not_found';
		/** ok: one value per address, in address order. */
		readonly values?: readonly unknown[];
		/** not_found: the addresses that do not exist, order-independent. */
		readonly missing?: readonly IStorageConformanceAddress[];
	};

export interface IStorageConformanceCase {
	readonly name: string;
	readonly covers: readonly string[];
	readonly initial: {
		readonly savedata: readonly { readonly uuid: string; readonly timestamptz: string }[];
		readonly current: readonly { readonly uuid: string; readonly saveId: string; readonly key: string; readonly data: unknown }[];
		readonly tables: readonly IStorageConformanceTable[];
	};
	readonly steps: readonly StorageConformanceStep[];
	readonly expect: {
		readonly save_events: number;
		readonly current: readonly { readonly uuid: StorageConformanceIdentity; readonly saveId: StorageConformanceIdentity; readonly key: string; readonly data: unknown }[];
	};
}

export interface IStorageConformanceVectorFile {
	readonly version: number;
	readonly group: string;
	readonly cases: readonly IStorageConformanceCase[];
}

// #endregion

// #region Check

type Check = (value: unknown, where: string, errors: string[]) => void;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isJson(value: unknown): boolean {
	return value === null || typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))
		|| (Array.isArray(value) ? value.every(isJson) : isRecord(value) && Object.values(value).every(isJson));
}

/** The stored key range of storage-contract, by code points. */
export function isStoredKey(key: string): boolean {
	const length = [...key].length;
	return length >= storedKeyLength.min && length <= storedKeyLength.max && !/\p{Surrogate}/u.test(key);
}

const when = (accepts: (value: unknown) => boolean, expected: string): Check => (value, where, errors) => {
	if (!accepts(value)) {
		errors.push(`${where}: must be ${expected}`);
	}
};
const json = when(isJson, 'a JSON value');
const anyText = when(value => typeof value === 'string', 'text');
const text = when(value => typeof value === 'string' && value !== '', 'non-empty text');
const uuid = when(value => typeof value === 'string' && UUID.test(value), 'a lower-case UUID');
const count = when(value => Number.isSafeInteger(value) && (value as number) >= 0, 'a non-negative int');
const timestamp = when(value => typeof value === 'string' && !Number.isNaN(Date.parse(value)), 'an ISO 8601 timestamp');
const storedKey = when(value => typeof value === 'string' && isStoredKey(value), 'a stored key');
const oneOf = (...values: readonly string[]) => when(value => typeof value === 'string' && values.includes(value), values.join(' | '));

const list = (item: Check): Check => (value, where, errors) => {
	if (!Array.isArray(value)) {
		errors.push(`${where}: must be a list`);
		return;
	}
	value.forEach((element, i) => item(element, `${where}[${i}]`, errors));
};

/** An object with exactly these members. */
const object = (members: Readonly<Record<string, Check>>): Check => (value, where, errors) => {
	if (!isRecord(value)) {
		errors.push(`${where}: must be an object`);
		return;
	}
	for (const [key, check] of Object.entries(members)) {
		if (Object.hasOwn(value, key)) {
			check(value[key], `${where}.${key}`, errors);
		} else {
			errors.push(`${where}: missing '${key}'`);
		}
	}
	for (const key of Object.keys(value).filter(key => !Object.hasOwn(members, key))) {
		errors.push(`${where}: unknown member '${key}'`);
	}
};

const identity: Check = (value, where, errors) => (isRecord(value) ? object({ new: text }) : uuid)(value, where, errors);
const address = object({ table: uuid, row: uuid, column: uuid });

const step: Check = (value, where, errors) => {
	const { operation, status } = isRecord(value) ? value : {};
	switch (operation) {
		case 'savedata.save':
			object({ operation: text, stored_key: anyText, data: json, status: oneOf('ok', 'failed') })(value, where, errors);
			break;
		case 'savedata.load':
			object({ operation: text, stored_key: anyText, status: oneOf('ok', 'not_found', 'failed'), ...(status === 'ok' ? { value: json } : {}) })(value, where, errors);
			break;
		case 'state.initial_read':
			object({
				operation: text, addresses: list(address), status: oneOf('ok', 'not_found'),
				...(status === 'ok' ? { values: list(json) } : { missing: list(address) }),
			})(value, where, errors);
			if (isRecord(value) && Array.isArray(value.addresses) && Array.isArray(value.values) && value.addresses.length !== value.values.length) {
				errors.push(`${where}: one value per address is required`);
			}
			return;
		default:
			errors.push(`${where}.operation: must be savedata.save | savedata.load | state.initial_read`);
			return;
	}
	// A failure every Storage has in common is a key outside the contract; other failures are adapter tests.
	if (isRecord(value) && typeof value.stored_key === 'string' && isStoredKey(value.stored_key) === (status === 'failed')) {
		errors.push(`${where}: status is failed exactly when stored_key is outside ${storedKeyLength.min}..${storedKeyLength.max} code points`);
	}
};

const table: Check = (value, where, errors) => {
	const before = errors.length;
	object({
		uuid, name: text,
		columns: list(object({ uuid, name: text, kind: oneOf('int', 'double', 'bool', 'text', 'json') })),
		rows: list(object({ uuid, values: when(entry => isRecord(entry) && isJson(entry), 'an object of JSON values') })),
	})(value, where, errors);
	if (errors.length > before) {
		return;
	}
	const { columns, rows } = value as IStorageConformanceTable;
	const expected = columns.map(column => column.uuid).sort().join();
	rows.forEach((row, i) => {
		if (Object.keys(row.values).sort().join() !== expected) {
			errors.push(`${where}.rows[${i}].values: must have every column`);
		}
	});
};

const conformanceCase: Check = (value, where, errors) => {
	const before = errors.length;
	object({
		name: text,
		covers: list(oneOf(...storageConformanceRequiredCases)),
		initial: object({ savedata: list(object({ uuid, timestamptz: timestamp })), current: list(object({ uuid, saveId: uuid, key: storedKey, data: json })), tables: list(table) }),
		steps: list(step),
		expect: object({ save_events: count, current: list(object({ uuid: identity, saveId: identity, key: storedKey, data: json })) }),
	})(value, where, errors);
	if (errors.length > before) {
		return;
	}
	const { covers, initial, steps, expect } = value as IStorageConformanceCase;
	if (covers.length === 0 || steps.length === 0) {
		errors.push(`${where}: covers and steps must not be empty`);
	}
	const events = new Set(initial.savedata.map(event => event.uuid));
	if (initial.current.some(row => !events.has(row.saveId))) {
		errors.push(`${where}.initial.current: every saveId must reference an initial Save Event`);
	}
	for (const [member, rows] of [['initial', initial.current], ['expect', expect.current]] as const) {
		if (new Set(rows.map(row => row.key)).size !== rows.length) {
			errors.push(`${where}.${member}.current: keys must be unique`);
		}
	}
	const saves = steps.filter(entry => entry.operation === 'savedata.save' && entry.status === 'ok').length;
	if (expect.save_events !== initial.savedata.length + saves) {
		errors.push(`${where}.expect.save_events: must be the initial Save Events and one per ok save`);
	}
};

/** Format check of one vector file. Returns the violations (empty when the file conforms). */
export function checkStorageConformanceVectorFile(value: unknown, where = 'vector'): readonly string[] {
	const errors: string[] = [];
	object({ version: when(version => version === STORAGE_CONFORMANCE_VECTOR_VERSION, String(STORAGE_CONFORMANCE_VECTOR_VERSION)), group: text, cases: list(conformanceCase) })(value, where, errors);
	if (errors.length === 0) {
		const names = (value as IStorageConformanceVectorFile).cases.map(({ name }) => name);
		if (names.length === 0 || new Set(names).size !== names.length) {
			errors.push(`${where}: case names must be present and unique`);
		}
	}
	return Object.freeze(errors);
}

/** The required cases no case of `files` covers. */
export function uncoveredStorageConformanceCases(files: readonly IStorageConformanceVectorFile[]): readonly string[] {
	const covered = new Set(files.flatMap(({ cases }) => cases.flatMap(({ covers }) => covers)));
	return Object.freeze(storageConformanceRequiredCases.filter(id => !covered.has(id)));
}

// #endregion
