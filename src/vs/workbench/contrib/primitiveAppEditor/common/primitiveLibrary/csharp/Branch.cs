/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Branch (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Story Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>Branch: output = condition ? when_true : when_false. Branch(), Evaluate(condition, when_true, when_false) -> text.</summary>
	public sealed class Branch
	{
		public string Evaluate(bool condition, string whenTrue, string whenFalse)
		{
			return condition ? whenTrue : whenFalse;
		}

		/// <summary>Evaluates with Registry-shaped arguments; absent when_true / when_false take the Code Primitive default "".</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			var condition = PrimitiveSupport.RequireBool(args.Get("condition"), "branch: condition");
			var whenTrue = args.Has("when_true") ? PrimitiveSupport.RequireText(args.Get("when_true"), "branch: when_true") : "";
			var whenFalse = args.Has("when_false") ? PrimitiveSupport.RequireText(args.Get("when_false"), "branch: when_false") : "";
			return JsonValue.Create(new Branch().Evaluate(condition, whenTrue, whenFalse));
		}
	}
}
