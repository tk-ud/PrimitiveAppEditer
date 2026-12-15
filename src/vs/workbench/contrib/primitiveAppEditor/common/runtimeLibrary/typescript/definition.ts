/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime Library, TypeScript: Application Definition input and Validate (runtime.library-typescript)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (22. Runtime Contract: Load, 31. Generated Function Runtime)
 *  Boundary: App Editer.md (14. function_registry, 15. Registry Conformance, 19. Function Binding / Source / Execution Context,
 *  20. Function Dependency, 21. Merge Dispatch, 17. Persistence Primitive)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { hasOwn, isFiniteNumberArray, isJsonValue, isRecord, isUuid, loadReject } from './support.js';

/**
 * ```text
 * Runtime Contract input (Host independent)
 *   = Application Definition: table_registry (address resolve) / function_registry / function_binding / function_dependency
 *   + Initial State (the entity values at Load)
 * ```
 *
 * The Definition is the Application Definition the Build serializes (`application.definition.json`); entries may carry
 * more members (created_at, label, ...) than the Runtime reads. Validate applies the same rules as the Editor's Function
 * Registry / Function Binding / Function Dependency models and the Build Validation: a Definition the Build accepted is
 * never rejected here, and anything that would be rejected there is a Load reject here (nothing is guessed or completed).
 */

// #region Input

export interface IRuntimeAddress {
	readonly table_uuid: string;
	readonly row_uuid: string;
	readonly column_uuid: string;
}

export interface IRuntimeTableInput {
	readonly uuid: string;
	readonly name: string;
	readonly columns: readonly { readonly uuid: string; readonly name: string; readonly kind: string }[];
}

export interface IRuntimeArgumentDefinition {
	readonly name: string;
	readonly kind: string;
	readonly default?: unknown;
}

export interface IRuntimeFunctionInput {
	readonly uuid: string;
	readonly name: string;
	readonly executor: string;
	readonly input?: readonly IRuntimeArgumentDefinition[];
	readonly constructor: readonly IRuntimeArgumentDefinition[];
	readonly parameters?: readonly IRuntimeArgumentDefinition[];
	readonly output: { readonly kind: string };
}

/** One `inputs` / `parameters` element: `source` plus the member that source needs. */
export interface IRuntimeArgument {
	readonly source: RuntimeSource;
	readonly value?: unknown;
	readonly address?: IRuntimeAddress;
	readonly key?: string;
	readonly function_binding_uuid?: string;
}

export interface IRuntimeBindingInput {
	readonly uuid: string;
	readonly index: number;
	readonly function: { readonly uuid: string };
	readonly constructor: Readonly<Record<string, unknown>>;
	readonly execution: { readonly kind: string; readonly contexts?: readonly string[] };
	readonly inputs?: Readonly<Record<string, IRuntimeArgument>>;
	readonly parameters?: Readonly<Record<string, IRuntimeArgument>>;
	readonly target: { readonly address: IRuntimeAddress; readonly merge: { readonly kind: string } };
}

export interface IRuntimeDependencyInput {
	readonly uuid: string;
	readonly source_binding: { readonly uuid: string };
	readonly target_binding: { readonly uuid: string };
	readonly target_input: { readonly name: string };
}

/** The Application Definition subset the Runtime reads. */
export interface IRuntimeDefinition {
	readonly tables: readonly IRuntimeTableInput[];
	readonly functions: readonly IRuntimeFunctionInput[];
	readonly bindings: readonly IRuntimeBindingInput[];
	readonly dependencies: readonly IRuntimeDependencyInput[];
}

/** One entity of the Initial State: property values keyed by `column_uuid`. */
export interface IRuntimeEntityInput {
	readonly table_uuid: string;
	readonly row_uuid: string;
	readonly properties: Readonly<Record<string, unknown>>;
}

/** The entity values at Load (Editor = Raw Data, generated Application = the Load of 31. Generated Function Runtime). */
export interface IRuntimeInitialState {
	readonly entities: readonly IRuntimeEntityInput[];
}

// #endregion

// #region Vocabulary

