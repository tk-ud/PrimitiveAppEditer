/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Snapshot (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Data Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, requireValueOfKind, noArguments, jsonOutput } from './support.js';

/** Snapshot: `output = a detached copy of value` (fixes the value of the evaluated frame). `Snapshot()`, `Evaluate(value) -> json`. */
export class Snapshot {

	evaluate(value: unknown): unknown {
		return requireValueOfKind('json', value, 'snapshot: value');
	}
}

export const snapshotDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'snapshot',
	executor: 'Snapshot',
	formula: 'output = a detached copy of value (fixes the value of the evaluated frame)',
	signature: 'Snapshot(); Evaluate(value) -> json',
	input: Object.freeze([Object.freeze({ name: 'value', kind: 'json' })]),
	constructor: noArguments,
	parameters: noArguments,
	output: jsonOutput,
});

/** Evaluates a Snapshot with the Registry-shaped arguments. */
export function evaluateSnapshot(values: PrimitiveArguments): unknown {
	return new Snapshot().evaluate(values.value);
}

/** The Code Primitive of `Snapshot` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const snapshotImplementation: IPrimitiveImplementation = Object.freeze({
	definition: snapshotDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateSnapshot(args),
});
