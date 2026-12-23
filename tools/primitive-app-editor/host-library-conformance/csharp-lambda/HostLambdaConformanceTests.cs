/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Host Conformance Vectors on host-lambda-csharp (library.host-lambda-csharp)
 *  Specification SSOT: docs/primitive-app-editor/AWS Lambda DynamoDB Library.md (4. Lambda Host, 8. Capability, 11. Verification)
 *  Boundary: Host Storage Library.md (4. Host Conformance Vectors), App Editer.md (31. Persistence Host, 31. Backend Runtime Host)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using Microsoft.Extensions.DependencyInjection;
using PrimitiveAppEditor.HostLibrary;
using PrimitiveAppEditor.HostLibrary.Lambda;
using PrimitiveAppEditor.Storage;
using PrimitiveAppEditor.Storage.DynamoDb;
using PrimitiveAppEditor.StorageConformance;
using PrimitiveApplication.Api;
using Xunit;
using static PrimitiveAppEditor.HostConformance.HostVectors;
using static PrimitiveAppEditor.HostConformance.LambdaApplication;

namespace PrimitiveAppEditor.HostConformance
{
	/// <summary>The function, its Storage and the Host it is compared with. The classes below run in parallel, each environment on its own ports.</summary>
	public static class LambdaApplication
	{
		public const string Dynamo = "dynamodb";
		public const string Reference = "reference";

		public static IEnumerable<object[]> EachStorage() => new[] { new object[] { Reference }, new object[] { Dynamo } };

		/// <summary>The variables of a function whose Storage is the reference adapter.</summary>
		public static Dictionary<string, string> With(ReferenceStorage reference, string parts = "save_data,state_reader,descriptor", string? capabilities = null, string storage = "postgresql") => new()
		{
			["PAE_TEST_REFERENCE"] = reference.Address,
			["PAE_TEST_PARTS"] = parts,
			["PAE_TEST_CAPABILITIES"] = capabilities ?? string.Join(",", InMemoryStorage.Descriptor.Capabilities),
			// The Host accepts a Storage of the Registry only, and the reference adapter is not in it: it takes the place of one.
			["PAE_TEST_STORAGE"] = storage,
		};

		public static Dictionary<string, string> With(DynamoDbTables tables) => new()
		{
			["PrimitiveStorage__DynamoDb__CurrentTable"] = tables.Current,
			["PrimitiveStorage__DynamoDb__LogTable"] = tables.Log,
			["PrimitiveStorage__DynamoDb__RowsTable"] = tables.Rows,
			["PrimitiveStorage__DynamoDb__ServiceUrl"] = DynamoDbLocal.Endpoint,
			["AWS_ACCESS_KEY_ID"] = DynamoDbLocal.AccessKey,
			["AWS_SECRET_ACCESS_KEY"] = DynamoDbLocal.SecretKey,
			["AWS_REGION"] = DynamoDbLocal.Region,
		};

		public sealed record Seeded(Dictionary<string, string> Variables, Func<Task<StorageState>> ReadAsync, Func<ValueTask> Dispose) : IAsyncDisposable
		{
			public ValueTask DisposeAsync() => Dispose();
		}

		public static async Task<Seeded> SeedAsync(string storage, JsonObject initial)
		{
			if (storage == Reference)
			{
				var reference = await ReferenceStorage.StartAsync(initial);
				return new Seeded(With(reference), () => Task.FromResult(reference.Snapshot()), reference.DisposeAsync);
			}
			var local = await DynamoDbLocal.CreateAsync(new JsonObject { ["initial"] = initial.DeepClone() });
			return new Seeded(With(local.Tables), local.SnapshotAsync, local.DisposeAsync);
		}

		/// <summary>Runs <paramref name="test"/> in an execution environment whose deployment has the Definition.</summary>
		public static async Task InLambda(JsonObject definition, IReadOnlyDictionary<string, string> variables, Func<ExecutionEnvironment, Task> test)
		{
			var path = Path.Combine(Path.GetTempPath(), $"pae-lambda-{Guid.NewGuid():N}.json");
			await File.WriteAllTextAsync(path, definition.ToJsonString());
			try
			{
				await using var environment = await ExecutionEnvironment.StartAsync(new Dictionary<string, string>(variables) { ["PrimitiveHost__DefinitionPath"] = path });
				await test(environment);
			}
			finally
			{
				File.Delete(path);
			}
		}

