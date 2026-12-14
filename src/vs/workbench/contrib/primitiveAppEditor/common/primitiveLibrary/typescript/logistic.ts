/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Logistic (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Math Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, requireFiniteDouble, doubleOrDefault, requireFiniteResult, doubleOf, xInput, doubleOutput } from './support.js';

/** Logistic: `y = limit / (1 + e^(-steepness * (x - midpoint)))`. `Logistic()`, `Evaluate(x, limit, steepness, midpoint) -> double`. */
export class Logistic {

	evaluate(x: number, limit: number, steepness: number, midpoint: number): number {
		return requireFiniteResult(limit / (1 + Math.exp(-steepness * (x - midpoint))), 'logistic');
	}
}

export const logisticDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'logistic',
	executor: 'Logistic',
	formula: 'y = limit / (1 + e^(-steepness * (x - midpoint)))',
	signature: 'Logistic(); Evaluate(x, limit, steepness, midpoint) -> double',
	input: xInput,
	constructor: Object.freeze([]),
	parameters: Object.freeze([doubleOf('limit', 1), doubleOf('steepness', 1), doubleOf('midpoint', 0)]),
	output: doubleOutput,
});

/** Evaluates a Logistic with the Registry-shaped arguments; absent parameters take the Code Primitive defaults. */
export function evaluateLogistic(values: PrimitiveArguments): number {
	return new Logistic().evaluate(
		requireFiniteDouble(values.x, 'logistic: x'),
		doubleOrDefault(values.limit, 1, 'logistic: limit'),
		doubleOrDefault(values.steepness, 1, 'logistic: steepness'),
		doubleOrDefault(values.midpoint, 0, 'logistic: midpoint'),
	);
}

/** The Code Primitive of `Logistic` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const logisticImplementation: IPrimitiveImplementation = Object.freeze({
	definition: logisticDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateLogistic(args),
});
