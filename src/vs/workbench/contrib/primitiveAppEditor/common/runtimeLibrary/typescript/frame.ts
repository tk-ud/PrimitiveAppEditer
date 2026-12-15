/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime Library, TypeScript: the atomic frame (runtime.library-typescript)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (22. Runtime Contract: Trigger / Source Resolve / Target Merge /
 *  Atomicity / Persistence, 22. Persistence Request, 22. Persistence Result Reflection)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IRuntimeAddress, IRuntimeArgument, IRuntimeBinding, RuntimePersistenceOperation } from './definition.js';
import { IRuntimeHandle, IRuntimeMemory, IRuntimePlanStep } from './load.js';
import { IRuntimeMergeOutput, isRuntimeValueKind, mergeTarget, RuntimeValueKind, runtimeValueKinds } from './merge.js';
import { detach, frameReject, hasOwn, isFiniteNumber, isRecord, messageOf, RuntimeLibraryError } from './support.js';

/**
 * ```text
 * Frame Input { time, progress, input, events, persistence? }
 *   -> Trigger -> Source Resolve -> Function Execute (Execution Plan order) -> Target Merge -> Next State
 *   or frame reject (Runtime State unchanged, Persistence Requests discarded, no Frame Result)
 * ```
 *
 * `state` sources read the Current State (the frame start); Function Outputs are the only values passed within a frame.
 * Save / Load issue a Persistence Request (Execution Plan order) and write nothing in their frame; the Host hands the
 * Persistence Results to a later frame, whose Target Merge overwrites each Save / Load binding's target at its
 * Execution Plan position. Nothing is committed unless the whole frame succeeds.
 */

export interface IRuntimePersistenceRequest {
	readonly binding_uuid: string;
	readonly operation: RuntimePersistenceOperation;
	readonly key: string;
	readonly data?: unknown;
}

export interface IRuntimePersistenceResult {
	readonly binding_uuid: string;
	readonly operation: string;
	readonly key: string;
	readonly status: string;
	readonly value?: unknown;
}

export interface IRuntimeFrameInput {
	readonly time: number;
	readonly progress: number;
	readonly input?: Readonly<Record<string, unknown>>;
	readonly events?: readonly unknown[];
	readonly persistence?: readonly IRuntimePersistenceResult[];
}

export interface IRuntimeTargetWrite extends IRuntimeAddress {
	readonly value: unknown;
}

/** Frame Result: executed (Execution Plan order), targets (written values), persistence (Requests), diagnostics. */
export interface IRuntimeFrameResult {
	readonly executed: readonly string[];
	readonly targets: readonly IRuntimeTargetWrite[];
	readonly persistence: readonly IRuntimePersistenceRequest[];
	/** Load results that left the target unchanged (failed / not_found). */
	readonly diagnostics: readonly IRuntimePersistenceResult[];
}

interface IFrame {
	readonly time: number;
	readonly progress: number;
	readonly input: Readonly<Record<string, unknown>>;
	readonly events: readonly unknown[];
}

/** An event names itself either as text or by its `key` member; an event without a name matches no key. */
function eventKeyOf(event: unknown): string | undefined {
	if (typeof event === 'string') {
		return event;
	}
	return isRecord(event) && typeof event.key === 'string' ? event.key : undefined;
}

function referencedKeys(binding: IRuntimeBinding, source: 'input' | 'event'): string[] {
	return [...Object.values(binding.inputs), ...Object.values(binding.parameters)]
		.filter(argument => argument.source === source && argument.key !== undefined)
		.map(argument => argument.key!);
}

/** Trigger (execution.kind): tick every frame; input / event when the frame carries a named key (any, when none is named). */
function isTriggered(binding: IRuntimeBinding, frame: IFrame): boolean {
	switch (binding.execution.kind) {
		case 'tick':
			return true;
		case 'event': {
			const keys = referencedKeys(binding, 'event');
			return keys.length === 0 ? frame.events.length > 0 : frame.events.some(event => { const key = eventKeyOf(event); return key !== undefined && keys.includes(key); });
		}
		case 'input': {
			const keys = referencedKeys(binding, 'input');
			return keys.length === 0 ? Object.keys(frame.input).length > 0 : keys.some(key => hasOwn(frame.input, key));
		}
	}
}