		public static Dictionary<string, string> And(Dictionary<string, string> variables, string name, string value) => new(variables) { [name] = value };

		/// <summary>The same Application on host-aspnetcore-csharp with the reference adapter.</summary>
		public static (InMemoryStorage Storage, Func<JsonObject, bool, Task<HostUnderTest>> Start) AspNetCore(JsonObject initial)
		{
			var storage = new InMemoryStorage();
			storage.Seed(StorageVectors.InitialOf(new JsonObject { ["initial"] = initial.DeepClone() }));
			return (storage, (definition, named) => HostUnderTest.StartAsync(definition, services =>
			{
				services.AddSingleton<ISaveDataStorage>(storage).AddSingleton<IStateReader>(storage).AddSingleton(InMemoryStorage.Descriptor);
				if (named)
				{
					services.AddSingleton<IPersistenceScopeProvider, QueryScope>();
				}
			}));
		}

		/// <summary>A response without the members that differ between two equal requests.</summary>
		public static string Answer((int Status, JsonObject Body) response)
		{
			response.Body.Remove("traceId");
			response.Body.Remove("time");
			return $"{response.Status} {Canonical(response.Body)}";
		}
	}

	public sealed class LambdaPersistenceVectorTests
	{
		public static IEnumerable<object[]> PersistenceCases() => Names("runtimeLibrary/persistence-vectors");

		[Fact]
		public void EveryVectorIsExecuted()
		{
			Assert.Equal(13, PersistenceCases().Count());
			Assert.Equal(9, LambdaInitTests.LoadCases().Count());
		}

		/// <summary>Every batch in an execution environment of its own: Results and Storage states equal the vectors and host-aspnetcore-csharp.</summary>
		[Theory]
		[MemberData(nameof(PersistenceCases))]
		public async Task PersistenceVector(string file, string name)
		{
			var entry = Case(file, name);
			var scope = entry["scope"]!["scope"]?.GetValue<string>();
			var named = Text(entry["scope"]!, "mode") == "named";
			var initial = entry["initial"]!.DeepClone().AsObject();
			initial["tables"] = new JsonArray();
			var target = Persistence + (scope is null ? "" : $"?user={Uri.EscapeDataString(scope)}");
			var batches = entry["batches"]!.AsArray();

			var responses = new List<string>();
			var (expected, start) = AspNetCore(initial);
			foreach (var batch in batches)
			{
				await using var host = await start(FrontendDefinition(batch!["requests"]!.AsArray()), named);
				responses.Add(Answer(await host.PostAsync(target, new JsonObject { ["requests"] = batch["requests"]!.DeepClone() }.ToJsonString())));
			}

			foreach (var adapter in new[] { Reference, Dynamo })
			{
				await using var storage = await SeedAsync(adapter, initial);
				for (var index = 0; index < batches.Count; index++)
				{
					var requests = batches[index]!["requests"]!.AsArray();
					await InLambda(FrontendDefinition(requests), named ? And(storage.Variables, "PAE_TEST_NAMED_SCOPE", "1") : storage.Variables, async environment =>
					{
						var response = await environment.PostAsync(target, new JsonObject { ["requests"] = requests.DeepClone() }.ToJsonString());
						if (response.Status == 200)
						{
							AssertJson(batches[index]!["results"], response.Body["results"], $"{adapter} [{index}]");
						}
						else
						{
							// The Frontend Persistence Host fails the whole batch.
							Assert.All(batches[index]!["results"]!.AsArray(), result => Assert.Equal("failed", Text(result!, "status")));
						}
						Assert.Equal(responses[index], Answer(response));
					});
				}
				var state = await storage.ReadAsync();
				var errors = new List<string>();
				StorageVectors.CompareState(state, StorageVectors.InitialOf(new JsonObject { ["initial"] = initial.DeepClone() }), entry["expect"]!.AsObject(), errors);
				Assert.True(errors.Count == 0, $"{adapter}\n  " + string.Join("\n  ", errors));
				Assert.Equal(Normalize(expected.Snapshot(), initial), Normalize(state, initial));
			}
		}
	}

