/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Linear (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (16. Linear, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Linear: y = ax + b; with subtract_b the runtime formula is y = ax - b. Linear(subtractB), evaluate(a, x, b) -> double.
final class Linear {
	const Linear(this.subtractB);

	final bool subtractB;

	double evaluate(double a, double x, double b) {
		return PrimitiveSupport.requireFiniteResult(a * x + (subtractB ? -b : b), 'linear');
	}

	/// Evaluates with Registry-shaped arguments; absent subtract_b / a / b take the Code Primitive defaults.
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		final subtractB = args.has('subtract_b') && PrimitiveSupport.requireBool(args.get('subtract_b'), 'linear: subtract_b');
		return Linear(subtractB).evaluate(
			PrimitiveSupport.doubleOrDefault(args, 'a', 1, 'linear: a'),
			PrimitiveSupport.requireFiniteDouble(args.get('x'), 'linear: x'),
			PrimitiveSupport.doubleOrDefault(args, 'b', 0, 'linear: b'),
		);
	}
}
