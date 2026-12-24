using System.Text.Json;
using System.Text.Json.Nodes;
using Npgsql;
using PrimitiveApplication.Api;

namespace BusinessApp;

/// <summary>Generic CRUD, history / state / restore and search on the registered Tables (§7.5, §9, §10).</summary>
public sealed class CrudApi(NpgsqlDataSource source, Mutator mutator)
{
	public void Map(RouteGroupBuilder api)
	{
		var crud = api.MapGroup("/crud").RequireAuthorization("Authenticated");
		crud.MapGet("/search", (Delegate)SearchAsync);
		crud.MapGet("/{id}", (Delegate)GetAsync);
		crud.MapPost("", (Delegate)InsertAsync);
		crud.MapPatch("/{id}", (Delegate)UpdateAsync);
		crud.MapDelete("/{id}", (Delegate)DeleteAsync);
		crud.MapGet("/{id}/history", (Delegate)HistoryAsync);
		crud.MapGet("/{id}/state", (Delegate)StateAsync);
		crud.MapPost("/{id}/restore", (Delegate)RestoreAsync);
	}

	// ---- read ----

	private static bool IncludeDeleted(HttpContext context, CurrentUser user)
	{
		var include = Input.QueryBool(context, "include_deleted");
		return include && !user.IsAdmin ? throw AppException.Forbidden() : include;
	}

	private static Tbl Readable(RegistrySnapshot registry, Guid id, CurrentUser user)
	{
		var table = registry.Find(id) ?? throw AppException.NotFound();
		return table.CanRead(user) ? table : throw AppException.Forbidden();
	}

	private static RegDto? Dto(RegistrySnapshot registry, Tbl main, Guid? id, CurrentUser user)
	{
		if (id is null) { return null; }
		var dto = registry.Dtos.FirstOrDefault(d => d.Uuid == id) ?? throw AppException.NotFound();
		if (dto.MainTable != main.Uuid) { throw AppException.Field("dto_id", "The main table of the DTO is another table."); }
		var tables = Source.Tables(registry, dto) ?? throw AppException.NotFound();
		return tables.All(t => t.CanRead(user)) ? dto : throw AppException.Forbidden();
	}

	private async Task<IResult> SearchAsync(HttpContext context)
	{
		var user = CurrentUser.Of(context);
		var tableId = Input.RequiredUuid(context, "table_id");
		var dtoId = Input.QueryUuid(context, "dto_id");
		var (limit, offset) = Input.Page(context);
		var (text, period, start, end) = (Input.Query(context, "text"), Input.Query(context, "period"), Input.Query(context, "start"), Input.Query(context, "end"));
		await using var connection = await source.OpenConnectionAsync();
		var registry = await RegistrySnapshot.LoadAsync(connection);
		var main = Readable(registry, tableId, user);
		var from = Source.Build(registry, main, Dto(registry, main, dtoId, user), IncludeDeleted(context, user));
		var (parameters, conditions) = (new Parameters(), new List<string>());
		if (text is not null)
		{
			var columns = Search.TextColumns(from, user);
			if (columns.Count == 0) { throw AppException.Field("text", "The table has no text column to search."); }
			var like = parameters.Add(Search.Like(text));
			conditions.Add("(" + string.Join(" OR ", columns.Select(c => $@"{Source.Column(c.Alias, c.Column)} ILIKE {like} ESCAPE '\'")) + ")");
		}
		if (period is null && (start ?? end) is not null) { throw AppException.Field("period", "A period kind is required with start / end."); }
		if (period is not null) { conditions.AddRange(Search.PeriodConditions(main, user, period, start, end, parameters)); }
		var db = new Db(connection, null);
		var total = await db.ScalarAsync<long>($"SELECT count(*) FROM {from.From}{Search.Where(conditions)}", [.. parameters.Values]);
		var data = await Search.RowsAsync(db, from, user, conditions, parameters, limit, offset);
		return Results.Json(new { table_id = tableId, dto_id = dtoId, mode = Search.Mode(from, user), data, total });
	}

