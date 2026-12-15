/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Pointer (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Input Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Pointer: output = [x, y]. Pointer(), evaluate(value) -> vector (2 elements); value is [x, y] or { x, y } with finite
/// numbers x / y. Any other shape (other length, extra members, non-finite) fails Evaluate.
final class Pointer {
	const Pointer();

	List<double> evaluate(Object? value) {
		Object? x;
		Object? y;
		if (value is List) {
			if (value.length != 2) {
				throw PrimitiveSupport.fail('pointer: value must be [x, y] (got an array of length ${value.length})');
			}
			x = value[0];
			y = value[1];
		} else if (value is Map) {
			if (value.length != 2 || !value.containsKey('x') || !value.containsKey('y')) {
				throw PrimitiveSupport.fail('pointer: value must be { x, y }');
			}
			x = value['x'];
			y = value['y'];
		} else {
			throw PrimitiveSupport.fail('pointer: value must be [x, y] or { x, y }');
		}
		return <double>[PrimitiveSupport.requireFiniteDouble(x, 'pointer: x'), PrimitiveSupport.requireFiniteDouble(y, 'pointer: y')];
	}

	/// Evaluates with Registry-shaped arguments.
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		return PrimitiveSupport.vectorNode(const Pointer().evaluate(args.get('value')));
	}
}
