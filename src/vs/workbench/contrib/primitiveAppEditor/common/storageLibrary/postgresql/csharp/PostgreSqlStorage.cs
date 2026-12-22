/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - PostgreSQL Storage Library, C# (library.storage-postgresql-csharp)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (5. Storage Contract, 5.3 Storage Library)
 *  Boundary: App Editer.md (31. Persistence Host: Save Data Storage (PostgreSQL), Storage Operation, 32. Runtime Save Data)
 *  Depends on the Storage Port and Npgsql only: no Runtime Library, Function Library or Host type.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using Npgsql;
using NpgsqlTypes;

namespace PrimitiveAppEditor.Storage.PostgreSql
{
	/// <summary>
	/// The Storage Port on PostgreSQL: Save Data in the Core-owned <c>logs.savedata</c> / <c>registry.current</c>, and point reads of
	/// Application Table rows. It performs what it is asked once: it does not interpret stored keys, create tables or retry.
	/// </summary>
	public sealed class PostgreSqlStorage : ISaveDataStorage, IStateReader, IAsyncDisposable, IDisposable
	{
		private const string InsertSaveEvent = "INSERT INTO \"logs\".\"savedata\" (\"uuid\", \"timestamptz\") VALUES (@uuid, @timestamptz)";
		private const string UpsertCurrent = "INSERT INTO \"registry\".\"current\" (\"uuid\", \"saveId\", \"key\", \"data\") VALUES (@uuid, @saveId, @key, @data) "
			+ "ON CONFLICT (\"key\") DO UPDATE SET \"saveId\" = EXCLUDED.\"saveId\", \"data\" = EXCLUDED.\"data\"";
		private const string SelectCurrent = "SELECT \"data\"::text FROM \"registry\".\"current\" WHERE \"key\" = @key";

		private const string InvalidKey = "the stored key is not text of 1 to 512 code points";

		private readonly NpgsqlDataSource _dataSource;
		private readonly Lazy<PostgreSqlTableLayout> _layout;
		private readonly Func<Guid> _generateUuid;

		/// <param name="dataSource">The Application database. This Storage disposes it.</param>
		/// <param name="layout">The physical placement of the Application Tables, asked for by the first state.initial_read.</param>
		/// <param name="generateUuid">Generator of Save Event and current identities (default: <see cref="Guid.NewGuid"/>).</param>
		public PostgreSqlStorage(NpgsqlDataSource dataSource, Func<PostgreSqlTableLayout> layout, Func<Guid>? generateUuid = null)
		{
			_dataSource = dataSource ?? throw new ArgumentNullException(nameof(dataSource));
			_layout = new Lazy<PostgreSqlTableLayout>(layout ?? throw new ArgumentNullException(nameof(layout)), LazyThreadSafetyMode.PublicationOnly);
			_generateUuid = generateUuid ?? Guid.NewGuid;
		}

		public static StorageDescriptor Descriptor { get; } =
			new StorageDescriptor("postgresql", Array.AsReadOnly(new[] { StorageCapabilities.SaveDataSaveLoad, StorageCapabilities.StateInitialRead }));

		public async Task<SaveDataResult> SaveAsync(string storedKey, JsonNode? data, CancellationToken cancellationToken)
		{
			if (!StoredKey.IsValid(storedKey))
			{
				return SaveDataResult.Failed(PostgreSqlDiagnostics.Text("save", InvalidKey));
			}
			try
			{
				var json = PostgreSqlJson.Write(data);
				await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken).ConfigureAwait(false);
				// Leaving the block without a commit rolls back, so a failure keeps neither the Save Event nor the current row.
				await using var transaction = await connection.BeginTransactionAsync(cancellationToken).ConfigureAwait(false);
				var saveId = _generateUuid();
				await using (var command = new NpgsqlCommand(InsertSaveEvent, connection, transaction))
				{
					command.Parameters.Add(new NpgsqlParameter("uuid", NpgsqlDbType.Uuid) { Value = saveId });
					command.Parameters.Add(new NpgsqlParameter("timestamptz", NpgsqlDbType.TimestampTz) { Value = DateTime.UtcNow });
					await command.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
				}
				await using (var command = new NpgsqlCommand(UpsertCurrent, connection, transaction))
				{
					command.Parameters.Add(new NpgsqlParameter("uuid", NpgsqlDbType.Uuid) { Value = _generateUuid() });
					command.Parameters.Add(new NpgsqlParameter("saveId", NpgsqlDbType.Uuid) { Value = saveId });
					command.Parameters.Add(new NpgsqlParameter("key", NpgsqlDbType.Text) { Value = storedKey });
					command.Parameters.Add(new NpgsqlParameter("data", NpgsqlDbType.Jsonb) { Value = json });
					await command.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
				}
				// A commit that has started is not cancelled: its outcome would be unknown.
				await transaction.CommitAsync(CancellationToken.None).ConfigureAwait(false);
				return SaveDataResult.Saved();
			}
			catch (Exception error) when (!IsCancellation(error, cancellationToken))
			{
				return SaveDataResult.Failed(PostgreSqlDiagnostics.Of("save", error));
			}
		}

