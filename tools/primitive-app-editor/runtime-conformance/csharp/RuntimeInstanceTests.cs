/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - C# Runtime Library: backend Runtime Instance and layout (runtime.library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Generated Function Runtime: Backend Runtime Host /
 *  Runtime Instance, 31. Runtime Library: csharp = .NET standard library only)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using PrimitiveAppEditor.PrimitiveLibrary;
using PrimitiveAppEditor.RuntimeLibrary;
using Xunit;

namespace PrimitiveAppEditor.RuntimeConformance
{
	public sealed class RuntimeInstanceTests
	{
		private const string T = "00000000-0000-4000-8000-a00000000001";
		private const string R = "00000000-0000-4000-8000-b00000000001";
		private const string C1 = "00000000-0000-4000-8000-c00000000001";
		private const string C2 = "00000000-0000-4000-8000-c00000000002";
		private const string C3 = "00000000-0000-4000-8000-c00000000003";
		private const string FSet = "00000000-0000-4000-8000-f00000000001";
		private const string FTrigger = "00000000-0000-4000-8000-f00000000002";
		private const string BTime = "00000000-0000-4000-8000-d00000000001";
		private const string BInput = "00000000-0000-4000-8000-d00000000002";
		private const string BEvent = "00000000-0000-4000-8000-d00000000003";

		private static string LibraryDirectory => typeof(RuntimeInstanceTests).Assembly.GetCustomAttributes<AssemblyMetadataAttribute>()
			.Single(attribute => attribute.Key == "RuntimeLibraryDirectory").Value!;

		private static IReadOnlyDictionary<string, RuntimePrimitive> Primitives() => RuntimePrimitives.Create(
			new Dictionary<string, Func<PrimitiveArguments, PrimitiveKindBindings, JsonNode?>>(StringComparer.Ordinal)
			{
				["Set"] = Set.EvaluateArguments,
				["Trigger"] = Trigger.EvaluateArguments,
			});

		private static JsonObject Target(string column, string merge = "overwrite")
			=> new JsonObject { ["address"] = new JsonObject { ["table_uuid"] = T, ["row_uuid"] = R, ["column_uuid"] = column }, ["merge"] = new JsonObject { ["kind"] = merge } };

		/// <summary>time -> c1 (tick, frontend), input 'speed' -> c2 overlay (input, frontend + backend), event 'jump' -> c3 (event, backend).</summary>
		private static JsonObject Definition() => new JsonObject
		{
			["tables"] = new JsonArray(new JsonObject
			{
				["uuid"] = T,
				["name"] = "subject",
				["columns"] = new JsonArray(
					new JsonObject { ["uuid"] = C1, ["name"] = "c1", ["kind"] = "double" },
					new JsonObject { ["uuid"] = C2, ["name"] = "c2", ["kind"] = "double" },
					new JsonObject { ["uuid"] = C3, ["name"] = "c3", ["kind"] = "bool" }),
			}),
			["functions"] = new JsonArray(
				new JsonObject { ["uuid"] = FSet, ["name"] = "set_double", ["executor"] = "Set", ["input"] = new JsonArray(new JsonObject { ["name"] = "value", ["kind"] = "double" }), ["constructor"] = new JsonArray(), ["parameters"] = new JsonArray(), ["output"] = new JsonObject { ["kind"] = "double" } },
				new JsonObject { ["uuid"] = FTrigger, ["name"] = "trigger", ["executor"] = "Trigger", ["input"] = new JsonArray(new JsonObject { ["name"] = "events", ["kind"] = "json" }), ["constructor"] = new JsonArray(), ["parameters"] = new JsonArray(), ["output"] = new JsonObject { ["kind"] = "bool" } }),
			["bindings"] = new JsonArray(
				new JsonObject { ["uuid"] = BTime, ["index"] = 0, ["function"] = new JsonObject { ["uuid"] = FSet }, ["constructor"] = new JsonObject(), ["execution"] = new JsonObject { ["kind"] = "tick", ["contexts"] = new JsonArray("frontend") }, ["inputs"] = new JsonObject { ["value"] = new JsonObject { ["source"] = "time" } }, ["parameters"] = new JsonObject(), ["target"] = Target(C1) },
				new JsonObject { ["uuid"] = BInput, ["index"] = 1, ["function"] = new JsonObject { ["uuid"] = FSet }, ["constructor"] = new JsonObject(), ["execution"] = new JsonObject { ["kind"] = "input", ["contexts"] = new JsonArray("frontend", "backend") }, ["inputs"] = new JsonObject { ["value"] = new JsonObject { ["source"] = "input", ["key"] = "speed" } }, ["parameters"] = new JsonObject(), ["target"] = Target(C2, "overlay") },
				new JsonObject { ["uuid"] = BEvent, ["index"] = 2, ["function"] = new JsonObject { ["uuid"] = FTrigger }, ["constructor"] = new JsonObject(), ["execution"] = new JsonObject { ["kind"] = "event", ["contexts"] = new JsonArray("backend") }, ["inputs"] = new JsonObject { ["events"] = new JsonObject { ["source"] = "event", ["key"] = "jump" } }, ["parameters"] = new JsonObject(), ["target"] = Target(C3) }),
			["dependencies"] = new JsonArray(),
		};

