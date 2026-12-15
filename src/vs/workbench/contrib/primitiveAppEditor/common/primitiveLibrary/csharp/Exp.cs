/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Exp (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Math Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>Exp: y = a * e^(k * x) + b. Exp(), Evaluate(a, k, x, b) -> double; overflow -> Evaluate fails.</summary>
	public sealed class Exp
	{
		public double Evaluate(double a, double k, double x, double b)
		{
			return PrimitiveSupport.RequireFiniteResult(a * Math.Exp(k * x) + b, "exp");
		}

		/// <summary>Evaluates with Registry-shaped arguments; absent parameters take the Code Primitive defaults.</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			return JsonValue.Create(new Exp().Evaluate(
				PrimitiveSupport.DoubleOrDefault(args, "a", 1, "exp: a"),
				PrimitiveSupport.DoubleOrDefault(args, "k", 1, "exp: k"),
				PrimitiveSupport.RequireFiniteDouble(args.Get("x"), "exp: x"),
				PrimitiveSupport.DoubleOrDefault(args, "b", 0, "exp: b")));
		}
	}
}
