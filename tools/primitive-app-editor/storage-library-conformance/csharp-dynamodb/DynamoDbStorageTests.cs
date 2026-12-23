/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Storage Conformance, storage-dynamodb-csharp on DynamoDB Local (library.storage-dynamodb-csharp)
 *  Specification SSOT: docs/primitive-app-editor/AWS Lambda DynamoDB Library.md (5. DynamoDB Storage, 11. Verification)
 *  Boundary: Host Storage Library.md (5. Storage Contract)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using PrimitiveAppEditor.Storage;
using PrimitiveAppEditor.Storage.DynamoDb;
using Xunit;

namespace PrimitiveAppEditor.StorageConformance
{
	public sealed class DynamoDbStorageTests
	{
		private const string Table = "00000000-0000-4000-8000-70000000000a";
		private const string Column = "00000000-0000-4000-8000-c0000000000a";

		private static string RowId(int index) => $"00000000-0000-4000-8000-d{index:x11}";

		// #region Storage Conformance Vectors

		public static IEnumerable<object[]> Cases() => StorageVectors.Cases.Select(entry => new object[] { entry.File, StorageVectors.Text(entry.Case, "name") });

		[Theory]
		[MemberData(nameof(Cases))]
		public async Task VectorCase(string file, string name)
		{
			var entry = StorageVectors.Case(file, name);
			await using var local = await DynamoDbLocal.CreateAsync(entry);
			var wire = new Wire();
			using var storage = local.CreateStorage(wire);
			Assert.Empty(await StorageVectors.RunAsync(entry, new StorageUnderTest(storage, storage, local.SnapshotAsync)));
			// Point operations only: no Scan, no Query and nothing about the tables themselves.
			Assert.All(wire.Requests, request => Assert.Contains(request.Operation, new[] { "TransactWriteItems", "GetItem", "BatchGetItem" }));
		}

		[Fact]
		public void EveryVectorFileIsExecuted()
		{
			Assert.Equal(new[] { "initial-state.json", "savedata.json", "stored-key.json", "values.json" }, StorageVectors.Cases.Select(entry => entry.File).Distinct().ToArray());
			Assert.Equal(StorageVectors.Cases.Count, Cases().Select(entry => (entry[0], entry[1])).Distinct().Count());
		}

		// #endregion

		// #region Requests and items

		[Fact]
		public async Task ASaveIsOneTransactionWithItsSaveEventAsToken()
		{
			await using var local = await DynamoDbLocal.CreateAsync();
			var wire = new Wire();
			using var storage = local.CreateStorage(wire);
			var before = DateTimeOffset.UtcNow.AddMilliseconds(-1);
			Assert.Equal(SaveDataStatus.Ok, (await storage.SaveAsync("key", new JsonObject { ["b"] = 1.50, ["a"] = "x" }, CancellationToken.None)).Status);
			Assert.Equal(SaveDataStatus.Ok, (await storage.LoadAsync("key", CancellationToken.None)).Status);
			Assert.Equal(new[] { "TransactWriteItems", "GetItem" }, wire.Requests.Select(request => request.Operation));
			var (save, load) = (wire.Requests.First().Body, wire.Requests.Last().Body);
			Assert.Equal(new[] { "Put", "Update" }, save["TransactItems"]!.AsArray().Select(item => item!.AsObject().Single().Key));
			Assert.True(load["ConsistentRead"]!.GetValue<bool>());

			var log = Assert.Single(await local.ItemsAsync(local.Tables.Log));
			var current = Assert.Single(await local.ItemsAsync(local.Tables.Current));
			Assert.Equal(new[] { "timestamptz", "uuid" }, log.Keys.OrderBy(name => name, StringComparer.Ordinal));
			Assert.Equal(new[] { "data", "key", "saveId", "uuid" }, current.Keys.OrderBy(name => name, StringComparer.Ordinal));
			Assert.Equal(log["uuid"].S, save["ClientRequestToken"]!.GetValue<string>());
			Assert.Equal(log["uuid"].S, current["saveId"].S);
			Assert.NotEqual(current["saveId"].S, current["uuid"].S);
			Assert.Equal("""{"a":"x","b":1.5}""", current["data"].S);
			Assert.Matches(@"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$", log["timestamptz"].S);
			Assert.InRange((await local.SnapshotAsync()).SaveEvents.Values.Single(), before, DateTimeOffset.UtcNow);
		}

