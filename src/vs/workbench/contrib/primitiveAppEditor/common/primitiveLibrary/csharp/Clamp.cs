/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Clamp (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. State Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>Clamp: output = min(max(x, min), max). Clamp(), Evaluate(x, min, max) -> double; min &gt; max -> Evaluate fails.</summary>
	public sealed class Clamp
	{
		public double Evaluate(double x, double min, double max)
		{
			if (min > max)
			{
				throw PrimitiveSupport.Fail($"clamp: min {min} must not be greater than max {max}");
			}
			return Math.Min(Math.Max(x, min), max);
		}

		/// <summary>Evaluates with Registry-shaped arguments; absent min / max take the Code Primitive defaults.</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			return JsonValue.Create(new Clamp().Evaluate(
				PrimitiveSupport.RequireFiniteDouble(args.Get("x"), "clamp: x"),
				PrimitiveSupport.DoubleOrDefault(args, "min", 0, "clamp: min"),
				PrimitiveSupport.DoubleOrDefault(args, "max", 1, "clamp: max")));
		}
	}
}
