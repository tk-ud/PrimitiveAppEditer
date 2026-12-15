/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Branch (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Story Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Branch: output = condition ? when_true : when_false. Branch(), evaluate(condition, whenTrue, whenFalse) -> text.
final class Branch {
	const Branch();

	String evaluate(bool condition, String whenTrue, String whenFalse) {
		return condition ? whenTrue : whenFalse;
	}

	/// Evaluates with Registry-shaped arguments; absent when_true / when_false take the Code Primitive default "".
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		final condition = PrimitiveSupport.requireBool(args.get('condition'), 'branch: condition');
		final whenTrue = args.has('when_true') ? PrimitiveSupport.requireText(args.get('when_true'), 'branch: when_true') : '';
		final whenFalse = args.has('when_false') ? PrimitiveSupport.requireText(args.get('when_false'), 'branch: when_false') : '';
		return const Branch().evaluate(condition, whenTrue, whenFalse);
	}
}
