/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Storage Conformance, a PostgreSQL database of one test (library.storage-postgresql-csharp)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (5.1 Storage Conformance Vectors: logical model)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using Npgsql;
using NpgsqlTypes;
using PrimitiveAppEditor.PersistenceHostConformance;
using PrimitiveAppEditor.Storage;
using PrimitiveAppEditor.Storage.PostgreSql;

namespace PrimitiveAppEditor.StorageConformance
{
	/// <summary>
	/// Seeds and reads the logical model with its own SQL, so an error of the adapter cannot hide itself. Application Tables are
	/// created as the Build projects them: schema items, the row identity column uuid and the column type of the kind.
	/// </summary>
	public sealed class PostgreSqlDatabase : IAsyncDisposable
	{
		private readonly JsonArray _tables;
		private readonly NpgsqlDataSource _dataSource;

		private PostgreSqlDatabase(string connectionString, JsonArray tables)
		{
			ConnectionString = connectionString;
			_tables = tables;
			_dataSource = NpgsqlDataSource.Create(connectionString);
		}

		public string ConnectionString { get; }

		/// <summary>The <c>application.definition.json</c> of the created tables.</summary>
		public string Definition => new JsonObject { ["tables"] = new JsonArray(_tables.Select(table => (JsonNode)new JsonObject
		{
			["uuid"] = StorageVectors.Text(table!, "uuid"),
			["schema"] = "items",
			["name"] = StorageVectors.Text(table!, "name"),
			["columns"] = new JsonArray(table!["columns"]!.AsArray().Select(column => (JsonNode)new JsonObject
			{
				["uuid"] = StorageVectors.Text(column!, "uuid"),
				["name"] = StorageVectors.Text(column!, "name"),
				["kind"] = StorageVectors.Text(column!, "kind"),
				["elementKind"] = null,
			}).Prepend(new JsonObject { ["uuid"] = null, ["name"] = "uuid", ["kind"] = "uuid", ["elementKind"] = null }).ToArray()),
		}).ToArray()) }.ToJsonString();

		public static async Task<PostgreSqlDatabase> CreateAsync(PostgresCluster cluster, JsonObject? entry = null)
		{
			var database = new PostgreSqlDatabase(cluster.CreateDatabaseConnectionString(), entry is null ? new JsonArray() : entry["initial"]!["tables"]!.AsArray());
			if (entry is null)
			{
				return database;
			}
			var initial = StorageVectors.InitialOf(entry);
			foreach (var (uuid, timestamp) in initial.SaveEvents)
			{
				await database.ExecuteAsync("INSERT INTO logs.savedata VALUES (@p0, @p1)", (NpgsqlDbType.Uuid, uuid), (NpgsqlDbType.TimestampTz, timestamp.UtcDateTime));
			}
			foreach (var row in initial.Current)
			{
				await database.ExecuteAsync("INSERT INTO registry.current VALUES (@p0, @p1, @p2, @p3)",
					(NpgsqlDbType.Uuid, row.Uuid), (NpgsqlDbType.Uuid, row.SaveId), (NpgsqlDbType.Text, row.Key), (NpgsqlDbType.Jsonb, row.Data?.ToJsonString() ?? "null"));
			}
			await database.ExecuteAsync("CREATE SCHEMA items");
			foreach (var table in database._tables)
			{
				var columns = table!["columns"]!.AsArray();
				var name = $"items.\"{StorageVectors.Text(table, "name")}\"";
				await database.ExecuteAsync($"CREATE TABLE {name} (uuid UUID PRIMARY KEY{string.Concat(columns.Select(column => $", \"{StorageVectors.Text(column!, "name")}\" {TypeOf(column!).Sql}"))})");
				foreach (var row in table["rows"]!.AsArray())
				{
					var values = columns.Select(column => (TypeOf(column!).Type, ToColumn(StorageVectors.Text(column!, "kind"), row!["values"]![StorageVectors.Text(column!, "uuid")])));
					await database.ExecuteAsync($"INSERT INTO {name} VALUES (@p0{string.Concat(columns.Select((_, index) => $", @p{index + 1}"))})",
						values.Prepend((NpgsqlDbType.Uuid, Guid.Parse(StorageVectors.Text(row!, "uuid")))).ToArray());
				}
			}
			return database;
		}

		public PostgreSqlStorage CreateStorage(Func<Guid>? generateUuid = null)
			=> new PostgreSqlStorage(NpgsqlDataSource.Create(ConnectionString), () => PostgreSqlTableLayout.Parse(Definition), generateUuid);

		public async Task ExecuteAsync(string sql, params (NpgsqlDbType Type, object Value)[] parameters)
		{
			await using var command = _dataSource.CreateCommand(sql);
			for (var index = 0; index < parameters.Length; index++)
			{
				command.Parameters.Add(new NpgsqlParameter($"p{index}", parameters[index].Type) { Value = parameters[index].Value });
			}
			await command.ExecuteNonQueryAsync();
		}

		public async Task<StorageState> SnapshotAsync()
		{
			var events = new Dictionary<Guid, DateTimeOffset>();
			await foreach (var reader in QueryAsync("SELECT uuid, timestamptz FROM logs.savedata"))
			{
				events.Add(reader.GetGuid(0), new DateTimeOffset(reader.GetDateTime(1)));
			}
			var current = new List<StoredCurrent>();
			await foreach (var reader in QueryAsync("SELECT uuid, \"saveId\", key, data::text FROM registry.current"))
			{
				current.Add(new StoredCurrent(reader.GetGuid(0), reader.GetGuid(1), reader.GetString(2), JsonNode.Parse(reader.GetString(3))));
			}
			var values = new Dictionary<StateAddress, JsonNode?>();
			foreach (var table in _tables)
			{
				foreach (var column in table!["columns"]!.AsArray())
				{
					await foreach (var reader in QueryAsync($"SELECT uuid, to_jsonb(\"{StorageVectors.Text(column!, "name")}\")::text FROM items.\"{StorageVectors.Text(table, "name")}\""))
					{
						values.Add(new StateAddress(StorageVectors.Text(table, "uuid"), reader.GetGuid(0).ToString(), StorageVectors.Text(column!, "uuid")),
							reader.IsDBNull(1) ? null : JsonNode.Parse(reader.GetString(1)));
					}
				}
			}
			return new StorageState(events, current, values);
		}

		private async IAsyncEnumerable<NpgsqlDataReader> QueryAsync(string sql)
		{
			await using var command = _dataSource.CreateCommand(sql);
			await using var reader = await command.ExecuteReaderAsync();
			while (await reader.ReadAsync())
			{
				yield return reader;
			}
		}

		private static (string Sql, NpgsqlDbType Type) TypeOf(JsonNode column) => StorageVectors.Text(column, "kind") switch
		{
			"int" => ("BIGINT", NpgsqlDbType.Bigint),
			"double" => ("DOUBLE PRECISION", NpgsqlDbType.Double),
			"bool" => ("BOOLEAN", NpgsqlDbType.Boolean),
			"text" => ("TEXT", NpgsqlDbType.Text),
			"json" => ("JSONB", NpgsqlDbType.Jsonb),
			var kind => throw new InvalidOperationException($"unknown kind '{kind}'"),
		};

		private static object ToColumn(string kind, JsonNode? value) => value is null ? DBNull.Value : kind switch
		{
			"int" => value.GetValue<long>(),
			"double" => value.GetValue<double>(),
			"bool" => value.GetValue<bool>(),
			"text" => value.GetValue<string>(),
			_ => value.ToJsonString(),
		};

		public ValueTask DisposeAsync() => _dataSource.DisposeAsync();
	}
}