		/// <summary>The response of the first attempt is lost after DynamoDB has committed; the SDK sends the request again.</summary>
		[Fact]
		public async Task ARetryInsideTheSdkKeepsOneSaveEvent()
		{
			await using var local = await DynamoDbLocal.CreateAsync();
			var wire = new Wire();
			var attempts = 0;
			wire.OnSend = async send =>
			{
				var response = await send();
				if (Interlocked.Increment(ref attempts) > 1)
				{
					return response;
				}
				Assert.Equal(HttpStatusCode.OK, response.StatusCode);
				response.Dispose();
				return new HttpResponseMessage(HttpStatusCode.InternalServerError) { Content = new StringContent("{}") };
			};
			using var storage = local.CreateStorage(wire);
			var result = await storage.SaveAsync("key", 1, CancellationToken.None);
			Assert.Null(result.Diagnostics);
			Assert.Equal(SaveDataStatus.Ok, result.Status);
			Assert.Equal(2, wire.Requests.Count);
			Assert.Single(wire.Requests.Select(request => request.Body.ToJsonString()).Distinct());
			var state = await local.SnapshotAsync();
			Assert.Equal(Assert.Single(state.SaveEvents).Key, Assert.Single(state.Current).SaveId);
		}

		// #endregion

		// #region Values and limits

		[Theory]
		[InlineData("""{ "b": 1, "a": { "z": null, "Z": true, "\u00e9": [] }, "\ud83d\ude00": 1, "\uffff": 2 }""", "{\"a\":{\"Z\":true,\"z\":null,\"\u00e9\":[]},\"b\":1,\"\U0001F600\":1,\"\uffff\":2}")]
		[InlineData("[ 1.0, 100, 0.1, -0.0, 1e3, 9007199254740991, 1.7976931348623157e308, 5e-324, 0.30000000000000004 ]", "[1,100,0.1,-0,1000,9007199254740991,1.7976931348623157E+308,5E-324,0.30000000000000004]")]
		[InlineData("""["\"\\\/\b\f\n\r\t\u0000\u001f\u007f<>&'+\u2028\u3042"]""", "[\"\\\"\\\\/\\b\\f\\n\\r\\t\\u0000\\u001f\u007f<>&'+\u2028\u3042\"]")]
		[InlineData("null", "null")]
		public async Task DataIsStoredAsCanonicalText(string data, string canonical)
		{
			await using var local = await DynamoDbLocal.CreateAsync();
			using var storage = local.CreateStorage();
			Assert.Equal(SaveDataStatus.Ok, (await storage.SaveAsync("key", JsonNode.Parse(data), CancellationToken.None)).Status);
			Assert.Equal(canonical, Assert.Single(await local.ItemsAsync(local.Tables.Current))["data"].S);
			var loaded = await storage.LoadAsync("key", CancellationToken.None);
			Assert.True(StorageVectors.JsonEquals(JsonNode.Parse(data), loaded.Value));
			Assert.Equal(canonical, DynamoDbJson.Write(loaded.Value));
		}

		[Fact]
		public void AnyDotNetNumberIsWrittenAsBinary64()
		{
			Assert.Equal("[1,1.5,0.1,0.1,1.8446744073709552E+19]", DynamoDbJson.Write(new JsonArray(1, 1.50m, 0.1f, 0.1, ulong.MaxValue)));
		}

		private static JsonNode Nested(int depth)
		{
			JsonNode node = new JsonArray();
			for (var level = 1; level < depth; level++)
			{
				node = new JsonArray(node);
			}
			return node;
		}

		[Fact]
		public async Task DeeplyNestedDataIsSavedAndLoaded()
		{
			await using var local = await DynamoDbLocal.CreateAsync();
			using var storage = local.CreateStorage();
			Assert.Equal(SaveDataStatus.Ok, (await storage.SaveAsync("deep", Nested(1000), CancellationToken.None)).Status);
			Assert.Equal(Nested(1000).ToJsonString(), (await storage.LoadAsync("deep", CancellationToken.None)).Value!.ToJsonString());
		}

