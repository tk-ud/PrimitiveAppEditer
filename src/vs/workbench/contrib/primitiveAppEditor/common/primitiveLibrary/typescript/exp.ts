/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Exp (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Math Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, requireFiniteDouble, doubleOrDefault, requireFiniteResult, doubleOf, xInput, doubleOutput } from './support.js';

/** Exp: `y = a * e^(k * x) + b`. `Exp()`, `Evaluate(a, k, x, b) -> double`; overflow -> Evaluate fails. */
export class Exp {

	evaluate(a: number, k: number, x: number, b: number): number {
		return requireFiniteResult(a * Math.exp(k * x) + b, 'exp');
	}
}

export const expDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'exp',
	executor: 'Exp',
	formula: 'y = a * e^(k * x) + b',
	signature: 'Exp(); Evaluate(a, k, x, b) -> double',
	input: xInput,
	constructor: Object.freeze([]),
	parameters: Object.freeze([doubleOf('a', 1), doubleOf('k', 1), doubleOf('b', 0)]),
	output: doubleOutput,
});

/** Evaluates an Exp with the Registry-shaped arguments; absent parameters take the Code Primitive defaults. */
export function evaluateExp(values: PrimitiveArguments): number {
	return new Exp().evaluate(
		doubleOrDefault(values.a, 1, 'exp: a'),
		doubleOrDefault(values.k, 1, 'exp: k'),
		requireFiniteDouble(values.x, 'exp: x'),
		doubleOrDefault(values.b, 0, 'exp: b'),
	);
}

/** The Code Primitive of `Exp` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const expImplementation: IPrimitiveImplementation = Object.freeze({
	definition: expDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateExp(args),
});
