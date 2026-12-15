/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Toggle (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. State Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Toggle: output = not value. Toggle(), evaluate(value) -> bool.
final class Toggle {
	const Toggle();

	bool evaluate(bool value) {
		return !value;
	}

	/// Evaluates with Registry-shaped arguments.
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		return const Toggle().evaluate(PrimitiveSupport.requireBool(args.get('value'), 'toggle: value'));
	}
}
