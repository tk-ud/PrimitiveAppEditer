/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Aggregate (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Data Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'dart:math' as math;

import 'support.dart';

/// Aggregate: count = number of records; sum = total of the field values (0 when empty); min / max / average of the
/// field values (empty when empty). Aggregate(op), evaluate(records, field, empty) -> double. For every op except count
/// the field is required and a record whose field value is not a finite number fails Evaluate.
final class Aggregate {
	Aggregate(String? op) : _op = _requireOp(op);

	static const List<String> operators = <String>['count', 'sum', 'min', 'max', 'average'];

	final String _op;

	static String _requireOp(String? op) {
		if (op == null || !PrimitiveSupport.isOneOf(operators, op)) {
			throw PrimitiveSupport.fail("aggregate: op '$op' must be one of ${operators.join(' | ')}");
		}
		return op;
	}

	double evaluate(List<Map<String, Object?>> records, String field, double empty) {
		if (_op == 'count') {
			return records.length.toDouble();
		}
		if (field.isEmpty) {
			throw PrimitiveSupport.fail('aggregate ($_op): field must not be empty');
		}
		final values = <double>[];
		for (var index = 0; index < records.length; index++) {
			final record = records[index];
			if (!record.containsKey(field) || !PrimitiveSupport.isNumber(record[field])) {
				throw PrimitiveSupport.fail('aggregate ($_op): records[$index].$field must be a finite number');
			}
			values.add(PrimitiveSupport.requireFiniteDouble(record[field], 'aggregate: value'));
		}
		double result;
		switch (_op) {
			case 'sum':
				result = _sum(values);
			case 'min':
				result = values.isEmpty ? empty : _extreme(values, true);
			case 'max':
				result = values.isEmpty ? empty : _extreme(values, false);
			default:
				result = values.isEmpty ? empty : _sum(values) / values.length;
		}
		if (!result.isFinite) {
			throw PrimitiveSupport.fail('aggregate ($_op): result $result is not finite');
		}
		return result;
	}

	static double _sum(List<double> values) {
		var total = 0.0;
		for (final value in values) {
			total += value;
		}
		return total;
	}

	static double _extreme(List<double> values, bool minimum) {
		var result = values[0];
		for (var i = 1; i < values.length; i++) {
			result = minimum ? math.min(result, values[i]) : math.max(result, values[i]);
		}
		return result;
	}

	/// Evaluates with Registry-shaped arguments; absent op / field / empty take "count" / "" / 0.
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		final aggregate = Aggregate(PrimitiveSupport.requireEnumerated(args, 'op', 'count', operators, 'aggregate'));
		final records = PrimitiveSupport.requireRecords(args, 'records', 'aggregate');
		final field = args.has('field') ? PrimitiveSupport.requireText(args.get('field'), 'aggregate: field') : '';
		final empty = PrimitiveSupport.doubleOrDefault(args, 'empty', 0, 'aggregate: empty');
		return aggregate.evaluate(records, field, empty);
	}
}
