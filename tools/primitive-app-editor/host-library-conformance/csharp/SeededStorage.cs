/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Host Conformance, the Storage adapters of the vectors (library.host-aspnetcore-csharp)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (4. Host Conformance Vectors, 10. swapping only the Port registration)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using Microsoft.Extensions.DependencyInjection;
using PrimitiveAppEditor.PersistenceHostConformance;
using PrimitiveAppEditor.Storage;
using PrimitiveAppEditor.Storage.PostgreSql;
using PrimitiveAppEditor.StorageConformance;

namespace PrimitiveAppEditor.HostConformance
{
	/// <summary>A seeded Storage. <see cref="Register"/> is the only thing that differs between the adapters.</summary>
	public sealed class SeededStorage : IAsyncDisposable
	{
		private readonly Func<ValueTask> _dispose;

		private SeededStorage(Action<IServiceCollection> register, Func<Task<StorageState>> read, Func<ValueTask> dispose)
		{
			Register = register;
			ReadAsync = read;
			_dispose = dispose;
		}

		public Action<IServiceCollection> Register { get; }

		public Func<Task<StorageState>> ReadAsync { get; }

		/// <param name="initial"><c>{ savedata, current, tables }</c> of the vectors.</param>
		public static async Task<SeededStorage> CreateAsync(string adapter, PostgresCluster cluster, JsonObject initial)
		{
			var entry = new JsonObject { ["initial"] = initial.DeepClone() };
			if (adapter == "in-memory")
			{
				var storage = new InMemoryStorage();
				storage.Seed(StorageVectors.InitialOf(entry));
				return new SeededStorage(services => Add(services, storage, InMemoryStorage.Descriptor), () => Task.FromResult(storage.Snapshot()), () => ValueTask.CompletedTask);
			}
			var database = await PostgreSqlDatabase.CreateAsync(cluster, entry);
			return new SeededStorage(services =>
			{
				services.AddSingleton(_ => database.CreateStorage());
				services.AddSingleton<ISaveDataStorage>(provider => provider.GetRequiredService<PostgreSqlStorage>());
				services.AddSingleton<IStateReader>(provider => provider.GetRequiredService<PostgreSqlStorage>());
				services.AddSingleton(PostgreSqlStorage.Descriptor);
			}, database.SnapshotAsync, database.DisposeAsync);
		}

		private static void Add<T>(IServiceCollection services, T storage, StorageDescriptor descriptor) where T : class, ISaveDataStorage, IStateReader
		{
			services.AddSingleton<ISaveDataStorage>(storage);
			services.AddSingleton<IStateReader>(storage);
			services.AddSingleton(descriptor);
		}

		public ValueTask DisposeAsync() => _dispose();
	}
}
