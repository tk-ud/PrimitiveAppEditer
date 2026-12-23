/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - AWS Lambda Host Library, C#: capability verification in the INIT phase (library.host-lambda-csharp)
 *  Specification SSOT: docs/primitive-app-editor/AWS Lambda DynamoDB Library.md (8. Capability at Host startup)
 *  Boundary: Host Storage Library.md (8. Capability: the derivation rules of Build Validation)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Linq;
using PrimitiveAppEditor.Storage;

namespace PrimitiveAppEditor.HostLibrary.Lambda
{
	/// <summary>
	/// What the Build Validation of an Editor Build Target checks, for a Build outside the Editor: the capabilities the backend Context
	/// needs are within those of this Host and the registered Storage. A named Persistence Scope is decided per request instead (403).
	/// </summary>
	public static class LambdaCapabilities
	{
		private const string Context = "backend";

		/// <summary>The capabilities of the Host Library Registry.</summary>
		public static IReadOnlyList<string> Host { get; } = Array.AsReadOnly(new[]
		{
			"runtime.http", "runtime.in_process", "persistence.host", "persistence.endpoint", "persistence.scope.named",
		});

		/// <summary>Storage -> its adapter in the Storage Library Registry. A name only: no adapter is referenced.</summary>
		public static IReadOnlyDictionary<string, string> Storages { get; } = new Dictionary<string, string>(StringComparer.Ordinal)
		{
			["postgresql"] = "storage-postgresql-csharp",
			["dynamodb"] = "storage-dynamodb-csharp",
		};

		/// <summary>The capabilities <paramref name="definition"/> needs from the backend Context.</summary>
		public static IReadOnlyList<(string Capability, bool OfStorage)> Required(PrimitiveHostDefinition definition)
		{
			if (definition is null)
			{
				throw new ArgumentNullException(nameof(definition));
			}
			var required = new List<(string Capability, bool OfStorage)>();
			if (definition.RunsIn(Context))
			{
				required.Add(("runtime.http", false));
				required.Add(("runtime.in_process", false));
				// Every Binding has a target address, whose row the Host reads at Load.
				required.Add((StorageCapabilities.StateInitialRead, true));
			}
			var remote = definition.PersistenceBindings("frontend").Count > 0;
			if (remote)
			{
				required.Add(("persistence.endpoint", false));
			}
			if (remote || definition.PersistenceBindings(Context).Count > 0)
			{
				required.Add(("persistence.host", false));
				required.Add((StorageCapabilities.SaveDataSaveLoad, true));
			}
			return required;
		}

		/// <summary>Throws when the Storage is not a registered one or a needed capability is not provided.</summary>
		public static void Verify(PrimitiveHostDefinition definition, StorageDescriptor storage)
		{
			if (storage is null)
			{
				throw new ArgumentNullException(nameof(storage));
			}
			if (!Storages.TryGetValue(storage.Storage, out var library))
			{
				throw new PrimitiveLambdaHostStartupException($"storage '{storage.Storage}' is not in the Storage Library Registry ({string.Join(" | ", Storages.Keys)})");
			}
			foreach (var (capability, ofStorage) in Required(definition))
			{
				if (!(ofStorage ? storage.Capabilities : Host).Contains(capability, StringComparer.Ordinal))
				{
					throw new PrimitiveLambdaHostStartupException($"host capability unavailable (context '{Context}' capability '{capability}' library '{(ofStorage ? library : PrimitiveLambdaHost.LibraryId)}')");
				}
			}
		}
	}
}
