using System.Text.Json;
using System.Text.Json.Nodes;
using Npgsql;
using PrimitiveApplication.Api;

namespace BusinessApp;

/// <summary>Aggregate conditions (§14.2). The same rules check registered specs (Deploy / admin API) and the spec of one execution.</summary>
public static class AggregateSpec
{
	private static readonly string[] Functions = ["count", "sum", "avg", "min", "max"];

	/// <summary>Violations as (path, message). With <paramref name="user"/>, the read permission and the exposure are checked too.</summary>
	public static List<(string Path, string Message)> Validate(JsonNode? spec, IReadOnlyDictionary<Guid, Tbl> tables, IReadOnlyList<RegDto> dtos, CurrentUser? user)
	{
		var errors = new List<(string, string)>();
		if (!Known(spec, "spec", "target", "measures", "group_by", "period")) { return errors; }
		var members = new List<Tbl>();
		Tbl? main = null;
		if (Known(spec!["target"], "target", "table_id", "dto_id"))
		{
			var (table, dto) = (spec["target"]!["table_id"], spec["target"]!["dto_id"]);
			if (table is null == dto is null) { errors.Add(("target", "Exactly one of table_id and dto_id is required.")); }
			else if (table is not null)
			{
				if (Id(table) is { } id && tables.TryGetValue(id, out main)) { members.Add(main); }
				else { errors.Add(("target.table_id", "The table does not exist.")); }
			}
			else if (Id(dto) is { } id && dtos.FirstOrDefault(d => d.Uuid == id) is { } found && tables.TryGetValue(found.MainTable, out main))
			{
				members.Add(main);
				members.AddRange(Json.Parse<List<Join>>(found.Relations).Where(j => tables.ContainsKey(j.JoinTable)).Select(j => tables[j.JoinTable]));
			}
			else { errors.Add(("target.dto_id", "The DTO does not exist.")); }
			if (user is not null && members.Any(m => !m.CanRead(user))) { errors.Add(("target", "The table cannot be read.")); }
		}
		if (spec["measures"] is not JsonArray { Count: > 0 } measures) { errors.Add(("measures", "At least one measure is required.")); }
		else
		{
			for (var i = 0; i < measures.Count; i++)
			{
				var path = $"measures[{i}]";
				if (!Known(measures[i], path, "function", "column")) { continue; }
				var function = Str(measures[i]!["function"]);
				if (!Functions.Contains(function)) { errors.Add(($"{path}.function", "Must be count, sum, avg, min or max.")); continue; }
				if (measures[i]!["column"] is null && function == "count") { continue; }
				if (Column(measures[i]!["column"], $"{path}.column") is not { } column) { continue; }
				var allowed = function switch { "count" => true, "sum" or "avg" => column.Kind is "int" or "double", _ => column.Kind is "int" or "double" or "date" or "timestamp" };
				if (!allowed) { errors.Add(($"{path}.column", $"{function} is not available for a column of kind {column.Kind}.")); }
			}
		}
		if (spec["group_by"] is { } groups)
		{
			if (groups is not JsonArray list) { errors.Add(("group_by", "Must be an array.")); }
			else
			{
				for (var i = 0; i < list.Count; i++)
				{
					if (Column(list[i], $"group_by[{i}]") is { } column && column.Kind is not ("uuid" or "text" or "int" or "bool" or "date" or "enum")) { errors.Add(($"group_by[{i}]", $"A column of kind {column.Kind} cannot be a group.")); }
				}
			}
		}
		if (Known(spec["period"], "period", "kind"))
		{
			var kind = Str(spec["period"]!["kind"]);
			if (kind is not ("business" or "created")) { errors.Add(("period.kind", "Must be business or created.")); }
			else if (main is not null && kind == "business" && (main.Role("period_start") is null || main.Role("period_end") is null || user is not null && Search.Period(main, user) is null)) { errors.Add(("period.kind", "The main table has no business period.")); }
			else if (main is not null && kind == "created" && Search.Created(main) is null) { errors.Add(("period.kind", "The main table has no creation time.")); }
		}
		return errors;

		bool Known(JsonNode? node, string path, params string[] keys)
		{
			if (node is not JsonObject o) { errors.Add((path, "Must be an object.")); return false; }
			var unknown = o.Where(p => !keys.Contains(p.Key)).Select(p => p.Key).ToList();
			errors.AddRange(unknown.Select(k => ($"{path}.{k}", "Unknown key.")));
			return unknown.Count == 0;
		}

		Col? Column(JsonNode? node, string path)
		{
			if (!Known(node, path, "table_id", "column_uuid")) { return null; }
			var table = members.FirstOrDefault(m => m.Uuid == Id(node!["table_id"]));
			var column = table?.Columns.FirstOrDefault(c => c.Uuid == Id(node!["column_uuid"]));
			if (table is null || column is null || user is not null && !table.IsVisible(column, user)) { errors.Add((path, "The column does not exist in the target.")); return null; }
			return column;
		}
	}

