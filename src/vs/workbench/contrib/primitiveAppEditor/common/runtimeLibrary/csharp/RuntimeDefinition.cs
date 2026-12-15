/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime Library, C#: Application Definition input and Validate (runtime.library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (22. Runtime Contract: Load, 31. Generated Function Runtime)
 *  Boundary: App Editer.md (14. function_registry, 15. Registry Conformance, 19. Function Binding / Source / Execution Context,
 *  20. Function Dependency, 21. Merge Dispatch, 17. Persistence Primitive)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.RuntimeLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.RuntimeLibrary
{
	// Runtime Contract input (Host independent)
	//   = Application Definition: table_registry (address resolve) / function_registry / function_binding / function_dependency
	//   + Initial State (the entity values at Load)
	//
	// The Definition is the Application Definition subset { tables, functions, bindings, dependencies } as JSON; entries may
	// carry more members (created_at, label, ...) than the Runtime reads. Validate applies the same rules as the typescript
	// Runtime Library and the Build Validation: a Definition the Build accepted is never rejected here, and anything that would
	// be rejected there is a Load reject here (nothing is guessed or completed).

	/// <summary>Address = (table_uuid, row_uuid, column_uuid), lower-case UUIDs.</summary>
	public sealed record RuntimeAddress(string TableUuid, string RowUuid, string ColumnUuid)
	{
		public string Key => $"{TableUuid}/{RowUuid}/{ColumnUuid}";
	}

	public sealed record RuntimeColumn(string Uuid, string Name, string Kind);

	public sealed record RuntimeTable(string Uuid, string Name, IReadOnlyList<RuntimeColumn> Columns);

	/// <summary>One <c>{ name, kind, default? }</c> element of a function_registry list or a Code Primitive contract.</summary>
	public sealed record RuntimeArgumentDefinition(string Name, string Kind, bool HasDefault, JsonNode? Default);

	public sealed record RuntimeFunction(
		string Uuid,
		string Name,
		string Executor,
		IReadOnlyList<RuntimeArgumentDefinition> Input,
		IReadOnlyList<RuntimeArgumentDefinition> Constructor,
		IReadOnlyList<RuntimeArgumentDefinition> Parameters,
		string OutputKind)
	{
		public IReadOnlyList<RuntimeArgumentDefinition> Field(string field) => field switch
		{
			"input" => Input,
			"constructor" => Constructor,
			_ => Parameters,
		};
	}

	/// <summary>One <c>inputs</c> / <c>parameters</c> element: <c>source</c> plus the member that source needs.</summary>
	public sealed record RuntimeArgument(string Source, JsonNode? Value = null, RuntimeAddress? Address = null, string? Key = null, string? FunctionBindingUuid = null);

	/// <summary>Named values in document order (an object keyed by name).</summary>
	public sealed class RuntimeNamed<T>
	{
		private readonly Dictionary<string, T> _byName;

		public RuntimeNamed(IReadOnlyList<KeyValuePair<string, T>> entries)
		{
			Entries = entries;
			_byName = entries.ToDictionary(entry => entry.Key, entry => entry.Value, StringComparer.Ordinal);
		}

		public IReadOnlyList<KeyValuePair<string, T>> Entries { get; }

		public IEnumerable<string> Names => Entries.Select(entry => entry.Key);

		public IEnumerable<T> Values => Entries.Select(entry => entry.Value);

		public bool Has(string name) => _byName.ContainsKey(name);

		public bool TryGet(string name, out T value) => _byName.TryGetValue(name, out value!);
	}

	public sealed record RuntimeBinding(
		string Uuid,
		double Index,
		string FunctionUuid,
		RuntimeNamed<JsonNode?> Constructor,
		string ExecutionKind,
		IReadOnlyList<string>? Contexts,
		RuntimeNamed<RuntimeArgument> Inputs,
		RuntimeNamed<RuntimeArgument> Parameters,
		RuntimeAddress TargetAddress,
		string MergeKind)
	{
		public RuntimeNamed<RuntimeArgument> Arguments(string field) => field == "inputs" ? Inputs : Parameters;
	}

	public sealed record RuntimeDependency(string Uuid, string SourceBindingUuid, string TargetBindingUuid, string TargetInputName);

	/// <summary>One entity of the Initial State: property values keyed by <c>column_uuid</c>.</summary>
	public sealed record RuntimeEntityInput(string TableUuid, string RowUuid, JsonObject Properties);

	/// <summary>The Function Definition Contract of a Code Primitive as far as the Registry must conform to it.</summary>
	public sealed record RuntimePrimitiveContract(
		string Executor,
		IReadOnlyList<RuntimeArgumentDefinition> Input,
		IReadOnlyList<RuntimeArgumentDefinition> Constructor,
		IReadOnlyList<RuntimeArgumentDefinition> Parameters,
		string OutputKind,
		IReadOnlyDictionary<string, IReadOnlyList<string>> KindVariables)
	{
		public IReadOnlyList<RuntimeArgumentDefinition> Field(string field) => field switch
		{
			"input" => Input,
			"constructor" => Constructor,
			_ => Parameters,
		};
	}

	/// <summary>Vocabulary and Validate of the Runtime Contract input.</summary>
	public static class RuntimeDefinition
	{
		public static readonly IReadOnlyList<string> Sources = new[] { "constant", "state", "input", "time", "progress", "event", "function_output" };
		public static readonly IReadOnlyList<string> ExecutionKinds = new[] { "tick", "event", "input" };
		public static readonly IReadOnlyList<string> ExecutionContexts = new[] { "frontend", "backend" };
		public static readonly IReadOnlyList<string> MergeKinds = new[] { "overwrite", "overlay" };

		/// <summary>Save / Load (17. Persistence Primitive): the Core Primitive executors that issue a Persistence Request.</summary>
		public static string? PersistenceOperationOf(string executor) => executor switch
		{
			"Save" => "save",
			"Load" => "load",
			_ => null,
		};

		// #region Validate

		private static string RequireText(JsonNode? value, string what, IEnumerable<string>? bindings = null)
		{
			var text = RuntimeSupport.TextOrNull(value);
			if (text is null || text.Length == 0)
			{
				throw RuntimeSupport.LoadReject($"{what} must be non-empty text", bindings);
			}
			return text;
		}

		private static string RequireUuid(JsonNode? value, string what, IEnumerable<string>? bindings = null)
		{
			if (!RuntimeSupport.IsUuid(value))
			{
				throw RuntimeSupport.LoadReject($"{what} must be a UUID", bindings);
			}
			return value!.GetValue<string>().ToLowerInvariant();
		}

		private static JsonArray RequireList(JsonNode? value, string what)
		{
			if (value is not JsonArray list)
			{
				throw RuntimeSupport.LoadReject($"{what} must be a list");
			}
			return list;
		}

		private static JsonNode? Member(JsonObject value, string name) => value.TryGetPropertyValue(name, out var member) ? member : null;

		/// <summary>table_registry: Machine Identity of the table and of every column (address resolve only).</summary>
		public static IReadOnlyList<RuntimeTable> ValidateTables(JsonNode? raw)
		{
			var result = new List<RuntimeTable>();
			var i = 0;
			foreach (var item in RequireList(raw, "definition tables"))
			{
				if (item is not JsonObject table)
				{
					throw RuntimeSupport.LoadReject($"table [{i}] must be an object");
				}
				var uuid = RequireUuid(Member(table, "uuid"), $"table [{i}] uuid");
				var name = RequireText(Member(table, "name"), $"table '{uuid}' name");
				var seen = new HashSet<string>(StringComparer.Ordinal);
				var columns = new List<RuntimeColumn>();
				var j = 0;
				foreach (var columnItem in RequireList(Member(table, "columns"), $"table '{name}' columns"))
				{
					if (columnItem is not JsonObject column)
					{
						throw RuntimeSupport.LoadReject($"table '{name}' column [{j}] must be an object");
					}
					var columnUuid = RequireUuid(Member(column, "uuid"), $"table '{name}' column [{j}] uuid");
					if (!seen.Add(columnUuid))
					{
						throw RuntimeSupport.LoadReject($"table '{name}': duplicate column uuid '{columnUuid}'");
					}
					columns.Add(new RuntimeColumn(columnUuid, RequireText(Member(column, "name"), $"table '{name}' column name"), RequireText(Member(column, "kind"), $"table '{name}' column kind")));
					j++;
				}
				result.Add(new RuntimeTable(uuid, name, columns));
				i++;
			}
			return result;
		}

		private static IReadOnlyList<RuntimeArgumentDefinition> ValidateArgumentDefinitions(JsonObject entry, string field, bool allowDefault, string where)
		{
			if (!entry.TryGetPropertyValue(field, out var list))
			{
				return Array.Empty<RuntimeArgumentDefinition>();
			}
			if (list is not JsonArray items)
			{
				throw RuntimeSupport.LoadReject($"{where}: {field} must be a list");
			}
			var names = new HashSet<string>(StringComparer.Ordinal);
			var result = new List<RuntimeArgumentDefinition>();
			foreach (var element in items)
			{
				if (element is not JsonObject item)
				{
					throw RuntimeSupport.LoadReject($"{where}: every {field} element must be an object");
				}
				var name = RequireText(Member(item, "name"), $"{where} {field} name");
				var kind = RequireText(Member(item, "kind"), $"{where} {field} '{name}' kind");
				if (!names.Add(name))
				{
					throw RuntimeSupport.LoadReject($"{where}: duplicate {field} name '{name}'");
				}
				if (item.TryGetPropertyValue("default", out var defaultValue))
				{
					if (!allowDefault)
					{
						throw RuntimeSupport.LoadReject($"{where} {field} '{name}': input has no default");
					}
					if (!RuntimeSupport.IsJsonValue(defaultValue))
					{
						throw RuntimeSupport.LoadReject($"{where} {field} '{name}': default must be a JSON value");
					}
					result.Add(new RuntimeArgumentDefinition(name, kind, true, RuntimeSupport.Detach(defaultValue)));
				}
				else
				{
					result.Add(new RuntimeArgumentDefinition(name, kind, false, null));
				}
			}
			return result;
		}

		/// <summary>function_registry entries (14): identity, executor text, <c>{ name, kind, default? }</c> lists with unique names, output kind.</summary>
		public static IReadOnlyList<RuntimeFunction> ValidateFunctions(JsonNode? raw)
		{
			var result = new List<RuntimeFunction>();
			var i = 0;
			foreach (var item in RequireList(raw, "definition functions"))
			{
				if (item is not JsonObject entry)
				{
					throw RuntimeSupport.LoadReject($"function [{i}] must be an object");
				}
				var name = RuntimeSupport.TextOrNull(Member(entry, "name"));
				if (name is null || RuntimeSupport.Trim(name).Length == 0 || name != RuntimeSupport.Trim(name))
				{
					throw RuntimeSupport.LoadReject($"function [{i}]: name (Human Identifier) is required, without leading or trailing whitespace");
				}
				var uuid = RequireUuid(Member(entry, "uuid"), $"function '{name}' uuid");
				var where = $"function '{name}'";
				var executor = RequireText(Member(entry, "executor"), $"{where} executor");
				if (Member(entry, "output") is not JsonObject output)
				{
					throw RuntimeSupport.LoadReject($"{where}: output must be an object with a kind");
				}
				var outputKind = RequireText(Member(output, "kind"), $"{where} output kind");
				result.Add(new RuntimeFunction(
					uuid,
					name,
					executor,
					ValidateArgumentDefinitions(entry, "input", false, where),
					ValidateArgumentDefinitions(entry, "constructor", true, where),
					ValidateArgumentDefinitions(entry, "parameters", true, where),
					outputKind));
				i++;
			}
			return result;
		}

		private static RuntimeAddress ValidateAddress(JsonNode? raw, string where, IEnumerable<string> bindings)
		{
			if (raw is not JsonObject address)
			{
				throw RuntimeSupport.LoadReject($"{where}: address must be an object", bindings);
			}
			foreach (var member in address)
			{
				if (member.Key != "table_uuid" && member.Key != "row_uuid" && member.Key != "column_uuid")
				{
					throw RuntimeSupport.LoadReject($"{where}: address has unknown member '{member.Key}'", bindings);
				}
			}
			return new RuntimeAddress(
				RequireUuid(Member(address, "table_uuid"), $"{where} address table_uuid", bindings),
				RequireUuid(Member(address, "row_uuid"), $"{where} address row_uuid", bindings),
				RequireUuid(Member(address, "column_uuid"), $"{where} address column_uuid", bindings));
		}

		private static RuntimeArgument ValidateArgument(JsonNode? raw, string where, IEnumerable<string> bindings)
		{
			if (raw is not JsonObject argument)
			{
				throw RuntimeSupport.LoadReject($"{where}: must be an object with a source", bindings);
			}
			var source = RuntimeSupport.TextOrNull(Member(argument, "source"));
			if (source is null || !Sources.Contains(source))
			{
				throw RuntimeSupport.LoadReject($"{where}: source '{source ?? RuntimeSupport.Describe(Member(argument, "source"))}' is not one of {string.Join(" | ", Sources)}", bindings);
			}
			var allowed = new HashSet<string>(StringComparer.Ordinal) { "source" };
			RuntimeArgument result;
			switch (source)
			{
				case "constant":
					allowed.Add("value");
					if (!argument.TryGetPropertyValue("value", out var value) || !RuntimeSupport.IsJsonValue(value))
					{
						throw RuntimeSupport.LoadReject($"{where}: source constant requires a JSON value", bindings);
					}
					result = new RuntimeArgument("constant", Value: RuntimeSupport.Detach(value));
					break;
				case "state":
					allowed.Add("address");
					result = new RuntimeArgument("state", Address: ValidateAddress(Member(argument, "address"), where, bindings));
					break;
				case "function_output":
					allowed.Add("function_binding_uuid");
					result = new RuntimeArgument("function_output", FunctionBindingUuid: RequireUuid(Member(argument, "function_binding_uuid"), $"{where} function_binding_uuid", bindings));
					break;
				case "input":
				case "event":
					{
						allowed.Add("key");
						// Key Normalization (19): the canonical key is the text without leading / trailing whitespace.
						var text = RuntimeSupport.TextOrNull(Member(argument, "key"));
						var key = text is null ? null : RuntimeSupport.Trim(text);
						if (key is null || key.Length == 0)
						{
							throw RuntimeSupport.LoadReject($"{where}: source {source} requires a key", bindings);
						}
						result = new RuntimeArgument(source, Key: key);
						break;
					}
				default:
					result = new RuntimeArgument(source);
					break;
			}
			foreach (var member in argument)
			{
				if (!allowed.Contains(member.Key))
				{
					throw RuntimeSupport.LoadReject($"{where}: source {source} does not take '{member.Key}'", bindings);
				}
			}
			return result;
		}

		private static RuntimeNamed<RuntimeArgument> ValidateArguments(JsonObject entry, string field, string where, IEnumerable<string> bindings)
		{
			if (!entry.TryGetPropertyValue(field, out var raw))
			{
				return new RuntimeNamed<RuntimeArgument>(Array.Empty<KeyValuePair<string, RuntimeArgument>>());
			}
			if (raw is not JsonObject values)
			{
				throw RuntimeSupport.LoadReject($"{where}: {field} must be an object keyed by name", bindings);
			}
			var result = new List<KeyValuePair<string, RuntimeArgument>>();
			foreach (var member in values)
			{
				if (member.Key.Length == 0)
				{
					throw RuntimeSupport.LoadReject($"{where}: {field} name must be non-empty text", bindings);
				}
				result.Add(new KeyValuePair<string, RuntimeArgument>(member.Key, ValidateArgument(member.Value, $"{where} {field} '{member.Key}'", bindings)));
			}
			return new RuntimeNamed<RuntimeArgument>(result);
		}

		/// <summary><c>execution.contexts</c> (19. Execution Context): a non-empty set of frontend | backend without duplicates.</summary>
		private static IReadOnlyList<string> ValidateContexts(JsonNode? raw, string where, IEnumerable<string> bindings)
		{
			if (raw is not JsonArray list || list.Count == 0)
			{
				throw RuntimeSupport.LoadReject($"{where}: execution.contexts must name at least one of {string.Join(" | ", ExecutionContexts)}", bindings);
			}
			var seen = new List<string>();
			foreach (var value in list)
			{
				var context = RuntimeSupport.TextOrNull(value);
				if (context is null || !ExecutionContexts.Contains(context) || seen.Contains(context))
				{
					throw RuntimeSupport.LoadReject($"{where}: execution context '{context ?? RuntimeSupport.Describe(value)}' is not one of {string.Join(" | ", ExecutionContexts)} or is duplicated", bindings);
				}
				seen.Add(context);
			}
			return seen;
		}

		/// <summary>function_binding entries (19): identity, function reference, constructor JSON values, execution, arguments, target.</summary>
		public static IReadOnlyList<RuntimeBinding> ValidateBindings(JsonNode? raw)
		{
			var result = new List<RuntimeBinding>();
			var i = 0;
			foreach (var item in RequireList(raw, "definition bindings"))
			{
				if (item is not JsonObject entry)
				{
					throw RuntimeSupport.LoadReject($"binding [{i}] must be an object");
				}
				var uuid = RequireUuid(Member(entry, "uuid"), $"binding [{i}] uuid");
				var self = new[] { uuid };
				var where = $"binding '{uuid}'";
				var index = Member(entry, "index");
				if (!RuntimeSupport.IsSafeInteger(index))
				{
					throw RuntimeSupport.LoadReject($"{where}: index must be an int", self);
				}
				if (Member(entry, "function") is not JsonObject function)
				{
					throw RuntimeSupport.LoadReject($"{where}: function must be an object with a uuid", self);
				}
				var functionUuid = RequireUuid(Member(function, "uuid"), $"{where} function uuid", self);
				if (Member(entry, "constructor") is not JsonObject rawConstructor)
				{
					throw RuntimeSupport.LoadReject($"{where}: constructor must be an object", self);
				}
				var constructorValues = new List<KeyValuePair<string, JsonNode?>>();
				foreach (var member in rawConstructor)
				{
					if (!RuntimeSupport.IsJsonValue(member.Value))
					{
						throw RuntimeSupport.LoadReject($"{where}: constructor '{member.Key}' must be a JSON value", self);
					}
					constructorValues.Add(new KeyValuePair<string, JsonNode?>(member.Key, RuntimeSupport.Detach(member.Value)));
				}
				var kind = Member(entry, "execution") is JsonObject executionObject ? RuntimeSupport.TextOrNull(Member(executionObject, "kind")) : null;
				if (kind is null || !ExecutionKinds.Contains(kind))
				{
					throw RuntimeSupport.LoadReject($"{where}: execution.kind must be one of {string.Join(" | ", ExecutionKinds)}", self);
				}
				var execution = (JsonObject)Member(entry, "execution")!;
				var contexts = execution.TryGetPropertyValue("contexts", out var rawContexts) ? ValidateContexts(rawContexts, where, self) : null;
				if (Member(entry, "target") is not JsonObject target)
				{
					throw RuntimeSupport.LoadReject($"{where}: target must be an object with an address and merge", self);
				}
				var mergeKind = Member(target, "merge") is JsonObject merge ? RuntimeSupport.TextOrNull(Member(merge, "kind")) : null;
				if (mergeKind is null || !MergeKinds.Contains(mergeKind))
				{
					throw RuntimeSupport.LoadReject($"{where}: target merge.kind must be one of {string.Join(" | ", MergeKinds)}", self);
				}
				var inputs = ValidateArguments(entry, "inputs", where, self);
				var parameters = ValidateArguments(entry, "parameters", where, self);
				var targetAddress = ValidateAddress(Member(target, "address"), $"{where} target", self);
				result.Add(new RuntimeBinding(uuid, RuntimeSupport.NumberOf(index), functionUuid, new RuntimeNamed<JsonNode?>(constructorValues), kind, contexts, inputs, parameters, targetAddress, mergeKind));
				i++;
			}
			return result;
		}

		/// <summary>function_dependency entries (20): identity, two distinct binding references, the consuming input name.</summary>
		public static IReadOnlyList<RuntimeDependency> ValidateDependencies(JsonNode? raw, IReadOnlySet<string> known)
		{
			string Reference(JsonNode? value, string field, string where)
			{
				if (value is not JsonObject reference)
				{
					throw RuntimeSupport.LoadReject($"{where}: {field} must be an object with a uuid");
				}
				return RequireUuid(Member(reference, "uuid"), $"{where} {field} uuid");
			}
			var result = new List<RuntimeDependency>();
			var i = 0;
			foreach (var item in RequireList(raw, "definition dependencies"))
			{
				if (item is not JsonObject entry)
				{
					throw RuntimeSupport.LoadReject($"dependency [{i}] must be an object");
				}
				var uuid = RequireUuid(Member(entry, "uuid"), $"dependency [{i}] uuid");
				var where = $"dependency '{uuid}'";
				var source = Reference(Member(entry, "source_binding"), "source_binding", where);
				var target = Reference(Member(entry, "target_binding"), "target_binding", where);
				if (source == target)
				{
					throw RuntimeSupport.LoadReject($"{where}: binding '{source}' cannot depend on itself (cycle)", known.Contains(source) ? new[] { source } : null);
				}
				var inputName = Member(entry, "target_input") is JsonObject targetInput ? RuntimeSupport.TextOrNull(Member(targetInput, "name")) : null;
				if (inputName is null || inputName.Length == 0)
				{
					throw RuntimeSupport.LoadReject($"{where}: target_input.name must be non-empty text");
				}
				result.Add(new RuntimeDependency(uuid, source, target, inputName));
				i++;
			}
			return result;
		}

		/// <summary>Initial State entities: Row identity is unique; each entity names its table.</summary>
		public static IReadOnlyList<RuntimeEntityInput> ValidateInitialState(JsonNode? raw)
		{
			if (raw is not JsonObject state)
			{
				throw RuntimeSupport.LoadReject("initial state must be an object with entities");
			}
			var rows = new HashSet<string>(StringComparer.Ordinal);
			var result = new List<RuntimeEntityInput>();
			var i = 0;
			foreach (var item in RequireList(Member(state, "entities"), "initial state entities"))
			{
				if (item is not JsonObject entity || Member(entity, "properties") is not JsonObject properties)
				{
					throw RuntimeSupport.LoadReject($"initial state entity [{i}] must be an object with properties");
				}
				var tableUuid = RequireUuid(Member(entity, "table_uuid"), $"initial state entity [{i}] table_uuid");
				var rowUuid = RequireUuid(Member(entity, "row_uuid"), $"initial state entity [{i}] row_uuid");
				if (!rows.Add(rowUuid))
				{
					throw RuntimeSupport.LoadReject($"initial state: row '{rowUuid}' is loaded twice (Row identity must be unique)");
				}
				result.Add(new RuntimeEntityInput(tableUuid, rowUuid, (JsonObject)properties.DeepClone()));
				i++;
			}
			return result;
		}

		// #endregion

		// #region Registry Conformance (15)

		/// <summary>Whether a value is a value of a Registry kind (a default must be a value of its kind).</summary>
		public static bool IsValueOfKind(string kind, JsonNode? value) => kind switch
		{
			"int" => RuntimeSupport.IsSafeInteger(value),
			"double" or "float" => RuntimeSupport.IsFiniteNumber(value),
			"bool" => RuntimeSupport.IsBool(value),
			"text" => RuntimeSupport.IsText(value),
			"json" => RuntimeSupport.IsJsonValue(value),
			"vector" => RuntimeSupport.IsFiniteNumberArray(value) && ((JsonArray)value!).Count > 0,
			"quaternion" => RuntimeSupport.IsFiniteNumberArray(value) && ((JsonArray)value!).Count == 4,
			_ => false,
		};

		/// <summary>
		/// Registry Conformance of one entry against its Code Primitive contract: same name set and kind per name for input /
		/// constructor / parameters, equal output kind, a given default is a value of its kind, every Kind Variable resolved to
		/// one allowed kind. Returns the violations (empty = conforming) and the resolved Kind Variables.
		/// </summary>
		public static (IReadOnlyList<string> Violations, IReadOnlyDictionary<string, string> Kinds) CheckConformance(RuntimeFunction entry, RuntimePrimitiveContract contract)
		{
			var violations = new List<string>();
			var variables = contract.KindVariables;
			var resolved = new Dictionary<string, string>(StringComparer.Ordinal);
			bool ConformKind(string expected, string actual, string at)
			{
				if (!variables.TryGetValue(expected, out var allowed))
				{
					if (actual != expected)
					{
						violations.Add($"{at}: kind '{actual}' does not match the Code Primitive kind '{expected}'");
						return false;
					}
					return true;
				}
				if (!allowed.Contains(actual))
				{
					violations.Add($"{at}: kind '{actual}' is not an allowed kind of Kind Variable {expected}");
					return false;
				}
				if (!resolved.TryGetValue(expected, out var current))
				{
					resolved[expected] = actual;
				}
				else if (current != actual)
				{
					violations.Add($"{at}: Kind Variable {expected} is resolved to '{actual}' but already to '{current}'");
					return false;
				}
				return true;
			}
			foreach (var field in new[] { "input", "constructor", "parameters" })
			{
				var expected = contract.Field(field).ToDictionary(item => item.Name, StringComparer.Ordinal);
				var actual = entry.Field(field);
				var actualNames = new HashSet<string>(actual.Select(item => item.Name), StringComparer.Ordinal);
				foreach (var item in contract.Field(field))
				{
					if (!actualNames.Contains(item.Name))
					{
						violations.Add($"{field} '{item.Name}' of the Code Primitive is missing");
					}
				}
				foreach (var item in actual)
				{
					if (!expected.TryGetValue(item.Name, out var contractItem))
					{
						violations.Add($"{field} '{item.Name}' is not part of the Code Primitive contract");
						continue;
					}
					if (ConformKind(contractItem.Kind, item.Kind, $"{field} '{item.Name}'") && item.HasDefault && !IsValueOfKind(item.Kind, item.Default))
					{
						violations.Add($"{field} '{item.Name}': default is not a {item.Kind} value");
					}
				}
			}
			ConformKind(contract.OutputKind, entry.OutputKind, "output");
			return (violations, resolved);
		}

		// #endregion
	}
}