export type RuntimeSource = 'constant' | 'state' | 'input' | 'time' | 'progress' | 'event' | 'function_output';
export type RuntimeExecutionKind = 'tick' | 'event' | 'input';
export type RuntimeExecutionContext = 'frontend' | 'backend';
export type RuntimeMergeKind = 'overwrite' | 'overlay';

export const runtimeSources: readonly RuntimeSource[] = Object.freeze(['constant', 'state', 'input', 'time', 'progress', 'event', 'function_output']);
export const runtimeExecutionKinds: readonly RuntimeExecutionKind[] = Object.freeze(['tick', 'event', 'input']);
export const runtimeExecutionContexts: readonly RuntimeExecutionContext[] = Object.freeze(['frontend', 'backend']);
export const runtimeMergeKinds: readonly RuntimeMergeKind[] = Object.freeze(['overwrite', 'overlay']);

/** Save / Load (17. Persistence Primitive): the Core Primitive executors that issue a Persistence Request. */
export type RuntimePersistenceOperation = 'save' | 'load';

const persistenceExecutors: Readonly<Record<string, RuntimePersistenceOperation>> = Object.freeze({ Save: 'save', Load: 'load' });

export function persistenceOperationOf(executor: string): RuntimePersistenceOperation | undefined {
	return hasOwn(persistenceExecutors, executor) ? persistenceExecutors[executor] : undefined;
}

// #endregion

// #region Validated model

export interface IRuntimeTable {
	readonly uuid: string;
	readonly name: string;
	readonly columns: readonly { readonly uuid: string; readonly name: string; readonly kind: string }[];
}

export interface IRuntimeFunction {
	readonly uuid: string;
	readonly name: string;
	readonly executor: string;
	readonly input: readonly IRuntimeArgumentDefinition[];
	readonly constructor: readonly IRuntimeArgumentDefinition[];
	readonly parameters: readonly IRuntimeArgumentDefinition[];
	readonly output: { readonly kind: string };
}

export interface IRuntimeBinding {
	readonly uuid: string;
	readonly index: number;
	readonly function: { readonly uuid: string };
	readonly constructor: Readonly<Record<string, unknown>>;
	readonly execution: { readonly kind: RuntimeExecutionKind; readonly contexts?: readonly RuntimeExecutionContext[] };
	readonly inputs: Readonly<Record<string, IRuntimeArgument>>;
	readonly parameters: Readonly<Record<string, IRuntimeArgument>>;
	readonly target: { readonly address: IRuntimeAddress; readonly merge: { readonly kind: RuntimeMergeKind } };
}

export interface IRuntimeDependency {
	readonly uuid: string;
	readonly source_binding: { readonly uuid: string };
	readonly target_binding: { readonly uuid: string };
	readonly target_input: { readonly name: string };
}

// #endregion

// #region Validate

function requireText(value: unknown, what: string, bindings: readonly string[] = []): string {
	if (typeof value !== 'string' || value === '') {
		throw loadReject(`${what} must be non-empty text`, bindings);
	}
	return value;
}

function requireUuid(value: unknown, what: string, bindings: readonly string[] = []): string {
	if (!isUuid(value)) {
		throw loadReject(`${what} must be a UUID`, bindings);
	}
	return value.toLowerCase();
}

function requireList(value: unknown, what: string): readonly unknown[] {
	if (!Array.isArray(value)) {
		throw loadReject(`${what} must be a list`);
	}
	return value;
}

/** table_registry: Machine Identity of the table and of every column (address resolve only). */
export function validateTables(raw: unknown): readonly IRuntimeTable[] {
	return Object.freeze(requireList(raw, 'definition tables').map((table, i) => {
		if (!isRecord(table)) {
			throw loadReject(`table [${i}] must be an object`);
		}
		const uuid = requireUuid(table.uuid, `table [${i}] uuid`);
		const name = requireText(table.name, `table '${uuid}' name`);
		const seen = new Set<string>();
		const columns = requireList(table.columns, `table '${name}' columns`).map((column, j) => {
			if (!isRecord(column)) {
				throw loadReject(`table '${name}' column [${j}] must be an object`);
			}
			const columnUuid = requireUuid(column.uuid, `table '${name}' column [${j}] uuid`);
			if (seen.has(columnUuid)) {
				throw loadReject(`table '${name}': duplicate column uuid '${columnUuid}'`);
			}
			seen.add(columnUuid);
			return Object.freeze({ uuid: columnUuid, name: requireText(column.name, `table '${name}' column name`), kind: requireText(column.kind, `table '${name}' column kind`) });
		});
		return Object.freeze({ uuid, name, columns: Object.freeze(columns) });
	}));
}

