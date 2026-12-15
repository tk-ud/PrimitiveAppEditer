/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Save (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Persistence Primitive, 22. Persistence Request, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Save: Save(), evaluate(data, key) -> bool, where the bool is the Runtime Host's Storage commit result reflected in
/// the next frame. The Library only issues the Persistence Request { operation: save, key, data } and never touches
/// Storage (22. Persistence Request).
final class Save {
	const Save();

	PrimitivePersistenceRequest evaluate(Object? data, Object? key) {
		final normalized = PrimitiveSupport.normalizePersistenceKey(key, 'save');
		return PrimitivePersistenceRequest(
				PrimitivePersistenceOperation.save, normalized, PrimitiveSupport.requireJson(data, 'save: data'), true);
	}

	/// Evaluates with Registry-shaped arguments: the Persistence Request as JSON (absent data / key fail Evaluate).
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		if (!args.has('data')) {
			throw PrimitiveSupport.fail('save: data must be a JSON value');
		}
		return const Save().evaluate(args.get('data'), args.get('key')).toJson();
	}
}
