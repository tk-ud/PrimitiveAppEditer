/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart language support (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (15. Function Definition Contract, 15. Kind Variable,
 *  17. Catalog Primitive Rules, 17. Primitive Library, 17. Primitive Library Conformance, 22. Persistence Request)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK. Runs on the Dart VM only: no Build
 *  Target integrates this Library (standalone execution and verification).
 *
 *  JSON values are the dart:convert representation: null / bool / String / num / List<Object?> / Map<String, Object?>.
 *  A number output is a double (binary64); a json output is a deep copy detached from the input.
 *--------------------------------------------------------------------------------------------*/

import 'dart:math' as math;

/// Registry-shaped arguments: constructor / input / parameters values keyed by their names. An absent key takes the
/// Function Definition Contract default; a present key whose value is JSON null is a value (never absent).
final class PrimitiveArguments {
	PrimitiveArguments(Map<String, Object?> values) : _values = Map<String, Object?>.unmodifiable(values);

	final Map<String, Object?> _values;

	/// Whether the key is present (a present JSON null is a value).
	bool has(String name) => _values.containsKey(name);

	/// The value of a present key (JSON null = null). Callers check [has] first.
	Object? get(String name) => _values[name];
}

/// Resolved Kind Variables of a Function Instance (Kind Variable name -> concrete kind, 15. Kind Variable).
final class PrimitiveKindBindings {
	PrimitiveKindBindings(Map<String, String> kinds) : _kinds = Map<String, String>.unmodifiable(kinds);

	static final PrimitiveKindBindings none = PrimitiveKindBindings(const <String, String>{});

	final Map<String, String> _kinds;

	String? get(String variable) => _kinds[variable];
}

/// Evaluate failure (type mismatch / out-of-range parameter / dimension mismatch / non-finite result).
final class PrimitiveEvaluateException implements Exception {
	PrimitiveEvaluateException(String message) : message = 'Primitive App Editor function primitive: $message';

	final String message;

	@override
	String toString() => message;
}

/// Persistence Request operation (22. Persistence Request).
enum PrimitivePersistenceOperation { save, load }

/// A Persistence Request as issued by Save / Load (the Runtime Loop adds the binding_uuid). Save / Load never touch
/// Storage; the Runtime Host processes the Request and reflects the Persistence Result in the next frame.
final class PrimitivePersistenceRequest {
	PrimitivePersistenceRequest(this.operation, this.key, this.data, this.hasData);

	final PrimitivePersistenceOperation operation;

	/// registry.current.key: Application-defined current identity, trimmed.
	final String key;

	/// Save only: the detached JSON payload.
	final Object? data;

	final bool hasData;

	/// The Request as a JSON value { operation, key, data? } (the conformance vectors expect this form).
	Map<String, Object?> toJson() {
		final result = <String, Object?>{
			'operation': operation == PrimitivePersistenceOperation.save ? 'save' : 'load',
			'key': key,
		};
		if (hasData) {
			result['data'] = PrimitiveSupport.cloneJson(data);
		}
		return result;
	}
}

/// The Registry-shaped entry point every executor file exposes as `evaluateArguments`.
typedef PrimitiveEvaluate = Object? Function(PrimitiveArguments args, PrimitiveKindBindings kinds);

/// Value validation and shared operators of the Library (17. Catalog Primitive Rules).
abstract final class PrimitiveSupport {
	// #region Value validation

	static PrimitiveEvaluateException fail(String message) => PrimitiveEvaluateException(message);

	static String _describe(Object? value) {
		if (value == null) {
			return 'null';
		}
		if (value is bool) {
			return 'bool';
		}
		if (value is num) {
			return 'number';
		}
		if (value is String) {
			return 'string';
		}
		if (value is List) {
			return 'array';
		}
		if (value is Map) {
			return 'object';
		}
		return value.runtimeType.toString();
	}

	static bool isNumber(Object? value) => value is num && value.toDouble().isFinite;

	static bool isText(Object? value) => value is String;

	static bool isBool(Object? value) => value is bool;

	static double numberOf(Object? value) => (value as num).toDouble();

	/// double input / parameter value: a finite number.
	static double requireFiniteDouble(Object? value, String where) {
		if (!isNumber(value)) {
			throw fail('$where must be a finite double (got ${_describe(value)})');
		}
		return numberOf(value);
	}

	/// An absent value takes the Code Primitive default (15. Registry Conformance); null is a value.
	static double doubleOrDefault(PrimitiveArguments args, String name, double fallback, String where) =>
			args.has(name) ? requireFiniteDouble(args.get(name), where) : fallback;

	/// Non-finite result (overflow / NaN) -> Evaluate fails.
	static double requireFiniteResult(double y, String where) {
		if (!y.isFinite) {
			throw fail('$where: result $y is not a finite double');
		}
		return y;
	}

	/// A JSON value: null / text / bool / finite number / array / object (text keys) of JSON values.
	static bool isJsonValue(Object? value) {
		if (value == null || value is String || value is bool) {
			return true;
		}
		if (value is num) {
			return value.toDouble().isFinite;
		}
		if (value is List) {
			for (final item in value) {
				if (!isJsonValue(item)) {
					return false;
				}
			}
			return true;
		}
		if (value is Map) {
			for (final entry in value.entries) {
				if (entry.key is! String || !isJsonValue(entry.value)) {
					return false;
				}
			}
			return true;
		}
		return false;
	}

	/// A deep copy of a JSON value (arrays / objects are new instances; never aliases Runtime Memory).
	static Object? cloneJson(Object? value) {
		if (value is List) {
			return <Object?>[for (final item in value) cloneJson(item)];
		}
		if (value is Map) {
			return <String, Object?>{for (final entry in value.entries) entry.key as String: cloneJson(entry.value)};
		}
		return value;
	}

	/// A JSON value detached from the caller (never aliases Runtime Memory). An absent value fails.
	static Object? requireJsonArgument(PrimitiveArguments args, String name, String where) {
		if (!args.has(name)) {
			throw fail('$where must be a JSON value');
		}
		return requireJson(args.get(name), where);
	}

	static Object? requireJson(Object? value, String where) {
		if (!isJsonValue(value)) {
			throw fail('$where must be a JSON value');
		}
		return cloneJson(value);
	}

	static bool isFiniteNumberArray(Object? value) {
		if (value is! List) {
			return false;
		}
		for (final item in value) {
			if (!isNumber(item)) {
				return false;
			}
		}
		return true;
	}

	static List<double> _numbersOf(List<Object?> array) => <double>[for (final item in array) numberOf(item)];

	/// vector value: a non-empty array of finite numbers (detached).
	static List<double> requireVector(Object? value, String where) {
		if (!isFiniteNumberArray(value) || (value as List).isEmpty) {
			throw fail('$where must be a vector (non-empty array of finite numbers)');
		}
		return _numbersOf(value.cast<Object?>());
	}

	/// A value of the concrete kind (Catalog Primitive Rules value validation), detached from the caller:
	/// double = finite number, vector = non-empty finite number array, quaternion = [x, y, z, w] finite numbers,
	/// bool, text, json = JSON value. An absent value fails.
	static Object? requireValueOfKindArgument(String kind, PrimitiveArguments args, String name, String where) {
		if (!args.has(name)) {
			throw fail('$where is absent (no default)');
		}
		return requireValueOfKind(kind, args.get(name), where);
	}

	static Object? requireValueOfKind(String kind, Object? value, String where) {
		switch (kind) {
			case 'double':
				return requireFiniteDouble(value, where);
			case 'vector':
				return vectorNode(requireVector(value, where));
			case 'quaternion':
				if (!isFiniteNumberArray(value) || (value as List).length != 4) {
					throw fail('$where must be a quaternion ([x, y, z, w] of finite numbers)');
				}
				return vectorNode(_numbersOf(value.cast<Object?>()));
			case 'bool':
				return requireBool(value, where);
			case 'text':
				return requireText(value, where);
			case 'json':
				return requireJson(value, where);
			default:
				throw fail("$where: kind '$kind' is not a supported value kind");
		}
	}

	static bool requireBool(Object? value, String where) {
		if (value is! bool) {
			throw fail('$where must be a bool');
		}
		return value;
	}

	static String requireText(Object? value, String where) {
		if (value is! String) {
			throw fail('$where must be text');
		}
		return value;
	}

	static List<Object?> vectorNode(List<double> components) => <Object?>[...components];

	// #endregion

	// #region Shared operators and normalizations

	static const List<String> compareOperators = <String>['eq', 'ne', 'lt', 'le', 'gt', 'ge'];

	/// A text selection value (constructor op etc.) that must be one of the enumerated values.
	static String requireEnumerated(PrimitiveArguments args, String name, String fallback, List<String> allowed, String where) {
		if (!args.has(name)) {
			return fallback;
		}
		final value = args.get(name);
		if (value is! String || !isOneOf(allowed, value)) {
			throw fail('$where: $name ${_describe(value)} must be one of ${allowed.join(' | ')}');
		}
		return value;
	}

	/// Whether the text is one of the enumerated values (exact match).
	static bool isOneOf(List<String> values, String value) => values.contains(value);

	/// Key normalization (Key / Action): bool -> as is, finite number -> value != 0, anything else fails.
	static bool normalizeKeyInput(Object? value, String where) {
		if (value is bool) {
			return value;
		}
		if (isNumber(value)) {
			return numberOf(value) != 0;
		}
		throw fail('$where must be a bool or a finite number (got ${_describe(value)})');
	}

	static void requireSameDimension(List<double> a, List<double> b, String where) {
		if (a.length != b.length) {
			throw fail('$where: element count mismatch (${a.length} and ${b.length})');
		}
	}

	static List<double> requireFiniteVector(List<double> components, String where) {
		for (final component in components) {
			requireFiniteResult(component, where);
		}
		return components;
	}

	/// index (Story): an integer-valued finite number.
	static double requireStoryIndex(Object? value, String where) {
		final index = requireFiniteDouble(value, where);
		if (index.floorToDouble() != index) {
			throw fail('$where $index must be an integer');
		}
		return index;
	}

	/// Euclidean length sqrt(sum c^2) of finite components without intermediate overflow / underflow: the components
	/// are scaled by the largest magnitude (a result above the double range is +Infinity and fails as non-finite).
	static double hypot(List<double> components) {
		var max = 0.0;
		for (final component in components) {
			final magnitude = component.abs();
			if (magnitude.isInfinite) {
				return double.infinity;
			}
			if (magnitude > max) {
				max = magnitude;
			}
		}
		if (max == 0) {
			return 0;
		}
		var sum = 0.0;
		var compensation = 0.0;
		for (final component in components) {
			final scaled = component / max;
			final summand = scaled * scaled - compensation;
			final preliminary = sum + summand;
			compensation = (preliminary - sum) - summand;
			sum = preliminary;
		}
		return math.sqrt(sum) * max;
	}

	/// Whitespace trimmed by text normalization (persistence key / flag name), the same set in every language:
	/// U+0009-U+000D, U+0020, U+00A0, U+1680, U+2000-U+200A, U+2028, U+2029, U+202F, U+205F, U+3000, U+FEFF.
	static bool isTrimmedWhitespace(int c) =>
			(c >= 0x0009 && c <= 0x000D) ||
			c == 0x0020 ||
			c == 0x00A0 ||
			c == 0x1680 ||
			(c >= 0x2000 && c <= 0x200A) ||
			c == 0x2028 ||
			c == 0x2029 ||
			c == 0x202F ||
			c == 0x205F ||
			c == 0x3000 ||
			c == 0xFEFF;

	static String trimText(String text) {
		var start = 0;
		var end = text.length;
		while (start < end && isTrimmedWhitespace(text.codeUnitAt(start))) {
			start++;
		}
		while (end > start && isTrimmedWhitespace(text.codeUnitAt(end - 1))) {
			end--;
		}
		return text.substring(start, end);
	}

	// #endregion

	// #region Data record helpers (17. Data Primitive)

	/// record scalar: text | finite number | bool | null.
	static bool isDataScalar(Object? value) => value == null || value is String || value is bool || isNumber(value);

	/// records: a JSON array of JSON objects (anything else fails Evaluate).
	static List<Map<String, Object?>> requireRecords(PrimitiveArguments args, String name, String where) {
		final value = args.has(name) ? args.get(name) : null;
		if (!args.has(name) || value is! List) {
			throw fail('$where: records must be an array of objects (got ${args.has(name) ? _describe(value) : 'absent'})');
		}
		for (var index = 0; index < value.length; index++) {
			if (value[index] is! Map) {
				throw fail('$where: records[$index] must be an object (got ${_describe(value[index])})');
			}
		}
		if (!isJsonValue(value)) {
			throw fail('$where: records must be a JSON value');
		}
		return <Map<String, Object?>>[for (final record in value) (record as Map).cast<String, Object?>()];
	}

	/// field: non-empty text (the record key, matched exactly).
	static String requireDataField(PrimitiveArguments args, String name, String where) {
		final value = args.get(name);
		if (!args.has(name) || value is! String) {
			throw fail('$where: field must be text');
		}
		if (value.isEmpty) {
			throw fail('$where: field must not be empty');
		}
		return value;
	}

	/// value: a scalar (text | finite number | bool | null); an absent value takes the default null.
	static Object? requireDataScalar(PrimitiveArguments args, String name, String where) {
		if (!args.has(name)) {
			return null;
		}
		final value = args.get(name);
		if (!isDataScalar(value)) {
			throw fail('$where: value must be a scalar (text | finite number | bool | null)');
		}
		return value;
	}

	/// Strict scalar match: same kind and value (text by code units, numbers by value).
	static bool scalarEquals(Object? left, Object? right) {
		if (left == null || right == null) {
			return left == null && right == null;
		}
		if (left is String && right is String) {
			return left == right;
		}
		if (left is bool && right is bool) {
			return left == right;
		}
		if (isNumber(left) && isNumber(right)) {
			return numberOf(left) == numberOf(right);
		}
		return false;
	}

	static bool dataEquals(Map<String, Object?> record, String field, Object? value) =>
			record.containsKey(field) && isDataScalar(record[field]) && scalarEquals(record[field], value);

	/// record comparison: eq / ne = strict scalar match (a record without the field does not match); lt / le / gt / ge
	/// hold only when both are numbers or both are text (code point order), otherwise they do not hold.
	static bool dataCompare(String op, Map<String, Object?> record, String field, Object? value) {
		switch (op) {
			case 'eq':
				return dataEquals(record, field, value);
			case 'ne':
				return !dataEquals(record, field, value);
		}
		if (!record.containsKey(field)) {
			return false;
		}
		final left = record[field];
		int order;
		if (isNumber(left) && isNumber(value)) {
			final a = numberOf(left);
			final b = numberOf(value);
			order = a < b ? -1 : (a > b ? 1 : 0);
		} else if (left is String && value is String) {
			order = compareTextCodePoints(left, value);
		} else {
			return false;
		}
		switch (op) {
			case 'lt':
				return order < 0;
			case 'le':
				return order <= 0;
			case 'gt':
				return order > 0;
			case 'ge':
				return order >= 0;
			default:
				throw fail("compare operator '$op' is not one of ${compareOperators.join(' | ')}");
		}
	}

	/// The Library's text order (17. Primitive Library Conformance): both texts are read as Unicode code point
	/// sequences and compared code point by code point (locale independent); on an equal prefix the text with fewer
	/// code points sorts first. String.compareTo (UTF-16 code units) is NOT this order. Returns -1, 0 or 1.
	static int compareTextCodePoints(String left, String right) {
		final a = left.runes.iterator;
		final b = right.runes.iterator;
		while (true) {
			final hasA = a.moveNext();
			final hasB = b.moveNext();
			if (!hasA || !hasB) {
				return (hasA ? 1 : 0) - (hasB ? 1 : 0);
			}
			if (a.current != b.current) {
				return a.current < b.current ? -1 : 1;
			}
		}
	}

	// #endregion

	// #region Persistence Request (22. Persistence Request)

	/// registry.current.key of a Save / Load: text, canonical form = trimmed, empty after trim is invalid.
	static String normalizePersistenceKey(Object? value, String where) {
		if (value is! String) {
			throw fail('$where: key must be text (registry.current.key)');
		}
		final key = trimText(value);
		if (key.isEmpty) {
			throw fail('$where: key must not be empty (registry.current.key)');
		}
		return key;
	}

	// #endregion
}
