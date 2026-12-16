/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime Library, C#: backend Runtime Instance (runtime.library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (22. Runtime Contract, 31. Generated Function Runtime:
 *  Backend Runtime Host / Runtime Instance, 31. Persistence Host: Backend Persistence Host)
 *  Boundary: App Editer.md (24. Runtime State, 22. Persistence Request, 22. Persistence Result Reflection)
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
	///
	/// With a bound <see cref="IRuntimePersistenceHost"/> (31. Persistence Host: Backend Persistence Host) the Instance hands
	/// the Persistence Requests of each committed frame to the Host inside its serialization, in Request Order, keeps the
	/// Persistence Results and passes them to the Input Capture of its next frame (frame N -> frame N+1, as the Editor Preview).
	/// A frame reject performs nothing and keeps the pending Results. The Host supplies the Results, so a Frame Input carrying
	/// <c>persistence</c> is refused with <see cref="ArgumentException"/>. The Instance itself still never touches Storage.
	/// </summary>
	public sealed class RuntimeInstance
	{
		private readonly object _gate = new object();
		private readonly RuntimeLoaded _loaded;
		private readonly IRuntimePersistenceHost? _persistence;
		private IReadOnlyList<JsonObject> _pendingResults = Array.Empty<JsonObject>();
		private long _committed;

		/// <summary>Load (Validate -> Executor Resolve -> Constructor Bind -> Runtime Address Resolve -> Execution Plan). Throws a Load reject.</summary>
		public RuntimeInstance(JsonNode? definition, JsonNode? initialState, RuntimeLoadOptions options)
			: this(definition, initialState, options, null)
		{
		}

		/// <summary>
		/// Load, binding <paramref name="persistence"/> as the Persistence Host of this Instance (null = no Host: the caller passes
		/// the Persistence Results in the Frame Input, as the Runtime Conformance runners do).
		/// </summary>
		public RuntimeInstance(JsonNode? definition, JsonNode? initialState, RuntimeLoadOptions options, IRuntimePersistenceHost? persistence)
		{
			if (options is null)
			{
				throw new ArgumentNullException(nameof(options));
			}
			_loaded = RuntimeLoader.Load(definition, initialState, options);
			_persistence = persistence;
		}

		/// <summary>True when a Persistence Host is bound (the Instance supplies the Persistence Results itself).</summary>
		public bool HasPersistenceHost => _persistence is not null;

		/// <summary>The Persistence Results waiting for the next frame's Input Capture (detached copies).</summary>
		public IReadOnlyList<JsonObject> PendingPersistenceResults
		{
			get
			{
				lock (_gate)
				{
					return _pendingResults.Select(result => (JsonObject)result.DeepClone()).ToArray();
				}
			}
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
			if (_persistence is null)
			{
				lock (_gate)
				{
					var result = RuntimeFrame.Execute(_loaded.Memory, _loaded.Plan, frameInput);
					_committed++;
					return result;
				}
			}
			if (frameInput is JsonObject given && given.ContainsKey("persistence"))
			{
				throw new ArgumentException("persistence is supplied by the Persistence Host bound to this Runtime Instance; a Frame Input does not carry it.", nameof(frameInput));
			}
			lock (_gate)
			{
				var input = frameInput;
				if (frameInput is JsonObject record)
				{
					var captured = (JsonObject)record.DeepClone();
					captured["persistence"] = new JsonArray(_pendingResults.Select(result => (JsonNode?)result.DeepClone()).ToArray());
					input = captured;
				}
				// A frame reject throws here: nothing is performed and the pending Results stay for the next frame.
				var frame = RuntimeFrame.Execute(_loaded.Memory, _loaded.Plan, input);
				_committed++;
				var outcome = _persistence.Perform(frame.Persistence) ?? throw new InvalidOperationException("The Persistence Host returned no outcome.");
				var results = outcome.Results.Select(result => (JsonObject)result.DeepClone()).ToArray();
				if (results.Length != frame.Persistence.Count)
				{
					throw new InvalidOperationException($"The Persistence Host returned {results.Length} Persistence Results for {frame.Persistence.Count} Requests.");
				}
				_pendingResults = results;
				return frame.WithPersistenceResults(results.Select(result => (JsonObject)result.DeepClone()).ToArray(), outcome.Diagnostics);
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

	/// <summary>
	/// The Persistence Results (<c>{ binding_uuid, operation, key, status, value? }</c>, one per Request in Request Order) and the
	/// Diagnostics of Requests the Host refused without a Storage Operation (e.g. a named Persistence Scope that is missing).
	/// </summary>
	public sealed class RuntimePersistenceOutcome
	{
		public RuntimePersistenceOutcome(IReadOnlyList<JsonObject> results, IReadOnlyList<JsonObject>? diagnostics = null)
		{
			Results = results ?? throw new ArgumentNullException(nameof(results));
			Diagnostics = diagnostics ?? Array.Empty<JsonObject>();
		}

		public IReadOnlyList<JsonObject> Results { get; }

		public IReadOnlyList<JsonObject> Diagnostics { get; }
	}

	/// <summary>
	/// The Persistence Host a Runtime Instance is bound to (31. Persistence Host). It performs the Persistence Requests of one
	/// committed frame in Request Order (one by one, never one transaction across Requests) against the Host's Storage and
	/// returns one Result per Request. It is called inside the Instance serialization. The Runtime Library defines only this
	/// contract; the Storage access is the Host's (e.g. the generated API's PostgreSQL Persistence Host).
	/// </summary>
	public interface IRuntimePersistenceHost
	{
		RuntimePersistenceOutcome Perform(IReadOnlyList<RuntimePersistenceRequest> requests);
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
