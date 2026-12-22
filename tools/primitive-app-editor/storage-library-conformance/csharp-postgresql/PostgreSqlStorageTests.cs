/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Storage Conformance, storage-postgresql-csharp on a real PostgreSQL (library.storage-postgresql-csharp)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (5. Storage Contract, 5.3 Storage Library, 11. Verification)
 *  Boundary: App Editer.md (31. Persistence Host: Storage Operation, 8. Date / Timestamp / Array)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using PrimitiveAppEditor.PersistenceHostConformance;
using PrimitiveAppEditor.Storage;
using PrimitiveAppEditor.Storage.PostgreSql;
using Xunit;

namespace PrimitiveAppEditor.StorageConformance
{
	[CollectionDefinition("postgres")]
	public sealed class PostgresCollection : ICollectionFixture<PostgresCluster>
	{
	}

	[Collection("postgres")]
	public sealed class PostgreSqlStorageTests
	{
		private readonly PostgresCluster _cluster;

		public PostgreSqlStorageTests(PostgresCluster cluster)
		{
			_cluster = cluster;
		}

		// #region Storage Conformance Vectors

		public static IEnumerable<object[]> Cases() => StorageVectors.Cases.Select(entry => new object[] { entry.File, StorageVectors.Text(entry.Case, "name") });

		[Theory]
		[MemberData(nameof(Cases))]
		public async Task VectorCase(string file, string name)
		{
			var entry = StorageVectors.Case(file, name);
			await using var database = await PostgreSqlDatabase.CreateAsync(_cluster, entry);
			await using var storage = database.CreateStorage();
			Assert.Empty(await StorageVectors.RunAsync(entry, new StorageUnderTest(storage, storage, database.SnapshotAsync)));
		}

		[Fact]
		public void EveryVectorFileIsExecuted()
		{
			Assert.Equal(new[] { "initial-state.json", "savedata.json", "stored-key.json", "values.json" }, StorageVectors.Cases.Select(entry => entry.File).Distinct().ToArray());
			Assert.Equal(StorageVectors.Cases.Count, Cases().Select(entry => (entry[0], entry[1])).Distinct().Count());
		}

		// #endregion

		// #region Failure: failed, the Storage unchanged, diagnostics without connection information

		private static void AssertFailed(string expected, SaveDataStatus status, string? diagnostics)
		{
			Assert.Equal(SaveDataStatus.Failed, status);
			Assert.Equal(expected, diagnostics);
		}

		/// <summary>Saves over an existing key and to a new key; both fail with <paramref name="expected"/> and leave the Storage as it was.</summary>
		private static async Task AssertSaveChangesNothing(PostgreSqlDatabase database, PostgreSqlStorage storage, string expected)
		{
			var before = await database.SnapshotAsync();
			Assert.Single(before.Current);
			foreach (var key in new[] { "existing", "new" })
			{
				var result = await storage.SaveAsync(key, 2, CancellationToken.None);
				AssertFailed(expected, result.Status, result.Diagnostics);
			}
			var after = await database.SnapshotAsync();
			Assert.Equal(before.SaveEvents, after.SaveEvents);
			var (was, row) = (before.Current[0], Assert.Single(after.Current));
			Assert.Equal((was.Uuid, was.SaveId, was.Key, was.Data!.ToJsonString()), (row.Uuid, row.SaveId, row.Key, row.Data!.ToJsonString()));
		}

		/// <summary>A database with the current row 'existing' = 1.</summary>
		private async Task<PostgreSqlDatabase> CreateSavedAsync()
		{
			var database = await PostgreSqlDatabase.CreateAsync(_cluster);
			await using var storage = database.CreateStorage();
			Assert.Equal(SaveDataStatus.Ok, (await storage.SaveAsync("existing", 1, CancellationToken.None)).Status);
			return database;
		}

		private static Task OnCurrentWrite(PostgreSqlDatabase database, string body, string timing) => database.ExecuteAsync(
			$"CREATE FUNCTION fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN {body}; RETURN NEW; END $$; "
			+ $"CREATE CONSTRAINT TRIGGER fail AFTER INSERT OR UPDATE ON registry.current {timing} FOR EACH ROW EXECUTE FUNCTION fail()");

