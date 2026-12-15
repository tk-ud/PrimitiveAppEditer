/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Rotate (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Spatial Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>
	/// Rotate: n = axis / |axis|, output = [n.x * sin(angle / 2), n.y * sin(angle / 2), n.z * sin(angle / 2), cos(angle / 2)]
	/// (radian). Rotate(), Evaluate(axis, angle) -> quaternion; an axis that is not 3 elements or has length 0 fails Evaluate.
	/// </summary>
	public sealed class Rotate
	{
		/// <summary>Rotate axis default: the z axis.</summary>
		public static readonly double[] DefaultAxis = { 0, 0, 1 };

		public double[] Evaluate(double[] axis, double angle)
		{
			if (axis.Length != 3)
			{
				throw PrimitiveSupport.Fail($"rotate: axis must have 3 elements (got {axis.Length})");
			}
			var length = PrimitiveSupport.Hypot(axis);
			if (length == 0)
			{
				throw PrimitiveSupport.Fail("rotate: axis must not have length 0");
			}
			if (!double.IsFinite(length))
			{
				throw PrimitiveSupport.Fail($"rotate: axis length {length} is not a finite double");
			}
			var s = Math.Sin(angle / 2);
			return PrimitiveSupport.RequireFiniteVector(new[] { axis[0] / length * s, axis[1] / length * s, axis[2] / length * s, Math.Cos(angle / 2) }, "rotate");
		}

		/// <summary>Evaluates with Registry-shaped arguments; an absent axis takes the Code Primitive default.</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			var axis = args.Has("axis") ? PrimitiveSupport.RequireVector(args.Get("axis"), "rotate: axis") : (double[])DefaultAxis.Clone();
			return PrimitiveSupport.VectorNode(new Rotate().Evaluate(axis, PrimitiveSupport.RequireFiniteDouble(args.Get("angle"), "rotate: angle")));
		}
	}
}