		[Fact]
		public async Task DataThatCannotBeStoredUnchangedIsFailed()
		{
			await using var local = await DynamoDbLocal.CreateAsync();
			var wire = new Wire();
			using var storage = local.CreateStorage(wire);
			var unstorable = new JsonNode?[]
			{
				"\uD83D", new JsonArray("\uDE00"), new JsonObject { ["\uD83D"] = 1 }, JsonNode.Parse("\"\\ud83d\""), JsonNode.Parse("""{"a":1,"a":2}"""),
				JsonValue.Create(double.NaN), JsonValue.Create(double.PositiveInfinity), JsonNode.Parse("1e400"), Nested(1001),
			};
			foreach (var data in unstorable)
			{
				var result = await storage.SaveAsync("key", data, CancellationToken.None);
				Assert.Equal((SaveDataStatus.Failed, "dynamodb: save failed: the data is not a JSON value that can be stored"), (result.Status, result.Diagnostics));
			}
			Assert.Empty(wire.Requests);
		}

		/// <summary>Text of <paramref name="bytes"/> UTF-8 bytes as JSON, with 3 byte characters.</summary>
		private static JsonNode TextOfBytes(int bytes) => JsonValue.Create(new string('\u3042', (bytes - 2) / 3) + new string('x', (bytes - 2) % 3));

		[Fact]
		public async Task TheLongestKeyAndTheLargestDataAreStoredAndOneByteMoreIsFailed()
		{
			await using var local = await DynamoDbLocal.CreateAsync();
			using var storage = local.CreateStorage();
			var key = string.Concat(Enumerable.Repeat("\U0001F600", StoredKey.MaxCodePoints));
			var largest = TextOfBytes(DynamoDbStorage.MaxDataBytes);
			Assert.Equal(DynamoDbStorage.MaxDataBytes, Encoding.UTF8.GetByteCount(DynamoDbJson.Write(largest)));
			var saved = await storage.SaveAsync(key, largest, CancellationToken.None);
			Assert.Null(saved.Diagnostics);
			var item = Assert.Single(await local.ItemsAsync(local.Tables.Current));
			// The constant is exactly the item limit: names and values of the stored item have 400 KB.
			Assert.Equal(400 * 1024, item.Sum(attribute => Encoding.UTF8.GetByteCount(attribute.Key) + Encoding.UTF8.GetByteCount(attribute.Value.S)));
			Assert.Equal(largest.GetValue<string>(), (await storage.LoadAsync(key, CancellationToken.None)).Value!.GetValue<string>());

			foreach (var target in new[] { key, "k" })
			{
				var over = await storage.SaveAsync(target, TextOfBytes(DynamoDbStorage.MaxDataBytes + 1), CancellationToken.None);
				Assert.Equal(SaveDataStatus.Failed, over.Status);
				Assert.Equal($"dynamodb: save failed: the data has {DynamoDbStorage.MaxDataBytes + 1} bytes, more than max_data_bytes {DynamoDbStorage.MaxDataBytes}", over.Diagnostics);
			}
			var after = await local.SnapshotAsync();
			Assert.Equal(item["saveId"].S, Assert.Single(after.SaveEvents).Key.ToString());
			Assert.Equal(item["saveId"].S, Assert.Single(after.Current).SaveId.ToString());
		}

		[Fact]
		public async Task ConcurrentSavesOfOneKeyAreOneSaveEventPerOk()
		{
			await using var local = await DynamoDbLocal.CreateAsync();
			using var storage = local.CreateStorage();
			var results = await Task.WhenAll(Enumerable.Range(0, 16).Select(index => storage.SaveAsync("key", index, CancellationToken.None)));
			Assert.Contains(results, result => result.Status == SaveDataStatus.Ok);
			var state = await local.SnapshotAsync();
			Assert.Equal(results.Count(result => result.Status == SaveDataStatus.Ok), state.SaveEvents.Count);
			Assert.Contains(Assert.Single(state.Current).SaveId, state.SaveEvents.Keys);
		}

		// #endregion

		// #region Failure: failed, the Storage unchanged, diagnostics without connection information

