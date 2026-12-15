/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Delay (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Event Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Delay: output = (time - start >= duration). Delay(), evaluate(time, start, duration) -> bool; duration < 0 fails Evaluate.
final class Delay {
	const Delay();

	bool evaluate(double time, double start, double duration) {
		if (duration < 0) {
			throw PrimitiveSupport.fail('delay: duration $duration must not be negative');
		}
		return PrimitiveSupport.requireFiniteResult(time - start, 'delay') >= duration;
	}

	/// Evaluates with Registry-shaped arguments; absent start / duration take the Code Primitive defaults.
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		return const Delay().evaluate(
			PrimitiveSupport.requireFiniteDouble(args.get('time'), 'delay: time'),
			PrimitiveSupport.doubleOrDefault(args, 'start', 0, 'delay: start'),
			PrimitiveSupport.doubleOrDefault(args, 'duration', 0, 'delay: duration'),
		);
	}
}
