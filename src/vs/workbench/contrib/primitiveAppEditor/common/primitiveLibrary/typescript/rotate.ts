/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Rotate (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Spatial Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, FunctionPrimitiveError, requireFiniteDouble, requireVector, requireFiniteVector, noArguments } from './support.js';

/**
 * Rotate: `n = axis / |axis|`, `output = [n.x * sin(angle / 2), n.y * sin(angle / 2), n.z * sin(angle / 2), cos(angle / 2)]`
 * (angle in radian). `Rotate()`, `Evaluate(axis, angle) -> quaternion`; an axis that is not 3 elements or has length 0
 * fails Evaluate.
 */
export class Rotate {

	evaluate(axis: readonly number[], angle: number): readonly number[] {
		if (axis.length !== 3) {
			throw new FunctionPrimitiveError(`rotate: axis must have 3 elements (got ${axis.length})`);
		}
		const length = Math.hypot(axis[0], axis[1], axis[2]);
		if (length === 0) {
			throw new FunctionPrimitiveError('rotate: axis must not have length 0');
		}
		if (!Number.isFinite(length)) {
			throw new FunctionPrimitiveError(`rotate: axis length ${String(length)} is not a finite double`);
		}
		const s = Math.sin(angle / 2);
		return requireFiniteVector([axis[0] / length * s, axis[1] / length * s, axis[2] / length * s, Math.cos(angle / 2)], 'rotate');
	}
}

/** Rotate `axis` default: the z axis. */
export const ROTATE_DEFAULT_AXIS: readonly number[] = Object.freeze([0, 0, 1]);

export const rotateDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'rotate',
	executor: 'Rotate',
	formula: 'n = axis / |axis|; output = [n.x * sin(angle / 2), n.y * sin(angle / 2), n.z * sin(angle / 2), cos(angle / 2)] (radian)',
	signature: 'Rotate(); Evaluate(axis, angle) -> quaternion',
	input: Object.freeze([Object.freeze({ name: 'angle', kind: 'double' })]),
	constructor: noArguments,
	parameters: Object.freeze([Object.freeze({ name: 'axis', kind: 'vector', default: ROTATE_DEFAULT_AXIS })]),
	output: Object.freeze({ kind: 'quaternion' }),
});

/** Evaluates a Rotate with the Registry-shaped arguments; an absent axis takes the Code Primitive default. */
export function evaluateRotate(values: PrimitiveArguments): readonly number[] {
	return new Rotate().evaluate(
		values.axis === undefined ? ROTATE_DEFAULT_AXIS : requireVector(values.axis, 'rotate: axis'),
		requireFiniteDouble(values.angle, 'rotate: angle'),
	);
}

/** The Code Primitive of `Rotate` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const rotateImplementation: IPrimitiveImplementation = Object.freeze({
	definition: rotateDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateRotate(args),
});
