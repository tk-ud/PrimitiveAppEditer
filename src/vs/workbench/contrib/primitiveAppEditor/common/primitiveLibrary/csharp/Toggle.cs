/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Toggle (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. State Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>Toggle: output = not value. Toggle(), Evaluate(value) -> bool.</summary>
	public sealed class Toggle
	{
		public bool Evaluate(bool value)
		{
			return !value;
		}

		/// <summary>Evaluates with Registry-shaped arguments.</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			return JsonValue.Create(new Toggle().Evaluate(PrimitiveSupport.RequireBool(args.Get("value"), "toggle: value")));
		}
	}
}
