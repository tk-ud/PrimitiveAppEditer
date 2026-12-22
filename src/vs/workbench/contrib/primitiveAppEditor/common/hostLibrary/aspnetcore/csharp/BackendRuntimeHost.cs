/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - ASP.NET Core Host Library, C#: Backend Runtime Host (library.host-aspnetcore-csharp)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (4. Host Contract: Load, Frame, Lifecycle)
 *  Boundary: App Editer.md (22. Runtime Contract, 31. Generated Function Runtime: Backend Runtime Host, 31. Persistence Host: Backend Persistence Host)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using PrimitiveAppEditor.HostLibrary;
using PrimitiveAppEditor.PersistenceHost;
using PrimitiveAppEditor.RuntimeLibrary;
using PrimitiveAppEditor.Storage;

namespace PrimitiveApplication.Api
{
	/// <summary>
	/// Backend Runtime Host: the Runtime Library builds the backend Plan from application.definition.json, and the Initial State is read
	/// through the Storage Port from the rows the Plan addresses. The default Runtime Instance is Loaded at startup, before any endpoint
	/// is served. Runtime State is process memory only and is never written back to the Storage; a restart Loads the Initial State again.
	/// There is no resident frame loop or timer: each frame request runs exactly one frame. Application Modules may inject this Host and
	/// create additional Instances (<see cref="CreateInstanceAsync(CancellationToken)"/>), whose scope and lifetime are the Application's.
	/// Concurrent frames of such an Instance block their threads until their turn, so the Application gives it one frame at a time.
	///
	/// When the backend Context has a Save / Load Binding, every Instance is bound to the Persistence Host: the Requests of a committed
	/// frame are performed after it, inside the Instance serialization, and their Results reach the Instance's next frame.
	/// </summary>
	public sealed class BackendRuntimeHost
	{
		private const string Context = "backend";

		private readonly PrimitiveHostDefinition _definition;
		private readonly IStateReader _state;
		private readonly RuntimePersistence _persistence;
		private readonly PrimitiveHostOptions _options;
		private readonly IReadOnlyDictionary<string, RuntimePrimitive> _primitives;
		private readonly bool _performsPersistence;
		/// <summary>
		/// The turn of a frame or a State read. The Storage completes on thread pool threads while a frame waits for it, so callers must
		/// not wait for their turn by blocking such threads (a lock would): enough of them would keep a save from completing in time.
		/// </summary>
		private readonly SemaphoreSlim _turn = new SemaphoreSlim(1, 1);
		private readonly Stopwatch _clock = new Stopwatch();
		private RuntimeInstance? _instance;

		public BackendRuntimeHost(PrimitiveHostDefinition definition, IStateReader state, RuntimePersistence persistence, PrimitiveHostOptions options)
		{
			_definition = definition;
			_state = state;
			_persistence = persistence;
			_options = options;
			_primitives = RuntimePrimitives.Create(options.Primitives);
			_performsPersistence = definition.PersistenceBindings(Context).Count > 0;
		}

		/// <summary>The default Runtime Instance (Loaded at startup).</summary>
		public RuntimeInstance Instance => _instance ?? throw new InvalidOperationException("The backend Runtime is not Loaded.");

		/// <summary>The backend Runtime Definition read from application.definition.json.</summary>
		public JsonObject RuntimeDefinition() => RuntimeApplicationDefinition.DefinitionOf(_definition.Document(), Context);

		/// <summary>The Initial State: every row the backend Plan addresses, read once from the Storage. A missing row or a failed read is a Load reject.</summary>
		public Task<JsonObject> ReadInitialStateAsync(JsonObject runtimeDefinition, CancellationToken cancellation) => ReadInitialStateAsync(runtimeDefinition, 1, cancellation);

		private async Task<JsonObject> ReadInitialStateAsync(JsonObject runtimeDefinition, int attempts, CancellationToken cancellation)
		{
			var rows = new List<(RuntimeInitialStateRow Row, JsonObject Table, IReadOnlyList<(string Name, StateAddress Address)> Columns)>();
			var tables = (runtimeDefinition["tables"] as JsonArray ?? new JsonArray()).OfType<JsonObject>().ToArray();
			foreach (var row in RuntimeApplicationDefinition.InitialStateRowsOf(runtimeDefinition, Context))
			{
				var table = tables.FirstOrDefault(candidate => string.Equals(RuntimeSupport.TextOrNull(candidate["uuid"]), row.TableUuid, StringComparison.OrdinalIgnoreCase))
					?? throw RuntimeSupport.LoadReject($"table '{row.TableUuid}' of row '{row.RowUuid}' is not in the Application Definition", row.Bindings);
				var columns = (table["columns"] as JsonArray ?? new JsonArray()).OfType<JsonObject>()
					.Select(column => (Name: RuntimeSupport.TextOrNull(column["name"]), Uuid: RuntimeSupport.TextOrNull(column["uuid"])))
					.Where(column => column.Name is not null && column.Uuid is not null)
					.Select(column => (column.Name!, new StateAddress(row.TableUuid, row.RowUuid, column.Uuid!.ToLowerInvariant())))
					.ToArray();
				rows.Add((row, table, columns));
			}
			var addresses = rows.SelectMany(entry => entry.Columns).Select(column => column.Address).ToArray();
			var read = await _state.ReadAsync(addresses, cancellation).ConfigureAwait(false);
			for (var attempt = 1; read.Status == SaveDataStatus.Failed && attempt < attempts; attempt++)
			{
				await Task.Delay(_options.InitialReadDelay, cancellation).ConfigureAwait(false);
				read = await _state.ReadAsync(addresses, cancellation).ConfigureAwait(false);
			}
			if (read.Status == SaveDataStatus.NotFound)
			{
				var (row, table, _) = rows.First(entry => entry.Columns.Any(column => read.Missing.Contains(column.Address)));
				throw RuntimeSupport.LoadReject($"Initial State row '{row.RowUuid}' of table '{RuntimeSupport.TextOrNull(table["name"])}' does not exist", row.Bindings);
			}
			if (read.Status != SaveDataStatus.Ok)
			{
				throw RuntimeSupport.LoadReject($"the Initial State cannot be read: {read.Diagnostics}");
			}
			return new JsonObject
			{
				["entities"] = new JsonArray(rows.Select(entry => (JsonNode)RuntimeApplicationDefinition.EntityOf(
					entry.Table, entry.Row.RowUuid, entry.Columns.ToDictionary(column => column.Name, column => read.Values[column.Address]))).ToArray()),
			};
		}

