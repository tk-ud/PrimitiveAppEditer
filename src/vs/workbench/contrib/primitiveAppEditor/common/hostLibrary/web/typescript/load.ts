/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - browser Host Library, TypeScript: Load (library.host-browser-typescript)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (4. Host Contract: Load)
 *  Boundary: App Editer.md (22. Runtime Contract: Load, 31. Generated Function Runtime: Frontend Runtime Host Load)
 *  Imports only this directory and the typescript Runtime Library.
 *--------------------------------------------------------------------------------------------*/

import { IApplicationDefinitionTable, initialStateEntityOf, initialStateRowsOf, runtimeDefinitionOf } from '../../../runtimeLibrary/typescript/application.js';
import { IRuntimeDefinition, IRuntimeEntityInput, persistenceOperationOf, validateTables } from '../../../runtimeLibrary/typescript/definition.js';
import { RuntimePrimitiveTable } from '../../../runtimeLibrary/typescript/load.js';
import { Runtime } from '../../../runtimeLibrary/typescript/runtime.js';
import { isRecord, loadReject, messageOf } from '../../../runtimeLibrary/typescript/support.js';
import { FrontendRuntimeHost, IRuntimeClock, IRuntimeFrameScheduler } from './host.js';
import { IRuntimePersistenceTransport } from './persistence.js';

/**
 * ```text
 * Load (once per Host)
 *   application.definition.json -> the frontend Runtime Definition (the Runtime Library builds the Execution Plan)
 *   required capabilities       -> runtime.frame_loop: a clock and a display-frame scheduler
 *                                  persistence.remote: a persistence transport, when a frontend Save / Load Binding exists
 *   Initial State               -> every row the frontend Plan or a Renderer Binding addresses, read once by the Application's loader
 *   any failure                 -> RuntimeLibraryError (kind 'load'): the promise rejects and no Runtime starts
 * ```
 */

const CONTEXT = 'frontend';

export const HOST_LIBRARY_ID = 'host-browser-typescript';

/** One row of the Initial State and the Function / Renderer Bindings that address it. */
export interface IInitialStateRow {
	readonly table: IApplicationDefinitionTable;
	readonly row_uuid: string;
	readonly bindings: readonly string[];
}

export interface IBrowserHostOptions {
	/** The parsed application.definition.json. */
	readonly definition: unknown;
	/** Executor Resolve: executor -> typescript implementation of the integrated Primitive Library. */
	readonly primitives: RuntimePrimitiveTable;
	/** Reads one row as column name -> value; undefined when the row does not exist. Called once per row, and only by the Load. */
	readonly readInitialRow: (row: IInitialStateRow) => Promise<Readonly<Record<string, unknown>> | undefined>;
	/** Required when a Save / Load Binding runs in the frontend (createPersistenceTransport). */
	readonly persistence?: IRuntimePersistenceTransport;
	/** Default: performance.now. */
	readonly clock?: IRuntimeClock;
	/** Default: requestAnimationFrame / cancelAnimationFrame. */
	readonly scheduler?: IRuntimeFrameScheduler;
	readonly onListenerError?: (error: unknown) => void;
}

/** Loads the frontend Runtime and returns its stopped Host. */
export async function loadBrowserHost(options: IBrowserHostOptions): Promise<FrontendRuntimeHost> {
	const definition = runtimeDefinitionOf(options.definition, CONTEXT);
	const clock = options.clock ?? browserClock();
	const scheduler = options.scheduler ?? browserScheduler();
	if (!clock || !scheduler) {
		throw unavailable('runtime.frame_loop');
	}
	const persistent = persistenceBindings(definition);
	if (persistent.length > 0 && !options.persistence) {
		throw unavailable('persistence.remote', persistent);
	}
	validateTables(definition.tables);
	const entities: IRuntimeEntityInput[] = [];
	for (const row of initialStateRows(options.definition, definition)) {
		entities.push(initialStateEntityOf(row.table, row.row_uuid, await readRow(options, row)));
	}
	const runtime = new Runtime(definition, { entities }, { primitives: options.primitives, context: CONTEXT });
	return new FrontendRuntimeHost(runtime, {
		clock,
		scheduler,
		persistence: persistent.length > 0 ? options.persistence : undefined,
		onListenerError: options.onListenerError,
	});
}

function unavailable(capability: string, bindings: readonly string[] = []) {
	return loadReject(`host capability unavailable: context ${CONTEXT}, capability ${capability}, library ${HOST_LIBRARY_ID}`, bindings);
}

