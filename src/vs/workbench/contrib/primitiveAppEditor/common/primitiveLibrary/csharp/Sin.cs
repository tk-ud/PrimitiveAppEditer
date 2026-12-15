/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Sin (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Math Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>Sin: y = amplitude * sin(frequency * x + phase) + offset (radian). Sin(), Evaluate(x, amplitude, frequency, phase, offset) -> double.</summary>
	public sealed class Sin
	{
		public double Evaluate(double x, double amplitude, double frequency, double phase, double offset)
		{
			return PrimitiveSupport.RequireFiniteResult(amplitude * Math.Sin(frequency * x + phase) + offset, "sin");
		}

		/// <summary>Evaluates with Registry-shaped arguments; absent parameters take the Code Primitive defaults.</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			return JsonValue.Create(new Sin().Evaluate(
				PrimitiveSupport.RequireFiniteDouble(args.Get("x"), "sin: x"),
				PrimitiveSupport.DoubleOrDefault(args, "amplitude", 1, "sin: amplitude"),
				PrimitiveSupport.DoubleOrDefault(args, "frequency", 1, "sin: frequency"),
				PrimitiveSupport.DoubleOrDefault(args, "phase", 0, "sin: phase"),
				PrimitiveSupport.DoubleOrDefault(args, "offset", 0, "sin: offset")));
		}
	}
}
