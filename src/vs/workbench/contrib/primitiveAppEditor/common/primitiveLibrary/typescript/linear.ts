/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Linear (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Math Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, FunctionPrimitiveError, requireFiniteDouble, doubleOrDefault, requireFiniteResult } from './support.js';

/**
 * Linear: `y = ax + b`; with `subtract_b` the runtime formula is `y = ax - b`.
 * `Linear(subtractB)`, `Evaluate(a, x, b) -> double`.
 */
export class Linear {

	private readonly _subtractB: boolean;

	constructor(subtractB: boolean) {
		this._subtractB = subtractB;
	}

	evaluate(a: number, x: number, b: number): number {
		return requireFiniteResult(a * x + (this._subtractB ? -b : b), 'linear');
	}
}

export const linearDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'linear',
	executor: 'Linear',
	formula: 'y = ax + b',
	signature: 'Linear(subtractB); Evaluate(a, x, b) -> double',
	input: Object.freeze([Object.freeze({ name: 'x', kind: 'double' })]),
	constructor: Object.freeze([Object.freeze({ name: 'subtract_b', kind: 'bool', default: false })]),
	parameters: Object.freeze([
		Object.freeze({ name: 'a', kind: 'double', default: 1 }),
		Object.freeze({ name: 'b', kind: 'double', default: 0 }),
	]),
	output: Object.freeze({ kind: 'double' }),
});

/**
 * Evaluates a Linear with the Registry-shaped arguments; absent values take the Code Primitive defaults. Catalog Primitive
 * Rules (17): an absent (`undefined`) subtract_b / a / b takes the default, null is a value (never absent), a double must
 * be a finite number and a non-finite result fails Evaluate (17. Primitive Library Conformance).
 */
export function evaluateLinear(values: { readonly subtract_b?: boolean; readonly a?: number; readonly x: number; readonly b?: number }): number {
	const subtractB: unknown = values.subtract_b === undefined ? false : values.subtract_b;
	if (typeof subtractB !== 'boolean') {
		throw new FunctionPrimitiveError('linear: subtract_b must be a bool');
	}
	return new Linear(subtractB).evaluate(
		doubleOrDefault(values.a, 1, 'linear: a'),
		requireFiniteDouble(values.x, 'linear: x'),
		doubleOrDefault(values.b, 0, 'linear: b'),
	);
}

/** The Code Primitive of `Linear` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const linearImplementation: IPrimitiveImplementation = Object.freeze({
	definition: linearDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateLinear(args as Parameters<typeof evaluateLinear>[0]),
});
