/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Distance (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Spatial Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Distance: output = sqrt(sum_i (a_i - b_i)^2). Distance(), evaluate(a, b) -> double; element count mismatch fails Evaluate.
final class Distance {
	const Distance();

	double evaluate(List<double> a, List<double> b) {
		PrimitiveSupport.requireSameDimension(a, b, 'distance: a / b');
		final difference = <double>[for (var i = 0; i < a.length; i++) a[i] - b[i]];
		return PrimitiveSupport.requireFiniteResult(PrimitiveSupport.hypot(difference), 'distance');
	}

	/// Evaluates with Registry-shaped arguments.
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		return const Distance().evaluate(
			PrimitiveSupport.requireVector(args.get('a'), 'distance: a'),
			PrimitiveSupport.requireVector(args.get('b'), 'distance: b'),
		);
	}
}
