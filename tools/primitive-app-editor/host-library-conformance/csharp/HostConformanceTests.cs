/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Host Conformance Vectors on host-aspnetcore-csharp (library.host-aspnetcore-csharp)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (4. Host Conformance Vectors, 8. Capability)
 *  Boundary: App Editer.md (31. Persistence Host Conformance Vectors, 31. Backend Runtime Host, 22. Runtime Contract)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using PrimitiveAppEditor.HostLibrary;
using PrimitiveAppEditor.PersistenceHost;
using PrimitiveAppEditor.PersistenceHostConformance;
using PrimitiveAppEditor.RuntimeLibrary;
using PrimitiveAppEditor.Storage;
using PrimitiveAppEditor.Storage.PostgreSql;
using PrimitiveAppEditor.StorageConformance;
using PrimitiveApplication.Api;
using Xunit;

namespace PrimitiveAppEditor.HostConformance
{
	[CollectionDefinition("postgres")]
	public sealed class PostgresCollection : ICollectionFixture<PostgresCluster>
	{
	}

	[Collection("postgres")]
	public sealed partial class HostConformanceTests
	{
		private const string Frame = "/api/runtime/frame";
		private const string State = "/api/runtime/state";
		private const string Persistence = "/api/runtime/persistence";

		private const string SaveBinding = "00000000-0000-4000-8000-d00000000051";
		private const string LoadSlot1 = "00000000-0000-4000-8000-d00000000052";
		private const string LoadSlot2 = "00000000-0000-4000-8000-d00000000053";
		private const string Saved = "00000000-0000-4000-8000-c00000000001";
		private const string Loaded = "00000000-0000-4000-8000-c00000000002";
		private const string Missing = "00000000-0000-4000-8000-c00000000003";
		private const string Amount = "00000000-0000-4000-8000-c00000000004";

		private static readonly string[] Adapters = { "in-memory", "postgresql" };

		private readonly PostgresCluster _cluster;

		private readonly BrowserHost _browser;

		public HostConformanceTests(PostgresCluster cluster, BrowserHost browser)
		{
			_cluster = cluster;
			_browser = browser;
		}

		// #region Vectors

		private static JsonObject Read(string path) => JsonNode.Parse(File.ReadAllText(Path.Combine(HostUnderTest.ContribDirectory, path)))!.AsObject();

		private static IEnumerable<(string File, JsonObject Case)> CasesOf(string directory)
			=> Directory.GetFiles(Path.Combine(HostUnderTest.ContribDirectory, directory), "*.json").OrderBy(path => path, StringComparer.Ordinal)
				.SelectMany(path => Read(path)["cases"]!.AsArray().Select(entry => ($"{directory}/{Path.GetFileName(path)}", entry!.AsObject())));

		private static IEnumerable<object[]> Names(string directory) => CasesOf(directory).Select(entry => new object[] { entry.File, Text(entry.Case, "name") });

		public static IEnumerable<object[]> PersistenceCases() => Names("runtimeLibrary/persistence-vectors");

		public static IEnumerable<object[]> LoadCases() => Names("hostLibrary/vectors");

		public static IEnumerable<object[]> EachAdapter() => Adapters.Select(adapter => new object[] { adapter });

		private static JsonObject Case(string file, string name) => Read(file)["cases"]!.AsArray().Select(entry => entry!.AsObject()).Single(entry => Text(entry, "name") == name);

		private static string Text(JsonNode node, string member) => node[member]!.GetValue<string>();

		private static JsonArray List(IEnumerable<JsonNode?> items) => new JsonArray(items.Select(item => item?.DeepClone()).ToArray());

		private static void AssertJson(string expected, JsonNode? actual) => AssertJson(JsonNode.Parse(expected), actual, "value");

		private static void AssertJson(JsonNode? expected, JsonNode? actual, string where)
			=> Assert.True(StorageVectors.JsonEquals(actual, expected), $"{where}\n  actual:   {actual?.ToJsonString() ?? "null"}\n  expected: {expected?.ToJsonString() ?? "null"}");

		// #endregion

		// #region Application Definition

		/// <summary>application.definition.json as the Build writes it: the row identity column has no uuid.</summary>
		private static JsonObject Definition(JsonArray tables, JsonArray functions, JsonArray bindings, params string[] contexts)
		{
			var declared = bindings.DeepClone().AsArray();
			foreach (var binding in declared)
			{
				binding!["execution"]!["contexts"] = List(contexts.Select(context => (JsonNode?)context));
			}
			return new JsonObject
			{
				["tables"] = List(tables.Select(table => (JsonNode?)new JsonObject
				{
					["uuid"] = Text(table!, "uuid"),
					["schema"] = "items",
					["name"] = Text(table!, "name"),
					["columns"] = List(table!["columns"]!.AsArray().Prepend(new JsonObject { ["uuid"] = null, ["name"] = "uuid", ["kind"] = "uuid" })),
				})),
				["functions"] = functions.DeepClone(),
				["bindings"] = new JsonObject { ["functions"] = declared, ["dependencies"] = new JsonArray(), ["renderers"] = new JsonArray() },
			};
		}

