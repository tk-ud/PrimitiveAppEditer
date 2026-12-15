/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime Library, C#: shared support (runtime.library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (22. Runtime Contract, 31. Generated Function Runtime)
 *  .NET standard library only (System / System.Collections.Generic / System.Text.Json) plus the Primitive Library csharp
 *  implementations. The namespace PrimitiveAppEditor.RuntimeLibrary is Library-specific so the types never collide with
 *  generated or Application code. The Library never reads or writes Storage (PostgreSQL / SQLite).
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using PrimitiveAppEditor.PrimitiveLibrary;

namespace PrimitiveAppEditor.RuntimeLibrary
{
	/// <summary>The two kinds of reject of the Runtime Contract: a Load reject (the Runtime does not start) or a frame reject.</summary>
	public enum RuntimeRejectKind
	{
		Load,
		Frame,
	}

	/// <summary>
	/// A reject of the Runtime Library. <see cref="Bindings"/> names the <c>function_binding.uuid</c>s the reject is attributed
	/// to (every binding of a cycle, otherwise the one binding a rule names; empty when no binding is responsible).
	/// Conformance compares <see cref="Kind"/> and <see cref="Bindings"/> only, never the message wording (22. Runtime Conformance).
	/// </summary>
	public sealed class RuntimeLibraryException : Exception
	{
		public RuntimeLibraryException(RuntimeRejectKind kind, string message, IEnumerable<string>? bindings = null)
			: base($"Primitive App Editor runtime library: {(kind == RuntimeRejectKind.Load ? "load" : "frame")} reject: {message}")
		{
			Kind = kind;
			Bindings = (bindings ?? Array.Empty<string>()).OrderBy(uuid => uuid, StringComparer.Ordinal).ToArray();
		}

		public RuntimeRejectKind Kind { get; }

		/// <summary>The binding uuids the reject is attributed to, in ordinal order.</summary>
		public IReadOnlyList<string> Bindings { get; }
	}

	/// <summary>Value checks shared by the Runtime Library (the same rules as the typescript Runtime Library).</summary>
	public static class RuntimeSupport
	{
		private static readonly Regex Uuid = new Regex("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

		/// <summary>2^53 - 1: the largest integer a binary64 represents exactly with its neighbours (Number.MAX_SAFE_INTEGER).</summary>
		private const double MaxSafeInteger = 9007199254740991;

		public static RuntimeLibraryException LoadReject(string message, IEnumerable<string>? bindings = null) => new RuntimeLibraryException(RuntimeRejectKind.Load, message, bindings);

		public static RuntimeLibraryException FrameReject(string message, IEnumerable<string>? bindings = null) => new RuntimeLibraryException(RuntimeRejectKind.Frame, message, bindings);

		/// <summary>A Machine Identity (UUID, compared case-insensitively).</summary>
		public static bool IsUuid(JsonNode? value) => IsText(value) && Uuid.IsMatch(value!.GetValue<string>());

		public static bool IsText(JsonNode? value) => PrimitiveSupport.IsText(value);

		public static bool IsBool(JsonNode? value) => PrimitiveSupport.IsBool(value);

		/// <summary>A finite JSON number.</summary>
		public static bool IsFiniteNumber(JsonNode? value) => PrimitiveSupport.IsNumber(value);

		public static double NumberOf(JsonNode? value) => value!.GetValue<double>();

		/// <summary>A finite integral number within the safe integer range (Number.isSafeInteger).</summary>
		public static bool IsSafeInteger(JsonNode? value)
		{
			if (!IsFiniteNumber(value))
			{
				return false;
			}
			var number = NumberOf(value);
			return Math.Floor(number) == number && Math.Abs(number) <= MaxSafeInteger;
		}

		public static bool IsFiniteNumberArray(JsonNode? value) => PrimitiveSupport.IsFiniteNumberArray(value);

		/// <summary>A JSON value: null / text / bool / finite number / array / object of JSON values.</summary>
		public static bool IsJsonValue(JsonNode? value) => PrimitiveSupport.IsJsonValue(value);

		/// <summary>
		/// The canonical JSON form of a value handed to the Library (a Definition, an Initial State or a Frame Input): the value
		/// is serialized and parsed again, so values built in process (e.g. <c>JsonValue.Create(10)</c> from an int) read like the
		/// same JSON text. False when the value has no JSON text (e.g. a non-finite number): the caller rejects it.
		/// </summary>
		public static bool TryCanonical(JsonNode? value, out JsonNode? canonical)
		{
			if (value is null)
			{
				canonical = null;
				return true;
			}
			try
			{
				canonical = JsonNode.Parse(value.ToJsonString());
				return true;
			}
			catch (Exception error) when (error is ArgumentException || error is InvalidOperationException || error is JsonException || error is NotSupportedException)
			{
				canonical = null;
				return false;
			}
		}

		/// <summary>A detached copy of a value (never aliases Runtime Memory; a node has a single parent in System.Text.Json).</summary>
		public static JsonNode? Detach(JsonNode? value) => value?.DeepClone();

		/// <summary>The members of an object, in document order.</summary>
		public static IEnumerable<KeyValuePair<string, JsonNode?>> MembersOf(JsonObject value) => value;

		/// <summary>The member of an object when present (a present JSON null is present).</summary>
		public static bool TryMember(JsonObject value, string name, out JsonNode? member) => value.TryGetPropertyValue(name, out member);

		/// <summary>The text of a JSON text value, otherwise null.</summary>
		public static string? TextOrNull(JsonNode? value) => IsText(value) ? value!.GetValue<string>() : null;

		/// <summary>JavaScript String.prototype.trim (the same whitespace set as the Primitive Library text normalization).</summary>
		public static string Trim(string text) => PrimitiveSupport.TrimText(text);

		/// <summary>A short description of a value for messages.</summary>
		public static string Describe(JsonNode? value) => value is null ? "null" : value.ToJsonString();

		/// <summary>A JSON value kind name (object / array / string / number / true / false / null).</summary>
		public static JsonValueKind KindOf(JsonNode? value) => value is null ? JsonValueKind.Null : value.GetValueKind();
	}
}
