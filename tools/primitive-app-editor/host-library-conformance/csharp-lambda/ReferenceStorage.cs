/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Host Conformance, the reference adapter shared by execution environments (library.host-lambda-csharp)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (10. reference adapter)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Linq;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;
using PrimitiveAppEditor.Storage;
using PrimitiveAppEditor.StorageConformance;

namespace PrimitiveAppEditor.HostConformance
{
	/// <summary>An InMemoryStorage on a loopback port, for the ReferenceStorageClient of the function.</summary>
	public sealed class ReferenceStorage : IAsyncDisposable
	{
		private readonly InMemoryStorage _storage = new InMemoryStorage();
		private readonly WebApplication _application;

		private ReferenceStorage()
		{
			var builder = WebApplication.CreateBuilder();
			builder.WebHost.UseUrls("http://127.0.0.1:0");
			builder.Logging.ClearProviders();
			_application = builder.Build();
			Map("save", async request =>
			{
				Saves++;
				return Result(FailSaves ? SaveDataResult.Failed("in-memory: the disk is full") : await _storage.SaveAsync(request["key"]!.GetValue<string>(), request["data"]?.DeepClone(), CancellationToken.None));
			});
			Map("load", async request => Result(await _storage.LoadAsync(request["key"]!.GetValue<string>(), CancellationToken.None)));
			Map("read", async request =>
			{
				Reads++;
				var addresses = request["addresses"]!.AsArray().Select(address => new StateAddress(address![0]!.GetValue<string>(), address[1]!.GetValue<string>(), address[2]!.GetValue<string>())).ToArray();
				var result = await _storage.ReadAsync(addresses, CancellationToken.None);
				return new JsonObject
				{
					["status"] = result.Status.ToString(),
					["diagnostics"] = result.Diagnostics,
					["values"] = result.Status == SaveDataStatus.Ok ? new JsonArray(addresses.Select(address => result.Values[address]?.DeepClone()).ToArray()) : null,
					["missing"] = new JsonArray(result.Missing.Select(address => (JsonNode?)Array.IndexOf(addresses, address)).ToArray()),
				};
			});
		}

		/// <summary>The saves that reached the Storage.</summary>
		public int Saves { get; private set; }

		public int Reads { get; private set; }

		public bool FailSaves { get; init; }

		public string Address => _application.Urls.Single();

		public static async Task<ReferenceStorage> StartAsync(JsonObject initial, bool failSaves = false)
		{
			var reference = new ReferenceStorage { FailSaves = failSaves };
			reference._storage.Seed(StorageVectors.InitialOf(new JsonObject { ["initial"] = initial.DeepClone() }));
			await reference._application.StartAsync();
			return reference;
		}

		public StorageState Snapshot() => _storage.Snapshot();

		private void Map(string operation, Func<JsonNode, Task<JsonObject>> perform)
			=> _application.MapPost($"/{operation}", async (HttpRequest request) => Results.Text((await perform((await JsonNode.ParseAsync(request.Body))!)).ToJsonString(), "application/json"));

		private static JsonObject Result(SaveDataResult result)
			=> new JsonObject { ["status"] = result.Status.ToString(), ["diagnostics"] = result.Diagnostics, ["value"] = result.Value?.DeepClone() };

		public async ValueTask DisposeAsync()
		{
			await _application.StopAsync();
			await _application.DisposeAsync();
		}
	}
}