		/// <summary>The Definition and Storage of runtimeLibrary/vectors/persistence.json: Save slot1 on input; Load slot1, Load slot2 and Set on event.</summary>
		private static (JsonObject Definition, JsonObject Initial) RuntimeApplication(params string[] contexts)
		{
			var entry = Read("runtimeLibrary/vectors/persistence.json")["cases"]![0]!;
			var tables = entry["definition"]!["tables"]!.DeepClone().AsArray();
			foreach (var table in tables)
			{
				table!["rows"] = List(entry["initial_state"]!["entities"]!.AsArray().Where(entity => Text(entity!, "table_uuid") == Text(table, "uuid"))
					.Select(entity => (JsonNode?)new JsonObject { ["uuid"] = Text(entity!, "row_uuid"), ["values"] = entity!["properties"]!.DeepClone() }));
			}
			return (Definition(tables, entry["definition"]!["functions"]!.AsArray(), entry["definition"]!["bindings"]!.AsArray(), contexts),
				new JsonObject { ["savedata"] = new JsonArray(), ["current"] = new JsonArray(), ["tables"] = tables.DeepClone() });
		}

		/// <summary>A Definition whose frontend Save / Load Bindings are those the Requests of one vector batch name.</summary>
		private static JsonObject FrontendDefinition(JsonArray requests)
		{
			var (definition, _) = RuntimeApplication("frontend");
			var templates = definition["bindings"]!["functions"]!.AsArray();
			var bindings = requests.GroupBy(request => Text(request!, "binding_uuid")).Select(group =>
			{
				var named = Assert.Single(group.Select(request => (Operation: Text(request!, "operation"), Key: Text(request!, "key"))).Distinct());
				var binding = templates.Single(candidate => Text(candidate!, "uuid") == (named.Operation == "save" ? SaveBinding : LoadSlot1))!.DeepClone();
				binding["uuid"] = group.Key;
				binding["parameters"]!["key"]!["value"] = named.Key;
				return binding;
			}).ToArray();
			definition["bindings"]!["functions"] = List(bindings);
			return definition;
		}

		// #endregion

		[Fact]
		public void TheVectorsAreTheExpectedOnesAndEveryCaseIsExecuted()
		{
			Assert.Equal(13, PersistenceCases().Count());
			Assert.Equal(9, LoadCases().Count());
			Assert.Equal(new[] { "load.capability-missing", "load.port-missing", "load.started" },
				CasesOf("hostLibrary/vectors").SelectMany(entry => entry.Case["covers"]!.AsArray()).Select(id => id!.GetValue<string>()).Distinct().OrderBy(id => id, StringComparer.Ordinal));
		}

		/// <summary>In process, then through the endpoint: every batch gives the expected Results and both adapters end in the same Storage state.</summary>
		[Theory]
		[MemberData(nameof(PersistenceCases))]
		public async Task PersistenceVector(string file, string name)
		{
			var entry = Case(file, name);
			var scope = entry["scope"]!["scope"]?.GetValue<string>();
			var named = Text(entry["scope"]!, "mode") == "named";
			foreach (var overHttp in new[] { false, true })
			{
				var states = new List<string>();
				foreach (var adapter in Adapters)
				{
					var where = $"{adapter}, {(overHttp ? "endpoint" : "in process")}";
					var initial = entry["initial"]!.DeepClone().AsObject();
					initial["tables"] = new JsonArray();
					await using var storage = await SeededStorage.CreateAsync(adapter, _cluster, initial);
					foreach (var batch in entry["batches"]!.AsArray())
					{
						var requests = batch!["requests"]!.AsArray();
						await using var host = await HostUnderTest.StartAsync(FrontendDefinition(requests), services =>
						{
							storage.Register(services);
							if (named)
							{
								services.AddSingleton<IPersistenceScopeProvider, QueryScope>();
							}
						});
						AssertJson(batch["results"], overHttp ? await OverHttp(host, requests, named, scope) : await InProcess(host, requests, named, scope), where);
					}
					var state = await storage.ReadAsync();
					var errors = new List<string>();
					StorageVectors.CompareState(state, StorageVectors.InitialOf(new JsonObject { ["initial"] = initial.DeepClone() }), entry["expect"]!.AsObject(), errors);
					Assert.True(errors.Count == 0, $"{where}\n  " + string.Join("\n  ", errors));
					states.Add(Normalize(state, initial));
				}
				Assert.Equal(states[0], states[1]);
			}
		}

		private static async Task<JsonArray> InProcess(HostUnderTest host, JsonArray requests, bool named, string? scope)
		{
			var persistence = host.Services.GetRequiredService<RuntimePersistence>();
			Assert.Equal(named ? PersistenceScopeMode.Named : PersistenceScopeMode.Application, persistence.Mode);
			var resolved = persistence.ScopeOf(scope);
			var outcome = await persistence.Host.PerformAsync(requests.Select(request => request!.DeepClone().AsObject()).ToArray(), resolved);
			// Only a Request that reached no Storage operation has a Diagnostic.
			var refused = resolved.IsResolved ? requests.Count(request => Text(request!, "operation") == "save" && !request!.AsObject().ContainsKey("data")) : requests.Count;
			Assert.Equal(refused, outcome.Diagnostics.Count);
			return List(outcome.Results);
		}

