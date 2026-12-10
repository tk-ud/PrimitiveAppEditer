/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Registry JSON Import (editor.registry-json-import)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (6. Registry JSON Import),
 *  docs/primitive-app-editor/Editor UI.md (9. Registry JSON Import, 19. UI Marker Regulation: no UUID in user text)
 *--------------------------------------------------------------------------------------------*/

import { extname, isEqualOrParent, relativePath } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { IEnumRegistryEntryInput } from './enumRegistry.js';
import { isRegistryUuid } from './registryIdentity.js';
import { IRegistryImportPlan, IRegistryImportResult, IRegistryImportSnapshot, RegistryImportRejectedError, RegistryService } from './registryService.js';
import { IRelationRegistryEntryInput } from './relationRegistry.js';
import { ITableRegistryEntryInput } from './tableRegistry.js';

/**
 * Registry JSON Import = registers enum_registry / table_registry / relation_registry entries from a UTF-8 JSON file
 * of the Project Working Directory. The JSON is input, never an Authority: after the Import the Registry
 * (project.sqlite) is the only source and the file is neither referenced nor synchronized.
 *
 * ```text
 * file -> UTF-8 decode -> strict JSON parse (duplicate key reject)
 *      -> Format (format / version / known keys / JSON types; index / created_at / other registries rejected)
 *      -> UUID (no uuid twice in the file, none equal to an existing Registry uuid)
 *      -> References (column enum, relation main_table / join_table / column_uuid resolve to the file or the Registry)
 *      -> RegistryService.importRegistry (one transaction: enum -> table -> relation INSERT pipelines)
 * ```
 *
 * The checks above are the format of the Import file (App Editer 6 Registry JSON Import). Every Registry rule
 * (names, Physical Table collisions, kind / element_kind / enum / unique, enum values, Relation Validate ...) is
 * the Registry Service's: its message is reported unchanged except that UUIDs are replaced by names, prefixed with
 * the file position (e.g. `table_registry[1].columns[2]`).
 */

export const REGISTRY_JSON_IMPORT_FORMAT = 'primitive-app-editor.registry';
export const REGISTRY_JSON_IMPORT_VERSION = 1;
/** Editor UI 9: the Error Notification lists at most this many reasons, from the first. */
export const REGISTRY_JSON_IMPORT_MAX_REASONS = 10;

/** The root position (the file itself). */
export const REGISTRY_JSON_IMPORT_ROOT = '(file)';

// #region Reasons

/** One rejection reason: the position in the file (e.g. `table_registry[1].columns[2].kind`) and the reason. */
export interface IRegistryJsonImportReason {
	readonly position: string;
	readonly message: string;
}

export class RegistryJsonImportError extends Error {
	constructor(readonly reasons: readonly IRegistryJsonImportReason[]) {
		super(`Primitive App Editor Registry JSON Import: ${reasons.map(registryJsonImportReasonText).join('; ')}`);
		this.name = 'RegistryJsonImportError';
	}
}

export function registryJsonImportReasonText(reason: IRegistryJsonImportReason): string {
	return `${reason.position}: ${reason.message}`;
}

const uuidPattern = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Replaces every UUID of `text` by the name `names` gives it (`<unresolved>` when unknown): no UUID reaches user text (Editor UI 19). */
export function redactRegistryUuids(text: string, names: ReadonlyMap<string, string> = new Map()): string {
	return text.replace(uuidPattern, uuid => names.get(uuid.toLowerCase()) ?? '<unresolved>');
}

/** The Registry Service message of an error without its `Primitive App Editor <component>: ` prefixes. */
export function registryServiceReasonMessage(message: string): string {
	return message.replace(/^(Primitive App Editor [^:]+: )+/, '');
}

// #endregion

// #region Strict JSON

class JsonSyntaxError extends Error { }

