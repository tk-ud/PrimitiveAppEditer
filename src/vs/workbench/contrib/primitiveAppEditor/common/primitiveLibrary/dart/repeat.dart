/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Repeat (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Event Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Repeat: time < start -> 0, time >= start -> floor((time - start) / interval) (completed intervals).
/// Repeat(), evaluate(time, start, interval) -> double; interval <= 0 fails Evaluate.
final class Repeat {
	const Repeat();

	double evaluate(double time, double start, double interval) {
		if (!(interval > 0)) {
			throw PrimitiveSupport.fail('repeat: interval $interval must be greater than 0');
		}
		if (time < start) {
			return 0;
		}
		return PrimitiveSupport.requireFiniteResult(((time - start) / interval).floorToDouble(), 'repeat');
	}

	/// Evaluates with Registry-shaped arguments; absent start / interval take the Code Primitive defaults.
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		return const Repeat().evaluate(
			PrimitiveSupport.requireFiniteDouble(args.get('time'), 'repeat: time'),
			PrimitiveSupport.doubleOrDefault(args, 'start', 0, 'repeat: start'),
			PrimitiveSupport.doubleOrDefault(args, 'interval', 1, 'repeat: interval'),
		);
	}
}
