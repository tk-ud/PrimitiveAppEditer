/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Clamp (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. State Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'dart:math' as math;

import 'support.dart';

/// Clamp: output = min(max(x, min), max). Clamp(), evaluate(x, min, max) -> double; min > max -> Evaluate fails.
final class Clamp {
	const Clamp();

	double evaluate(double x, double min, double max) {
		if (min > max) {
			throw PrimitiveSupport.fail('clamp: min $min must not be greater than max $max');
		}
		return math.min(math.max(x, min), max);
	}

	/// Evaluates with Registry-shaped arguments; absent min / max take the Code Primitive defaults.
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		return const Clamp().evaluate(
			PrimitiveSupport.requireFiniteDouble(args.get('x'), 'clamp: x'),
			PrimitiveSupport.doubleOrDefault(args, 'min', 0, 'clamp: min'),
			PrimitiveSupport.doubleOrDefault(args, 'max', 1, 'clamp: max'),
		);
	}
}
