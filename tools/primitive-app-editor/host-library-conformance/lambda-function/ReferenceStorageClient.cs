/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Host Conformance, the reference adapter seen from an execution environment (library.host-lambda-csharp)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (5.2 Storage Port, 10. reference adapter)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using PrimitiveAppEditor.Storage;

namespace PrimitiveAppEditor.LambdaFunction
{
	/// <summary>
	/// Test only: the InMemoryStorage of the test process (ReferenceStorage of ../csharp-lambda), because an execution environment is a
	/// process of its own and a Storage outlives it.
	/// </summary>
	internal sealed class ReferenceStorageClient : ISaveDataStorage, IStateReader
	{
		private readonly HttpClient _client;

		public ReferenceStorageClient(string address) => _client = new HttpClient(new HttpClientHandler { UseProxy = false }) { BaseAddress = new Uri(address) };

		private async Task<JsonObject> SendAsync(string operation, JsonObject request, CancellationToken cancellationToken)
		{
			using var response = await _client.PostAsync(operation, new StringContent(request.ToJsonString(), Encoding.UTF8, "application/json"), cancellationToken);
			return JsonNode.Parse(await response.EnsureSuccessStatusCode().Content.ReadAsStringAsync(cancellationToken))!.AsObject();
		}

		private static SaveDataStatus Status(JsonObject result) => Enum.Parse<SaveDataStatus>(result["status"]!.GetValue<string>());

		public async Task<SaveDataResult> SaveAsync(string storedKey, JsonNode? data, CancellationToken cancellationToken)
		{
			var result = await SendAsync("save", new JsonObject { ["key"] = storedKey, ["data"] = data?.DeepClone() }, cancellationToken);
			return Status(result) == SaveDataStatus.Ok ? SaveDataResult.Saved() : SaveDataResult.Failed(result["diagnostics"]!.GetValue<string>());
		}

		public async Task<SaveDataResult> LoadAsync(string storedKey, CancellationToken cancellationToken)
		{
			var result = await SendAsync("load", new JsonObject { ["key"] = storedKey }, cancellationToken);
			return Status(result) switch
			{
				SaveDataStatus.Ok => SaveDataResult.Loaded(result["value"]?.DeepClone()),
				SaveDataStatus.NotFound => SaveDataResult.NotFound(),
				_ => SaveDataResult.Failed(result["diagnostics"]!.GetValue<string>()),
			};
		}

		public async Task<StateReadResult> ReadAsync(IReadOnlyCollection<StateAddress> addresses, CancellationToken cancellationToken)
		{
			var requested = addresses.ToArray();
			var result = await SendAsync("read", new JsonObject
			{
				["addresses"] = new JsonArray(requested.Select(address => (JsonNode?)new JsonArray(address.Table, address.Row, address.Column)).ToArray()),
			}, cancellationToken);
			return Status(result) switch
			{
				SaveDataStatus.Ok => StateReadResult.Read(requested.Select((address, index) => (address, Value: result["values"]![index]?.DeepClone())).ToDictionary(entry => entry.address, entry => entry.Value)),
				SaveDataStatus.NotFound => StateReadResult.NotFound(result["missing"]!.AsArray().Select(index => requested[index!.GetValue<int>()]).ToArray()),
				_ => StateReadResult.Failed(result["diagnostics"]!.GetValue<string>()),
			};
		}
	}
}
