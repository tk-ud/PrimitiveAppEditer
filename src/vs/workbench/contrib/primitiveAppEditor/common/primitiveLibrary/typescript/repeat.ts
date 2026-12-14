/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Repeat (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Event Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, FunctionPrimitiveError, requireFiniteDouble, doubleOrDefault, requireFiniteResult, noArguments, doubleOf, timeInput, doubleOutput } from './support.js';

/**
 * Repeat: `time < start -> 0`, `time >= start -> floor((time - start) / interval)` (completed intervals).
 * `Repeat()`, `Evaluate(time, start, interval) -> double`; interval <= 0 fails Evaluate.
 */
export class Repeat {

	evaluate(time: number, start: number, interval: number): number {
		if (!(interval > 0)) {
			throw new FunctionPrimitiveError(`repeat: interval ${String(interval)} must be greater than 0`);
		}
		if (time < start) {
			return 0;
		}
		return requireFiniteResult(Math.floor((time - start) / interval), 'repeat');
	}
}

export const repeatDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'repeat',
	executor: 'Repeat',
	formula: 'time < start -> output = 0; time >= start -> output = floor((time - start) / interval)',
	signature: 'Repeat(); Evaluate(time, start, interval) -> double',
	input: timeInput,
	constructor: noArguments,
	parameters: Object.freeze([doubleOf('start', 0), doubleOf('interval', 1)]),
	output: doubleOutput,
});

/** Evaluates a Repeat with the Registry-shaped arguments; absent start / interval take the Code Primitive defaults. */
export function evaluateRepeat(values: PrimitiveArguments): number {
	return new Repeat().evaluate(
		requireFiniteDouble(values.time, 'repeat: time'),
		doubleOrDefault(values.start, 0, 'repeat: start'),
		doubleOrDefault(values.interval, 1, 'repeat: interval'),
	);
}

/** The Code Primitive of `Repeat` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const repeatImplementation: IPrimitiveImplementation = Object.freeze({
	definition: repeatDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateRepeat(args),
});