		[Fact]
		public async Task AConstraintViolationAfterTheSaveEventRollsBack()
		{
			await using var database = await CreateSavedAsync();
			await database.ExecuteAsync("ALTER TABLE registry.current ADD CHECK (data <> '2')");
			await using var storage = database.CreateStorage();
			await AssertSaveChangesNothing(database, storage, "postgresql: save failed: constraint violation (SQLSTATE 23514)");
			Assert.Equal(SaveDataStatus.Ok, (await storage.SaveAsync("existing", 3, CancellationToken.None)).Status);
		}

		[Fact]
		public async Task ADuplicateSaveIdentityRollsBack()
		{
			await using var database = await CreateSavedAsync();
			var saved = (await database.SnapshotAsync()).SaveEvents.Keys.Single();
			await using var storage = database.CreateStorage(() => saved);
			await AssertSaveChangesNothing(database, storage, "postgresql: save failed: constraint violation (SQLSTATE 23505)");
		}

		[Fact]
		public async Task AFailedCommitRollsBack()
		{
			await using var database = await CreateSavedAsync();
			await OnCurrentWrite(database, "RAISE EXCEPTION 'Password=secret' USING ERRCODE = '40001'", "DEFERRABLE INITIALLY DEFERRED");
			await using var storage = database.CreateStorage();
			await AssertSaveChangesNothing(database, storage, "postgresql: save failed: transaction rollback (SQLSTATE 40001)");
		}

		[Fact]
		public async Task AConnectionLostInsideTheTransactionRollsBack()
		{
			await using var database = await CreateSavedAsync();
			await OnCurrentWrite(database, "PERFORM pg_terminate_backend(pg_backend_pid())", "");
			await using var storage = database.CreateStorage();
			await AssertSaveChangesNothing(database, storage, "postgresql: save failed: operator intervention (SQLSTATE 57P01)");
		}

		[Fact]
		public async Task AnUnreachableOrRefusingServerIsFailed()
		{
			await using var database = await PostgreSqlDatabase.CreateAsync(_cluster);
			var unreachable = new NpgsqlConnectionStringBuilder { Host = "127.0.0.1", Port = 1, Database = "hidden_db", Username = "hidden_user", Password = "hidden_password", Timeout = 5 }.ConnectionString;
			var absent = new NpgsqlConnectionStringBuilder(database.ConnectionString) { Database = "hidden_db" }.ConnectionString;
			var address = "00000000-0000-4000-8000-700000000001";
			var definition = $$"""{ "tables": [{ "uuid": "{{address}}", "schema": "items", "name": "t", "columns": [{ "uuid": "{{address}}", "name": "v", "kind": "int" }] }] }""";
			foreach (var (connectionString, reason) in new[] { (unreachable, "the connection to PostgreSQL failed"), (absent, "PostgreSQL error (SQLSTATE 3D000)") })
			{
				await using var storage = new PostgreSqlStorage(NpgsqlDataSource.Create(connectionString), () => PostgreSqlTableLayout.Parse(definition));
				var save = await storage.SaveAsync("key", 1, CancellationToken.None);
				AssertFailed($"postgresql: save failed: {reason}", save.Status, save.Diagnostics);
				var load = await storage.LoadAsync("key", CancellationToken.None);
				AssertFailed($"postgresql: load failed: {reason}", load.Status, load.Diagnostics);
				var read = await storage.ReadAsync(new[] { new StateAddress(address, address, address) }, CancellationToken.None);
				AssertFailed($"postgresql: initial_read failed: {reason}", read.Status, read.Diagnostics);
			}
		}

		[Fact]
		public async Task ASaveThatIsCancelledLeavesNothing()
		{
			await using var database = await CreateSavedAsync();
			await OnCurrentWrite(database, "PERFORM pg_sleep(30)", "");
			await using var storage = database.CreateStorage();
			using var source = new CancellationTokenSource(TimeSpan.FromMilliseconds(500));
			await Assert.ThrowsAnyAsync<OperationCanceledException>(() => storage.SaveAsync("new", 2, source.Token));
			var after = await database.SnapshotAsync();
			Assert.Single(after.SaveEvents);
			Assert.Equal("existing", Assert.Single(after.Current).Key);
		}

