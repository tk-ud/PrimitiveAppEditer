/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Move (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Spatial Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, doubleOrDefault, requireVector, requireSameDimension, requireFiniteVector, noArguments, doubleOf, vectorOf, vectorOutput } from './support.js';

/** Move: `output = position + velocity * dt` (element-wise). `Move()`, `Evaluate(position, velocity, dt) -> vector`. */
export class Move {

	evaluate(position: readonly number[], velocity: readonly number[], dt: number): readonly number[] {
		requireSameDimension(position, velocity, 'move: position / velocity');
		return requireFiniteVector(position.map((p, i) => p + velocity[i] * dt), 'move');
	}
}

export const moveDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'move',
	executor: 'Move',
	formula: 'output = position + velocity * dt (element-wise)',
	signature: 'Move(); Evaluate(position, velocity, dt) -> vector',
	input: Object.freeze([vectorOf('position'), vectorOf('velocity')]),
	constructor: noArguments,
	parameters: Object.freeze([doubleOf('dt', 1)]),
	output: vectorOutput,
});

/** Evaluates a Move with the Registry-shaped arguments; an absent dt takes the Code Primitive default. */
export function evaluateMove(values: PrimitiveArguments): readonly number[] {
	return new Move().evaluate(
		requireVector(values.position, 'move: position'),
		requireVector(values.velocity, 'move: velocity'),
		doubleOrDefault(values.dt, 1, 'move: dt'),
	);
}

/** The Code Primitive of `Move` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const moveImplementation: IPrimitiveImplementation = Object.freeze({
	definition: moveDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateMove(args),
});
