/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Axis (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Input Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'dart:math' as math;

import 'support.dart';

/// Axis: v = clamp(value, -1, 1), output = (|v| < dead_zone ? 0 : v) * scale. Axis(), evaluate(value, deadZone, scale)
/// -> double; value must be a finite number (bool / other fail), 0 <= dead_zone < 1, scale finite.
final class Axis {
	const Axis();

	double evaluate(Object? value, double deadZone, double scale) {
		final x = PrimitiveSupport.requireFiniteDouble(value, 'axis: value');
		if (!(deadZone >= 0 && deadZone < 1)) {
			throw PrimitiveSupport.fail('axis: dead_zone $deadZone must satisfy 0 <= dead_zone < 1');
		}
		final v = math.min(math.max(x, -1.0), 1.0);
		return PrimitiveSupport.requireFiniteResult((v.abs() < deadZone ? 0.0 : v) * scale, 'axis');
	}

	/// Evaluates with Registry-shaped arguments; absent dead_zone / scale take the Code Primitive defaults.
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		final deadZone = PrimitiveSupport.doubleOrDefault(args, 'dead_zone', 0, 'axis: dead_zone');
		final scale = PrimitiveSupport.doubleOrDefault(args, 'scale', 1, 'axis: scale');
		return const Axis().evaluate(args.get('value'), deadZone, scale);
	}
}
