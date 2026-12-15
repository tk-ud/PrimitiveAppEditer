/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime Library, C#: Load (runtime.library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (22. Runtime Contract: Load, 31. Generated Function Runtime)
 *  Boundary: App Editer.md (19. Execution Context, 20. Order, 23. Runtime Addressing, 17. Primitive Library Registry)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.RuntimeLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;
using PrimitiveAppEditor.PrimitiveLibrary;

namespace PrimitiveAppEditor.RuntimeLibrary
{
	// Load = Validate -> Executor Resolve -> Constructor Bind -> Runtime Address Resolve -> Execution Plan
	//
	// Executor Resolve goes through the Primitive Library csharp implementations: the Host passes the table
	// executor -> implementation (17. Primitive Library Registry Resolve (executor, csharp)); an executor without an
	// implementation is a Load reject and no other implementation is used. Every stage rejects instead of completing, so a
	// returned plan is fully resolved and a frame has nothing left to look up. Nothing is written unless Load succeeds.

	/// <summary>A Primitive Library csharp implementation as the Runtime calls it: its contract and Registry-shaped Evaluate.</summary>
	public sealed record RuntimePrimitive(RuntimePrimitiveContract Definition, Func<PrimitiveArguments, PrimitiveKindBindings, JsonNode?> Evaluate);

	/// <summary>The Load options: the executor table and the Execution Context whose Plan is built.</summary>
	public sealed class RuntimeLoadOptions
	{
		public RuntimeLoadOptions(IReadOnlyDictionary<string, RuntimePrimitive> primitives, string? context = null)
		{
			Primitives = primitives ?? throw new ArgumentNullException(nameof(primitives));
			Context = context;
		}

		/// <summary><c>executor -> implementation</c>: the Primitive Library csharp implementations available to the Runtime.</summary>
		public IReadOnlyDictionary<string, RuntimePrimitive> Primitives { get; }

		/// <summary>
		/// The Execution Context whose Plan is built (31. Generated Function Runtime: the Bindings whose contexts include it and
		/// the dependencies between them). Null = every Binding (the Editor Preview semantics). The backend Host passes "backend".
		/// </summary>
		public string? Context { get; }
	}

	/// <summary>One entity in Runtime Memory.</summary>
	public sealed class RuntimeEntity
	{
		public RuntimeEntity(string tableUuid, Dictionary<string, JsonNode?> properties)
		{
			TableUuid = tableUuid;
			Properties = properties;
		}

		public string TableUuid { get; }

		/// <summary>column_uuid -> value (a present JSON null is a value; an absent column has no value).</summary>
		public Dictionary<string, JsonNode?> Properties { get; }
	}

	/// <summary>Runtime State (24): transient process memory. Nothing here is read from or written to Storage after Load.</summary>
	public sealed class RuntimeMemory
	{
		public double Time { get; set; }

		public double Progress { get; set; }

		public List<KeyValuePair<string, JsonNode?>> Input { get; set; } = new List<KeyValuePair<string, JsonNode?>>();

		public List<JsonNode?> Events { get; set; } = new List<JsonNode?>();

		/// <summary>row_uuid -> entity, in Load order.</summary>
		public List<KeyValuePair<string, RuntimeEntity>> Entities { get; } = new List<KeyValuePair<string, RuntimeEntity>>();

		/// <summary>binding uuid -> functions[binding].output, in first-output order.</summary>
		public List<KeyValuePair<string, JsonNode?>> Outputs { get; } = new List<KeyValuePair<string, JsonNode?>>();

		public RuntimeEntity? Entity(string rowUuid) => Entities.Where(entry => entry.Key == rowUuid).Select(entry => entry.Value).FirstOrDefault();

		public void SetOutput(string uuid, JsonNode? value)
		{
			var index = Outputs.FindIndex(entry => entry.Key == uuid);
			if (index < 0)
			{
				Outputs.Add(new KeyValuePair<string, JsonNode?>(uuid, value));
			}
			else
			{
				Outputs[index] = new KeyValuePair<string, JsonNode?>(uuid, value);
			}
		}
	}

