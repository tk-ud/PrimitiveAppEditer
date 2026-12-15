/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Compare (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. State Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>
	/// Compare: eq = |a - b| &lt;= epsilon, ne = not eq, lt / le / gt / ge = a &lt; b / a &lt;= b / a &gt; b / a &gt;= b
	/// (epsilon acts on eq / ne only). Compare(op), Evaluate(a, b, epsilon) -> bool; an op outside the enumeration or
	/// epsilon &lt; 0 fails Evaluate.
	/// </summary>
	public sealed class Compare
	{
		private readonly string _op;

		public Compare(string op)
		{
			if (op is null || !PrimitiveSupport.IsOneOf(PrimitiveSupport.CompareOperators, op))
			{
				throw PrimitiveSupport.Fail($"compare: op '{op}' must be one of {string.Join(" | ", PrimitiveSupport.CompareOperators)}");
			}
			_op = op;
		}

		public bool Evaluate(double a, double b, double epsilon)
		{
			if (epsilon < 0)
			{
				throw PrimitiveSupport.Fail($"compare: epsilon {epsilon} must not be negative");
			}
			switch (_op)
			{
				case "eq": return Math.Abs(a - b) <= epsilon;
				case "ne": return !(Math.Abs(a - b) <= epsilon);
				case "lt": return a < b;
				case "le": return a <= b;
				case "gt": return a > b;
				default: return a >= b;
			}
		}

		/// <summary>Evaluates with Registry-shaped arguments; an absent op / b / epsilon takes the Code Primitive default.</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			var compare = new Compare(PrimitiveSupport.RequireEnumerated(args, "op", "eq", PrimitiveSupport.CompareOperators, "compare"));
			return JsonValue.Create(compare.Evaluate(
				PrimitiveSupport.RequireFiniteDouble(args.Get("a"), "compare: a"),
				PrimitiveSupport.DoubleOrDefault(args, "b", 0, "compare: b"),
				PrimitiveSupport.DoubleOrDefault(args, "epsilon", 0, "compare: epsilon")));
		}
	}
}
