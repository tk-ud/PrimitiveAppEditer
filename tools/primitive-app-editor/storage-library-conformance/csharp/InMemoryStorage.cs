/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Storage Conformance, in-memory reference adapter (library.host-storage-contract)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (5. Storage Contract, 10. reference adapter)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using PrimitiveAppEditor.Storage;

namespace PrimitiveAppEditor.StorageConformance
{
	/// <summary>
	/// Test only: a Storage Port implementation without a database, so the contract and a Host can be verified independently of
	/// PostgreSQL. Values are held as JSON text, so nothing returned or passed in aliases the Storage.
	/// </summary>
	public sealed class InMemoryStorage : ISaveDataStorage, IStateReader
	{
		private sealed record CurrentRow(Guid Uuid, Guid SaveId, string Data);

		private readonly object _gate = new object();
		private readonly Dictionary<Guid, DateTimeOffset> _saveEvents = new Dictionary<Guid, DateTimeOffset>();
		private readonly Dictionary<string, CurrentRow> _current = new Dictionary<string, CurrentRow>(StringComparer.Ordinal);
		private readonly Dictionary<StateAddress, string> _state = new Dictionary<StateAddress, string>();

		public static StorageDescriptor Descriptor { get; } =
			new StorageDescriptor("in-memory", new[] { StorageCapabilities.SaveDataSaveLoad, StorageCapabilities.StateInitialRead });

		/// <summary>Called inside the atomic save after the Save Event is written and before the current row is: throwing fails the save there.</summary>
		public Action? BeforeCurrentWrite { get; set; }

		public Task<SaveDataResult> SaveAsync(string storedKey, JsonNode? data, CancellationToken cancellationToken)
		{
			cancellationToken.ThrowIfCancellationRequested();
			if (!StoredKey.IsValid(storedKey))
			{
				return Task.FromResult(SaveDataResult.Failed(InvalidKey));
			}
			var text = Text(data);
			lock (_gate)
			{
				var saveId = Guid.NewGuid();
				_saveEvents.Add(saveId, DateTimeOffset.UtcNow);
				try
				{
					BeforeCurrentWrite?.Invoke();
				}
				catch (Exception)
				{
					_saveEvents.Remove(saveId);
					return Task.FromResult(SaveDataResult.Failed("in-memory: the save was rolled back"));
				}
				_current[storedKey] = new CurrentRow(_current.TryGetValue(storedKey, out var row) ? row.Uuid : Guid.NewGuid(), saveId, text);
				return Task.FromResult(SaveDataResult.Saved());
			}
		}

		public Task<SaveDataResult> LoadAsync(string storedKey, CancellationToken cancellationToken)
		{
			cancellationToken.ThrowIfCancellationRequested();
			if (!StoredKey.IsValid(storedKey))
			{
				return Task.FromResult(SaveDataResult.Failed(InvalidKey));
			}
			lock (_gate)
			{
				return Task.FromResult(_current.TryGetValue(storedKey, out var row) ? SaveDataResult.Loaded(JsonNode.Parse(row.Data)) : SaveDataResult.NotFound());
			}
		}

		public Task<StateReadResult> ReadAsync(IReadOnlyCollection<StateAddress> addresses, CancellationToken cancellationToken)
		{
			cancellationToken.ThrowIfCancellationRequested();
			lock (_gate)
			{
				var requested = addresses.Distinct().ToArray();
				var missing = requested.Where(address => !_state.ContainsKey(address)).ToArray();
				return Task.FromResult(missing.Length > 0
					? StateReadResult.NotFound(missing)
					: StateReadResult.Read(requested.ToDictionary(address => address, address => JsonNode.Parse(_state[address]))));
			}
		}

		// #region Test access to the logical model

		public void Seed(StorageState initial)
		{
			lock (_gate)
			{
				foreach (var (uuid, timestamp) in initial.SaveEvents)
				{
					_saveEvents.Add(uuid, timestamp);
				}
				foreach (var row in initial.Current)
				{
					_current.Add(row.Key, new CurrentRow(row.Uuid, row.SaveId, Text(row.Data)));
				}
				foreach (var (address, value) in initial.Values)
				{
					_state.Add(address, Text(value));
				}
			}
		}

		public StorageState Snapshot()
		{
			lock (_gate)
			{
				return new StorageState(
					new Dictionary<Guid, DateTimeOffset>(_saveEvents),
					_current.Select(entry => new StoredCurrent(entry.Value.Uuid, entry.Value.SaveId, entry.Key, JsonNode.Parse(entry.Value.Data))).ToArray(),
					_state.ToDictionary(entry => entry.Key, entry => JsonNode.Parse(entry.Value)));
			}
		}

		// #endregion

		private const string InvalidKey = "in-memory: the stored key is not text of 1 to 512 code points";

		private static string Text(JsonNode? value) => value?.ToJsonString() ?? "null";
	}
}
