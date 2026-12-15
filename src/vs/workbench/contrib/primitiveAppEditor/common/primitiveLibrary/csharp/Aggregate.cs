/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Aggregate (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Data Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>
	/// Aggregate: count = number of records; sum = total of the field values (0 when empty); min / max / average of the
	/// field values (empty when empty). Aggregate(op), Evaluate(records, field, empty) -> double. For every op except count
	/// the field is required and a record whose field value is not a finite number fails Evaluate.
	/// </summary>
	public sealed class Aggregate
	{
		public static readonly string[] Operators = { "count", "sum", "min", "max", "average" };

		private readonly string _op;

		public Aggregate(string op)
		{
			if (op is null || !PrimitiveSupport.IsOneOf(Operators, op))
			{
				throw PrimitiveSupport.Fail($"aggregate: op '{op}' must be one of {string.Join(" | ", Operators)}");
			}
			_op = op;
		}

		public double Evaluate(JsonArray records, string field, double empty)
		{
			if (_op == "count")
			{
				return records.Count;
			}
			if (field.Length == 0)
			{
				throw PrimitiveSupport.Fail($"aggregate ({_op}): field must not be empty");
			}
			var values = new double[records.Count];
			for (var index = 0; index < values.Length; index++)
			{
				var record = (JsonObject)records[index]!;
				if (!record.TryGetPropertyValue(field, out var member) || !PrimitiveSupport.IsNumber(member))
				{
					throw PrimitiveSupport.Fail($"aggregate ({_op}): records[{index}].{field} must be a finite number");
				}
				values[index] = PrimitiveSupport.RequireFiniteDouble(member, "aggregate: value");
			}
			double result;
			switch (_op)
			{
				case "sum":
					result = Sum(values);
					break;
				case "min":
					result = values.Length == 0 ? empty : Extreme(values, true);
					break;
				case "max":
					result = values.Length == 0 ? empty : Extreme(values, false);
					break;
				default:
					result = values.Length == 0 ? empty : Sum(values) / values.Length;
					break;
			}
			if (!double.IsFinite(result))
			{
				throw PrimitiveSupport.Fail($"aggregate ({_op}): result {result} is not finite");
			}
			return result;
		}

		private static double Sum(double[] values)
		{
			var total = 0.0;
			foreach (var value in values)
			{
				total += value;
			}
			return total;
		}

		private static double Extreme(double[] values, bool minimum)
		{
			var result = values[0];
			for (var i = 1; i < values.Length; i++)
			{
				result = minimum ? Math.Min(result, values[i]) : Math.Max(result, values[i]);
			}
			return result;
		}

		/// <summary>Evaluates with Registry-shaped arguments; absent op / field / empty take "count" / "" / 0.</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			var aggregate = new Aggregate(PrimitiveSupport.RequireEnumerated(args, "op", "count", Operators, "aggregate"));
			var records = PrimitiveSupport.RequireRecords(args, "records", "aggregate");
			var field = args.Has("field") ? PrimitiveSupport.RequireText(args.Get("field"), "aggregate: field") : "";
			var empty = PrimitiveSupport.DoubleOrDefault(args, "empty", 0, "aggregate: empty");
			return JsonValue.Create(aggregate.Evaluate(records, field, empty));
		}
	}
}