/** Source Resolve of one argument. */
function resolveArgument(argument: IRuntimeArgument, handle: IRuntimeHandle | undefined, step: IRuntimePlanStep, frame: IFrame, outputs: ReadonlyMap<string, unknown>, where: string): unknown {
	switch (argument.source) {
		case 'constant':
			return argument.value;
		case 'state':
			return handle!.get();
		case 'input': {
			const key = argument.key!;
			if (!hasOwn(frame.input, key)) {
				throw frameReject(`${where}: frame input has no value '${key}'`, [step.binding.uuid]);
			}
			return frame.input[key];
		}
		case 'time':
			return frame.time;
		case 'progress':
			return frame.progress;
		case 'event':
			return Object.freeze(frame.events.filter(event => eventKeyOf(event) === argument.key));
		case 'function_output': {
			const producer = argument.function_binding_uuid!;
			if (!outputs.has(producer)) {
				throw frameReject(`${where}: function_output of binding '${producer}' is not available in this frame`, [step.binding.uuid]);
			}
			return outputs.get(producer);
		}
	}
}

/** Persistence Result Reflection: Save ok -> true, failed -> false; Load ok -> value, failed / not_found -> target unchanged. */
function reflect(step: IRuntimePlanStep, operation: RuntimePersistenceOperation, result: IRuntimePersistenceResult): { readonly write: boolean; readonly value?: unknown } {
	const self = [step.binding.uuid];
	const where = `persistence result of binding '${step.binding.uuid}'`;
	if (result.operation !== operation) {
		throw frameReject(`${where}: operation '${String(result.operation)}' does not match the binding's ${operation}`, self);
	}
	if (typeof result.key !== 'string') {
		throw frameReject(`${where}: key must be text`, self);
	}
	switch (result.status) {
		case 'ok':
			if (operation === 'load' && result.value === undefined) {
				throw frameReject(`${where}: a load ok result requires the value`, self);
			}
			return { write: true, value: operation === 'save' ? true : result.value };
		case 'failed':
			return operation === 'save' ? { write: true, value: false } : { write: false };
		case 'not_found':
			if (operation === 'save') {
				throw frameReject(`${where}: status not_found is not a save result`, self);
			}
			return { write: false };
		default:
			throw frameReject(`${where}: status '${String(result.status)}' is not one of ok | failed | not_found`, self);
	}
}

function keyOf(address: IRuntimeAddress): string {
	return `${address.table_uuid}/${address.row_uuid}/${address.column_uuid}`;
}

