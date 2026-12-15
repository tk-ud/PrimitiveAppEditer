/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime Library, C#: backend Runtime Instance (runtime.library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (22. Runtime Contract, 31. Generated Function Runtime:
 *  Backend Runtime Host / Runtime Instance)
 *  Boundary: App Editer.md (24. Runtime State)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.RuntimeLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;
using PrimitiveAppEditor.PrimitiveLibrary;

namespace PrimitiveAppEditor.RuntimeLibrary
{
	/// <summary>
	/// A Runtime Instance: one transient Runtime State (24) in process memory over one Load.
	///
	///   input  = Application Definition + Initial State + Frame Input sequence
	///   output = per frame: Frame Result + Next State, or a frame reject (Runtime State unchanged)
	///
	/// The Instance never reads or writes Storage: the Host reads the Initial State (e.g. from PostgreSQL) before Load and
	/// processes the Persistence Requests; Runtime State is never written back. Frames of one Instance run serialized
	/// (concurrent <see cref="ExecuteFrame(JsonNode?)"/> calls are processed one after another). The Instance holds no clock,
	/// timer or frame loop: each <see cref="ExecuteFrame(JsonNode?)"/> runs exactly one frame with the time the caller gives.
	/// Application code may create any number of additional Instances; their scope and lifetime are the Application's.
	/// </summary>
	public sealed class RuntimeInstance
	{
		private readonly object _gate = new object();
		private readonly RuntimeLoaded _loaded;
		private long _committed;

		/// <summary>Load (Validate -> Executor Resolve -> Constructor Bind -> Runtime Address Resolve -> Execution Plan). Throws a Load reject.</summary>
		public RuntimeInstance(JsonNode? definition, JsonNode? initialState, RuntimeLoadOptions options)
		{
			if (options is null)
			{
				throw new ArgumentNullException(nameof(options));
			}
			_loaded = RuntimeLoader.Load(definition, initialState, options);
		}

		/// <summary>The Execution Plan: binding uuids in 20. Order.</summary>
		public IReadOnlyList<string> Plan => _loaded.Plan.Select(step => step.Binding.Uuid).ToArray();

		/// <summary>The number of committed frames.</summary>
		public long Frames
		{
			get
			{
				lock (_gate)
				{
					return _committed;
				}
			}
		}

		/// <summary>
		/// One atomic frame over the Frame Input JSON <c>{ time, progress, input?, events?, persistence? }</c>. Throws a frame
		/// reject (<see cref="RuntimeLibraryException"/> kind Frame) and leaves the Runtime State unchanged.
		/// </summary>
		public RuntimeFrameResult ExecuteFrame(JsonNode? frameInput)
		{
			lock (_gate)
			{
				var result = RuntimeFrame.Execute(_loaded.Memory, _loaded.Plan, frameInput);
				_committed++;
				return result;
			}
		}

		/// <summary>One atomic frame with an explicit time (Application code drives the time of in-process frames).</summary>
		public RuntimeFrameResult ExecuteFrame(RuntimeFrameInput frameInput)
		{
			if (frameInput is null)
			{
				throw new ArgumentNullException(nameof(frameInput));
			}
			return ExecuteFrame(frameInput.ToJson());
		}

		/// <summary>
		/// The current Runtime State (detached): <c>{ time, progress, input, events, entities (Load order), functions }</c>, where
		/// <c>functions</c> holds <c>functions[binding].output</c> of every binding that has produced an output.
		/// </summary>
		public JsonObject State
		{
			get
			{
				lock (_gate)
				{
					var memory = _loaded.Memory;
					var input = new JsonObject();
					foreach (var entry in memory.Input)
					{
						input[entry.Key] = RuntimeSupport.Detach(entry.Value);
					}
					var entities = new JsonArray();
					foreach (var entry in memory.Entities)
					{
						var properties = new JsonObject();
						foreach (var property in entry.Value.Properties)
						{
							properties[property.Key] = RuntimeSupport.Detach(property.Value);
						}
						entities.Add(new JsonObject { ["table_uuid"] = entry.Value.TableUuid, ["row_uuid"] = entry.Key, ["properties"] = properties });
					}
					var functions = new JsonObject();
					foreach (var entry in memory.Outputs)
					{
						functions[entry.Key] = RuntimeSupport.Detach(entry.Value);
					}
					return new JsonObject
					{
						["time"] = memory.Time,
						["progress"] = memory.Progress,
						["input"] = input,
						["events"] = new JsonArray(memory.Events.Select(RuntimeSupport.Detach).ToArray()),
						["entities"] = entities,
						["functions"] = functions,
					};
				}
			}
		}
	}

	/// <summary>The executor table of the C# Runtime Library: Primitive Library csharp implementations paired with their contract.</summary>
	public static class RuntimePrimitives
	{
		/// <summary>
		/// <c>executor -> implementation</c> from the Host's Primitive Library csharp implementations (Registry-shaped
		/// <c>EvaluateArguments</c>), each paired with its Function Definition Contract (<see cref="RuntimePrimitiveContracts"/>).
		/// An executor without a contract is not a Core Primitive and is not part of the table.
		/// </summary>
		public static IReadOnlyDictionary<string, RuntimePrimitive> Create(IReadOnlyDictionary<string, Func<PrimitiveArguments, PrimitiveKindBindings, JsonNode?>> implementations)
		{
			if (implementations is null)
			{
				throw new ArgumentNullException(nameof(implementations));
			}
			var table = new Dictionary<string, RuntimePrimitive>(StringComparer.Ordinal);
			foreach (var entry in implementations)
			{
				if (RuntimePrimitiveContracts.TryGet(entry.Key, out var contract))
				{
					table[entry.Key] = new RuntimePrimitive(contract, entry.Value);
				}
			}
			return table;
		}
	}
}
