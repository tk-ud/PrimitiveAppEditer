/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Snapshot (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Data Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Snapshot: output = a detached copy of value (fixes the value of the evaluated frame). Snapshot(), evaluate(value) -> json.
final class Snapshot {
	const Snapshot();

	Object? evaluate(Object? value) {
		return PrimitiveSupport.requireJson(value, 'snapshot: value');
	}

	/// Evaluates with Registry-shaped arguments (an absent value fails Evaluate).
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		return PrimitiveSupport.requireJsonArgument(args, 'value', 'snapshot: value');
	}
}
