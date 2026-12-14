/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Clamp (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. State Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, FunctionPrimitiveError, requireFiniteDouble, doubleOrDefault, noArguments, doubleOf, xInput, doubleOutput } from './support.js';

/** Clamp: `output = min(max(x, min), max)`. `Clamp()`, `Evaluate(x, min, max) -> double`; min > max -> Evaluate fails. */
export class Clamp {

	evaluate(x: number, min: number, max: number): number {
		if (min > max) {
			throw new FunctionPrimitiveError(`clamp: min ${String(min)} must not be greater than max ${String(max)}`);
		}
		return Math.min(Math.max(x, min), max);
	}
}

export const clampDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'clamp',
	executor: 'Clamp',
	formula: 'output = min(max(x, min), max)',
	signature: 'Clamp(); Evaluate(x, min, max) -> double',
	input: xInput,
	constructor: noArguments,
	parameters: Object.freeze([doubleOf('min', 0), doubleOf('max', 1)]),
	output: doubleOutput,
});

/** Evaluates a Clamp with the Registry-shaped arguments; absent min / max take the Code Primitive defaults. */
export function evaluateClamp(values: PrimitiveArguments): number {
	return new Clamp().evaluate(
		requireFiniteDouble(values.x, 'clamp: x'),
		doubleOrDefault(values.min, 0, 'clamp: min'),
		doubleOrDefault(values.max, 1, 'clamp: max'),
	);
}

/** The Code Primitive of `Clamp` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const clampImplementation: IPrimitiveImplementation = Object.freeze({
	definition: clampDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateClamp(args),
});
