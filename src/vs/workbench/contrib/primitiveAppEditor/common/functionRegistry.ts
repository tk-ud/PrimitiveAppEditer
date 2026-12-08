/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - function_registry (function.registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (13. Function, 14. function_registry, 15. Function Definition Contract)
 *--------------------------------------------------------------------------------------------*/

import { generateUuid as generateRandomUuid } from '../../../../base/common/uuid.js';
import {
	assertProjectSqliteAccess,
	corePhysicalTableNameResolver,
	IProjectSqliteStatements,
	ProjectSqliteAccessor,
	ProjectSqliteRow,
	quoteIdentifier,
	REGISTRY_SCHEMA,
} from './projectSqlite.js';
import { ensureRegistryIdentity, IRegistryIdentity, normalizeRegistryUuid, RegistryIdentityError } from './registryIdentity.js';
import { compareTableRegistryOrder, isTimestampValue } from './tableRegistry.js';

/**
 * `function_registry` = the Registry entry of one Function Definition: its Machine Identity /
 * human naming, the `executor` that runs it, and its `input` / `constructor` / `parameters` /
 * `output` signature (each stored as one JSON value).
 *
 * `Function Primitive = Code` and `Function Definition = Registry`: the Registry holds the
 * definition only. `Function Instance` and `Function Output` are Runtime Memory and are never
 * stored here (Function execution values are not saved to SQLite sequentially).
 *
 * Function Definition Contract: `Registry -> an executor that does not exist in Code is not allowed` is enforced by
 * {@link validateFunctionRegistryExecutors} / {@link readFunctionRegistry} against an
 * {@link IFunctionExecutorCatalog} (the executors that exist in Code). `Runtime ->
 * never completes an undefined Formula` is a Runtime rule: this module never derives or completes a
 * definition that is not in the Registry.
 *
 * Function Binding / Build / Execution Plan are owned by later bundles; `kind` of
 * `input` / `constructor` / `parameters` / `output` is `text` in the specification, so it is kept
 * as non-empty text here and its vocabulary is not invented.
 */

// #region function_registry

/** One `input` element. */
export interface IFunctionRegistryInput {
	readonly name: string;
	readonly kind: string;
}

/** One `constructor` / `parameters` element. `default` is any JSON value; absent = no default. */
export interface IFunctionRegistryArgument extends IFunctionRegistryInput {
	readonly default?: unknown;
}

/** `output`. */
export interface IFunctionRegistryOutput {
	readonly kind: string;
}

/** One `function_registry` entry. */
export interface IFunctionRegistryEntry extends IRegistryIdentity {
	readonly index: number;
	readonly executor: string;
	readonly input: readonly IFunctionRegistryInput[];
	readonly constructor: readonly IFunctionRegistryArgument[];
	readonly parameters: readonly IFunctionRegistryArgument[];
	readonly output: IFunctionRegistryOutput;
	/**
	 * `source`: Working Directory relative path of the Function Definition Declaration the entry was registered from
	 * (30. Function Definition Declaration). Absent (stored `null`) for an entry that is not Declaration-derived.
	 */
	readonly source?: string;
	/** `timestamp`, stored as an ISO 8601 UTC string. */
	readonly created_at: string;
}

/** An INSERT / Seed input: the UUID is generated and `created_at` stamped when missing. */
export interface IFunctionRegistryEntryInput {
	readonly uuid?: string;
	readonly index: number;
	readonly name: string;
	readonly label?: string;
	readonly executor: string;
	readonly input?: readonly IFunctionRegistryInput[];
	/** Required by type: an object type inherits `Object.prototype.constructor`, so an optional `constructor` cannot be omitted. */
	readonly constructor: readonly IFunctionRegistryArgument[];
	readonly parameters?: readonly IFunctionRegistryArgument[];
	readonly output: IFunctionRegistryOutput;
	readonly source?: string;
	readonly created_at?: string;
}

export class FunctionRegistryError extends Error {
	constructor(message: string) {
		super(`Primitive App Editor function_registry: ${message}`);
		this.name = 'FunctionRegistryError';
	}
}

function withLabel<T extends object>(base: T, label: string | undefined): T & { label?: string } {
	return label === undefined || label === '' ? base : { ...base, label };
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

function requireText(value: unknown, field: string, where: string): string {
	if (typeof value !== 'string' || value === '') {
		throw new FunctionRegistryError(`${where}: ${field} must be non-empty text`);
	}
	return value;
}

function createArguments(list: unknown, field: 'input' | 'constructor' | 'parameters', allowDefault: boolean, where: string): readonly IFunctionRegistryArgument[] {
	if (list === undefined) {
		return Object.freeze([]);
	}
	if (!Array.isArray(list)) {
		throw new FunctionRegistryError(`${where}: ${field} must be a list`);
	}
	const names = new Set<string>();
	return Object.freeze(list.map(item => {
		if (typeof item !== 'object' || item === null || Array.isArray(item)) {
			throw new FunctionRegistryError(`${where}: every ${field} element must be an object`);
		}
		const record = item as Record<string, unknown>;
		const name = requireText(record.name, `${field} name`, where);
		const at = `${where} ${field} '${name}'`;
		const kind = requireText(record.kind, 'kind', at);
		if (names.has(name)) {
			throw new FunctionRegistryError(`${where}: duplicate ${field} name '${name}'`);
		}
		names.add(name);
		if (record.default !== undefined) {
			if (!allowDefault) {
				throw new FunctionRegistryError(`${at}: input has no default`);
			}
			if (!isJsonValue(record.default)) {
				throw new FunctionRegistryError(`${at}: default must be a JSON value`);
			}
			return Object.freeze({ name, kind, default: record.default });
		}
		return Object.freeze({ name, kind });
	}));
}

/**
 * Builds a validated `function_registry` entry: a missing UUID is generated and a supplied one
 * kept (7. Generate), `index` is an int, `executor` is non-empty text, `input` /
 * `constructor` / `parameters` are lists of `{name, kind}` (`default` for `constructor` /
 * `parameters` only) with names unique within each list, `output.kind` is text and `created_at` a
 * timestamp. Function name uniqueness is not part of this contract. Whether `executor` exists in
 * Code is {@link validateFunctionRegistryExecutors}.
 */
export function createFunctionRegistryEntry(
	input: IFunctionRegistryEntryInput,
	generateUuid: () => string = generateRandomUuid,
	now: () => Date = () => new Date(),
): IFunctionRegistryEntry {
	let identity: IRegistryIdentity;
	try {
		identity = ensureRegistryIdentity(input, generateUuid);
	} catch (error) {
		throw error instanceof RegistryIdentityError ? new FunctionRegistryError(error.message) : error;
	}
	const where = `function '${identity.name}'`;
	if (typeof input.index !== 'number' || !Number.isSafeInteger(input.index)) {
		throw new FunctionRegistryError(`${where}: index must be an int`);
	}
	const executor = requireText(input.executor, 'executor', where);
	if (typeof input.output !== 'object' || input.output === null || Array.isArray(input.output)) {
		throw new FunctionRegistryError(`${where}: output must be an object with a kind`);
	}
	const output = Object.freeze({ kind: requireText(input.output.kind, 'output kind', where) });
	if (input.source !== undefined && (typeof input.source !== 'string' || input.source === '')) {
		throw new FunctionRegistryError(`${where}: source must be non-empty text or absent`);
	}
	const createdAt = input.created_at ?? now().toISOString();
	if (!isTimestampValue(createdAt)) {
		throw new FunctionRegistryError(`${where}: created_at must be a timestamp`);
	}
	const entry = withLabel({
		uuid: identity.uuid,
		index: input.index,
		name: identity.name,
		executor,
		input: createArguments(input.input, 'input', false, where) as readonly IFunctionRegistryInput[],
		constructor: createArguments(Object.prototype.hasOwnProperty.call(input, 'constructor') ? input.constructor : undefined, 'constructor', true, where),
		parameters: createArguments(input.parameters, 'parameters', true, where),
		output,
		created_at: new Date(createdAt).toISOString(),
	}, identity.label);
	return Object.freeze(input.source === undefined ? entry : { ...entry, source: input.source });
}

/** Validates a set of entries of one `function_registry`: function UUIDs are unique. */
export function validateFunctionRegistry(entries: readonly IFunctionRegistryEntry[]): void {
	const uuids = new Set<string>();
	for (const entry of entries) {
		const uuid = normalizeRegistryUuid(entry.uuid);
		if (uuids.has(uuid)) {
			throw new FunctionRegistryError(`duplicate function uuid for '${entry.name}'`);
		}
		uuids.add(uuid);
	}
}

// #endregion

// #region Executor (Code)

/**
 * The Function Definition Contract of one Code Primitive as far as the Registry must conform to it (15. Registry
 * Conformance): `input` / `constructor` / `parameters` / `output`. A kind that is a key of `kindVariables` is a
 * Kind Variable (`T`) whose allowed concrete kinds the Code Primitive defines (15. Kind Variable).
 */
export interface IFunctionPrimitiveContract {
	readonly executor: string;
	readonly input: readonly IFunctionRegistryInput[];
	readonly constructor: readonly IFunctionRegistryArgument[];
	readonly parameters: readonly IFunctionRegistryArgument[];
	readonly output: IFunctionRegistryOutput;
	readonly kindVariables?: Readonly<Record<string, readonly string[]>>;
}

/** The `executor` names that exist in Code (`Function Primitive = Code`). The Registry never adds to it. */
export interface IFunctionExecutorCatalog {
	has(executor: string): boolean;
	/**
	 * The Function Definition Contract of `executor` (Code Primitive Identity), for Registry Conformance. A catalog
	 * without contracts (executor names only) checks executor existence only.
	 */
	contractOf?(executor: string): IFunctionPrimitiveContract | undefined;
}

/** An {@link IFunctionExecutorCatalog} over a fixed list of executor names, or of Code Primitive contracts. */
export function createFunctionExecutorCatalog(executors: Iterable<string | IFunctionPrimitiveContract>): IFunctionExecutorCatalog {
	const known = new Set<string>();
	const contracts = new Map<string, IFunctionPrimitiveContract>();
	for (const executor of executors) {
		if (typeof executor === 'string') {
			known.add(executor);
		} else {
			known.add(executor.executor);
			contracts.set(executor.executor, executor);
		}
	}
	return Object.freeze({
		has: (executor: string) => known.has(executor),
		contractOf: (executor: string) => contracts.get(executor),
	});
}

/** `Registry -> an executor that does not exist in Code is not allowed`: every entry's `executor` must exist in Code. */
export function validateFunctionRegistryExecutors(entries: readonly Pick<IFunctionRegistryEntry, 'name' | 'executor'>[], catalog: IFunctionExecutorCatalog): void {
	for (const entry of entries) {
		if (!catalog.has(entry.executor)) {
			throw new FunctionRegistryError(`function '${entry.name}': executor '${entry.executor}' does not exist in Code`);
		}
	}
}

// #endregion

// #region Registry Conformance

const kindValueChecks: Readonly<Record<string, (value: unknown) => boolean>> = Object.freeze({
	int: value => typeof value === 'number' && Number.isSafeInteger(value),
	double: value => typeof value === 'number' && Number.isFinite(value),
	float: value => typeof value === 'number' && Number.isFinite(value),
	bool: value => typeof value === 'boolean',
	text: value => typeof value === 'string',
	json: value => value !== undefined && isJsonValue(value),
	// vector = non-empty finite number array, quaternion = [x, y, z, w] finite numbers (17. Catalog Primitive Rules, 21. Normalize).
	vector: value => isFiniteNumberArray(value) && value.length > 0,
	quaternion: value => isFiniteNumberArray(value) && value.length === 4,
});

function isFiniteNumberArray(value: unknown): value is readonly number[] {
	return Array.isArray(value) && value.every(component => typeof component === 'number' && Number.isFinite(component));
}

/** Whether `value` is a value of `kind`. A kind without a value check accepts no default. */
export function isFunctionArgumentValueOfKind(kind: string, value: unknown): boolean {
	const check = kindValueChecks[kind];
	return check !== undefined && check(value);
}

/**
 * Registry Conformance (15. Registry Conformance / Kind Variable) of one `function_registry` entry (or Declaration)
 * against the Function Definition Contract of its Code Primitive. Returns the violations (empty = conforming):
 *
 * ```text
 * input / constructor / parameters: same name set as the Code Primitive (order free), same kind per name
 * output.kind: equal
 * constructor / parameters default: optional in the Registry; when given, a value of the element kind
 * Kind Variable T: resolved to a kind of the Code Primitive's allowed set, every T of the entry to the same kind
 * ```
 */
export function checkFunctionRegistryConformance(
	entry: Pick<IFunctionRegistryEntry, 'input' | 'constructor' | 'parameters' | 'output'>,
	contract: IFunctionPrimitiveContract,
): readonly string[] {
	const violations: string[] = [];
	const variables = contract.kindVariables ?? {};
	const resolved = new Map<string, string>();
	const conformKind = (expected: string, actual: string, at: string): boolean => {
		if (!Object.prototype.hasOwnProperty.call(variables, expected)) {
			if (actual !== expected) {
				violations.push(`${at}: kind '${actual}' does not match the Code Primitive kind '${expected}'`);
				return false;
			}
			return true;
		}
		if (!variables[expected].includes(actual)) {
			violations.push(`${at}: kind '${actual}' is not an allowed kind of Kind Variable ${expected} (${variables[expected].join(' | ')})`);
			return false;
		}
		const previous = resolved.get(expected);
		if (previous === undefined) {
			resolved.set(expected, actual);
		} else if (previous !== actual) {
			violations.push(`${at}: Kind Variable ${expected} is resolved to '${actual}' but already to '${previous}' in the same entry`);
			return false;
		}
		return true;
	};
	const lists = [
		['input', entry.input, contract.input],
		['constructor', entry.constructor, contract.constructor],
		['parameters', entry.parameters, contract.parameters],
	] as const;
	for (const [field, actualList, expectedList] of lists) {
		const expected = new Map(expectedList.map(item => [item.name, item]));
		const actual = new Map((actualList as readonly IFunctionRegistryArgument[]).map(item => [item.name, item]));
		for (const name of expected.keys()) {
			if (!actual.has(name)) {
				violations.push(`${field} '${name}' of the Code Primitive is missing`);
			}
		}
		for (const [name, item] of actual) {
			const contractItem = expected.get(name);
			if (!contractItem) {
				violations.push(`${field} '${name}' is not part of the Code Primitive contract`);
				continue;
			}
			const at = `${field} '${name}'`;
			if (conformKind(contractItem.kind, item.kind, at) && item.default !== undefined && !isFunctionArgumentValueOfKind(item.kind, item.default)) {
				violations.push(`${at}: default ${JSON.stringify(item.default)} is not a ${item.kind} value`);
			}
		}
	}
	conformKind(contract.output.kind, entry.output.kind, 'output');
	return Object.freeze(violations);
}

/**
 * The concrete kind each Kind Variable of `contract` is resolved to by a conforming `entry` (15. Kind Variable: the
 * Registry stores the concrete kind only). Call after {@link checkFunctionRegistryConformance} accepted the entry.
 */
export function resolveFunctionKindVariables(
	entry: Pick<IFunctionRegistryEntry, 'input' | 'constructor' | 'parameters' | 'output'>,
	contract: Pick<IFunctionPrimitiveContract, 'input' | 'constructor' | 'parameters' | 'output' | 'kindVariables'>,
): Readonly<Record<string, string>> {
	const variables = contract.kindVariables ?? {};
	const resolved: Record<string, string> = {};
	const resolve = (expected: string, actual: string) => {
		if (Object.prototype.hasOwnProperty.call(variables, expected) && resolved[expected] === undefined) {
			resolved[expected] = actual;
		}
	};
	for (const field of ['input', 'constructor', 'parameters'] as const) {
		for (const item of entry[field] as readonly IFunctionRegistryInput[]) {
			const contractItem = (contract[field] as readonly IFunctionRegistryInput[]).find(candidate => candidate.name === item.name);
			if (contractItem) {
				resolve(contractItem.kind, item.kind);
			}
		}
	}
	resolve(contract.output.kind, entry.output.kind);
	return Object.freeze(resolved);
}

/**
 * Registry Conformance of `entries` against `catalog`: every entry whose executor has a Code Primitive contract must
 * conform to it; an executor missing from Code is {@link validateFunctionRegistryExecutors}.
 */
export function validateFunctionRegistryConformance(entries: readonly Pick<IFunctionRegistryEntry, 'name' | 'executor' | 'input' | 'constructor' | 'parameters' | 'output'>[], catalog: IFunctionExecutorCatalog): void {
	for (const entry of entries) {
		const contract = catalog.contractOf?.(entry.executor);
		if (!contract) {
			continue;
		}
		const violations = checkFunctionRegistryConformance(entry, contract);
		if (violations.length) {
			throw new FunctionRegistryError(`function '${entry.name}': contract mismatch with Code Primitive '${entry.executor}' (${violations.join('; ')})`);
		}
	}
}

// #endregion

// #region Storage (project.sqlite)

/** `registry.function_registry`: the Registry schema table holding `function_registry` entries. */
export const functionRegistryTable = Object.freeze({ schema: REGISTRY_SCHEMA, table: 'function_registry' } as const);

export const functionRegistryPhysicalTable = corePhysicalTableNameResolver.resolve(functionRegistryTable.schema, functionRegistryTable.table);

const storedColumns = ['uuid', 'index', 'name', 'label', 'executor', 'input', 'constructor', 'parameters', 'output', 'source', 'created_at'] as const;

/** Stored form: scalars as columns, `input` / `constructor` / `parameters` / `output` as JSON, an absent label as `''`, an absent source as `null`. */
export function encodeFunctionRegistryRow(entry: IFunctionRegistryEntry): ProjectSqliteRow {
	return Object.freeze({
		uuid: entry.uuid,
		index: entry.index,
		name: entry.name,
		label: entry.label ?? '',
		executor: entry.executor,
		input: JSON.stringify(entry.input.map(item => ({ name: item.name, kind: item.kind }))),
		constructor: JSON.stringify(entry.constructor.map(item => ({ ...item }))),
		parameters: JSON.stringify(entry.parameters.map(item => ({ ...item }))),
		output: JSON.stringify({ kind: entry.output.kind }),
		source: entry.source ?? null,
		created_at: entry.created_at,
	});
}

function parseJson(row: ProjectSqliteRow, field: 'input' | 'constructor' | 'parameters' | 'output', uuid: string): unknown {
	try {
		return JSON.parse(String(row[field]));
	} catch {
		throw new FunctionRegistryError(`stored function '${uuid}': ${field} is not JSON`);
	}
}

/** Reads a stored row back into a validated entry. Stored UUIDs are kept, never generated. */
export function decodeFunctionRegistryRow(row: ProjectSqliteRow): IFunctionRegistryEntry {
	const missingUuid = (): string => { throw new FunctionRegistryError('stored entry has no uuid'); };
	const uuid = typeof row.uuid === 'string' && row.uuid ? row.uuid : missingUuid();
	return createFunctionRegistryEntry({
		uuid,
		index: row.index as number,
		name: row.name as string,
		label: typeof row.label === 'string' ? row.label : undefined,
		executor: row.executor as string,
		input: parseJson(row, 'input', uuid) as IFunctionRegistryInput[],
		constructor: parseJson(row, 'constructor', uuid) as IFunctionRegistryArgument[],
		parameters: parseJson(row, 'parameters', uuid) as IFunctionRegistryArgument[],
		output: parseJson(row, 'output', uuid) as IFunctionRegistryOutput,
		source: row.source === null || row.source === undefined ? undefined : row.source as string,
		created_at: row.created_at as string,
	}, missingUuid);
}

/**
 * `INSERT` statement and parameters writing `entry` into `registry.function_registry`. The
 * `executor` is checked against Code (`catalog`) before any statement is produced, so an executor
 * that does not exist in Code can never be registered (`Registry -> an executor that does not exist in Code is not allowed`).
 */
export function getFunctionRegistryInsert(entry: IFunctionRegistryEntry, catalog: IFunctionExecutorCatalog): { readonly sql: string; readonly params: readonly (string | number | null)[] } {
	validateFunctionRegistryExecutors([entry], catalog);
	const row = encodeFunctionRegistryRow(entry);
	return Object.freeze({
		sql: `INSERT INTO ${quoteIdentifier(functionRegistryPhysicalTable)} (${storedColumns.map(quoteIdentifier).join(', ')}) VALUES (${storedColumns.map(() => '?').join(', ')})`,
		params: Object.freeze(storedColumns.map(column => row[column] as string | number | null)),
	});
}

/**
 * `UPDATE` statement and parameters rewriting the stored entry with `entry.uuid` (UUID kept, 7. Rename). The
 * `executor` is checked against Code (`catalog`) before any statement is produced.
 */
export function getFunctionRegistryUpdate(entry: IFunctionRegistryEntry, catalog: IFunctionExecutorCatalog): { readonly sql: string; readonly params: readonly (string | number | null)[] } {
	validateFunctionRegistryExecutors([entry], catalog);
	const row = encodeFunctionRegistryRow(entry);
	const columns = storedColumns.filter(column => column !== 'uuid');
	return Object.freeze({
		sql: `UPDATE ${quoteIdentifier(functionRegistryPhysicalTable)} SET ${columns.map(column => `${quoteIdentifier(column)} = ?`).join(', ')} WHERE ${quoteIdentifier('uuid')} = ?`,
		params: Object.freeze([...columns.map(column => row[column] as string | number | null), entry.uuid]),
	});
}

/**
 * Reads every `function_registry` entry from `project.sqlite` in Registry order (by `index`, then
 * UUID) for the `Registry Load` / `Function Scan` steps of Open. Each stored row is validated,
 * function UUIDs must be unique and every `executor` must exist in Code (`catalog`).
 */
export async function readFunctionRegistry(database: IProjectSqliteStatements, catalog: IFunctionExecutorCatalog): Promise<readonly IFunctionRegistryEntry[]> {
	assertProjectSqliteAccess(ProjectSqliteAccessor.Authoring);
	const rows = await database.all(`SELECT ${storedColumns.map(quoteIdentifier).join(', ')} FROM ${quoteIdentifier(functionRegistryPhysicalTable)}`);
	const entries = rows.map(decodeFunctionRegistryRow).sort(compareTableRegistryOrder);
	validateFunctionRegistry(entries);
	validateFunctionRegistryExecutors(entries, catalog);
	return Object.freeze(entries);
}

// #endregion
