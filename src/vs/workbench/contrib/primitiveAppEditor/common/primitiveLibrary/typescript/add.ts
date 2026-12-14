/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Add (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. State Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, requireFiniteDouble, doubleOrDefault, requireFiniteResult, noArguments, doubleOf, doubleOutput } from './support.js';

/** Add: `output = value + amount`. `Add()`, `Evaluate(value, amount) -> double`. */
export class Add {

	evaluate(value: number, amount: number): number {
		return requireFiniteResult(value + amount, 'add');
	}
}

export const addDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'add',
	executor: 'Add',
	formula: 'output = value + amount',
	signature: 'Add(); Evaluate(value, amount) -> double',
	input: Object.freeze([Object.freeze({ name: 'value', kind: 'double' })]),
	constructor: noArguments,
	parameters: Object.freeze([doubleOf('amount', 1)]),
	output: doubleOutput,
});

/** Evaluates an Add with the Registry-shaped arguments; an absent amount takes the Code Primitive default. */
export function evaluateAdd(values: PrimitiveArguments): number {
	return new Add().evaluate(requireFiniteDouble(values.value, 'add: value'), doubleOrDefault(values.amount, 1, 'add: amount'));
}

/** The Code Primitive of `Add` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const addImplementation: IPrimitiveImplementation = Object.freeze({
	definition: addDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateAdd(args),
});
