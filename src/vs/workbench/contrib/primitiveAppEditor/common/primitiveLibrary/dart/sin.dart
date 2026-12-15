/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Sin (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Math Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'dart:math' as math;

import 'support.dart';

/// Sin: y = amplitude * sin(frequency * x + phase) + offset (radian). Sin(), evaluate(x, amplitude, frequency, phase, offset) -> double.
final class Sin {
	const Sin();

	double evaluate(double x, double amplitude, double frequency, double phase, double offset) {
		return PrimitiveSupport.requireFiniteResult(amplitude * math.sin(frequency * x + phase) + offset, 'sin');
	}

	/// Evaluates with Registry-shaped arguments; absent parameters take the Code Primitive defaults.
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		return const Sin().evaluate(
			PrimitiveSupport.requireFiniteDouble(args.get('x'), 'sin: x'),
			PrimitiveSupport.doubleOrDefault(args, 'amplitude', 1, 'sin: amplitude'),
			PrimitiveSupport.doubleOrDefault(args, 'frequency', 1, 'sin: frequency'),
			PrimitiveSupport.doubleOrDefault(args, 'phase', 0, 'sin: phase'),
			PrimitiveSupport.doubleOrDefault(args, 'offset', 0, 'sin: offset'),
		);
	}
}
