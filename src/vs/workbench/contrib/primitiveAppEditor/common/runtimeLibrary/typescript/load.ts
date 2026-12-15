/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime Library, TypeScript: Load (runtime.library-typescript)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (22. Runtime Contract: Load, 31. Generated Function Runtime)
 *  Boundary: App Editer.md (19. Execution Context, 20. Order, 23. Runtime Addressing, 17. Primitive Library Registry)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import {
	checkConformance, IRuntimeAddress, IRuntimeBinding, IRuntimeDefinition, IRuntimeDependency, IRuntimeFunction, IRuntimeInitialState,
	IRuntimePrimitiveContract, IRuntimeTable, persistenceOperationOf, RuntimeExecutionContext, RuntimePersistenceOperation, runtimeExecutionContexts,
	validateBindings, validateDependencies, validateFunctions, validateInitialState, validateTables,
} from './definition.js';
import { compareText, detach, hasOwn, loadReject } from './support.js';

/**
 * ```text
 * Load = Validate -> Executor Resolve -> Constructor Bind -> Runtime Address Resolve -> Execution Plan
 * ```
 *
 * Executor Resolve goes through the Primitive Library typescript implementations: the Host passes the table
 * `executor -> implementation` (17. Primitive Library Registry Resolve (executor, typescript)); an executor without an
 * implementation is a Load reject and no other implementation is used. Every stage rejects instead of completing, so a
 * returned plan is fully resolved and a frame has nothing left to look up. Nothing is written unless Load succeeds.
 */

/** A Primitive Library typescript implementation as the Runtime calls it (the shape of `IPrimitiveImplementation`). */
export interface IRuntimePrimitive {
	readonly definition: IRuntimePrimitiveContract;
	evaluate(args: Readonly<Record<string, unknown>>, kinds: Readonly<Record<string, string>>): unknown;
}

/** `executor -> implementation`: the Primitive Library typescript implementations available to the Runtime. */
export type RuntimePrimitiveTable = ReadonlyMap<string, IRuntimePrimitive>;

export interface IRuntimeLoadOptions {
	readonly primitives: RuntimePrimitiveTable;
	/**
	 * The Execution Context whose Plan is built (31. Generated Function Runtime: the Bindings whose contexts include it and
	 * the dependencies between them). Absent = every Binding (the Editor Preview semantics).
	 */
	readonly context?: RuntimeExecutionContext;
}

/** One property of one entity in Runtime Memory. */
export interface IRuntimeHandle {
	readonly address: IRuntimeAddress;
	get(): unknown;
	set(value: unknown): void;
}

/** One fully resolved node of the Execution Plan. */
export interface IRuntimePlanStep {
	readonly binding: IRuntimeBinding;
	readonly definition: IRuntimeFunction;
	readonly depends_on: readonly string[];
	readonly persistence: RuntimePersistenceOperation | undefined;
	/** Constructor Bind: constructor values and parameter defaults fixed at Load, Kind Variables resolved. */
	invoke(args: Readonly<Record<string, unknown>>): unknown;
	readonly inputs: Readonly<Record<string, IRuntimeHandle>>;
	readonly parameters: Readonly<Record<string, IRuntimeHandle>>;
	readonly target: IRuntimeHandle;
}

/** One entity in Runtime Memory. */
export interface IRuntimeEntity {
	readonly table_uuid: string;
	readonly properties: Map<string, unknown>;
}

/** Runtime State (24): transient memory. Nothing here is read from or written to Storage after Load. */
export interface IRuntimeMemory {
	time: number;
	progress: number;
	input: Record<string, unknown>;
	events: unknown[];
	readonly entities: Map<string, IRuntimeEntity>;
	readonly outputs: Map<string, unknown>;
}

export interface IRuntimeLoaded {
	readonly memory: IRuntimeMemory;
	readonly plan: readonly IRuntimePlanStep[];
}

