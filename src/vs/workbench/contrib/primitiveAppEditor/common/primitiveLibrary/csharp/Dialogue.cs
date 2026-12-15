/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Dialogue (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Story Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>Dialogue: 0 &lt;= index &lt; length(lines) -> lines[index], otherwise "" (end of dialogue). Dialogue(), Evaluate(lines, index) -> text.</summary>
	public sealed class Dialogue
	{
		public string Evaluate(JsonNode? lines, double index)
		{
			if (lines is not JsonArray array)
			{
				throw PrimitiveSupport.Fail("dialogue: lines must be an array of text");
			}
			foreach (var line in array)
			{
				if (!PrimitiveSupport.IsText(line))
				{
					throw PrimitiveSupport.Fail("dialogue: lines must be an array of text");
				}
			}
			var position = PrimitiveSupport.RequireStoryIndex(JsonValue.Create(index), "dialogue: index");
			return position >= 0 && position < array.Count ? PrimitiveSupport.TextOf(array[(int)position]) : "";
		}

		/// <summary>Evaluates with Registry-shaped arguments; an absent index takes the Code Primitive default.</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			var index = args.Has("index") ? PrimitiveSupport.RequireStoryIndex(args.Get("index"), "dialogue: index") : 0;
			return JsonValue.Create(new Dialogue().Evaluate(args.Get("lines"), index));
		}
	}
}