/**
 * Strict JSON (RFC 8259) parser that also reports a key repeated in one object (JSON.parse silently keeps the
 * last one). A leading UTF-8 BOM is ignored.
 */
function parseStrictJson(text: string, reasons: IRegistryJsonImportReason[]): unknown {
	let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
	const fail = (what: string): never => {
		const before = text.slice(0, i);
		const line = before.split('\n').length;
		const column = i - before.lastIndexOf('\n');
		throw new JsonSyntaxError(`invalid JSON at line ${line}, column ${column}: ${what}`);
	};
	const ws = () => {
		while (i < text.length && (text[i] === ' ' || text[i] === '\t' || text[i] === '\n' || text[i] === '\r')) {
			i++;
		}
	};
	const string = (): string => {
		const start = i++;
		while (i < text.length && text[i] !== '"') {
			if (text.charCodeAt(i) < 0x20) {
				fail('control character in a string');
			}
			i += text[i] === '\\' ? 2 : 1;
		}
		if (i >= text.length) {
			fail('unterminated string');
		}
		i++;
		try {
			return JSON.parse(text.slice(start, i));
		} catch {
			return fail('invalid string escape');
		}
	};
	const value = (path: string): unknown => {
		ws();
		const char = text[i];
		if (char === '{') {
			i++;
			const result: Record<string, unknown> = Object.create(null);
			const seen = new Set<string>();
			ws();
			if (text[i] === '}') {
				i++;
				return result;
			}
			for (; ;) {
				ws();
				if (text[i] !== '"') {
					fail('expected a key');
				}
				const key = string();
				ws();
				if (text[i++] !== ':') {
					i--;
					fail(`expected ':' after key '${key}'`);
				}
				const child = path ? `${path}.${key}` : key;
				const item = value(child);
				if (seen.has(key)) {
					reasons.push({ position: child, message: `duplicate JSON key '${key}'` });
				}
				seen.add(key);
				result[key] = item;
				ws();
				if (text[i] === ',') {
					i++;
				} else if (text[i] === '}') {
					i++;
					return result;
				} else {
					fail(`expected ',' or '}'`);
				}
			}
		}
		if (char === '[') {
			i++;
			const result: unknown[] = [];
			ws();
			if (text[i] === ']') {
				i++;
				return result;
			}
			for (; ;) {
				result.push(value(`${path}[${result.length}]`));
				ws();
				if (text[i] === ',') {
					i++;
				} else if (text[i] === ']') {
					i++;
					return result;
				} else {
					fail(`expected ',' or ']'`);
				}
			}
		}
		if (char === '"') {
			return string();
		}
		for (const [literal, result] of [['true', true], ['false', false], ['null', null]] as const) {
			if (text.startsWith(literal, i)) {
				i += literal.length;
				return result;
			}
		}
		const number = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
		number.lastIndex = i;
		const match = number.exec(text);
		if (match) {
			i += match[0].length;
			return Number(match[0]);
		}
		return fail(i >= text.length ? 'unexpected end of the file' : `unexpected '${char}'`);
	};
	const result = value('');
	ws();
	if (i < text.length) {
		fail('unexpected content after the JSON value');
	}
	return result;
}

// #endregion

// #region Format

type JsonType = 'string' | 'boolean' | 'number' | 'array' | 'object' | 'string | null';

const enumFields: Readonly<Record<string, JsonType>> = { uuid: 'string', name: 'string', label: 'string', values: 'array', group_tags: 'array' };
const enumValueFields: Readonly<Record<string, JsonType>> = { value: 'string', label: 'string' };
const tableFields: Readonly<Record<string, JsonType>> = { uuid: 'string', schema: 'string', name: 'string', label: 'string', columns: 'array' };
const columnFields: Readonly<Record<string, JsonType>> = {
	uuid: 'string', name: 'string', label: 'string', kind: 'string', not_null: 'boolean', unique: 'boolean',
	writable: 'boolean', searchable: 'boolean', enum: 'string | null', element_kind: 'string | null',
};
const relationFields: Readonly<Record<string, JsonType>> = { uuid: 'string', name: 'string', label: 'string', main_table: 'string', relations: 'array' };
const joinFields: Readonly<Record<string, JsonType>> = { join_table: 'string', main_column: 'object', join_column: 'object', relation_type: 'string' };
const columnReferenceFields: Readonly<Record<string, JsonType>> = { column_uuid: 'string', row_identity: 'boolean' };
const rootFields: Readonly<Record<string, JsonType>> = { format: 'string', version: 'number', enum_registry: 'array', table_registry: 'array', relation_registry: 'array' };