		/// <summary>The Results as the Frontend Persistence Host has them: any response other than 200 fails the whole batch.</summary>
		private static async Task<JsonArray> OverHttp(HostUnderTest host, JsonArray requests, bool named, string? scope)
		{
			var (status, body) = await host.PostAsync(Persistence + (scope is null ? "" : $"?user={Uri.EscapeDataString(scope)}"), new JsonObject { ["requests"] = requests.DeepClone() }.ToJsonString());
			var valid = requests.All(request => Text(request!, "operation") == "load" || request!.AsObject().ContainsKey("data"));
			Assert.Equal(!valid ? 400 : named && !PersistenceScope.IsValid(scope) ? 403 : 200, status);
			return status == 200 ? body["results"]!.DeepClone().AsArray() : List(requests.Select(request => (JsonNode?)new JsonObject
			{
				["binding_uuid"] = Text(request!, "binding_uuid"),
				["operation"] = Text(request!, "operation"),
				["key"] = Text(request!, "key"),
				["status"] = "failed",
			}));
		}

		/// <summary>The state with every identity that is not an initial one written as new.</summary>
		private static string Normalize(StorageState state, JsonObject initial)
		{
			var kept = initial["savedata"]!.AsArray().Concat(initial["current"]!.AsArray()).Select(item => Guid.Parse(Text(item!, "uuid"))).ToHashSet();
			string Identity(Guid uuid) => kept.Contains(uuid) ? uuid.ToString() : "new";
			return string.Join("\n", state.SaveEvents.Keys.Select(Identity).Concat(state.Current.Select(row => $"{row.Key} {Identity(row.Uuid)} {Identity(row.SaveId)} {Canonical(row.Data)}")).OrderBy(line => line, StringComparer.Ordinal));
		}

		private static string Canonical(JsonNode? node) => node switch
		{
			null => "null",
			JsonObject members => "{" + string.Join(",", members.OrderBy(member => member.Key, StringComparer.Ordinal).Select(member => $"{member.Key}:{Canonical(member.Value)}")) + "}",
			JsonArray items => "[" + string.Join(",", items.Select(Canonical)) + "]",
			_ => node.ToJsonString(),
		};

		// #region Load (4. / 8.)

		private sealed class PartialStorage : ISaveDataStorage, IStateReader
		{
			private readonly InMemoryStorage _storage;

			public PartialStorage(InMemoryStorage storage) => _storage = storage;

			public int Reads { get; private set; }

			public int Saves { get; private set; }

			/// <summary>The number of reads that fail before the Storage answers.</summary>
			public int FailingReads { get; init; }

			public Func<SaveDataResult>? OnSave { get; init; }

			/// <summary>A save takes a moment and completes on another thread pool thread, as one over a network does.</summary>
			public bool Asynchronous { get; init; }

			private readonly TaskCompletionSource _saveStarted = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);

			public Task SaveStarted => _saveStarted.Task;

			public async Task<SaveDataResult> SaveAsync(string storedKey, JsonNode? data, CancellationToken cancellationToken)
			{
				Saves++;
				_saveStarted.TrySetResult();
				if (Asynchronous)
				{
					await Task.Delay(500, cancellationToken).ConfigureAwait(false);
				}
				return OnSave is null ? await _storage.SaveAsync(storedKey, data, cancellationToken) : OnSave();
			}

			public Task<SaveDataResult> LoadAsync(string storedKey, CancellationToken cancellationToken) => _storage.LoadAsync(storedKey, cancellationToken);

			public Task<StateReadResult> ReadAsync(IReadOnlyCollection<StateAddress> addresses, CancellationToken cancellationToken)
				=> ++Reads <= FailingReads ? Task.FromResult(StateReadResult.Failed("in-memory: not reachable")) : _storage.ReadAsync(addresses, cancellationToken);
		}

		private static PartialStorage Partial(JsonObject initial, int failingReads = 0, Func<SaveDataResult>? onSave = null, bool asynchronous = false)
		{
			var storage = new InMemoryStorage();
			storage.Seed(StorageVectors.InitialOf(new JsonObject { ["initial"] = initial.DeepClone() }));
			return new PartialStorage(storage) { FailingReads = failingReads, OnSave = onSave, Asynchronous = asynchronous };
		}

		private static void RegisterAll(IServiceCollection services, PartialStorage storage)
		{
			services.AddSingleton<ISaveDataStorage>(storage);
			services.AddSingleton<IStateReader>(storage);
			services.AddSingleton(InMemoryStorage.Descriptor);
		}