	/// <summary>The INIT phase: Load vectors, capability verification and failures.</summary>
	public sealed class LambdaInitTests
	{
		public static IEnumerable<object[]> LoadCases() => Names("hostLibrary/vectors");

		/// <summary>The INIT phase fails: the function answers no invocation and its log has the reason.</summary>
		private static async Task AssertInitFails(JsonObject definition, IReadOnlyDictionary<string, string> variables, params string[] reasons)
			=> await InLambda(definition, variables, async environment =>
			{
				var log = await environment.FailedInitAsync();
				Assert.All(reasons, reason => Assert.Contains(reason, log));
				Assert.DoesNotContain(DynamoDbLocal.SecretKey, log);
				Assert.DoesNotContain(DynamoDbLocal.AccessKey, log);
			});

		[Theory]
		[MemberData(nameof(LoadCases))]
		public async Task LoadVector(string file, string name)
		{
			var entry = Case(file, name);
			string Join(string member) => string.Join(",", entry["storage"]![member]!.AsArray().Select(item => item!.GetValue<string>()));
			var (definition, initial) = RuntimeApplication("frontend", "backend");
			await using var reference = await ReferenceStorage.StartAsync(initial);
			var variables = With(reference, Join("registered"), Join("capabilities"));
			if (Text(entry["expect"]!, "load") == "started")
			{
				await InLambda(definition, variables, async environment =>
				{
					Assert.Equal(200, (await environment.GetAsync(State)).Status);
					Assert.Equal(200, (await environment.PostAsync(Frame, "{}")).Status);
					Assert.Equal(200, (await environment.PostAsync(Persistence, "{\"requests\":[]}")).Status);
				});
				Assert.Equal(1, reference.Reads);
				return;
			}
			var names = new Dictionary<string, string> { ["save_data"] = nameof(ISaveDataStorage), ["state_reader"] = nameof(IStateReader), ["descriptor"] = nameof(StorageDescriptor) };
			var unavailable = entry["expect"]!["unavailable"]!.AsArray().Select(part => part!.GetValue<string>()).Select(part => names.GetValueOrDefault(part, part));
			await AssertInitFails(definition, variables, unavailable.Append("host capability unavailable").ToArray());
			Assert.Equal(0, reference.Reads);
		}

		// #region INIT failures (4. / 8.)

		[Fact]
		public async Task OutsideLambdaTheFunctionStartsNoServer()
		{
			foreach (var (variables, missing) in new[]
			{
				(new Dictionary<string, string>(), "AWS_LAMBDA_RUNTIME_API"),
				(new Dictionary<string, string> { ["AWS_LAMBDA_FUNCTION_NAME"] = "function" }, "AWS_LAMBDA_RUNTIME_API"),
				(new Dictionary<string, string> { ["AWS_LAMBDA_RUNTIME_API"] = "127.0.0.1:1" }, "AWS_LAMBDA_FUNCTION_NAME"),
			})
			{
				using var process = Process.Start(ExecutionEnvironment.StartInfo(ExecutionEnvironment.Function, variables))!;
				var output = process.StandardOutput.ReadToEndAsync();
				var error = process.StandardError.ReadToEndAsync();
				Assert.True(process.WaitForExit(30000));
				Assert.NotEqual(0, process.ExitCode);
				Assert.Contains($"host-lambda-csharp: {missing} is not set", await error);
				Assert.DoesNotContain("Now listening", await output);
			}
		}

		[Fact]
		public async Task AStorageOutsideTheRegistryFailsTheInit()
		{
			var (definition, initial) = RuntimeApplication("backend");
			await using var reference = await ReferenceStorage.StartAsync(initial);
			await AssertInitFails(definition, With(reference, storage: "in-memory"), "storage 'in-memory' is not in the Storage Library Registry");
			Assert.Equal(0, reference.Reads);
		}

		[Fact]
		public async Task AMissingTableConfigurationFailsTheInit()
		{
			var (definition, _) = RuntimeApplication("backend");
			var variables = With(DynamoDbLocal.Names("none"));
			variables.Remove("PrimitiveStorage__DynamoDb__RowsTable");
			await AssertInitFails(definition, variables, "dynamodb: PrimitiveStorage__DynamoDb__RowsTable is not set");
		}

