/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Storage Conformance, the DynamoDB Local tables of one test (library.storage-dynamodb-csharp)
 *  Specification SSOT: docs/primitive-app-editor/AWS Lambda DynamoDB Library.md (5.1 tables, 11. Verification)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Reflection;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using Amazon.DynamoDBv2;
using Amazon.DynamoDBv2.Model;
using Amazon.Runtime;
using PrimitiveAppEditor.Storage;
using PrimitiveAppEditor.Storage.DynamoDb;

namespace PrimitiveAppEditor.StorageConformance
{
	/// <summary>What the client of a test sent, and a way to change what it receives.</summary>
	public sealed class Wire : HttpClientFactory
	{
		private sealed class Handler : DelegatingHandler
		{
			private readonly Wire _wire;

			public Handler(Wire wire) : base(new HttpClientHandler { UseProxy = false }) => _wire = wire;

			protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
			{
				var body = JsonNode.Parse(await request.Content!.ReadAsStringAsync(cancellationToken))!;
				_wire.Requests.Enqueue((request.Headers.GetValues("X-Amz-Target").Single().Split('.')[1], body));
				return await _wire.OnSend(() => base.SendAsync(request, cancellationToken));
			}
		}

		public ConcurrentQueue<(string Operation, JsonNode Body)> Requests { get; } = new ConcurrentQueue<(string, JsonNode)>();

		public Func<Func<Task<HttpResponseMessage>>, Task<HttpResponseMessage>> OnSend { get; set; } = send => send();

		public override HttpClient CreateHttpClient(IClientConfig clientConfig) => new HttpClient(new Handler(this));

		// Every client gets its own Wire.
		public override bool UseSDKHttpClientCaching(IClientConfig clientConfig) => false;
	}

	/// <summary>
	/// New tables created from tables.json. Seeds and reads the logical model with its own requests, so an error of the adapter
	/// cannot hide itself. Without PAE_DYNAMODB_ENDPOINT every test fails: a missing DynamoDB Local is not a success.
	/// </summary>
	public sealed class DynamoDbLocal : IAsyncDisposable
	{
		public const string AccessKey = "conformanceKey";
		public const string SecretKey = "conformanceSecret";
		public const string Region = "us-east-1";

		private static readonly JsonArray Definitions = JsonNode.Parse(File.ReadAllText(Path.Combine(
			typeof(DynamoDbLocal).Assembly.GetCustomAttributes<AssemblyMetadataAttribute>().Single(attribute => attribute.Key == "StorageLibraryDirectory").Value!, "dynamodb", "tables.json")))!["tables"]!.AsArray();

		private static readonly Lazy<Task> Started = new Lazy<Task>(WaitAsync);

		private DynamoDbLocal()
		{
		}

		public static string Endpoint => Environment.GetEnvironmentVariable("PAE_DYNAMODB_ENDPOINT") is { Length: > 0 } endpoint
			? endpoint
			: throw new InvalidOperationException("DynamoDB Local is not available: set PAE_DYNAMODB_ENDPOINT (README.md)");

		public AmazonDynamoDBClient Client { get; } = CreateClient();

		public DynamoDbTables Tables { get; } = Names(Guid.NewGuid().ToString("N"));

		public static DynamoDbTables Names(string prefix) => new DynamoDbTables($"{prefix}.current", $"{prefix}.log", $"{prefix}.rows");

		public static AmazonDynamoDBClient CreateClient(Wire? wire = null, string? endpoint = null, int retries = 4) => new AmazonDynamoDBClient(
			new BasicAWSCredentials(AccessKey, SecretKey),
			new AmazonDynamoDBConfig { ServiceURL = endpoint ?? Endpoint, AuthenticationRegion = Region, HttpClientFactory = wire ?? new Wire(), MaxErrorRetry = retries });

		/// <summary>A service container accepts connections some time after it has started.</summary>
		private static async Task WaitAsync()
		{
			using var client = CreateClient(retries: 0);
			for (var attempt = 0; ; attempt++)
			{
				try
				{
					await client.ListTablesAsync(new ListTablesRequest { Limit = 1 });
					return;
				}
				catch (Exception) when (attempt < 60)
				{
					await Task.Delay(500);
				}
			}
		}

