/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Axis (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Input Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, FunctionPrimitiveError, requireFiniteDouble, doubleOrDefault, requireFiniteResult, noArguments, doubleOf, jsonValueInput, doubleOutput } from './support.js';

/**
 * Axis: `v = clamp(value, -1, 1)`, `output = (|v| < dead_zone ? 0 : v) * scale`. `Axis()`,
 * `Evaluate(value, dead_zone, scale) -> double`; value must be a finite number (bool / other fail),
 * `0 <= dead_zone < 1`, scale finite.
 */
export class Axis {

	evaluate(value: unknown, deadZone: number, scale: number): number {
		const x = requireFiniteDouble(value, 'axis: value');
		if (!(deadZone >= 0 && deadZone < 1)) {
			throw new FunctionPrimitiveError(`axis: dead_zone ${String(deadZone)} must satisfy 0 <= dead_zone < 1`);
		}
		const v = Math.min(Math.max(x, -1), 1);
		return requireFiniteResult((Math.abs(v) < deadZone ? 0 : v) * scale, 'axis');
	}
}

export const axisDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'axis',
	executor: 'Axis',
	formula: 'v = clamp(value, -1, 1); output = (|v| < dead_zone ? 0 : v) * scale',
	signature: 'Axis(); Evaluate(value, dead_zone, scale) -> double',
	input: Object.freeze([jsonValueInput]),
	constructor: noArguments,
	parameters: Object.freeze([doubleOf('dead_zone', 0), doubleOf('scale', 1)]),
	output: doubleOutput,
});

/** Evaluates an Axis with the Registry-shaped arguments; absent dead_zone / scale take the Code Primitive defaults. */
export function evaluateAxis(values: PrimitiveArguments): number {
	return new Axis().evaluate(
		values.value,
		doubleOrDefault(values.dead_zone, 0, 'axis: dead_zone'),
		doubleOrDefault(values.scale, 1, 'axis: scale'),
	);
}

/** The Code Primitive of `Axis` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const axisImplementation: IPrimitiveImplementation = Object.freeze({
	definition: axisDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateAxis(args),
});
