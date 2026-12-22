/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Storage Conformance Vectors, C# execution and comparison (library.host-storage-contract)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (5.1 Storage Conformance Vectors)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using PrimitiveAppEditor.Storage;

namespace PrimitiveAppEditor.StorageConformance
{
	public sealed record StoredCurrent(Guid Uuid, Guid SaveId, string Key, JsonNode? Data);

	/// <summary>The logical Storage model: logs.savedata, registry.current and the addressed Application Table values.</summary>
	public sealed record StorageState(
		IReadOnlyDictionary<Guid, DateTimeOffset> SaveEvents,
		IReadOnlyList<StoredCurrent> Current,
		IReadOnlyDictionary<StateAddress, JsonNode?> Values);

	/// <summary>One Storage under test, seeded with the initial state of a case.</summary>
	public sealed record StorageUnderTest(ISaveDataStorage SaveData, IStateReader State, Func<Task<StorageState>> ReadAsync);

	/// <summary>
	/// Runs storageLibrary/vectors/*.json against any adapter: a runner only creates the Storage of a case. There is no way to
	/// skip a case or to give an adapter its own expectation.
	/// </summary>
	public static class StorageVectors
	{
		private static readonly string Directory = typeof(StorageVectors).Assembly.GetCustomAttributes<AssemblyMetadataAttribute>()
			.Single(attribute => attribute.Key == "StorageLibraryDirectory").Value!;

		public static IReadOnlyList<(string File, JsonObject Case)> Cases { get; } = System.IO.Directory.GetFiles(Path.Combine(Directory, "vectors"), "*.json")
			.OrderBy(path => path, StringComparer.Ordinal)
			.SelectMany(path => JsonNode.Parse(File.ReadAllText(path))!["cases"]!.AsArray().Select(entry => (Path.GetFileName(path), entry!.AsObject())))
			.ToArray();

		public static JsonObject Case(string file, string name) => Cases.Single(entry => entry.File == file && Text(entry.Case, "name") == name).Case;

		public static string Text(JsonNode node, string member) => node[member]!.GetValue<string>();

		public static StorageState InitialOf(JsonObject entry)
		{
			var initial = entry["initial"]!;
			var values = new Dictionary<StateAddress, JsonNode?>();
			foreach (var table in initial["tables"]!.AsArray())
			{
				foreach (var row in table!["rows"]!.AsArray())
				{
					foreach (var (column, value) in row!["values"]!.AsObject())
					{
						values.Add(new StateAddress(Text(table, "uuid"), Text(row, "uuid"), column), value);
					}
				}
			}
			return new StorageState(
				initial["savedata"]!.AsArray().ToDictionary(item => Guid.Parse(Text(item!, "uuid")), item => DateTimeOffset.Parse(Text(item!, "timestamptz"), CultureInfo.InvariantCulture)),
				initial["current"]!.AsArray().Select(item => new StoredCurrent(Guid.Parse(Text(item!, "uuid")), Guid.Parse(Text(item!, "saveId")), Text(item!, "key"), item!["data"])).ToArray(),
				values);
		}

		/// <summary>Performs every step in order and compares each result and the final Storage. Returns the differences.</summary>
		public static async Task<IReadOnlyList<string>> RunAsync(JsonObject entry, StorageUnderTest storage)
		{
			var errors = new List<string>();
			var steps = entry["steps"]!.AsArray();
			for (var index = 0; index < steps.Count; index++)
			{
				var step = steps[index]!.AsObject();
				var where = $"step [{index}] {Text(step, "operation")}";
				switch (Text(step, "operation"))
				{
					case "savedata.save":
						CompareSaveData(await storage.SaveData.SaveAsync(Text(step, "stored_key"), step["data"]?.DeepClone(), CancellationToken.None), step, where, errors);
						break;
					case "savedata.load":
						CompareSaveData(await storage.SaveData.LoadAsync(Text(step, "stored_key"), CancellationToken.None), step, where, errors);
						break;
					case "state.initial_read":
						await CompareReadAsync(storage.State, step, where, errors);
						break;
					default:
						errors.Add($"{where}: unknown operation");
						break;
				}
			}
			CompareState(await storage.ReadAsync(), InitialOf(entry), entry["expect"]!.AsObject(), errors);
			return errors;
		}

		// #region Comparison

		private static string StatusOf(SaveDataStatus status) => status switch
		{
			SaveDataStatus.Ok => "ok",
			SaveDataStatus.NotFound => "not_found",
			SaveDataStatus.Failed => "failed",
			_ => status.ToString(),
		};

		private static void CompareStatus(SaveDataStatus status, string? diagnostics, JsonObject step, string where, List<string> errors)
		{
			if (StatusOf(status) != Text(step, "status"))
			{
				errors.Add($"{where}: expected {Text(step, "status")}, got {StatusOf(status)} {diagnostics}");
			}
			if (string.IsNullOrEmpty(diagnostics) == (status == SaveDataStatus.Failed))
			{
				errors.Add($"{where}: diagnostics are given exactly when the status is failed");
			}
		}

		private static void CompareSaveData(SaveDataResult result, JsonObject step, string where, List<string> errors)
		{
			CompareStatus(result.Status, result.Diagnostics, step, where, errors);
			if (!JsonEquals(result.Value, step["value"]))
			{
				errors.Add($"{where}: expected value {Show(step["value"])}, got {Show(result.Value)}");
			}
		}

		private static StateAddress AddressOf(JsonNode? node) => new StateAddress(Text(node!, "table"), Text(node!, "row"), Text(node!, "column"));