		/// <summary>Even for a Definition that needs neither the rows nor, at Load, the Save Data.</summary>
		[Theory]
		[InlineData("current", "CurrentTable")]
		[InlineData("log", "LogTable")]
		[InlineData("rows", "RowsTable")]
		public async Task AMissingTableFailsTheInit(string table, string variable)
		{
			await using var local = await DynamoDbLocal.CreateAsync(except: table);
			await AssertInitFails(RuntimeApplication("frontend").Definition, With(local.Tables), $"a configured table does not exist (ResourceNotFoundException): PrimitiveStorage__DynamoDb__{variable}");
			Assert.DoesNotContain(new[] { local.Tables.Current, local.Tables.Log, local.Tables.Rows }.Single(name => name.EndsWith($".{table}", StringComparison.Ordinal)), (await local.Client.ListTablesAsync()).TableNames);
		}

		[Fact]
		public async Task AnotherKeySchemaFailsTheInit()
		{
			await using var local = await DynamoDbLocal.CreateAsync();
			var tables = local.Tables with { Rows = local.Tables.Current };
			await AssertInitFails(RuntimeApplication("backend").Definition, With(tables), "the key schema of PrimitiveStorage__DynamoDb__RowsTable is 'key HASH S', not 't HASH S, r RANGE S'");
		}

		[Theory]
		[MemberData(nameof(LambdaApplication.EachStorage), MemberType = typeof(LambdaApplication))]
		public async Task AMissingRowFailsTheInit(string adapter)
		{
			var (definition, initial) = RuntimeApplication("backend");
			initial["tables"]![0]!["rows"] = new JsonArray();
			await using var storage = await SeedAsync(adapter, initial);
			await AssertInitFails(definition, storage.Variables, "Load rejected", "does not exist", SaveBinding);
		}

		[Fact]
		public async Task AnInvalidDefinitionFailsTheInit()
		{
			var (valid, initial) = RuntimeApplication("backend");
			await using var reference = await ReferenceStorage.StartAsync(initial);
			var broken = valid.DeepClone().AsObject();
			broken.Remove("bindings");
			await AssertInitFails(broken, With(reference), "Load rejected", "has no list functions or bindings.functions");
			var unknown = valid.DeepClone().AsObject();
			unknown["functions"]![0]!["executor"] = "Unknown";
			await AssertInitFails(unknown, With(reference), "Load rejected");
			// The deployment package of the tests has no application.definition.json.
			await using var environment = await ExecutionEnvironment.StartAsync(With(reference));
			Assert.Contains("application.definition.json cannot be read", await environment.FailedInitAsync());
		}

		// #endregion

		// #region Capability derivation (8.)

		[Fact]
		public void TheCapabilitiesAreDerivedFromTheDefinition()
		{
			string Required(JsonObject definition) => string.Join(" ", LambdaCapabilities.Required(PrimitiveHostDefinition.Parse(definition.ToJsonString())).Select(required => required.Capability));
			var (none, _) = RuntimeApplication();
			Assert.Equal("", Required(none));
			var (backend, _) = RuntimeApplication("backend");
			Assert.Equal("runtime.http runtime.in_process state.initial_read persistence.host savedata.save_load", Required(backend));
			var (frontend, _) = RuntimeApplication("frontend");
			Assert.Equal("persistence.endpoint persistence.host savedata.save_load", Required(frontend));
			var set = backend.DeepClone().AsObject();
			set["bindings"]!["functions"] = List(set["bindings"]!["functions"]!.AsArray().Where(binding => Text(binding!, "uuid") is not (SaveBinding or LoadSlot1 or LoadSlot2)));
			Assert.Equal("runtime.http runtime.in_process state.initial_read", Required(set));
		}