/** Root keys of what Registry JSON Import never registers (App Editer 6: other registries / Binding / Raw Data). */
const notImportedRootKeys = new Set(['function_registry', 'renderer_registry', 'function_binding', 'renderer_binding', 'function_dependency', 'binding', 'bindings', 'raw_data', 'rows', 'data', 'asset_registry']);
/** Fields the Registry assigns at registration (App Editer 6: index = after the existing entries, created_at = registration time). */
const assignedFields = new Set(['index', 'created_at']);

type JsonObject = Record<string, unknown>;

function isJsonObject(value: unknown): value is JsonObject {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isJsonType(value: unknown, type: JsonType): boolean {
	switch (type) {
		case 'string': return typeof value === 'string';
		case 'boolean': return typeof value === 'boolean';
		case 'number': return typeof value === 'number';
		case 'array': return Array.isArray(value);
		case 'object': return isJsonObject(value);
		case 'string | null': return value === null || typeof value === 'string';
	}
}

function jsonTypeText(type: JsonType): string {
	switch (type) {
		case 'string': return 'text';
		case 'boolean': return 'a bool (true / false)';
		case 'number': return 'a number';
		case 'array': return 'a list';
		case 'object': return 'an object';
		case 'string | null': return 'text or null';
	}
}

/** Known keys and JSON types of one object; `false` when `value` is not an object. */
function checkObject(value: unknown, position: string, fields: Readonly<Record<string, JsonType>>, reasons: IRegistryJsonImportReason[], root = false): value is JsonObject {
	if (!isJsonObject(value)) {
		reasons.push({ position, message: 'must be an object' });
		return false;
	}
	for (const key of Object.keys(value)) {
		const at = root ? key : `${position}.${key}`;
		const type = fields[key];
		if (type === undefined) {
			if (!root && assignedFields.has(key)) {
				reasons.push({ position: at, message: `${key} is assigned at registration and must not be specified` });
			} else if (root && notImportedRootKeys.has(key)) {
				reasons.push({ position: at, message: `'${key}' is not imported (Registry JSON Import registers enum_registry / table_registry / relation_registry only)` });
			} else {
				reasons.push({ position: at, message: `unknown key '${key}'` });
			}
		} else if (!isJsonType(value[key], type)) {
			reasons.push({ position: at, message: `must be ${jsonTypeText(type)}` });
		}
	}
	return true;
}

function listOf(value: JsonObject, key: string): readonly unknown[] {
	return Array.isArray(value[key]) ? value[key] as unknown[] : [];
}

/** A Registry JSON Import file that passed the format check: the entries in file order. */
export interface IRegistryJsonImportFile {
	readonly enums: readonly JsonObject[];
	readonly tables: readonly JsonObject[];
	readonly relations: readonly JsonObject[];
}

export interface IRegistryJsonImportCounts {
	readonly tables: number;
	readonly enums: number;
	readonly relations: number;
}

export function registryJsonImportCounts(file: IRegistryJsonImportFile): IRegistryJsonImportCounts {
	return Object.freeze({ tables: file.tables.length, enums: file.enums.length, relations: file.relations.length });
}

/** UTF-8 decode (an invalid byte sequence rejects). */
export function decodeRegistryJsonImport(bytes: Uint8Array): string {
	try {
		return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
	} catch {
		throw new RegistryJsonImportError([{ position: REGISTRY_JSON_IMPORT_ROOT, message: 'the file is not UTF-8 text' }]);
	}
}

/**
 * Format of a Registry JSON Import file (App Editer 6 Registry JSON Import, format): a UTF-8 JSON object with
 * `format` / `version` (1), optional `enum_registry` / `table_registry` / `relation_registry` lists (absent = empty,
 * all empty rejects), entry fields with the 8 / 10 / 11 names and JSON types and nothing else (no `index` /
 * `created_at`, no other registry / Binding / Raw Data). Every reason is collected; throws
 * {@link RegistryJsonImportError} when there is one.
 */
export function readRegistryJsonImportFile(text: string): IRegistryJsonImportFile {
	const reasons: IRegistryJsonImportReason[] = [];
	let document: unknown;
	try {
		document = parseStrictJson(text, reasons);
	} catch (error) {
		if (error instanceof JsonSyntaxError) {
			throw new RegistryJsonImportError([{ position: REGISTRY_JSON_IMPORT_ROOT, message: error.message }]);
		}
		throw error;
	}
	if (!checkObject(document, REGISTRY_JSON_IMPORT_ROOT, rootFields, reasons, true)) {
		throw new RegistryJsonImportError(reasons);
	}
	if (document.format === undefined) {
		reasons.push({ position: 'format', message: `is required ('${REGISTRY_JSON_IMPORT_FORMAT}')` });
	} else if (typeof document.format === 'string' && document.format !== REGISTRY_JSON_IMPORT_FORMAT) {
		reasons.push({ position: 'format', message: `must be '${REGISTRY_JSON_IMPORT_FORMAT}'` });
	}
	if (document.version === undefined) {
		reasons.push({ position: 'version', message: `is required (${REGISTRY_JSON_IMPORT_VERSION})` });
	} else if (typeof document.version === 'number' && document.version !== REGISTRY_JSON_IMPORT_VERSION) {
		reasons.push({ position: 'version', message: `must be ${REGISTRY_JSON_IMPORT_VERSION}` });
	}
	const enums = listOf(document, 'enum_registry');
	const tables = listOf(document, 'table_registry');
	const relations = listOf(document, 'relation_registry');
	enums.forEach((entry, i) => {
		const at = `enum_registry[${i}]`;
		if (checkObject(entry, at, enumFields, reasons)) {
			listOf(entry, 'values').forEach((value, j) => checkObject(value, `${at}.values[${j}]`, enumValueFields, reasons));
			listOf(entry, 'group_tags').forEach((tag, j) => {
				if (typeof tag !== 'string') {
					reasons.push({ position: `${at}.group_tags[${j}]`, message: 'must be text' });
				}
			});
		}
	});
	tables.forEach((entry, i) => {
		const at = `table_registry[${i}]`;
		if (checkObject(entry, at, tableFields, reasons)) {
			listOf(entry, 'columns').forEach((column, j) => checkObject(column, `${at}.columns[${j}]`, columnFields, reasons));
		}
	});
	relations.forEach((entry, i) => {
		const at = `relation_registry[${i}]`;
		if (checkObject(entry, at, relationFields, reasons)) {
			listOf(entry, 'relations').forEach((join, j) => {
				const joinAt = `${at}.relations[${j}]`;
				if (checkObject(join, joinAt, joinFields, reasons)) {
					for (const side of ['main_column', 'join_column']) {
						if (isJsonObject(join[side])) {
							checkObject(join[side], `${joinAt}.${side}`, columnReferenceFields, reasons);
						}
					}
				}
			});
		}
	});
	if (!reasons.length && !enums.length && !tables.length && !relations.length) {
		reasons.push({ position: REGISTRY_JSON_IMPORT_ROOT, message: 'nothing to register: enum_registry, table_registry and relation_registry are all empty' });
	}
	if (reasons.length) {
		throw new RegistryJsonImportError(reasons);
	}
	return Object.freeze({ enums: enums as JsonObject[], tables: tables as JsonObject[], relations: relations as JsonObject[] });
}

// #endregion

// #region UUID / References

function normalized(uuid: unknown): string | undefined {
	return isRegistryUuid(uuid) ? uuid.toLowerCase() : undefined;
}

/**
 * UUID and reference rules of the Import file (App Editer 6 Registry JSON Import UUID): a uuid is used once in
 * the file and by no existing Registry entry / column (Import only adds), and `enum` / `main_table` /
 * `join_table` / `column_uuid` resolve to the file or the existing Registry. A malformed uuid is left to the
 * Registry Service, which rejects it.
 */
function validateImportIdentities(file: IRegistryJsonImportFile, existing: IRegistryImportSnapshot): void {
	const reasons: IRegistryJsonImportReason[] = [];
	const registry = new Map<string, string>();
	for (const entry of existing.enums) {
		registry.set(entry.uuid, `enum '${entry.name}'`);
	}
	for (const entry of existing.tables) {
		registry.set(entry.uuid, `table '${entry.name}'`);
		for (const column of entry.columns) {
			registry.set(column.uuid, `table '${entry.name}' column '${column.name}'`);
		}
	}
	for (const entry of existing.relations) {
		registry.set(entry.uuid, `relation '${entry.name}'`);
	}
	const used = new Map<string, string>();
	const claim = (value: unknown, position: string) => {
		const uuid = normalized(value);
		if (!uuid) {
			return;
		}
		const first = used.get(uuid);
		if (first) {
			reasons.push({ position, message: `the uuid is already used at ${first}` });
		} else if (registry.has(uuid)) {
			reasons.push({ position, message: `the uuid is already used by ${registry.get(uuid)} of the Registry (Import only adds definitions, it never updates or replaces one)` });
		}
		used.set(uuid, used.get(uuid) ?? position);
	};
	file.enums.forEach((entry, i) => claim(entry.uuid, `enum_registry[${i}].uuid`));
	file.tables.forEach((entry, i) => {
		claim(entry.uuid, `table_registry[${i}].uuid`);
		listOf(entry, 'columns').forEach((column, j) => claim((column as JsonObject).uuid, `table_registry[${i}].columns[${j}].uuid`));
	});
	file.relations.forEach((entry, i) => claim(entry.uuid, `relation_registry[${i}].uuid`));

	const enumUuids = new Set([...existing.enums.map(entry => entry.uuid), ...file.enums.map(entry => normalized(entry.uuid)).filter(uuid => uuid !== undefined)]);
	const tableColumns = new Map<string, Set<string>>(existing.tables.map(entry => [entry.uuid, new Set(entry.columns.map(column => column.uuid))]));
	for (const entry of file.tables) {
		const uuid = normalized(entry.uuid);
		if (uuid && !tableColumns.has(uuid)) {
			tableColumns.set(uuid, new Set(listOf(entry, 'columns').map(column => normalized((column as JsonObject).uuid)).filter(column => column !== undefined)));
		}
	}
	file.tables.forEach((entry, i) => listOf(entry, 'columns').forEach((column, j) => {
		const reference = normalized((column as JsonObject).enum);
		if (reference && !enumUuids.has(reference)) {
			reasons.push({ position: `table_registry[${i}].columns[${j}].enum`, message: 'does not resolve to an enum_registry entry of the file or the Registry' });
		}
	}));
	file.relations.forEach((entry, i) => {
		const at = `relation_registry[${i}]`;
		const mainTable = normalized(entry.main_table);
		if (mainTable && !tableColumns.has(mainTable)) {
			reasons.push({ position: `${at}.main_table`, message: 'does not resolve to a table_registry entry of the file or the Registry' });
		}
		listOf(entry, 'relations').forEach((join, j) => {
			const joinAt = `${at}.relations[${j}]`;
			const value = join as JsonObject;
			const joinTable = normalized(value.join_table);
			if (joinTable && !tableColumns.has(joinTable)) {
				reasons.push({ position: `${joinAt}.join_table`, message: 'does not resolve to a table_registry entry of the file or the Registry' });
			}
			for (const [side, table, tableField] of [['main_column', mainTable, 'main_table'], ['join_column', joinTable, 'join_table']] as const) {
				const reference = isJsonObject(value[side]) ? normalized(value[side].column_uuid) : undefined;
				const columns = table ? tableColumns.get(table) : undefined;
				if (reference && columns && !columns.has(reference)) {
					reasons.push({ position: `${joinAt}.${side}.column_uuid`, message: `does not resolve to a column of the ${tableField}` });
				}
			}
		});
	});
	if (reasons.length) {
		throw new RegistryJsonImportError(reasons);
	}
}

// #endregion

// #region Plan

function nextIndex(entries: readonly { readonly index: number }[]): number {
	return entries.reduce((max, entry) => Math.max(max, entry.index + 1), 0);
}

/**
 * The Registry Service inputs of the file: `index` continues after the existing entries in file order
 * (columns: their file order), `created_at` is left to the Registry Service (registration time) and a
 * missing uuid to its UUID Complete (7. Generate).
 */
export function createRegistryJsonImportPlan(file: IRegistryJsonImportFile, existing: IRegistryImportSnapshot): IRegistryImportPlan {
	const enumBase = nextIndex(existing.enums);
	const tableBase = nextIndex(existing.tables);
	const relationBase = nextIndex(existing.relations);
	return Object.freeze({
		enums: file.enums.map((entry, i) => Object.freeze({ position: `enum_registry[${i}]`, entry: registryInput<IEnumRegistryEntryInput>(entry, enumBase + i) })),
		tables: file.tables.map((entry, i) => {
			const columns = Array.isArray(entry.columns) ? entry.columns.map((column, j) => withIndex(column as JsonObject, j)) : entry.columns;
			return Object.freeze({ position: `table_registry[${i}]`, entry: registryInput<ITableRegistryEntryInput>({ ...entry, columns }, tableBase + i) });
		}),
		relations: file.relations.map((entry, i) => Object.freeze({ position: `relation_registry[${i}]`, entry: registryInput<IRelationRegistryEntryInput>(entry, relationBase + i) })),
	});
}

function withIndex(entry: JsonObject, index: number): JsonObject {
	return { ...entry, index };
}

/**
 * A format-checked entry as a Registry Service input. Only the JSON types were checked: every Registry rule on the
 * values is applied by the Registry Service INSERT pipeline, which takes its inputs unvalidated by contract.
 */
function registryInput<T>(entry: JsonObject, index: number): T {
	const input: unknown = withIndex(entry, index);
	return input as T;
}

/** UUID -> name of every definition (and column) of the existing Registry and the Import plan. */
function registryNames(plan: IRegistryImportPlan, existing: IRegistryImportSnapshot): Map<string, string> {
	const names = new Map<string, string>();
	const add = (uuid: unknown, name: unknown, fallback: string) => {
		if (typeof uuid === 'string') {
			names.set(uuid.toLowerCase(), typeof name === 'string' && name ? name : fallback);
		}
	};
	for (const entry of [...existing.enums, ...existing.relations]) {
		add(entry.uuid, entry.name, entry.name);
	}
	for (const entry of existing.tables) {
		add(entry.uuid, entry.name, entry.name);
		entry.columns.forEach(column => add(column.uuid, column.name, column.name));
	}
	for (const item of [...plan.enums, ...plan.relations]) {
		add(item.entry.uuid, item.entry.name, item.position);
	}
	for (const item of plan.tables) {
		add(item.entry.uuid, item.entry.name, item.position);
		(Array.isArray(item.entry.columns) ? item.entry.columns : []).forEach((column, j) => add(column.uuid, column.name, `${item.position}.columns[${j}]`));
	}
	return names;
}

/** The position of a Registry Service rejection: the entry, refined to the column / join its message names. */
function rejectionPosition(error: RegistryImportRejectedError, message: string): string {
	const table = error.plan.tables.find(item => item.position === error.position);
	if (table && Array.isArray(table.entry.columns)) {
		// `column '<name>'`, else a message about a column that quotes the name of one of the entry's columns.
		const column = /column '([^']*)'/.exec(message);
		const columns = table.entry.columns;
		let index = column ? columns.findIndex(candidate => candidate.name === column[1]) : -1;
		if (index < 0 && /\bcolumn/.test(message)) {
			index = columns.findIndex(candidate => typeof candidate.name === 'string' && candidate.name !== table.entry.name && message.includes(`'${candidate.name}'`));
		}
		if (index >= 0) {
			return `${error.position}.columns[${index}]`;
		}
	}
	const join = error.plan.relations.some(item => item.position === error.position) ? /relations\[(\d+)\]/.exec(message) : null;
	return join ? `${error.position}.relations[${join[1]}]` : error.position;
}

