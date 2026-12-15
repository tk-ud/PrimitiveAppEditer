/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Compare (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. State Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Compare: eq = |a - b| <= epsilon, ne = not eq, lt / le / gt / ge = a < b / a <= b / a > b / a >= b
/// (epsilon acts on eq / ne only). Compare(op), evaluate(a, b, epsilon) -> bool; an op outside the enumeration or
/// epsilon < 0 fails Evaluate.
final class Compare {
	Compare(String? op) : _op = _requireOp(op);

	final String _op;

	static String _requireOp(String? op) {
		if (op == null || !PrimitiveSupport.isOneOf(PrimitiveSupport.compareOperators, op)) {
			throw PrimitiveSupport.fail("compare: op '$op' must be one of ${PrimitiveSupport.compareOperators.join(' | ')}");
		}
		return op;
	}

	bool evaluate(double a, double b, double epsilon) {
		if (epsilon < 0) {
			throw PrimitiveSupport.fail('compare: epsilon $epsilon must not be negative');
		}
		switch (_op) {
			case 'eq':
				return (a - b).abs() <= epsilon;
			case 'ne':
				return !((a - b).abs() <= epsilon);
			case 'lt':
				return a < b;
			case 'le':
				return a <= b;
			case 'gt':
				return a > b;
			default:
				return a >= b;
		}
	}

	/// Evaluates with Registry-shaped arguments; an absent op / b / epsilon takes the Code Primitive default.
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		final compare = Compare(PrimitiveSupport.requireEnumerated(args, 'op', 'eq', PrimitiveSupport.compareOperators, 'compare'));
		return compare.evaluate(
			PrimitiveSupport.requireFiniteDouble(args.get('a'), 'compare: a'),
			PrimitiveSupport.doubleOrDefault(args, 'b', 0, 'compare: b'),
			PrimitiveSupport.doubleOrDefault(args, 'epsilon', 0, 'compare: epsilon'),
		);
	}
}
