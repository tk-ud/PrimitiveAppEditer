/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Logistic (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Math Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'dart:math' as math;

import 'support.dart';

/// Logistic: y = limit / (1 + e^(-steepness * (x - midpoint))). Logistic(), evaluate(x, limit, steepness, midpoint) -> double.
final class Logistic {
	const Logistic();

	double evaluate(double x, double limit, double steepness, double midpoint) {
		return PrimitiveSupport.requireFiniteResult(limit / (1 + math.exp(-steepness * (x - midpoint))), 'logistic');
	}

	/// Evaluates with Registry-shaped arguments; absent parameters take the Code Primitive defaults.
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		return const Logistic().evaluate(
			PrimitiveSupport.requireFiniteDouble(args.get('x'), 'logistic: x'),
			PrimitiveSupport.doubleOrDefault(args, 'limit', 1, 'logistic: limit'),
			PrimitiveSupport.doubleOrDefault(args, 'steepness', 1, 'logistic: steepness'),
			PrimitiveSupport.doubleOrDefault(args, 'midpoint', 0, 'logistic: midpoint'),
		);
	}
}