/** A Registry Service rejection of one Import entry as a reason: its message unchanged but without UUIDs, at the file position. */
export function registryImportRejectionReason(error: RegistryImportRejectedError): IRegistryJsonImportReason {
	const message = redactRegistryUuids(registryServiceReasonMessage(error.rejection.message), registryNames(error.plan, error.existing));
	return Object.freeze({ position: rejectionPosition(error, message), message });
}

// #endregion

// #region Import

/**
 * Registers the definitions of `text` through the Registry Service in one transaction (enum -> table ->
 * relation). Any failure throws {@link RegistryJsonImportError} with UUID-free reasons and leaves the Registry,
 * the Physical Tables and the Raw Data unchanged.
 */
export async function importRegistryJson(registry: Pick<RegistryService, 'importRegistry'>, text: string): Promise<IRegistryImportResult> {
	const file = readRegistryJsonImportFile(text);
	try {
		return await registry.importRegistry(existing => {
			validateImportIdentities(file, existing);
			return createRegistryJsonImportPlan(file, existing);
		});
	} catch (error) {
		if (error instanceof RegistryImportRejectedError) {
			throw new RegistryJsonImportError([registryImportRejectionReason(error)]);
		}
		throw error;
	}
}

// #endregion

// #region Entry (Editor UI 9 Registry JSON Import)

