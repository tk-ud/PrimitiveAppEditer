/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Flag (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Story Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>
	/// Flag: output = (flags has name as its own key and that value is true). Flag(), Evaluate(flags, name) -> bool;
	/// flags must be a JSON object (null / array / others fail Evaluate); name is trimmed and an empty name fails Evaluate.
	/// </summary>
	public sealed class Flag
	{
		public bool Evaluate(JsonNode? flags, JsonNode? name)
		{
			if (flags is not JsonObject record || !PrimitiveSupport.IsJsonValue(record))
			{
				throw PrimitiveSupport.Fail("flag: flags must be a JSON object");
			}
			var key = PrimitiveSupport.TrimText(PrimitiveSupport.RequireText(name, "flag: name"));
			if (key.Length == 0)
			{
				throw PrimitiveSupport.Fail("flag: name must not be empty");
			}
			return record.TryGetPropertyValue(key, out var value) && PrimitiveSupport.IsBool(value) && PrimitiveSupport.BoolOf(value);
		}

		/// <summary>Evaluates with Registry-shaped arguments (name has no default: an absent name fails Evaluate).</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			if (!args.Has("name"))
			{
				throw PrimitiveSupport.Fail("flag: name is absent");
			}
			return JsonValue.Create(new Flag().Evaluate(args.Get("flags"), args.Get("name")));
		}
	}
}
