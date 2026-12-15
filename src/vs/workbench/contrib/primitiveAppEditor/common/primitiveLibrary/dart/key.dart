/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Key (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Input Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Key: output = Key normalization(value) (pressed or not). Key(), evaluate(value) -> bool.
final class Key {
	const Key();

	bool evaluate(Object? value) {
		return PrimitiveSupport.normalizeKeyInput(value, 'key: value');
	}

	/// Evaluates with Registry-shaped arguments (an absent value fails Evaluate).
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		if (!args.has('value')) {
			throw PrimitiveSupport.fail('key: value is absent');
		}
		return const Key().evaluate(args.get('value'));
	}
}
