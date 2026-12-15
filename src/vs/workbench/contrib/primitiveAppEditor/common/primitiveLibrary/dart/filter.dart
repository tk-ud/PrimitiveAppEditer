/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Filter (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Data Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Filter: output = the records whose field satisfies op against value (original order, detached).
/// Filter(op), evaluate(records, field, value) -> json; op is one of eq | ne | lt | le | gt | ge.
final class Filter {
	Filter(String? op) : _op = _requireOp(op);

	final String _op;

	static String _requireOp(String? op) {
		if (op == null || !PrimitiveSupport.isOneOf(PrimitiveSupport.compareOperators, op)) {
			throw PrimitiveSupport.fail("filter: op '$op' must be one of ${PrimitiveSupport.compareOperators.join(' | ')}");
		}
		return op;
	}

	List<Object?> evaluate(List<Map<String, Object?>> records, String field, Object? value) {
		return <Object?>[
			for (final record in records)
				if (PrimitiveSupport.dataCompare(_op, record, field, value)) PrimitiveSupport.cloneJson(record),
		];
	}

	/// Evaluates with Registry-shaped arguments; an absent op takes "eq" and an absent value null.
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		final filter = Filter(PrimitiveSupport.requireEnumerated(args, 'op', 'eq', PrimitiveSupport.compareOperators, 'filter'));
		final records = PrimitiveSupport.requireRecords(args, 'records', 'filter');
		final field = PrimitiveSupport.requireDataField(args, 'field', 'filter');
		final value = PrimitiveSupport.requireDataScalar(args, 'value', 'filter');
		return filter.evaluate(records, field, value);
	}
}
