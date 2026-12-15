/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Snapshot (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Data Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>Snapshot: output = a detached copy of value (fixes the value of the evaluated frame). Snapshot(), Evaluate(value) -> json.</summary>
	public sealed class Snapshot
	{
		public JsonNode? Evaluate(JsonNode? value)
		{
			return PrimitiveSupport.RequireJson(value, "snapshot: value");
		}

		/// <summary>Evaluates with Registry-shaped arguments (an absent value fails Evaluate).</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			return PrimitiveSupport.RequireJson(args, "value", "snapshot: value");
		}
	}
}