		private static async Task AssertEveryOperationFails(DynamoDbStorage storage, string reason, params string[] succeeding)
		{
			// The reads come first: the save replaces what they read.
			var results = new[]
			{
				("load", await Diagnose(async () => { var result = await storage.LoadAsync("key", CancellationToken.None); return (result.Status, result.Diagnostics); })),
				("initial_read", await Diagnose(async () => { var result = await storage.ReadAsync(new[] { new StateAddress(Table, RowId(1), Column) }, CancellationToken.None); return (result.Status, result.Diagnostics); })),
				("save", await Diagnose(async () => { var result = await storage.SaveAsync("key", 1, CancellationToken.None); return (result.Status, result.Diagnostics); })),
			};
			foreach (var (operation, (status, diagnostics)) in results)
			{
				if (succeeding.Contains(operation))
				{
					Assert.NotEqual(SaveDataStatus.Failed, status);
					continue;
				}
				Assert.Equal((SaveDataStatus.Failed, $"dynamodb: {operation} failed: {reason}"), (status, diagnostics));
			}

			static async Task<(SaveDataStatus, string?)> Diagnose(Func<Task<(SaveDataStatus, string?)>> run) => await run();
		}

		[Fact]
		public async Task ADuplicateSaveIdentityChangesNothing()
		{
			await using var local = await DynamoDbLocal.CreateAsync();
			var saveId = Guid.NewGuid();
			await local.PutAsync(local.Tables.Log, ("uuid", saveId.ToString()), ("timestamptz", "2026-01-01T00:00:00.000000Z"));
			await local.PutAsync(local.Tables.Current, ("key", "existing"), ("uuid", RowId(1)), ("saveId", saveId.ToString()), ("data", "1"));
			using var storage = local.CreateStorage(generateUuid: () => saveId);
			foreach (var key in new[] { "existing", "new" })
			{
				var result = await storage.SaveAsync(key, key, CancellationToken.None);
				Assert.Equal((SaveDataStatus.Failed, "dynamodb: save failed: transaction cancelled (ConditionalCheckFailed, None)"), (result.Status, result.Diagnostics));
			}
			var state = await local.SnapshotAsync();
			Assert.Equal(new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero), Assert.Single(state.SaveEvents).Value);
			var row = Assert.Single(state.Current);
			Assert.Equal(("existing", RowId(1), "1"), (row.Key, row.Uuid.ToString(), row.Data!.ToJsonString()));
		}

		[Theory]
		[InlineData("current", "initial_read")]
		[InlineData("log", "load,initial_read")]
		[InlineData("rows", "save,load")]
		public async Task AMissingTableIsFailedAndLeavesNoSaveEvent(string table, string succeeding)
		{
			await using var local = await DynamoDbLocal.CreateAsync(except: table);
			using var storage = local.CreateStorage();
			await AssertEveryOperationFails(storage, "a configured table does not exist (ResourceNotFoundException)", succeeding.Split(','));
			if (table == "current")
			{
				Assert.Empty(await local.ItemsAsync(local.Tables.Log));
			}
			if (table == "log")
			{
				Assert.Empty(await local.ItemsAsync(local.Tables.Current));
			}
		}

		[Fact]
		public async Task AnUnreachableServerIsFailed()
		{
			using var storage = new DynamoDbStorage(DynamoDbLocal.CreateClient(endpoint: "http://127.0.0.1:1", retries: 0), DynamoDbLocal.Names("hidden"));
			await AssertEveryOperationFails(storage, "the connection to DynamoDB failed");
		}

		[Theory]
		[InlineData("AccessDeniedException", "authorization refused (AccessDeniedException)")]
		[InlineData("ThrottlingException", "throttled (ThrottlingException)")]
		[InlineData("ValidationException", "the request does not match the table or a DynamoDB limit (ValidationException)")]
		[InlineData("InternalServerError", "DynamoDB error (InternalServerError)")]
		public async Task AnErrorResponseIsFailedWithoutItsMessage(string code, string reason)
		{
			var wire = new Wire
			{
				OnSend = _ => Task.FromResult(new HttpResponseMessage(HttpStatusCode.BadRequest)
				{
					Content = new StringContent($$"""{"__type":"com.amazonaws.dynamodb.v20120810#{{code}}","message":"arn:aws:sts::123456789012:assumed-role/secret"}"""),
				}),
			};
			using var storage = new DynamoDbStorage(DynamoDbLocal.CreateClient(wire, "http://127.0.0.1:1", 0), DynamoDbLocal.Names("hidden"));
			await AssertEveryOperationFails(storage, reason);
			// One request per operation: this Library repeats nothing.
			Assert.Equal(3, wire.Requests.Count);
		}