	/// <summary>One property of one entity in Runtime Memory.</summary>
	public sealed class RuntimeHandle
	{
		private readonly RuntimeEntity _entity;

		public RuntimeHandle(RuntimeAddress address, RuntimeEntity entity)
		{
			Address = address;
			_entity = entity;
		}

		public RuntimeAddress Address { get; }

		/// <summary>The current value (detached); false when the column has no value.</summary>
		public bool TryGet(out JsonNode? value)
		{
			if (_entity.Properties.TryGetValue(Address.ColumnUuid, out var current))
			{
				value = RuntimeSupport.Detach(current);
				return true;
			}
			value = null;
			return false;
		}

		public void Set(JsonNode? value) => _entity.Properties[Address.ColumnUuid] = RuntimeSupport.Detach(value);
	}

	/// <summary>One fully resolved node of the Execution Plan.</summary>
	public sealed class RuntimePlanStep
	{
		private readonly RuntimePrimitive _primitive;
		private readonly IReadOnlyList<KeyValuePair<string, JsonNode?>> _bound;
		private readonly PrimitiveKindBindings _kinds;

		public RuntimePlanStep(
			RuntimeBinding binding,
			RuntimeFunction definition,
			IReadOnlyList<string> dependsOn,
			RuntimePrimitive primitive,
			IReadOnlyList<KeyValuePair<string, JsonNode?>> bound,
			IReadOnlyDictionary<string, string> kinds,
			IReadOnlyDictionary<string, RuntimeHandle> inputs,
			IReadOnlyDictionary<string, RuntimeHandle> parameters,
			RuntimeHandle target)
		{
			Binding = binding;
			Definition = definition;
			DependsOn = dependsOn;
			Persistence = RuntimeDefinition.PersistenceOperationOf(definition.Executor);
			_primitive = primitive;
			_bound = bound;
			_kinds = new PrimitiveKindBindings(kinds);
			Inputs = inputs;
			Parameters = parameters;
			Target = target;
		}

		public RuntimeBinding Binding { get; }

		public RuntimeFunction Definition { get; }

		public IReadOnlyList<string> DependsOn { get; }

		/// <summary>"save" / "load" for a Save / Load binding, otherwise null.</summary>
		public string? Persistence { get; }

		/// <summary>State handles of the <c>inputs</c> with source state.</summary>
		public IReadOnlyDictionary<string, RuntimeHandle> Inputs { get; }

		/// <summary>State handles of the <c>parameters</c> with source state.</summary>
		public IReadOnlyDictionary<string, RuntimeHandle> Parameters { get; }

		public RuntimeHandle Target { get; }

		/// <summary>
		/// Constructor Bind: constructor values and parameter defaults fixed at Load (Kind Variables resolved), overridden by the
		/// resolved arguments. Executor Dispatch (18): selected by the Registry executor, never by the name.
		/// </summary>
		public JsonNode? Invoke(IReadOnlyList<KeyValuePair<string, JsonNode?>> args)
		{
			var values = new Dictionary<string, JsonNode?>(StringComparer.Ordinal);
			foreach (var entry in _bound)
			{
				values[entry.Key] = RuntimeSupport.Detach(entry.Value);
			}
			foreach (var entry in args)
			{
				values[entry.Key] = RuntimeSupport.Detach(entry.Value);
			}
			return _primitive.Evaluate(new PrimitiveArguments(values), _kinds);
		}
	}

	/// <summary>The result of Load: Runtime Memory over the Initial State and the Execution Plan.</summary>
	public sealed record RuntimeLoaded(RuntimeMemory Memory, IReadOnlyList<RuntimePlanStep> Plan);

	public static class RuntimeLoader
	{
		private static int CompareBindings(RuntimeBinding a, RuntimeBinding b)
		{
			var byIndex = a.Index.CompareTo(b.Index);
			return byIndex != 0 ? byIndex : string.CompareOrdinal(a.Uuid, b.Uuid);
		}