		/// <summary>The Host refuses to start and then refuses to publish its endpoints.</summary>
		private static async Task<PrimitiveHostStartupException> AssertRejected(JsonObject definition, Action<IServiceCollection> register)
		{
			await using var application = HostUnderTest.Build(definition, register);
			var reject = await Assert.ThrowsAsync<PrimitiveHostStartupException>(() => application.LoadPrimitiveHostAsync());
			Assert.Throws<PrimitiveHostStartupException>(() => application.MapPrimitiveHost());
			Assert.Empty(((IEndpointRouteBuilder)application).DataSources.SelectMany(source => source.Endpoints));
			return reject;
		}

		[Theory]
		[MemberData(nameof(LoadCases))]
		public async Task LoadVector(string file, string name)
		{
			var entry = Case(file, name);
			var registered = entry["storage"]!["registered"]!.AsArray().Select(part => part!.GetValue<string>()).ToHashSet();
			var capabilities = entry["storage"]!["capabilities"]!.AsArray().Select(capability => capability!.GetValue<string>()).ToArray();
			var (definition, initial) = RuntimeApplication("frontend", "backend");
			var storage = Partial(initial);
			void Register(IServiceCollection services)
			{
				if (registered.Contains("save_data"))
				{
					services.AddSingleton<ISaveDataStorage>(storage);
				}
				if (registered.Contains("state_reader"))
				{
					services.AddSingleton<IStateReader>(storage);
				}
				if (registered.Contains("descriptor"))
				{
					services.AddSingleton(new StorageDescriptor("in-memory", capabilities));
				}
			}
			if (Text(entry["expect"]!, "load") == "started")
			{
				await using var host = await HostUnderTest.StartAsync(definition, Register);
				Assert.Equal(new[] { Frame, Persistence, State }, host.Routes);
				Assert.Equal(1, storage.Reads);
				return;
			}
			var reject = await AssertRejected(definition, Register);
			var names = new Dictionary<string, string> { ["save_data"] = nameof(ISaveDataStorage), ["state_reader"] = nameof(IStateReader), ["descriptor"] = nameof(StorageDescriptor) };
			foreach (var part in entry["expect"]!["unavailable"]!.AsArray().Select(part => part!.GetValue<string>()))
			{
				Assert.Contains(names.GetValueOrDefault(part, part), reject.Message);
			}
			Assert.Contains("host capability unavailable", reject.Message);
			Assert.Equal(0, storage.Reads);
		}

		[Fact]
		public async Task TwoStoragesAreRejected()
		{
			var (definition, initial) = RuntimeApplication("backend");
			var reject = await AssertRejected(definition, services =>
			{
				RegisterAll(services, Partial(initial));
				services.AddSingleton(new StorageDescriptor("other", new[] { StorageCapabilities.SaveDataSaveLoad, StorageCapabilities.StateInitialRead }));
			});
			Assert.Contains("in-memory, other", reject.Message);
		}

		[Theory]
		[MemberData(nameof(EachAdapter))]
		public async Task AMissingRowRejectsTheLoadWithItsBindings(string adapter)
		{
			var (definition, initial) = RuntimeApplication("backend");
			initial["tables"]![0]!["rows"] = new JsonArray();
			await using var storage = await SeededStorage.CreateAsync(adapter, _cluster, initial);
			var reject = await AssertRejected(definition, storage.Register);
			Assert.Contains("does not exist", reject.Message);
			Assert.Contains(SaveBinding, reject.Message);
			Assert.Equal(RuntimeRejectKind.Load, Assert.IsType<RuntimeLibraryException>(reject.InnerException).Kind);
		}

		[Fact]
		public async Task ABrokenDefinitionRejectsTheLoad()
		{
			var (valid, initial) = RuntimeApplication("backend");
			foreach (var change in new Action<JsonObject>[]
			{
				definition => definition.Remove("bindings"),
				definition => definition["bindings"]!.AsObject().Remove("functions"),
				definition => definition["bindings"]!["functions"]![0]!["target"] = null,
				definition => definition["functions"]![0]!["executor"] = "Unknown",
			})
			{
				var definition = valid.DeepClone().AsObject();
				change(definition);
				var reject = await AssertRejected(definition, services => RegisterAll(services, Partial(initial)));
				Assert.Contains("Load rejected", reject.Message);
			}
		}

		[Fact]
		public async Task OnlyAFailedInitialReadIsRepeatedAndOnlyABoundedNumberOfTimes()
		{
			var (definition, initial) = RuntimeApplication("backend");
			var starting = Partial(initial, failingReads: 2);
			await using (await HostUnderTest.StartAsync(definition, services => RegisterAll(services, starting)))
			{
				Assert.Equal(3, starting.Reads);
			}
			var unreachable = Partial(initial, failingReads: int.MaxValue);
			Assert.Contains("in-memory: not reachable", (await AssertRejected(definition, services => RegisterAll(services, unreachable))).Message);
			Assert.Equal(3, unreachable.Reads);
			initial["tables"]![0]!["rows"] = new JsonArray();
			var missing = Partial(initial);
			await AssertRejected(definition, services => RegisterAll(services, missing));
			Assert.Equal(1, missing.Reads);
		}

