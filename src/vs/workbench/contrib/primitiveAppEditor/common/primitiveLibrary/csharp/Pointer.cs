/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Pointer (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Input Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>
	/// Pointer: output = [x, y]. Pointer(), Evaluate(value) -> vector (2 elements); value is [x, y] or { x, y } with finite
	/// numbers x / y. Any other shape (other length, extra members, non-finite) fails Evaluate.
	/// </summary>
	public sealed class Pointer
	{
		public double[] Evaluate(JsonNode? value)
		{
			JsonNode? x;
			JsonNode? y;
			if (value is JsonArray array)
			{
				if (array.Count != 2)
				{
					throw PrimitiveSupport.Fail($"pointer: value must be [x, y] (got an array of length {array.Count})");
				}
				x = array[0];
				y = array[1];
			}
			else if (value is JsonObject record)
			{
				if (record.Count != 2 || !record.TryGetPropertyValue("x", out x) || !record.TryGetPropertyValue("y", out y))
				{
					throw PrimitiveSupport.Fail("pointer: value must be { x, y }");
				}
			}
			else
			{
				throw PrimitiveSupport.Fail("pointer: value must be [x, y] or { x, y }");
			}
			return new[] { PrimitiveSupport.RequireFiniteDouble(x, "pointer: x"), PrimitiveSupport.RequireFiniteDouble(y, "pointer: y") };
		}

		/// <summary>Evaluates with Registry-shaped arguments.</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			return PrimitiveSupport.VectorNode(new Pointer().Evaluate(args.Get("value")));
		}
	}
}
