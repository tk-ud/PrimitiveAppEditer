/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Scale (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Spatial Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, doubleOrDefault, requireVector, requireFiniteVector, noArguments, doubleOf, vectorOf, vectorOutput } from './support.js';

/** Scale: `output = value * factor` (element-wise). `Scale()`, `Evaluate(value, factor) -> vector`. */
export class Scale {

	evaluate(value: readonly number[], factor: number): readonly number[] {
		return requireFiniteVector(value.map(component => component * factor), 'scale');
	}
}

export const scaleDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'scale',
	executor: 'Scale',
	formula: 'output = value * factor (element-wise)',
	signature: 'Scale(); Evaluate(value, factor) -> vector',
	input: Object.freeze([vectorOf('value')]),
	constructor: noArguments,
	parameters: Object.freeze([doubleOf('factor', 1)]),
	output: vectorOutput,
});

/** Evaluates a Scale with the Registry-shaped arguments; an absent factor takes the Code Primitive default. */
export function evaluateScale(values: PrimitiveArguments): readonly number[] {
	return new Scale().evaluate(requireVector(values.value, 'scale: value'), doubleOrDefault(values.factor, 1, 'scale: factor'));
}

/** The Code Primitive of `Scale` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const scaleImplementation: IPrimitiveImplementation = Object.freeze({
	definition: scaleDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateScale(args),
});
