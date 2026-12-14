/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Pointer (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Input Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, FunctionPrimitiveError, requireFiniteDouble, noArguments, jsonValueInput } from './support.js';

/**
 * Pointer: `output = [x, y]`. `Pointer()`, `Evaluate(value) -> vector` (2 elements); value is `[x, y]` or `{ x, y }`
 * with finite numbers x / y. Any other shape (other length, extra members, non-finite) fails Evaluate.
 */
export class Pointer {

	evaluate(value: unknown): readonly number[] {
		let x: unknown;
		let y: unknown;
		if (Array.isArray(value)) {
			if (value.length !== 2) {
				throw new FunctionPrimitiveError(`pointer: value must be [x, y] (got an array of length ${value.length})`);
			}
			[x, y] = value;
		} else if (value !== null && typeof value === 'object' && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
			const keys = Object.keys(value).sort();
			if (keys.length !== 2 || keys[0] !== 'x' || keys[1] !== 'y') {
				throw new FunctionPrimitiveError(`pointer: value must be { x, y } (got members ${JSON.stringify(keys)})`);
			}
			({ x, y } = value as { x: unknown; y: unknown });
		} else {
			throw new FunctionPrimitiveError('pointer: value must be [x, y] or { x, y }');
		}
		return Object.freeze([requireFiniteDouble(x, 'pointer: x'), requireFiniteDouble(y, 'pointer: y')]);
	}
}

export const pointerDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'pointer',
	executor: 'Pointer',
	formula: 'output = [x, y] (value = [x, y] or { x, y }, finite numbers)',
	signature: 'Pointer(); Evaluate(value) -> vector',
	input: Object.freeze([jsonValueInput]),
	constructor: noArguments,
	parameters: noArguments,
	output: Object.freeze({ kind: 'vector' }),
});

/** Evaluates a Pointer with the Registry-shaped arguments. */
export function evaluatePointer(values: PrimitiveArguments): readonly number[] {
	return new Pointer().evaluate(values.value);
}

/** The Code Primitive of `Pointer` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const pointerImplementation: IPrimitiveImplementation = Object.freeze({
	definition: pointerDefinition,
	evaluate: (args: PrimitiveArguments) => evaluatePointer(args),
});
