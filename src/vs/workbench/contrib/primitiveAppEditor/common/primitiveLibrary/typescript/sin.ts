/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Sin (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Math Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, requireFiniteDouble, doubleOrDefault, requireFiniteResult, doubleOf, xInput, doubleOutput } from './support.js';

/** Sin: `y = amplitude * sin(frequency * x + phase) + offset` (radian). `Sin()`, `Evaluate(x, amplitude, frequency, phase, offset) -> double`. */
export class Sin {

	evaluate(x: number, amplitude: number, frequency: number, phase: number, offset: number): number {
		return requireFiniteResult(amplitude * Math.sin(frequency * x + phase) + offset, 'sin');
	}
}

export const sinDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'sin',
	executor: 'Sin',
	formula: 'y = amplitude * sin(frequency * x + phase) + offset (radian)',
	signature: 'Sin(); Evaluate(x, amplitude, frequency, phase, offset) -> double',
	input: xInput,
	constructor: Object.freeze([]),
	parameters: Object.freeze([doubleOf('amplitude', 1), doubleOf('frequency', 1), doubleOf('phase', 0), doubleOf('offset', 0)]),
	output: doubleOutput,
});

/** Evaluates a Sin with the Registry-shaped arguments; absent parameters take the Code Primitive defaults. */
export function evaluateSin(values: PrimitiveArguments): number {
	return new Sin().evaluate(
		requireFiniteDouble(values.x, 'sin: x'),
		doubleOrDefault(values.amplitude, 1, 'sin: amplitude'),
		doubleOrDefault(values.frequency, 1, 'sin: frequency'),
		doubleOrDefault(values.phase, 0, 'sin: phase'),
		doubleOrDefault(values.offset, 0, 'sin: offset'),
	);
}

/** The Code Primitive of `Sin` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const sinImplementation: IPrimitiveImplementation = Object.freeze({
	definition: sinDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateSin(args),
});