		private static List<RuntimeBinding> Sorted(IEnumerable<RuntimeBinding> bindings)
		{
			var list = bindings.ToList();
			// A stable sort (List.Sort is not stable); index and uuid make the order total anyway.
			return list.Select((binding, position) => (binding, position)).OrderBy(item => item.binding, Comparer<RuntimeBinding>.Create(CompareBindings)).ThenBy(item => item.position).Select(item => item.binding).ToList();
		}

		/// <summary>Function Binding Validate against the Registry (19): Definition, argument names, defaults, addresses, Merge Dispatch, Save / Load.</summary>
		private static RuntimeFunction ValidateBindingAgainstRegistry(
			RuntimeBinding binding,
			IReadOnlyList<RuntimeFunction> functions,
			IReadOnlyList<RuntimeTable> tables,
			IReadOnlyList<RuntimeBinding> bindings,
			IReadOnlyDictionary<string, RuntimePrimitive> primitives)
		{
			var self = new[] { binding.Uuid };
			var where = $"binding '{binding.Uuid}'";
			var definition = functions.FirstOrDefault(candidate => candidate.Uuid == binding.FunctionUuid);
			if (definition is null)
			{
				throw RuntimeSupport.LoadReject($"{where}: function_registry has no function '{binding.FunctionUuid}' (Missing Definition)", self);
			}
			var inputNames = definition.Input.Select(item => item.Name).ToList();
			foreach (var name in binding.Inputs.Names)
			{
				if (!inputNames.Contains(name))
				{
					throw RuntimeSupport.LoadReject($"{where}: function '{definition.Name}' has no input '{name}'", self);
				}
			}
			foreach (var name in inputNames)
			{
				if (!binding.Inputs.Has(name))
				{
					throw RuntimeSupport.LoadReject($"{where}: input '{name}' of function '{definition.Name}' is not bound", self);
				}
			}
			primitives.TryGetValue(definition.Executor, out var primitive);
			foreach (var field in new[] { "constructor", "parameters" })
			{
				var given = field == "constructor" ? binding.Constructor.Names.ToList() : binding.Parameters.Names.ToList();
				var names = definition.Field(field).Select(item => item.Name).ToList();
				foreach (var name in given)
				{
					if (!names.Contains(name))
					{
						throw RuntimeSupport.LoadReject($"{where}: function '{definition.Name}' has no {field} '{name}'", self);
					}
				}
				foreach (var item in definition.Field(field))
				{
					var codeDefault = primitive?.Definition.Field(field).FirstOrDefault(candidate => candidate.Name == item.Name)?.HasDefault ?? false;
					if (!item.HasDefault && !codeDefault && !given.Contains(item.Name))
					{
						throw RuntimeSupport.LoadReject($"{where}: {field} '{item.Name}' of function '{definition.Name}' has no default and is not bound", self);
					}
				}
			}
			var addresses = new List<(string Field, RuntimeAddress Address)>();
			foreach (var field in new[] { "inputs", "parameters" })
			{
				foreach (var entry in binding.Arguments(field).Entries)
				{
					if (entry.Value.Address is not null)
					{
						addresses.Add(($"{field} '{entry.Key}'", entry.Value.Address));
					}
				}
			}
			addresses.Add(("target", binding.TargetAddress));
			foreach (var (field, address) in addresses)
			{
				var table = tables.FirstOrDefault(candidate => candidate.Uuid == address.TableUuid);
				if (table is null)
				{
					throw RuntimeSupport.LoadReject($"{where}: {field} address table '{address.TableUuid}' is not in table_registry (Missing Definition)", self);
				}
				if (!table.Columns.Any(column => column.Uuid == address.ColumnUuid))
				{
					throw RuntimeSupport.LoadReject($"{where}: {field} address column '{address.ColumnUuid}' is not a column of table '{table.Name}' (Missing Definition)", self);
				}
			}
			if (definition.OutputKind == "json" && binding.MergeKind == "overlay")
			{
				throw RuntimeSupport.LoadReject($"{where}: a json output accepts merge.kind overwrite only", self);
			}
			var operation = RuntimeDefinition.PersistenceOperationOf(definition.Executor);
			if (operation is not null)
			{
				if (binding.Parameters.TryGet("key", out var key) && key.Source == "constant")
				{
					var text = RuntimeSupport.TextOrNull(key.Value);
					if (text is null || RuntimeSupport.Trim(text).Length == 0)
					{
						throw RuntimeSupport.LoadReject($"{where}: parameter 'key' of function '{definition.Name}' must be non-empty text (registry.current.key)", self);
					}
				}
				var kind = operation == "save" ? "bool" : "json";
				var column = tables.First(candidate => candidate.Uuid == binding.TargetAddress.TableUuid).Columns.First(candidate => candidate.Uuid == binding.TargetAddress.ColumnUuid);
				if (column.Kind != kind)
				{
					throw RuntimeSupport.LoadReject($"{where}: the target of function '{definition.Name}' must be a {kind} column (got {column.Kind})", self);
				}
			}
			foreach (var (field, args) in new[] { ("input", binding.Inputs), ("parameter", binding.Parameters) })
			{
				foreach (var entry in args.Entries)
				{
					if (entry.Value.Source != "function_output")
					{
						continue;
					}
					var producer = bindings.FirstOrDefault(candidate => candidate.Uuid == entry.Value.FunctionBindingUuid);
					var producerDefinition = producer is null ? null : functions.FirstOrDefault(candidate => candidate.Uuid == producer.FunctionUuid);
					if (producerDefinition is not null && RuntimeDefinition.PersistenceOperationOf(producerDefinition.Executor) is not null)
					{
						throw RuntimeSupport.LoadReject($"{where}: {field} '{entry.Key}' cannot read the function_output of a {producerDefinition.Name} binding", self);
					}
				}
			}
			return definition;
		}

