/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Set (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. State Primitive, 15. Kind Variable, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Set: output = value (assignment; a json value is detached). SetPrimitive(kind), evaluate(value) -> T. The Kind
/// Variable T is resolved to one concrete kind at registration (15. Kind Variable); the Function Instance carries it.
/// Named `SetPrimitive` so the library does not shadow dart:core `Set` (the same symbol as the TypeScript implementation).
final class SetPrimitive {
	SetPrimitive(String? kind) : _kind = _requireKind(kind);

	static const String kindVariable = 'T';

	static const List<String> kinds = <String>['double', 'vector', 'quaternion', 'bool', 'text', 'json'];

	final String _kind;

	static String _requireKind(String? kind) {
		if (kind == null || !kinds.contains(kind)) {
			throw PrimitiveSupport.fail("set: Kind Variable T resolved to '$kind' is not one of ${kinds.join(' | ')}");
		}
		return kind;
	}

	Object? evaluate(Object? value) {
		return PrimitiveSupport.requireValueOfKind(_kind, value, 'set: value');
	}

	/// Evaluates a Set: kinds T is the concrete kind resolved at registration (absent -> Evaluate fails).
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		final set = SetPrimitive(kinds.get(kindVariable));
		if (!args.has('value')) {
			throw PrimitiveSupport.fail('set: value is absent (no default)');
		}
		return set.evaluate(args.get('value'));
	}
}