		private static JsonObject InitialState() => new JsonObject
		{
			["entities"] = new JsonArray(new JsonObject { ["table_uuid"] = T, ["row_uuid"] = R, ["properties"] = new JsonObject { [C1] = 0, [C2] = 10, [C3] = false } }),
		};

		private static JsonNode? Property(RuntimeInstance runtime, string column) => runtime.State["entities"]![0]!["properties"]![column];

		[Fact]
		public void BackendPlanHoldsOnlyTheBindingsWhoseContextsIncludeBackend()
		{
			var backend = new RuntimeInstance(Definition(), InitialState(), new RuntimeLoadOptions(Primitives(), "backend"));
			Assert.Equal(new[] { BInput, BEvent }, backend.Plan);
			var frontend = new RuntimeInstance(Definition(), InitialState(), new RuntimeLoadOptions(Primitives(), "frontend"));
			Assert.Equal(new[] { BTime, BInput }, frontend.Plan);
			var all = new RuntimeInstance(Definition(), InitialState(), new RuntimeLoadOptions(Primitives()));
			Assert.Equal(new[] { BTime, BInput, BEvent }, all.Plan);
		}

		[Fact]
		public void ABindingWithoutContextsIsALoadRejectOfAContextPlan()
		{
			var definition = Definition();
			definition["bindings"]![0]!["execution"]!.AsObject().Remove("contexts");
			var error = Assert.Throws<RuntimeLibraryException>(() => new RuntimeInstance(definition, InitialState(), new RuntimeLoadOptions(Primitives(), "backend")));
			Assert.Equal(RuntimeRejectKind.Load, error.Kind);
			Assert.Equal(new[] { BTime }, error.Bindings);
			Assert.Throws<RuntimeLibraryException>(() => new RuntimeInstance(Definition(), InitialState(), new RuntimeLoadOptions(Primitives(), "server")));
		}

		[Fact]
		public void ExecuteFrameRunsOneFrameWithTheTimeTheCallerGives()
		{
			var runtime = new RuntimeInstance(Definition(), InitialState(), new RuntimeLoadOptions(Primitives(), "backend"));
			var result = runtime.ExecuteFrame(new RuntimeFrameInput(2.5, 0.25, new Dictionary<string, JsonNode?> { ["speed"] = 3 }, new JsonNode?[] { new JsonObject { ["key"] = "jump" } }));
			Assert.Equal(new[] { BInput, BEvent }, result.Executed);
			Assert.Equal(13.0, Property(runtime, C2)!.GetValue<double>());
			Assert.True(Property(runtime, C3)!.GetValue<bool>());
			Assert.Equal(2.5, runtime.State["time"]!.GetValue<double>());
			Assert.Equal(0.25, runtime.State["progress"]!.GetValue<double>());
			// No tick Binding in the backend Plan and no frame loop: a frame without input / events executes nothing.
			Assert.Empty(runtime.ExecuteFrame(new RuntimeFrameInput(3, 0)).Executed);
			Assert.Equal(2, runtime.Frames);
		}

