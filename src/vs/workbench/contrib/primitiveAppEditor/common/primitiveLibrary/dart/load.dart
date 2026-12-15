/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Load (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Persistence Primitive, 22. Persistence Request, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Load: Load(), evaluate(key) -> json, where the json is the Runtime Host's registry.current.data of key reflected in
/// the next frame. The Library only issues the Persistence Request { operation: load, key } and never touches Storage.
final class Load {
	const Load();

	PrimitivePersistenceRequest evaluate(Object? key) {
		return PrimitivePersistenceRequest(
				PrimitivePersistenceOperation.load, PrimitiveSupport.normalizePersistenceKey(key, 'load'), null, false);
	}

	/// Evaluates with Registry-shaped arguments: the Persistence Request as JSON (an absent key fails Evaluate).
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		return const Load().evaluate(args.get('key')).toJson();
	}
}
