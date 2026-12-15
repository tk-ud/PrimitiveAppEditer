/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Move (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Spatial Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Move: output = position + velocity * dt (element-wise). Move(), evaluate(position, velocity, dt) -> vector.
final class Move {
	const Move();

	List<double> evaluate(List<double> position, List<double> velocity, double dt) {
		PrimitiveSupport.requireSameDimension(position, velocity, 'move: position / velocity');
		final result = <double>[for (var i = 0; i < position.length; i++) position[i] + velocity[i] * dt];
		return PrimitiveSupport.requireFiniteVector(result, 'move');
	}

	/// Evaluates with Registry-shaped arguments; an absent dt takes the Code Primitive default.
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		return PrimitiveSupport.vectorNode(const Move().evaluate(
			PrimitiveSupport.requireVector(args.get('position'), 'move: position'),
			PrimitiveSupport.requireVector(args.get('velocity'), 'move: velocity'),
			PrimitiveSupport.doubleOrDefault(args, 'dt', 1, 'move: dt'),
		));
	}
}