/** Executes one frame. Atomic: a frame reject ({@link RuntimeLibraryError} kind `frame`) leaves `memory` untouched. */
export function executeFrame(memory: IRuntimeMemory, plan: readonly IRuntimePlanStep[], frameInput: IRuntimeFrameInput): IRuntimeFrameResult {
	if (!isRecord(frameInput) || !isFiniteNumber(frameInput.time) || !isFiniteNumber(frameInput.progress)) {
		throw frameReject('frame time and progress must be finite numbers');
	}
	if (frameInput.input !== undefined && !isRecord(frameInput.input)) {
		throw frameReject('frame input must be an object keyed by input name');
	}
	if (frameInput.events !== undefined && !Array.isArray(frameInput.events)) {
		throw frameReject('frame events must be a list');
	}
	if (frameInput.persistence !== undefined && !Array.isArray(frameInput.persistence)) {
		throw frameReject('frame persistence must be a list');
	}
	// Input Capture: a detached snapshot (later changes by the Application belong to the next frame).
	const frame: IFrame = Object.freeze({
		time: frameInput.time,
		progress: frameInput.progress,
		input: Object.freeze(detach({ ...frameInput.input })),
		events: Object.freeze(detach([...(frameInput.events ?? [])])),
	});
	const operations = new Map<string, RuntimePersistenceOperation>();
	for (const step of plan) {
		if (step.persistence !== undefined) {
			operations.set(step.binding.uuid, step.persistence);
		}
	}
	const results = new Map<string, IRuntimePersistenceResult>();
	for (const result of frameInput.persistence ?? []) {
		const uuid = isRecord(result) && typeof result.binding_uuid === 'string' ? result.binding_uuid : undefined;
		if (uuid === undefined || !operations.has(uuid)) {
			throw frameReject(`persistence result for '${String(uuid)}' does not name a Save / Load binding of the Execution Plan`);
		}
		if (results.has(uuid)) {
			throw frameReject(`binding '${uuid}': more than one persistence result in one frame`, [uuid]);
		}
		results.set(uuid, result);
	}

	// Function Execute in Execution Plan order.
	const outputs = new Map<string, unknown>();
	const executed: IRuntimePlanStep[] = [];
	const requests: IRuntimePersistenceRequest[] = [];
	for (const step of plan) {
		if (!isTriggered(step.binding, frame)) {
			continue;
		}
		const where = `binding '${step.binding.uuid}'`;
		const args: Record<string, unknown> = {};
		for (const [name, argument] of Object.entries(step.binding.inputs)) {
			args[name] = resolveArgument(argument, step.inputs[name], step, frame, outputs, `${where} input '${name}'`);
		}
		for (const [name, argument] of Object.entries(step.binding.parameters)) {
			args[name] = resolveArgument(argument, step.parameters[name], step, frame, outputs, `${where} parameter '${name}'`);
		}
		if (step.persistence !== undefined) {
			let request: unknown;
			try {
				request = step.invoke(args);
			} catch (error) {
				throw frameReject(`${where}: ${messageOf(error)}`, [step.binding.uuid]);
			}
			if (!isRecord(request) || request.operation !== step.persistence || typeof request.key !== 'string') {
				throw frameReject(`${where}: ${step.persistence} did not issue a ${step.persistence} Persistence Request`, [step.binding.uuid]);
			}
			requests.push(Object.freeze(request.data === undefined
				? { binding_uuid: step.binding.uuid, operation: step.persistence, key: request.key }
				: { binding_uuid: step.binding.uuid, operation: step.persistence, key: request.key, data: detach(request.data) }));
		} else {
			let output: unknown;
			try {
				output = step.invoke(args);
			} catch (error) {
				// A primitive Evaluate failure rejects the frame; like the Editor Runtime it is not attributed to a binding.
				throw error instanceof RuntimeLibraryError ? error : frameReject(`${where}: ${messageOf(error)}`);
			}
			outputs.set(step.binding.uuid, output);
		}
		executed.push(step);
	}

	// Target Merge contributions: this frame's Function Outputs and the reflected Persistence Results.
	const contributions = new Map(outputs);
	const diagnostics: IRuntimePersistenceResult[] = [];
	for (const step of plan) {
		const result = results.get(step.binding.uuid);
		if (!result) {
			continue;
		}
		const reflected = reflect(step, step.persistence!, result);
		if (reflected.write) {
			contributions.set(step.binding.uuid, reflected.value);
		} else {
			diagnostics.push(Object.freeze(detach({ ...result })));
		}
	}
	const contributing = plan.filter(step => contributions.has(step.binding.uuid));

	// Target Buffer: Base State = the Target value in the Current State, one value kind per Target.
	const targets = new Map<string, { readonly kind: RuntimeValueKind; readonly base: unknown; readonly address: IRuntimeAddress; readonly handle: IRuntimeHandle; readonly outputs: IRuntimeMergeOutput[] }>();
	for (const step of contributing) {
		const key = keyOf(step.binding.target.address);
		const kind = step.definition.output.kind;
		if (!isRuntimeValueKind(kind)) {
			throw frameReject(`binding '${step.binding.uuid}': output kind '${kind}' has no Merge Dispatch (${runtimeValueKinds.join(' | ')})`, [step.binding.uuid]);
		}
		const existing = targets.get(key);
		if (existing && existing.kind !== kind) {
			throw frameReject(`binding '${step.binding.uuid}': target ${key}: bindings write different value kinds ('${existing.kind}' and '${kind}')`, [step.binding.uuid]);
		}
		if (!existing) {
			// An all-overwrite Target does not depend on its Base State, so an unset one is not a failure.
			const overwriteOnly = contributing.every(other => keyOf(other.binding.target.address) !== key || other.binding.target.merge.kind === 'overwrite');
			const base = step.target.get();
			targets.set(key, { kind, base: overwriteOnly && base === undefined ? contributions.get(step.binding.uuid) : base, address: step.binding.target.address, handle: step.target, outputs: [] });
		}
		targets.get(key)!.outputs.push({ merge: step.binding.target.merge.kind, value: contributions.get(step.binding.uuid) });
	}
	// Merge Policy -> Next State, computed in full before any write.
	const merged = [...targets].map(([key, target]) => ({ target, value: mergeTarget(target.kind, target.base, target.outputs, `target ${key}`) }));

	// Commit: Next State.
	memory.time = frame.time;
	memory.progress = frame.progress;
	memory.input = { ...frame.input };
	memory.events = [...frame.events];
	for (const step of executed) {
		if (outputs.has(step.binding.uuid)) {
			memory.outputs.set(step.binding.uuid, outputs.get(step.binding.uuid));
		}
	}
	const written: IRuntimeTargetWrite[] = [];
	for (const { target, value } of merged) {
		target.handle.set(value);
		written.push(Object.freeze({ ...target.address, value: detach(value) }));
	}
	return Object.freeze({
		executed: Object.freeze(executed.map(step => step.binding.uuid)),
		targets: Object.freeze(written),
		persistence: Object.freeze(requests),
		diagnostics: Object.freeze(diagnostics),
	});
}