		/// <summary>Dependency Graph -> Validate (edges, declared function_output, cycle) -> Order (20: dependency first, then index, then uuid).</summary>
		private static IReadOnlyList<(RuntimeBinding Binding, IReadOnlyList<string> DependsOn)> OrderPlan(IReadOnlyList<RuntimeBinding> bindings, IReadOnlyList<RuntimeDependency> dependencies)
		{
			var known = new HashSet<string>(bindings.Select(binding => binding.Uuid), StringComparer.Ordinal);
			IEnumerable<string>? Name(string uuid) => known.Contains(uuid) ? new[] { uuid } : null;
			var uuids = new HashSet<string>(StringComparer.Ordinal);
			var consumed = new HashSet<string>(StringComparer.Ordinal);
			foreach (var dependency in dependencies)
			{
				if (!uuids.Add(dependency.Uuid))
				{
					throw RuntimeSupport.LoadReject($"duplicate dependency uuid '{dependency.Uuid}'");
				}
				if (!consumed.Add($"{dependency.TargetBindingUuid}\u0000{dependency.TargetInputName}"))
				{
					throw RuntimeSupport.LoadReject($"input '{dependency.TargetInputName}' of binding '{dependency.TargetBindingUuid}' already has a dependency", Name(dependency.TargetBindingUuid));
				}
			}
			foreach (var dependency in dependencies)
			{
				var where = $"dependency '{dependency.Uuid}'";
				if (!known.Contains(dependency.SourceBindingUuid))
				{
					throw RuntimeSupport.LoadReject($"{where}: function_binding has no source binding '{dependency.SourceBindingUuid}' (Missing Definition)");
				}
				var target = bindings.FirstOrDefault(binding => binding.Uuid == dependency.TargetBindingUuid);
				if (target is null)
				{
					throw RuntimeSupport.LoadReject($"{where}: function_binding has no target binding '{dependency.TargetBindingUuid}' (Missing Definition)");
				}
				if (!target.Inputs.TryGet(dependency.TargetInputName, out var argument))
				{
					throw RuntimeSupport.LoadReject($"{where}: binding '{target.Uuid}' has no input '{dependency.TargetInputName}'", new[] { target.Uuid });
				}
				if (argument.Source != "function_output" || argument.FunctionBindingUuid != dependency.SourceBindingUuid)
				{
					throw RuntimeSupport.LoadReject($"{where}: input '{dependency.TargetInputName}' of binding '{target.Uuid}' is not function_output of binding '{dependency.SourceBindingUuid}'", new[] { target.Uuid });
				}
			}
			foreach (var binding in bindings)
			{
				foreach (var entry in binding.Inputs.Entries)
				{
					if (entry.Value.Source == "function_output" && !consumed.Contains($"{binding.Uuid}\u0000{entry.Key}"))
					{
						throw RuntimeSupport.LoadReject($"binding '{binding.Uuid}': input '{entry.Key}' is function_output without a function_dependency", new[] { binding.Uuid });
					}
				}
			}

			var producers = bindings.ToDictionary(binding => binding.Uuid, _ => new List<string>(), StringComparer.Ordinal);
			var consumers = bindings.ToDictionary(binding => binding.Uuid, _ => new List<string>(), StringComparer.Ordinal);
			foreach (var dependency in dependencies)
			{
				if (!producers[dependency.TargetBindingUuid].Contains(dependency.SourceBindingUuid))
				{
					producers[dependency.TargetBindingUuid].Add(dependency.SourceBindingUuid);
				}
				if (!consumers[dependency.SourceBindingUuid].Contains(dependency.TargetBindingUuid))
				{
					consumers[dependency.SourceBindingUuid].Add(dependency.TargetBindingUuid);
				}
			}
			var byUuid = bindings.ToDictionary(binding => binding.Uuid, StringComparer.Ordinal);
			var remaining = producers.ToDictionary(entry => entry.Key, entry => entry.Value.Count, StringComparer.Ordinal);
			var ready = Sorted(bindings.Where(binding => remaining[binding.Uuid] == 0));
			var plan = new List<(RuntimeBinding Binding, IReadOnlyList<string> DependsOn)>();
			while (ready.Count > 0)
			{
				var binding = ready[0];
				var next = ready.Skip(1).ToList();
				plan.Add((binding, producers[binding.Uuid].OrderBy(uuid => uuid, StringComparer.Ordinal).ToArray()));
				foreach (var consumer in consumers[binding.Uuid])
				{
					var left = remaining[consumer] - 1;
					remaining[consumer] = left;
					if (left == 0)
					{
						next.Add(byUuid[consumer]);
					}
				}
				ready = Sorted(next);
			}
			if (plan.Count != bindings.Count)
			{
				var cyclic = bindings.Where(binding => remaining[binding.Uuid] > 0).Select(binding => binding.Uuid).OrderBy(uuid => uuid, StringComparer.Ordinal).ToArray();
				throw RuntimeSupport.LoadReject($"cycle detected among bindings {string.Join(", ", cyclic.Select(uuid => $"'{uuid}'"))}", cyclic);
			}
			return plan;
		}