		private static async Task CompareReadAsync(IStateReader reader, JsonObject step, string where, List<string> errors)
		{
			var addresses = step["addresses"]!.AsArray().Select(AddressOf).ToArray();
			var result = await reader.ReadAsync(addresses, CancellationToken.None);
			CompareStatus(result.Status, result.Diagnostics, step, where, errors);
			var values = step["values"]?.AsArray();
			if (result.Values.Count != (values is null ? 0 : addresses.Length))
			{
				errors.Add($"{where}: got {result.Values.Count} values");
			}
			for (var index = 0; values is not null && index < addresses.Length; index++)
			{
				if (!result.Values.TryGetValue(addresses[index], out var actual) || !JsonEquals(actual, values[index]))
				{
					errors.Add($"{where}: {addresses[index]}: expected {Show(values[index])}, got {Show(actual)}");
				}
			}
			var missing = (step["missing"]?.AsArray() ?? new JsonArray()).Select(AddressOf).ToHashSet();
			if (result.Missing.Count != missing.Count || !missing.SetEquals(result.Missing))
			{
				errors.Add($"{where}: expected missing [{string.Join(", ", missing)}], got [{string.Join(", ", result.Missing)}]");
			}
		}

		private static void CompareState(StorageState actual, StorageState initial, JsonObject expect, List<string> errors)
		{
			if (actual.SaveEvents.Count != expect["save_events"]!.GetValue<int>())
			{
				errors.Add($"expected {expect["save_events"]} Save Events, got {actual.SaveEvents.Count}");
			}
			errors.AddRange(initial.SaveEvents.Where(saved => !actual.SaveEvents.TryGetValue(saved.Key, out var time) || time != saved.Value).Select(saved => $"initial Save Event {saved.Key} was removed or changed"));
			errors.AddRange(actual.Current.Where(row => !actual.SaveEvents.ContainsKey(row.SaveId)).Select(row => $"current '{row.Key}' saveId is not a Save Event"));
			if (actual.Values.Count != initial.Values.Count || initial.Values.Any(value => !actual.Values.TryGetValue(value.Key, out var found) || !JsonEquals(found, value.Value)))
			{
				errors.Add("the Application Table rows changed");
			}
			var expected = expect["current"]!.AsArray().Select(row => row!.AsObject()).ToDictionary(row => Text(row, "key"), StringComparer.Ordinal);
			if (actual.Current.Count != expected.Count)
			{
				errors.Add($"expected {expected.Count} current rows, got {actual.Current.Count}");
			}
			var uuids = new Dictionary<string, Guid>();
			var saveIds = new Dictionary<string, Guid>();
			foreach (var row in actual.Current)
			{
				if (!expected.TryGetValue(row.Key, out var expectedRow))
				{
					errors.Add($"unexpected current '{row.Key}'");
					continue;
				}
				if (!JsonEquals(row.Data, expectedRow["data"]))
				{
					errors.Add($"current '{row.Key}': expected {Show(expectedRow["data"])}, got {Show(row.Data)}");
				}
				CompareIdentity(row.Uuid, expectedRow["uuid"]!, initial.Current.Select(item => item.Uuid), uuids, $"current '{row.Key}' uuid", errors);
				CompareIdentity(row.SaveId, expectedRow["saveId"]!, initial.SaveEvents.Keys, saveIds, $"current '{row.Key}' saveId", errors);
			}
		}

		private static void CompareIdentity(Guid actual, JsonNode expected, IEnumerable<Guid> initial, Dictionary<string, Guid> labels, string where, List<string> errors)
		{
			if (expected is JsonValue literal)
			{
				if (actual != Guid.Parse(literal.GetValue<string>()))
				{
					errors.Add($"{where}: expected {literal}, got {actual}");
				}
				return;
			}
			var label = Text(expected, "new");
			if (initial.Contains(actual))
			{
				errors.Add($"{where}: expected a new identity, got the initial {actual}");
			}
			if (labels.TryGetValue(label, out var bound) ? bound != actual : labels.ContainsValue(actual))
			{
				errors.Add($"{where}: label '{label}' does not match its identity {actual}");
			}
			labels[label] = actual;
		}

		/// <summary>JSON value equality of 5.1: member order has no meaning, numbers are binary64, text is compared by code points.</summary>
		public static bool JsonEquals(JsonNode? a, JsonNode? b)
		{
			if (a is null || b is null)
			{
				return a is null && b is null;
			}
			var kind = a.GetValueKind();
			if (kind != b.GetValueKind())
			{
				return false;
			}
			return kind switch
			{
				JsonValueKind.Object => a.AsObject().Count == b.AsObject().Count && a.AsObject().All(member => b.AsObject().TryGetPropertyValue(member.Key, out var other) && JsonEquals(member.Value, other)),
				JsonValueKind.Array => a.AsArray().Count == b.AsArray().Count && a.AsArray().Zip(b.AsArray()).All(pair => JsonEquals(pair.First, pair.Second)),
				JsonValueKind.Number => Number(a) == Number(b),
				JsonValueKind.String => string.Equals(a.GetValue<string>(), b.GetValue<string>(), StringComparison.Ordinal),
				_ => true,
			};
		}

		private static double Number(JsonNode node) => double.Parse(node.ToJsonString(), NumberStyles.Float, CultureInfo.InvariantCulture);

		private static string Show(JsonNode? node) => node?.ToJsonString() ?? "null";

		// #endregion
	}
}
