/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Scale (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Spatial Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Scale: output = value * factor (element-wise). Scale(), evaluate(value, factor) -> vector.
final class Scale {
	const Scale();

	List<double> evaluate(List<double> value, double factor) {
		final result = <double>[for (final component in value) component * factor];
		return PrimitiveSupport.requireFiniteVector(result, 'scale');
	}

	/// Evaluates with Registry-shaped arguments; an absent factor takes the Code Primitive default.
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		return PrimitiveSupport.vectorNode(const Scale().evaluate(
			PrimitiveSupport.requireVector(args.get('value'), 'scale: value'),
			PrimitiveSupport.doubleOrDefault(args, 'factor', 1, 'scale: factor'),
		));
	}
}