	private async Task<IResult> GetAsync(HttpContext context, string id)
	{
		var user = CurrentUser.Of(context);
		var tableId = Input.RequiredUuid(context, "table_id");
		var dtoId = Input.QueryUuid(context, "dto_id");
		await using var connection = await source.OpenConnectionAsync();
		var registry = await RegistrySnapshot.LoadAsync(connection);
		var main = Readable(registry, tableId, user);
		var from = Source.Build(registry, main, Dto(registry, main, dtoId, user), IncludeDeleted(context, user));
		var parameters = new Parameters();
		var condition = $"m.uuid = {parameters.Add(BusinessModule.Id(id))}";
		var rows = await Search.RowsAsync(new Db(connection, null), from, user, [condition], parameters, 1, 0);
		return rows.Count == 0 ? throw AppException.NotFound() : Results.Json(new { table_id = tableId, dto_id = dtoId, data = rows[0] });
	}

	// ---- write ----

	private static Guid TableId(JsonObject body) => Input.Uuid(body, "table_id");

	private static Tbl Writable(RegistrySnapshot registry, Guid id, CurrentUser user)
	{
		var table = registry.Find(id) ?? throw AppException.NotFound();
		return table.CanWrite(user) ? table : throw AppException.Forbidden();
	}

	/// <summary>The Row, locked; a deleted Row cannot be changed.</summary>
	private static async Task<Dictionary<string, object?>> LockAsync(Mutation mutation, Tbl table, Guid uuid)
	{
		var row = await mutation.Db.RowAsync(table, uuid, forUpdate: true) ?? throw AppException.NotFound();
		return table.Status is { } status && (string?)row[status.Name] == "deleted" ? throw AppException.Deleted() : row;
	}

	/// <summary>§7.5 4.: every violation is reported by Column name; the value rules are the generated API's own.</summary>
	private static List<(Col Column, object? Value)> Validate(RegistrySnapshot registry, Tbl table, JsonObject body, bool isInsert)
	{
		if (!body.TryGetPropertyValue("data", out var node) || node is not JsonObject data) { throw AppException.Field("data", "Must be a JSON object."); }
		var errors = new Dictionary<string, string[]>();
		foreach (var (key, _) in data)
		{
			var column = table.Named(key);
			if (column is null || table.Exposure(column) == "hidden") { errors[key] = ["The column does not exist."]; }
			else if (!column.Writable) { errors[key] = ["The column cannot be written."]; }
		}
		var writable = table.Columns.Where(c => c.Writable && table.Exposure(c) != "hidden").ToList();
		var values = JsonSerializer.SerializeToElement(data);
		foreach (var (key, messages) in RequestValidation.Validate(registry.Definition(table, writable), values, isInsert)) { errors.TryAdd(key, messages); }
		foreach (var column in writable.Where(c => (c.Kind == "int" || c.ElementKind == "int") && !errors.ContainsKey(c.Name) && data[c.Name] is not null))
		{
			var numbers = column.Kind == "array" ? data[column.Name]!.AsArray().Select(n => n!.ToJsonString()) : [data[column.Name]!.ToJsonString()];
			if (numbers.Any(n => !int.TryParse(n, out _))) { errors[column.Name] = ["Must be a 32-bit integer."]; }
		}
		if (errors.Count > 0) { throw AppException.Validation(errors); }
		return writable.Where(c => data.ContainsKey(c.Name)).Select(c => (c, Values.FromJson(c, values.GetProperty(c.Name)))).ToList();
	}

	private static Outcome Done(Mutation mutation, Tbl table, Guid uuid, int status = 200) => new(status, new { mutation_uuid = mutation.Uuid, table_id = table.Uuid, uuid }, uuid);

	private async Task<IResult> InsertAsync(HttpContext context)
	{
		var body = await Input.BodyAsync(context);
		Input.Only(body, "table_id", "data");
		var request = new MutationRequest("crud.insert", "insert", "POST", "/api/crud", TableId(body), null, body);
		return await mutator.RunAsync(CurrentUser.Of(context), request, async mutation =>
		{
			var table = Writable(mutation.Registry, request.TargetTable, mutation.User);
			var values = Validate(mutation.Registry, table, body, isInsert: true);
			if (table.Status is { } status) { values.Add((status, "active")); }
			if (Search.Created(table) is { } created) { values.Add((created, await mutation.Db.NowAsync())); }
			var uuid = Guid.NewGuid();
			await mutation.InsertRowAsync(table, uuid, values);
			return Done(mutation, table, uuid, 201);
		});
	}