		[Fact]
		public void AnUnavailableCapabilityIsNamedWithItsContextAndLibrary()
		{
			var frontend = PrimitiveHostDefinition.Parse(RuntimeApplication("frontend").Definition.ToJsonString());
			var backend = PrimitiveHostDefinition.Parse(RuntimeApplication("backend").Definition.ToJsonString());
			LambdaCapabilities.Verify(backend, DynamoDbStorage.Descriptor);
			LambdaCapabilities.Verify(frontend, new StorageDescriptor(Dynamo, new[] { StorageCapabilities.SaveDataSaveLoad }));
			var reject = Assert.Throws<PrimitiveLambdaHostStartupException>(() => LambdaCapabilities.Verify(backend, new StorageDescriptor(Dynamo, new[] { StorageCapabilities.SaveDataSaveLoad })));
			Assert.Equal("host-lambda-csharp: host capability unavailable (context 'backend' capability 'state.initial_read' library 'storage-dynamodb-csharp')", reject.Message);
			reject = Assert.Throws<PrimitiveLambdaHostStartupException>(() => LambdaCapabilities.Verify(frontend, new StorageDescriptor("postgresql", new[] { StorageCapabilities.StateInitialRead })));
			Assert.Contains("capability 'savedata.save_load' library 'storage-postgresql-csharp'", reject.Message);
		}

		// #endregion
	}

	/// <summary>Invocations: the HTTP contract over payload 2.0 and the Runtime Instance of an execution environment.</summary>
	public sealed class LambdaInvocationTests
	{
		// #region HTTP contract (payload 2.0)

		/// <summary>State, frames, a frame reject and the Results in the next frame: the same transcript as host-aspnetcore-csharp.</summary>
		[Fact]
		public async Task FramesGiveTheResponsesOfTheAspNetCoreHost()
		{
			var (definition, initial) = RuntimeApplication("frontend", "backend");
			async Task<string> Transcript(Func<string, string, Task<(int, JsonObject)>> post, Func<string, Task<(int, JsonObject)>> get)
			{
				var lines = new List<string> { Answer(await get(State)) };
				foreach (var (path, body) in new[]
				{
					(Frame, "{\"input\":{\"save\":true}}"), (Frame, "{\"events\":[{\"key\":\"load\"}]}"), (Frame, "{\"progress\":0.5,\"input\":{\"amount\":1},\"events\":[{\"key\":\"load\"}]}"), (Frame, "{}"),
					(Frame, ""), (Frame, "{"), (Frame, "[]"), (Frame, "{\"time\":1}"), (Frame, "{\"persistence\":[]}"), (Frame, "{\"progress\":\"x\"}"),
					(Persistence, ""), (Persistence, "{}"), (Persistence, $"{{\"requests\":[{{\"binding_uuid\":\"{SaveBinding}\",\"operation\":\"save\",\"key\":\"slot9\",\"data\":1}}]}}"),
					(Persistence, $"{{\"requests\":[{{\"binding_uuid\":\"{SaveBinding}\",\"operation\":\"save\",\"key\":\"slot1\",\"data\":{{\"\u30ad\u30fc\":\"\U0001f600\"}}}},{{\"binding_uuid\":\"{LoadSlot1}\",\"operation\":\"load\",\"key\":\"slot1\"}}]}}"),
					("/api/runtime/state", "{}"),
				})
				{
					lines.Add($"{path} {body} -> {Answer(await post(path, body))}");
					lines.Add(Answer(await get(State)));
				}
				lines.Add(Answer(await get("/api/runtime/none")));
				return string.Join("\n", lines);
			}
			var (expectedStorage, start) = AspNetCore(initial);
			string expected;
			await using (var host = await start(definition, false))
			{
				expected = await Transcript(host.PostAsync, host.GetAsync);
			}
			Assert.Equal(new[] { "200", "422", "200", "200", "400", "400", "400", "400", "400", "422", "400", "400", "400", "200", "405" },
				expected.Split('\n').Where(line => line.Contains(" -> ")).Select(line => line.Split(" -> ")[1][..3]));
			foreach (var adapter in new[] { Reference, Dynamo })
			{
				await using var storage = await SeedAsync(adapter, initial);
				await InLambda(definition, storage.Variables, async environment => Assert.Equal(expected, await Transcript(environment.PostAsync, environment.GetAsync)));
				Assert.Equal(Normalize(expectedStorage.Snapshot(), initial), Normalize(await storage.ReadAsync(), initial));
			}
		}