		[Fact]
		public async Task OnlyTheEndpointsTheDefinitionNeedsArePublished()
		{
			foreach (var (context, routes, reads) in new[] { ("backend", new[] { Frame, State }, 1), ("frontend", new[] { Persistence }, 0) })
			{
				var (definition, initial) = RuntimeApplication(context);
				var storage = Partial(initial);
				await using var host = await HostUnderTest.StartAsync(definition, services => RegisterAll(services, storage));
				Assert.Equal(routes, host.Routes);
				Assert.Equal(reads, storage.Reads);
			}
		}

		// #endregion

		// #region Frame

		private static JsonNode? Property(JsonNode state, string column) => state["entities"]![0]!["properties"]![column];

		/// <summary>The same frames on both adapters give the same responses; the Results of frame N reach the targets in frame N+1.</summary>
		[Fact]
		public async Task FramesGiveTheSameResponsesOnBothAdapters()
		{
			var transcripts = new List<string>();
			foreach (var adapter in Adapters)
			{
				var (definition, initial) = RuntimeApplication("backend");
				await using var storage = await SeededStorage.CreateAsync(adapter, _cluster, initial);
				await using var host = await HostUnderTest.StartAsync(definition, storage.Register);
				var transcript = new List<string>();
				async Task<JsonObject> Request(string body, int expected)
				{
					var (status, response) = await host.PostAsync(Frame, body);
					Assert.Equal(expected, status);
					response.Remove("traceId");
					transcript.Add($"{status} {Canonical(response)}");
					return response;
				}
				async Task<JsonObject> StateOf()
				{
					var (status, state) = await host.GetAsync(State);
					Assert.Equal(200, status);
					Assert.True(state["time"]!.GetValue<double>() >= 0);
					state.Remove("time");
					transcript.Add(Canonical(state));
					return state;
				}

				var start = await StateOf();
				AssertJson($"{{\"{Saved}\":false,\"{Loaded}\":null,\"{Missing}\":{{\"v\":0}},\"{Amount}\":0}}", start["entities"]![0]!["properties"]);

				var first = await Request("{\"input\":{\"save\":true}}", 200);
				AssertJson($"[{{\"binding_uuid\":\"{SaveBinding}\",\"operation\":\"save\",\"key\":\"slot1\",\"data\":{{\"hp\":80}}}}]", first["persistence"]);
				AssertJson($"[{{\"binding_uuid\":\"{SaveBinding}\",\"operation\":\"save\",\"key\":\"slot1\",\"status\":\"ok\"}}]", first["persistenceResults"]);
				AssertJson("false", Property(await StateOf(), Saved));
				Assert.Single((await storage.ReadAsync()).SaveEvents);

				// Set has no amount: the frame is rejected, performs nothing and keeps the State and the pending Result.
				var before = Canonical(await StateOf());
				var rejected = await Request("{\"events\":[{\"key\":\"load\"}]}", 422);
				Assert.Equal("Frame rejected.", Text(rejected, "title"));
				Assert.Single(rejected["bindings"]!.AsArray());
				Assert.Equal(before, Canonical(await StateOf()));
				Assert.Single((await storage.ReadAsync()).SaveEvents);

				var third = await Request("{\"progress\":0.5,\"input\":{\"amount\":1},\"events\":[{\"key\":\"load\"}]}", 200);
				AssertJson($"[{{\"binding_uuid\":\"{SaveBinding}\",\"operation\":\"save\",\"key\":\"slot1\",\"status\":\"ok\"}},"
					+ $"{{\"binding_uuid\":\"{LoadSlot1}\",\"operation\":\"load\",\"key\":\"slot1\",\"status\":\"ok\",\"value\":{{\"hp\":80}}}},"
					+ $"{{\"binding_uuid\":\"{LoadSlot2}\",\"operation\":\"load\",\"key\":\"slot2\",\"status\":\"not_found\"}}]", third["persistenceResults"]);
				var state = await StateOf();
				AssertJson("true", Property(state, Saved));
				AssertJson("null", Property(state, Loaded));

				var fourth = await Request("{}", 200);
				AssertJson($"[{{\"binding_uuid\":\"{LoadSlot2}\",\"operation\":\"load\",\"key\":\"slot2\",\"status\":\"not_found\"}}]", fourth["diagnostics"]);
				state = await StateOf();
				AssertJson("{\"hp\":80}", Property(state, Loaded));
				AssertJson("{\"v\":0}", Property(state, Missing));

				// Lifecycle: the Runtime State is never written back; a new Host Loads the Initial State again.
				var stored = await storage.ReadAsync();
				Assert.Equal(StorageVectors.InitialOf(new JsonObject { ["initial"] = initial.DeepClone() }).Values.ToDictionary(value => value.Key, value => Canonical(value.Value)),
					stored.Values.ToDictionary(value => value.Key, value => Canonical(value.Value)));
				await using var restarted = await HostUnderTest.StartAsync(definition, storage.Register);
				AssertJson("false", Property((await restarted.GetAsync(State)).Body, Saved));
				transcripts.Add(string.Join("\n", transcript));
			}
			Assert.Equal(transcripts[0], transcripts[1]);
		}

