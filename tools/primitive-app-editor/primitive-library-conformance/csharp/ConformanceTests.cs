/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library Conformance, csharp runner (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Primitive Library Conformance)
 *
 *  Reads the same vectors/<executor>.json as every other runner and executes every case against the C# Library without
 *  rewriting or skipping cases:
 *    numbers  = binary64; bit equality (==) except transcendental executors: |actual - expect| <= 1e-12 * max(1, |expect|)
 *    error    = { error: true } -> Evaluate fails (any PrimitiveEvaluateException); a non-finite result is never output
 *    JSON     = object key order has no meaning; outputs are detached from the inputs (no alias)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Nodes;
using PrimitiveAppEditor.PrimitiveLibrary;
using Xunit;

namespace PrimitiveAppEditor.PrimitiveLibraryConformance
{
	public sealed class ConformanceTests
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

		/// <summary>Executors whose result comes from standard library transcendental functions.</summary>
		private static readonly HashSet<string> Transcendental = new HashSet<string> { "Sin", "Exp", "Logistic", "Rotate", "Distance" };

		private static string LibraryDirectory => typeof(ConformanceTests).Assembly.GetCustomAttributes<AssemblyMetadataAttribute>()
			.Single(attribute => attribute.Key == "PrimitiveLibraryDirectory").Value!;

		private static string VectorsDirectory => Path.Combine(LibraryDirectory, "vectors");

		public static IEnumerable<object[]> VectorFiles()
			=> Directory.GetFiles(VectorsDirectory, "*.json").Select(Path.GetFileName).OrderBy(name => name, StringComparer.Ordinal).Select(name => new object[] { name! });

		private static Func<PrimitiveArguments, PrimitiveKindBindings, JsonNode?> Implementation(string executor)
		{
			var type = typeof(PrimitiveSupport).Assembly.GetType($"PrimitiveAppEditor.PrimitiveLibrary.{executor}", throwOnError: false);
			Assert.True(type is not null, $"{executor}: no C# implementation type PrimitiveAppEditor.PrimitiveLibrary.{executor}");
			var method = type!.GetMethod("EvaluateArguments", BindingFlags.Public | BindingFlags.Static, new[] { typeof(PrimitiveArguments), typeof(PrimitiveKindBindings) });
			Assert.True(method is not null && method.ReturnType == typeof(JsonNode), $"{executor}: EvaluateArguments(PrimitiveArguments, PrimitiveKindBindings) -> JsonNode? is missing");
			return (args, kinds) => (JsonNode?)Invoke(method!, args, kinds);
		}

		private static object? Invoke(MethodInfo method, PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			try
			{
				return method.Invoke(null, new object[] { args, kinds });
			}
			catch (TargetInvocationException error) when (error.InnerException is not null)
			{
				System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(error.InnerException).Throw();
				throw;
			}
		}

		private static bool IsNumber(JsonNode? node) => node is JsonValue && node.GetValueKind() == JsonValueKind.Number;

