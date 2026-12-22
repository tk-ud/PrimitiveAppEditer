/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Storage Conformance, reference adapter and Storage Port tests (library.host-storage-contract)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (5. Storage Contract, 11. Verification)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using PrimitiveAppEditor.Storage;
using Xunit;

namespace PrimitiveAppEditor.StorageConformance
{
	public sealed class StorageConformanceTests
	{
		public static IEnumerable<object[]> Cases() => StorageVectors.Cases.Select(entry => new object[] { entry.File, StorageVectors.Text(entry.Case, "name") });

		private static InMemoryStorage Create(JsonObject entry)
		{
			var storage = new InMemoryStorage();
			storage.Seed(StorageVectors.InitialOf(entry));
			return storage;
		}

		private static StorageUnderTest UnderTest(InMemoryStorage storage, ISaveDataStorage? saveData = null, IStateReader? state = null)
			=> new StorageUnderTest(saveData ?? storage, state ?? storage, () => Task.FromResult(storage.Snapshot()));

		[Theory]
		[MemberData(nameof(Cases))]
		public async Task ReferenceAdapter(string file, string name)
		{
			var entry = StorageVectors.Case(file, name);
			Assert.Empty(await StorageVectors.RunAsync(entry, UnderTest(Create(entry))));
		}

		[Fact]
		public void EveryVectorFileIsExecuted()
		{
			Assert.Equal(new[] { "initial-state.json", "savedata.json", "stored-key.json", "values.json" }, StorageVectors.Cases.Select(entry => entry.File).Distinct().ToArray());
			Assert.Equal(StorageVectors.Cases.Count, Cases().Select(entry => (entry[0], entry[1])).Distinct().Count());
		}

		// #region The vectors detect a wrong adapter

		/// <summary>An adapter with one defect around the reference adapter.</summary>
		private sealed class Defective : ISaveDataStorage, IStateReader
		{
			private readonly InMemoryStorage _storage;
			private readonly string _defect;

			public Defective(InMemoryStorage storage, string defect)
			{
				_storage = storage;
				_defect = defect;
			}

			private string Key(string key) => _defect switch
			{
				"folds case" => key.ToLowerInvariant(),
				"normalizes" => key.Normalize(),
				"trims" => key.Trim(),
				"cuts long keys" => key.Length > 512 ? key[..512] : key,
				"drops the scope" => key[(key.LastIndexOf('/') + 1)..],
				_ => key,
			};

			public async Task<SaveDataResult> SaveAsync(string storedKey, JsonNode? data, CancellationToken cancellationToken)
			{
				if (_defect == "retries")
				{
					await _storage.SaveAsync(storedKey, data, cancellationToken);
				}
				if (_defect == "refuses null" && data is null)
				{
					return SaveDataResult.Failed("null");
				}
				return await _storage.SaveAsync(Key(storedKey), _defect == "rounds numbers" ? Rounded(data) : data, cancellationToken);
			}

			public async Task<SaveDataResult> LoadAsync(string storedKey, CancellationToken cancellationToken)
			{
				var result = await _storage.LoadAsync(Key(storedKey), cancellationToken);
				return _defect == "null is not found" && result.Status == SaveDataStatus.Ok && result.Value is null ? SaveDataResult.NotFound() : result;
			}

			public async Task<StateReadResult> ReadAsync(IReadOnlyCollection<StateAddress> addresses, CancellationToken cancellationToken)
			{
				var result = await _storage.ReadAsync(addresses, cancellationToken);
				return _defect == "completes missing state" && result.Status == SaveDataStatus.NotFound
					? StateReadResult.Read(addresses.ToDictionary(address => address, _ => (JsonNode?)null))
					: result;
			}

			private static JsonNode? Rounded(JsonNode? data) => data is JsonArray array
				? new JsonArray(array.Select(Rounded).ToArray())
				: data is JsonValue value && value.TryGetValue<double>(out var number) ? JsonValue.Create((float)number is var single && float.IsFinite(single) ? (double)single : 0) : data?.DeepClone();
		}

		[Theory]
		[InlineData("folds case")]
		[InlineData("normalizes")]
		[InlineData("trims")]
		[InlineData("cuts long keys")]
		[InlineData("drops the scope")]
		[InlineData("retries")]
		[InlineData("refuses null")]
		[InlineData("rounds numbers")]
		[InlineData("null is not found")]
		[InlineData("completes missing state")]
		public async Task ADefectiveAdapterFails(string defect)
		{
			var errors = new List<string>();
			foreach (var (_, entry) in StorageVectors.Cases)
			{
				var storage = Create(entry);
				var defective = new Defective(storage, defect);
				errors.AddRange(await StorageVectors.RunAsync(entry, UnderTest(storage, defective, defective)));
			}
			Assert.NotEmpty(errors);
		}

		// #endregion

		[Fact]
		public async Task ASaveThatFailsAfterItsSaveEventLeavesNothing()
		{
			var storage = new InMemoryStorage();
			Assert.Equal(SaveDataStatus.Ok, (await storage.SaveAsync("existing", 1, CancellationToken.None)).Status);
			var before = storage.Snapshot();
			storage.BeforeCurrentWrite = () => throw new InvalidOperationException("Password=secret");
			foreach (var key in new[] { "existing", "new" })
			{
				var result = await storage.SaveAsync(key, 2, CancellationToken.None);
				Assert.Equal(SaveDataStatus.Failed, result.Status);
				Assert.DoesNotContain("secret", result.Diagnostics);
			}
			var after = storage.Snapshot();
			Assert.Equal(before.SaveEvents, after.SaveEvents);
			var row = Assert.Single(after.Current);
			Assert.Equal((before.Current[0].Uuid, before.Current[0].SaveId, "1"), (row.Uuid, row.SaveId, row.Data!.ToJsonString()));
		}

		[Fact]
		public async Task StoredValuesAreNotAliased()
		{
			var storage = new InMemoryStorage();
			var data = new JsonObject { ["hp"] = 1 };
			await storage.SaveAsync("slot1", data, CancellationToken.None);
			data["hp"] = 2;
			var loaded = (await storage.LoadAsync("slot1", CancellationToken.None)).Value!;
			Assert.Equal(1, loaded["hp"]!.GetValue<int>());
			loaded["hp"] = 3;
			Assert.Equal(1, (await storage.LoadAsync("slot1", CancellationToken.None)).Value!["hp"]!.GetValue<int>());
		}

		[Fact]
		public void StoredKeyRange()
		{
			Assert.True(StoredKey.IsValid("k"));
			Assert.True(StoredKey.IsValid(string.Concat(Enumerable.Repeat("\U0001F600", StoredKey.MaxCodePoints))));
			foreach (var invalid in new[] { null, "", new string('k', StoredKey.MaxCodePoints + 1), "\uD83D", "\uDE00k", "k\uD83D" })
			{
				Assert.False(StoredKey.IsValid(invalid));
			}
		}

		[Fact]
		public void ThePortReferencesTheStandardLibraryOnly()
		{
			var references = typeof(ISaveDataStorage).Assembly.GetReferencedAssemblies().Select(reference => reference.Name!).ToArray();
			Assert.NotEmpty(references);
			Assert.All(references, name => Assert.StartsWith("System.", name));
			Assert.DoesNotContain(references, name => name.StartsWith("System.Data", StringComparison.Ordinal) || name.StartsWith("System.Net", StringComparison.Ordinal));
			Assert.All(typeof(ISaveDataStorage).Assembly.GetExportedTypes(), type => Assert.Equal("PrimitiveAppEditor.Storage", type.Namespace));
		}
	}
}
