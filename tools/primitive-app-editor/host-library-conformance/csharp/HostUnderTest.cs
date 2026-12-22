/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Host Conformance, the Host with one Storage adapter (library.host-aspnetcore-csharp)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (4. Host Contract, 10. swapping only the Port registration)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Reflection;
using System.Text;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using PrimitiveAppEditor.HostLibrary;
using PrimitiveAppEditor.PersistenceHostConformance;
using PrimitiveAppEditor.PrimitiveLibrary;
using PrimitiveAppEditor.RuntimeLibrary;
using PrimitiveAppEditor.Storage;
using PrimitiveAppEditor.Storage.PostgreSql;
using PrimitiveAppEditor.StorageConformance;
using PrimitiveApplication.Api;

namespace PrimitiveAppEditor.HostConformance
{
	/// <summary>A seeded Storage. <see cref="Register"/> is the only thing that differs between the adapters.</summary>
	public sealed class SeededStorage : IAsyncDisposable
	{
		private readonly Func<ValueTask> _dispose;

		private SeededStorage(Action<IServiceCollection> register, Func<Task<StorageState>> read, Func<ValueTask> dispose)
		{
			Register = register;
			ReadAsync = read;
			_dispose = dispose;
		}

		public Action<IServiceCollection> Register { get; }

		public Func<Task<StorageState>> ReadAsync { get; }

		/// <param name="initial"><c>{ savedata, current, tables }</c> of the vectors.</param>
		public static async Task<SeededStorage> CreateAsync(string adapter, PostgresCluster cluster, JsonObject initial)
		{
			var entry = new JsonObject { ["initial"] = initial.DeepClone() };
			if (adapter == "in-memory")
			{
				var storage = new InMemoryStorage();
				storage.Seed(StorageVectors.InitialOf(entry));
				return new SeededStorage(services => Add(services, storage, InMemoryStorage.Descriptor), () => Task.FromResult(storage.Snapshot()), () => ValueTask.CompletedTask);
			}
			var database = await PostgreSqlDatabase.CreateAsync(cluster, entry);
			return new SeededStorage(services =>
			{
				services.AddSingleton(_ => database.CreateStorage());
				services.AddSingleton<ISaveDataStorage>(provider => provider.GetRequiredService<PostgreSqlStorage>());
				services.AddSingleton<IStateReader>(provider => provider.GetRequiredService<PostgreSqlStorage>());
				services.AddSingleton(PostgreSqlStorage.Descriptor);
			}, database.SnapshotAsync, database.DisposeAsync);
		}

		private static void Add<T>(IServiceCollection services, T storage, StorageDescriptor descriptor) where T : class, ISaveDataStorage, IStateReader
		{
			services.AddSingleton<ISaveDataStorage>(storage);
			services.AddSingleton<IStateReader>(storage);
			services.AddSingleton(descriptor);
		}

		public ValueTask DisposeAsync() => _dispose();
	}

	/// <summary>The Application's decision in the tests: the scope is the query parameter user.</summary>
	public sealed class QueryScope : IPersistenceScopeProvider
	{
		public string? GetScope(HttpContext context) => context.Request.Query["user"].FirstOrDefault();
	}

	/// <summary>The Host started on a loopback port, as an Application starts it.</summary>
	public sealed class HostUnderTest : IAsyncDisposable
	{
		public static readonly string ContribDirectory = typeof(HostUnderTest).Assembly.GetCustomAttributes<AssemblyMetadataAttribute>()
			.Single(attribute => attribute.Key == "ContribDirectory").Value!;

		private readonly WebApplication _application;
		private readonly HttpClient _client;

		private HostUnderTest(WebApplication application, HttpClient client)
		{
			_application = application;
			_client = client;
		}

		public string Address => _application.Urls.Single();

		public IServiceProvider Services => _application.Services;

		public IReadOnlyCollection<string> Routes => ((IEndpointRouteBuilder)_application).DataSources.SelectMany(source => source.Endpoints).OfType<RouteEndpoint>()
			.Select(endpoint => endpoint.RoutePattern.RawText!).OrderBy(route => route, StringComparer.Ordinal).ToArray();

		public static IReadOnlyDictionary<string, Func<PrimitiveArguments, PrimitiveKindBindings, JsonNode?>> Primitives { get; } =
			new Dictionary<string, Func<PrimitiveArguments, PrimitiveKindBindings, JsonNode?>>(StringComparer.Ordinal)
			{
				["Save"] = Save.EvaluateArguments,
				["Load"] = Load.EvaluateArguments,
				["Set"] = Set.EvaluateArguments,
				["Linear"] = Linear.EvaluateArguments,
			};

		/// <summary>The application before its Load. Every call writes the Definition to its own file.</summary>
		public static WebApplication Build(JsonObject definition, Action<IServiceCollection> register, ILoggerProvider? log = null, string? connection = null)
		{
			var path = Path.Combine(Path.GetTempPath(), $"pae-host-{Guid.NewGuid():N}.json");
			File.WriteAllText(path, definition.ToJsonString());
			var builder = WebApplication.CreateBuilder();
			builder.WebHost.UseUrls("http://127.0.0.1:0");
			builder.Configuration["ConnectionStrings:Application"] = connection;
			builder.Logging.ClearProviders();
			if (log is not null)
			{
				builder.Logging.AddProvider(log);
			}
			builder.Services.AddAuthentication();
			builder.Services.AddAuthorization();
			builder.Services.AddPrimitiveAspNetCoreHost(new PrimitiveHostOptions(Primitives) { DefinitionPath = path, InitialReadAttempts = 3, InitialReadDelay = TimeSpan.FromMilliseconds(1) });
			register(builder.Services);
			var application = builder.Build();
			application.Lifetime.ApplicationStopped.Register(() => File.Delete(path));
			return application;
		}

		public static async Task<HostUnderTest> StartAsync(JsonObject definition, Action<IServiceCollection> register, ILoggerProvider? log = null, string? connection = null)
		{
			var application = Build(definition, register, log, connection);
			await application.LoadPrimitiveHostAsync();
			application.UseAuthentication();
			application.UseAuthorization();
			application.MapPrimitiveHost();
			await application.StartAsync();
			return new HostUnderTest(application, new HttpClient { BaseAddress = new Uri(application.Urls.Single()) });
		}

		public async Task<(int Status, JsonObject Body)> PostAsync(string path, string body)
		{
			using var response = await _client.PostAsync(path, new StringContent(body, Encoding.UTF8, "application/json"));
			return await ReadAsync(response);
		}

		public async Task<(int Status, JsonObject Body)> GetAsync(string path)
		{
			using var response = await _client.GetAsync(path);
			return await ReadAsync(response);
		}

		private static async Task<(int Status, JsonObject Body)> ReadAsync(HttpResponseMessage response)
		{
			var text = await response.Content.ReadAsStringAsync();
			return ((int)response.StatusCode, text.Length == 0 ? new JsonObject() : JsonNode.Parse(text)!.AsObject());
		}

		public async ValueTask DisposeAsync()
		{
			_client.Dispose();
			await _application.StopAsync();
			await _application.DisposeAsync();
		}
	}
}
