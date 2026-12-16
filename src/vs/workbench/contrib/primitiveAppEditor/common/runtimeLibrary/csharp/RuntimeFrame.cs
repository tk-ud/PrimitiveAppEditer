/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime Library, C#: the atomic frame (runtime.library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (22. Runtime Contract: Trigger / Source Resolve / Target Merge /
 *  Atomicity / Persistence, 22. Persistence Request, 22. Persistence Result Reflection)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.RuntimeLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.RuntimeLibrary
{
	// Frame Input { time, progress, input, events, persistence? }
	//   -> Trigger -> Source Resolve -> Function Execute (Execution Plan order) -> Target Merge -> Next State
	//   or frame reject (Runtime State unchanged, Persistence Requests discarded, no Frame Result)
	//
	// state sources read the Current State (the frame start); Function Outputs are the only values passed within a frame.
	// Save / Load issue a Persistence Request (Execution Plan order) and write nothing in their frame; the Host hands the
	// Persistence Results to a later frame, whose Target Merge overwrites each Save / Load binding's target at its
	// Execution Plan position. Nothing is committed unless the whole frame succeeds.

	/// <summary>A Persistence Request (22. Persistence Request) issued by a Save / Load binding.</summary>
	public sealed record RuntimePersistenceRequest(string BindingUuid, string Operation, string Key, bool HasData, JsonNode? Data)
	{
		/// <summary><c>{ binding_uuid, operation, key, data? }</c></summary>
		public JsonObject ToJson()
		{
			var result = new JsonObject { ["binding_uuid"] = BindingUuid, ["operation"] = Operation, ["key"] = Key };
			if (HasData)
			{
				result["data"] = RuntimeSupport.Detach(Data);
			}
			return result;
		}
	}

	/// <summary>The merged value written to one Target.</summary>
	public sealed record RuntimeTargetWrite(RuntimeAddress Address, JsonNode? Value)
	{
		/// <summary><c>{ table_uuid, row_uuid, column_uuid, value }</c></summary>
		public JsonObject ToJson() => new JsonObject
		{
			["table_uuid"] = Address.TableUuid,
			["row_uuid"] = Address.RowUuid,
			["column_uuid"] = Address.ColumnUuid,
			["value"] = RuntimeSupport.Detach(Value),
		};
	}

	/// <summary>Frame Result: executed (Execution Plan order), targets (written values), persistence (Requests), diagnostics.</summary>
	public sealed class RuntimeFrameResult
	{
		public RuntimeFrameResult(IReadOnlyList<string> executed, IReadOnlyList<RuntimeTargetWrite> targets, IReadOnlyList<RuntimePersistenceRequest> persistence, IReadOnlyList<JsonObject> diagnostics)
		{
			Executed = executed;
			Targets = targets;
			Persistence = persistence;
			Diagnostics = diagnostics;
		}

		/// <summary>The executed binding uuids in Execution Plan order.</summary>
		public IReadOnlyList<string> Executed { get; }

		public IReadOnlyList<RuntimeTargetWrite> Targets { get; }

		/// <summary>The Persistence Requests of this frame in Execution Plan order (the Persistence Host processes them).</summary>
		public IReadOnlyList<RuntimePersistenceRequest> Persistence { get; }

		/// <summary>
		/// Load results that left the target unchanged (failed / not_found), as received, followed by the bound Persistence Host's
		/// Diagnostics of Requests it refused without a Storage Operation.
		/// </summary>
		public IReadOnlyList<JsonObject> Diagnostics { get; }

		/// <summary>
		/// The Results the bound Persistence Host produced for <see cref="Persistence"/> (Request Order), handed to the next frame.
		/// Null when the Instance has no Persistence Host.
		/// </summary>
		public IReadOnlyList<JsonObject>? PersistenceResults { get; private set; }

		/// <summary>This Frame Result with the Persistence Host's Results and refusal Diagnostics.</summary>
		public RuntimeFrameResult WithPersistenceResults(IReadOnlyList<JsonObject> results, IReadOnlyList<JsonObject> diagnostics)
		{
			if (results is null || diagnostics is null)
			{
				throw new ArgumentNullException(results is null ? nameof(results) : nameof(diagnostics));
			}
			return new RuntimeFrameResult(Executed, Targets, Persistence, Diagnostics.Concat(diagnostics).ToArray()) { PersistenceResults = results };
		}

		/// <summary><c>{ executed, targets, persistence, persistenceResults?, diagnostics }</c> (detached).</summary>
		public JsonObject ToJson()
		{
			var result = new JsonObject
			{
				["executed"] = new JsonArray(Executed.Select(uuid => (JsonNode?)JsonValue.Create(uuid)).ToArray()),
				["targets"] = new JsonArray(Targets.Select(target => (JsonNode?)target.ToJson()).ToArray()),
				["persistence"] = new JsonArray(Persistence.Select(request => (JsonNode?)request.ToJson()).ToArray()),
			};
			if (PersistenceResults is not null)
			{
				result["persistenceResults"] = new JsonArray(PersistenceResults.Select(item => item.DeepClone()).ToArray());
			}
			result["diagnostics"] = new JsonArray(Diagnostics.Select(diagnostic => diagnostic.DeepClone()).ToArray());
			return result;
		}
	}

	/// <summary>
	/// Frame Input <c>{ time, progress, input?, events?, persistence? }</c> as typed values. <see cref="ToJson"/> gives the JSON
	/// form <see cref="RuntimeFrame.Execute"/> reads; a non-finite time / progress is kept as is and rejects the frame.
	/// </summary>
	public sealed class RuntimeFrameInput
	{
		public RuntimeFrameInput(double time, double progress, IReadOnlyDictionary<string, JsonNode?>? input = null, IReadOnlyList<JsonNode?>? events = null, IReadOnlyList<JsonNode?>? persistence = null)
		{
			Time = time;
			Progress = progress;
			Input = input;
			Events = events;
			PersistenceResults = persistence;
		}

		public double Time { get; }

		public double Progress { get; }

		public IReadOnlyDictionary<string, JsonNode?>? Input { get; }

		public IReadOnlyList<JsonNode?>? Events { get; }

		/// <summary>Persistence Results <c>{ binding_uuid, operation, key, status, value? }</c> handed over by the Persistence Host.</summary>
		public IReadOnlyList<JsonNode?>? PersistenceResults { get; }

		public JsonObject ToJson()
		{
			var result = new JsonObject
			{
				["time"] = double.IsFinite(Time) ? JsonValue.Create(Time) : null,
				["progress"] = double.IsFinite(Progress) ? JsonValue.Create(Progress) : null,
			};
			if (Input is not null)
			{
				var input = new JsonObject();
				foreach (var entry in Input)
				{
					input[entry.Key] = RuntimeSupport.Detach(entry.Value);
				}
				result["input"] = input;
			}
			if (Events is not null)
			{
				result["events"] = new JsonArray(Events.Select(RuntimeSupport.Detach).ToArray());
			}
			if (PersistenceResults is not null)
			{
				result["persistence"] = new JsonArray(PersistenceResults.Select(RuntimeSupport.Detach).ToArray());
			}
			return result;
		}
	}

	public static class RuntimeFrame
	{
		private sealed class Frame
		{
			public Frame(double time, double progress, List<KeyValuePair<string, JsonNode?>> input, List<JsonNode?> events)
			{
				Time = time;
				Progress = progress;
				Input = input;
				Events = events;
			}

			public double Time { get; }

			public double Progress { get; }

			public List<KeyValuePair<string, JsonNode?>> Input { get; }

			public List<JsonNode?> Events { get; }

			public bool HasInput(string key) => Input.Any(entry => entry.Key == key);
		}

		/// <summary>An event names itself either as text or by its <c>key</c> member; an event without a name matches no key.</summary>
		private static string? EventKeyOf(JsonNode? value)
		{
			if (RuntimeSupport.IsText(value))
			{
				return value!.GetValue<string>();
			}
			return value is JsonObject record && record.TryGetPropertyValue("key", out var key) ? RuntimeSupport.TextOrNull(key) : null;
		}

		private static List<string> ReferencedKeys(RuntimeBinding binding, string source)
			=> binding.Inputs.Values.Concat(binding.Parameters.Values).Where(argument => argument.Source == source && argument.Key is not null).Select(argument => argument.Key!).ToList();

		/// <summary>Trigger (execution.kind): tick every frame; input / event when the frame carries a named key (any, when none is named).</summary>
		private static bool IsTriggered(RuntimeBinding binding, Frame frame)
		{
			switch (binding.ExecutionKind)
			{
				case "tick":
					return true;
				case "event":
					{
						var keys = ReferencedKeys(binding, "event");
						return keys.Count == 0 ? frame.Events.Count > 0 : frame.Events.Any(item => EventKeyOf(item) is string key && keys.Contains(key));
					}
				default:
					{
						var keys = ReferencedKeys(binding, "input");
						return keys.Count == 0 ? frame.Input.Count > 0 : keys.Any(frame.HasInput);
					}
			}
		}

		/// <summary>Source Resolve of one argument; false when the value is absent (a state column without a value).</summary>
		private static bool ResolveArgument(RuntimeArgument argument, RuntimeHandle? handle, RuntimePlanStep step, Frame frame, Dictionary<string, JsonNode?> outputs, string where, out JsonNode? value)
		{
			switch (argument.Source)
			{
				case "constant":
					value = RuntimeSupport.Detach(argument.Value);
					return true;
				case "state":
					return handle!.TryGet(out value);
				case "input":
					{
						var key = argument.Key!;
						var index = frame.Input.FindIndex(entry => entry.Key == key);
						if (index < 0)
						{
							throw RuntimeSupport.FrameReject($"{where}: frame input has no value '{key}'", new[] { step.Binding.Uuid });
						}
						value = RuntimeSupport.Detach(frame.Input[index].Value);
						return true;
					}
				case "time":
					value = JsonValue.Create(frame.Time);
					return true;
				case "progress":
					value = JsonValue.Create(frame.Progress);
					return true;
				case "event":
					value = new JsonArray(frame.Events.Where(item => EventKeyOf(item) == argument.Key).Select(RuntimeSupport.Detach).ToArray());
					return true;
				default:
					{
						var producer = argument.FunctionBindingUuid!;
						if (!outputs.TryGetValue(producer, out var output))
						{
							throw RuntimeSupport.FrameReject($"{where}: function_output of binding '{producer}' is not available in this frame", new[] { step.Binding.Uuid });
						}
						value = RuntimeSupport.Detach(output);
						return true;
					}
			}
		}

		/// <summary>Persistence Result Reflection: Save ok -> true, failed -> false; Load ok -> value, failed / not_found -> target unchanged.</summary>
		private static (bool Write, JsonNode? Value) Reflect(RuntimePlanStep step, string operation, JsonObject result)
		{
			var self = new[] { step.Binding.Uuid };
			var where = $"persistence result of binding '{step.Binding.Uuid}'";
			var resultOperation = result.TryGetPropertyValue("operation", out var operationNode) ? RuntimeSupport.TextOrNull(operationNode) : null;
			if (resultOperation != operation)
			{
				throw RuntimeSupport.FrameReject($"{where}: operation '{resultOperation}' does not match the binding's {operation}", self);
			}
			if (!result.TryGetPropertyValue("key", out var key) || !RuntimeSupport.IsText(key))
			{
				throw RuntimeSupport.FrameReject($"{where}: key must be text", self);
			}
			var status = result.TryGetPropertyValue("status", out var statusNode) ? RuntimeSupport.TextOrNull(statusNode) : null;
			switch (status)
			{
				case "ok":
					{
						var hasValue = result.TryGetPropertyValue("value", out var value);
						if (operation == "load" && !hasValue)
						{
							throw RuntimeSupport.FrameReject($"{where}: a load ok result requires the value", self);
						}
						return (true, operation == "save" ? JsonValue.Create(true) : RuntimeSupport.Detach(value));
					}
				case "failed":
					return operation == "save" ? (true, JsonValue.Create(false)) : (false, null);
				case "not_found":
					if (operation == "save")
					{
						throw RuntimeSupport.FrameReject($"{where}: status not_found is not a save result", self);
					}
					return (false, null);
				default:
					throw RuntimeSupport.FrameReject($"{where}: status '{status}' is not one of ok | failed | not_found", self);
			}
		}

		private sealed class TargetBuffer
		{
			public TargetBuffer(string kind, bool basePresent, JsonNode? baseValue, RuntimeAddress address, RuntimeHandle handle)
			{
				Kind = kind;
				BasePresent = basePresent;
				Base = baseValue;
				Address = address;
				Handle = handle;
			}

			public string Kind { get; }

			public bool BasePresent { get; }

			public JsonNode? Base { get; }

			public RuntimeAddress Address { get; }

			public RuntimeHandle Handle { get; }

			public List<RuntimeMergeOutput> Outputs { get; } = new List<RuntimeMergeOutput>();
		}

		/// <summary>
		/// Executes one frame over <paramref name="memory"/>. Atomic: a frame reject (<see cref="RuntimeLibraryException"/> kind
		/// Frame) leaves the memory untouched; nothing is written before the whole frame succeeded.
		/// </summary>
		public static RuntimeFrameResult Execute(RuntimeMemory memory, IReadOnlyList<RuntimePlanStep> plan, JsonNode? frameInput)
		{
			if (!RuntimeSupport.TryCanonical(frameInput, out var canonicalInput) || canonicalInput is not JsonObject input
				|| !input.TryGetPropertyValue("time", out var timeNode) || !RuntimeSupport.IsFiniteNumber(timeNode)
				|| !input.TryGetPropertyValue("progress", out var progressNode) || !RuntimeSupport.IsFiniteNumber(progressNode))
			{
				throw RuntimeSupport.FrameReject("frame time and progress must be finite numbers");
			}
			var hasInput = input.TryGetPropertyValue("input", out var inputNode);
			if (hasInput && inputNode is not JsonObject)
			{
				throw RuntimeSupport.FrameReject("frame input must be an object keyed by input name");
			}
			var hasEvents = input.TryGetPropertyValue("events", out var eventsNode);
			if (hasEvents && eventsNode is not JsonArray)
			{
				throw RuntimeSupport.FrameReject("frame events must be a list");
			}
			var hasPersistence = input.TryGetPropertyValue("persistence", out var persistenceNode);
			if (hasPersistence && persistenceNode is not JsonArray)
			{
				throw RuntimeSupport.FrameReject("frame persistence must be a list");
			}
			// Input Capture: a detached snapshot (later changes by the Application belong to the next frame).
			var frame = new Frame(
				RuntimeSupport.NumberOf(timeNode),
				RuntimeSupport.NumberOf(progressNode),
				hasInput ? ((JsonObject)inputNode!).Select(entry => new KeyValuePair<string, JsonNode?>(entry.Key, RuntimeSupport.Detach(entry.Value))).ToList() : new List<KeyValuePair<string, JsonNode?>>(),
				hasEvents ? ((JsonArray)eventsNode!).Select(RuntimeSupport.Detach).ToList() : new List<JsonNode?>());
			var operations = new Dictionary<string, string>(StringComparer.Ordinal);
			foreach (var step in plan)
			{
				if (step.Persistence is not null)
				{
					operations[step.Binding.Uuid] = step.Persistence;
				}
			}
			var results = new Dictionary<string, JsonObject>(StringComparer.Ordinal);
			foreach (var item in hasPersistence ? (JsonArray)persistenceNode! : new JsonArray())
			{
				var uuid = item is JsonObject record && record.TryGetPropertyValue("binding_uuid", out var uuidNode) ? RuntimeSupport.TextOrNull(uuidNode) : null;
				if (uuid is null || !operations.ContainsKey(uuid))
				{
					throw RuntimeSupport.FrameReject($"persistence result for '{uuid ?? "undefined"}' does not name a Save / Load binding of the Execution Plan");
				}
				if (results.ContainsKey(uuid))
				{
					throw RuntimeSupport.FrameReject($"binding '{uuid}': more than one persistence result in one frame", new[] { uuid });
				}
				results[uuid] = (JsonObject)item!.DeepClone();
			}

			// Function Execute in Execution Plan order.
			var outputs = new Dictionary<string, JsonNode?>(StringComparer.Ordinal);
			var executed = new List<RuntimePlanStep>();
			var requests = new List<RuntimePersistenceRequest>();
			foreach (var step in plan)
			{
				if (!IsTriggered(step.Binding, frame))
				{
					continue;
				}
				var where = $"binding '{step.Binding.Uuid}'";
				var args = new List<KeyValuePair<string, JsonNode?>>();
				foreach (var argument in step.Binding.Inputs.Entries)
				{
					step.Inputs.TryGetValue(argument.Key, out var handle);
					if (ResolveArgument(argument.Value, handle, step, frame, outputs, $"{where} input '{argument.Key}'", out var value))
					{
						args.Add(new KeyValuePair<string, JsonNode?>(argument.Key, value));
					}
				}
				foreach (var argument in step.Binding.Parameters.Entries)
				{
					step.Parameters.TryGetValue(argument.Key, out var handle);
					if (ResolveArgument(argument.Value, handle, step, frame, outputs, $"{where} parameter '{argument.Key}'", out var value))
					{
						args.Add(new KeyValuePair<string, JsonNode?>(argument.Key, value));
					}
				}
				if (step.Persistence is not null)
				{
					JsonNode? request;
					try
					{
						request = step.Invoke(args);
					}
					catch (Exception error) when (error is not RuntimeLibraryException)
					{
						throw RuntimeSupport.FrameReject($"{where}: {error.Message}", new[] { step.Binding.Uuid });
					}
					if (request is not JsonObject record
						|| RuntimeSupport.TextOrNull(record.TryGetPropertyValue("operation", out var operation) ? operation : null) != step.Persistence
						|| !record.TryGetPropertyValue("key", out var key) || !RuntimeSupport.IsText(key))
					{
						throw RuntimeSupport.FrameReject($"{where}: {step.Persistence} did not issue a {step.Persistence} Persistence Request", new[] { step.Binding.Uuid });
					}
					var hasData = record.TryGetPropertyValue("data", out var data);
					requests.Add(new RuntimePersistenceRequest(step.Binding.Uuid, step.Persistence, key!.GetValue<string>(), hasData, RuntimeSupport.Detach(data)));
				}
				else
				{
					JsonNode? output;
					try
					{
						output = step.Invoke(args);
					}
					catch (Exception error) when (error is not RuntimeLibraryException)
					{
						// A primitive Evaluate failure rejects the frame; like the Editor Runtime it is not attributed to a binding.
						throw RuntimeSupport.FrameReject($"{where}: {error.Message}");
					}
					outputs[step.Binding.Uuid] = RuntimeSupport.Detach(output);
				}
				executed.Add(step);
			}

			// Target Merge contributions: this frame's Function Outputs and the reflected Persistence Results.
			var contributions = new Dictionary<string, JsonNode?>(outputs, StringComparer.Ordinal);
			var diagnostics = new List<JsonObject>();
			foreach (var step in plan)
			{
				if (!results.TryGetValue(step.Binding.Uuid, out var result))
				{
					continue;
				}
				var (write, value) = Reflect(step, step.Persistence!, result);
				if (write)
				{
					contributions[step.Binding.Uuid] = value;
				}
				else
				{
					diagnostics.Add((JsonObject)result.DeepClone());
				}
			}
			var contributing = plan.Where(step => contributions.ContainsKey(step.Binding.Uuid)).ToList();

			// Target Buffer: Base State = the Target value in the Current State, one value kind per Target.
			var targets = new List<KeyValuePair<string, TargetBuffer>>();
			foreach (var step in contributing)
			{
				var key = step.Binding.TargetAddress.Key;
				var kind = step.Definition.OutputKind;
				if (!RuntimeMerge.IsValueKind(kind))
				{
					throw RuntimeSupport.FrameReject($"binding '{step.Binding.Uuid}': output kind '{kind}' has no Merge Dispatch ({string.Join(" | ", RuntimeMerge.ValueKinds)})", new[] { step.Binding.Uuid });
				}
				var existing = targets.Where(entry => entry.Key == key).Select(entry => entry.Value).FirstOrDefault();
				if (existing is not null && existing.Kind != kind)
				{
					throw RuntimeSupport.FrameReject($"binding '{step.Binding.Uuid}': target {key}: bindings write different value kinds ('{existing.Kind}' and '{kind}')", new[] { step.Binding.Uuid });
				}
				if (existing is null)
				{
					// An all-overwrite Target does not depend on its Base State, so an unset one is not a failure.
					var overwriteOnly = contributing.All(other => other.Binding.TargetAddress.Key != key || other.Binding.MergeKind == "overwrite");
					var basePresent = step.Target.TryGet(out var baseValue);
					existing = !basePresent && overwriteOnly
						? new TargetBuffer(kind, true, RuntimeSupport.Detach(contributions[step.Binding.Uuid]), step.Binding.TargetAddress, step.Target)
						: new TargetBuffer(kind, basePresent, baseValue, step.Binding.TargetAddress, step.Target);
					targets.Add(new KeyValuePair<string, TargetBuffer>(key, existing));
				}
				existing.Outputs.Add(new RuntimeMergeOutput(step.Binding.MergeKind, RuntimeSupport.Detach(contributions[step.Binding.Uuid])));
			}
			// Merge Policy -> Next State, computed in full before any write.
			var merged = targets.Select(entry => (Target: entry.Value, Value: RuntimeMerge.MergeTarget(entry.Value.Kind, entry.Value.BasePresent, entry.Value.Base, entry.Value.Outputs, $"target {entry.Key}"))).ToList();

			// Commit: Next State.
			memory.Time = frame.Time;
			memory.Progress = frame.Progress;
			memory.Input = frame.Input.Select(entry => new KeyValuePair<string, JsonNode?>(entry.Key, RuntimeSupport.Detach(entry.Value))).ToList();
			memory.Events = frame.Events.Select(RuntimeSupport.Detach).ToList();
			foreach (var step in executed)
			{
				if (outputs.TryGetValue(step.Binding.Uuid, out var output))
				{
					memory.SetOutput(step.Binding.Uuid, RuntimeSupport.Detach(output));
				}
			}
			var written = new List<RuntimeTargetWrite>();
			foreach (var (target, value) in merged)
			{
				target.Handle.Set(value);
				written.Add(new RuntimeTargetWrite(target.Address, RuntimeSupport.Detach(value)));
			}
			return new RuntimeFrameResult(executed.Select(step => step.Binding.Uuid).ToArray(), written, requests, diagnostics);
		}
	}
}