		[Fact]
		public void AFrameRejectLeavesTheRuntimeStateUnchanged()
		{
			var runtime = new RuntimeInstance(Definition(), InitialState(), new RuntimeLoadOptions(Primitives(), "backend"));
			runtime.ExecuteFrame(new RuntimeFrameInput(1, 0, new Dictionary<string, JsonNode?> { ["speed"] = 1 }));
			var before = runtime.State.ToJsonString();
			var nonFinite = Assert.Throws<RuntimeLibraryException>(() => runtime.ExecuteFrame(new RuntimeFrameInput(double.NaN, 0)));
			Assert.Equal(RuntimeRejectKind.Frame, nonFinite.Kind);
			var wrongKind = Assert.Throws<RuntimeLibraryException>(() => runtime.ExecuteFrame(new RuntimeFrameInput(2, 0, new Dictionary<string, JsonNode?> { ["speed"] = "fast" })));
			Assert.Equal(RuntimeRejectKind.Frame, wrongKind.Kind);
			Assert.Equal(before, runtime.State.ToJsonString());
			Assert.Equal(1, runtime.Frames);
		}

		[Fact]
		public void FramesOfOneInstanceRunSerialized()
		{
			var runtime = new RuntimeInstance(Definition(), InitialState(), new RuntimeLoadOptions(Primitives(), "backend"));
			const int count = 200;
			Parallel.For(0, count, i => runtime.ExecuteFrame(new RuntimeFrameInput(i, 0, new Dictionary<string, JsonNode?> { ["speed"] = 1 })));
			// Every overlay frame was applied exactly once: no lost update between concurrent requests.
			Assert.Equal(10.0 + count, Property(runtime, C2)!.GetValue<double>());
			Assert.Equal(count, runtime.Frames);
		}

		[Fact]
		public void ApplicationCodeCanCreateIndependentAdditionalInstances()
		{
			var first = new RuntimeInstance(Definition(), InitialState(), new RuntimeLoadOptions(Primitives(), "backend"));
			var second = new RuntimeInstance(Definition(), InitialState(), new RuntimeLoadOptions(Primitives(), "backend"));
			first.ExecuteFrame(new RuntimeFrameInput(1, 0, new Dictionary<string, JsonNode?> { ["speed"] = 5 }));
			Assert.Equal(15.0, Property(first, C2)!.GetValue<double>());
			Assert.Equal(10.0, Property(second, C2)!.GetValue<double>());
			Assert.Equal(0, second.Frames);
		}

		[Fact]
		public void TheStateReadAndTheInputsAreDetachedFromRuntimeMemory()
		{
			var definition = Definition();
			var initial = InitialState();
			var runtime = new RuntimeInstance(definition, initial, new RuntimeLoadOptions(Primitives(), "backend"));
			initial["entities"]![0]!["properties"]![C2] = 99;
			var input = new Dictionary<string, JsonNode?> { ["speed"] = 1 };
			runtime.ExecuteFrame(new RuntimeFrameInput(1, 0, input));
			input["speed"] = 50;
			var state = runtime.State;
			state["entities"]![0]!["properties"]![C2] = -1;
			state["input"]!["speed"] = 7;
			Assert.Equal(11.0, Property(runtime, C2)!.GetValue<double>());
			Assert.Equal(1.0, runtime.State["input"]!["speed"]!.GetValue<double>());
		}

		[Fact]
		public void EveryContractEqualsTheCodePrimitiveContractOfTheExecutor()
		{
			Assert.True(RuntimePrimitiveContracts.TryGet("Set", out var set));
			Assert.Equal(new[] { "double", "vector", "quaternion", "bool", "text", "json" }, set.KindVariables["T"]);
			Assert.True(RuntimePrimitiveContracts.TryGet("Linear", out var linear));
			Assert.True(linear.Constructor.Single().HasDefault);
			Assert.False(linear.Constructor.Single().Default!.GetValue<bool>());
		}

