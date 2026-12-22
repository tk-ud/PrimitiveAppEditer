/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - ASP.NET Core Host Library, C#: registration, startup and endpoints (library.host-aspnetcore-csharp)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (4. Host Contract, 7. Registry, 8. Capability: at Host startup)
 *  Boundary: App Editer.md (31. Generated Function Runtime, 31. Persistence Host, 31. Application Code Integration)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using PrimitiveAppEditor.PrimitiveLibrary;
using PrimitiveAppEditor.RuntimeLibrary;
using PrimitiveAppEditor.Storage;
using PrimitiveApplication.Api;

namespace PrimitiveAppEditor.HostLibrary
{
	public sealed class PrimitiveHostOptions
	{
		/// <param name="primitives">Executor Resolve: executor -> <c>EvaluateArguments</c> of the integrated Primitive Library.</param>
		public PrimitiveHostOptions(IReadOnlyDictionary<string, Func<PrimitiveArguments, PrimitiveKindBindings, JsonNode?>> primitives)
			=> Primitives = primitives ?? throw new ArgumentNullException(nameof(primitives));

		public IReadOnlyDictionary<string, Func<PrimitiveArguments, PrimitiveKindBindings, JsonNode?>> Primitives { get; }

		/// <summary>The Application Definition file (default: beside the executable).</summary>
		public string DefinitionPath { get; init; } = Path.Combine(AppContext.BaseDirectory, PrimitiveHostDefinition.FileName);

		/// <summary>How often a failed Initial State read is tried in all while the Storage starts.</summary>
		public int InitialReadAttempts { get; init; } = 15;

		public TimeSpan InitialReadDelay { get; init; } = TimeSpan.FromSeconds(1);
	}

	/// <summary>The Host did not start: a Load reject, or no Storage that provides what the Host requires.</summary>
	public sealed class PrimitiveHostStartupException : Exception
	{
		public PrimitiveHostStartupException(string message, Exception? inner = null) : base($"{PrimitiveHost.LibraryId}: {message}", inner)
		{
		}
	}

	/// <summary>
	/// <code>
	/// builder.Services.AddPrimitiveAspNetCoreHost(new PrimitiveHostOptions(primitives));
	/// builder.Services.Add...Storage();        // one Storage Library
	/// var app = builder.Build();
	/// await app.LoadPrimitiveHostAsync();      // throws: nothing is served
	/// app.UseAuthentication(); app.UseAuthorization();
	/// app.MapPrimitiveHost();                  // refused before a successful Load
	/// </code>
	/// </summary>
	public static class PrimitiveHost
	{
		public const string LibraryId = "host-aspnetcore-csharp";

		/// <summary>The Storage capabilities this Host needs (requires_storage of the Host Library Registry).</summary>
		public static IReadOnlyList<string> RequiredStorage { get; } = Array.AsReadOnly(new[] { StorageCapabilities.SaveDataSaveLoad, StorageCapabilities.StateInitialRead });

		private sealed class Startup
		{
			public volatile bool Loaded;
		}

		/// <summary>Registers the Host. The Storage Library, authentication / authorization and an <see cref="IPersistenceScopeProvider"/> are registered by their owners.</summary>
		public static IServiceCollection AddPrimitiveAspNetCoreHost(this IServiceCollection services, PrimitiveHostOptions options)
		{
			if (services is null || options is null)
			{
				throw new ArgumentNullException(services is null ? nameof(services) : nameof(options));
			}
			services.AddSingleton(options);
			services.AddSingleton(_ => PrimitiveHostDefinition.Load(options.DefinitionPath));
			services.AddSingleton<RuntimePersistence>();
			services.AddSingleton<BackendRuntimeHost>();
			services.AddSingleton<Startup>();
			return services;
		}

		/// <summary>
		/// Verifies the registered Storage and Loads the default Runtime Instance when a Binding runs in the backend. Call it before the
		/// application is started. Any failure throws, and <see cref="MapPrimitiveHost"/> then publishes nothing.
		/// </summary>
		public static async Task LoadPrimitiveHostAsync(this IHost host, CancellationToken cancellation = default)
		{
			if (host is null)
			{
				throw new ArgumentNullException(nameof(host));
			}
			var services = host.Services;
			VerifyStorage(services);
			try
			{
				var definition = services.GetRequiredService<PrimitiveHostDefinition>();
				var persistence = services.GetRequiredService<RuntimePersistence>();
				if (definition.PersistenceBindings("frontend").Count > 0 || definition.PersistenceBindings("backend").Count > 0)
				{
					services.GetRequiredService<ILogger<RuntimePersistence>>().LogInformation("{ModeNote}", persistence.ModeNote);
				}
				if (definition.RunsIn("backend"))
				{
					await services.GetRequiredService<BackendRuntimeHost>().LoadAsync(cancellation).ConfigureAwait(false);
				}
			}
			catch (RuntimeLibraryException reject)
			{
				throw new PrimitiveHostStartupException($"Load rejected [bindings: {string.Join(", ", reject.Bindings)}]: {reject.Message}", reject);
			}
			services.GetRequiredService<Startup>().Loaded = true;
		}

