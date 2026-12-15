/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime Library, TypeScript: application.definition.json input (build.generated-runtime-integration)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Generated Function Runtime: Context Plan / Load)
 *  Boundary: App Editer.md (22. Runtime Contract: Load, 24. Runtime State)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IRuntimeDefinition, IRuntimeEntityInput, RuntimeExecutionContext } from './definition.js';
import { isRecord, loadReject } from './support.js';

/**
 * ```text
 * application.definition.json (the Application Definition the Build serializes)
 *   tables              -> Runtime tables (the row identity column, which has no Registry uuid, is not addressable)
 *   functions           -> the function_registry entries the Context's Bindings reference
 *   bindings.functions  -> Runtime bindings (every Binding; Load builds the Context Plan from their execution.contexts)
 *   bindings.dependencies -> Runtime dependencies
 * Initial State rows = the rows the Context's Bindings address (state sources and targets), read once by the Host at Load
 * ```
 *
 * Only the input is reshaped: nothing is validated, completed or ordered here. Load (Validate -> Executor Resolve ->
 * Constructor Bind -> Runtime Address Resolve -> Execution Plan) applies every rule, so a Definition the Build accepted is
 * Loaded and anything else is a Load reject. The Host never builds a Plan, resolves a Source or merges a target itself.
 */

/** One table of `application.definition.json` (PostgreSQL projection): `uuid` is the Registry uuid of the table / column. */
export interface IApplicationDefinitionTable {
	readonly uuid: string;
	readonly schema: string;
	readonly name: string;
	readonly columns: readonly { readonly uuid: string | null; readonly name: string; readonly kind: string }[];
}

/** One row the Initial State needs: the Bindings of the Context that address it (state source or target), sorted. */
export interface IRuntimeInitialStateRow {
	readonly table_uuid: string;
	readonly row_uuid: string;
	readonly bindings: readonly string[];
}

const lower = (value: unknown): unknown => typeof value === 'string' ? value.toLowerCase() : value;

function member(value: Record<string, unknown>, name: string): unknown {
	return Object.prototype.hasOwnProperty.call(value, name) ? value[name] : undefined;
}

function runsIn(binding: unknown, context: RuntimeExecutionContext): boolean {
	if (!isRecord(binding) || !isRecord(binding.execution)) {
		return false;
	}
	const contexts = binding.execution.contexts;
	return Array.isArray(contexts) && contexts.includes(context);
}

/**
 * The Runtime Definition of `context` read from `application.definition.json`. A malformed file is passed on as is so Load
 * rejects it with its own message; only a file that is not an object is rejected here.
 */
export function runtimeDefinitionOf(application: unknown, context: RuntimeExecutionContext): IRuntimeDefinition {
	if (!isRecord(application)) {
		throw loadReject('application definition must be an object');
	}
	const bindingSection = member(application, 'bindings');
	const bindings = isRecord(bindingSection) ? member(bindingSection, 'functions') : undefined;
	const dependencies = isRecord(bindingSection) ? member(bindingSection, 'dependencies') : undefined;
	const tables = member(application, 'tables');
	const functions = member(application, 'functions');
	const referenced = new Set<unknown>((Array.isArray(bindings) ? bindings : [])
		.filter(binding => runsIn(binding, context))
		.map(binding => isRecord(binding.function) ? lower(binding.function.uuid) : undefined));
	return {
		tables: (Array.isArray(tables) ? tables.map(table => isRecord(table) && Array.isArray(table.columns)
			? { ...table, columns: table.columns.filter(column => !(isRecord(column) && column.uuid === null)) }
			: table) : tables) as IRuntimeDefinition['tables'],
		functions: (Array.isArray(functions) ? functions.filter(entry => isRecord(entry) && referenced.has(lower(entry.uuid))) : functions) as IRuntimeDefinition['functions'],
		bindings: bindings as IRuntimeDefinition['bindings'],
		dependencies: dependencies as IRuntimeDefinition['dependencies'],
	};
}

/** The rows the Bindings of `context` address (state sources of inputs / parameters and targets), sorted by table / row. */
export function initialStateRowsOf(definition: IRuntimeDefinition, context: RuntimeExecutionContext): readonly IRuntimeInitialStateRow[] {
	const rows = new Map<string, { table_uuid: string; row_uuid: string; bindings: Set<string> }>();
	const add = (address: unknown, binding: string) => {
		if (!isRecord(address) || typeof address.table_uuid !== 'string' || typeof address.row_uuid !== 'string') {
			return;
		}
		const table_uuid = address.table_uuid.toLowerCase();
		const row_uuid = address.row_uuid.toLowerCase();
		const key = `${table_uuid}/${row_uuid}`;
		const row = rows.get(key) ?? { table_uuid, row_uuid, bindings: new Set<string>() };
		row.bindings.add(binding);
		rows.set(key, row);
	};
	for (const binding of Array.isArray(definition.bindings) ? definition.bindings as readonly unknown[] : []) {
		if (!runsIn(binding, context) || !isRecord(binding)) {
			continue;
		}
		const uuid = String(lower(binding.uuid));
		for (const field of ['inputs', 'parameters']) {
			const args = binding[field];
			for (const argument of isRecord(args) ? Object.values(args) : []) {
				if (isRecord(argument) && argument.source === 'state') {
					add(argument.address, uuid);
				}
			}
		}
		if (isRecord(binding.target)) {
			add(binding.target.address, uuid);
		}
	}
	return [...rows.values()]
		.sort((a, b) => a.table_uuid < b.table_uuid ? -1 : a.table_uuid > b.table_uuid ? 1 : a.row_uuid < b.row_uuid ? -1 : a.row_uuid > b.row_uuid ? 1 : 0)
		.map(row => ({ table_uuid: row.table_uuid, row_uuid: row.row_uuid, bindings: [...row.bindings].sort() }));
}

/**
 * One Initial State entity from a row read through the generated Table read API (values keyed by column name): every column
 * with a Registry uuid that the row carries becomes a property keyed by `column_uuid`.
 */
export function initialStateEntityOf(table: IApplicationDefinitionTable, row_uuid: string, values: Readonly<Record<string, unknown>>): IRuntimeEntityInput {
	const properties: Record<string, unknown> = {};
	for (const column of table.columns) {
		if (column.uuid !== null && Object.prototype.hasOwnProperty.call(values, column.name)) {
			properties[column.uuid.toLowerCase()] = values[column.name];
		}
	}
	return { table_uuid: table.uuid.toLowerCase(), row_uuid: row_uuid.toLowerCase(), properties };
}
