/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Function runtime execution loop (runtime.loop)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (22. Execute, 22. Loop, 22. Persistence Request,
 *  22. Persistence Result Reflection)
 *  Boundary: App Editer.md (24. Runtime State)
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '../../../../base/common/errors.js';
import { Composition } from './authority.js';
import { IPersistencePrimitiveRequest, PersistenceOperation, persistenceOperationOf } from './functionPrimitive.js';
import { FunctionBindingExecutionKind, FunctionBindingSource, IFunctionBindingArgument, IFunctionBindingEntry } from './functionBinding.js';
import { IRuntimeExecutionPlanStep } from './runtimeExecutionPlan.js';
import { IRuntimeState } from './runtimeState.js';
import { isTargetMergeValueKind, ITargetMergeInput, mergeExecutionPlanOutputs, targetMergeKey, targetMergeValueKinds } from './targetMerge.js';

/**
 * ```text
 * Input Capture -> Current State -> Execution Plan -> Function Execute -> Target Merge -> Next State
 *
 * Resolve Input -> Dispatcher -> Value -> Target Buffer -> Merge Policy -> Next State
 * ```
 *
 * One frame reads the Current State only: `state` sources are read before any write of the frame, so
 * the result does not depend on the order in which Targets are committed. Function Outputs are the
 * only values passed within a frame (`function_output`, in Execution Plan order). Values are
 * collected in a Target Buffer, merged by the Binding's Merge Policy and committed as the Next State
 * only after the whole frame succeeded; a rejection leaves the Runtime State unchanged.
 *
 * The loop works on Memory Handles of the Execution Plan: it never queries or writes SQLite, and
 * Frame State is not Persistent Data. Rendering is the consumer of the Next State, not part of the loop.
 *
 * Save / Load (Persistence Primitive) never touch Storage: executing one adds a Persistence Request to the
 * Frame Result (Execution Plan order) and writes nothing to its target and no Function Output. The Runtime
 * Host performs the Storage Operation after the frame and hands the Persistence Results to the next frame's
 * Input Capture, whose Target Merge overwrites each Save / Load binding's target at its Execution Plan
 * position. A rejected frame returns no Frame Result, so its Persistence Requests are discarded.
 */

export class RuntimeLoopError extends Error {
	constructor(message: string) {
		super(`Primitive App Editor runtime loop: ${message}`);
		this.name = 'RuntimeLoopError';
	}
}

/** `Persistence Request { binding_uuid, operation: save | load, key, data? }` issued by a Save / Load binding. */
export interface IRuntimePersistenceRequest extends IPersistencePrimitiveRequest {
	readonly binding_uuid: string;
}

/** Persistence Result status: `ok | failed | not_found` (not_found = no `registry.current` row of the key, Load only). */
export const enum RuntimePersistenceStatus {
	Ok = 'ok',
	Failed = 'failed',
	NotFound = 'not_found',
}

/** `Persistence Result { binding_uuid, operation, key, status, value? }` of the Runtime Host. */
export interface IRuntimePersistenceResult {
	readonly binding_uuid: string;
	readonly operation: PersistenceOperation | string;
	readonly key: string;
	readonly status: RuntimePersistenceStatus | string;
	/** Load `ok`: `registry.current.data` of the key. */
	readonly value?: unknown;
}

/** Input Capture of one frame: `Input / Time / Progress / Event`, plus the Runtime Host's Persistence Results of the previous frame. */
export interface IRuntimeFrameInput {
	readonly time: number;
	readonly progress: number;
	readonly input?: Readonly<Record<string, unknown>>;
	readonly events?: readonly unknown[];
	readonly persistence?: readonly IRuntimePersistenceResult[];
}

/** The outcome of one frame. The Next State itself lives in the Runtime State. */
export interface IRuntimeFrameResult {
	/** `function_binding.uuid` of the bindings executed this frame, in Execution Plan order. */
	readonly executed: readonly string[];
	/** The merged value written to each Target, keyed by `table_uuid/row_uuid/column_uuid`. */
	readonly targets: ReadonlyMap<string, unknown>;
	/** Persistence Requests of the executed Save / Load bindings, in Execution Plan order, for the Runtime Host. */
	readonly persistence: readonly IRuntimePersistenceRequest[];
	/** Load Results that left the target unchanged (`failed` / `not_found`), for the Diagnostics (Bottom Panel). */
	readonly diagnostics: readonly IRuntimePersistenceResult[];
}