		// #endregion

		// #region Values

		[Fact]
		public async Task DataThatCannotBeStoredUnchangedIsFailed()
		{
			await using var database = await PostgreSqlDatabase.CreateAsync(_cluster);
			await using var storage = database.CreateStorage();
			var unstorable = new JsonNode?[]
			{
				"a\0b", "\uD83D", new JsonArray("\uDE00"), new JsonObject { ["\uD83D"] = 1 }, JsonNode.Parse("\"\\ud83d\""), JsonNode.Parse("{\"a\":\"\\u0000\"}"),
				JsonValue.Create(double.NaN), JsonValue.Create(double.PositiveInfinity), Nested(1001),
			};
			foreach (var data in unstorable)
			{
				var result = await storage.SaveAsync("key", data, CancellationToken.None);
				Assert.Equal(SaveDataStatus.Failed, result.Status);
				Assert.StartsWith("postgresql: save failed: ", result.Diagnostics);
			}
			Assert.Equal(SaveDataStatus.Failed, (await storage.SaveAsync("a\0b", 1, CancellationToken.None)).Status);
			var state = await database.SnapshotAsync();
			Assert.Empty(state.SaveEvents);
			Assert.Empty(state.Current);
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
		public async Task DeeplyNestedDataThatWasSavedIsLoaded()
		{
			await using var database = await PostgreSqlDatabase.CreateAsync(_cluster);
			await using var storage = database.CreateStorage();
			Assert.Equal(SaveDataStatus.Ok, (await storage.SaveAsync("deep", Nested(1000), CancellationToken.None)).Status);
			var loaded = await storage.LoadAsync("deep", CancellationToken.None);
			Assert.Equal(SaveDataStatus.Ok, loaded.Status);
			Assert.Equal(Nested(1000).ToJsonString(), loaded.Value!.ToJsonString().Replace(" ", ""));
		}

		[Fact]
		public async Task ConcurrentSavesOfOneKeyAreOneSaveEventEach()
		{
			await using var database = await PostgreSqlDatabase.CreateAsync(_cluster);
			await using var storage = database.CreateStorage();
			var results = await Task.WhenAll(Enumerable.Range(0, 16).Select(index => storage.SaveAsync("key", index, CancellationToken.None)));
			Assert.All(results, result => Assert.Equal(SaveDataStatus.Ok, result.Status));
			var state = await database.SnapshotAsync();
			Assert.Equal(16, state.SaveEvents.Count);
			Assert.Contains(Assert.Single(state.Current).SaveId, state.SaveEvents.Keys);
		}

		// #endregion

		// #region state.initial_read

		private const string Table = "00000000-0000-4000-8000-70000000000a";
		private const string Row = "00000000-0000-4000-8000-d0000000000a";

		private static string ColumnId(int index) => $"00000000-0000-4000-8000-c000000000{index:x2}";

		/// <summary>Every kind of App Editer.md 8. with the JSON representation of the generated Table API.</summary>
		private static readonly (string Kind, string? Element, string Sql, string Literal, string Json)[] Kinds =
		{
			("uuid", null, "UUID", "'00000000-0000-4000-8000-ABCDEF000001'", "\"00000000-0000-4000-8000-abcdef000001\""),
			("text", null, "TEXT", "'a\"b'", "\"a\\u0022b\""),
			("enum", null, "TEXT", "'fire'", "\"fire\""),
			("int", null, "BIGINT", "9007199254740991", "9007199254740991"),
			("double", null, "DOUBLE PRECISION", "0.1", "0.1"),
			("bool", null, "BOOLEAN", "true", "true"),
			("date", null, "DATE", "'2026-02-03'", "\"2026-02-03\""),
			("timestamp", null, "TIMESTAMPTZ", "'2026-02-03T09:00:00.25+09:00'", "\"2026-02-03T00:00:00.25Z\""),
			("timestamp", null, "TIMESTAMPTZ", "'2026-02-03T00:00:00Z'", "\"2026-02-03T00:00:00Z\""),
			("json", null, "JSONB", "'[1, null]'", "[1,null]"),
			("text", null, "TEXT", "NULL", "null"),
			("array", "int", "BIGINT[]", "'{3,1}'", "[3,1]"),
			("array", "text", "TEXT[]", "'{a,\"\"}'", "[\"a\",\"\"]"),
			("array", "enum", "TEXT[]", "'{}'", "[]"),
			("array", "bool", "BOOLEAN[]", "'{t,f}'", "[true,false]"),
			("array", "double", "DOUBLE PRECISION[]", "'{1.5}'", "[1.5]"),
			("array", "uuid", "UUID[]", "'{00000000-0000-4000-8000-000000000001}'", "[\"00000000-0000-4000-8000-000000000001\"]"),
			("array", "date", "DATE[]", "'{2026-02-03}'", "[\"2026-02-03\"]"),
			("array", "timestamp", "TIMESTAMPTZ[]", "'{2026-02-03T00:00:00Z}'", "[\"2026-02-03T00:00:00Z\"]"),
		};

		private static string DefinitionOf(string schema, string name, IEnumerable<(string Kind, string? Element)> kinds) => new JsonObject
		{
			["tables"] = new JsonArray(new JsonObject
			{
				["uuid"] = Table, ["schema"] = schema, ["name"] = name,
				["columns"] = new JsonArray(kinds.Select((column, index) => (JsonNode)new JsonObject { ["uuid"] = ColumnId(index), ["name"] = $"C\"{index}", ["kind"] = column.Kind, ["elementKind"] = column.Element }).ToArray()),
			}),
		}.ToJsonString();

		[Fact]
		public async Task EveryColumnKindIsReadAsItsJsonValue()
		{
			await using var database = await PostgreSqlDatabase.CreateAsync(_cluster);
			await database.ExecuteAsync($"CREATE SCHEMA items; CREATE TABLE items.\"T\"\"1\" (uuid UUID PRIMARY KEY{string.Concat(Kinds.Select((kind, index) => $", \"C\"\"{index}\" {kind.Sql}"))}); "
				+ $"INSERT INTO items.\"T\"\"1\" VALUES ('{Row}'{string.Concat(Kinds.Select(kind => ", " + kind.Literal))})");
			await using var storage = new PostgreSqlStorage(NpgsqlDataSource.Create(database.ConnectionString), () => PostgreSqlTableLayout.Parse(DefinitionOf("items", "T\"1", Kinds.Select(kind => (kind.Kind, kind.Element)))));
			// Machine Identities are case-insensitive; the result is keyed by the address that was asked for.
			var addresses = Kinds.Select((_, index) => new StateAddress(Table.ToUpperInvariant(), Row.ToUpperInvariant(), ColumnId(index).ToUpperInvariant())).ToArray();
			var result = await storage.ReadAsync(addresses, CancellationToken.None);
			Assert.Null(result.Diagnostics);
			Assert.Equal(Kinds.Select(kind => kind.Json), addresses.Select(address => result.Values[address]?.ToJsonString() ?? "null"));
			// A Host reads any number as binary64.
			Assert.Equal(9007199254740991d, result.Values[addresses[3]]!.GetValue<double>());

			var unknown = new[] { new StateAddress(Row, Row, ColumnId(0)), new StateAddress(Table, "not-a-uuid", ColumnId(0)), new StateAddress(Table, Row, Row), new StateAddress(Table, Table, ColumnId(0)) };
			var missing = await storage.ReadAsync(unknown.Append(addresses[0]).ToArray(), CancellationToken.None);
			Assert.Equal(SaveDataStatus.NotFound, missing.Status);
			Assert.Equal(unknown, missing.Missing);
			Assert.Equal(SaveDataStatus.Ok, (await storage.ReadAsync(Array.Empty<StateAddress>(), CancellationToken.None)).Status);
		}

		[Fact]
		public async Task ATableOrDefinitionThatCannotBeReadIsFailed()
		{
			await using var database = await PostgreSqlDatabase.CreateAsync(_cluster);
			await database.ExecuteAsync($"CREATE SCHEMA items; CREATE TABLE items.nan (uuid UUID PRIMARY KEY, \"C\"\"0\" DOUBLE PRECISION); INSERT INTO items.nan VALUES ('{Row}', 'NaN')");
			var kinds = new[] { ("double", (string?)null) };
			var cases = new (Func<PostgreSqlTableLayout> Layout, string Reason)[]
			{
				(() => PostgreSqlTableLayout.Parse(DefinitionOf("items", "absent", kinds)), "the schema or the privileges do not match (SQLSTATE 42P01)"),
				(() => PostgreSqlTableLayout.Parse(DefinitionOf("items", "nan", kinds)), "a stored number is not a JSON value"),
				(() => PostgreSqlTableLayout.Load(Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString())), "application.definition.json cannot be read"),
				(() => PostgreSqlTableLayout.Parse("{}"), "application.definition.json has no valid tables"),
				(() => PostgreSqlTableLayout.Parse("{"), "application.definition.json has no valid tables"),
			};
			foreach (var (layout, reason) in cases)
			{
				await using var storage = new PostgreSqlStorage(NpgsqlDataSource.Create(database.ConnectionString), layout);
				var result = await storage.ReadAsync(new[] { new StateAddress(Table, Row, ColumnId(0)) }, CancellationToken.None);
				AssertFailed($"postgresql: initial_read failed: {reason}", result.Status, result.Diagnostics);
			}
		}

		// #endregion

		// #region Registration and dependencies

		private static ServiceProvider Register(string? connectionString)
		{
			var services = new ServiceCollection();
			var values = new Dictionary<string, string?> { ["ConnectionStrings:Application"] = connectionString };
			services.AddSingleton<IConfiguration>(new ConfigurationBuilder().AddInMemoryCollection(values).Build());
			return services.AddPrimitivePostgreSqlStorage().BuildServiceProvider();
		}

		[Fact]
		public async Task TheRegistrationConnectsWithTheApplicationConnectionString()
		{
			var entry = StorageVectors.Cases.First(item => item.File == "initial-state.json").Case;
			await using var database = await PostgreSqlDatabase.CreateAsync(_cluster, entry);
			var definition = Path.Combine(AppContext.BaseDirectory, "application.definition.json");
			await File.WriteAllTextAsync(definition, database.Definition);
			try
			{
				await using var provider = Register(database.ConnectionString);
				var saveData = provider.GetRequiredService<ISaveDataStorage>();
				var state = provider.GetRequiredService<IStateReader>();
				Assert.Same(saveData, state);
				Assert.Empty(await StorageVectors.RunAsync(entry, new StorageUnderTest(saveData, state, database.SnapshotAsync)));
				var descriptor = provider.GetRequiredService<StorageDescriptor>();
				Assert.Equal("postgresql", descriptor.Storage);
				Assert.Equal(new[] { StorageCapabilities.SaveDataSaveLoad, StorageCapabilities.StateInitialRead }, descriptor.Capabilities);
			}
			finally
			{
				File.Delete(definition);
			}
		}

		[Theory]
		[InlineData(null, "is not set")]
		[InlineData(" ", "is not set")]
		[InlineData("Host=h;Password=secret;secret=1", "is not a valid connection string")]
		[InlineData("Host=h;Port=secret", "is not a valid connection string")]
		public void WithoutAValidConnectionStringNoStorageIsCreated(string? connectionString, string reason)
		{
			using var provider = Register(connectionString);
			var error = Assert.Throws<InvalidOperationException>(() => provider.GetRequiredService<ISaveDataStorage>());
			Assert.Equal($"postgresql: ConnectionStrings__Application {reason}", error.Message);
			Assert.DoesNotContain("secret", error.ToString());
		}

		[Fact]
		public void TheLibraryReferencesThePortAndNpgsqlOnly()
		{
			var references = typeof(PostgreSqlStorage).Assembly.GetReferencedAssemblies().Select(reference => reference.Name!)
				.Where(name => !name.StartsWith("System.", StringComparison.Ordinal) && !name.StartsWith("Microsoft.Extensions.", StringComparison.Ordinal));
			Assert.Equal(new[] { "Npgsql", "PrimitiveAppEditor.StoragePort" }, references.OrderBy(name => name, StringComparer.Ordinal));
		}

		// #endregion
	}
}