		[Fact]
		public async Task AnyOtherEventIs400AndDoesNotReachTheRuntime()
		{
			var (definition, initial) = RuntimeApplication("backend");
			await using var reference = await ReferenceStorage.StartAsync(initial);
			await InLambda(definition, With(reference), async environment =>
			{
				var before = Answer(await environment.GetAsync(State));
				var body = "{\"input\":{\"save\":true}}";
				JsonObject Changed(Action<JsonObject> change)
				{
					var request = ExecutionEnvironment.Event("POST", Frame, body);
					change(request);
					return request;
				}
				foreach (var payload in new[]
				{
					// REST API payload 1.0.
					new JsonObject { ["version"] = "1.0", ["resource"] = Frame, ["path"] = Frame, ["httpMethod"] = "POST", ["headers"] = new JsonObject(), ["requestContext"] = new JsonObject { ["stage"] = "prod" }, ["body"] = body }.ToJsonString(),
					new JsonObject { ["path"] = Frame, ["httpMethod"] = "POST", ["body"] = body }.ToJsonString(),
					body, "{}", "[]", "null", "1", "\"2.0\"", "{", "{\"version\":2.0}", "{\"version\":\"2.0\"}",
					Changed(request => request["version"] = "2.1").ToJsonString(),
					Changed(request => request.Remove("rawPath")).ToJsonString(),
					Changed(request => request["rawPath"] = "api").ToJsonString(),
					Changed(request => request["requestContext"] = null).ToJsonString(),
					Changed(request => request["requestContext"]!.AsObject().Remove("http")).ToJsonString(),
					Changed(request => request["requestContext"]!["http"]!["method"] = "").ToJsonString(),
				})
				{
					var response = await environment.InvokeAsync(payload);
					Assert.True(response["statusCode"]?.GetValue<int>() == 400, $"{payload}: {response.ToJsonString()}");
					Assert.Equal("application/problem+json", Text(response["headers"]!, "Content-Type"));
					var problem = JsonNode.Parse(Text(response, "body"))!;
					Assert.Equal("Unsupported Lambda event.", Text(problem, "title"));
					Assert.Equal(400, problem["status"]!.GetValue<int>());
				}
				Assert.Equal(before, Answer(await environment.GetAsync(State)));
				Assert.Equal(0, reference.Saves);
				// The same request as payload 2.0, once as text and once in base64.
				Assert.Equal(200, (await environment.PostAsync(Frame, body)).Status);
				Assert.Equal(200, (await environment.SendAsync(ExecutionEnvironment.Event("POST", Frame, body, base64: true))).Status);
				Assert.Equal(2, reference.Saves);
			});
		}

		/// <summary>rawPath is the path of the HTTP contract; the Host takes no stage name away.</summary>
		[Fact]
		public async Task TheRawPathIsThePathWhateverTheStage()
		{
			var (definition, initial) = RuntimeApplication("backend");
			await using var reference = await ReferenceStorage.StartAsync(initial);
			await InLambda(definition, With(reference), async environment =>
			{
				JsonObject Staged(string stage, string path)
				{
					var request = ExecutionEnvironment.Event("GET", path, null);
					request["requestContext"]!["stage"] = stage;
					return request;
				}
				Assert.Equal(200, (await environment.SendAsync(Staged("api", State))).Status);
				Assert.Equal(200, (await environment.SendAsync(Staged("a", State))).Status);
				Assert.Equal(404, (await environment.SendAsync(Staged("prod", "/prod" + State))).Status);
				var differs = ExecutionEnvironment.Event("GET", State, null);
				differs["requestContext"]!["http"]!["path"] = "/other";
				Assert.Equal(200, (await environment.SendAsync(differs)).Status);
			});
		}

		/// <summary>An API Gateway authorizer or IAM caller is not a user of the Application, which registered its own authentication.</summary>
		[Fact]
		public async Task TheApplicationPolicyDecidesWhateverTheAuthorizerOfTheEvent()
		{
			var (definition, initial) = RuntimeApplication("frontend", "backend");
			await using var reference = await ReferenceStorage.StartAsync(initial);
			await InLambda(definition, And(With(reference), "PAE_TEST_AUTHENTICATED", "1"), async environment =>
			{
				foreach (var authorizer in new[]
				{
					null, "{\"jwt\":{\"claims\":{\"sub\":\"alice\"},\"scopes\":[]}}", "{\"lambda\":{\"user\":\"alice\"}}",
					"{\"iam\":{\"accountId\":\"1\",\"userArn\":\"arn:aws:iam::1:user/alice\",\"userId\":\"alice\"}}",
				})
				{
					foreach (var (method, path, body) in new[] { ("POST", Frame, "{\"input\":{\"save\":true}}"), ("GET", State, null), ("POST", Persistence, "{\"requests\":[]}") })
					{
						var request = ExecutionEnvironment.Event(method, path, body);
						request["requestContext"]!["authorizer"] = authorizer is null ? null : JsonNode.Parse(authorizer);
						Assert.True((await environment.SendAsync(request)).Status == 401, $"{path} {authorizer}");
					}
				}
			});
			Assert.Equal(0, reference.Saves);
		}