export function isRegistryJsonImportCandidate(resource: URI | undefined): resource is URI {
	return !!resource && extname(resource).toLowerCase() === '.json';
}

/**
 * The target of the Command Palette command: the `.json` file selected in the Explorer, else the Active Editor's
 * `.json` file; `undefined` when there is none (the command is then disabled).
 */
export function resolveRegistryJsonImportTarget(explorerSelection: readonly URI[], activeEditor: URI | undefined): URI | undefined {
	const selected = explorerSelection.find(isRegistryJsonImportCandidate);
	return selected ?? (isRegistryJsonImportCandidate(activeEditor) ? activeEditor : undefined);
}

export const enum RegistryJsonImportOutcomeKind {
	Imported = 'imported',
	Rejected = 'rejected',
	Cancelled = 'cancelled',
}

export type RegistryJsonImportOutcome =
	| { readonly kind: RegistryJsonImportOutcomeKind.Imported; readonly relativePath: string; readonly result: IRegistryImportResult }
	| { readonly kind: RegistryJsonImportOutcomeKind.Rejected; readonly relativePath: string | undefined; readonly reasons: readonly IRegistryJsonImportReason[] }
	| { readonly kind: RegistryJsonImportOutcomeKind.Cancelled; readonly relativePath: string };

/** What the Import entry needs from the Workbench: the Ready Project and the confirmation Dialog. */
export interface IRegistryJsonImportHost {
	/** The Project Working Directory of the Ready Project. */
	readonly root: URI;
	readonly registry: Pick<RegistryService, 'importRegistry'>;
	readFile(resource: URI): Promise<Uint8Array>;
	/** Confirmation Dialog (relative path and counts); `false` = Cancel, nothing is done. */
	confirm(relativePath: string, counts: IRegistryJsonImportCounts): Promise<boolean>;
}

