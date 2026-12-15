/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime Library, C#: application.definition.json input (build.generated-runtime-integration)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Generated Function Runtime: Context Plan / Load)
 *  Boundary: App Editer.md (22. Runtime Contract: Load, 24. Runtime State)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.RuntimeLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.RuntimeLibrary
{
	/// <summary>One row the Initial State needs: the Bindings of the Context that address it (state source or target), sorted.</summary>
	public sealed record RuntimeInitialStateRow(string TableUuid, string RowUuid, IReadOnlyList<string> Bindings);

	/// <summary>
	/// application.definition.json (the Application Definition the Build serializes) -> the Runtime input of one Execution Context:
	///
	///   tables                -> Runtime tables (the row identity column, which has no Registry uuid, is not addressable)
	///   functions             -> the function_registry entries the Context's Bindings reference
	///   bindings.functions    -> Runtime bindings (every Binding; Load builds the Context Plan from their execution.contexts)
	///   bindings.dependencies -> Runtime dependencies
	///   Initial State rows    = the rows the Context's Bindings address (state sources and targets), read once by the Host at Load
	///
	/// Only the input is reshaped: nothing is validated, completed or ordered here. Load applies every rule, so a Definition the
	/// Build accepted is Loaded and anything else is a Load reject. The Host never builds a Plan, resolves a Source or merges a
	/// target itself. Same reshaping as the typescript Runtime Library (typescript/application.ts).
	/// </summary>
	public static class RuntimeApplicationDefinition
	{
		private static JsonNode? Member(JsonObject value, string name) => value.TryGetPropertyValue(name, out var member) ? member : null;

		private static string? Lower(JsonNode? value) => RuntimeSupport.TextOrNull(value)?.ToLowerInvariant();

		private static bool RunsIn(JsonNode? binding, string context)
			=> binding is JsonObject record && Member(record, "execution") is JsonObject execution && Member(execution, "contexts") is JsonArray contexts
				&& contexts.Any(item => RuntimeSupport.TextOrNull(item) == context);

		/// <summary>
		/// The Runtime Definition of <paramref name="context"/> read from <c>application.definition.json</c>. A malformed file is passed
		/// on as is so Load rejects it with its own message; only a file that is not an object is rejected here.
		/// </summary>
		public static JsonObject DefinitionOf(JsonNode? application, string context)
		{
			if (application is not JsonObject root)
			{
				throw RuntimeSupport.LoadReject("application definition must be an object");
			}
			var bindingSection = Member(root, "bindings") as JsonObject;
			var bindings = bindingSection is null ? null : Member(bindingSection, "functions");
			var dependencies = bindingSection is null ? null : Member(bindingSection, "dependencies");
			var referenced = new HashSet<string>(StringComparer.Ordinal);
			if (bindings is JsonArray bindingList)
			{
				foreach (var binding in bindingList.Where(item => RunsIn(item, context)))
				{
					if (binding is JsonObject record && Member(record, "function") is JsonObject function && Lower(Member(function, "uuid")) is string uuid)
					{
						referenced.Add(uuid);
					}
				}
			}
			JsonNode? tables = RuntimeSupport.Detach(Member(root, "tables"));
			if (tables is JsonArray tableList)
			{
				foreach (var table in tableList.OfType<JsonObject>())
				{
					if (Member(table, "columns") is JsonArray columns)
					{
						table["columns"] = new JsonArray(columns.Where(column => !(column is JsonObject record && record.TryGetPropertyValue("uuid", out var uuid) && uuid is null)).Select(RuntimeSupport.Detach).ToArray());
					}
				}
			}
			JsonNode? functions = Member(root, "functions");
			functions = functions is JsonArray functionList
				? new JsonArray(functionList.Where(entry => entry is JsonObject record && Lower(Member(record, "uuid")) is string uuid && referenced.Contains(uuid)).Select(RuntimeSupport.Detach).ToArray())
				: RuntimeSupport.Detach(functions);
			return new JsonObject
			{
				["tables"] = tables,
				["functions"] = functions,
				["bindings"] = RuntimeSupport.Detach(bindings),
				["dependencies"] = RuntimeSupport.Detach(dependencies),
			};
		}

		/// <summary>The rows the Bindings of <paramref name="context"/> address (state sources of inputs / parameters and targets), sorted by table / row.</summary>
		public static IReadOnlyList<RuntimeInitialStateRow> InitialStateRowsOf(JsonObject definition, string context)
		{
			if (definition is null)
			{
				throw new ArgumentNullException(nameof(definition));
			}
			var rows = new SortedDictionary<(string Table, string Row), SortedSet<string>>(Comparer<(string Table, string Row)>.Create((a, b) =>
			{
				var table = string.CompareOrdinal(a.Table, b.Table);
				return table != 0 ? table : string.CompareOrdinal(a.Row, b.Row);
			}));
			void Add(JsonNode? address, string binding)
			{
				if (address is JsonObject record && Lower(Member(record, "table_uuid")) is string table && Lower(Member(record, "row_uuid")) is string row)
				{
					if (!rows.TryGetValue((table, row), out var bindings))
					{
						bindings = new SortedSet<string>(StringComparer.Ordinal);
						rows[(table, row)] = bindings;
					}
					bindings.Add(binding);
				}
			}
			if (Member(definition, "bindings") is JsonArray bindingList)
			{
				foreach (var binding in bindingList.Where(item => RunsIn(item, context)).OfType<JsonObject>())
				{
					var uuid = Lower(Member(binding, "uuid")) ?? string.Empty;
					foreach (var field in new[] { "inputs", "parameters" })
					{
						if (Member(binding, field) is JsonObject args)
						{
							foreach (var argument in args.Select(entry => entry.Value).OfType<JsonObject>())
							{
								if (RuntimeSupport.TextOrNull(Member(argument, "source")) == "state")
								{
									Add(Member(argument, "address"), uuid);
								}
							}
						}
					}
					if (Member(binding, "target") is JsonObject target)
					{
						Add(Member(target, "address"), uuid);
					}
				}
			}
			return rows.Select(entry => new RuntimeInitialStateRow(entry.Key.Table, entry.Key.Row, entry.Value.ToArray())).ToArray();
		}

		/// <summary>
		/// One Initial State entity from a row read from Storage (values keyed by column name): every column of <paramref name="table"/>
		/// (an <c>application.definition.json</c> table) with a Registry uuid that the row carries becomes a property keyed by <c>column_uuid</c>.
		/// </summary>
		public static JsonObject EntityOf(JsonObject table, string rowUuid, IReadOnlyDictionary<string, JsonNode?> values)
		{
			if (table is null || rowUuid is null || values is null)
			{
				throw new ArgumentNullException(table is null ? nameof(table) : rowUuid is null ? nameof(rowUuid) : nameof(values));
			}
			var properties = new JsonObject();
			if (Member(table, "columns") is JsonArray columns)
			{
				foreach (var column in columns.OfType<JsonObject>())
				{
					if (Lower(Member(column, "uuid")) is string uuid && RuntimeSupport.TextOrNull(Member(column, "name")) is string name && values.TryGetValue(name, out var value))
					{
						properties[uuid] = RuntimeSupport.Detach(value);
					}
				}
			}
			return new JsonObject
			{
				["table_uuid"] = Lower(Member(table, "uuid")),
				["row_uuid"] = rowUuid.ToLowerInvariant(),
				["properties"] = properties,
			};
		}
	}
}