function validateArgumentDefinitions(list: unknown, field: 'input' | 'constructor' | 'parameters', allowDefault: boolean, where: string): readonly IRuntimeArgumentDefinition[] {
	if (list === undefined) {
		return Object.freeze([]);
	}
	if (!Array.isArray(list)) {
		throw loadReject(`${where}: ${field} must be a list`);
	}
	const names = new Set<string>();
	return Object.freeze(list.map(item => {
		if (!isRecord(item)) {
			throw loadReject(`${where}: every ${field} element must be an object`);
		}
		const name = requireText(item.name, `${where} ${field} name`);
		const kind = requireText(item.kind, `${where} ${field} '${name}' kind`);
		if (names.has(name)) {
			throw loadReject(`${where}: duplicate ${field} name '${name}'`);
		}
		names.add(name);
		if (item.default !== undefined) {
			if (!allowDefault) {
				throw loadReject(`${where} ${field} '${name}': input has no default`);
			}
			if (!isJsonValue(item.default)) {
				throw loadReject(`${where} ${field} '${name}': default must be a JSON value`);
			}
			return Object.freeze({ name, kind, default: item.default });
		}
		return Object.freeze({ name, kind });
	}));
}

/** function_registry entries (14): identity, executor text, `{ name, kind, default? }` lists with unique names, output kind. */
export function validateFunctions(raw: unknown): readonly IRuntimeFunction[] {
	return Object.freeze(requireList(raw, 'definition functions').map((entry, i) => {
		if (!isRecord(entry)) {
			throw loadReject(`function [${i}] must be an object`);
		}
		if (typeof entry.name !== 'string' || entry.name.trim() === '' || entry.name !== entry.name.trim()) {
			throw loadReject(`function [${i}]: name (Human Identifier) is required, without leading or trailing whitespace`);
		}
		const name = entry.name;
		const uuid = requireUuid(entry.uuid, `function '${name}' uuid`);
		const where = `function '${name}'`;
		const executor = requireText(entry.executor, `${where} executor`);
		if (!isRecord(entry.output)) {
			throw loadReject(`${where}: output must be an object with a kind`);
		}
		const output = Object.freeze({ kind: requireText(entry.output.kind, `${where} output kind`) });
		return Object.freeze({
			uuid,
			name,
			executor,
			input: validateArgumentDefinitions(entry.input, 'input', false, where),
			constructor: validateArgumentDefinitions(hasOwn(entry, 'constructor') ? entry.constructor : undefined, 'constructor', true, where),
			parameters: validateArgumentDefinitions(entry.parameters, 'parameters', true, where),
			output,
		});
	}));
}

function validateAddress(raw: unknown, where: string, bindings: readonly string[]): IRuntimeAddress {
	if (!isRecord(raw)) {
		throw loadReject(`${where}: address must be an object`, bindings);
	}
	for (const key of Object.keys(raw)) {
		if (key !== 'table_uuid' && key !== 'row_uuid' && key !== 'column_uuid') {
			throw loadReject(`${where}: address has unknown member '${key}'`, bindings);
		}
	}
	return Object.freeze({
		table_uuid: requireUuid(raw.table_uuid, `${where} address table_uuid`, bindings),
		row_uuid: requireUuid(raw.row_uuid, `${where} address row_uuid`, bindings),
		column_uuid: requireUuid(raw.column_uuid, `${where} address column_uuid`, bindings),
	});
}