function isFiniteNumber(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Result frame: the value a Persistence Result writes to its Save / Load binding's target (overwrite), or
 * none. Save ok -> true, failed -> false; Load ok -> `registry.current.data`, failed / not_found -> target unchanged.
 */
function reflectPersistenceResult(step: IRuntimeExecutionPlanStep, operation: PersistenceOperation, result: IRuntimePersistenceResult): { readonly write: boolean; readonly value?: unknown } {
	const where = `persistence result of binding '${step.binding.uuid}'`;
	if (result.operation !== operation) {
		throw new RuntimeLoopError(`${where}: operation '${String(result.operation)}' does not match the binding's ${operation}`);
	}
	if (typeof result.key !== 'string') {
		throw new RuntimeLoopError(`${where}: key must be text`);
	}
	switch (result.status) {
		case RuntimePersistenceStatus.Ok:
			if (operation === PersistenceOperation.Load && result.value === undefined) {
				throw new RuntimeLoopError(`${where}: a load ok result requires the value`);
			}
			return { write: true, value: operation === PersistenceOperation.Save ? true : result.value };
		case RuntimePersistenceStatus.Failed:
			return operation === PersistenceOperation.Save ? { write: true, value: false } : { write: false };
		case RuntimePersistenceStatus.NotFound:
			if (operation === PersistenceOperation.Save) {
				throw new RuntimeLoopError(`${where}: status not_found is not a save result`);
			}
			return { write: false };
		default:
			throw new RuntimeLoopError(`${where}: status '${String(result.status)}' is not one of ok | failed | not_found`);
	}
}

/**
 * An event of the frame carries its Application-defined name either as the event itself (text) or as its
 * `key` member (`{ key, ... }`). Events without a name match no `key`.
 */
function eventKeyOf(event: unknown): string | undefined {
	if (typeof event === 'string') {
		return event;
	}
	if (typeof event === 'object' && event !== null && typeof (event as { key?: unknown }).key === 'string') {
		return (event as { key: string }).key;
	}
	return undefined;
}

/** The `key`s of the binding's `inputs` / `parameters` elements of one key source. */
function referencedKeys(binding: IFunctionBindingEntry, source: FunctionBindingSource.Input | FunctionBindingSource.Event): string[] {
	return [...Object.values(binding.inputs), ...Object.values(binding.parameters)]
		.filter(argument => argument.source === source && argument.key !== undefined)
		.map(argument => argument.key!);
}

/**
 * `execution.kind`: `tick` runs every frame; `input` when the frame carries an input the binding names by
 * `key` (any input when the binding names none); `event` likewise for the frame's events.
 */
function isTriggered(binding: IFunctionBindingEntry, frame: { readonly input: Readonly<Record<string, unknown>>; readonly events: readonly unknown[] }): boolean {
	const kind: string = binding.execution.kind;
	switch (kind) {
		case FunctionBindingExecutionKind.Tick:
			return true;
		case FunctionBindingExecutionKind.Event: {
			const keys = referencedKeys(binding, FunctionBindingSource.Event);
			return keys.length === 0 ? frame.events.length > 0 : frame.events.some(event => { const key = eventKeyOf(event); return key !== undefined && keys.includes(key); });
		}
		case FunctionBindingExecutionKind.Input: {
			const keys = referencedKeys(binding, FunctionBindingSource.Input);
			return keys.length === 0 ? Object.keys(frame.input).length > 0 : keys.some(key => Object.prototype.hasOwnProperty.call(frame.input, key));
		}
		default:
			throw new RuntimeLoopError(`unknown execution.kind '${kind}'`);
	}
}

/** Resolve Input: one argument -> its value for this frame. */
function resolveArgument(
	argument: IFunctionBindingArgument,
	name: string,
	step: IRuntimeExecutionPlanStep,
	handles: IRuntimeExecutionPlanStep['handles']['inputs'],
	frame: { readonly time: number; readonly progress: number; readonly input: Readonly<Record<string, unknown>>; readonly events: readonly unknown[] },
	outputs: ReadonlyMap<string, unknown>,
	where: string,
): unknown {
	switch (argument.source) {
		case FunctionBindingSource.Constant:
			return argument.value;
		case FunctionBindingSource.State:
			return handles[name].get();
		case FunctionBindingSource.Input: {
			// Resolved by the Application-defined input name (`key`), never by the argument name.
			const key = argument.key!;
			if (!Object.prototype.hasOwnProperty.call(frame.input, key)) {
				throw new RuntimeLoopError(`${where}: frame input has no value '${key}'`);
			}
			return frame.input[key];
		}
		case FunctionBindingSource.Time:
			return frame.time;
		case FunctionBindingSource.Progress:
			return frame.progress;
		case FunctionBindingSource.Event: {
			// The frame's events named `key`, in arrival order (empty when none occurred this frame).
			const key = argument.key!;
			return Object.freeze(frame.events.filter(event => eventKeyOf(event) === key));
		}
		case FunctionBindingSource.FunctionOutput: {
			const producer = argument.function_binding_uuid!;
			if (!outputs.has(producer)) {
				throw new RuntimeLoopError(`${where}: function_output of binding '${producer}' is not available in this frame (it did not execute before '${step.binding.uuid}')`);
			}
			return outputs.get(producer);
		}
		default:
			throw new RuntimeLoopError(`${where}: unknown source '${String(argument.source)}'`);
	}
}

/**
 * Executes one frame against `state`: Input Capture -> Function Execute (Execution Plan order) ->
 * Target Merge -> Next State. Atomic: any rejection leaves `state` untouched.
 */
export function executeRuntimeFrame(
	state: IRuntimeState,
	plan: readonly IRuntimeExecutionPlanStep[],
	frameInput: IRuntimeFrameInput,
): IRuntimeFrameResult {
	// Input Capture.
	if (!isFiniteNumber(frameInput.time) || !isFiniteNumber(frameInput.progress)) {
		throw new RuntimeLoopError('frame time and progress must be finite numbers');
	}
	const frame = Object.freeze({
		time: frameInput.time,
		progress: frameInput.progress,
		input: Object.freeze({ ...frameInput.input }),
		events: Object.freeze([...(frameInput.events ?? [])]),
	});
	// Persistence Results of the previous frame, by the Save / Load binding that issued the Request.
	const operations = new Map(plan.flatMap(step => {
		const operation = persistenceOperationOf(step.definition.executor);
		return operation === undefined ? [] : [[step.binding.uuid, operation] as const];
	}));
	const results = new Map<string, IRuntimePersistenceResult>();
	for (const result of frameInput.persistence ?? []) {
		const uuid = typeof result?.binding_uuid === 'string' ? result.binding_uuid : undefined;
		if (uuid === undefined || !operations.has(uuid)) {
			throw new RuntimeLoopError(`persistence result for '${String(uuid)}' does not name a Save / Load binding of the Execution Plan`);
		}
		if (results.has(uuid)) {
			throw new RuntimeLoopError(`binding '${uuid}': more than one persistence result in one frame`);
		}
		results.set(uuid, result);
	}

	// Function Execute: Resolve Input -> Dispatcher -> Value, in Execution Plan order.
	const outputs = new Map<string, unknown>();
	const executed: IRuntimeExecutionPlanStep[] = [];
	const requests: IRuntimePersistenceRequest[] = [];
	for (const step of plan) {
		if (!isTriggered(step.binding, frame)) {
			continue;
		}
		const where = `binding '${step.binding.uuid}'`;
		const args: Record<string, unknown> = {};
		for (const [name, argument] of Object.entries(step.binding.inputs)) {
			args[name] = resolveArgument(argument, name, step, step.handles.inputs, frame, outputs, `${where} input '${name}'`);
		}
		for (const [name, argument] of Object.entries(step.binding.parameters)) {
			args[name] = resolveArgument(argument, name, step, step.handles.parameters, frame, outputs, `${where} parameter '${name}'`);
		}
		const operation = operations.get(step.binding.uuid);
		if (operation !== undefined) {
			// Persistence Request: no target write and no function_output in this frame.
			let request: IPersistencePrimitiveRequest;
			try {
				request = step.instance.invoke(args) as IPersistencePrimitiveRequest;
			} catch (error) {
				throw new RuntimeLoopError(`${where}: ${error instanceof Error ? error.message : String(error)}`);
			}
			if (request?.operation !== operation) {
				throw new RuntimeLoopError(`${where}: ${operation} did not issue a ${operation} Persistence Request`);
			}
			requests.push(Object.freeze({ binding_uuid: step.binding.uuid, ...request }));
		} else {
			outputs.set(step.binding.uuid, step.instance.invoke(args));
		}
		executed.push(step);
	}

	// Target Merge contributions: Function Outputs of this frame and the reflected Persistence Results
	// (each Save / Load binding at its own Execution Plan position).
	const contributions = new Map(outputs);
	const diagnostics: IRuntimePersistenceResult[] = [];
	for (const step of plan) {
		const result = results.get(step.binding.uuid);
		if (!result) {
			continue;
		}
		const reflected = reflectPersistenceResult(step, operations.get(step.binding.uuid)!, result);
		if (reflected.write) {
			contributions.set(step.binding.uuid, reflected.value);
		} else {
			diagnostics.push(Object.freeze({ ...result }));
		}
	}
	const contributing = plan.filter(step => contributions.has(step.binding.uuid));

	// Target Buffer: Base State = the Target's value in the Current State, one value kind per Target.
	const targets = new Map<string, ITargetMergeInput>();
	for (const step of contributing) {
		const key = targetMergeKey(step.binding.target.address);
		const kind = step.definition.output.kind;
		if (!isTargetMergeValueKind(kind)) {
			throw new RuntimeLoopError(`binding '${step.binding.uuid}': output kind '${kind}' has no Merge Dispatch (${targetMergeValueKinds.join(' | ')})`);
		}
		const existing = targets.get(key);
		if (existing && existing.kind !== kind) {
			throw new RuntimeLoopError(`binding '${step.binding.uuid}': target ${key}: bindings write different value kinds ('${existing.kind}' and '${kind}')`);
		}
		if (!existing) {
			// An all-overwrite Target does not depend on its Base State, so an unset one is not a failure.
			const overwriteOnly = contributing.every(other => targetMergeKey(other.binding.target.address) !== key || other.binding.target.merge.kind === Composition.Overwrite);
			const base = step.handles.target.get();
			targets.set(key, { kind, base: overwriteOnly && base === undefined ? contributions.get(step.binding.uuid) : base });
		}
	}

	// Merge Policy -> Next State (computed in full before any write).
	const merged = mergeExecutionPlanOutputs(contributing, contributions, targets);
	const handles = new Map(plan.map(step => [targetMergeKey(step.binding.target.address), step.handles.target]));

	// Commit: Next State.
	state.time = frame.time;
	state.progress = frame.progress;
	state.input = { ...frame.input };
	state.events.splice(0, state.events.length, ...frame.events);
	for (const step of executed) {
		if (outputs.has(step.binding.uuid)) {
			state.functions.get(step.binding.uuid)!.output = outputs.get(step.binding.uuid);
		}
	}
	const written = new Map<string, unknown>();
	for (const result of merged) {
		const key = targetMergeKey(result.target);
		handles.get(key)!.set(result.value);
		written.set(key, result.value);
	}
	return Object.freeze({
		executed: Object.freeze(executed.map(step => step.binding.uuid)),
		targets: written,
		persistence: Object.freeze(requests),
		diagnostics: Object.freeze(diagnostics),
	});
}

/**
 * One stepped frame as its observers see it: the Input Capture and either the committed Frame Result or the
 * rejection. `frame` numbers the committed frames from 1; a rejected frame carries the number the frame would
 * have had and leaves the count (and the Runtime State) unchanged.
 */
export interface IRuntimeFrameEvent {
	readonly frame: number;
	readonly input: IRuntimeFrameInput;
	readonly result?: IRuntimeFrameResult;
	readonly error?: unknown;
}

/** Holds a loaded Runtime State and its Execution Plan and advances it frame by frame. */
export class RuntimeLoop {

	private committed = 0;
	private readonly listeners = new Set<(event: IRuntimeFrameEvent) => void>();
	private readonly willStepListeners = new Set<(frame: number) => void>();

	constructor(
		readonly state: IRuntimeState,
		readonly plan: readonly IRuntimeExecutionPlanStep[],
	) { }

	/** The number of committed frames. */
	get frames(): number {
		return this.committed;
	}

	/** Input Capture -> Execution Plan -> Function Execute -> Target Merge -> Next State. */
	step(frame: IRuntimeFrameInput): IRuntimeFrameResult {
		this.notify(this.willStepListeners, this.committed + 1);
		let result: IRuntimeFrameResult;
		try {
			result = executeRuntimeFrame(this.state, this.plan, frame);
		} catch (error) {
			this.fire({ frame: this.committed + 1, input: frame, error });
			throw error;
		}
		this.committed++;
		this.fire({ frame: this.committed, input: frame, result });
		return result;
	}

	/**
	 * Observes every stepped frame after it committed (or was rejected). Observers only read: the frame is
	 * already final, and an observer failure never undoes or rejects it.
	 */
	onDidStep(listener: (event: IRuntimeFrameEvent) => void): () => void {
		this.listeners.add(listener);
		return () => { this.listeners.delete(listener); };
	}

	/**
	 * Observes the start of every frame (`frame` = the number the frame will have if it commits), before Input
	 * Capture is executed. Observers only read; they cannot change or reject the frame (workbench.status-bar-runtime-build).
	 */
	onWillStep(listener: (frame: number) => void): () => void {
		this.willStepListeners.add(listener);
		return () => { this.willStepListeners.delete(listener); };
	}

	private fire(event: IRuntimeFrameEvent): void {
		this.notify(this.listeners, event);
	}

	private notify<T>(listeners: ReadonlySet<(value: T) => void>, value: T): void {
		for (const listener of [...listeners]) {
			try {
				listener(value);
			} catch (error) {
				// An observer cannot change the outcome of a frame.
				onUnexpectedError(error);
			}
		}
	}
}
