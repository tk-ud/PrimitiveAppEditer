/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Add (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. State Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Add: output = value + amount. Add(), evaluate(value, amount) -> double.
final class Add {
	const Add();

	double evaluate(double value, double amount) {
		return PrimitiveSupport.requireFiniteResult(value + amount, 'add');
	}

	/// Evaluates with Registry-shaped arguments; an absent amount takes the Code Primitive default.
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		return const Add().evaluate(
			PrimitiveSupport.requireFiniteDouble(args.get('value'), 'add: value'),
			PrimitiveSupport.doubleOrDefault(args, 'amount', 1, 'add: amount'),
		);
	}
}
