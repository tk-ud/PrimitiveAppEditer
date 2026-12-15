/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Linear (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (16. Linear, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>Linear: y = ax + b; with subtract_b the runtime formula is y = ax - b. Linear(subtractB), Evaluate(a, x, b) -> double.</summary>
	public sealed class Linear
	{
		private readonly bool _subtractB;

		public Linear(bool subtractB)
		{
			_subtractB = subtractB;
		}

		public double Evaluate(double a, double x, double b)
		{
			return PrimitiveSupport.RequireFiniteResult(a * x + (_subtractB ? -b : b), "linear");
		}

		/// <summary>Evaluates with Registry-shaped arguments; absent subtract_b / a / b take the Code Primitive defaults.</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			var subtractB = args.Has("subtract_b") && PrimitiveSupport.RequireBool(args.Get("subtract_b"), "linear: subtract_b");
			return JsonValue.Create(new Linear(subtractB).Evaluate(
				PrimitiveSupport.DoubleOrDefault(args, "a", 1, "linear: a"),
				PrimitiveSupport.RequireFiniteDouble(args.Get("x"), "linear: x"),
				PrimitiveSupport.DoubleOrDefault(args, "b", 0, "linear: b")));
		}
	}
}
