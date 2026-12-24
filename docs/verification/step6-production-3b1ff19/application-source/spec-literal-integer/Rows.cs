using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using Npgsql;
using NpgsqlTypes;
using PrimitiveApplication.Api;

namespace BusinessApp;

/// <summary>Kind conversions between JSON, PostgreSQL parameters and responses (App Editer.md §31 Request Validation / Response Value).</summary>
public static class Values
{
	public static NpgsqlDbType Type(string kind) => kind switch
	{
		"uuid" => NpgsqlDbType.Uuid, "int" => NpgsqlDbType.Integer, "double" => NpgsqlDbType.Double, "bool" => NpgsqlDbType.Boolean, "date" => NpgsqlDbType.Date,
		"timestamp" => NpgsqlDbType.TimestampTz, "json" => NpgsqlDbType.Jsonb, _ => NpgsqlDbType.Text,
	};

	public static NpgsqlDbType Type(Col column) => column.Kind == "array" ? NpgsqlDbType.Array | Type(column.ElementKind!) : Type(column.Kind);

	public static NpgsqlParameter Parameter(Col column, object? value) => new() { NpgsqlDbType = Type(column), Value = value ?? DBNull.Value };

	public static object? FromJson(Col column, JsonElement value) => value.ValueKind == JsonValueKind.Null ? null
		: column.Kind != "array" ? Scalar(column.Kind, value)
		: column.ElementKind switch
		{
			"uuid" => Cast<Guid>(column, value), "int" => Cast<int>(column, value), "double" => Cast<double>(column, value), "bool" => Cast<bool>(column, value), "date" => Cast<DateOnly>(column, value), "timestamp" => Cast<DateTime>(column, value), _ => Cast<string>(column, value),
		};

	private static T[] Cast<T>(Col column, JsonElement value) => value.EnumerateArray().Select(i => (T)Scalar(column.ElementKind!, i)).ToArray();

	public static object Scalar(string kind, JsonElement value) => kind switch
	{
		"uuid" => value.GetGuid(),
		"int" => value.GetInt32(),
		"double" => value.GetDouble(),
		"bool" => value.GetBoolean(),
		"date" => DateOnly.ParseExact(value.GetString()!, "yyyy-MM-dd", CultureInfo.InvariantCulture),
		"timestamp" => DateTimeOffset.Parse(value.GetString()!, CultureInfo.InvariantCulture).UtcDateTime,
		"json" => value.GetRawText(),
		_ => value.GetString()!,
	};

	public static object? Response(Col column, object? value) => value is null ? null : ResponseValue.FromDatabase(column.Kind, column.ElementKind, value);

	/// <summary>Whether two stored values are the same value of the Column (json: independent of the key order).</summary>
	public static bool Same(Col column, object? a, object? b) =>
		a is null || b is null ? a is null && b is null : Json.Canonical(Json.Node(Response(column, a))) == Json.Canonical(Json.Node(Response(column, b)));

	/// <summary>Typed value of logs.items_data (§9.1).</summary>
	public static string Typed(Col column, object? value) =>
		new JsonObject { ["kind"] = column.Kind, ["element_kind"] = column.ElementKind, ["value"] = Json.Node(Response(column, value)) }.ToJsonString();
}

/// <summary>A query value parsed from text by the column kind (search / aggregate periods).</summary>
public static class QueryValue
{
	private static readonly System.Text.RegularExpressions.Regex Timestamp = new(@"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,7})?)?(Z|[+-]\d{2}:\d{2})$");

	public static object Parse(string kind, string field, string text)
	{
		if (kind == "date" && DateOnly.TryParseExact(text, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day)) { return day; }
		if (kind == "timestamp" && Timestamp.IsMatch(text) && DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.None, out var instant)) { return instant.UtcDateTime; }
		throw AppException.Field(field, kind == "date" ? "Must be a date (YYYY-MM-DD)." : "Must be an ISO 8601 timestamp with an offset.");
	}
}

/// <summary>Dynamic SQL on items / logs. Identifiers come only from the Registry (quoted); values are always parameters. No EF Core here.</summary>
public sealed class Db(NpgsqlConnection connection, NpgsqlTransaction? transaction)
{
	public NpgsqlConnection Connection { get; } = connection;
	public NpgsqlTransaction? Transaction { get; } = transaction;

	public NpgsqlCommand Command(string sql, IEnumerable<object?> parameters)
	{
		var command = new NpgsqlCommand(sql, Connection, Transaction);
		foreach (var parameter in parameters)
		{
			command.Parameters.Add(parameter as NpgsqlParameter ?? new NpgsqlParameter { Value = parameter ?? DBNull.Value });
		}
		return command;
	}

	public async Task<int> ExecuteAsync(string sql, params object?[] parameters)
	{
		await using var command = Command(sql, parameters);
		return await command.ExecuteNonQueryAsync();
	}