		/// <summary>
		/// application.definition.json input (build.generated-runtime-integration): the row identity column (no Registry uuid) is not
		/// addressable, function_registry entries the Context does not reference (here an executor without implementation) are not
		/// read, the Context Plan equals the one of the Runtime Definition, and the Initial State rows are the addressed rows.
		/// </summary>
		[Fact]
		public void ApplicationDefinitionLoadsTheContextPlan()
		{
			var runtime = Definition();
			var table = (JsonObject)runtime["tables"]![0]!.DeepClone();
			table["schema"] = "items";
			((JsonArray)table["columns"]!).Insert(0, new JsonObject { ["uuid"] = null, ["name"] = "uuid", ["kind"] = "uuid" });
			var functions = (JsonArray)runtime["functions"]!.DeepClone();
			functions.Add(new JsonObject { ["uuid"] = "00000000-0000-4000-8000-f000000000ff", ["name"] = "application_only", ["executor"] = "ApplicationOnly", ["input"] = new JsonArray(), ["constructor"] = new JsonArray(), ["parameters"] = new JsonArray(), ["output"] = new JsonObject { ["kind"] = "double" } });
			var application = new JsonObject
			{
				["tables"] = new JsonArray(table),
				["functions"] = functions,
				["bindings"] = new JsonObject { ["functions"] = runtime["bindings"]!.DeepClone(), ["dependencies"] = runtime["dependencies"]!.DeepClone(), ["renderers"] = new JsonArray() },
			};
			foreach (var context in new[] { "frontend", "backend" })
			{
				var definition = RuntimeApplicationDefinition.DefinitionOf(application, context);
				var loaded = new RuntimeInstance(definition, InitialState(), new RuntimeLoadOptions(Primitives(), context));
				Assert.Equal(new RuntimeInstance(Definition(), InitialState(), new RuntimeLoadOptions(Primitives(), context)).Plan, loaded.Plan);
				Assert.Equal(new[] { R }, RuntimeApplicationDefinition.InitialStateRowsOf(definition, context).Select(row => row.RowUuid).ToArray());
			}
			Assert.Equal(new[] { BInput, BEvent }, RuntimeApplicationDefinition.InitialStateRowsOf(RuntimeApplicationDefinition.DefinitionOf(application, "backend"), "backend").Single().Bindings);
			Assert.Throws<RuntimeLibraryException>(() => new RuntimeInstance(application, InitialState(), new RuntimeLoadOptions(Primitives(), "backend")));
			var entity = RuntimeApplicationDefinition.EntityOf(table, R.ToUpperInvariant(), new Dictionary<string, JsonNode?> { ["uuid"] = R, ["c1"] = 1.5, ["c2"] = null });
			Assert.Equal($"{{\"table_uuid\":\"{T}\",\"row_uuid\":\"{R}\",\"properties\":{{\"{C1}\":1.5,\"{C2}\":null}}}}", entity.ToJsonString());
		}

		/// <summary>csharp/ depends on the .NET standard library and the Primitive Library only; the Library never touches Storage.</summary>
		[Fact]
		public void TheLibraryUsesTheStandardLibraryOnlyAndNeverTouchesStorage()
		{
			var files = Directory.GetFiles(Path.Combine(LibraryDirectory, "csharp"), "*.cs", SearchOption.AllDirectories).OrderBy(path => path, StringComparer.Ordinal).ToArray();
			Assert.Equal(
				new[] { "RuntimeApplication.cs", "RuntimeDefinition.cs", "RuntimeFrame.cs", "RuntimeInstance.cs", "RuntimeLoad.cs", "RuntimeMerge.cs", "RuntimePrimitiveContractData.cs", "RuntimePrimitiveContracts.cs", "RuntimeSupport.cs" },
				files.Select(Path.GetFileName).ToArray());
			var allowed = new HashSet<string>(StringComparer.Ordinal)
			{
				"System", "System.Collections.Generic", "System.Linq", "System.Text.Json", "System.Text.Json.Nodes", "System.Text.RegularExpressions", "PrimitiveAppEditor.PrimitiveLibrary",
			};
			foreach (var file in files)
			{
				var source = File.ReadAllText(file);
				foreach (Match match in Regex.Matches(source, @"^using\s+([A-Za-z0-9_.]+)\s*;", RegexOptions.Multiline))
				{
					Assert.True(allowed.Contains(match.Groups[1].Value), $"{Path.GetFileName(file)}: using {match.Groups[1].Value}");
				}
				Assert.Matches(@"namespace PrimitiveAppEditor\.RuntimeLibrary\b", source);
				Assert.DoesNotMatch(@"\b(Npgsql|SqlClient|Sqlite|System\.Data|System\.IO|System\.Net|HttpClient|DbConnection|File\.|Directory\.|Timer|Thread\.Sleep|Task\.Delay|DateTime\.Now|Stopwatch)\b", source);
			}
		}
	}
}