		public async Task<SaveDataResult> LoadAsync(string storedKey, CancellationToken cancellationToken)
		{
			if (!StoredKey.IsValid(storedKey))
			{
				return SaveDataResult.Failed(PostgreSqlDiagnostics.Text("load", InvalidKey));
			}
			try
			{
				await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken).ConfigureAwait(false);
				await using var command = new NpgsqlCommand(SelectCurrent, connection);
				command.Parameters.Add(new NpgsqlParameter("key", NpgsqlDbType.Text) { Value = storedKey });
				await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
				return await reader.ReadAsync(cancellationToken).ConfigureAwait(false)
					? SaveDataResult.Loaded(PostgreSqlJson.Read(reader.GetString(0)))
					: SaveDataResult.NotFound();
			}
			catch (Exception error) when (!IsCancellation(error, cancellationToken))
			{
				return SaveDataResult.Failed(PostgreSqlDiagnostics.Of("load", error));
			}
		}

		public async Task<StateReadResult> ReadAsync(IReadOnlyCollection<StateAddress> addresses, CancellationToken cancellationToken)
		{
			if (addresses is null)
			{
				throw new ArgumentNullException(nameof(addresses));
			}
			try
			{
				var requested = addresses.Distinct().ToArray();
				var values = new Dictionary<StateAddress, JsonNode?>();
				if (requested.Length > 0)
				{
					var layout = _layout.Value;
					var located = requested.Select(address => (Address: address, Table: layout.Find(address.Table), Row: Guid.TryParse(address.Row, out var row) ? row : (Guid?)null))
						.Select(entry => (entry.Address, entry.Table, entry.Row, Column: entry.Table?.Find(entry.Address.Column)))
						.Where(entry => entry.Column is not null && entry.Row is not null)
						.ToArray();
					await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken).ConfigureAwait(false);
					foreach (var table in located.GroupBy(entry => entry.Table!))
					{
						await ReadTableAsync(connection, table.Key, table.Select(entry => (entry.Address, entry.Row!.Value, entry.Column!)).ToArray(), values, cancellationToken).ConfigureAwait(false);
					}
				}
				var missing = requested.Where(address => !values.ContainsKey(address)).ToArray();
				return missing.Length > 0 ? StateReadResult.NotFound(missing) : StateReadResult.Read(values);
			}
			catch (Exception error) when (!IsCancellation(error, cancellationToken))
			{
				return StateReadResult.Failed(PostgreSqlDiagnostics.Of("initial_read", error));
			}
		}

		/// <summary>Reads the addressed columns of the addressed rows of one table. An address whose row does not exist adds no value.</summary>
		private static async Task ReadTableAsync(
			NpgsqlConnection connection, PostgreSqlTable table, IReadOnlyList<(StateAddress Address, Guid Row, PostgreSqlColumn Column)> addresses,
			Dictionary<StateAddress, JsonNode?> values, CancellationToken cancellationToken)
		{
			var columns = addresses.Select(entry => entry.Column).Distinct().ToArray();
			var rows = addresses.ToLookup(entry => entry.Row);
			var select = string.Join(", ", new[] { PostgreSqlTableLayout.RowIdentity }.Concat(columns.Select(column => column.Name)).Select(PostgreSqlTableLayout.Quote));
			await using var command = new NpgsqlCommand($"SELECT {select} FROM {table.Qualified} WHERE {PostgreSqlTableLayout.Quote(PostgreSqlTableLayout.RowIdentity)} = ANY(@rows)", connection);
			command.Parameters.Add(new NpgsqlParameter("rows", NpgsqlDbType.Array | NpgsqlDbType.Uuid) { Value = rows.Select(row => row.Key).ToArray() });
			await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
			while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
			{
				foreach (var (address, _, column) in rows[reader.GetGuid(0)])
				{
					var ordinal = Array.IndexOf(columns, column) + 1;
					values[address] = reader.IsDBNull(ordinal) ? null : PostgreSqlJson.FromColumn(column, reader.GetValue(ordinal));
				}
			}
		}

		private static bool IsCancellation(Exception error, CancellationToken cancellationToken) => error is OperationCanceledException && cancellationToken.IsCancellationRequested;

		public void Dispose() => _dataSource.Dispose();

		public ValueTask DisposeAsync() => _dataSource.DisposeAsync();
	}

	/// <summary>Diagnostics name the Storage, the operation and the reason. Exception messages are left out: they can carry the host, user or database.</summary>
	internal static class PostgreSqlDiagnostics
	{
		public static string Text(string operation, string reason) => $"postgresql: {operation} failed: {reason}";

		public static string Of(string operation, Exception error) => Text(operation, error switch
		{
			PostgresException postgres => $"{Condition(postgres.SqlState)} (SQLSTATE {postgres.SqlState})",
			TimeoutException or NpgsqlException { InnerException: TimeoutException } => "timeout",
			NpgsqlException => "the connection to PostgreSQL failed",
			PostgreSqlStorageException storage => storage.Message,
			_ => $"unexpected {error.GetType().Name}",
		});

		/// <summary>The SQLSTATE class in words.</summary>
		private static string Condition(string sqlState) => (sqlState.Length < 2 ? "" : sqlState[..2]) switch
		{
			"08" => "connection exception",
			"22" => "a value PostgreSQL cannot store",
			"23" => "constraint violation",
			"28" => "authorization refused",
			"40" => "transaction rollback",
			"42" => "the schema or the privileges do not match",
			"53" => "insufficient resources",
			"57" => "operator intervention",
			_ => "PostgreSQL error",
		};
	}

	/// <summary>A failure found by this Library; its message goes into the diagnostics, so it holds no connection information.</summary>
	internal sealed class PostgreSqlStorageException : Exception
	{
		public PostgreSqlStorageException(string message) : base(message)
		{
		}
	}
}