	private static string? Str(JsonNode? node) => node is JsonValue v && v.GetValueKind() == JsonValueKind.String ? v.GetValue<string>() : null;
	public static Guid? Id(JsonNode? node) => Guid.TryParse(Str(node), out var id) ? id : null;
}

/// <summary>Aggregates (§14): one engine for registered and ad-hoc specs, saved results and their state transitions.</summary>
public sealed class AggregateApi(NpgsqlDataSource source, Mutator mutator)
{
	private static readonly Guid Aggregated = RegistryIds.Tables["aggregated"].Table;
	private static readonly string[] Fields = ["aggregate_id", "spec", "period_kind", "start_date", "end_date", "values", "status", "operator", "recomputed_from", "created_at"];

	public void Map(RouteGroupBuilder api)
	{
		var aggregates = api.MapGroup("/aggregates").RequireAuthorization("Authenticated");
		aggregates.MapPost("/run", (Delegate)RunAsync);
		aggregates.MapGet("", (Delegate)ListAsync);
		aggregates.MapGet("/{id}", (Delegate)GetAsync);
		aggregates.MapPost("/{id}/recompute", (Delegate)RecomputeAsync);
		aggregates.MapPatch("/{id}/status", (Delegate)StatusAsync).RequireAuthorization("Manager");
	}

	private static async Task<JsonObject> ComputeAsync(Mutation mutation, JsonObject spec, DateOnly start, DateOnly end)
	{
		var (registry, user) = (mutation.Registry, mutation.User);
		var errors = AggregateSpec.Validate(spec, registry.Tables.ToDictionary(t => t.Uuid), registry.Dtos, user);
		if (errors.Count > 0) { throw AppException.Validation(errors.GroupBy(e => e.Path).ToDictionary(g => g.Key, g => g.Select(e => e.Message).ToArray())); }
		var dto = AggregateSpec.Id(spec["target"]!["dto_id"]) is { } dtoId ? registry.Dtos.First(d => d.Uuid == dtoId) : null;
		var main = registry.Find(dto?.MainTable ?? AggregateSpec.Id(spec["target"]!["table_id"])!.Value)!;
		var from = Source.Build(registry, main, dto);
		var groups = (spec["group_by"] as JsonArray ?? []).Select(Resolve).ToList();
		var measures = spec["measures"]!.AsArray().Select(m => (Function: (string)m!["function"]!, Column: m["column"] is { } c ? Resolve(c) : default((string Sql, Col Column)?))).ToList();
		var parameters = new Parameters();
		var select = groups.Select(g => g.Sql).Concat(measures.Select(m => m.Column is { } c ? $"{m.Function}({c.Sql})" : "count(*)"));
		var tail = groups.Count == 0 ? "" : $" GROUP BY {string.Join(", ", groups.Select(g => g.Sql))} ORDER BY {string.Join(", ", groups.Select(g => $"{g.Sql} ASC NULLS LAST"))}";
		var rows = await mutation.Db.RowsAsync($"SELECT {string.Join(", ", select)} FROM {from.From}{Search.Where(Conditions())}{tail}", [.. parameters.Values]);
		var result = new JsonArray();
		foreach (var row in rows)
		{
			var group = new JsonObject();
			for (var i = 0; i < groups.Count; i++) { group[groups[i].Column.Uuid.ToString()] = Json.Node(Values.Response(groups[i].Column, row[i])); }
			var values = new JsonArray();
			for (var i = 0; i < measures.Count; i++)
			{
				var value = row[groups.Count + i];
				values.Add(value is null ? null : Json.Node(measures[i] is { Function: "min" or "max", Column: { } c } ? Values.Response(c.Column, value) : value));
			}
			result.Add(new JsonObject { ["group"] = group, ["measures"] = values });
		}
		return new JsonObject { ["rows"] = result, ["computed_at"] = ResponseValue.FormatTimestamp(await mutation.Db.NowAsync()) };

		(string Sql, Col Column) Resolve(JsonNode? reference)
		{
			var (alias, table) = from.Members.First(m => m.Table.Uuid == AggregateSpec.Id(reference!["table_id"]));
			var column = table.Columns.First(c => c.Uuid == AggregateSpec.Id(reference!["column_uuid"]));
			return (Source.Column(alias, column), column);
		}

		// the days are inclusive; for a timestamp they are UTC days
		List<string> Conditions()
		{
			if ((string)spec["period"]!["kind"]! == "created")
			{
				if (!user.IsAdmin) { throw AppException.Forbidden(); }
				var created = Source.Column("m", Search.Created(main)!);
				return [$"{created} >= {parameters.Add(Day(start))}", $"{created} < {parameters.Add(Day(end.AddDays(1)))}"];
			}
			var (first, last) = Search.Period(main, user)!.Value;
			var (a, b) = (Source.Column("m", first), Source.Column("m", last));
			return first.Kind == "date"
				? [$"{a} <= {parameters.Add(end)}", $"({b} >= {parameters.Add(start)} OR {b} IS NULL)"]
				: [$"{a} < {parameters.Add(Day(end.AddDays(1)))}", $"({b} >= {parameters.Add(Day(start))} OR {b} IS NULL)"];
		}

		static DateTime Day(DateOnly day) => day.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
	}