		/// <param name="entry">The vector case whose initial state is written.</param>
		/// <param name="except">The table (tables.json) that is not created.</param>
		public static async Task<DynamoDbLocal> CreateAsync(JsonObject? entry = null, string? except = null)
		{
			await Started.Value;
			var local = new DynamoDbLocal();
			foreach (var definition in Definitions.Where(definition => StorageVectors.Text(definition!, "table") != except))
			{
				await local.Client.CreateTableAsync(new CreateTableRequest
				{
					TableName = local.NameOf(StorageVectors.Text(definition!, "table")),
					KeySchema = definition!["KeySchema"]!.AsArray().Select(key => new KeySchemaElement(StorageVectors.Text(key!, "AttributeName"), StorageVectors.Text(key!, "KeyType"))).ToList(),
					AttributeDefinitions = definition["AttributeDefinitions"]!.AsArray().Select(attribute => new AttributeDefinition(StorageVectors.Text(attribute!, "AttributeName"), StorageVectors.Text(attribute!, "AttributeType"))).ToList(),
					BillingMode = BillingMode.PAY_PER_REQUEST,
				});
			}
			if (entry is null)
			{
				return local;
			}
			var initial = StorageVectors.InitialOf(entry);
			foreach (var (uuid, timestamp) in initial.SaveEvents)
			{
				await local.PutAsync(local.Tables.Log, ("uuid", uuid.ToString()), ("timestamptz", timestamp.UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ss.ffffffZ", CultureInfo.InvariantCulture)));
			}
			foreach (var row in initial.Current)
			{
				await local.PutAsync(local.Tables.Current, ("key", row.Key), ("uuid", row.Uuid.ToString()), ("saveId", row.SaveId.ToString()), ("data", Json(row.Data)));
			}
			foreach (var row in initial.Values.GroupBy(value => (value.Key.Table, value.Key.Row)))
			{
				await local.PutAsync(local.Tables.Rows, row.Select(value => (value.Key.Column, Json(value.Value))).Prepend(("r", row.Key.Row)).Prepend(("t", row.Key.Table)).ToArray());
			}
			return local;
		}

		private static string Json(JsonNode? value) => value?.ToJsonString() ?? "null";

		private string NameOf(string table) => table switch
		{
			"current" => Tables.Current,
			"log" => Tables.Log,
			"rows" => Tables.Rows,
			_ => throw new InvalidOperationException($"unknown table '{table}'"),
		};

		/// <summary>The Storage over a client of its own.</summary>
		public DynamoDbStorage CreateStorage(Wire? wire = null, Func<Guid>? generateUuid = null) => new DynamoDbStorage(CreateClient(wire), Tables, generateUuid);

		public Task PutAsync(string table, params (string Name, string Value)[] attributes)
			=> Client.PutItemAsync(new PutItemRequest { TableName = table, Item = attributes.ToDictionary(attribute => attribute.Name, attribute => new AttributeValue(attribute.Value)) });

		public async Task<IReadOnlyList<Dictionary<string, AttributeValue>>> ItemsAsync(string table)
		{
			var items = new List<Dictionary<string, AttributeValue>>();
			Dictionary<string, AttributeValue>? start = null;
			do
			{
				var page = await Client.ScanAsync(new ScanRequest { TableName = table, ConsistentRead = true, ExclusiveStartKey = start });
				items.AddRange(page.Items ?? new List<Dictionary<string, AttributeValue>>());
				start = page.LastEvaluatedKey;
			}
			while (start is { Count: > 0 });
			return items;
		}

		public async Task<StorageState> SnapshotAsync() => new StorageState(
			(await ItemsAsync(Tables.Log)).ToDictionary(item => Guid.Parse(item["uuid"].S), item => DateTimeOffset.ParseExact(item["timestamptz"].S, "yyyy-MM-ddTHH:mm:ss.ffffffZ", CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal)),
			(await ItemsAsync(Tables.Current)).Select(item => new StoredCurrent(Guid.Parse(item["uuid"].S), Guid.Parse(item["saveId"].S), item["key"].S, JsonNode.Parse(item["data"].S))).ToArray(),
			(await ItemsAsync(Tables.Rows)).SelectMany(item => item.Where(attribute => attribute.Key is not ("t" or "r")).Select(attribute => (Address: new StateAddress(item["t"].S, item["r"].S, attribute.Key), Value: JsonNode.Parse(attribute.Value.S))))
				.ToDictionary(value => value.Address, value => value.Value));

		public async ValueTask DisposeAsync()
		{
			foreach (var table in (await Client.ListTablesAsync()).TableNames.Intersect(new[] { Tables.Current, Tables.Log, Tables.Rows }).ToArray())
			{
				await Client.DeleteTableAsync(table);
			}
			Client.Dispose();
		}
	}
}
