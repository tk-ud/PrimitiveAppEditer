/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Add (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. State Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>Add: output = value + amount. Add(), Evaluate(value, amount) -> double.</summary>
	public sealed class Add
	{
		public double Evaluate(double value, double amount)
		{
			return PrimitiveSupport.RequireFiniteResult(value + amount, "add");
		}

		/// <summary>Evaluates with Registry-shaped arguments; an absent amount takes the Code Primitive default.</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			return JsonValue.Create(new Add().Evaluate(
				PrimitiveSupport.RequireFiniteDouble(args.Get("value"), "add: value"),
				PrimitiveSupport.DoubleOrDefault(args, "amount", 1, "add: amount")));
		}
	}
}
