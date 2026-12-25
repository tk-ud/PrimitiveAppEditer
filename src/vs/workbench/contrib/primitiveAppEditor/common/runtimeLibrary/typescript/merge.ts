/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime Library, TypeScript: Target Merge (runtime.library-typescript)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (21. Target Merge, 21. Merge Dispatch, 22. Runtime Contract)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { RuntimeMergeKind } from './definition.js';
import { frameReject, isFiniteNumber, isFiniteNumberArray, isJsonValue } from './support.js';

/**
 * ```text
 * Merge Policy = Binding (target.merge.kind), Merge Semantics = Type Dispatcher (value kind)
 *   overwrite: the output replaces the running value (Execution Plan order)
 *   overlay:   Base State + Output A + Output B -> Normalize -> Type Merge -> Final State
 * Merge Dispatch: double / vector -> additive, quaternion -> compose, bool / text -> overwrite, json -> overwrite only
 * ```
 *
 * Every failure here is a frame reject; it is not attributed to a binding (the Target, not one binding, fails).
 */

export type RuntimeValueKind = 'double' | 'vector' | 'quaternion' | 'bool' | 'text' | 'json';

export const runtimeValueKinds: readonly RuntimeValueKind[] = Object.freeze(['double', 'vector', 'quaternion', 'bool', 'text', 'json']);

export function isRuntimeValueKind(value: unknown): value is RuntimeValueKind {
	return (runtimeValueKinds as readonly unknown[]).includes(value);
}

function freezeJson(value: unknown): unknown {
	if (Array.isArray(value)) {
		return Object.freeze(value.map(freezeJson));
	}
	if (value !== null && typeof value === 'object') {
		const copy: Record<string, unknown> = {};
		for (const [key, member] of Object.entries(value as Record<string, unknown>)) {
			copy[key] = freezeJson(member);
		}
		return Object.freeze(copy);
	}
	return value;
}

/** Normalize: validates the value against its kind; a quaternion is normalized to unit length. */
export function normalizeValue(kind: RuntimeValueKind, value: unknown, where: string): unknown {
	switch (kind) {
		case 'double':
			if (!isFiniteNumber(value)) {
				throw frameReject(`${where}: double must be a finite number`);
			}
			return value;
		case 'vector':
			if (!isFiniteNumberArray(value) || value.length === 0) {
				throw frameReject(`${where}: vector must be a non-empty array of finite numbers`);
			}
			return Object.freeze([...value]);
		case 'quaternion': {
			if (!isFiniteNumberArray(value) || value.length !== 4) {
				throw frameReject(`${where}: quaternion must be [x, y, z, w] of finite numbers`);
			}
			const length = Math.hypot(value[0], value[1], value[2], value[3]);
			if (length === 0) {
				throw frameReject(`${where}: quaternion must not be zero`);
			}
			return Object.freeze(value.map(component => component / length));
		}
		case 'bool':
			if (typeof value !== 'boolean') {
				throw frameReject(`${where}: bool must be a boolean`);
			}
			return value;
		case 'text':
			if (typeof value !== 'string') {
				throw frameReject(`${where}: text must be a string`);
			}
			return value;
		case 'json':
			if (!isJsonValue(value)) {
				throw frameReject(`${where}: json must be a JSON value`);
			}
			return freezeJson(value);
	}
}

/** Hamilton product `a * b` of two [x, y, z, w] quaternions. */
function composeQuaternion(a: readonly number[], b: readonly number[]): readonly number[] {
	const [ax, ay, az, aw] = a;
	const [bx, by, bz, bw] = b;
	return [
		aw * bx + ax * bw + ay * bz - az * by,
		aw * by - ax * bz + ay * bw + az * bx,
		aw * bz + ax * by - ay * bx + az * bw,
		aw * bw - ax * bx - ay * by - az * bz,
	];
}

function overlayValue(kind: RuntimeValueKind, state: unknown, overlay: unknown, where: string): unknown {
	switch (kind) {
		case 'double':
			return (state as number) + (overlay as number);
		case 'vector': {
			const base = state as readonly number[];
			const add = overlay as readonly number[];
			if (base.length !== add.length) {
				throw frameReject(`${where}: vector length ${add.length} does not match ${base.length}`);
			}
			return Object.freeze(base.map((component, i) => component + add[i]));
		}
		case 'quaternion':
			return composeQuaternion(state as readonly number[], overlay as readonly number[]);
		default:
			return overlay;
	}
}

export interface IRuntimeMergeOutput {
	readonly merge: RuntimeMergeKind;
	readonly value: unknown;
}

/**
 * Merges the outputs written to one Target, in Execution Plan order, starting at the Base State: each output applies
 * its own binding's policy. A json Target accepts overwrite only; a non-finite result (additive overflow) is rejected.
 * A null or absent Base State is accepted when the first output is overwrite, and stays null without outputs; a first
 * overlay rejects it. Null is never replaced by a default.
 */
export function mergeTarget(kind: RuntimeValueKind, base: unknown, outputs: readonly IRuntimeMergeOutput[], where: string): unknown {
	const baseUnused = (base === null || base === undefined) && (outputs.length === 0 || outputs[0].merge === 'overwrite');
	let state = baseUnused ? null : normalizeValue(kind, base, `${where} base`);
	outputs.forEach((output, i) => {
		if (kind === 'json' && output.merge === 'overlay') {
			throw frameReject(`${where} output[${i}]: a json Target accepts merge.kind overwrite only`);
		}
		const value = normalizeValue(kind, output.value, `${where} output[${i}]`);
		state = output.merge === 'overwrite' ? value : overlayValue(kind, state, value, `${where} output[${i}]`);
		normalizeValue(kind, state, `${where} output[${i}] result`);
	});
	return state;
}