		/// <summary>Runtime Address Resolve: Registry Resolve (table / column) then the Runtime Object (the entity of the row, of that table).</summary>
		private static RuntimeHandle ResolveHandle(RuntimeMemory memory, IReadOnlyList<RuntimeTable> tables, RuntimeAddress address, string where, IEnumerable<string> bindings)
		{
			var table = tables.FirstOrDefault(entry => entry.Uuid == address.TableUuid);
			if (table is null || !table.Columns.Any(column => column.Uuid == address.ColumnUuid))
			{
				throw RuntimeSupport.LoadReject($"{where}: address is not in table_registry (Missing Definition)", bindings);
			}
			var entity = memory.Entity(address.RowUuid);
			if (entity is null)
			{
				throw RuntimeSupport.LoadReject($"{where}: the Initial State has no entity '{address.RowUuid}' (Missing Runtime Object)", bindings);
			}
			if (entity.TableUuid != address.TableUuid)
			{
				throw RuntimeSupport.LoadReject($"{where}: entity '{address.RowUuid}' belongs to table '{entity.TableUuid}', not '{address.TableUuid}'", bindings);
			}
			return new RuntimeHandle(address, entity);
		}

		/// <summary>
		/// Defaults of a field: the Registry default unless it is absent or JSON null, otherwise the Code Primitive default
		/// (the same precedence as the typescript Runtime Library); a name without either has no value.
		/// </summary>
		private static List<KeyValuePair<string, JsonNode?>> DefaultsOf(RuntimeFunction definition, RuntimePrimitive primitive, string field)
		{
			var values = new List<KeyValuePair<string, JsonNode?>>();
			foreach (var item in definition.Field(field))
			{
				if (item.HasDefault && item.Default is not null)
				{
					values.Add(new KeyValuePair<string, JsonNode?>(item.Name, item.Default));
					continue;
				}
				var code = primitive.Definition.Field(field).FirstOrDefault(candidate => candidate.Name == item.Name);
				if (code is not null && code.HasDefault)
				{
					values.Add(new KeyValuePair<string, JsonNode?>(item.Name, code.Default));
				}
			}
			return values;
		}

