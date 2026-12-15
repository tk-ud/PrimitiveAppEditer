/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Axis (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Input Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>
	/// Axis: v = clamp(value, -1, 1), output = (|v| &lt; dead_zone ? 0 : v) * scale. Axis(), Evaluate(value, dead_zone, scale) -> double;
	/// value must be a finite number (bool / other fail), 0 &lt;= dead_zone &lt; 1, scale finite.
	/// </summary>
	public sealed class Axis
	{
		public double Evaluate(JsonNode? value, double deadZone, double scale)
		{
			var x = PrimitiveSupport.RequireFiniteDouble(value, "axis: value");
			if (!(deadZone >= 0 && deadZone < 1))
			{
				throw PrimitiveSupport.Fail($"axis: dead_zone {deadZone} must satisfy 0 <= dead_zone < 1");
			}
			var v = Math.Min(Math.Max(x, -1.0), 1.0);
			return PrimitiveSupport.RequireFiniteResult((Math.Abs(v) < deadZone ? 0 : v) * scale, "axis");
		}

		/// <summary>Evaluates with Registry-shaped arguments; absent dead_zone / scale take the Code Primitive defaults.</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			var deadZone = PrimitiveSupport.DoubleOrDefault(args, "dead_zone", 0, "axis: dead_zone");
			var scale = PrimitiveSupport.DoubleOrDefault(args, "scale", 1, "axis: scale");
			return JsonValue.Create(new Axis().Evaluate(args.Get("value"), deadZone, scale));
		}
	}
}