/** What the Library uses of the browser for frames. Typed here because not every compilation of this source has the DOM types. */
interface IBrowserFrames {
	readonly performance?: { now(): number };
	readonly requestAnimationFrame?: (callback: () => void) => number;
	readonly cancelAnimationFrame?: (handle: number) => void;
}

const browser = globalThis as unknown as IBrowserFrames;

function browserClock(): IRuntimeClock | undefined {
	const performance = browser.performance;
	return performance && { now: () => performance.now() };
}

function browserScheduler(): IRuntimeFrameScheduler | undefined {
	if (!browser.requestAnimationFrame || !browser.cancelAnimationFrame) {
		return undefined;
	}
	// Called on the global object: the browser refuses another receiver.
	return { request: callback => browser.requestAnimationFrame!(() => callback()), cancel: handle => browser.cancelAnimationFrame!(handle as number) };
}

const list = (value: unknown): readonly unknown[] => Array.isArray(value) ? value : [];
const sameUuid = (a: unknown, b: string) => typeof a === 'string' && a.toLowerCase() === b;

/** The Save / Load Bindings of the frontend. */
function persistenceBindings(definition: IRuntimeDefinition): readonly string[] {
	const functions = list(definition.functions).filter(isRecord).filter(({ executor }) => typeof executor === 'string' && persistenceOperationOf(executor) !== undefined);
	return list(definition.bindings).filter(isRecord)
		.filter(({ execution, function: reference }) => isRecord(execution) && list(execution.contexts).includes(CONTEXT)
			&& isRecord(reference) && typeof reference.uuid === 'string' && functions.some(({ uuid }) => sameUuid(uuid, (reference.uuid as string).toLowerCase())))
		.map(({ uuid }) => String(uuid));
}

/** The rows the frontend Plan and the Renderer Bindings address (Renderers draw the Runtime State), each once, sorted by table / row. */
function initialStateRows(application: unknown, definition: IRuntimeDefinition): readonly IInitialStateRow[] {
	const rows = new Map<string, { readonly table_uuid: string; readonly row_uuid: string; readonly bindings: Set<string> }>();
	const add = (table: string, row: string, bindings: readonly string[]) => {
		const table_uuid = table.toLowerCase();
		const row_uuid = row.toLowerCase();
		const key = `${table_uuid}/${row_uuid}`;
		const entry = rows.get(key) ?? { table_uuid, row_uuid, bindings: new Set<string>() };
		bindings.forEach(binding => entry.bindings.add(binding.toLowerCase()));
		rows.set(key, entry);
	};
	for (const { table_uuid, row_uuid, bindings } of initialStateRowsOf(definition, CONTEXT)) {
		add(table_uuid, row_uuid, bindings);
	}
	const sections = isRecord(application) && isRecord(application.bindings) ? application.bindings : {};
	for (const renderer of list(sections.renderers).filter(isRecord)) {
		for (const bound of isRecord(renderer.bindings) ? Object.values(renderer.bindings) : []) {
			const address = isRecord(bound) ? bound.address : undefined;
			if (isRecord(address) && typeof address.table_uuid === 'string' && typeof address.row_uuid === 'string') {
				add(address.table_uuid, address.row_uuid, [String(renderer.uuid)]);
			}
		}
	}
	return [...rows].sort(([a], [b]) => a < b ? -1 : 1).map(([, { table_uuid, row_uuid, bindings }]) => {
		const table = definition.tables.find(({ uuid }) => sameUuid(uuid, table_uuid));
		if (!table) {
			throw loadReject(`table '${table_uuid}' of row '${row_uuid}' is not in the Application Definition`, [...bindings].sort());
		}
		return { table: table as IApplicationDefinitionTable, row_uuid, bindings: [...bindings].sort() };
	});
}

async function readRow({ readInitialRow }: IBrowserHostOptions, row: IInitialStateRow): Promise<Readonly<Record<string, unknown>>> {
	let reason: string;
	try {
		const values = await readInitialRow(row);
		if (isRecord(values)) {
			return values;
		}
		reason = values === undefined ? 'the row does not exist' : 'the loader returned no row values';
	} catch (error) {
		reason = messageOf(error);
	}
	throw loadReject(`Initial State row '${row.row_uuid}' of table '${row.table.name}': ${reason}`, row.bindings);
}
