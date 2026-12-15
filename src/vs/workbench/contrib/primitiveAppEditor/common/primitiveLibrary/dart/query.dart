/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Query (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Data Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Query: output = the first record whose field eq value (null when none). Query(), evaluate(records, field, value) -> json.
final class Query {
	const Query();

	Object? evaluate(List<Map<String, Object?>> records, String field, Object? value) {
		for (final record in records) {
			if (PrimitiveSupport.dataEquals(record, field, value)) {
				return PrimitiveSupport.requireJson(record, 'query: record');
			}
		}
		return null;
	}

	/// Evaluates with Registry-shaped arguments (field has no default; an absent value takes null).
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		final records = PrimitiveSupport.requireRecords(args, 'records', 'query');
		final field = PrimitiveSupport.requireDataField(args, 'field', 'query');
		final value = PrimitiveSupport.requireDataScalar(args, 'value', 'query');
		return const Query().evaluate(records, field, value);
	}
}