		[Fact]
		public async Task AFailedSaveReachesTheStorageOnce()
		{
			var (definition, initial) = RuntimeApplication("backend");
			await using var reference = await ReferenceStorage.StartAsync(initial, failSaves: true);
			await InLambda(definition, With(reference), async environment =>
			{
				var (status, frame) = await environment.PostAsync(Frame, "{\"input\":{\"save\":true}}");
				Assert.Equal(200, status);
				Assert.Equal("failed", Text(Assert.Single(frame["persistenceResults"]!.AsArray())!, "status"));
				Assert.Contains("in-memory: the disk is full", environment.Log);
			});
			Assert.Equal(1, reference.Saves);
		}

		// #endregion

		// #region Runtime Instance (instance_scope: execution_environment)

		[Theory]
		[MemberData(nameof(LambdaApplication.EachStorage), MemberType = typeof(LambdaApplication))]
		public async Task EachExecutionEnvironmentHasItsOwnInstanceAndAColdStartLoadsAgain(string adapter)
		{
			var (definition, initial) = RuntimeApplication("backend");
			await using var storage = await SeedAsync(adapter, initial);
			static JsonNode? SavedOf((int Status, JsonObject Body) state) => state.Body["entities"]![0]!["properties"]![Saved];
			await InLambda(definition, storage.Variables, first => InLambda(definition, storage.Variables, async second =>
			{
				Assert.Equal(200, (await first.PostAsync(Frame, "{\"input\":{\"save\":true}}")).Status);
				Assert.Equal(200, (await first.PostAsync(Frame, "{}")).Status);
				AssertJson("true", SavedOf(await first.GetAsync(State)));
				AssertJson("false", SavedOf(await second.GetAsync(State)));
				// The Save Data is shared: the second Instance loads what the first saved.
				var loaded = (await second.PostAsync(Frame, "{\"input\":{\"amount\":1},\"events\":[{\"key\":\"load\"}]}")).Body["persistenceResults"]!.AsArray().Single(result => Text(result!, "binding_uuid") == LoadSlot1);
				AssertJson("{\"hp\":80}", loaded!["value"]);
			}));
			await InLambda(definition, storage.Variables, async cold => AssertJson("false", SavedOf(await cold.GetAsync(State))));
			var state = await storage.ReadAsync();
			Assert.Equal(2, state.SaveEvents.Count);
			Assert.Equal(StorageVectors.InitialOf(new JsonObject { ["initial"] = initial.DeepClone() }).Values.ToDictionary(value => value.Key, value => Canonical(value.Value)),
				state.Values.ToDictionary(value => value.Key, value => Canonical(value.Value)));
		}

		// #endregion

		[Fact]
		public void TheHostReferencesNoStorageLibraryAndNoAwsSdkOfAStorage()
		{
			var references = typeof(PrimitiveLambdaHost).Assembly.GetReferencedAssemblies().Select(assembly => assembly.Name!)
				.Where(name => !name.StartsWith("System.", StringComparison.Ordinal) && !name.StartsWith("Microsoft.", StringComparison.Ordinal)).OrderBy(name => name, StringComparer.Ordinal);
			Assert.Equal(new[]
			{
				"Amazon.Lambda.APIGatewayEvents", "Amazon.Lambda.AspNetCoreServer", "Amazon.Lambda.AspNetCoreServer.Hosting", "Amazon.Lambda.Core", "Amazon.Lambda.RuntimeSupport",
				"PrimitiveAppEditor.HostAspNetCore", "PrimitiveAppEditor.StoragePort",
			}, references);
		}
	}
}
