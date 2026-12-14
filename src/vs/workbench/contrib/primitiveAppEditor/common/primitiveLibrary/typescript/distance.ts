/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Distance (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Spatial Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, requireFiniteResult, requireVector, requireSameDimension, noArguments, vectorOf, doubleOutput } from './support.js';

/** Distance: `output = sqrt(sum_i (a_i - b_i)^2)`. `Distance()`, `Evaluate(a, b) -> double`; element count mismatch fails Evaluate. */
export class Distance {

	evaluate(a: readonly number[], b: readonly number[]): number {
		requireSameDimension(a, b, 'distance: a / b');
		return requireFiniteResult(Math.hypot(...a.map((component, i) => component - b[i])), 'distance');
	}
}

export const distanceDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'distance',
	executor: 'Distance',
	// allow-any-unicode-next-line
	formula: 'output = sqrt(Σ (a_i - b_i)^2)',
	signature: 'Distance(); Evaluate(a, b) -> double',
	input: Object.freeze([vectorOf('a'), vectorOf('b')]),
	constructor: noArguments,
	parameters: noArguments,
	output: doubleOutput,
});

/** Evaluates a Distance with the Registry-shaped arguments. */
export function evaluateDistance(values: PrimitiveArguments): number {
	return new Distance().evaluate(requireVector(values.a, 'distance: a'), requireVector(values.b, 'distance: b'));
}

/** The Code Primitive of `Distance` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const distanceImplementation: IPrimitiveImplementation = Object.freeze({
	definition: distanceDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateDistance(args),
});