		/// <summary>Exactly one Storage is registered, with every part of the Port and every required capability. Nothing is substituted.</summary>
		private static void VerifyStorage(IServiceProvider services)
		{
			var descriptors = services.GetServices<StorageDescriptor>().ToArray();
			var missing = new[]
			{
				(Name: nameof(ISaveDataStorage), Registered: services.GetService<ISaveDataStorage>() is not null),
				(Name: nameof(IStateReader), Registered: services.GetService<IStateReader>() is not null),
				(Name: nameof(StorageDescriptor), Registered: descriptors.Length > 0),
			}.Where(part => !part.Registered).Select(part => part.Name).ToArray();
			if (missing.Length > 0)
			{
				throw new PrimitiveHostStartupException($"host capability unavailable: context backend has no Storage Port registration of {string.Join(", ", missing)}");
			}
			if (descriptors.Length > 1)
			{
				throw new PrimitiveHostStartupException($"more than one Storage is registered: {string.Join(", ", descriptors.Select(descriptor => descriptor.Storage))}");
			}
			var unavailable = RequiredStorage.Except(descriptors[0].Capabilities, StringComparer.Ordinal).ToArray();
			if (unavailable.Length > 0)
			{
				throw new PrimitiveHostStartupException($"host capability unavailable: context backend, capability {string.Join(", ", unavailable)}, storage {descriptors[0].Storage}");
			}
		}

		/// <summary>
		/// Maps the endpoints the Application Definition needs: frame and state for a backend Binding, persistence for a frontend Save /
		/// Load Binding. They carry no authorization metadata, so the Application policy decides who may call them.
		/// </summary>
		public static IEndpointRouteBuilder MapPrimitiveHost(this IEndpointRouteBuilder endpoints)
		{
			if (endpoints is null)
			{
				throw new ArgumentNullException(nameof(endpoints));
			}
			if (endpoints.ServiceProvider.GetService<Startup>()?.Loaded != true)
			{
				throw new PrimitiveHostStartupException("the endpoints are not published before LoadPrimitiveHostAsync has succeeded");
			}
			var definition = endpoints.ServiceProvider.GetRequiredService<PrimitiveHostDefinition>();
			if (definition.RunsIn("backend"))
			{
				// One frame of the default Runtime Instance per request (time is given by the Host).
				endpoints.MapPost("/api/runtime/frame", async (HttpRequest request, BackendRuntimeHost runtime, CancellationToken cancellation) =>
				{
					JsonNode? body;
					try
					{
						body = await JsonNode.ParseAsync(request.Body, cancellationToken: cancellation);
					}
					catch (JsonException e)
					{
						return Results.Problem(statusCode: StatusCodes.Status400BadRequest, title: "Invalid frame request body.", detail: e.Message);
					}
					if (BackendRuntimeHost.ValidateFrameRequest(body) is { } invalid)
					{
						return Results.Problem(statusCode: StatusCodes.Status400BadRequest, title: "Invalid frame request body.", detail: invalid);
					}
					try
					{
						return Results.Text((await runtime.ExecuteFrameAsync(body!.AsObject())).ToJson().ToJsonString(), "application/json");
					}
					catch (RuntimeLibraryException e) when (e.Kind == RuntimeRejectKind.Frame)
					{
						return Results.Problem(statusCode: StatusCodes.Status422UnprocessableEntity, title: "Frame rejected.", detail: e.Message,
							extensions: new Dictionary<string, object?> { ["bindings"] = e.Bindings });
					}
				});

				// The Runtime State of the default Instance.
				endpoints.MapGet("/api/runtime/state", async (BackendRuntimeHost runtime) => Results.Text((await runtime.ReadStateAsync()).ToJsonString(), "application/json"));
			}
			if (definition.PersistenceBindings("frontend").Count > 0)
			{
				// The whole batch is validated and the scope resolved before the first Storage operation.
				endpoints.MapPost("/api/runtime/persistence", async (HttpContext context, RuntimePersistence persistence, CancellationToken cancellation) =>
				{
					JsonNode? body;
					try
					{
						body = await JsonNode.ParseAsync(context.Request.Body, cancellationToken: cancellation);
					}
					catch (JsonException e)
					{
						return Results.Problem(statusCode: StatusCodes.Status400BadRequest, title: "Invalid persistence request body.", detail: e.Message);
					}
					if (persistence.ValidateFrontendRequests(body, out var requests) is { } invalid)
					{
						return Results.Problem(statusCode: StatusCodes.Status400BadRequest, title: "Invalid persistence request body.", detail: invalid);
					}
					var scope = persistence.ScopeOf(context);
					if (!scope.IsResolved)
					{
						return Results.Problem(statusCode: StatusCodes.Status403Forbidden, title: "Persistence Scope is not available.",
							detail: "The Application's IPersistenceScopeProvider gave no valid scope for this request; no Storage Operation was performed.");
					}
					var outcome = await persistence.Host.PerformAsync(requests, scope);
					return Results.Text(new JsonObject { ["results"] = new JsonArray(outcome.Results.Select(result => (JsonNode?)result).ToArray()) }.ToJsonString(), "application/json");
				});
			}
			return endpoints;
		}
	}
}
