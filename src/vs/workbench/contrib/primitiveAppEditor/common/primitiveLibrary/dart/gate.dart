/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Gate (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Event Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Gate: output = signal and open. Gate(), evaluate(signal, open) -> bool.
final class Gate {
	const Gate();

	bool evaluate(bool signal, bool open) {
		return signal && open;
	}

	/// Evaluates with Registry-shaped arguments; an absent open takes the Code Primitive default.
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		final signal = PrimitiveSupport.requireBool(args.get('signal'), 'gate: signal');
		final open = !args.has('open') || PrimitiveSupport.requireBool(args.get('open'), 'gate: open');
		return const Gate().evaluate(signal, open);
	}
}
