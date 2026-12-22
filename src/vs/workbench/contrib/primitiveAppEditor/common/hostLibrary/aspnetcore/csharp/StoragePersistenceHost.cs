/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - ASP.NET Core Host Library, C#: Persistence Host on the Storage Port (library.host-aspnetcore-csharp)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (4. Host Contract: Persistence Host, 8. Capability: at run time)
 *  Boundary: App Editer.md (22. Persistence Request, 31. Persistence Host: Storage Operation, Request Order)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.Logging;
using PrimitiveAppEditor.RuntimeLibrary;
using PrimitiveAppEditor.Storage;

namespace PrimitiveAppEditor.PersistenceHost
{
	/// <summary>
	/// Performs Persistence Requests in Request Order through the Storage Port, one Storage operation per Request and never a second
	/// one: a failed save is not repeated. The Host builds the stored key of the Persistence Scope; the Storage only sees that key.
	/// </summary>
	public sealed class StoragePersistenceHost
	{
		private readonly ISaveDataStorage _storage;
		private readonly ILogger _logger;

		public StoragePersistenceHost(ISaveDataStorage storage, ILogger logger)
		{
			_storage = storage ?? throw new ArgumentNullException(nameof(storage));
			_logger = logger ?? throw new ArgumentNullException(nameof(logger));
		}

		/// <summary>
		/// One Result per Request <c>{ binding_uuid, operation, key, data? }</c>. A Request that reaches no Storage operation, or whose
		/// operation the Storage does not provide, is failed with a Diagnostic; a failure the Storage reports is failed and its reason
		/// is logged. A batch that has started is not cancelled, because the outcome of a save would then be unknown.
		/// </summary>
		public async Task<PersistenceHostOutcome> PerformAsync(IReadOnlyList<JsonObject> requests, PersistenceScope scope)
		{
			if (requests is null || scope is null)
			{
				throw new ArgumentNullException(requests is null ? nameof(requests) : nameof(scope));
			}
			var results = new List<JsonObject>(requests.Count);
			var diagnostics = new List<JsonObject>();
			foreach (var request in requests)
			{
				var bindingUuid = Text(request, "binding_uuid");
				var operation = Text(request, "operation");
				var key = Text(request, "key");
				var result = new JsonObject { ["binding_uuid"] = bindingUuid, ["operation"] = operation, ["key"] = key, ["status"] = "failed" };
				results.Add(result);
				void Refuse(string message)
					=> diagnostics.Add(new JsonObject { ["binding_uuid"] = bindingUuid, ["operation"] = operation, ["key"] = key, ["status"] = "failed", ["message"] = message });

				if (key is null)
				{
					Refuse("Persistence Request without a text key; no Storage Operation was performed");
					continue;
				}
				if (scope.StoredKey(key) is not { } storedKey)
				{
					Refuse($"Persistence Scope: named mode has no valid scope for '{key}'; the {operation} was refused without a Storage Operation");
					continue;
				}
				var hasData = request.TryGetPropertyValue("data", out var data);
				if (operation == "save" && !hasData)
				{
					// The Port has no save without data: its null is the JSON value null.
					Refuse($"The save of '{key}' carries no data; no Storage Operation was performed");
					continue;
				}
				if (operation is not ("save" or "load"))
				{
					Refuse("Persistence Request whose operation is not save or load; no Storage Operation was performed");
					continue;
				}
				SaveDataResult outcome;
				try
				{
					outcome = operation == "save"
						? await _storage.SaveAsync(storedKey, data, CancellationToken.None).ConfigureAwait(false)
						: await _storage.LoadAsync(storedKey, CancellationToken.None).ConfigureAwait(false);
				}
				catch (Exception error)
				{
					// The Port returns failures. The message of an exception can carry connection information, so only its type is named.
					Refuse($"The Storage did not provide the {operation}: {error.GetType().Name}");
					continue;
				}
				if (outcome.Status == SaveDataStatus.Ok)
				{
					result["status"] = "ok";
					if (operation == "load")
					{
						result["value"] = outcome.Value?.DeepClone();
					}
				}
				else if (outcome.Status == SaveDataStatus.NotFound && operation == "load")
				{
					result["status"] = "not_found";
				}
				else
				{
					_logger.LogWarning("Persistence Request of Binding {Binding}: {Diagnostics}", bindingUuid, outcome.Diagnostics);
				}
			}
			return new PersistenceHostOutcome(results, diagnostics);
		}

		private static string? Text(JsonObject request, string name)
			=> request.TryGetPropertyValue(name, out var value) && value is JsonValue text && text.TryGetValue<string>(out var result) ? result : null;
	}

	/// <summary>The Persistence Host of one Runtime Instance: the Requests of a committed frame under the Instance's Persistence Scope.</summary>
	internal sealed class InstancePersistenceHost : IRuntimePersistenceHost
	{
		private readonly StoragePersistenceHost _host;
		private readonly PersistenceScope _scope;

		public InstancePersistenceHost(StoragePersistenceHost host, PersistenceScope scope)
		{
			_host = host;
			_scope = scope;
		}

		/// <summary>Blocks until the Storage has answered: the Instance performs the Requests inside the serialization of its frames.</summary>
		public RuntimePersistenceOutcome Perform(IReadOnlyList<RuntimePersistenceRequest> requests)
		{
			var batch = new List<JsonObject>(requests.Count);
			foreach (var request in requests)
			{
				batch.Add(request.ToJson());
			}
			var outcome = _host.PerformAsync(batch, _scope).GetAwaiter().GetResult();
			return new RuntimePersistenceOutcome(outcome.Results, outcome.Diagnostics);
		}
	}
}
