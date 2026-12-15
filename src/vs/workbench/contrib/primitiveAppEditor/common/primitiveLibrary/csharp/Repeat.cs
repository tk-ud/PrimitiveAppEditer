/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Repeat (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Event Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>
	/// Repeat: time &lt; start -> 0, time &gt;= start -> floor((time - start) / interval) (completed intervals).
	/// Repeat(), Evaluate(time, start, interval) -> double; interval &lt;= 0 fails Evaluate.
	/// </summary>
	public sealed class Repeat
	{
		public double Evaluate(double time, double start, double interval)
		{
			if (!(interval > 0))
			{
				throw PrimitiveSupport.Fail($"repeat: interval {interval} must be greater than 0");
			}
			if (time < start)
			{
				return 0;
			}
			return PrimitiveSupport.RequireFiniteResult(Math.Floor((time - start) / interval), "repeat");
		}

		/// <summary>Evaluates with Registry-shaped arguments; absent start / interval take the Code Primitive defaults.</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			return JsonValue.Create(new Repeat().Evaluate(
				PrimitiveSupport.RequireFiniteDouble(args.Get("time"), "repeat: time"),
				PrimitiveSupport.DoubleOrDefault(args, "start", 0, "repeat: start"),
				PrimitiveSupport.DoubleOrDefault(args, "interval", 1, "repeat: interval")));
		}
	}
}
