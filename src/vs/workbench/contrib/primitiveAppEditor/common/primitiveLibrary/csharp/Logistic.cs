/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Logistic (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Math Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>Logistic: y = limit / (1 + e^(-steepness * (x - midpoint))). Logistic(), Evaluate(x, limit, steepness, midpoint) -> double.</summary>
	public sealed class Logistic
	{
		public double Evaluate(double x, double limit, double steepness, double midpoint)
		{
			return PrimitiveSupport.RequireFiniteResult(limit / (1 + Math.Exp(-steepness * (x - midpoint))), "logistic");
		}

		/// <summary>Evaluates with Registry-shaped arguments; absent parameters take the Code Primitive defaults.</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			return JsonValue.Create(new Logistic().Evaluate(
				PrimitiveSupport.RequireFiniteDouble(args.Get("x"), "logistic: x"),
				PrimitiveSupport.DoubleOrDefault(args, "limit", 1, "logistic: limit"),
				PrimitiveSupport.DoubleOrDefault(args, "steepness", 1, "logistic: steepness"),
				PrimitiveSupport.DoubleOrDefault(args, "midpoint", 0, "logistic: midpoint")));
		}
	}
}