function sortedBindingsOf(bindings: readonly IRuntimeBinding[]): readonly IRuntimeBinding[] {
	return [...bindings].sort((a, b) => a.index - b.index || compareText(a.uuid, b.uuid));
}

/** Function Binding Validate against the Registry (19): Definition, argument names, defaults, addresses, Merge Dispatch, Save / Load. */
function validateBindingAgainstRegistry(
	binding: IRuntimeBinding,
	functions: readonly IRuntimeFunction[],
	tables: readonly IRuntimeTable[],
	bindings: readonly IRuntimeBinding[],
	primitives: RuntimePrimitiveTable,
): IRuntimeFunction {
	const self = [binding.uuid];
	const where = `binding '${binding.uuid}'`;
	const definition = functions.find(candidate => candidate.uuid === binding.function.uuid);
	if (!definition) {
		throw loadReject(`${where}: function_registry has no function '${binding.function.uuid}' (Missing Definition)`, self);
	}
	const inputNames = new Set(definition.input.map(item => item.name));
	for (const name of Object.keys(binding.inputs)) {
		if (!inputNames.has(name)) {
			throw loadReject(`${where}: function '${definition.name}' has no input '${name}'`, self);
		}
	}
	for (const name of inputNames) {
		if (!hasOwn(binding.inputs, name)) {
			throw loadReject(`${where}: input '${name}' of function '${definition.name}' is not bound`, self);
		}
	}
	const primitive = primitives.get(definition.executor)?.definition;
	for (const field of ['constructor', 'parameters'] as const) {
		const given = binding[field];
		const names = new Set(definition[field].map(item => item.name));
		for (const name of Object.keys(given)) {
			if (!names.has(name)) {
				throw loadReject(`${where}: function '${definition.name}' has no ${field} '${name}'`, self);
			}
		}
		for (const item of definition[field]) {
			const codeDefault = primitive?.[field].find(candidate => candidate.name === item.name)?.default;
			if (item.default === undefined && codeDefault === undefined && !hasOwn(given, item.name)) {
				throw loadReject(`${where}: ${field} '${item.name}' of function '${definition.name}' has no default and is not bound`, self);
			}
		}
	}
	const addresses: [string, IRuntimeAddress][] = [];
	for (const field of ['inputs', 'parameters'] as const) {
		for (const [name, argument] of Object.entries(binding[field])) {
			if (argument.address) {
				addresses.push([`${field} '${name}'`, argument.address]);
			}
		}
	}
	addresses.push(['target', binding.target.address]);
	for (const [field, address] of addresses) {
		const table = tables.find(candidate => candidate.uuid === address.table_uuid);
		if (!table) {
			throw loadReject(`${where}: ${field} address table '${address.table_uuid}' is not in table_registry (Missing Definition)`, self);
		}
		if (!table.columns.some(column => column.uuid === address.column_uuid)) {
			throw loadReject(`${where}: ${field} address column '${address.column_uuid}' is not a column of table '${table.name}' (Missing Definition)`, self);
		}
	}
	if (definition.output.kind === 'json' && binding.target.merge.kind === 'overlay') {
		throw loadReject(`${where}: a json output accepts merge.kind overwrite only`, self);
	}
	const operation = persistenceOperationOf(definition.executor);
	if (operation !== undefined) {
		const key = binding.parameters.key;
		if (key?.source === 'constant' && (typeof key.value !== 'string' || key.value.trim() === '')) {
			throw loadReject(`${where}: parameter 'key' of function '${definition.name}' must be non-empty text (registry.current.key)`, self);
		}
		const kind = operation === 'save' ? 'bool' : 'json';
		const column = tables.find(candidate => candidate.uuid === binding.target.address.table_uuid)!.columns.find(candidate => candidate.uuid === binding.target.address.column_uuid)!;
		if (column.kind !== kind) {
			throw loadReject(`${where}: the target of function '${definition.name}' must be a ${kind} column (got ${column.kind})`, self);
		}
	}
	for (const [field, args] of [['input', binding.inputs], ['parameter', binding.parameters]] as const) {
		for (const [name, argument] of Object.entries(args)) {
			if (argument.source !== 'function_output') {
				continue;
			}
			const producer = bindings.find(candidate => candidate.uuid === argument.function_binding_uuid);
			const producerDefinition = producer && functions.find(candidate => candidate.uuid === producer.function.uuid);
			if (producerDefinition && persistenceOperationOf(producerDefinition.executor) !== undefined) {
				throw loadReject(`${where}: ${field} '${name}' cannot read the function_output of a ${producerDefinition.name} binding`, self);
			}
		}
	}
	return definition;
}

