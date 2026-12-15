/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Exp (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Math Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'dart:math' as math;

import 'support.dart';

/// Exp: y = a * e^(k * x) + b. Exp(), evaluate(a, k, x, b) -> double; overflow -> Evaluate fails.
final class Exp {
	const Exp();

	double evaluate(double a, double k, double x, double b) {
		return PrimitiveSupport.requireFiniteResult(a * math.exp(k * x) + b, 'exp');
	}

	/// Evaluates with Registry-shaped arguments; absent parameters take the Code Primitive defaults.
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		return const Exp().evaluate(
			PrimitiveSupport.doubleOrDefault(args, 'a', 1, 'exp: a'),
			PrimitiveSupport.doubleOrDefault(args, 'k', 1, 'exp: k'),
			PrimitiveSupport.requireFiniteDouble(args.get('x'), 'exp: x'),
			PrimitiveSupport.doubleOrDefault(args, 'b', 0, 'exp: b'),
		);
	}
}