	public async Task<T?> ScalarAsync<T>(string sql, params object?[] parameters)
	{
		await using var command = Command(sql, parameters);
		var value = await command.ExecuteScalarAsync();
		return value is null or DBNull ? default : (T)value;
	}

	public async Task<List<object?[]>> RowsAsync(string sql, params object?[] parameters)
	{
		await using var command = Command(sql, parameters);
		await using var reader = await command.ExecuteReaderAsync();
		var rows = new List<object?[]>();
		while (await reader.ReadAsync())
		{
			var row = new object?[reader.FieldCount];
			for (var i = 0; i < row.Length; i++) { row[i] = reader.IsDBNull(i) ? null : reader.GetValue(i); }
			rows.Add(row);
		}
		return rows;
	}

	private static string ColumnList(Tbl table, string prefix = "") =>
		string.Join(", ", new[] { "uuid" }.Concat(table.Columns.Select(c => c.Name)).Select(n => prefix + TableDefinition.Quote(n)));

	/// <summary>One row by its identity: column name -> stored value (plus uuid).</summary>
	public async Task<Dictionary<string, object?>?> RowAsync(Tbl table, Guid uuid, bool forUpdate = false)
	{
		var rows = await RowsAsync($"SELECT {ColumnList(table)} FROM {table.Qualified} WHERE uuid = $1{(forUpdate ? " FOR UPDATE" : "")}", uuid);
		return rows.Count == 0 ? null : Named(table, rows[0]);
	}

	private static Dictionary<string, object?> Named(Tbl table, object?[] row)
	{
		var result = new Dictionary<string, object?> { ["uuid"] = row[0] };
		for (var i = 0; i < table.Columns.Count; i++) { result[table.Columns[i].Name] = row[i + 1]; }
		return result;
	}

	// ---- Application tables: rows keyed by the logical column names of RegistryIds ----

	public async Task<List<Dictionary<string, object?>>> SelectAsync(AppTable table, string tail, params object?[] parameters)
	{
		var columns = table.Columns.ToList();
		var rows = await RowsAsync($"SELECT uuid{string.Concat(columns.Select(c => ", " + TableDefinition.Quote(c.Value.Name)))} FROM {table} {tail}", parameters);
		return rows.Select(row =>
		{
			var result = new Dictionary<string, object?> { ["uuid"] = row[0] };
			for (var i = 0; i < columns.Count; i++) { result[columns[i].Key] = row[i + 1]; }
			return result;
		}).ToList();
	}

	public async Task<Dictionary<string, object?>?> GetAsync(AppTable table, Guid uuid, bool forUpdate = false) =>
		(await SelectAsync(table, $"WHERE uuid = $1{(forUpdate ? " FOR UPDATE" : "")}", uuid)).FirstOrDefault();

	public async Task InsertAsync(AppTable table, Guid uuid, IReadOnlyDictionary<string, object?> values)
	{
		var columns = values.Keys.Select(k => table.Columns[k]).ToList();
		await ExecuteAsync($"INSERT INTO {table} (uuid{string.Concat(columns.Select(c => ", " + TableDefinition.Quote(c.Name)))}) VALUES ($1{string.Concat(columns.Select((_, i) => $", ${i + 2}"))})",
			[uuid, .. values.Select(v => (object?)Values.Parameter(table.Columns[v.Key], v.Value))]);
	}

	public Task<int> UpdateAsync(AppTable table, Guid uuid, IReadOnlyDictionary<string, object?> values)
	{
		var assignments = values.Keys.Select((k, i) => $"{table[k]} = ${i + 2}");
		return ExecuteAsync($"UPDATE {table} SET {string.Join(", ", assignments)} WHERE uuid = $1", [uuid, .. values.Select(v => (object?)Values.Parameter(table.Columns[v.Key], v.Value))]);
	}

	public Task<int> InsertRowAsync(Tbl table, Guid uuid, IReadOnlyList<(Col Column, object? Value)> values) =>
		ExecuteAsync($"INSERT INTO {table.Qualified} (uuid{string.Concat(values.Select(v => ", " + TableDefinition.Quote(v.Column.Name)))}) VALUES ($1{string.Concat(values.Select((_, i) => $", ${i + 2}"))})",
			[uuid, .. values.Select(v => (object?)Values.Parameter(v.Column, v.Value))]);

	public Task<int> UpdateRowAsync(Tbl table, Guid uuid, IReadOnlyList<(Col Column, object? Value)> values) =>
		ExecuteAsync($"UPDATE {table.Qualified} SET {string.Join(", ", values.Select((v, i) => $"{TableDefinition.Quote(v.Column.Name)} = ${i + 2}"))} WHERE uuid = $1",
			[uuid, .. values.Select(v => (object?)Values.Parameter(v.Column, v.Value))]);

	/// <summary>clock_timestamp(): the created_at of every Row the Application creates (§1).</summary>
	public async Task<DateTime> NowAsync() => await ScalarAsync<DateTime>("SELECT clock_timestamp()");
}