/**
 * Explorer Context Menu "Import into Registry" / Command Palette "Import Registry JSON" on `resource`:
 * Working Directory `.json` file -> read -> format check -> confirmation (relative path, counts) -> Import.
 */
export async function runRegistryJsonImport(resource: URI, host: IRegistryJsonImportHost): Promise<RegistryJsonImportOutcome> {
	const path = isEqualOrParent(resource, host.root) ? relativePath(host.root, resource) : undefined;
	const reject = (reasons: readonly IRegistryJsonImportReason[], relative: string | undefined): RegistryJsonImportOutcome =>
		Object.freeze({ kind: RegistryJsonImportOutcomeKind.Rejected, relativePath: relative, reasons: Object.freeze(reasons.map(reason => Object.freeze({ position: reason.position, message: redactRegistryUuids(reason.message) }))) });
	if (path === undefined || path === '') {
		return reject([{ position: REGISTRY_JSON_IMPORT_ROOT, message: 'the file is not in the Project Working Directory' }], undefined);
	}
	if (!isRegistryJsonImportCandidate(resource)) {
		return reject([{ position: REGISTRY_JSON_IMPORT_ROOT, message: 'the file is not a .json file' }], path);
	}
	try {
		const text = decodeRegistryJsonImport(await host.readFile(resource));
		const counts = registryJsonImportCounts(readRegistryJsonImportFile(text));
		if (!await host.confirm(path, counts)) {
			return Object.freeze({ kind: RegistryJsonImportOutcomeKind.Cancelled, relativePath: path });
		}
		const result = await importRegistryJson(host.registry, text);
		return Object.freeze({ kind: RegistryJsonImportOutcomeKind.Imported, relativePath: path, result });
	} catch (error) {
		if (error instanceof RegistryJsonImportError) {
			return reject(error.reasons, path);
		}
		return reject([{ position: REGISTRY_JSON_IMPORT_ROOT, message: registryServiceReasonMessage(error instanceof Error ? error.message : String(error)) }], path);
	}
}