/** Dependency Graph -> Validate (edges, declared function_output, cycle) -> Order (20: dependency first, then index, then uuid). */
function orderPlan(bindings: readonly IRuntimeBinding[], dependencies: readonly IRuntimeDependency[]): readonly { readonly binding: IRuntimeBinding; readonly depends_on: readonly string[] }[] {
	const known = new Set(bindings.map(binding => binding.uuid));
	const name = (uuid: string) => known.has(uuid) ? [uuid] : [];
	const uuids = new Set<string>();
	const consumed = new Set<string>();
	for (const dependency of dependencies) {
		if (uuids.has(dependency.uuid)) {
			throw loadReject(`duplicate dependency uuid '${dependency.uuid}'`);
		}
		uuids.add(dependency.uuid);
		const key = `${dependency.target_binding.uuid}\u0000${dependency.target_input.name}`;
		if (consumed.has(key)) {
			throw loadReject(`input '${dependency.target_input.name}' of binding '${dependency.target_binding.uuid}' already has a dependency`, name(dependency.target_binding.uuid));
		}
		consumed.add(key);
	}
	for (const dependency of dependencies) {
		const where = `dependency '${dependency.uuid}'`;
		if (!known.has(dependency.source_binding.uuid)) {
			throw loadReject(`${where}: function_binding has no source binding '${dependency.source_binding.uuid}' (Missing Definition)`);
		}
		const target = bindings.find(binding => binding.uuid === dependency.target_binding.uuid);
		if (!target) {
			throw loadReject(`${where}: function_binding has no target binding '${dependency.target_binding.uuid}' (Missing Definition)`);
		}
		const argument = hasOwn(target.inputs, dependency.target_input.name) ? target.inputs[dependency.target_input.name] : undefined;
		if (!argument) {
			throw loadReject(`${where}: binding '${target.uuid}' has no input '${dependency.target_input.name}'`, [target.uuid]);
		}
		if (argument.source !== 'function_output' || argument.function_binding_uuid !== dependency.source_binding.uuid) {
			throw loadReject(`${where}: input '${dependency.target_input.name}' of binding '${target.uuid}' is not function_output of binding '${dependency.source_binding.uuid}'`, [target.uuid]);
		}
	}
	for (const binding of bindings) {
		for (const [input, argument] of Object.entries(binding.inputs)) {
			if (argument.source === 'function_output' && !consumed.has(`${binding.uuid}\u0000${input}`)) {
				throw loadReject(`binding '${binding.uuid}': input '${input}' is function_output without a function_dependency`, [binding.uuid]);
			}
		}
	}

	const producers = new Map<string, Set<string>>(bindings.map(binding => [binding.uuid, new Set<string>()]));
	const consumers = new Map<string, Set<string>>(bindings.map(binding => [binding.uuid, new Set<string>()]));
	for (const dependency of dependencies) {
		producers.get(dependency.target_binding.uuid)!.add(dependency.source_binding.uuid);
		consumers.get(dependency.source_binding.uuid)!.add(dependency.target_binding.uuid);
	}
	const byUuid = new Map(bindings.map(binding => [binding.uuid, binding]));
	const remaining = new Map([...producers].map(([uuid, set]) => [uuid, set.size]));
	let ready = sortedBindingsOf(bindings.filter(binding => remaining.get(binding.uuid) === 0));
	const plan: { readonly binding: IRuntimeBinding; readonly depends_on: readonly string[] }[] = [];
	while (ready.length > 0) {
		const binding = ready[0];
		const next = ready.slice(1);
		plan.push(Object.freeze({ binding, depends_on: Object.freeze([...producers.get(binding.uuid)!].sort(compareText)) }));
		for (const consumer of consumers.get(binding.uuid)!) {
			const left = remaining.get(consumer)! - 1;
			remaining.set(consumer, left);
			if (left === 0) {
				next.push(byUuid.get(consumer)!);
			}
		}
		ready = sortedBindingsOf(next);
	}
	if (plan.length !== bindings.length) {
		const cyclic = bindings.filter(binding => remaining.get(binding.uuid)! > 0).map(binding => binding.uuid).sort(compareText);
		throw loadReject(`cycle detected among bindings ${cyclic.map(uuid => `'${uuid}'`).join(', ')}`, cyclic);
	}
	return Object.freeze(plan);
}

