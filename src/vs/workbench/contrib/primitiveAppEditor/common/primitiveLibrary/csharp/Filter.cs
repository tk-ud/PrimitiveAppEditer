/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Filter (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Data Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>
	/// Filter: output = the records whose field satisfies op against value (original order, detached).
	/// Filter(op), Evaluate(records, field, value) -> json; op is one of eq | ne | lt | le | gt | ge.
	/// </summary>
	public sealed class Filter
	{
		private readonly string _op;

		public Filter(string op)
		{
			if (op is null || !PrimitiveSupport.IsOneOf(PrimitiveSupport.CompareOperators, op))
			{
				throw PrimitiveSupport.Fail($"filter: op '{op}' must be one of {string.Join(" | ", PrimitiveSupport.CompareOperators)}");
			}
			_op = op;
		}

		public JsonNode Evaluate(JsonArray records, string field, JsonNode? value)
		{
			var result = new JsonArray();
			foreach (var record in records)
			{
				if (PrimitiveSupport.DataCompare(_op, (JsonObject)record!, field, value))
				{
					result.Add(record!.DeepClone());
				}
			}
			return result;
		}

		/// <summary>Evaluates with Registry-shaped arguments; an absent op takes "eq" and an absent value null.</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			var filter = new Filter(PrimitiveSupport.RequireEnumerated(args, "op", "eq", PrimitiveSupport.CompareOperators, "filter"));
			var records = PrimitiveSupport.RequireRecords(args, "records", "filter");
			var field = PrimitiveSupport.RequireDataField(args, "field", "filter");
			var value = PrimitiveSupport.RequireDataScalar(args, "value", "filter");
			return filter.Evaluate(records, field, value);
		}
	}
}
