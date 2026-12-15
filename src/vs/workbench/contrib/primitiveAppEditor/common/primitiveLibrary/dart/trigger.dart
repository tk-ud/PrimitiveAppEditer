/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Trigger (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Event Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Trigger: output = (number of events > 0). Trigger(), evaluate(events) -> bool; events that are not an array fail Evaluate.
final class Trigger {
	const Trigger();

	bool evaluate(Object? events) {
		if (events is! List) {
			throw PrimitiveSupport.fail('trigger: events must be an array');
		}
		if (!PrimitiveSupport.isJsonValue(events)) {
			throw PrimitiveSupport.fail('trigger: events must be a JSON value');
		}
		return events.isNotEmpty;
	}

	/// Evaluates with Registry-shaped arguments.
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		return const Trigger().evaluate(args.get('events'));
	}
}