	private static async Task<Outcome> SaveAsync(Mutation mutation, Guid? aggregate, JsonObject spec, DateOnly start, DateOnly end, Guid? from)
	{
		var values = await ComputeAsync(mutation, spec, start, end);
		var uuid = await mutation.InsertAsync("aggregated", new Dictionary<string, object?>
		{
			["aggregate_id"] = aggregate, ["spec"] = spec.ToJsonString(), ["period_kind"] = (string)spec["period"]!["kind"]!, ["start_date"] = start, ["end_date"] = end,
			["values"] = values.ToJsonString(), ["status"] = """{"state":"draft"}""", ["operator"] = mutation.User.Uuid, ["recomputed_from"] = from,
		});
		return new Outcome(201, new { uuid, values }, uuid);
	}

	private async Task<IResult> RunAsync(HttpContext context)
	{
		var body = await Input.BodyAsync(context);
		Input.Only(body, "aggregate_id", "spec", "start_date", "end_date");
		return await mutator.RunAsync(CurrentUser.Of(context), new("aggregate.run", "insert", "POST", "/api/aggregates/run", Aggregated, null, body), async mutation =>
		{
			var (aggregate, given) = (Input.OptionalUuid(body, "aggregate_id"), body["spec"]);
			if (aggregate is null == given is null) { throw AppException.Field("spec", "Exactly one of aggregate_id and spec is required."); }
			var (start, end) = (Input.Date(body, "start_date"), Input.Date(body, "end_date"));
			if (end < start) { throw AppException.Field("end_date", "Must not be before the start date."); }
			var spec = aggregate is { } id ? JsonNode.Parse((mutation.Registry.Aggregates.FirstOrDefault(a => a.Uuid == id) ?? throw AppException.NotFound()).Spec) : given!.DeepClone();
			return await SaveAsync(mutation, aggregate, spec as JsonObject ?? throw AppException.Field("spec", "Must be an object."), start, end, null);
		});
	}

	private static bool Visible(Dictionary<string, object?> row, CurrentUser user) =>
		user.IsManager || (Guid)row["operator"]! == user.Uuid || JsonNode.Parse((string)row["status"]!)!["send"]?.GetValue<bool>() == true;

	private static Dictionary<string, object?> Response(AppTable table, Dictionary<string, object?> row)
	{
		var item = new Dictionary<string, object?> { ["uuid"] = row["uuid"] };
		foreach (var field in Fields) { item[field] = Values.Response(table.Columns[field], row[field]); }
		return item;
	}