		/// <summary>The conformance comparison (same rule as the typescript runner).</summary>
		private static bool Conforms(JsonNode? actual, JsonNode? expected, bool tolerant)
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
				if (!IsNumber(actual))
				{
					return false;
				}
				var a = actual.GetValue<double>();
				var e = expected.GetValue<double>();
				return double.IsFinite(a) && (tolerant ? Math.Abs(a - e) <= 1e-12 * Math.Max(1, Math.Abs(e)) : a == e);
			}
			if (expected is JsonArray expectedArray)
			{
				return actual is JsonArray actualArray && actualArray.Count == expectedArray.Count
					&& expectedArray.Select((item, index) => Conforms(actualArray[index], item, tolerant)).All(ok => ok);
			}
			if (expected is JsonObject expectedObject)
			{
				if (actual is not JsonObject actualObject)
				{
					return false;
				}
				var keys = expectedObject.Select(member => member.Key).OrderBy(key => key, StringComparer.Ordinal).ToArray();
				var actualKeys = actualObject.Select(member => member.Key).OrderBy(key => key, StringComparer.Ordinal).ToArray();
				return keys.SequenceEqual(actualKeys) && keys.All(key => Conforms(actualObject[key], expectedObject[key], tolerant));
			}
			var kind = expected.GetValueKind();
			if (kind != actual.GetValueKind())
			{
				return false;
			}
			return kind == JsonValueKind.String ? string.Equals(expected.GetValue<string>(), actual.GetValue<string>(), StringComparison.Ordinal) : true;
		}

		private static IEnumerable<JsonNode?> Descendants(JsonNode? node)
		{
			yield return node;
			if (node is JsonArray array)
			{
				foreach (var item in array.SelectMany(Descendants))
				{
					yield return item;
				}
			}
			else if (node is JsonObject record)
			{
				foreach (var item in record.SelectMany(member => Descendants(member.Value)))
				{
					yield return item;
				}
			}
		}

		[Theory]
		[MemberData(nameof(VectorFiles))]
		public void EveryCaseOfTheVectorFile(string file)
		{
			var vector = JsonNode.Parse(File.ReadAllText(Path.Combine(VectorsDirectory, file)))!.AsObject();
			var executor = vector["executor"]!.GetValue<string>();
			var evaluate = Implementation(executor);
			var cases = vector["cases"]!.AsArray();
			Assert.True(cases.Count >= 3, $"{file}: normal / boundary / error cases");
			var failures = new List<string>();
			var executed = 0;
			foreach (var item in cases)
			{
				var name = item!["name"]!.GetValue<string>();
				var where = $"{executor} / {name}";
				// absent key = the Function Definition Contract default; null is a value, never absent.
				var values = new Dictionary<string, JsonNode?>(StringComparer.Ordinal);
				foreach (var section in new[] { "constructor", "input", "parameters" })
				{
					foreach (var member in item[section]!.AsObject())
					{
						values[member.Key] = member.Value;
					}
				}
				var kinds = new Dictionary<string, string>(StringComparer.Ordinal);
				if (item["kinds"] is JsonObject kindObject)
				{
					foreach (var member in kindObject)
					{
						kinds[member.Key] = member.Value!.GetValue<string>();
					}
				}
				var args = new PrimitiveArguments(values);
				var bindings = new PrimitiveKindBindings(kinds);
				var expect = item["expect"]!.AsObject();
				executed++;
				if (expect.ContainsKey("error"))
				{
					try
					{
						var unexpected = evaluate(args, bindings);
						failures.Add($"{where}: expected Evaluate to fail, got {unexpected?.ToJsonString() ?? "null"}");
					}
					catch (PrimitiveEvaluateException)
					{
					}
					catch (Exception error)
					{
						failures.Add($"{where}: failed with {error.GetType().Name} instead of PrimitiveEvaluateException: {error.Message}");
					}
					continue;
				}
				JsonNode? actual;
				try
				{
					actual = evaluate(args, bindings);
				}
				catch (Exception error)
				{
					failures.Add($"{where}: unexpected {error.GetType().Name}: {error.Message}");
					continue;
				}
				var expected = expect["value"];
				if (!Conforms(actual, expected, Transcendental.Contains(executor)))
				{
					failures.Add($"{where}: {actual?.ToJsonString() ?? "null"} != {expected?.ToJsonString() ?? "null"}");
				}
				if (actual is JsonArray || actual is JsonObject)
				{
					// json / vector outputs are detached from the input (no alias).
					var inputs = values.Values.SelectMany(Descendants).Where(node => node is not null).ToList();
					if (Descendants(actual).Any(node => node is not null && inputs.Any(input => ReferenceEquals(input, node))))
					{
						failures.Add($"{where}: output aliases an input");
					}
				}
			}
			Assert.Equal(cases.Count, executed);
			Assert.True(failures.Count == 0, string.Join(Environment.NewLine, failures));
		}

		[Fact]
		public void EveryCatalogExecutorHasAVectorFileAndACSharpImplementation()
		{
			var executors = Directory.GetFiles(VectorsDirectory, "*.json")
				.Select(file => JsonNode.Parse(File.ReadAllText(file))!["executor"]!.GetValue<string>())
				.OrderBy(name => name, StringComparer.Ordinal).ToArray();
			Assert.Equal(CatalogExecutors.OrderBy(name => name, StringComparer.Ordinal).ToArray(), executors);
			foreach (var executor in CatalogExecutors)
			{
				Assert.NotNull(Implementation(executor));
				Assert.True(File.Exists(Path.Combine(LibraryDirectory, "csharp", executor + ".cs")), $"csharp/{executor}.cs");
			}
			Assert.True(File.Exists(Path.Combine(LibraryDirectory, "csharp", "Support.cs")));
			Assert.Equal(33, Directory.GetFiles(Path.Combine(LibraryDirectory, "csharp"), "*.cs").Length);
		}

		[Fact]
		public void TextOrderIsCodePointOrderNotUtf16CodeUnitOrder()
		{
			// U+FF5E < U+1F600 by code point; UTF-16 code units would order U+1F600 (0xD83D) first.
			Assert.True(PrimitiveSupport.CompareTextCodePoints("～", "\U0001F600") < 0);
			Assert.True(string.CompareOrdinal("～", "\U0001F600") > 0);
			Assert.Equal(0, PrimitiveSupport.CompareTextCodePoints("abc", "abc"));
			Assert.True(PrimitiveSupport.CompareTextCodePoints("ab", "abc") < 0);
			Assert.True(PrimitiveSupport.CompareTextCodePoints("b", "abc") > 0);
		}

		[Fact]
		public void TheLibraryDependsOnTheDotnetStandardLibraryOnly()
		{
			foreach (var file in Directory.GetFiles(Path.Combine(LibraryDirectory, "csharp"), "*.cs"))
			{
				var source = File.ReadAllText(file);
				foreach (var line in source.Split('\n').Where(line => line.TrimStart().StartsWith("using ", StringComparison.Ordinal)))
				{
					Assert.Matches(@"^\s*using (System|System\.Collections\.Generic|System\.Text\.Json|System\.Text\.Json\.Nodes);\s*$", line.TrimEnd('\r'));
				}
				Assert.Contains("namespace PrimitiveAppEditor.PrimitiveLibrary", source, StringComparison.Ordinal);
			}
		}

		[Fact]
		public void SaveAndLoadOnlyBuildThePersistenceRequest()
		{
			var save = new Save().Evaluate(JsonNode.Parse("{\"hp\":3}"), JsonValue.Create(" slot1 "));
			Assert.Equal(PrimitivePersistenceOperation.Save, save.Operation);
			Assert.Equal("slot1", save.Key);
			Assert.Equal("{\"hp\":3}", save.Data!.ToJsonString());
			var load = new Load().Evaluate(JsonValue.Create("slot1"));
			Assert.Equal(PrimitivePersistenceOperation.Load, load.Operation);
			Assert.False(load.HasData);
			Assert.Equal("{\"operation\":\"load\",\"key\":\"slot1\"}", load.ToJson().ToJsonString());
		}

		[Fact]
		public void TypedLinearMatchesTheSpecificationRepresentation()
		{
			Assert.Equal(7.0, new Linear(false).Evaluate(3, 2, 1));
			Assert.Equal(5.0, new Linear(true).Evaluate(3, 2, 1));
			Assert.Throws<PrimitiveEvaluateException>(() => new Linear(false).Evaluate(double.MaxValue, 2, 0));
		}
	}
}