/** Runtime Address Resolve: Registry Resolve (table / column) then the Runtime Object (the entity of the row, of that table). */
function resolveHandle(memory: IRuntimeMemory, tables: readonly IRuntimeTable[], address: IRuntimeAddress, where: string, bindings: readonly string[]): IRuntimeHandle {
	const table = tables.find(entry => entry.uuid === address.table_uuid);
	if (!table || !table.columns.some(column => column.uuid === address.column_uuid)) {
		throw loadReject(`${where}: address is not in table_registry (Missing Definition)`, bindings);
	}
	const entity = memory.entities.get(address.row_uuid);
	if (!entity) {
		throw loadReject(`${where}: the Initial State has no entity '${address.row_uuid}' (Missing Runtime Object)`, bindings);
	}
	if (entity.table_uuid !== address.table_uuid) {
		throw loadReject(`${where}: entity '${address.row_uuid}' belongs to table '${entity.table_uuid}', not '${address.table_uuid}'`, bindings);
	}
	return Object.freeze({
		address,
		get: () => entity.properties.get(address.column_uuid),
		set: (value: unknown) => { entity.properties.set(address.column_uuid, value); },
	});
}

function defaultsOf(definition: IRuntimeFunction, primitive: IRuntimePrimitive, field: 'constructor' | 'parameters'): Record<string, unknown> {
	const values: Record<string, unknown> = {};
	for (const item of definition[field]) {
		const value = item.default ?? primitive.definition[field].find(candidate => candidate.name === item.name)?.default;
		if (value !== undefined) {
			values[item.name] = value;
		}
	}
	return values;
}

/**
 * Load: Validate -> Executor Resolve -> Constructor Bind -> Runtime Address Resolve -> Execution Plan, over the Initial
 * State. Throws a Load reject ({@link RuntimeLibraryError} kind `load`); the Runtime does not start.
 */
