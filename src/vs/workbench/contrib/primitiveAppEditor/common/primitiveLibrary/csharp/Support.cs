/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# language support (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (15. Function Definition Contract, 15. Kind Variable,
 *  17. Catalog Primitive Rules, 17. Primitive Library, 17. Primitive Library Conformance, 22. Persistence Request)
 *  .NET standard library only (System / System.Collections.Generic / System.Text.Json). The namespace
 *  PrimitiveAppEditor.PrimitiveLibrary is Library-specific so the types never collide with generated or Application code.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>
	/// Registry-shaped arguments: constructor / input / parameters values keyed by their names. An absent key takes the
	/// Function Definition Contract default; a present key whose value is JSON null is a value (never absent).
	/// </summary>
	public sealed class PrimitiveArguments
	{
		private readonly IReadOnlyDictionary<string, JsonNode?> _values;

		public PrimitiveArguments(IReadOnlyDictionary<string, JsonNode?> values)
		{
			_values = values ?? throw new ArgumentNullException(nameof(values));
		}

		/// <summary>Whether the key is present (a present JSON null is a value).</summary>
		public bool Has(string name) => _values.ContainsKey(name);

		/// <summary>The value of a present key (JSON null = null). Callers check <see cref="Has"/> first.</summary>
		public JsonNode? Get(string name) => _values.TryGetValue(name, out var value) ? value : null;
	}

	/// <summary>Resolved Kind Variables of a Function Instance (Kind Variable name -> concrete kind, 15. Kind Variable).</summary>
	public sealed class PrimitiveKindBindings
	{
		public static readonly PrimitiveKindBindings None = new PrimitiveKindBindings(new Dictionary<string, string>());

		private readonly IReadOnlyDictionary<string, string> _kinds;

		public PrimitiveKindBindings(IReadOnlyDictionary<string, string> kinds)
		{
			_kinds = kinds ?? throw new ArgumentNullException(nameof(kinds));
		}

		public string? Get(string variable) => _kinds.TryGetValue(variable, out var kind) ? kind : null;
	}

	/// <summary>Evaluate failure (type mismatch / out-of-range parameter / dimension mismatch / non-finite result).</summary>
	public sealed class PrimitiveEvaluateException : Exception
	{
		public PrimitiveEvaluateException(string message)
			: base("Primitive App Editor function primitive: " + message)
		{
		}
	}

	/// <summary>Persistence Request operation (22. Persistence Request).</summary>
	public enum PrimitivePersistenceOperation
	{
		Save,
		Load,
	}

	/// <summary>
	/// A Persistence Request as issued by Save / Load (the Runtime Loop adds the binding_uuid). Save / Load never touch
	/// Storage; the Runtime Host processes the Request and reflects the Persistence Result in the next frame.
	/// </summary>
	public sealed class PrimitivePersistenceRequest
	{
		public PrimitivePersistenceRequest(PrimitivePersistenceOperation operation, string key, JsonNode? data, bool hasData)
		{
			Operation = operation;
			Key = key;
			Data = data;
			HasData = hasData;
		}

		public PrimitivePersistenceOperation Operation { get; }

		/// <summary>registry.current.key: Application-defined current identity, trimmed.</summary>
		public string Key { get; }

		/// <summary>Save only: the detached JSON payload.</summary>
		public JsonNode? Data { get; }

		public bool HasData { get; }

		/// <summary>The Request as a JSON value { operation, key, data? } (the conformance vectors expect this form).</summary>
		public JsonNode ToJson()
		{
			var result = new JsonObject
			{
				["operation"] = Operation == PrimitivePersistenceOperation.Save ? "save" : "load",
				["key"] = Key,
			};
			if (HasData)
			{
				result["data"] = Data?.DeepClone();
			}
			return result;
		}
	}

	/// <summary>Value validation and shared operators of the Library (17. Catalog Primitive Rules).</summary>
	public static class PrimitiveSupport
	{
		// #region Value validation

		public static PrimitiveEvaluateException Fail(string message) => new PrimitiveEvaluateException(message);

		private static string Describe(JsonNode? value) => value is null ? "null" : value.GetValueKind().ToString().ToLowerInvariant();

		/// <summary>A JSON number value (finite double), or null when the node is not a number.</summary>
		private static double? NumberOf(JsonNode? value)
		{
			if (value is JsonValue scalar && scalar.GetValueKind() == JsonValueKind.Number)
			{
				try
				{
					return scalar.GetValue<double>();
				}
				catch (Exception error) when (error is FormatException || error is InvalidOperationException || error is OverflowException)
				{
					return double.NaN;
				}
			}
			return null;
		}

		public static bool IsNumber(JsonNode? value) => NumberOf(value) is double number && double.IsFinite(number);

		public static bool IsText(JsonNode? value) => value is JsonValue scalar && scalar.GetValueKind() == JsonValueKind.String;

		public static bool IsBool(JsonNode? value) => value is JsonValue scalar && (scalar.GetValueKind() == JsonValueKind.True || scalar.GetValueKind() == JsonValueKind.False);

		public static string TextOf(JsonNode? value) => value!.GetValue<string>();

		public static bool BoolOf(JsonNode? value) => value!.GetValueKind() == JsonValueKind.True;

		/// <summary>double input / parameter value: a finite number.</summary>
		public static double RequireFiniteDouble(JsonNode? value, string where)
		{
			var number = NumberOf(value);
			if (number is not double result || !double.IsFinite(result))
			{
				throw Fail($"{where} must be a finite double (got {Describe(value)})");
			}
			return result;
		}

		/// <summary>An absent value takes the Code Primitive default (15. Registry Conformance); null is a value.</summary>
		public static double DoubleOrDefault(PrimitiveArguments args, string name, double fallback, string where)
			=> args.Has(name) ? RequireFiniteDouble(args.Get(name), where) : fallback;

		/// <summary>Non-finite result (overflow / NaN) -> Evaluate fails.</summary>
		public static double RequireFiniteResult(double y, string where)
		{
			if (!double.IsFinite(y))
			{
				throw Fail($"{where}: result {y} is not a finite double");
			}
			return y;
		}

		/// <summary>A JSON value: null / text / bool / finite number / array / object of JSON values.</summary>
		public static bool IsJsonValue(JsonNode? value)
		{
			switch (value)
			{
				case null:
					return true;
				case JsonArray array:
					foreach (var item in array)
					{
						if (!IsJsonValue(item))
						{
							return false;
						}
					}
					return true;
				case JsonObject record:
					foreach (var member in record)
					{
						if (!IsJsonValue(member.Value))
						{
							return false;
						}
					}
					return true;
				default:
					var kind = value.GetValueKind();
					return kind == JsonValueKind.String || kind == JsonValueKind.True || kind == JsonValueKind.False || (kind == JsonValueKind.Number && IsNumber(value));
			}
		}

		/// <summary>A JSON value detached from the caller (never aliases Runtime Memory). An absent value fails.</summary>
		public static JsonNode? RequireJson(PrimitiveArguments args, string name, string where)
		{
			if (!args.Has(name))
			{
				throw Fail($"{where} must be a JSON value");
			}
			return RequireJson(args.Get(name), where);
		}

		public static JsonNode? RequireJson(JsonNode? value, string where)
		{
			if (!IsJsonValue(value))
			{
				throw Fail($"{where} must be a JSON value");
			}
			return value?.DeepClone();
		}

		public static bool IsFiniteNumberArray(JsonNode? value)
		{
			if (value is not JsonArray array)
			{
				return false;
			}
			foreach (var item in array)
			{
				if (!IsNumber(item))
				{
					return false;
				}
			}
			return true;
		}

		private static double[] NumbersOf(JsonArray array)
		{
			var result = new double[array.Count];
			for (var i = 0; i < result.Length; i++)
			{
				result[i] = NumberOf(array[i])!.Value;
			}
			return result;
		}

		/// <summary>vector value: a non-empty array of finite numbers (detached).</summary>
		public static double[] RequireVector(JsonNode? value, string where)
		{
			if (!IsFiniteNumberArray(value) || ((JsonArray)value!).Count == 0)
			{
				throw Fail($"{where} must be a vector (non-empty array of finite numbers)");
			}
			return NumbersOf((JsonArray)value!);
		}

		/// <summary>
		/// A value of the concrete kind (Catalog Primitive Rules value validation), detached from the caller:
		/// double = finite number, vector = non-empty finite number array, quaternion = [x, y, z, w] finite numbers,
		/// bool, text, json = JSON value. An absent value fails.
		/// </summary>
		public static JsonNode? RequireValueOfKind(string kind, PrimitiveArguments args, string name, string where)
		{
			if (!args.Has(name))
			{
				throw Fail($"{where} is absent (no default)");
			}
			return RequireValueOfKind(kind, args.Get(name), where);
		}

		public static JsonNode? RequireValueOfKind(string kind, JsonNode? value, string where)
		{
			switch (kind)
			{
				case "double":
					return JsonValue.Create(RequireFiniteDouble(value, where));
				case "vector":
					return VectorNode(RequireVector(value, where));
				case "quaternion":
					if (!IsFiniteNumberArray(value) || ((JsonArray)value!).Count != 4)
					{
						throw Fail($"{where} must be a quaternion ([x, y, z, w] of finite numbers)");
					}
					return VectorNode(NumbersOf((JsonArray)value!));
				case "bool":
					if (!IsBool(value))
					{
						throw Fail($"{where} must be a bool");
					}
					return JsonValue.Create(BoolOf(value));
				case "text":
					if (!IsText(value))
					{
						throw Fail($"{where} must be text");
					}
					return JsonValue.Create(TextOf(value));
				case "json":
					return RequireJson(value, where);
				default:
					throw Fail($"{where}: kind '{kind}' is not a supported value kind");
			}
		}

		public static bool RequireBool(JsonNode? value, string where)
		{
			if (!IsBool(value))
			{
				throw Fail($"{where} must be a bool");
			}
			return BoolOf(value);
		}

		public static string RequireText(JsonNode? value, string where)
		{
			if (!IsText(value))
			{
				throw Fail($"{where} must be text");
			}
			return TextOf(value);
		}

		public static JsonArray VectorNode(IReadOnlyList<double> components)
		{
			var result = new JsonArray();
			foreach (var component in components)
			{
				result.Add(JsonValue.Create(component));
			}
			return result;
		}

		// #endregion

		// #region Shared operators and normalizations

		public static readonly IReadOnlyList<string> CompareOperators = new[] { "eq", "ne", "lt", "le", "gt", "ge" };

		/// <summary>A text selection value (constructor op etc.) that must be one of the enumerated values.</summary>
		public static string RequireEnumerated(PrimitiveArguments args, string name, string fallback, IReadOnlyList<string> allowed, string where)
		{
			if (!args.Has(name))
			{
				return fallback;
			}
			var value = args.Get(name);
			if (!IsText(value) || !IsOneOf(allowed, TextOf(value)))
			{
				throw Fail($"{where}: {name} {(value is null ? "null" : value.ToJsonString())} must be one of {string.Join(" | ", allowed)}");
			}
			return TextOf(value);
		}

		/// <summary>Whether the text is one of the enumerated values (ordinal match).</summary>
		public static bool IsOneOf(IReadOnlyList<string> values, string value)
		{
			foreach (var candidate in values)
			{
				if (string.Equals(candidate, value, StringComparison.Ordinal))
				{
					return true;
				}
			}
			return false;
		}

		/// <summary>Key normalization (Key / Action): bool -> as is, finite number -> value != 0, anything else fails.</summary>
		public static bool NormalizeKeyInput(JsonNode? value, string where)
		{
			if (IsBool(value))
			{
				return BoolOf(value);
			}
			if (IsNumber(value))
			{
				return NumberOf(value)!.Value != 0;
			}
			throw Fail($"{where} must be a bool or a finite number (got {Describe(value)})");
		}

		public static void RequireSameDimension(double[] a, double[] b, string where)
		{
			if (a.Length != b.Length)
			{
				throw Fail($"{where}: element count mismatch ({a.Length} and {b.Length})");
			}
		}

		public static double[] RequireFiniteVector(double[] components, string where)
		{
			foreach (var component in components)
			{
				RequireFiniteResult(component, where);
			}
			return components;
		}

		/// <summary>index (Story): an integer-valued finite number.</summary>
		public static double RequireStoryIndex(JsonNode? value, string where)
		{
			var index = RequireFiniteDouble(value, where);
			if (Math.Floor(index) != index)
			{
				throw Fail($"{where} {index} must be an integer");
			}
			return index;
		}

		/// <summary>
		/// Euclidean length sqrt(sum c^2) of finite components without intermediate overflow / underflow: the components
		/// are scaled by the largest magnitude (a result above the double range is +Infinity and fails as non-finite).
		/// </summary>
		public static double Hypot(IReadOnlyList<double> components)
		{
			var max = 0.0;
			foreach (var component in components)
			{
				var magnitude = Math.Abs(component);
				if (double.IsInfinity(magnitude))
				{
					return double.PositiveInfinity;
				}
				if (magnitude > max)
				{
					max = magnitude;
				}
			}
			if (max == 0)
			{
				return 0;
			}
			var sum = 0.0;
			var compensation = 0.0;
			foreach (var component in components)
			{
				var scaled = component / max;
				var summand = scaled * scaled - compensation;
				var preliminary = sum + summand;
				compensation = (preliminary - sum) - summand;
				sum = preliminary;
			}
			return Math.Sqrt(sum) * max;
		}

		/// <summary>
		/// Whitespace trimmed by text normalization (persistence key / flag name), the same set in every language:
		/// U+0009-U+000D, U+0020, U+00A0, U+1680, U+2000-U+200A, U+2028, U+2029, U+202F, U+205F, U+3000, U+FEFF.
		/// </summary>
		public static bool IsTrimmedWhitespace(char c)
			=> (c >= 0x0009 && c <= 0x000D) || c == 0x0020 || c == 0x00A0 || c == 0x1680 || (c >= 0x2000 && c <= 0x200A)
				|| c == 0x2028 || c == 0x2029 || c == 0x202F || c == 0x205F || c == 0x3000 || c == 0xFEFF;

		public static string TrimText(string text)
		{
			var start = 0;
			var end = text.Length;
			while (start < end && IsTrimmedWhitespace(text[start]))
			{
				start++;
			}
			while (end > start && IsTrimmedWhitespace(text[end - 1]))
			{
				end--;
			}
			return text.Substring(start, end - start);
		}

		// #endregion

		// #region Data record helpers (17. Data Primitive)

		/// <summary>record scalar: text | finite number | bool | null.</summary>
		public static bool IsDataScalar(JsonNode? value) => value is null || IsText(value) || IsBool(value) || IsNumber(value);

		/// <summary>records: a JSON array of JSON objects (anything else fails Evaluate).</summary>
		public static JsonArray RequireRecords(PrimitiveArguments args, string name, string where)
		{
			var value = args.Has(name) ? args.Get(name) : null;
			if (!args.Has(name) || value is not JsonArray array)
			{
				throw Fail($"{where}: records must be an array of objects (got {(args.Has(name) ? Describe(value) : "absent")})");
			}
			for (var index = 0; index < array.Count; index++)
			{
				if (array[index] is not JsonObject)
				{
					throw Fail($"{where}: records[{index}] must be an object (got {Describe(array[index])})");
				}
			}
			if (!IsJsonValue(array))
			{
				throw Fail($"{where}: records must be a JSON value");
			}
			return array;
		}

		/// <summary>field: non-empty text (the record key, matched exactly).</summary>
		public static string RequireDataField(PrimitiveArguments args, string name, string where)
		{
			var value = args.Get(name);
			if (!args.Has(name) || !IsText(value))
			{
				throw Fail($"{where}: field must be text");
			}
			var field = TextOf(value);
			if (field.Length == 0)
			{
				throw Fail($"{where}: field must not be empty");
			}
			return field;
		}

		/// <summary>value: a scalar (text | finite number | bool | null); an absent value takes the default null.</summary>
		public static JsonNode? RequireDataScalar(PrimitiveArguments args, string name, string where)
		{
			if (!args.Has(name))
			{
				return null;
			}
			var value = args.Get(name);
			if (!IsDataScalar(value))
			{
				throw Fail($"{where}: value must be a scalar (text | finite number | bool | null)");
			}
			return value;
		}

		/// <summary>Strict scalar match: same kind and value (text by code units, numbers by value).</summary>
		public static bool ScalarEquals(JsonNode? left, JsonNode? right)
		{
			if (left is null || right is null)
			{
				return left is null && right is null;
			}
			if (IsText(left) && IsText(right))
			{
				return string.Equals(TextOf(left), TextOf(right), StringComparison.Ordinal);
			}
			if (IsBool(left) && IsBool(right))
			{
				return BoolOf(left) == BoolOf(right);
			}
			if (IsNumber(left) && IsNumber(right))
			{
				return NumberOf(left)!.Value == NumberOf(right)!.Value;
			}
			return false;
		}

		public static bool DataEquals(JsonObject record, string field, JsonNode? value)
			=> record.TryGetPropertyValue(field, out var member) && IsDataScalar(member) && ScalarEquals(member, value);

		/// <summary>
		/// record comparison: eq / ne = strict scalar match (a record without the field does not match); lt / le / gt / ge
		/// hold only when both are numbers or both are text (code point order), otherwise they do not hold.
		/// </summary>
		public static bool DataCompare(string op, JsonObject record, string field, JsonNode? value)
		{
			switch (op)
			{
				case "eq": return DataEquals(record, field, value);
				case "ne": return !DataEquals(record, field, value);
			}
			if (!record.TryGetPropertyValue(field, out var left))
			{
				return false;
			}
			int order;
			if (IsNumber(left) && IsNumber(value))
			{
				var a = NumberOf(left)!.Value;
				var b = NumberOf(value)!.Value;
				order = a < b ? -1 : a > b ? 1 : 0;
			}
			else if (IsText(left) && IsText(value))
			{
				order = CompareTextCodePoints(TextOf(left), TextOf(value));
			}
			else
			{
				return false;
			}
			switch (op)
			{
				case "lt": return order < 0;
				case "le": return order <= 0;
				case "gt": return order > 0;
				case "ge": return order >= 0;
				default: throw Fail($"compare operator '{op}' is not one of {string.Join(" | ", CompareOperators)}");
			}
		}

		private static int CodePointAt(string text, int index)
		{
			var c = text[index];
			if (char.IsHighSurrogate(c) && index + 1 < text.Length && char.IsLowSurrogate(text[index + 1]))
			{
				return char.ConvertToUtf32(c, text[index + 1]);
			}
			return c;
		}

		/// <summary>
		/// The Library's text order (17. Primitive Library Conformance): both texts are read as Unicode code point
		/// sequences and compared code point by code point (locale independent); on an equal prefix the text with fewer
		/// code points sorts first. string.CompareOrdinal (UTF-16 code units) is NOT this order. Returns -1, 0 or 1.
		/// </summary>
		public static int CompareTextCodePoints(string left, string right)
		{
			var i = 0;
			var j = 0;
			while (i < left.Length && j < right.Length)
			{
				var a = CodePointAt(left, i);
				var b = CodePointAt(right, j);
				if (a != b)
				{
					return a < b ? -1 : 1;
				}
				i += a > 0xFFFF ? 2 : 1;
				j += b > 0xFFFF ? 2 : 1;
			}
			return (i < left.Length ? 1 : 0) - (j < right.Length ? 1 : 0);
		}

		// #endregion

		// #region Persistence Request (22. Persistence Request)

		/// <summary>registry.current.key of a Save / Load: text, canonical form = trimmed, empty after trim is invalid.</summary>
		public static string NormalizePersistenceKey(JsonNode? value, string where)
		{
			if (!IsText(value))
			{
				throw Fail($"{where}: key must be text (registry.current.key)");
			}
			var key = TrimText(TextOf(value));
			if (key.Length == 0)
			{
				throw Fail($"{where}: key must not be empty (registry.current.key)");
			}
			return key;
		}

		// #endregion
	}
}