function validateArgument(raw: unknown, where: string, bindings: readonly string[]): IRuntimeArgument {
	if (!isRecord(raw)) {
		throw loadReject(`${where}: must be an object with a source`, bindings);
	}
	const source = raw.source;
	if (!(runtimeSources as readonly unknown[]).includes(source)) {
		throw loadReject(`${where}: source '${String(source)}' is not one of ${runtimeSources.join(' | ')}`, bindings);
	}
	const allowed = new Set<string>(['source']);
	let argument: IRuntimeArgument;
	switch (source as RuntimeSource) {
		case 'constant':
			allowed.add('value');
			if (raw.value === undefined || !isJsonValue(raw.value)) {
				throw loadReject(`${where}: source constant requires a JSON value`, bindings);
			}
			argument = { source: 'constant', value: raw.value };
			break;
		case 'state':
			allowed.add('address');
			argument = { source: 'state', address: validateAddress(raw.address, where, bindings) };
			break;
		case 'function_output':
			allowed.add('function_binding_uuid');
			argument = { source: 'function_output', function_binding_uuid: requireUuid(raw.function_binding_uuid, `${where} function_binding_uuid`, bindings) };
			break;
		case 'input':
		case 'event': {
			allowed.add('key');
			// Key Normalization (19): the canonical key is the text without leading / trailing whitespace.
			const key = typeof raw.key === 'string' ? raw.key.trim() : undefined;
			if (key === undefined || key === '') {
				throw loadReject(`${where}: source ${String(source)} requires a key`, bindings);
			}
			argument = { source: source as RuntimeSource, key };
			break;
		}
		default:
			argument = { source: source as RuntimeSource };
	}
	for (const key of Object.keys(raw)) {
		if (!allowed.has(key)) {
			throw loadReject(`${where}: source ${String(source)} does not take '${key}'`, bindings);
		}
	}
	return Object.freeze(argument);
}

function validateArguments(raw: unknown, field: 'inputs' | 'parameters', where: string, bindings: readonly string[]): Readonly<Record<string, IRuntimeArgument>> {
	if (raw === undefined) {
		return Object.freeze({});
	}
	if (!isRecord(raw)) {
		throw loadReject(`${where}: ${field} must be an object keyed by name`, bindings);
	}
	const result: Record<string, IRuntimeArgument> = {};
	for (const [name, value] of Object.entries(raw)) {
		if (name === '') {
			throw loadReject(`${where}: ${field} name must be non-empty text`, bindings);
		}
		result[name] = validateArgument(value, `${where} ${field} '${name}'`, bindings);
	}
	return Object.freeze(result);
}

/** `execution.contexts` (19. Execution Context): a non-empty set of frontend | backend without duplicates. */
function validateContexts(raw: unknown, where: string, bindings: readonly string[]): readonly RuntimeExecutionContext[] {
	if (!Array.isArray(raw) || raw.length === 0) {
		throw loadReject(`${where}: execution.contexts must name at least one of ${runtimeExecutionContexts.join(' | ')}`, bindings);
	}
	const seen = new Set<string>();
	for (const value of raw) {
		if (!(runtimeExecutionContexts as readonly unknown[]).includes(value) || seen.has(value)) {
			throw loadReject(`${where}: execution context '${String(value)}' is not one of ${runtimeExecutionContexts.join(' | ')} or is duplicated`, bindings);
		}
		seen.add(value);
	}
	return Object.freeze([...raw] as RuntimeExecutionContext[]);
}

