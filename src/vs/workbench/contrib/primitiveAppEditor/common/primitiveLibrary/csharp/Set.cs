/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Set (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. State Primitive, 15. Kind Variable, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>
	/// Set: output = value (assignment; a json value is detached). Set(), Evaluate(value) -> T. The Kind Variable T is
	/// resolved to one concrete kind at registration (15. Kind Variable); the Function Instance carries it.
	/// </summary>
	public sealed class Set
	{
		public const string KindVariable = "T";

		public static readonly string[] Kinds = { "double", "vector", "quaternion", "bool", "text", "json" };

		private readonly string _kind;

		public Set(string? kind)
		{
			if (kind is null || Array.IndexOf(Kinds, kind) < 0)
			{
				throw PrimitiveSupport.Fail($"set: Kind Variable T resolved to '{kind}' is not one of {string.Join(" | ", Kinds)}");
			}
			_kind = kind;
		}

		public JsonNode? Evaluate(JsonNode? value)
		{
			return PrimitiveSupport.RequireValueOfKind(_kind, value, "set: value");
		}

		/// <summary>Evaluates a Set: kinds T is the concrete kind resolved at registration (absent -> Evaluate fails).</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			var set = new Set(kinds.Get(KindVariable));
			if (!args.Has("value"))
			{
				throw PrimitiveSupport.Fail("set: value is absent (no default)");
			}
			return set.Evaluate(args.Get("value"));
		}
	}
}