		[Theory]
		[MemberData(nameof(EachAdapter))]
		public async Task ConcurrentFramesAreSerializedAndPerformEachRequestOnce(string adapter)
		{
			var (definition, initial) = RuntimeApplication("backend");
			await using var storage = await SeededStorage.CreateAsync(adapter, _cluster, initial);
			await using var host = await HostUnderTest.StartAsync(definition, storage.Register);
			var statuses = await Task.WhenAll(Enumerable.Range(0, 20).Select(async _ => (await host.PostAsync(Frame, "{\"input\":{\"save\":true}}")).Status));
			Assert.All(statuses, status => Assert.Equal(200, status));
			Assert.Equal(20, host.Services.GetRequiredService<BackendRuntimeHost>().Instance.Frames);
			var state = await storage.ReadAsync();
			Assert.Equal(20, state.SaveEvents.Count);
			Assert.Single(state.Current);
		}

		/// <summary>
		/// Waiting requests hold no thread pool thread: with a pool that cannot grow, the save of the running frame could otherwise
		/// never complete.
		/// </summary>
		[Theory]
		[InlineData(Frame)]
		[InlineData(State)]
		public async Task WaitingRequestsDoNotKeepASaveFromCompleting(string waiting)
		{
			var (definition, initial) = RuntimeApplication("backend");
			var storage = Partial(initial, asynchronous: true);
			await using var host = await HostUnderTest.StartAsync(definition, services => RegisterAll(services, storage));
			ThreadPool.GetMinThreads(out var minimum, out _);
			ThreadPool.GetMaxThreads(out var workers, out var ports);
			var limit = Math.Max(Math.Max(minimum, Environment.ProcessorCount), 2);
			using var finished = new ManualResetEventSlim();
			var starved = false;
			// A starved pool runs no timeout either, so a thread of its own ends the test.
			var watchdog = new Thread(() =>
			{
				starved = !finished.Wait(TimeSpan.FromSeconds(10));
				ThreadPool.SetMaxThreads(workers, ports);
			}) { IsBackground = true };
			Assert.True(ThreadPool.SetMaxThreads(limit, ports));
			watchdog.Start();
			try
			{
				var requests = new List<Task<(int Status, JsonObject Body)>> { host.PostAsync(Frame, "{\"input\":{\"save\":true}}") };
				await storage.SaveStarted;
				requests.AddRange(Enumerable.Range(0, limit * 4).Select(_ => waiting == Frame ? host.PostAsync(Frame, "{}") : host.GetAsync(State)));
				Assert.All(await Task.WhenAll(requests), response => Assert.Equal(200, response.Status));
			}
			finally
			{
				finished.Set();
				watchdog.Join();
			}
			Assert.False(starved);
		}

		[Fact]
		public async Task InvalidFrameBodiesAre400AndChangeNothing()
		{
			var (definition, initial) = RuntimeApplication("backend");
			var storage = Partial(initial);
			await using var host = await HostUnderTest.StartAsync(definition, services => RegisterAll(services, storage));
			foreach (var body in new[]
			{
				"", "{", "[]", "null", "{\"input\":[]}", "{\"events\":{}}", "{\"time\":1}", "{\"other\":1}",
				$"{{\"persistence\":[{{\"binding_uuid\":\"{SaveBinding}\",\"operation\":\"save\",\"key\":\"slot1\",\"status\":\"ok\"}}]}}",
			})
			{
				var (status, problem) = await host.PostAsync(Frame, body);
				Assert.True(status == 400, $"{body}: {status}");
				Assert.Equal("Invalid frame request body.", Text(problem, "title"));
			}
			Assert.Equal(422, (await host.PostAsync(Frame, "{\"progress\":\"x\"}")).Status);
			var instance = host.Services.GetRequiredService<BackendRuntimeHost>().Instance;
			Assert.Throws<ArgumentException>(() => instance.ExecuteFrame(new JsonObject { ["time"] = 1, ["progress"] = 0, ["persistence"] = new JsonArray() }));
			Assert.Equal(0, instance.Frames);
			Assert.Equal(0, storage.Saves);
		}

