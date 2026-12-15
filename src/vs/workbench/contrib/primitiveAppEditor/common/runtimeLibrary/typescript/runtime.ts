/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime Library, TypeScript: Runtime instance (runtime.library-typescript)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (22. Runtime Contract, 31. Generated Function Runtime)
 *  Boundary: App Editer.md (24. Runtime State)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IRuntimeDefinition, IRuntimeInitialState } from './definition.js';
import { executeFrame, IRuntimeFrameInput, IRuntimeFrameResult } from './frame.js';
import { IRuntimeLoaded, IRuntimeLoadOptions, IRuntimePlanStep, loadRuntime } from './load.js';
import { detach } from './support.js';

/**
 * ```text
 * Runtime Contract (Host independent)
 *   input  = Application Definition + Initial State + Frame Input sequence
 *   output = per frame: Frame Result + Next State, or a frame reject (Runtime State unchanged)
 * ```
 *
 * A Runtime holds one transient Runtime State (24): it never reads or writes Storage after Load. Hosts (the Frontend
 * Runtime Host, tests, deterministic replay) drive it frame by frame; it holds no clock and no scheduler.
 */

/** Next State as the Runtime exposes it: a detached copy, never aliasing Runtime Memory. */
export interface IRuntimeStateSnapshot {
	readonly time: number;
	readonly progress: number;
	readonly input: Readonly<Record<string, unknown>>;
	readonly events: readonly unknown[];
	/** Every entity of the Runtime State, in Load order. */
	readonly entities: readonly { readonly table_uuid: string; readonly row_uuid: string; readonly properties: Readonly<Record<string, unknown>> }[];
	/** `functions[binding].output` of every binding that has produced an output. */
	readonly functions: Readonly<Record<string, unknown>>;
}

export class Runtime {

	private readonly loaded: IRuntimeLoaded;
	private committed = 0;

	/** Load (Validate -> Executor Resolve -> Constructor Bind -> Runtime Address Resolve -> Execution Plan). Throws a Load reject. */
	constructor(definition: IRuntimeDefinition, initialState: IRuntimeInitialState, options: IRuntimeLoadOptions) {
		this.loaded = loadRuntime(definition, initialState, options);
	}

	/** The Execution Plan: binding uuids in 20. Order. */
	get plan(): readonly string[] {
		return this.loaded.plan.map((step: IRuntimePlanStep) => step.binding.uuid);
	}

	/** The number of committed frames. */
	get frames(): number {
		return this.committed;
	}

	/** One atomic frame. Throws a frame reject ({@link RuntimeLibraryError} kind `frame`) and leaves the state unchanged. */
	step(frameInput: IRuntimeFrameInput): IRuntimeFrameResult {
		const result = executeFrame(this.loaded.memory, this.loaded.plan, frameInput);
		this.committed++;
		return result;
	}

	/** The current Runtime State (detached). */
	get state(): IRuntimeStateSnapshot {
		const memory = this.loaded.memory;
		const functions: Record<string, unknown> = {};
		for (const [uuid, output] of memory.outputs) {
			if (output !== undefined) {
				functions[uuid] = detach(output);
			}
		}
		return {
			time: memory.time,
			progress: memory.progress,
			input: detach(memory.input),
			events: detach(memory.events),
			entities: [...memory.entities].map(([row_uuid, entity]) => ({ table_uuid: entity.table_uuid, row_uuid, properties: detach(Object.fromEntries(entity.properties)) })),
			functions,
		};
	}
}