	private async Task<IResult> UpdateAsync(HttpContext context, string id)
	{
		var body = await Input.BodyAsync(context);
		Input.Only(body, "table_id", "data");
		var uuid = BusinessModule.Id(id);
		var request = new MutationRequest("crud.update", "update", "PATCH", "/api/crud/{id}", TableId(body), uuid, body);
		return await mutator.RunAsync(CurrentUser.Of(context), request, async mutation =>
		{
			var table = Writable(mutation.Registry, request.TargetTable, mutation.User);
			var row = await LockAsync(mutation, table, uuid);
			await mutation.UpdateRowAsync(table, row, Validate(mutation.Registry, table, body, isInsert: false));
			return Done(mutation, table, uuid);
		});
	}

	private async Task<IResult> DeleteAsync(HttpContext context, string id)
	{
		var body = await Input.BodyAsync(context);
		Input.Only(body, "table_id");
		var uuid = BusinessModule.Id(id);
		var request = new MutationRequest("crud.delete", "delete", "DELETE", "/api/crud/{id}", TableId(body), uuid, body);
		return await mutator.RunAsync(CurrentUser.Of(context), request, async mutation =>
		{
			var table = Writable(mutation.Registry, request.TargetTable, mutation.User);
			// only logical deletion exists: a logs Table or a Table without current_status has no delete (§3.4)
			if (table.Schema != "items" || table.Status is not { } status) { throw AppException.Forbidden(); }
			await LockAsync(mutation, table, uuid);
			await mutation.Db.UpdateRowAsync(table, uuid, [(status, "deleted")]);
			await mutation.StatusAsync(table, uuid, "delete", "deleted");
			return Done(mutation, table, uuid);
		});
	}

	// ---- history ----

	private sealed record Change(Guid Column, string Name, JsonNode? Value);
	private sealed record Entry(Guid Mutation, string Action, string Operation, Guid User, DateTime At, List<Change> Changes, string? Status);

	/// <summary>The successful mutations of one Row in the order of §9.2 (mutations.created_at, uuid).</summary>
	private static async Task<List<Entry>> EntriesAsync(Db db, RegistrySnapshot registry, Tbl table, Guid row)
	{
		var (mutations, data, statuses) = (registry.App("mutations"), registry.App("items_data"), registry.App("items_status"));
		var changes = (await db.SelectAsync(data, $"WHERE {data["table_id"]} = $1 AND {data["row_uuid"]} = $2 ORDER BY {data["created_at"]}, uuid", table.Uuid, row)).ToLookup(d => (Guid)d["mutation_uuid"]!);
		var states = (await db.SelectAsync(statuses, $"WHERE {statuses["table_id"]} = $1 AND {statuses["row_uuid"]} = $2 ORDER BY {statuses["created_at"]}, uuid", table.Uuid, row)).ToLookup(d => (Guid)d["mutation_uuid"]!);
		var recorded = changes.Select(c => c.Key).Union(states.Select(s => s.Key)).ToArray();
		var rows = await db.SelectAsync(mutations, $"WHERE uuid = ANY($1) OR ({mutations["target_table_id"]} = $2 AND {mutations["target_uuid"]} = $3 AND {mutations["status"]} = 'success') ORDER BY {mutations["created_at"]}, uuid", recorded, table.Uuid, row);
		return rows.Select(m => new Entry((Guid)m["uuid"]!, (string)m["action"]!, (string)m["operation"]!, (Guid)m["user"]!, (DateTime)m["created_at"]!,
			changes[(Guid)m["uuid"]!].Select(c => new Change((Guid)c["column_uuid"]!, (string)c["column_name"]!, c["value"] is string v ? JsonNode.Parse(v) : null)).ToList(),
			(string?)states[(Guid)m["uuid"]!].LastOrDefault()?["status"])).ToList();
	}