		private static void Assign(List<KeyValuePair<string, JsonNode?>> values, string name, JsonNode? value)
		{
			var index = values.FindIndex(entry => entry.Key == name);
			if (index < 0)
			{
				values.Add(new KeyValuePair<string, JsonNode?>(name, value));
			}
			else
			{
				values[index] = new KeyValuePair<string, JsonNode?>(name, value);
			}
		}

		/// <summary>
		/// Load: Validate -> Executor Resolve -> Constructor Bind -> Runtime Address Resolve -> Execution Plan, over the Initial
		/// State. Throws a Load reject (<see cref="RuntimeLibraryException"/> kind Load); the Runtime does not start.
		/// </summary>
		public static RuntimeLoaded Load(JsonNode? definition, JsonNode? initialState, RuntimeLoadOptions options)
		{
			if (options.Context is not null && !RuntimeDefinition.ExecutionContexts.Contains(options.Context))
			{
				throw RuntimeSupport.LoadReject($"execution context '{options.Context}' is not one of {string.Join(" | ", RuntimeDefinition.ExecutionContexts)}");
			}
			if (!RuntimeSupport.TryCanonical(definition, out var canonicalDefinition) || canonicalDefinition is not JsonObject root)
			{
				throw RuntimeSupport.LoadReject("definition must be an object with tables / functions / bindings / dependencies");
			}
			JsonNode? Member(string name) => root.TryGetPropertyValue(name, out var member) ? member : null;

			// Validate: the Definition entries and the Initial State.
			var tables = RuntimeDefinition.ValidateTables(Member("tables"));
			var functions = RuntimeDefinition.ValidateFunctions(Member("functions"));
			var allBindings = RuntimeDefinition.ValidateBindings(Member("bindings"));
			var dependencyEntries = RuntimeDefinition.ValidateDependencies(Member("dependencies"), new HashSet<string>(allBindings.Select(binding => binding.Uuid), StringComparer.Ordinal));
			if (!RuntimeSupport.TryCanonical(initialState, out var canonicalState))
			{
				throw RuntimeSupport.LoadReject("initial state must be an object with entities of JSON values");
			}
			var entities = RuntimeDefinition.ValidateInitialState(canonicalState);

			// Context Plan (31): the Bindings whose contexts include the Context; a Binding without contexts is not buildable.
			IReadOnlyList<RuntimeBinding> bindings = allBindings;
			IReadOnlyList<RuntimeDependency> dependencies = dependencyEntries;
			if (options.Context is not null)
			{
				var context = options.Context;
				foreach (var binding in allBindings)
				{
					if (binding.Contexts is null)
					{
						throw RuntimeSupport.LoadReject($"binding '{binding.Uuid}': execution context undefined", new[] { binding.Uuid });
					}
				}
				bindings = allBindings.Where(binding => binding.Contexts!.Contains(context)).ToList();
				var included = new HashSet<string>(bindings.Select(binding => binding.Uuid), StringComparer.Ordinal);
				dependencies = dependencyEntries.Where(dependency => included.Contains(dependency.TargetBindingUuid)).ToList();
			}

			// Binding identity, Registry Resolve of every Binding.
			var seen = new HashSet<string>(StringComparer.Ordinal);
			foreach (var binding in bindings)
			{
				if (!seen.Add(binding.Uuid))
				{
					throw RuntimeSupport.LoadReject($"duplicate binding uuid '{binding.Uuid}'");
				}
			}
			var definitions = new Dictionary<string, RuntimeFunction>(StringComparer.Ordinal);
			var referenced = new List<RuntimeFunction>();
			foreach (var binding in bindings)
			{
				var entry = ValidateBindingAgainstRegistry(binding, functions, tables, bindings, options.Primitives);
				definitions[binding.Uuid] = entry;
				if (!referenced.Any(candidate => ReferenceEquals(candidate, entry)))
				{
					referenced.Add(entry);
				}
			}

			// Executor Resolve: function_registry identity, then every executor through the Primitive Library csharp table.
			var functionUuids = new HashSet<string>(StringComparer.Ordinal);
			foreach (var entry in functions)
			{
				if (!functionUuids.Add(entry.Uuid))
				{
					throw RuntimeSupport.LoadReject($"duplicate function uuid for '{entry.Name}'");
				}
			}
			foreach (var entry in functions)
			{
				if (!options.Primitives.ContainsKey(entry.Executor))
				{
					throw RuntimeSupport.LoadReject($"function '{entry.Name}': executor '{entry.Executor}' has no Primitive Library csharp implementation");
				}
			}
			// Registry Conformance (15) of every referenced entry; Kind Variables resolved for Constructor Bind.
			var kinds = new Dictionary<string, IReadOnlyDictionary<string, string>>(StringComparer.Ordinal);
			foreach (var entry in referenced)
			{
				var (violations, resolved) = RuntimeDefinition.CheckConformance(entry, options.Primitives[entry.Executor].Definition);
				if (violations.Count > 0)
				{
					throw RuntimeSupport.LoadReject($"function '{entry.Name}': contract mismatch with Code Primitive '{entry.Executor}' ({string.Join("; ", violations)})");
				}
				kinds[entry.Uuid] = resolved;
			}

			// Execution Plan (20. Order).
			var ordered = OrderPlan(bindings, dependencies);

			// Initial State -> Runtime Memory.
			var memory = new RuntimeMemory();
			foreach (var entity in entities)
			{
				var properties = new Dictionary<string, JsonNode?>(StringComparer.Ordinal);
				foreach (var member in entity.Properties)
				{
					properties[member.Key] = RuntimeSupport.Detach(member.Value);
				}
				memory.Entities.Add(new KeyValuePair<string, RuntimeEntity>(entity.RowUuid, new RuntimeEntity(entity.TableUuid, properties)));
			}

			// Constructor Bind + Runtime Address Resolve.
			var plan = new List<RuntimePlanStep>();
			foreach (var (binding, dependsOn) in ordered)
			{
				var entry = definitions[binding.Uuid];
				var primitive = options.Primitives[entry.Executor];
				var bound = DefaultsOf(entry, primitive, "constructor");
				foreach (var value in binding.Constructor.Entries)
				{
					Assign(bound, value.Key, value.Value);
				}
				foreach (var value in DefaultsOf(entry, primitive, "parameters"))
				{
					Assign(bound, value.Key, value.Value);
				}
				var where = $"binding '{binding.Uuid}'";
				Dictionary<string, RuntimeHandle> Handles(string field, string label)
				{
					var result = new Dictionary<string, RuntimeHandle>(StringComparer.Ordinal);
					foreach (var argument in binding.Arguments(field).Entries)
					{
						if (argument.Value.Source == "state")
						{
							result[argument.Key] = ResolveHandle(memory, tables, argument.Value.Address!, $"{where} {label} '{argument.Key}'", new[] { binding.Uuid });
						}
					}
					return result;
				}
				var inputs = Handles("inputs", "input");
				var parameters = Handles("parameters", "parameter");
				var target = ResolveHandle(memory, tables, binding.TargetAddress, $"{where} target", new[] { binding.Uuid });
				plan.Add(new RuntimePlanStep(binding, entry, dependsOn, primitive, bound, kinds[entry.Uuid], inputs, parameters, target));
			}
			return new RuntimeLoaded(memory, plan);
		}
	}
}
