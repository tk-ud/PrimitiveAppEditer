/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - ASP.NET Core Host Library, C#: Persistence Scope Mode and endpoint validation (library.host-aspnetcore-csharp)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (4. Host Contract: Persistence Host)
 *  Boundary: App Editer.md (31. Persistence Host: Persistence Scope, Backend Persistence Host, Frontend Persistence Host endpoint)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using PrimitiveAppEditor.HostLibrary;
using PrimitiveAppEditor.PersistenceHost;
using PrimitiveAppEditor.RuntimeLibrary;
using PrimitiveAppEditor.Storage;

namespace PrimitiveApplication.Api
{
	/// <summary>
	/// Persistence Scope provider (31. Persistence Host: Persistence Scope). An Application Module that registers an implementation in
	/// ConfigureServices switches the Deploy to the named mode: the stored key becomes scope + "/" + the Binding's key. The scope (user
	/// id / Save Slot / tenant ...) is the Application's decision; Core never infers it from authentication data and never reads a
	/// scope from the request body or headers itself.
	/// </summary>
	public interface IPersistenceScopeProvider
	{
		/// <summary>
		/// The scope of this HTTP request (<c>[A-Za-z0-9_.-]{1,64}</c>), or null when there is none: the request is then refused
		/// (403, no Storage Operation) and never falls back to the application scope.
		/// </summary>
		string? GetScope(HttpContext context);
	}

	/// <summary>
	/// The Persistence integration of the API: the Persistence Host on the registered Storage, the Persistence Scope Mode of this
	/// Deploy (application unless an <see cref="IPersistenceScopeProvider"/> is registered) and the validation of the Frontend
	/// Persistence Host endpoint batch.
	/// </summary>
	public sealed class RuntimePersistence
	{
		private readonly PrimitiveHostDefinition _definition;

		public RuntimePersistence(PrimitiveHostDefinition definition, ISaveDataStorage storage, IServiceProviderIsService registered, ILogger<RuntimePersistence> logger)
		{
			_definition = definition;
			Host = new StoragePersistenceHost(storage, logger);
			Mode = registered.IsService(typeof(IPersistenceScopeProvider)) ? PersistenceScopeMode.Named : PersistenceScopeMode.Application;
		}

		/// <summary>The Persistence Host on the registered Storage Port.</summary>
		public StoragePersistenceHost Host { get; }

		/// <summary>The Persistence Scope Mode of this Deploy (one per Deploy).</summary>
		public PersistenceScopeMode Mode { get; }

		/// <summary>The startup log line of the Persistence Scope Mode.</summary>
		public string ModeNote => Mode == PersistenceScopeMode.Application
			? "Persistence Scope: application (shared) - every user and Runtime Instance shares the Save Data of a key."
			: "Persistence Scope: named - stored key = scope + '/' + key; the scope comes from the Application's IPersistenceScopeProvider.";

		/// <summary>The scope of an Instance created without one: application mode -> application; named mode -> none.</summary>
		public PersistenceScope DefaultScope => Mode == PersistenceScopeMode.Application ? PersistenceScope.Application : PersistenceScope.Named(null);

		/// <summary>The scope of an Instance created with the Application's <paramref name="scope"/> (named mode only).</summary>
		public PersistenceScope ScopeOf(string? scope)
		{
			if (Mode == PersistenceScopeMode.Application)
			{
				return scope is null ? PersistenceScope.Application
					: throw new ArgumentException("The Persistence Scope Mode is application (no IPersistenceScopeProvider is registered); an Instance has no named scope.", nameof(scope));
			}
			return PersistenceScope.Named(scope);
		}

		/// <summary>The scope of an HTTP request: application mode -> application; named mode -> the provider's decision only.</summary>
		public PersistenceScope ScopeOf(HttpContext context) => Mode == PersistenceScopeMode.Application
			? PersistenceScope.Application
			: PersistenceScope.Named(context.RequestServices.GetRequiredService<IPersistenceScopeProvider>().GetScope(context));

		private static string? Text(JsonNode? node) => RuntimeSupport.TextOrNull(node);

		/// <summary>
		/// Frontend Persistence Host endpoint batch check (400), done for the whole batch before any Storage Operation: the body is an
		/// object with a <c>requests</c> list; each Request names a Save / Load Binding whose contexts include frontend, its operation
		/// matches the Binding's executor, its key equals the Binding's parameters.key, a save carries data and a load carries none.
		/// Other members (e.g. a scope) are ignored: the scope comes from the provider only. Returns the error, or null with the
		/// Requests <c>{ binding_uuid, operation, key, data? }</c> in order.
		/// </summary>
		public string? ValidateFrontendRequests(JsonNode? body, out IReadOnlyList<JsonObject> requests)
		{
			requests = Array.Empty<JsonObject>();
			if (body is not JsonObject record)
			{
				return "The persistence request body must be a JSON object { requests: [{ binding_uuid, operation, key, data? }] }.";
			}
			if (!record.TryGetPropertyValue("requests", out var list) || list is not JsonArray items)
			{
				return "requests must be a list of Persistence Requests.";
			}
			var bindings = _definition.PersistenceBindings("frontend");
			var accepted = new List<JsonObject>(items.Count);
			for (var index = 0; index < items.Count; index++)
			{
				var where = $"requests[{index}]";
				if (items[index] is not JsonObject request)
				{
					return $"{where} must be an object {{ binding_uuid, operation, key, data? }}.";
				}
				if (Text(request["binding_uuid"]) is not { } uuid || !bindings.TryGetValue(uuid, out var binding))
				{
					return $"{where}: binding_uuid does not name a Save / Load Binding whose contexts include frontend.";
				}
				if (Text(request["operation"]) is not { } operation || operation != binding.Operation)
				{
					return $"{where}: operation must be '{binding.Operation}' for Binding '{uuid}'.";
				}
				if (Text(request["key"]) is not { } key || binding.Key is null || key != binding.Key)
				{
					return $"{where}: key must be the parameters.key of Binding '{uuid}'.";
				}
				var hasData = request.TryGetPropertyValue("data", out var data);
				if (operation == "save" && !hasData)
				{
					return $"{where}: a save carries data.";
				}
				if (operation == "load" && hasData)
				{
					return $"{where}: a load carries no data.";
				}
				var accept = new JsonObject { ["binding_uuid"] = uuid, ["operation"] = operation, ["key"] = key };
				if (hasData)
				{
					accept["data"] = data?.DeepClone();
				}
				accepted.Add(accept);
			}
			requests = accepted;
			return null;
		}
	}
}
