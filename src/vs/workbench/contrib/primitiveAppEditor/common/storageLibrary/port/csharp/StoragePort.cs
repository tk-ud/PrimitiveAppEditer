/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Storage Port, C# (library.host-storage-contract)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (5. Storage Contract, 5.2 Storage Port)
 *  Boundary: App Editer.md (31. Persistence Host: Storage Operation, 32. Runtime Save Data)
 *  .NET standard library only: no Storage SDK, Runtime Library or Host type. Namespace PrimitiveAppEditor.Storage.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;

namespace PrimitiveAppEditor.Storage
{
	/// <summary>The outcome of a Storage operation. A save is never <see cref="NotFound"/>.</summary>
	public enum SaveDataStatus
	{
		Ok,
		Failed,
		NotFound,
	}

	/// <summary>The outcome of one save or load.</summary>
	public sealed class SaveDataResult
	{
		private SaveDataResult(SaveDataStatus status, JsonNode? value, string? diagnostics)
		{
			Status = status;
			Value = value;
			Diagnostics = diagnostics;
		}

		public SaveDataStatus Status { get; }

		/// <summary>The data of an <see cref="SaveDataStatus.Ok"/> load; C# null is the JSON value null. Null for every other outcome.</summary>
		public JsonNode? Value { get; }

		/// <summary>Set when <see cref="SaveDataStatus.Failed"/>: the Storage and the reason, without connection information or secrets.</summary>
		public string? Diagnostics { get; }

		public static SaveDataResult Saved() => new SaveDataResult(SaveDataStatus.Ok, null, null);

		public static SaveDataResult Loaded(JsonNode? value) => new SaveDataResult(SaveDataStatus.Ok, value, null);

		public static SaveDataResult NotFound() => new SaveDataResult(SaveDataStatus.NotFound, null, null);

		public static SaveDataResult Failed(string diagnostics)
			=> new SaveDataResult(SaveDataStatus.Failed, null, diagnostics ?? throw new ArgumentNullException(nameof(diagnostics)));
	}

	/// <summary>
	/// savedata.save / savedata.load. A stored key is opaque text of 1 to 512 code points (<see cref="StoredKey.IsValid"/>); any
	/// other key is <see cref="SaveDataStatus.Failed"/>. Storage errors are returned as Failed, not thrown.
	/// </summary>
	public interface ISaveDataStorage
	{
		/// <summary>
		/// One atomic unit: one new Save Event and the current row of the key (new key: new uuid; existing key: uuid kept, saveId and
		/// data updated). Failed leaves neither. Every call is a new Save Event, so a caller never repeats a failed save.
		/// </summary>
		/// <param name="data">The JSON value to store; C# null is the JSON value null.</param>
		Task<SaveDataResult> SaveAsync(string storedKey, JsonNode? data, CancellationToken cancellationToken);

		/// <summary>Ok with the data of the key's current row, NotFound without one, or Failed.</summary>
		Task<SaveDataResult> LoadAsync(string storedKey, CancellationToken cancellationToken);
	}

	/// <summary>One value of an Application Table: Machine Identity of the table, row uuid, Machine Identity of the column.</summary>
	public sealed record StateAddress(string Table, string Row, string Column);

	/// <summary>The outcome of one state.initial_read.</summary>
	public sealed class StateReadResult
	{
		private static readonly IReadOnlyDictionary<StateAddress, JsonNode?> NoValues = new Dictionary<StateAddress, JsonNode?>();

		private StateReadResult(SaveDataStatus status, IReadOnlyDictionary<StateAddress, JsonNode?> values, IReadOnlyList<StateAddress> missing, string? diagnostics)
		{
			Status = status;
			Values = values;
			Missing = missing;
			Diagnostics = diagnostics;
		}

		public SaveDataStatus Status { get; }

		/// <summary>The value of every requested address when <see cref="SaveDataStatus.Ok"/>, otherwise empty.</summary>
		public IReadOnlyDictionary<StateAddress, JsonNode?> Values { get; }

		/// <summary>The addresses that do not exist when <see cref="SaveDataStatus.NotFound"/>, otherwise empty.</summary>
		public IReadOnlyList<StateAddress> Missing { get; }

		/// <summary>Set when <see cref="SaveDataStatus.Failed"/>: the Storage and the reason, without connection information or secrets.</summary>
		public string? Diagnostics { get; }

		public static StateReadResult Read(IReadOnlyDictionary<StateAddress, JsonNode?> values)
			=> new StateReadResult(SaveDataStatus.Ok, values ?? throw new ArgumentNullException(nameof(values)), Array.Empty<StateAddress>(), null);

		public static StateReadResult NotFound(IReadOnlyList<StateAddress> missing)
			=> new StateReadResult(SaveDataStatus.NotFound, NoValues, missing ?? throw new ArgumentNullException(nameof(missing)), null);

		public static StateReadResult Failed(string diagnostics)
			=> new StateReadResult(SaveDataStatus.Failed, NoValues, Array.Empty<StateAddress>(), diagnostics ?? throw new ArgumentNullException(nameof(diagnostics)));
	}

	/// <summary>state.initial_read: point reads only. Storage errors are returned as Failed, not thrown.</summary>
	public interface IStateReader
	{
		/// <summary>Ok with the value of every address, NotFound with the addresses that do not exist, or Failed.</summary>
		Task<StateReadResult> ReadAsync(IReadOnlyCollection<StateAddress> addresses, CancellationToken cancellationToken);
	}

	/// <summary>What the registered adapter is: its Storage value and the Storage capabilities it provides.</summary>
	public sealed record StorageDescriptor(string Storage, IReadOnlyList<string> Capabilities);

	/// <summary>The Storage capability names.</summary>
	public static class StorageCapabilities
	{
		public const string SaveDataSaveLoad = "savedata.save_load";

		public const string StateInitialRead = "state.initial_read";
	}

	/// <summary>The stored key range every adapter accepts.</summary>
	public static class StoredKey
	{
		public const int MaxCodePoints = 512;

		/// <summary>True for text of 1 to 512 code points without an unpaired surrogate.</summary>
		public static bool IsValid(string? storedKey)
		{
			if (string.IsNullOrEmpty(storedKey))
			{
				return false;
			}
			var codePoints = 0;
			for (var index = 0; index < storedKey.Length; index++)
			{
				if (char.IsHighSurrogate(storedKey[index]) && index + 1 < storedKey.Length && char.IsLowSurrogate(storedKey[index + 1]))
				{
					index++;
				}
				else if (char.IsSurrogate(storedKey[index]))
				{
					return false;
				}
				codePoints++;
			}
			return codePoints <= MaxCodePoints;
		}
	}
}