/** Success Notification text: counts and names (never UUIDs). */
export function registryJsonImportSuccessText(relativePath: string, result: IRegistryImportResult): string {
	const part = (count: number, noun: string, names: readonly string[]) => `${count} ${noun}${count === 1 ? '' : 's'}${names.length ? ` (${names.join(', ')})` : ''}`;
	return redactRegistryUuids(`Imported ${relativePath} into the Registry: ${part(result.tables.length, 'Table', result.tables.map(entry => entry.name))}, ${part(result.enums.length, 'Enum', result.enums.map(entry => entry.name))}, ${part(result.relations.length, 'Relation', result.relations.map(entry => entry.name))}.`);
}

/** Error Notification text: the first {@link REGISTRY_JSON_IMPORT_MAX_REASONS} reasons (position and reason), never UUIDs. */
export function registryJsonImportFailureText(relativePath: string | undefined, reasons: readonly IRegistryJsonImportReason[]): string {
	const shown = reasons.slice(0, REGISTRY_JSON_IMPORT_MAX_REASONS).map(registryJsonImportReasonText);
	const more = reasons.length > shown.length ? ` (+${reasons.length - shown.length} more)` : '';
	return redactRegistryUuids(`Registry JSON Import${relativePath ? ` of ${relativePath}` : ''} was rejected; the Registry was not changed. ${shown.join(' / ')}${more}`);
}

// #endregion