		[Theory]
		[MemberData(nameof(EachAdapter))]
		public async Task NamedModeSeparatesInstancesAndRefusesOneWithoutAScope(string adapter)
		{
			var (definition, initial) = RuntimeApplication("backend");
			await using var storage = await SeededStorage.CreateAsync(adapter, _cluster, initial);
			await using var host = await HostUnderTest.StartAsync(definition, services =>
			{
				storage.Register(services);
				services.AddSingleton<IPersistenceScopeProvider, QueryScope>();
			});
			// The default Instance has no scope, whatever the request says.
			var (status, frame) = await host.PostAsync(Frame + "?user=alice", "{\"input\":{\"save\":true}}");
			Assert.Equal(200, status);
			Assert.Equal("failed", Text(frame["persistenceResults"]![0]!, "status"));
			Assert.Contains("named mode has no valid scope", Text(Assert.Single(frame["diagnostics"]!.AsArray())!, "message"));
			Assert.Empty((await storage.ReadAsync()).SaveEvents);

			var runtime = host.Services.GetRequiredService<BackendRuntimeHost>();
			foreach (var user in new[] { "alice", "bob" })
			{
				var instance = await runtime.CreateInstanceAsync(user, CancellationToken.None);
				instance.ExecuteFrame(new JsonObject { ["time"] = 1, ["progress"] = 0, ["input"] = new JsonObject { ["save"] = true } });
			}
			Assert.Equal(new[] { "alice/slot1", "bob/slot1" }, (await storage.ReadAsync()).Current.Select(row => row.Key).OrderBy(key => key, StringComparer.Ordinal));
		}

		[Fact]
		public async Task AddPrimitivePostgreSqlStorageIsAllAnApplicationRegisters()
		{
			var (definition, initial) = RuntimeApplication("backend");
			await using var database = await PostgreSqlDatabase.CreateAsync(_cluster, new JsonObject { ["initial"] = initial.DeepClone() });
			// The adapter reads its table placement from the definition beside the executable.
			var path = Path.Combine(AppContext.BaseDirectory, PrimitiveHostDefinition.FileName);
			await File.WriteAllTextAsync(path, definition.ToJsonString());
			try
			{
				await using (var host = await HostUnderTest.StartAsync(definition, services => services.AddPrimitivePostgreSqlStorage(), connection: database.ConnectionString))
				{
					Assert.Equal(200, (await host.PostAsync(Frame, "{\"input\":{\"save\":true}}")).Status);
					Assert.Equal("slot1", Assert.Single((await database.SnapshotAsync()).Current).Key);
				}
				await using var unconfigured = HostUnderTest.Build(definition, services => services.AddPrimitivePostgreSqlStorage());
				await Assert.ThrowsAsync<InvalidOperationException>(() => unconfigured.LoadPrimitiveHostAsync());
				Assert.Throws<PrimitiveHostStartupException>(() => unconfigured.MapPrimitiveHost());
			}
			finally
			{
				File.Delete(path);
			}
		}

		[Fact]
		public async Task ApplicationModeRefusesANamedInstance()
		{
			var (definition, initial) = RuntimeApplication("backend");
			await using var host = await HostUnderTest.StartAsync(definition, services => RegisterAll(services, Partial(initial)));
			await Assert.ThrowsAsync<ArgumentException>(() => host.Services.GetRequiredService<BackendRuntimeHost>().CreateInstanceAsync("alice", CancellationToken.None));
		}

		// #endregion

		// #region Persistence endpoint

		private static string Batch(params string[] requests) => $"{{\"requests\":[{string.Join(",", requests)}]}}";

		private const string ValidSave = "{\"binding_uuid\":\"" + SaveBinding + "\",\"operation\":\"save\",\"key\":\"slot1\",\"data\":1}";

		[Fact]
		public async Task AnInvalidBatchIs400BeforeAnyStorageOperation()
		{
			var (definition, initial) = RuntimeApplication("frontend");
			var backendOnly = definition["bindings"]!["functions"]![2]!;
			backendOnly["execution"]!["contexts"] = new JsonArray("backend");
			var storage = Partial(initial);
			await using var host = await HostUnderTest.StartAsync(definition, services => RegisterAll(services, storage));
			foreach (var invalid in new[]
			{
				"", "[]", "{}", "{\"requests\":{}}", Batch(ValidSave, "1"),
				Batch(ValidSave, ValidSave.Replace(SaveBinding, "00000000-0000-4000-8000-d00000000099")),
				Batch(ValidSave, $"{{\"binding_uuid\":\"{LoadSlot2}\",\"operation\":\"load\",\"key\":\"slot2\"}}"),
				Batch(ValidSave, $"{{\"binding_uuid\":\"{LoadSlot1}\",\"operation\":\"save\",\"key\":\"slot1\",\"data\":1}}"),
				Batch(ValidSave, ValidSave.Replace("slot1", "slot9")),
				Batch(ValidSave, ValidSave.Replace(",\"data\":1", "")),
				Batch(ValidSave, $"{{\"binding_uuid\":\"{LoadSlot1}\",\"operation\":\"load\",\"key\":\"slot1\",\"data\":1}}"),
			})
			{
				var (status, problem) = await host.PostAsync(Persistence, invalid);
				Assert.True(status == 400, $"{invalid}: {status}");
				Assert.Equal("Invalid persistence request body.", Text(problem, "title"));
			}
			Assert.Equal(0, storage.Saves);
			Assert.Equal(200, (await host.PostAsync(Persistence, Batch(ValidSave))).Status);
			Assert.Equal(1, storage.Saves);
		}