	private async Task<IResult> ListAsync(HttpContext context)
	{
		var (limit, offset) = Input.Page(context);
		var (user, aggregate) = (CurrentUser.Of(context), Input.QueryUuid(context, "aggregate_id"));
		await using var connection = await source.OpenConnectionAsync();
		var (table, db) = ((await RegistrySnapshot.LoadAsync(connection)).App("aggregated"), new Db(connection, null));
		var (parameters, conditions) = (new Parameters(), new List<string>());
		if (aggregate is { } id) { conditions.Add($"{table["aggregate_id"]} = {parameters.Add(id)}"); }
		if (!user.IsManager) { conditions.Add($"({table["operator"]} = {parameters.Add(user.Uuid)} OR {table["status"]}->>'send' = 'true')"); }
		var total = await db.ScalarAsync<long>($"SELECT count(*) FROM {table}{Search.Where(conditions)}", [.. parameters.Values]);
		var rows = await db.SelectAsync(table, $"{Search.Where(conditions)} ORDER BY {table["created_at"]} DESC, uuid LIMIT {limit} OFFSET {offset}", [.. parameters.Values]);
		return Results.Json(new { data = rows.Select(r => Response(table, r)), total });
	}

	private async Task<IResult> GetAsync(HttpContext context, string id)
	{
		await using var connection = await source.OpenConnectionAsync();
		var table = (await RegistrySnapshot.LoadAsync(connection)).App("aggregated");
		var row = await new Db(connection, null).GetAsync(table, BusinessModule.Id(id));
		return row is not null && Visible(row, CurrentUser.Of(context)) ? Results.Json(Response(table, row)) : throw AppException.NotFound();
	}

	private async Task<IResult> RecomputeAsync(HttpContext context, string id)
	{
		var body = await Input.BodyAsync(context);
		Input.Only(body);
		var uuid = BusinessModule.Id(id);
		return await mutator.RunAsync(CurrentUser.Of(context), new("aggregate.recompute", "insert", "POST", "/api/aggregates/{id}/recompute", Aggregated, uuid, body), async mutation =>
		{
			var row = await mutation.Db.GetAsync(mutation.Registry.App("aggregated"), uuid);
			if (row is null || !Visible(row, mutation.User)) { throw AppException.NotFound(); }
			return await SaveAsync(mutation, (Guid?)row["aggregate_id"], JsonNode.Parse((string)row["spec"]!)!.AsObject(), Day(row["start_date"]!), Day(row["end_date"]!), uuid);
		});

		static DateOnly Day(object value) => value is DateOnly day ? day : DateOnly.FromDateTime((DateTime)value);
	}

	private async Task<IResult> StatusAsync(HttpContext context, string id)
	{
		var body = await Input.BodyAsync(context);
		Input.Only(body, "transition");
		var transition = Input.Text(body, "transition");
		if (transition is not ("apply" or "revert" or "send" or "complete")) { throw AppException.Field("transition", "Must be apply, revert, send or complete."); }
		var uuid = BusinessModule.Id(id);
		return await mutator.RunAsync(CurrentUser.Of(context), new($"aggregate.{transition}", "update", "PATCH", "/api/aggregates/{id}/status", Aggregated, uuid, body), async mutation =>
		{
			var table = mutation.Registry.App("aggregated");
			var row = await mutation.Db.GetAsync(table, uuid, forUpdate: true) ?? throw AppException.NotFound();
			var status = JsonNode.Parse((string)row["status"]!)!;
			var now = ((string)status["state"]!, status["send"]?.GetValue<bool>() ?? false, status["completed"]?.GetValue<bool>() ?? false);
			var next = (transition, now) switch
			{
				("apply", ("draft", _, _)) => Applied(false, false),
				("revert", ("applied", false, _)) => new JsonObject { ["state"] = "draft" },
				("send", ("applied", false, _)) => Applied(true, false),
				("complete", ("applied", true, false)) => Applied(true, true),
				_ => throw AppException.Transition($"'{transition}' is not possible in the current state."),
			};
			await mutation.Db.UpdateAsync(table, uuid, new Dictionary<string, object?> { ["status"] = next.ToJsonString() });
			return new Outcome(200, new { mutation_uuid = mutation.Uuid, uuid, status = next }, uuid);
		});

		static JsonObject Applied(bool send, bool completed) => new() { ["state"] = "applied", ["send"] = send, ["completed"] = completed };
	}
}