		[Fact]
		public async Task AResponseThatDoesNotArriveIsATimeout()
		{
			var wire = new Wire { OnSend = _ => throw new TaskCanceledException("secret", new TimeoutException("secret")) };
			using var storage = new DynamoDbStorage(DynamoDbLocal.CreateClient(wire, "http://127.0.0.1:1", 0), DynamoDbLocal.Names("hidden"));
			await AssertEveryOperationFails(storage, "timeout");
		}

		[Fact]
		public async Task ACancelledSaveIsNotSentAndASentSaveIsCompleted()
		{
			await using var local = await DynamoDbLocal.CreateAsync();
			var wire = new Wire();
			using var storage = local.CreateStorage(wire);
			await Assert.ThrowsAnyAsync<OperationCanceledException>(() => storage.SaveAsync("key", 1, new CancellationToken(true)));
			Assert.Empty(wire.Requests);
			using var source = new CancellationTokenSource();
			wire.OnSend = send =>
			{
				source.Cancel();
				return send();
			};
			Assert.Equal(SaveDataStatus.Ok, (await storage.SaveAsync("key", 1, source.Token)).Status);
			Assert.Single((await local.SnapshotAsync()).SaveEvents);
			await Assert.ThrowsAnyAsync<OperationCanceledException>(() => storage.LoadAsync("key", source.Token));
		}

		[Fact]
		public async Task AStoredValueThatIsNotJsonTextIsFailed()
		{
			await using var local = await DynamoDbLocal.CreateAsync();
			using var storage = local.CreateStorage();
			foreach (var data in new[] { "{", "", """{"a":1,"a":2}""", "\"\\ud83d\"" })
			{
				await local.PutAsync(local.Tables.Current, ("key", "key"), ("data", data));
				await local.PutAsync(local.Tables.Rows, ("t", Table), ("r", RowId(1)), (Column, data));
				await AssertEveryOperationFails(storage, "a stored value is not JSON text", "save");
				// The save above replaced it.
				Assert.Equal(SaveDataStatus.Ok, (await storage.LoadAsync("key", CancellationToken.None)).Status);
			}
			await local.PutAsync(local.Tables.Current, ("key", "no data"));
			Assert.Equal("dynamodb: load failed: a stored value is not JSON text", (await storage.LoadAsync("no data", CancellationToken.None)).Diagnostics);
		}

		// #endregion

		// #region state.initial_read

