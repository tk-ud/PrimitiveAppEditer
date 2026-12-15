/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Move (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Spatial Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>Move: output = position + velocity * dt (element-wise). Move(), Evaluate(position, velocity, dt) -> vector.</summary>
	public sealed class Move
	{
		public double[] Evaluate(double[] position, double[] velocity, double dt)
		{
			PrimitiveSupport.RequireSameDimension(position, velocity, "move: position / velocity");
			var result = new double[position.Length];
			for (var i = 0; i < result.Length; i++)
			{
				result[i] = position[i] + velocity[i] * dt;
			}
			return PrimitiveSupport.RequireFiniteVector(result, "move");
		}

		/// <summary>Evaluates with Registry-shaped arguments; an absent dt takes the Code Primitive default.</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			return PrimitiveSupport.VectorNode(new Move().Evaluate(
				PrimitiveSupport.RequireVector(args.Get("position"), "move: position"),
				PrimitiveSupport.RequireVector(args.Get("velocity"), "move: velocity"),
				PrimitiveSupport.DoubleOrDefault(args, "dt", 1, "move: dt")));
		}
	}
}