		/// <summary>
		/// Loads a new Runtime Instance from the Definition and the current Initial State, bound to the Persistence Host under the default
		/// Persistence Scope (application mode: the application scope; named mode: no scope, so its Save / Load are failed + diagnostics).
		/// Throws a Load reject.
		/// </summary>
		public Task<RuntimeInstance> CreateInstanceAsync(CancellationToken cancellation) => LoadInstanceAsync(_persistence.DefaultScope, cancellation);

		/// <summary>
		/// Loads a new Runtime Instance whose Save / Load use the Application's Persistence Scope <paramref name="persistenceScope"/>
		/// (named mode, e.g. one Instance per user / Save Slot: stored key = scope + "/" + key). A missing / invalid scope makes its
		/// Save / Load failed + diagnostics (never the application scope). In application mode a scope is refused (ArgumentException).
		/// </summary>
		public Task<RuntimeInstance> CreateInstanceAsync(string? persistenceScope, CancellationToken cancellation) => LoadInstanceAsync(_persistence.ScopeOf(persistenceScope), cancellation);

		private async Task<RuntimeInstance> LoadInstanceAsync(PersistenceScope scope, CancellationToken cancellation)
		{
			var runtimeDefinition = RuntimeDefinition();
			// The Storage may still be starting. Only this read is repeated, for a bounded time; it has no side effect.
			var initialState = await ReadInitialStateAsync(runtimeDefinition, _options.InitialReadAttempts, cancellation).ConfigureAwait(false);
			return new RuntimeInstance(runtimeDefinition, initialState, new RuntimeLoadOptions(_primitives, Context),
				_performsPersistence ? new InstancePersistenceHost(_persistence.Host, scope) : null);
		}

		/// <summary>Loads the default Instance (startup, before any endpoint is served). Throws a Load reject.</summary>
		public async Task LoadAsync(CancellationToken cancellation)
		{
			var instance = await CreateInstanceAsync(cancellation).ConfigureAwait(false);
			await _turn.WaitAsync(cancellation).ConfigureAwait(false);
			try
			{
				_instance = instance;
				_clock.Restart();
			}
			finally
			{
				_turn.Release();
			}
		}

		/// <summary>
		/// One frame of the default Instance from a frame request body <c>{ progress?, input?, events? }</c>: time is the Host's monotonic
		/// seconds since the Instance Load (never given by the request), absent members are progress 0 / no input / no events. Frames run
		/// serialized. Throws the frame reject (Runtime State unchanged).
		/// </summary>
		public async Task<RuntimeFrameResult> ExecuteFrameAsync(JsonObject request)
		{
			await _turn.WaitAsync().ConfigureAwait(false);
			try
			{
				var frame = new JsonObject
				{
					["time"] = _clock.Elapsed.TotalSeconds,
					["progress"] = request.TryGetPropertyValue("progress", out var progress) ? progress?.DeepClone() : 0,
					["input"] = request.TryGetPropertyValue("input", out var input) ? input?.DeepClone() : new JsonObject(),
					["events"] = request.TryGetPropertyValue("events", out var events) ? events?.DeepClone() : new JsonArray(),
				};
				return Instance.ExecuteFrame(frame);
			}
			finally
			{
				_turn.Release();
			}
		}

		/// <summary><see cref="ExecuteFrameAsync"/> for a caller that cannot await.</summary>
		public RuntimeFrameResult ExecuteFrame(JsonObject request) => ExecuteFrameAsync(request).GetAwaiter().GetResult();

		/// <summary>The Runtime State of the default Instance between two frames.</summary>
		public async Task<JsonObject> ReadStateAsync()
		{
			await _turn.WaitAsync().ConfigureAwait(false);
			try
			{
				return Instance.State;
			}
			finally
			{
				_turn.Release();
			}
		}

		/// <summary>
		/// Frame request body check (400): a JSON object whose members are only progress / input / events, with input an object and
		/// events a list. time is given by the Host and persistence by the Persistence Host, so a body carrying either is invalid. A
		/// progress that is not a finite number is left to the Runtime (frame reject, 22. Source Resolve).
		/// </summary>
		public static string? ValidateFrameRequest(JsonNode? body)
		{
			if (body is not JsonObject request)
			{
				return "The frame request body must be a JSON object { progress?, input?, events? }.";
			}
			foreach (var member in request)
			{
				switch (member.Key)
				{
					case "progress":
						break;
					case "input" when member.Value is not JsonObject:
						return "input must be an object keyed by input name.";
					case "events" when member.Value is not JsonArray:
						return "events must be a list.";
					case "input":
					case "events":
						break;
					case "time":
						return "time is given by the Runtime Host (seconds since the Runtime Instance Load); a request does not specify it.";
					case "persistence":
						return "persistence is supplied by the Persistence Host; a request does not carry it.";
					default:
						return $"Unknown member '{member.Key}' (a frame request has progress / input / events only).";
				}
			}
			return null;
		}
	}
}
