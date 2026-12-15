/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime Conformance, csharp runner (runtime.library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (22. Runtime Conformance, 22. Runtime Contract,
 *  31. Generated Function Runtime: Backend Runtime Host / Runtime Instance)
 *
 *  Reads the same runtimeLibrary/vectors/*.json as the Editor Runtime and typescript runners and executes every case with
 *  the C# Runtime Library over the Primitive Library csharp implementations, without rewriting or skipping cases:
 *    reject   = compared by kind (Load / frame) and binding uuids only, never by message
 *    result   = executed / persistence / diagnostics in order, targets order-independent
 *    state    = Next State (entities order-independent); a rejected frame leaves the Runtime State unchanged
 *    numbers  = binary64, equality (17. Primitive Library Conformance; the vectors use arithmetic only)
 *    JSON     = object key order has no meaning
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using PrimitiveAppEditor.PrimitiveLibrary;
using PrimitiveAppEditor.RuntimeLibrary;
using Xunit;

namespace PrimitiveAppEditor.RuntimeConformance
{
	public sealed class RuntimeConformanceTests
	{
		/// <summary>The 32 Catalog executors (17. Catalog Scope).</summary>
		private static readonly string[] CatalogExecutors =
		{
			"Linear", "Sin", "Exp", "Logistic", "Noise",
			"Set", "Add", "Clamp", "Toggle", "Compare",
			"Key", "Axis", "Pointer", "Action",
			"Move", "Rotate", "Scale", "Distance",
			"Trigger", "Gate", "Delay", "Repeat",
			"Dialogue", "Choice", "Branch", "Flag",
			"Query", "Filter", "Aggregate", "Snapshot",
			"Save", "Load",
		};

		private static string LibraryDirectory => typeof(RuntimeConformanceTests).Assembly.GetCustomAttributes<AssemblyMetadataAttribute>()
			.Single(attribute => attribute.Key == "RuntimeLibraryDirectory").Value!;

		private static string VectorsDirectory => Path.Combine(LibraryDirectory, "vectors");

		private static readonly Lazy<IReadOnlyList<(string File, JsonObject Raw)>> Vectors = new Lazy<IReadOnlyList<(string File, JsonObject Raw)>>(() =>
			Directory.GetFiles(VectorsDirectory, "*.json")
				.OrderBy(path => Path.GetFileName(path), StringComparer.Ordinal)
				.Select(path => (Path.GetFileName(path), JsonNode.Parse(File.ReadAllText(path))!.AsObject()))
				.ToArray());

		/// <summary>Executor Resolve table: every Primitive Library csharp implementation (Registry-shaped EvaluateArguments).</summary>
		private static readonly Lazy<IReadOnlyDictionary<string, RuntimePrimitive>> Primitives = new Lazy<IReadOnlyDictionary<string, RuntimePrimitive>>(() =>
		{
			var implementations = new Dictionary<string, Func<PrimitiveArguments, PrimitiveKindBindings, JsonNode?>>(StringComparer.Ordinal);
			foreach (var executor in CatalogExecutors)
			{
				var type = typeof(PrimitiveSupport).Assembly.GetType($"PrimitiveAppEditor.PrimitiveLibrary.{executor}", throwOnError: true)!;
				var method = type.GetMethod("EvaluateArguments", BindingFlags.Public | BindingFlags.Static, new[] { typeof(PrimitiveArguments), typeof(PrimitiveKindBindings) })!;
				implementations[executor] = method.CreateDelegate<Func<PrimitiveArguments, PrimitiveKindBindings, JsonNode?>>();
			}
			return RuntimePrimitives.Create(implementations);
		});

		public static IEnumerable<object[]> Cases()
			=> Vectors.Value.SelectMany(vector => vector.Raw["cases"]!.AsArray().Select(entry => new object[] { vector.File, entry!["name"]!.GetValue<string>() }));

		private static JsonObject Case(string file, string name)
			=> Vectors.Value.Single(vector => vector.File == file).Raw["cases"]!.AsArray().Select(entry => entry!.AsObject()).Single(entry => entry["name"]!.GetValue<string>() == name);

		// #region Comparison

		private static bool IsNumber(JsonNode? node) => node is JsonValue && node.GetValueKind() == JsonValueKind.Number;

		/// <summary>17. Primitive Library Conformance comparison: binary64 equality, text by code points, objects without key order.</summary>
		private static bool Conforms(JsonNode? actual, JsonNode? expected)
		{
			if (expected is null)
			{
				return actual is null;
			}
			if (actual is null)
			{
				return false;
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
			if (kind != actual.GetValueKind())
			{
				return false;
			}
			return kind != JsonValueKind.String || string.Equals(expected.GetValue<string>(), actual.GetValue<string>(), StringComparison.Ordinal);
		}

		private static void AssertConforms(JsonNode? actual, JsonNode? expected, string where)
		{
			Assert.True(Conforms(actual, expected), $"{where}\n  actual:   {actual?.ToJsonString() ?? "null"}\n  expected: {expected?.ToJsonString() ?? "null"}");
		}

		private static void AssertReject(Exception error, JsonNode expected, string where)
		{
			var reject = Assert.IsType<RuntimeLibraryException>(error);
			var kind = expected["kind"]!.GetValue<string>();
			var bindings = expected["bindings"]!.AsArray().Select(uuid => uuid!.GetValue<string>()).OrderBy(uuid => uuid, StringComparer.Ordinal).ToArray();
			Assert.True(
				(reject.Kind == RuntimeRejectKind.Load ? "load" : "frame") == kind && reject.Bindings.SequenceEqual(bindings),
				$"{where}: expected {kind} reject [{string.Join(", ", bindings)}], got {reject.Kind} reject [{string.Join(", ", reject.Bindings)}]: {reject.Message}");
		}

		private static string AddressKey(JsonNode? target) => $"{target!["table_uuid"]}/{target["row_uuid"]}/{target["column_uuid"]}";

		private static JsonArray SortedBy(JsonNode? list, Func<JsonNode?, string> key)
			=> new JsonArray(list!.AsArray().OrderBy(key, StringComparer.Ordinal).Select(item => item?.DeepClone()).ToArray());

		private static JsonObject SortEntities(JsonObject state)
		{
			var copy = state.DeepClone().AsObject();
			copy["entities"] = SortedBy(state["entities"], entity => entity!["row_uuid"]!.GetValue<string>());
			return copy;
		}

		// #endregion

		/// <summary>Runs one case through the C# Runtime Library and compares every frame. Returns the number of frames executed.</summary>
		private static int Run(JsonObject entry, string where, IReadOnlyDictionary<string, RuntimePrimitive>? table = null)
		{
			RuntimeInstance runtime;
			try
			{
				runtime = new RuntimeInstance(entry["definition"], entry["initial_state"], new RuntimeLoadOptions(table ?? Primitives.Value));
			}
			catch (RuntimeLibraryException error)
			{
				Assert.True(entry.ContainsKey("load"), $"{where}: unexpected Load reject: {error.Message}");
				AssertReject(error, entry["load"]!["reject"]!, $"{where} Load");
				return 0;
			}
			Assert.False(entry.ContainsKey("load"), $"{where}: expected a Load reject, but the Runtime loaded");
			var executed = 0;
			var frames = entry["frames"]!.AsArray();
			for (var i = 0; i < frames.Count; i++)
			{
				var frame = frames[i]!.AsObject();
				var at = $"{where} frame[{i}]";
				var expect = frame["expect"]!.AsObject();
				var before = runtime.State;
				RuntimeFrameResult result;
				try
				{
					// null time / progress stands for a non-finite value; the Runtime receives it as is (frame reject).
					result = runtime.ExecuteFrame(frame["input"]!.DeepClone());
				}
				catch (RuntimeLibraryException error)
				{
					Assert.True(expect.ContainsKey("reject"), $"{at}: unexpected frame reject: {error.Message}");
					AssertReject(error, expect["reject"]!, at);
					AssertConforms(SortEntities(runtime.State), SortEntities(before), $"{at}: a rejected frame must leave the Runtime State unchanged");
					executed++;
					continue;
				}
				Assert.False(expect.ContainsKey("reject"), $"{at}: expected a frame reject, but the frame committed");
				var expected = expect["result"]!.AsObject();
				var actual = result.ToJson();
				AssertConforms(actual["executed"], expected["executed"], $"{at}: executed");
				AssertConforms(SortedBy(actual["targets"], AddressKey), SortedBy(expected["targets"], AddressKey), $"{at}: targets");
				AssertConforms(actual["persistence"], expected["persistence"], $"{at}: persistence");
				AssertConforms(actual["diagnostics"], expected["diagnostics"], $"{at}: diagnostics");
				AssertConforms(SortEntities(runtime.State), SortEntities(expect["state"]!.AsObject()), $"{at}: Next State");
				executed++;
			}
			return executed;
		}

		[Fact]
		public void TheRunnerReadsTheSameVectorFiles()
		{
			Assert.NotEmpty(Vectors.Value);
			foreach (var (file, raw) in Vectors.Value)
			{
				Assert.Equal(1, raw["version"]!.GetValue<int>());
				foreach (var entry in raw["cases"]!.AsArray())
				{
					var hasLoad = entry!.AsObject().ContainsKey("load");
					var hasFrames = entry.AsObject().TryGetPropertyValue("frames", out var frames) && frames is JsonArray list && list.Count > 0;
					Assert.True(hasLoad != hasFrames, $"{file} '{entry["name"]}': exactly one of load / frames");
				}
			}
		}

		[Fact]
		public void ExecutorResolveTableHoldsEveryCatalogExecutor()
		{
			Assert.Equal(CatalogExecutors.OrderBy(name => name, StringComparer.Ordinal), RuntimePrimitiveContracts.Executors.OrderBy(name => name, StringComparer.Ordinal));
			Assert.Equal(32, Primitives.Value.Count);
			foreach (var (executor, primitive) in Primitives.Value)
			{
				Assert.Equal(executor, primitive.Definition.Executor);
			}
		}

		/// <summary>Every case is run; none is rewritten or skipped, and every frame is counted.</summary>
		[Theory]
		[MemberData(nameof(Cases))]
		public void RuntimeConformanceVector(string file, string name)
		{
			var entry = Case(file, name);
			var frames = Run(entry, $"{file} '{name}'");
			Assert.Equal(entry.TryGetPropertyValue("frames", out var list) && list is JsonArray array ? array.Count : 0, frames);
		}

		[Fact]
		public void EveryFrameOfEveryVectorIsExecuted()
		{
			var expected = 0;
			var total = 0;
			foreach (var (file, raw) in Vectors.Value)
			{
				foreach (var entry in raw["cases"]!.AsArray().Select(item => item!.AsObject()))
				{
					expected += entry.TryGetPropertyValue("frames", out var list) && list is JsonArray array ? array.Count : 0;
					total += Run(entry, $"{file} '{entry["name"]}'");
				}
			}
			Assert.True(expected > 0);
			Assert.Equal(expected, total);
		}

		[Fact]
		public void ExecutorResolveNeverFallsBack()
		{
			var entry = Vectors.Value.SelectMany(vector => vector.Raw["cases"]!.AsArray()).Select(item => item!.AsObject()).First(candidate => candidate.ContainsKey("frames"));
			var executor = entry["definition"]!["functions"]![0]!["executor"]!.GetValue<string>();
			var table = Primitives.Value.Where(pair => pair.Key != executor).ToDictionary(pair => pair.Key, pair => pair.Value, StringComparer.Ordinal);
			var error = Assert.Throws<RuntimeLibraryException>(() => new RuntimeInstance(entry["definition"], entry["initial_state"], new RuntimeLoadOptions(table)));
			Assert.Equal(RuntimeRejectKind.Load, error.Kind);
			Assert.Contains(executor, error.Message);
		}
	}
}
