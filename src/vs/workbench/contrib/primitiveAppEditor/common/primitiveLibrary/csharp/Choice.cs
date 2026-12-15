/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Choice (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Story Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>
	/// Choice: 0 &lt;= selection &lt; length(options) -> options[selection], otherwise null (not selected).
	/// Choice(), Evaluate(options, selection) -> json; the selected option is detached from options.
	/// </summary>
	public sealed class Choice
	{
		public JsonNode? Evaluate(JsonNode? options, double selection)
		{
			if (options is not JsonArray array)
			{
				throw PrimitiveSupport.Fail("choice: options must be an array");
			}
			if (!PrimitiveSupport.IsJsonValue(array))
			{
				throw PrimitiveSupport.Fail("choice: options must be a JSON value");
			}
			var position = PrimitiveSupport.RequireStoryIndex(JsonValue.Create(selection), "choice: selection");
			return position >= 0 && position < array.Count ? PrimitiveSupport.RequireJson(array[(int)position], "choice: option") : null;
		}

		/// <summary>Evaluates with Registry-shaped arguments.</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			return new Choice().Evaluate(args.Get("options"), PrimitiveSupport.RequireStoryIndex(args.Get("selection"), "choice: selection"));
		}
	}
}
