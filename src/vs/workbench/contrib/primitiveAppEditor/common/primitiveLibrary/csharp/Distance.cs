/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Distance (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Spatial Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>Distance: output = sqrt(sum_i (a_i - b_i)^2). Distance(), Evaluate(a, b) -> double; element count mismatch fails Evaluate.</summary>
	public sealed class Distance
	{
		public double Evaluate(double[] a, double[] b)
		{
			PrimitiveSupport.RequireSameDimension(a, b, "distance: a / b");
			var difference = new double[a.Length];
			for (var i = 0; i < difference.Length; i++)
			{
				difference[i] = a[i] - b[i];
			}
			return PrimitiveSupport.RequireFiniteResult(PrimitiveSupport.Hypot(difference), "distance");
		}

		/// <summary>Evaluates with Registry-shaped arguments.</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			return JsonValue.Create(new Distance().Evaluate(
				PrimitiveSupport.RequireVector(args.Get("a"), "distance: a"),
				PrimitiveSupport.RequireVector(args.Get("b"), "distance: b")));
		}
	}
}
