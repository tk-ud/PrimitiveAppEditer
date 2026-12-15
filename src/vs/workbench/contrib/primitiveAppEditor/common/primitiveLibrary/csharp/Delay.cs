/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Delay (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Event Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>Delay: output = (time - start &gt;= duration). Delay(), Evaluate(time, start, duration) -> bool; duration &lt; 0 fails Evaluate.</summary>
	public sealed class Delay
	{
		public bool Evaluate(double time, double start, double duration)
		{
			if (duration < 0)
			{
				throw PrimitiveSupport.Fail($"delay: duration {duration} must not be negative");
			}
			return PrimitiveSupport.RequireFiniteResult(time - start, "delay") >= duration;
		}

		/// <summary>Evaluates with Registry-shaped arguments; absent start / duration take the Code Primitive defaults.</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			return JsonValue.Create(new Delay().Evaluate(
				PrimitiveSupport.RequireFiniteDouble(args.Get("time"), "delay: time"),
				PrimitiveSupport.DoubleOrDefault(args, "start", 0, "delay: start"),
				PrimitiveSupport.DoubleOrDefault(args, "duration", 0, "delay: duration")));
		}
	}
}
