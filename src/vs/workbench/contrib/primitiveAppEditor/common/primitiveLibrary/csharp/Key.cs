/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Key (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Input Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>Key: output = Key normalization(value) (pressed or not). Key(), Evaluate(value) -> bool.</summary>
	public sealed class Key
	{
		public bool Evaluate(JsonNode? value)
		{
			return PrimitiveSupport.NormalizeKeyInput(value, "key: value");
		}

		/// <summary>Evaluates with Registry-shaped arguments (an absent value fails Evaluate).</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			if (!args.Has("value"))
			{
				throw PrimitiveSupport.Fail("key: value is absent");
			}
			return JsonValue.Create(new Key().Evaluate(args.Get("value")));
		}
	}
}