		[Fact]
		public async Task MoreRowsThanOneBatchAndUnprocessedKeysAreReadCompletely()
		{
			await using var local = await DynamoDbLocal.CreateAsync();
			await Task.WhenAll(Enumerable.Range(0, 230).Select(index => local.PutAsync(local.Tables.Rows, ("t", Table), ("r", RowId(index)), (Column, index.ToString()), (Table, "\"other\""))));
			var wire = new Wire();
			var unprocessed = 0;
			// Every second response leaves all but one of its keys unprocessed.
			wire.OnSend = async send =>
			{
				var response = await send();
				if (Interlocked.Increment(ref unprocessed) % 2 == 0)
				{
					return response;
				}
				var body = JsonNode.Parse(await response.Content.ReadAsStringAsync())!;
				var rows = body["Responses"]![local.Tables.Rows]!.AsArray();
				var keys = new JsonArray(rows.Skip(1).Select(row => (JsonNode)new JsonObject { ["t"] = row!["t"]!.DeepClone(), ["r"] = row["r"]!.DeepClone() }).ToArray());
				while (rows.Count > 1)
				{
					rows.RemoveAt(1);
				}
				body["UnprocessedKeys"] = new JsonObject { [local.Tables.Rows] = new JsonObject { ["Keys"] = keys, ["ConsistentRead"] = true } };
				return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(body.ToJsonString()) };
			};
			using var storage = local.CreateStorage(wire);
			var addresses = Enumerable.Range(0, 230).SelectMany(index => new[] { new StateAddress(Table, RowId(index), Column), new StateAddress(Table, RowId(index), Table) }).ToArray();
			var result = await storage.ReadAsync(addresses.Concat(addresses).ToArray(), CancellationToken.None);
			Assert.Null(result.Diagnostics);
			Assert.Equal(460, result.Values.Count);
			Assert.All(Enumerable.Range(0, 230), index => Assert.Equal(index, result.Values[addresses[2 * index]]!.GetValue<int>()));
			Assert.Equal(6, wire.Requests.Count);
			Assert.All(wire.Requests, request => Assert.Equal(("BatchGetItem", true), (request.Operation, request.Body["RequestItems"]![local.Tables.Rows]!["ConsistentRead"]!.GetValue<bool>())));
		}

		[Fact]
		public async Task RowsThatStayUnprocessedAreFailed()
		{
			var wire = new Wire();
			wire.OnSend = _ => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
			{
				Content = new StringContent(new JsonObject { ["Responses"] = new JsonObject(), ["UnprocessedKeys"] = wire.Requests.Last().Body["RequestItems"]!.DeepClone() }.ToJsonString()),
			});
			using var storage = new DynamoDbStorage(DynamoDbLocal.CreateClient(wire, "http://127.0.0.1:1", 0), DynamoDbLocal.Names("hidden"));
			var result = await storage.ReadAsync(new[] { new StateAddress(Table, RowId(1), Column) }, CancellationToken.None);
			Assert.Equal((SaveDataStatus.Failed, "dynamodb: initial_read failed: DynamoDB left rows unprocessed"), (result.Status, result.Diagnostics));
			Assert.Equal(8, wire.Requests.Count);
		}

		[Fact]
		public async Task AddressesThatNoRowCanHaveAreNotFound()
		{
			await using var local = await DynamoDbLocal.CreateAsync();
			await local.PutAsync(local.Tables.Rows, ("t", Table), ("r", RowId(1)), (Column, "1"));
			using var storage = local.CreateStorage();
			var known = new StateAddress(Table, RowId(1), Column);
			var unknown = new[] { new StateAddress("", RowId(1), Column), new StateAddress(Table, "", Column), new StateAddress(Table, "not-a-uuid", Column), new StateAddress(Table, RowId(2), Column), new StateAddress(Table, RowId(1), Table) };
			var result = await storage.ReadAsync(unknown.Append(known).ToArray(), CancellationToken.None);
			Assert.Equal(SaveDataStatus.NotFound, result.Status);
			Assert.Equal(unknown, result.Missing);
			Assert.Equal(SaveDataStatus.Ok, (await storage.ReadAsync(Array.Empty<StateAddress>(), CancellationToken.None)).Status);
		}

		// #endregion

		// #region Registration and dependencies

		private static ServiceProvider Register(DynamoDbTables tables, string? serviceUrl)
		{
			var services = new ServiceCollection();
			services.AddSingleton<IConfiguration>(new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
			{
				["PrimitiveStorage:DynamoDb:CurrentTable"] = tables.Current,
				["PrimitiveStorage:DynamoDb:LogTable"] = tables.Log,
				["PrimitiveStorage:DynamoDb:RowsTable"] = tables.Rows,
				["PrimitiveStorage:DynamoDb:ServiceUrl"] = serviceUrl,
			}).Build());
			return services.AddPrimitiveDynamoDbStorage().BuildServiceProvider();
		}

		/// <summary>Runs <paramref name="test"/> with the variables the AWS SDK takes the region and the credentials from.</summary>
		private static async Task WithCredentials(Func<Task> test)
		{
			var variables = new Dictionary<string, string> { ["AWS_ACCESS_KEY_ID"] = DynamoDbLocal.AccessKey, ["AWS_SECRET_ACCESS_KEY"] = DynamoDbLocal.SecretKey, ["AWS_REGION"] = DynamoDbLocal.Region };
			var before = variables.Keys.ToDictionary(name => name, Environment.GetEnvironmentVariable);
			foreach (var (name, value) in variables)
			{
				Environment.SetEnvironmentVariable(name, value);
			}
			try
			{
				await test();
			}
			finally
			{
				foreach (var (name, value) in before)
				{
					Environment.SetEnvironmentVariable(name, value);
				}
			}
		}

		[Fact]
		public Task TheRegistrationUsesTheConfigurationAndTheDefaultCredentialChain() => WithCredentials(async () =>
		{
			var entry = StorageVectors.Cases.First(item => item.File == "initial-state.json").Case;
			await using var local = await DynamoDbLocal.CreateAsync(entry);
			await using var provider = Register(local.Tables, DynamoDbLocal.Endpoint);
			var saveData = provider.GetRequiredService<ISaveDataStorage>();
			var state = provider.GetRequiredService<IStateReader>();
			Assert.Same(saveData, state);
			Assert.Empty(await StorageVectors.RunAsync(entry, new StorageUnderTest(saveData, state, local.SnapshotAsync)));
			var descriptor = provider.GetRequiredService<StorageDescriptor>();
			Assert.Equal("dynamodb", descriptor.Storage);
			Assert.Equal(new[] { StorageCapabilities.SaveDataSaveLoad, StorageCapabilities.StateInitialRead }, descriptor.Capabilities);
		});

		/// <summary>The tables are described when the Storage is created; the reason names a variable and no table or endpoint.</summary>
		[Fact]
		public Task WithoutTheTablesOfTheDefinitionNoStorageIsCreated() => WithCredentials(async () =>
		{
			await using var local = await DynamoDbLocal.CreateAsync();
			var tables = local.Tables;
			var silent = new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback, 0);
			silent.Start();
			try
			{
				foreach (var (configured, endpoint, reason) in new[]
				{
					(tables with { Log = "absent-table" }, DynamoDbLocal.Endpoint, "dynamodb: describe failed: a configured table does not exist (ResourceNotFoundException): PrimitiveStorage__DynamoDb__LogTable"),
					(tables with { Current = tables.Log }, DynamoDbLocal.Endpoint, "dynamodb: the key schema of PrimitiveStorage__DynamoDb__CurrentTable is 'uuid HASH S', not 'key HASH S'"),
					(tables with { Current = tables.Rows }, DynamoDbLocal.Endpoint, "dynamodb: the key schema of PrimitiveStorage__DynamoDb__CurrentTable is 't HASH S, r RANGE S', not 'key HASH S'"),
					// Accepts the connection and never answers.
					(tables, $"http://{silent.LocalEndpoint}", "dynamodb: describe failed: timeout: PrimitiveStorage__DynamoDb__CurrentTable"),
				})
				{
					await using var provider = Register(configured, endpoint);
					var clock = System.Diagnostics.Stopwatch.StartNew();
					var error = Assert.Throws<InvalidOperationException>(() => provider.GetRequiredService<ISaveDataStorage>());
					Assert.Equal(reason, error.Message);
					Assert.True(clock.Elapsed < TimeSpan.FromSeconds(9), $"{reason}: {clock.Elapsed}");
					Assert.Null(error.InnerException);
				}
			}
			finally
			{
				silent.Stop();
			}
		});

		[Theory]
		[InlineData(null, "l", "r", null, "PrimitiveStorage__DynamoDb__CurrentTable is not set")]
		[InlineData("c", " ", "r", null, "PrimitiveStorage__DynamoDb__LogTable is not set")]
		[InlineData("c", "l", null, null, "PrimitiveStorage__DynamoDb__RowsTable is not set")]
		[InlineData(null, null, null, null, "PrimitiveStorage__DynamoDb__CurrentTable, PrimitiveStorage__DynamoDb__LogTable, PrimitiveStorage__DynamoDb__RowsTable is not set")]
		[InlineData("c", "l", "r", "secret", "PrimitiveStorage__DynamoDb__ServiceUrl is not an http(s) URL")]
		[InlineData("c", "l", "r", "ftp://secret", "PrimitiveStorage__DynamoDb__ServiceUrl is not an http(s) URL")]
		public void WithoutAValidConfigurationNoStorageIsCreated(string? current, string? log, string? rows, string? serviceUrl, string reason)
		{
			using var provider = Register(new DynamoDbTables(current!, log!, rows!), serviceUrl);
			foreach (var service in new[] { typeof(ISaveDataStorage), typeof(IStateReader) })
			{
				var error = Assert.Throws<InvalidOperationException>(() => provider.GetRequiredService(service));
				Assert.Equal($"dynamodb: {reason}", error.Message);
				Assert.DoesNotContain("secret", error.ToString());
			}
		}

		[Fact]
		public void TheLibraryReferencesThePortAndTheAwsSdkOnly()
		{
			var references = typeof(DynamoDbStorage).Assembly.GetReferencedAssemblies().Select(reference => reference.Name!)
				.Where(name => !name.StartsWith("System.", StringComparison.Ordinal) && !name.StartsWith("Microsoft.Extensions.", StringComparison.Ordinal));
			Assert.Equal(new[] { "AWSSDK.Core", "AWSSDK.DynamoDBv2", "PrimitiveAppEditor.StoragePort" }, references.OrderBy(name => name, StringComparer.Ordinal));
		}

		// #endregion
	}
}
