/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Query (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Data Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>Query: output = the first record whose field eq value (null when none). Query(), Evaluate(records, field, value) -> json.</summary>
	public sealed class Query
	{
		public JsonNode? Evaluate(JsonArray records, string field, JsonNode? value)
		{
			foreach (var record in records)
			{
				if (PrimitiveSupport.DataEquals((JsonObject)record!, field, value))
				{
					return PrimitiveSupport.RequireJson(record, "query: record");
				}
			}
			return null;
		}

		/// <summary>Evaluates with Registry-shaped arguments (field has no default; an absent value takes null).</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			var records = PrimitiveSupport.RequireRecords(args, "records", "query");
			var field = PrimitiveSupport.RequireDataField(args, "field", "query");
			var value = PrimitiveSupport.RequireDataScalar(args, "value", "query");
			return new Query().Evaluate(records, field, value);
		}
	}
}