	private async Task<(RegistrySnapshot Registry, Tbl Table, List<Entry> Entries)> ReadHistoryAsync(HttpContext context, NpgsqlConnection connection, Guid uuid)
	{
		var user = CurrentUser.Of(context);
		var tableId = Input.RequiredUuid(context, "table_id");
		var include = IncludeDeleted(context, user);
		var registry = await RegistrySnapshot.LoadAsync(connection);
		var table = Readable(registry, tableId, user);
		var db = new Db(connection, null);
		var row = await db.RowAsync(table, uuid) ?? throw AppException.NotFound();
		if (table.Status is { } status && (string?)row[status.Name] == "deleted" && !include) { throw AppException.NotFound(); }
		return (registry, table, await EntriesAsync(db, registry, table, uuid));
	}

	private async Task<IResult> HistoryAsync(HttpContext context, string id)
	{
		var user = CurrentUser.Of(context);
		await using var connection = await source.OpenConnectionAsync();
		var (_, table, entries) = await ReadHistoryAsync(context, connection, BusinessModule.Id(id));
		var visible = table.Visible(user).Select(c => c.Uuid).ToHashSet();
		return Results.Json(new
		{
			data = entries.Select(e => new
			{
				mutation_uuid = e.Mutation, action = e.Action, operation = e.Operation, user = e.User, created_at = ResponseValue.FormatTimestamp(e.At),
				changes = e.Changes.Where(c => visible.Contains(c.Column)).Select(c => new { column_uuid = c.Column, column_name = c.Name, value = c.Value }), status = e.Status,
			}),
		});
	}

	/// <summary>Column uuid -> typed value at mutation M, and the last status up to M.</summary>
	private static (Dictionary<Guid, JsonNode?> Values, string? Status) StateAt(List<Entry> entries, Guid at)
	{
		var end = entries.FindIndex(e => e.Mutation == at);
		if (end < 0) { throw AppException.NotFound(); }
		var values = new Dictionary<Guid, JsonNode?>();
		foreach (var change in entries.Take(end + 1).SelectMany(e => e.Changes)) { values[change.Column] = change.Value; }
		return (values, entries.Take(end + 1).LastOrDefault(e => e.Status is not null)?.Status);
	}

	private async Task<IResult> StateAsync(HttpContext context, string id)
	{
		var user = CurrentUser.Of(context);
		var (uuid, at) = (BusinessModule.Id(id), Input.RequiredUuid(context, "mutation_uuid"));
		await using var connection = await source.OpenConnectionAsync();
		var (_, table, entries) = await ReadHistoryAsync(context, connection, uuid);
		var (values, status) = StateAt(entries, at);
		var data = new Dictionary<string, object?> { ["uuid"] = uuid };
		foreach (var column in table.Visible(user).Where(c => values.ContainsKey(c.Uuid))) { data[column.Name] = values[column.Uuid]?["value"]?.DeepClone(); }
		if (status == "deleted" && table.Status is { } deleted) { data[deleted.Name] = "deleted"; }
		return Results.Json(new { table_id = table.Uuid, uuid, mutation_uuid = at, data });
	}

	private async Task<IResult> RestoreAsync(HttpContext context, string id)
	{
		var body = await Input.BodyAsync(context);
		Input.Only(body, "table_id", "mutation_uuid");
		var (uuid, at) = (BusinessModule.Id(id), Input.Uuid(body, "mutation_uuid"));
		var request = new MutationRequest("crud.restore", "update", "POST", "/api/crud/{id}/restore", TableId(body), uuid, body);
		return await mutator.RunAsync(CurrentUser.Of(context), request, async mutation =>
		{
			var table = Writable(mutation.Registry, request.TargetTable, mutation.User);
			var row = await LockAsync(mutation, table, uuid);
			var (state, _) = StateAt(await EntriesAsync(mutation.Db, mutation.Registry, table, uuid), at);
			var data = new JsonObject();
			foreach (var column in table.Columns.Where(c => c.Writable && table.Exposure(c) != "hidden" && state.ContainsKey(c.Uuid))) { data[column.Name] = state[column.Uuid]?["value"]?.DeepClone(); }
			// the values at M must still satisfy the current Column rules
			await mutation.UpdateRowAsync(table, row, Validate(mutation.Registry, table, new JsonObject { ["data"] = data }, isInsert: false));
			return Done(mutation, table, uuid);
		});
	}
}
