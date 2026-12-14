/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Delay (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Event Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, FunctionPrimitiveError, requireFiniteDouble, doubleOrDefault, requireFiniteResult, noArguments, doubleOf, timeInput, boolOutput } from './support.js';

/** Delay: `output = (time - start >= duration)`. `Delay()`, `Evaluate(time, start, duration) -> bool`; duration < 0 fails Evaluate. */
export class Delay {

	evaluate(time: number, start: number, duration: number): boolean {
		if (duration < 0) {
			throw new FunctionPrimitiveError(`delay: duration ${String(duration)} must not be negative`);
		}
		return requireFiniteResult(time - start, 'delay') >= duration;
	}
}

export const delayDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'delay',
	executor: 'Delay',
	formula: 'output = (time - start >= duration)',
	signature: 'Delay(); Evaluate(time, start, duration) -> bool',
	input: timeInput,
	constructor: noArguments,
	parameters: Object.freeze([doubleOf('start', 0), doubleOf('duration', 0)]),
	output: boolOutput,
});

/** Evaluates a Delay with the Registry-shaped arguments; absent start / duration take the Code Primitive defaults. */
export function evaluateDelay(values: PrimitiveArguments): boolean {
	return new Delay().evaluate(
		requireFiniteDouble(values.time, 'delay: time'),
		doubleOrDefault(values.start, 0, 'delay: start'),
		doubleOrDefault(values.duration, 0, 'delay: duration'),
	);
}

/** The Code Primitive of `Delay` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const delayImplementation: IPrimitiveImplementation = Object.freeze({
	definition: delayDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateDelay(args),
});