/** function_binding entries (19): identity, function reference, constructor JSON values, execution, arguments, target. */
export function validateBindings(raw: unknown): readonly IRuntimeBinding[] {
	return Object.freeze(requireList(raw, 'definition bindings').map((entry, i) => {
		if (!isRecord(entry)) {
			throw loadReject(`binding [${i}] must be an object`);
		}
		const uuid = requireUuid(entry.uuid, `binding [${i}] uuid`);
		const self = [uuid];
		const where = `binding '${uuid}'`;
		if (typeof entry.index !== 'number' || !Number.isSafeInteger(entry.index)) {
			throw loadReject(`${where}: index must be an int`, self);
		}
		if (!isRecord(entry.function)) {
			throw loadReject(`${where}: function must be an object with a uuid`, self);
		}
		const functionUuid = requireUuid(entry.function.uuid, `${where} function uuid`, self);
		const rawConstructor = hasOwn(entry, 'constructor') ? entry.constructor : undefined;
		if (!isRecord(rawConstructor)) {
			throw loadReject(`${where}: constructor must be an object`, self);
		}
		const constructorValues: Record<string, unknown> = {};
		for (const [name, value] of Object.entries(rawConstructor)) {
			if (value === undefined || !isJsonValue(value)) {
				throw loadReject(`${where}: constructor '${name}' must be a JSON value`, self);
			}
			constructorValues[name] = value;
		}
		const execution = entry.execution;
		if (!isRecord(execution) || !(runtimeExecutionKinds as readonly unknown[]).includes(execution.kind)) {
			throw loadReject(`${where}: execution.kind must be one of ${runtimeExecutionKinds.join(' | ')}`, self);
		}
		const contexts = execution.contexts === undefined ? undefined : validateContexts(execution.contexts, where, self);
		if (!isRecord(entry.target)) {
			throw loadReject(`${where}: target must be an object with an address and merge`, self);
		}
		const merge = entry.target.merge;
		if (!isRecord(merge) || !(runtimeMergeKinds as readonly unknown[]).includes(merge.kind)) {
			throw loadReject(`${where}: target merge.kind must be one of ${runtimeMergeKinds.join(' | ')}`, self);
		}
		const kind = execution.kind as RuntimeExecutionKind;
		return Object.freeze({
			uuid,
			index: entry.index,
			function: Object.freeze({ uuid: functionUuid }),
			constructor: Object.freeze(constructorValues),
			execution: Object.freeze(contexts === undefined ? { kind } : { kind, contexts }),
			inputs: validateArguments(entry.inputs, 'inputs', where, self),
			parameters: validateArguments(entry.parameters, 'parameters', where, self),
			target: Object.freeze({
				address: validateAddress(entry.target.address, `${where} target`, self),
				merge: Object.freeze({ kind: merge.kind as RuntimeMergeKind }),
			}),
		});
	}));
}

/** function_dependency entries (20): identity, two distinct binding references, the consuming input name. */
export function validateDependencies(raw: unknown, known: ReadonlySet<string>): readonly IRuntimeDependency[] {
	const ref = (value: unknown, field: string, where: string) => {
		if (!isRecord(value)) {
			throw loadReject(`${where}: ${field} must be an object with a uuid`);
		}
		return Object.freeze({ uuid: requireUuid(value.uuid, `${where} ${field} uuid`) });
	};
	return Object.freeze(requireList(raw, 'definition dependencies').map((entry, i) => {
		if (!isRecord(entry)) {
			throw loadReject(`dependency [${i}] must be an object`);
		}
		const uuid = requireUuid(entry.uuid, `dependency [${i}] uuid`);
		const where = `dependency '${uuid}'`;
		const source = ref(entry.source_binding, 'source_binding', where);
		const target = ref(entry.target_binding, 'target_binding', where);
		if (source.uuid === target.uuid) {
			throw loadReject(`${where}: binding '${source.uuid}' cannot depend on itself (cycle)`, known.has(source.uuid) ? [source.uuid] : []);
		}
		if (!isRecord(entry.target_input) || typeof entry.target_input.name !== 'string' || entry.target_input.name === '') {
			throw loadReject(`${where}: target_input.name must be non-empty text`);
		}
		return Object.freeze({ uuid, source_binding: source, target_binding: target, target_input: Object.freeze({ name: entry.target_input.name }) });
	}));
}

