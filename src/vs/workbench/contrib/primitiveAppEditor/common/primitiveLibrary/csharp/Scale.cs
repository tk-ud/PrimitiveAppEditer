/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Scale (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Spatial Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>Scale: output = value * factor (element-wise). Scale(), Evaluate(value, factor) -> vector.</summary>
	public sealed class Scale
	{
		public double[] Evaluate(double[] value, double factor)
		{
			var result = new double[value.Length];
			for (var i = 0; i < result.Length; i++)
			{
				result[i] = value[i] * factor;
			}
			return PrimitiveSupport.RequireFiniteVector(result, "scale");
		}

		/// <summary>Evaluates with Registry-shaped arguments; an absent factor takes the Code Primitive default.</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			return PrimitiveSupport.VectorNode(new Scale().Evaluate(
				PrimitiveSupport.RequireVector(args.Get("value"), "scale: value"),
				PrimitiveSupport.DoubleOrDefault(args, "factor", 1, "scale: factor")));
		}
	}
}
