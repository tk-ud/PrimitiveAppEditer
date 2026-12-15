/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Choice (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Story Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Choice: 0 <= selection < length(options) -> options[selection], otherwise null (not selected).
/// Choice(), evaluate(options, selection) -> json; the selected option is detached from options.
final class Choice {
	const Choice();

	Object? evaluate(Object? options, double selection) {
		if (options is! List) {
			throw PrimitiveSupport.fail('choice: options must be an array');
		}
		if (!PrimitiveSupport.isJsonValue(options)) {
			throw PrimitiveSupport.fail('choice: options must be a JSON value');
		}
		final position = PrimitiveSupport.requireStoryIndex(selection, 'choice: selection');
		return position >= 0 && position < options.length ? PrimitiveSupport.requireJson(options[position.toInt()], 'choice: option') : null;
	}

	/// Evaluates with Registry-shaped arguments.
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		return const Choice().evaluate(args.get('options'), PrimitiveSupport.requireStoryIndex(args.get('selection'), 'choice: selection'));
	}
}
