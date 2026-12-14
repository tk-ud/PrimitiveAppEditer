/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Toggle (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. State Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, requireValueOfKind, noArguments } from './support.js';

/** Toggle: `output = not value`. `Toggle()`, `Evaluate(value) -> bool`. */
export class Toggle {

	evaluate(value: boolean): boolean {
		return !value;
	}
}

export const toggleDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'toggle',
	executor: 'Toggle',
	formula: 'output = not value',
	signature: 'Toggle(); Evaluate(value) -> bool',
	input: Object.freeze([Object.freeze({ name: 'value', kind: 'bool' })]),
	constructor: noArguments,
	parameters: noArguments,
	output: Object.freeze({ kind: 'bool' }),
});

/** Evaluates a Toggle with the Registry-shaped arguments. */
export function evaluateToggle(values: PrimitiveArguments): boolean {
	return new Toggle().evaluate(requireValueOfKind('bool', values.value, 'toggle: value') as boolean);
}

/** The Code Primitive of `Toggle` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const toggleImplementation: IPrimitiveImplementation = Object.freeze({
	definition: toggleDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateToggle(args),
});