/** Initial State entities: Row identity is unique; each entity names its table. */
export function validateInitialState(raw: unknown): readonly IRuntimeEntityInput[] {
	if (!isRecord(raw)) {
		throw loadReject('initial state must be an object with entities');
	}
	const rows = new Set<string>();
	return Object.freeze(requireList(raw.entities, 'initial state entities').map((entity, i) => {
		if (!isRecord(entity) || !isRecord(entity.properties)) {
			throw loadReject(`initial state entity [${i}] must be an object with properties`);
		}
		const table_uuid = requireUuid(entity.table_uuid, `initial state entity [${i}] table_uuid`);
		const row_uuid = requireUuid(entity.row_uuid, `initial state entity [${i}] row_uuid`);
		if (rows.has(row_uuid)) {
			throw loadReject(`initial state: row '${row_uuid}' is loaded twice (Row identity must be unique)`);
		}
		rows.add(row_uuid);
		return Object.freeze({ table_uuid, row_uuid, properties: entity.properties });
	}));
}

// #endregion

// #region Registry Conformance (15)

const kindValueChecks: Readonly<Record<string, (value: unknown) => boolean>> = Object.freeze({
	int: (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value),
	double: (value: unknown) => typeof value === 'number' && Number.isFinite(value),
	float: (value: unknown) => typeof value === 'number' && Number.isFinite(value),
	bool: (value: unknown) => typeof value === 'boolean',
	text: (value: unknown) => typeof value === 'string',
	json: (value: unknown) => value !== undefined && isJsonValue(value),
	vector: (value: unknown) => isFiniteNumberArray(value) && value.length > 0,
	quaternion: (value: unknown) => isFiniteNumberArray(value) && value.length === 4,
});

function isValueOfKind(kind: string, value: unknown): boolean {
	return hasOwn(kindValueChecks, kind) && kindValueChecks[kind](value);
}

/** The Function Definition Contract of a Code Primitive as far as the Registry must conform to it. */
export interface IRuntimePrimitiveContract {
	readonly executor: string;
	readonly input: readonly { readonly name: string; readonly kind: string }[];
	readonly constructor: readonly IRuntimeArgumentDefinition[];
	readonly parameters: readonly IRuntimeArgumentDefinition[];
	readonly output: { readonly kind: string };
	readonly kindVariables?: Readonly<Record<string, readonly string[]>>;
}

/**
 * Registry Conformance of one entry against its Code Primitive contract: same name set and kind per name for input /
 * constructor / parameters, equal output kind, a given default is a value of its kind, every Kind Variable resolved to
 * one allowed kind. Returns the violations (empty = conforming) and the resolved Kind Variables.
 */
export function checkConformance(entry: IRuntimeFunction, contract: IRuntimePrimitiveContract): { readonly violations: readonly string[]; readonly kinds: Readonly<Record<string, string>> } {
	const violations: string[] = [];
	const variables = contract.kindVariables ?? {};
	const resolved: Record<string, string> = {};
	const conformKind = (expected: string, actual: string, at: string): boolean => {
		if (!hasOwn(variables, expected)) {
			if (actual !== expected) {
				violations.push(`${at}: kind '${actual}' does not match the Code Primitive kind '${expected}'`);
				return false;
			}
			return true;
		}
		if (!variables[expected].includes(actual)) {
			violations.push(`${at}: kind '${actual}' is not an allowed kind of Kind Variable ${expected}`);
			return false;
		}
		if (resolved[expected] === undefined) {
			resolved[expected] = actual;
		} else if (resolved[expected] !== actual) {
			violations.push(`${at}: Kind Variable ${expected} is resolved to '${actual}' but already to '${resolved[expected]}'`);
			return false;
		}
		return true;
	};
	for (const field of ['input', 'constructor', 'parameters'] as const) {
		const expected = new Map<string, IRuntimeArgumentDefinition>(contract[field].map(item => [item.name, item]));
		const actual = new Map<string, IRuntimeArgumentDefinition>(entry[field].map(item => [item.name, item]));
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
			if (conformKind(contractItem.kind, item.kind, `${field} '${name}'`) && item.default !== undefined && !isValueOfKind(item.kind, item.default)) {
				violations.push(`${field} '${name}': default is not a ${item.kind} value`);
			}
		}
	}
	conformKind(contract.output.kind, entry.output.kind, 'output');
	return { violations: Object.freeze(violations), kinds: Object.freeze(resolved) };
}

// #endregion
