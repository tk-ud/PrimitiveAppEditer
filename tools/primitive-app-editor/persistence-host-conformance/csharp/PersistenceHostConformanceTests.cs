/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Persistence Host Conformance, C# Host runner (build.persistence-host-backend)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Persistence Host: Storage Operation, Persistence Scope,
 *  Backend Persistence Host, Verification: Persistence Host Conformance Vectors)
 *  Boundary: App Editer.md (22. Persistence Request, 22. Persistence Result Reflection, 32. Runtime Save Data)
 *
 *  Reads the same runtimeLibrary/persistence-vectors/*.json as the Editor Host runner (persistenceHostConformance.test.ts) and runs
 *  every case with the PostgreSQL Persistence Host (runtimeLibrary/csharpPersistenceHost/) on a fresh real PostgreSQL database,
 *  without rewriting or skipping cases and without Host-specific expectations:
 *    results  = one Result per Request in Request order, compared by the 22. Runtime Conformance value rule
 *    refused  = a Request refused by the Persistence Scope reports a Diagnostic and performs no Storage Operation
 *    storage  = Save Event count, initial Save Events kept, every saveId references logs.savedata, current keys, data, and
 *               uuid / saveId as the kept literal or a Host-generated identity bound to its label
 *  Also runs the backend Runtime Instance bound to the Host (frame N Requests -> frame N+1 Results, frame reject performs
 *  nothing, external persistence refused, named scope without a scope).
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using Npgsql;
using NpgsqlTypes;
using PrimitiveAppEditor.PersistenceHost;
using PrimitiveAppEditor.PrimitiveLibrary;
using PrimitiveAppEditor.RuntimeLibrary;
using Xunit;

namespace PrimitiveAppEditor.PersistenceHostConformance
{
	[CollectionDefinition("postgres")]
	public sealed class PostgresCollection : ICollectionFixture<PostgresCluster>
	{
	}

	/// <summary>The Instance-side Persistence Host: the PostgreSQL Host under one Persistence Scope (same as the generated API's).</summary>
	internal sealed class ScopedPersistenceHost : IRuntimePersistenceHost
	{
		private readonly PostgresqlPersistenceHost _host;
		private readonly PersistenceScope _scope;

		public ScopedPersistenceHost(PostgresqlPersistenceHost host, PersistenceScope scope)
		{
			_host = host;
			_scope = scope;
		}

		public int Calls { get; private set; }

		public RuntimePersistenceOutcome Perform(IReadOnlyList<RuntimePersistenceRequest> requests)
		{
			Calls++;
			var outcome = _host.Perform(requests.Select(request => request.ToJson()).ToArray(), _scope);
			return new RuntimePersistenceOutcome(outcome.Results, outcome.Diagnostics);
		}
	}

	[Collection("postgres")]
	public sealed class PersistenceHostConformanceTests
	{
		/// <summary>The required cases of 31. Persistence Host Verification (persistenceHostConformanceRequiredCases).</summary>
		private static readonly string[] RequiredCases =
		{
			"save.new-key", "save.same-key-update", "save.different-keys",
			"load.ok", "load.not_found",
			"save.failed-rollback",
			"order.request-order", "order.repeated-save",
			"scope.application", "scope.named-key", "scope.named-refused",
		};

		private readonly PostgresCluster _cluster;

		public PersistenceHostConformanceTests(PostgresCluster cluster)
		{
			_cluster = cluster;
		}

		private static string LibraryDirectory => typeof(PersistenceHostConformanceTests).Assembly.GetCustomAttributes<AssemblyMetadataAttribute>()
			.Single(attribute => attribute.Key == "RuntimeLibraryDirectory").Value!;

		private static readonly Lazy<IReadOnlyList<(string File, JsonObject Raw)>> Vectors = new Lazy<IReadOnlyList<(string File, JsonObject Raw)>>(() =>
			Directory.GetFiles(Path.Combine(LibraryDirectory, "persistence-vectors"), "*.json")
				.OrderBy(path => Path.GetFileName(path), StringComparer.Ordinal)
				.Select(path => (Path.GetFileName(path), JsonNode.Parse(File.ReadAllText(path))!.AsObject()))
				.ToArray());

		public static IEnumerable<object[]> Cases()
			=> Vectors.Value.SelectMany(vector => vector.Raw["cases"]!.AsArray().Select(entry => new object[] { vector.File, entry!["name"]!.GetValue<string>() }));

		private static JsonObject Case(string file, string name)
			=> Vectors.Value.Single(vector => vector.File == file).Raw["cases"]!.AsArray().Select(entry => entry!.AsObject()).Single(entry => entry["name"]!.GetValue<string>() == name);

		// #region Comparison (22. Runtime Conformance value rule)

		private static bool IsNumber(JsonNode? node) => node is JsonValue && node.GetValueKind() == JsonValueKind.Number;

		private static bool Conforms(JsonNode? actual, JsonNode? expected)
		{
			if (expected is null || actual is null)
			{
				return expected is null && actual is null;
			}
			if (IsNumber(expected))
			{
				return IsNumber(actual) && actual.GetValue<double>() == expected.GetValue<double>();
			}
			if (expected is JsonArray expectedArray)
			{
				return actual is JsonArray actualArray && actualArray.Count == expectedArray.Count
					&& expectedArray.Select((item, index) => Conforms(actualArray[index], item)).All(ok => ok);
			}
			if (expected is JsonObject expectedObject)
			{
				if (actual is not JsonObject actualObject)
				{
					return false;
				}
				var keys = expectedObject.Select(member => member.Key).OrderBy(key => key, StringComparer.Ordinal).ToArray();
				var actualKeys = actualObject.Select(member => member.Key).OrderBy(key => key, StringComparer.Ordinal).ToArray();
				return keys.SequenceEqual(actualKeys) && keys.All(key => Conforms(actualObject[key], expectedObject[key]));
			}
			var kind = expected.GetValueKind();
			return kind == actual.GetValueKind() && (kind != JsonValueKind.String || string.Equals(expected.GetValue<string>(), actual.GetValue<string>(), StringComparison.Ordinal));
		}

		private static void AssertConforms(JsonNode? actual, JsonNode? expected, string where)
			=> Assert.True(Conforms(actual, expected), $"{where}\n  actual:   {actual?.ToJsonString() ?? "null"}\n  expected: {expected?.ToJsonString() ?? "null"}");

		// #endregion

		// #region Storage

		private sealed record CurrentRow(string Uuid, string SaveId, string Key, JsonNode? Data);

		private static void Seed(NpgsqlDataSource dataSource, JsonObject initial)
		{
			using var connection = dataSource.OpenConnection();
			foreach (var item in initial["savedata"]!.AsArray())
			{
				using var command = new NpgsqlCommand("INSERT INTO \"logs\".\"savedata\" (\"uuid\", \"timestamptz\") VALUES (@uuid, @timestamptz)", connection);
				command.Parameters.Add(new NpgsqlParameter("uuid", NpgsqlDbType.Uuid) { Value = Guid.Parse(item!["uuid"]!.GetValue<string>()) });
				command.Parameters.Add(new NpgsqlParameter("timestamptz", NpgsqlDbType.TimestampTz) { Value = DateTime.Parse(item["timestamptz"]!.GetValue<string>(), null, System.Globalization.DateTimeStyles.AdjustToUniversal | System.Globalization.DateTimeStyles.AssumeUniversal) });
				command.ExecuteNonQuery();
			}
			foreach (var item in initial["current"]!.AsArray())
			{
				using var command = new NpgsqlCommand("INSERT INTO \"registry\".\"current\" (\"uuid\", \"saveId\", \"key\", \"data\") VALUES (@uuid, @saveId, @key, @data)", connection);
				command.Parameters.Add(new NpgsqlParameter("uuid", NpgsqlDbType.Uuid) { Value = Guid.Parse(item!["uuid"]!.GetValue<string>()) });
				command.Parameters.Add(new NpgsqlParameter("saveId", NpgsqlDbType.Uuid) { Value = Guid.Parse(item["saveId"]!.GetValue<string>()) });
				command.Parameters.Add(new NpgsqlParameter("key", NpgsqlDbType.Text) { Value = item["key"]!.GetValue<string>() });
				command.Parameters.Add(new NpgsqlParameter("data", NpgsqlDbType.Jsonb) { Value = item["data"]?.ToJsonString() ?? "null" });
				command.ExecuteNonQuery();
			}
		}

		private static (IReadOnlyList<string> SaveEvents, IReadOnlyList<CurrentRow> Current) ReadStorage(NpgsqlDataSource dataSource)
		{
			using var connection = dataSource.OpenConnection();
			var events = new List<string>();
			using (var command = new NpgsqlCommand("SELECT \"uuid\" FROM \"logs\".\"savedata\"", connection))
			using (var reader = command.ExecuteReader())
			{
				while (reader.Read())
				{
					events.Add(reader.GetGuid(0).ToString());
				}
			}
			var current = new List<CurrentRow>();
			using (var command = new NpgsqlCommand("SELECT \"uuid\", \"saveId\", \"key\", \"data\"::text FROM \"registry\".\"current\"", connection))
			using (var reader = command.ExecuteReader())
			{
				while (reader.Read())
				{
					current.Add(new CurrentRow(reader.GetGuid(0).ToString(), reader.GetGuid(1).ToString(), reader.GetString(2), JsonNode.Parse(reader.GetString(3))));
				}
			}
			return (events, current);
		}

		/// <summary>The Storage comparison of persistenceHostConformance.ts (comparePersistenceHostConformanceStorage).</summary>
		private static IReadOnlyList<string> CompareStorage((IReadOnlyList<string> SaveEvents, IReadOnlyList<CurrentRow> Current) actual, JsonObject initial, JsonObject expect)
		{
			var errors = new List<string>();
			var expectedEvents = expect["save_events"]!.GetValue<int>();
			if (actual.SaveEvents.Count != expectedEvents)
			{
				errors.Add($"expected {expectedEvents} Save Events, got {actual.SaveEvents.Count}");
			}
			var events = new HashSet<string>(actual.SaveEvents, StringComparer.Ordinal);
			var initialEvents = initial["savedata"]!.AsArray().Select(item => item!["uuid"]!.GetValue<string>()).ToArray();
			foreach (var initialEvent in initialEvents.Where(uuid => !events.Contains(uuid)))
			{
				errors.Add($"initial Save Event '{initialEvent}' was removed");
			}
			foreach (var row in actual.Current.Where(row => !events.Contains(row.SaveId)))
			{
				errors.Add($"registry.current '{row.Key}' saveId '{row.SaveId}' does not reference a logs.savedata Save Event");
			}
			var expectedCurrent = expect["current"]!.AsArray().Select(item => item!.AsObject()).ToArray();
			var actualKeys = actual.Current.Select(row => row.Key).OrderBy(key => key, StringComparer.Ordinal).ToArray();
			var expectedKeys = expectedCurrent.Select(row => row["key"]!.GetValue<string>()).OrderBy(key => key, StringComparer.Ordinal).ToArray();
			if (!actualKeys.SequenceEqual(expectedKeys))
			{
				errors.Add($"expected registry.current keys [{string.Join(", ", expectedKeys)}], got [{string.Join(", ", actualKeys)}]");
			}
			var initialIdentities = new Dictionary<string, HashSet<string>>
			{
				["uuid"] = new HashSet<string>(initial["current"]!.AsArray().Select(item => item!["uuid"]!.GetValue<string>())),
				["saveId"] = new HashSet<string>(initialEvents),
			};
			var labels = new Dictionary<string, Dictionary<string, string>> { ["uuid"] = new Dictionary<string, string>(), ["saveId"] = new Dictionary<string, string>() };
			foreach (var row in expectedCurrent)
			{
				var key = row["key"]!.GetValue<string>();
				var found = actual.Current.FirstOrDefault(candidate => candidate.Key == key);
				if (found is null)
				{
					continue;
				}
				if (!Conforms(found.Data, row["data"]))
				{
					errors.Add($"registry.current '{key}' data: expected {row["data"]?.ToJsonString()}, got {found.Data?.ToJsonString()}");
				}
				foreach (var member in new[] { "uuid", "saveId" })
				{
					var expected = row[member];
					var value = member == "uuid" ? found.Uuid : found.SaveId;
					if (expected is JsonValue literal)
					{
						if (value != literal.GetValue<string>())
						{
							errors.Add($"registry.current '{key}' {member}: expected '{literal}', got '{value}'");
						}
						continue;
					}
					var label = expected!["new"]!.GetValue<string>();
					if (initialIdentities[member].Contains(value))
					{
						errors.Add($"registry.current '{key}' {member}: expected a new identity '{label}', got the initial '{value}'");
					}
					if (labels[member].TryGetValue(label, out var bound))
					{
						if (bound != value)
						{
							errors.Add($"registry.current '{key}' {member}: label '{label}' resolved to '{bound}' and '{value}'");
						}
					}
					else
					{
						foreach (var other in labels[member].Where(entry => entry.Value == value))
						{
							errors.Add($"registry.current '{key}' {member}: labels '{other.Key}' and '{label}' resolved to the same identity '{value}'");
						}
						labels[member][label] = value;
					}
				}
			}
			return errors;
		}

		private static PersistenceScope ScopeOf(JsonObject scope)
			=> scope["mode"]!.GetValue<string>() == "application" ? PersistenceScope.Application : PersistenceScope.Named(scope["scope"]?.GetValue<string>());

		// #endregion

		[Fact]
		public void EveryRequiredCaseIsCoveredAndEveryCaseIsExecuted()
		{
			var covered = Vectors.Value.SelectMany(vector => vector.Raw["cases"]!.AsArray()).SelectMany(entry => entry!["covers"]!.AsArray().Select(id => id!.GetValue<string>())).ToHashSet();
			Assert.Empty(RequiredCases.Where(id => !covered.Contains(id)));
			Assert.Empty(covered.Where(id => !RequiredCases.Contains(id)));
			Assert.Equal(new[] { "scope.json", "storage.json" }, Vectors.Value.Select(vector => vector.File).ToArray());
			Assert.Equal(13, Cases().Count());
		}

		[Theory]
		[MemberData(nameof(Cases))]
		public void VectorCase(string file, string name)
		{
			var entry = Case(file, name);
			var initial = entry["initial"]!.AsObject();
			var scope = ScopeOf(entry["scope"]!.AsObject());
			using var dataSource = _cluster.CreateDatabase();
			Seed(dataSource, initial);
			var host = new PostgresqlPersistenceHost(dataSource);
			var batches = entry["batches"]!.AsArray();
			for (var index = 0; index < batches.Count; index++)
			{
				var batch = batches[index]!.AsObject();
				var requests = batch["requests"]!.AsArray().Select(request => request!.DeepClone().AsObject()).ToArray();
				var outcome = host.Perform(requests, scope);
				AssertConforms(new JsonArray(outcome.Results.Select(result => (JsonNode?)result.DeepClone()).ToArray()), batch["results"], $"{file} / {name}: batch {index} Results");
				// A Request refused by the Persistence Scope reports a Diagnostic (in-process: status failed + diagnostics).
				Assert.Equal(scope.IsResolved ? 0 : requests.Length, outcome.Diagnostics.Count);
			}
			var errors = CompareStorage(ReadStorage(dataSource), initial, entry["expect"]!.AsObject());
			Assert.True(errors.Count == 0, $"{file} / {name}: Storage\n  " + string.Join("\n  ", errors));
		}

		// #region Backend Runtime Instance bound to the Persistence Host

		private const string SaveBinding = "00000000-0000-4000-8000-d00000000051";
		private const string LoadSlot1 = "00000000-0000-4000-8000-d00000000052";
		private const string LoadSlot2 = "00000000-0000-4000-8000-d00000000053";
		private const string Saved = "00000000-0000-4000-8000-c00000000001";
		private const string Loaded = "00000000-0000-4000-8000-c00000000002";
		private const string Missing = "00000000-0000-4000-8000-c00000000003";

		private static readonly Lazy<IReadOnlyDictionary<string, RuntimePrimitive>> Primitives = new Lazy<IReadOnlyDictionary<string, RuntimePrimitive>>(() =>
		{
			var implementations = new Dictionary<string, Func<PrimitiveArguments, PrimitiveKindBindings, JsonNode?>>(StringComparer.Ordinal);
			foreach (var executor in new[] { "Save", "Load", "Set" })
			{
				var type = typeof(PrimitiveSupport).Assembly.GetType($"PrimitiveAppEditor.PrimitiveLibrary.{executor}", throwOnError: true)!;
				var method = type.GetMethod("EvaluateArguments", BindingFlags.Public | BindingFlags.Static, new[] { typeof(PrimitiveArguments), typeof(PrimitiveKindBindings) })!;
				implementations[executor] = method.CreateDelegate<Func<PrimitiveArguments, PrimitiveKindBindings, JsonNode?>>();
			}
			return RuntimePrimitives.Create(implementations);
		});

		/// <summary>The Definition / Initial State of runtimeLibrary/vectors/persistence.json (Save slot1, Load slot1 / slot2, Set on event).</summary>
		private static (JsonNode Definition, JsonNode InitialState) PersistenceRuntime()
		{
			var vector = JsonNode.Parse(File.ReadAllText(Path.Combine(LibraryDirectory, "vectors", "persistence.json")))!;
			var entry = vector["cases"]![0]!;
			return (entry["definition"]!.DeepClone(), entry["initial_state"]!.DeepClone());
		}

		private static RuntimeInstance Instance(IRuntimePersistenceHost host)
		{
			var (definition, initialState) = PersistenceRuntime();
			return new RuntimeInstance(definition, initialState, new RuntimeLoadOptions(Primitives.Value), host);
		}

		private static JsonNode? Property(RuntimeInstance instance, string column) => instance.State["entities"]![0]!["properties"]![column]?.DeepClone();

		private static JsonObject Frame(double time, JsonObject? input = null, JsonArray? events = null)
		{
			var frame = new JsonObject { ["time"] = time, ["progress"] = 0 };
			if (input is not null)
			{
				frame["input"] = input;
			}
			if (events is not null)
			{
				frame["events"] = events;
			}
			return frame;
		}

		[Fact]
		public void InstanceRequestsOfFrameNArePerformedAfterTheCommitAndReflectedInFrameNPlus1()
		{
			using var dataSource = _cluster.CreateDatabase();
			var host = new ScopedPersistenceHost(new PostgresqlPersistenceHost(dataSource), PersistenceScope.Application);
			var instance = Instance(host);
			Assert.True(instance.HasPersistenceHost);

			// frame 1: Save slot1 issues a Request; the Host performs it after the commit; the target changes only in frame 2.
			var first = instance.ExecuteFrame(Frame(1, new JsonObject { ["save"] = true }));
			AssertConforms(first.ToJson()["persistence"], JsonNode.Parse($"[{{\"binding_uuid\":\"{SaveBinding}\",\"operation\":\"save\",\"key\":\"slot1\",\"data\":{{\"hp\":80}}}}]"), "frame 1 Requests");
			AssertConforms(first.ToJson()["persistenceResults"], JsonNode.Parse($"[{{\"binding_uuid\":\"{SaveBinding}\",\"operation\":\"save\",\"key\":\"slot1\",\"status\":\"ok\"}}]"), "frame 1 Results");
			AssertConforms(Property(instance, Saved), JsonValue.Create(false), "Save target unchanged in the Request frame");
			var storage = ReadStorage(dataSource);
			Assert.Single(storage.SaveEvents);
			AssertConforms(storage.Current.Single(row => row.Key == "slot1").Data, JsonNode.Parse("{\"hp\":80}"), "registry.current slot1");

			// frame 2 (rejected: the Set binding has no amount input): nothing is performed and the pending Result is kept.
			var pending = instance.PendingPersistenceResults;
			Assert.Throws<RuntimeLibraryException>(() => instance.ExecuteFrame(Frame(2, events: new JsonArray(new JsonObject { ["key"] = "load" }))));
			Assert.Single(ReadStorage(dataSource).SaveEvents);
			AssertConforms(new JsonArray(instance.PendingPersistenceResults.Select(result => (JsonNode?)result).ToArray()), new JsonArray(pending.Select(result => (JsonNode?)result.DeepClone()).ToArray()), "pending Results kept after a frame reject");
			Assert.Equal(1, host.Calls);

			// frame 3: the Save Result is reflected (true); Save / Load slot1 / Load slot2 are issued and performed in Request Order.
			var third = instance.ExecuteFrame(Frame(3, new JsonObject { ["amount"] = 1 }, new JsonArray(new JsonObject { ["key"] = "load" })));
			AssertConforms(Property(instance, Saved), JsonValue.Create(true), "Save ok reflected in the next frame");
			AssertConforms(third.ToJson()["persistenceResults"], JsonNode.Parse(
				$"[{{\"binding_uuid\":\"{SaveBinding}\",\"operation\":\"save\",\"key\":\"slot1\",\"status\":\"ok\"}}," +
				$"{{\"binding_uuid\":\"{LoadSlot1}\",\"operation\":\"load\",\"key\":\"slot1\",\"status\":\"ok\",\"value\":{{\"hp\":80}}}}," +
				$"{{\"binding_uuid\":\"{LoadSlot2}\",\"operation\":\"load\",\"key\":\"slot2\",\"status\":\"not_found\"}}]"), "frame 3 Results in Request Order");
			AssertConforms(Property(instance, Loaded), JsonValue.Create<object?>(null), "Load target unchanged in the Request frame");
			Assert.Equal(2, ReadStorage(dataSource).SaveEvents.Count);

			// frame 4: Load ok -> value; not_found -> target unchanged + diagnostics; no new Request.
			var fourth = instance.ExecuteFrame(Frame(4));
			AssertConforms(Property(instance, Loaded), JsonNode.Parse("{\"hp\":80}"), "Load ok reflected");
			AssertConforms(Property(instance, Missing), JsonNode.Parse("{\"v\":0}"), "Load not_found leaves the target");
			AssertConforms(fourth.ToJson()["diagnostics"], JsonNode.Parse($"[{{\"binding_uuid\":\"{LoadSlot2}\",\"operation\":\"load\",\"key\":\"slot2\",\"status\":\"not_found\"}}]"), "frame 4 diagnostics");
			AssertConforms(fourth.ToJson()["persistenceResults"], new JsonArray(), "frame 4 has no Request");
			// Committed frames 1, 3 and 4 each handed their Requests to the Host once; the rejected frame did not.
			Assert.Equal(3, instance.Frames);
			Assert.Equal(3, host.Calls);
		}

		[Fact]
		public void InstanceWithAPersistenceHostRefusesAnExternalPersistence()
		{
			using var dataSource = _cluster.CreateDatabase();
			var host = new ScopedPersistenceHost(new PostgresqlPersistenceHost(dataSource), PersistenceScope.Application);
			var instance = Instance(host);
			var frame = Frame(1);
			frame["persistence"] = JsonNode.Parse($"[{{\"binding_uuid\":\"{SaveBinding}\",\"operation\":\"save\",\"key\":\"slot1\",\"status\":\"ok\"}}]");
			Assert.Throws<ArgumentException>(() => instance.ExecuteFrame(frame));
			Assert.Throws<ArgumentException>(() => instance.ExecuteFrame(new RuntimeFrameInput(1, 0, persistence: new JsonNode?[] { JsonNode.Parse("{}") })));
			Assert.Equal(0, instance.Frames);
			Assert.Equal(0, host.Calls);
			AssertConforms(Property(instance, Saved), JsonValue.Create(false), "Runtime State unchanged");
			// Without a Persistence Host the caller still passes the Results (Runtime Conformance runners).
			var (definition, initialState) = PersistenceRuntime();
			var plain = new RuntimeInstance(definition, initialState, new RuntimeLoadOptions(Primitives.Value));
			Assert.False(plain.HasPersistenceHost);
			plain.ExecuteFrame(frame);
			AssertConforms(Property(plain, Saved), JsonValue.Create(true), "external Result applied without a Host");
			Assert.Null(plain.ExecuteFrame(Frame(2)).PersistenceResults);
		}

		[Fact]
		public void NamedModeInstanceWithoutAScopeFailsWithDiagnosticsAndNoStorageOperation()
		{
			using var dataSource = _cluster.CreateDatabase();
			var instance = Instance(new ScopedPersistenceHost(new PostgresqlPersistenceHost(dataSource), PersistenceScope.Named(null)));
			var first = instance.ExecuteFrame(Frame(1, new JsonObject { ["save"] = true }));
			AssertConforms(first.ToJson()["persistenceResults"], JsonNode.Parse($"[{{\"binding_uuid\":\"{SaveBinding}\",\"operation\":\"save\",\"key\":\"slot1\",\"status\":\"failed\"}}]"), "refused Save");
			var diagnostic = Assert.Single(first.Diagnostics);
			Assert.Equal(SaveBinding, diagnostic["binding_uuid"]!.GetValue<string>());
			Assert.Contains("named mode has no valid scope", diagnostic["message"]!.GetValue<string>());
			var storage = ReadStorage(dataSource);
			Assert.Empty(storage.SaveEvents);
			Assert.Empty(storage.Current);
			instance.ExecuteFrame(Frame(2));
			AssertConforms(Property(instance, Saved), JsonValue.Create(false), "Save failed reflected as false");

			// A named scope stores scope + '/' + key.
			var scoped = Instance(new ScopedPersistenceHost(new PostgresqlPersistenceHost(dataSource), PersistenceScope.Named("alice")));
			scoped.ExecuteFrame(Frame(1, new JsonObject { ["save"] = true }));
			Assert.Equal(new[] { "alice/slot1" }, ReadStorage(dataSource).Current.Select(row => row.Key).ToArray());
		}

		[Fact]
		public async Task ConcurrentFramesOfOneInstancePerformEachRequestExactlyOnce()
		{
			using var dataSource = _cluster.CreateDatabase();
			var host = new ScopedPersistenceHost(new PostgresqlPersistenceHost(dataSource), PersistenceScope.Application);
			var instance = Instance(host);
			await Task.WhenAll(Enumerable.Range(0, 20).Select(index => Task.Run(() => instance.ExecuteFrame(Frame(index, new JsonObject { ["save"] = true })))));
			Assert.Equal(20, instance.Frames);
			Assert.Equal(20, host.Calls);
			var storage = ReadStorage(dataSource);
			Assert.Equal(20, storage.SaveEvents.Count);
			Assert.Single(storage.Current);
		}

		// #endregion
	}
}