		[Fact]
		public async Task TheScopeOfTheBodyIsNotReadAndAMissingScopeIs403()
		{
			var (definition, initial) = RuntimeApplication("frontend");
			var storage = Partial(initial);
			await using var host = await HostUnderTest.StartAsync(definition, services =>
			{
				RegisterAll(services, storage);
				services.AddSingleton<IPersistenceScopeProvider, QueryScope>();
			});
			var body = $"{{\"scope\":\"alice\",\"requests\":[{ValidSave.Replace("\"data\"", "\"scope\":\"alice\",\"data\"")}]}}";
			var (status, problem) = await host.PostAsync(Persistence, body);
			Assert.Equal(403, status);
			Assert.Equal("Persistence Scope is not available.", Text(problem, "title"));
			Assert.Equal(403, (await host.PostAsync(Persistence + "?user=a%2Fb", body)).Status);
			Assert.Equal(0, storage.Saves);
			Assert.Equal(200, (await host.PostAsync(Persistence + "?user=alice", body)).Status);
			Assert.Equal(1, storage.Saves);
		}

		[Fact]
		public async Task TheApplicationAuthorizationPolicyAppliesToEveryEndpoint()
		{
			var (definition, initial) = RuntimeApplication("frontend", "backend");
			var storage = Partial(initial);
			await using var host = await HostUnderTest.StartAsync(definition, services =>
			{
				RegisterAll(services, storage);
				services.AddAuthentication("cookie").AddCookie("cookie", options => options.Events.OnRedirectToLogin = context =>
				{
					context.Response.StatusCode = StatusCodes.Status401Unauthorized;
					return Task.CompletedTask;
				});
				services.AddAuthorization(options => options.FallbackPolicy = new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());
			});
			Assert.Equal(401, (await host.PostAsync(Frame, "{\"input\":{\"save\":true}}")).Status);
			Assert.Equal(401, (await host.GetAsync(State)).Status);
			Assert.Equal(401, (await host.PostAsync(Persistence, Batch(ValidSave))).Status);
			Assert.Equal(0, storage.Saves);
			Assert.Equal(0, host.Services.GetRequiredService<BackendRuntimeHost>().Instance.Frames);
		}

		private sealed class LogLines : ILoggerProvider, ILogger
		{
			public ConcurrentQueue<string> Lines { get; } = new ConcurrentQueue<string>();

			public ILogger CreateLogger(string categoryName) => this;

			public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

			public bool IsEnabled(LogLevel logLevel) => true;

			public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter) => Lines.Enqueue(formatter(state, exception));

			public void Dispose()
			{
			}
		}

		[Fact]
		public async Task AFailedSaveIsPerformedOnceAndTheNextRequestStillRuns()
		{
			var (definition, initial) = RuntimeApplication("frontend");
			var load = $"{{\"binding_uuid\":\"{LoadSlot1}\",\"operation\":\"load\",\"key\":\"slot1\"}}";
			foreach (var (onSave, logged) in new (Func<SaveDataResult>, bool)[]
			{
				(() => SaveDataResult.Failed("in-memory: the disk is full"), true),
				(() => throw new NotSupportedException("Password=secret"), false),
			})
			{
				var log = new LogLines();
				var storage = Partial(initial, onSave: onSave);
				await using var host = await HostUnderTest.StartAsync(definition, services => RegisterAll(services, storage), log);
				var (status, body) = await host.PostAsync(Persistence, Batch(ValidSave, load));
				Assert.Equal(200, status);
				Assert.Equal(new[] { "failed", "not_found" }, body["results"]!.AsArray().Select(result => Text(result!, "status")));
				Assert.Equal(1, storage.Saves);
				Assert.Contains(log.Lines, line => line.StartsWith("Persistence Scope: application (shared)", StringComparison.Ordinal));
				Assert.Equal(logged, log.Lines.Any(line => line.Contains("the disk is full")));
				Assert.DoesNotContain(log.Lines, line => line.Contains("secret"));

				var persistence = host.Services.GetRequiredService<RuntimePersistence>();
				var outcome = await persistence.Host.PerformAsync(new[] { JsonNode.Parse(ValidSave)!.AsObject() }, PersistenceScope.Application);
				Assert.Equal(logged ? 0 : 1, outcome.Diagnostics.Count);
				Assert.All(outcome.Diagnostics, diagnostic => Assert.DoesNotContain("secret", diagnostic.ToJsonString()));
			}
		}

		// #endregion

		[Fact]
		public void TheHostReferencesNoStorageLibrary()
		{
			var references = typeof(PrimitiveHost).Assembly.GetReferencedAssemblies().Select(assembly => assembly.Name!).ToArray();
			Assert.Contains("PrimitiveAppEditor.StoragePort", references);
			Assert.All(references, name => Assert.True(name is "PrimitiveAppEditor.StoragePort" or "netstandard" || name.StartsWith("System.", StringComparison.Ordinal)
				|| name.StartsWith("Microsoft.AspNetCore.", StringComparison.Ordinal) || name.StartsWith("Microsoft.Extensions.", StringComparison.Ordinal), name));
		}
	}
}
