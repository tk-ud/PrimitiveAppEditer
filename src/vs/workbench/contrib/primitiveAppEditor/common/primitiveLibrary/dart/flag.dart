/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Flag (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Story Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Flag: output = (flags has name as its own key and that value is true). Flag(), evaluate(flags, name) -> bool;
/// flags must be a JSON object (null / array / others fail Evaluate); name is trimmed and an empty name fails Evaluate.
final class Flag {
	const Flag();

	bool evaluate(Object? flags, Object? name) {
		if (flags is! Map || !PrimitiveSupport.isJsonValue(flags)) {
			throw PrimitiveSupport.fail('flag: flags must be a JSON object');
		}
		final key = PrimitiveSupport.trimText(PrimitiveSupport.requireText(name, 'flag: name'));
		if (key.isEmpty) {
			throw PrimitiveSupport.fail('flag: name must not be empty');
		}
		return flags.containsKey(key) && flags[key] == true;
	}

	/// Evaluates with Registry-shaped arguments (name has no default: an absent name fails Evaluate).
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		if (!args.has('name')) {
			throw PrimitiveSupport.fail('flag: name is absent');
		}
		return const Flag().evaluate(args.get('flags'), args.get('name'));
	}
}