export function loadRuntime(definition: IRuntimeDefinition, initialState: IRuntimeInitialState, options: IRuntimeLoadOptions): IRuntimeLoaded {
	if (options.context !== undefined && !(runtimeExecutionContexts as readonly string[]).includes(options.context)) {
		throw loadReject(`execution context '${String(options.context)}' is not one of ${runtimeExecutionContexts.join(' | ')}`);
	}
	// Validate: the Definition entries and the Initial State.
	const tables = validateTables(definition.tables);
	const functions = validateFunctions(definition.functions);
	const allBindings = validateBindings(definition.bindings);
	const dependencyEntries = validateDependencies(definition.dependencies, new Set(allBindings.map(binding => binding.uuid)));
	const entities = validateInitialState(initialState);

	// Context Plan (31): the Bindings whose contexts include the Context; a Binding without contexts is not buildable.
	let bindings = allBindings;
	let dependencies = dependencyEntries;
	if (options.context !== undefined) {
		const context = options.context;
		for (const binding of allBindings) {
			if (binding.execution.contexts === undefined) {
				throw loadReject(`binding '${binding.uuid}': execution context undefined`, [binding.uuid]);
			}
		}
		bindings = allBindings.filter(binding => binding.execution.contexts!.includes(context));
		const included = new Set(bindings.map(binding => binding.uuid));
		dependencies = dependencyEntries.filter(dependency => included.has(dependency.target_binding.uuid));
	}

	// Binding identity, Registry Resolve of every Binding.
	const seen = new Set<string>();
	for (const binding of bindings) {
		if (seen.has(binding.uuid)) {
			throw loadReject(`duplicate binding uuid '${binding.uuid}'`);
		}
		seen.add(binding.uuid);
	}
	const definitions = new Map<string, IRuntimeFunction>();
	for (const binding of bindings) {
		definitions.set(binding.uuid, validateBindingAgainstRegistry(binding, functions, tables, bindings, options.primitives));
	}

	// Executor Resolve: function_registry identity, then every executor through the Primitive Library typescript table.
	const functionUuids = new Set<string>();
	for (const entry of functions) {
		if (functionUuids.has(entry.uuid)) {
			throw loadReject(`duplicate function uuid for '${entry.name}'`);
		}
		functionUuids.add(entry.uuid);
	}
	for (const entry of functions) {
		if (!options.primitives.has(entry.executor)) {
			throw loadReject(`function '${entry.name}': executor '${entry.executor}' has no Primitive Library typescript implementation`);
		}
	}
	// Registry Conformance (15) of every referenced entry; Kind Variables resolved for Constructor Bind.
	const kinds = new Map<string, Readonly<Record<string, string>>>();
	for (const entry of new Set(definitions.values())) {
		const conformance = checkConformance(entry, options.primitives.get(entry.executor)!.definition);
		if (conformance.violations.length > 0) {
			throw loadReject(`function '${entry.name}': contract mismatch with Code Primitive '${entry.executor}' (${conformance.violations.join('; ')})`);
		}
		kinds.set(entry.uuid, conformance.kinds);
	}

	// Execution Plan (20. Order).
	const ordered = orderPlan(bindings, dependencies);

	// Initial State -> Runtime Memory.
	const memory: IRuntimeMemory = { time: 0, progress: 0, input: {}, events: [], entities: new Map(), outputs: new Map() };
	for (const entity of entities) {
		memory.entities.set(entity.row_uuid, { table_uuid: entity.table_uuid, properties: new Map(Object.entries(detach(entity.properties))) });
	}

	// Constructor Bind + Runtime Address Resolve.
	const plan = ordered.map(({ binding, depends_on }) => {
		const entry = definitions.get(binding.uuid)!;
		const primitive = options.primitives.get(entry.executor)!;
		const constructorValues = Object.freeze({ ...defaultsOf(entry, primitive, 'constructor'), ...binding.constructor });
		const parameterDefaults = Object.freeze(defaultsOf(entry, primitive, 'parameters'));
		const kindVariables = kinds.get(entry.uuid)!;
		const where = `binding '${binding.uuid}'`;
		const handles = (field: 'inputs' | 'parameters', label: string) => {
			const result: Record<string, IRuntimeHandle> = {};
			for (const [name, argument] of Object.entries(binding[field])) {
				if (argument.source === 'state') {
					result[name] = resolveHandle(memory, tables, argument.address!, `${where} ${label} '${name}'`, [binding.uuid]);
				}
			}
			return Object.freeze(result);
		};
		const step: IRuntimePlanStep = Object.freeze({
			binding,
			definition: entry,
			depends_on,
			persistence: persistenceOperationOf(entry.executor),
			// Executor Dispatch (18): selected by the Registry executor, never by the name.
			invoke: (args: Readonly<Record<string, unknown>>) => primitive.evaluate({ ...constructorValues, ...parameterDefaults, ...args }, kindVariables),
			inputs: handles('inputs', 'input'),
			parameters: handles('parameters', 'parameter'),
			target: resolveHandle(memory, tables, binding.target.address, `${where} target`, [binding.uuid]),
		});
		return step;
	});
	return Object.freeze({ memory, plan: Object.freeze(plan) });
}
