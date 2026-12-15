/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Dialogue (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Story Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Dialogue: 0 <= index < length(lines) -> lines[index], otherwise "" (end of dialogue). Dialogue(), evaluate(lines, index) -> text.
final class Dialogue {
	const Dialogue();

	String evaluate(Object? lines, double index) {
		if (lines is! List) {
			throw PrimitiveSupport.fail('dialogue: lines must be an array of text');
		}
		for (final line in lines) {
			if (line is! String) {
				throw PrimitiveSupport.fail('dialogue: lines must be an array of text');
			}
		}
		final position = PrimitiveSupport.requireStoryIndex(index, 'dialogue: index');
		return position >= 0 && position < lines.length ? lines[position.toInt()] as String : '';
	}

	/// Evaluates with Registry-shaped arguments; an absent index takes the Code Primitive default.
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		final index = args.has('index') ? PrimitiveSupport.requireStoryIndex(args.get('index'), 'dialogue: index') : 0.0;
		return const Dialogue().evaluate(args.get('lines'), index);
	}
}
