/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Rotate (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Spatial Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'dart:math' as math;

import 'support.dart';

/// Rotate: n = axis / |axis|, output = [n.x * sin(angle / 2), n.y * sin(angle / 2), n.z * sin(angle / 2), cos(angle / 2)]
/// (radian). Rotate(), evaluate(axis, angle) -> quaternion; an axis that is not 3 elements or has length 0 fails Evaluate.
final class Rotate {
	const Rotate();

	/// Rotate axis default: the z axis.
	static const List<double> defaultAxis = <double>[0, 0, 1];

	List<double> evaluate(List<double> axis, double angle) {
		if (axis.length != 3) {
			throw PrimitiveSupport.fail('rotate: axis must have 3 elements (got ${axis.length})');
		}
		final length = PrimitiveSupport.hypot(axis);
		if (length == 0) {
			throw PrimitiveSupport.fail('rotate: axis must not have length 0');
		}
		if (!length.isFinite) {
			throw PrimitiveSupport.fail('rotate: axis length $length is not a finite double');
		}
		final s = math.sin(angle / 2);
		return PrimitiveSupport.requireFiniteVector(
			<double>[axis[0] / length * s, axis[1] / length * s, axis[2] / length * s, math.cos(angle / 2)],
			'rotate',
		);
	}

	/// Evaluates with Registry-shaped arguments; an absent axis takes the Code Primitive default.
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		final axis = args.has('axis') ? PrimitiveSupport.requireVector(args.get('axis'), 'rotate: axis') : <double>[...defaultAxis];
		return PrimitiveSupport.vectorNode(
				const Rotate().evaluate(axis, PrimitiveSupport.requireFiniteDouble(args.get('angle'), 'rotate: angle')));
	}
}
