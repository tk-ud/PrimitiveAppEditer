using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using PrimitiveApplication.Api;

namespace BusinessApp;

/// <summary>Registry read API (§7.3) and Registry administration (§7.4).</summary>
public sealed class RegistryApi(NpgsqlDataSource source, Mutator mutator, ILogger<RegistryApi> logger)
{
	public void Map(RouteGroupBuilder api)
	{
		var registry = api.MapGroup("/registry").RequireAuthorization("Authenticated");
		registry.MapGet("/tables", (Delegate)TablesAsync);
		registry.MapGet("/dtos", (Delegate)DtosAsync);
		registry.MapGet("/enums", (Delegate)EnumsAsync);
		registry.MapGet("/aggregates", (Delegate)AggregatesAsync);

		var admin = api.MapGroup("/admin/registry").RequireAuthorization("Admin");
		foreach (var (path, kind) in new[] { ("tables", "table"), ("dtos", "dto"), ("enums", "enum"), ("aggregates", "aggregate") })
		{
			admin.MapGet($"/{path}", () => AdminListAsync(kind));
			admin.MapGet($"/{path}/{{id}}", (HttpContext context, string id) => AdminGetAsync(kind, BusinessModule.Id(id)));
			admin.MapPost($"/{path}", (Delegate)((HttpContext context) => ChangeAsync(context, kind, path, "insert", null)));
			admin.MapPatch($"/{path}/{{id}}", (HttpContext context, string id) => ChangeAsync(context, kind, path, "update", BusinessModule.Id(id)));
			admin.MapDelete($"/{path}/{{id}}", (HttpContext context, string id) => ChangeAsync(context, kind, path, "delete", BusinessModule.Id(id)));
		}
		admin.MapGet("/history", (Delegate)HistoryAsync);
		admin.MapGet("/deploys", (Delegate)DeploysAsync);
	}

	// ---- §7.3 ----

	private async Task<RegistrySnapshot> LoadAsync()
	{
		await using var connection = await source.OpenConnectionAsync();
		return await RegistrySnapshot.LoadAsync(connection);
	}

	/// <summary>An entry as returned by the API; <paramref name="user"/> null = the administration view (nothing is left out).</summary>
	private static JsonObject View(RegEntry entry, CurrentUser? user)
	{
		var view = new JsonObject { ["uuid"] = entry.Uuid.ToString(), ["index"] = entry.Index, ["name"] = entry.Name, ["label"] = entry.Label };
		switch (entry)
		{
			case RegTable t:
				view["schema"] = t.Schema;
				view["columns"] = JsonNode.Parse(t.Columns);
				view["app_metadata"] = JsonNode.Parse(t.AppMetadata);
				break;
			case RegDto t:
				view["main_table"] = t.MainTable.ToString();
				view["relations"] = JsonNode.Parse(t.Relations);
				view["search_surface"] = JsonNode.Parse(t.SearchSurface);
				view["calendar_todo_rendering"] = t.CalendarTodoRendering;
				break;
			case RegEnum t:
				view["values"] = JsonNode.Parse(t.Values);
				view["group_tags"] = Json.Node(t.GroupTags);
				break;
			case RegAggregate t:
				view["spec"] = JsonNode.Parse(t.Spec);
				break;
		}
		if (user is null or { IsAdmin: true }) { view["origin"] = entry.Origin; }
		view["created_at"] = ResponseValue.FormatTimestamp(entry.CreatedAt);
		view["updated_at"] = ResponseValue.FormatTimestamp(entry.UpdatedAt);
		return view;
	}

	private static JsonObject View(Tbl table, CurrentUser user)
	{
		var visible = table.Visible(user).ToList();
		var ids = visible.Select(c => c.Uuid.ToString()).ToHashSet();
		var meta = new JsonObject { ["crud"] = new JsonObject { ["read"] = table.Read, ["write"] = table.Write } };
		// a role or an exposure entry of a column the user cannot see is left out as well
		meta["roles"] = new JsonObject((table.Meta["roles"] as JsonObject ?? []).Where(r => ids.Contains((string)r.Value!)).Select(r => KeyValuePair.Create(r.Key, r.Value?.DeepClone())));
		meta["columns"] = new JsonObject(visible.Select(c => KeyValuePair.Create(c.Uuid.ToString(), (JsonNode?)new JsonObject { ["exposure"] = table.Exposure(c) })));
		var view = new JsonObject
		{
			["uuid"] = table.Uuid.ToString(), ["index"] = table.Index, ["schema"] = table.Schema, ["name"] = table.Name, ["label"] = table.Label, ["columns"] = Json.Node(visible), ["app_metadata"] = meta,
		};
		if (user.IsAdmin) { view["origin"] = table.Origin; }
		return view;
	}

	private async Task<IResult> TablesAsync(HttpContext context)
	{
		var (user, id) = (CurrentUser.Of(context), Input.QueryUuid(context, "table_id"));
		var tables = (await LoadAsync()).Tables.Where(t => (user.IsAdmin || t.CanRead(user)) && (id is null || t.Uuid == id)).ToList();
		return id is not null && tables.Count == 0 ? throw AppException.NotFound() : Results.Json(new { data = tables.Select(t => View(t, user)) });
	}

	private async Task<IResult> DtosAsync(HttpContext context)
	{
		var (user, id, main) = (CurrentUser.Of(context), Input.QueryUuid(context, "dto_id"), Input.QueryUuid(context, "main_table"));
		var registry = await LoadAsync();
		var dtos = registry.Dtos.Where(d => (id is null || d.Uuid == id) && (main is null || d.MainTable == main) && Source.Tables(registry, d) is { } tables && tables.All(t => user.IsAdmin || t.CanRead(user))).ToList();
		return id is not null && dtos.Count == 0 ? throw AppException.NotFound() : Results.Json(new { data = dtos.Select(d => View(d, user)) });
	}

	private async Task<IResult> EnumsAsync(HttpContext context)
	{
		var user = CurrentUser.Of(context);
		var tags = context.Request.Query["group_tags"].Where(t => !string.IsNullOrEmpty(t)).ToList();
		return Results.Json(new { data = (await LoadAsync()).Enums.Where(e => tags.All(t => e.GroupTags.Contains(t, StringComparer.Ordinal))).Select(e => View(e, user)) });
	}

	private async Task<IResult> AggregatesAsync(HttpContext context)
	{
		var user = CurrentUser.Of(context);
		return Results.Json(new { data = (await LoadAsync()).Aggregates.Select(a => View(a, user)) });
	}

	// ---- §7.4 ----

	private static async Task<List<RegEntry>> EntriesAsync(RegContext context, string kind) => kind switch
	{
		"table" => (await context.Tables.OrderBy(e => e.Index).ThenBy(e => e.Uuid).ToListAsync()).Cast<RegEntry>().ToList(),
		"dto" => (await context.Dtos.OrderBy(e => e.Index).ThenBy(e => e.Uuid).ToListAsync()).Cast<RegEntry>().ToList(),
		"enum" => (await context.Enums.OrderBy(e => e.Index).ThenBy(e => e.Uuid).ToListAsync()).Cast<RegEntry>().ToList(),
		_ => (await context.Aggregates.OrderBy(e => e.Index).ThenBy(e => e.Uuid).ToListAsync()).Cast<RegEntry>().ToList(),
	};

	private async Task<IResult> AdminListAsync(string kind)
	{
		await using var connection = await source.OpenConnectionAsync();
		await using var context = RegContext.On(connection);
		return Results.Json(new { data = (await EntriesAsync(context, kind)).Select(e => View(e, null)) });
	}

	private async Task<IResult> AdminGetAsync(string kind, Guid id)
	{
		await using var connection = await source.OpenConnectionAsync();
		await using var context = RegContext.On(connection);
		return Results.Json(new { data = View((await EntriesAsync(context, kind)).FirstOrDefault(e => e.Uuid == id) ?? throw AppException.NotFound(), null) });
	}

	private async Task<IResult> HistoryAsync(HttpContext context)
	{
		var (limit, offset) = Input.Page(context);
		var (registry, entity) = (Input.Query(context, "registry"), Input.QueryUuid(context, "entity_uuid"));
		await using var connection = await source.OpenConnectionAsync();
		await using var reg = RegContext.On(connection);
		var query = reg.History.AsNoTracking().Where(h => (registry == null || h.Registry == registry) && (entity == null || h.EntityUuid == entity));
		var rows = await query.OrderByDescending(h => h.CreatedAt).ThenBy(h => h.Uuid).Skip(offset).Take(limit).ToListAsync();
		return Results.Json(new
		{
			data = rows.Select(h => new
			{
				uuid = h.Uuid, registry = h.Registry, entity_uuid = h.EntityUuid, action = h.Action, before = Parse(h.Before), after = Parse(h.After), actor = h.Actor, user = h.User, deploy = h.Deploy, created_at = ResponseValue.FormatTimestamp(h.CreatedAt),
			}),
			total = await query.LongCountAsync(),
		});
	}

	private static JsonNode? Parse(string? json) => json is null ? null : JsonNode.Parse(json);

	private async Task<IResult> DeploysAsync(HttpContext context)
	{
		var (limit, offset) = Input.Page(context);
		await using var connection = await source.OpenConnectionAsync();
		await using var reg = RegContext.On(connection);
		var rows = await reg.Deploys.AsNoTracking().OrderByDescending(d => d.StartedAt).ThenBy(d => d.Uuid).Skip(offset).Take(limit).ToListAsync();
		return Results.Json(new
		{
			data = rows.Select(d => new
			{
				uuid = d.Uuid, status = d.Status, definition_hash = d.DefinitionHash, summary = Parse(d.Summary), started_at = ResponseValue.FormatTimestamp(d.StartedAt), finished_at = d.FinishedAt is { } at ? ResponseValue.FormatTimestamp(at) : null,
			}),
			total = await reg.Deploys.LongCountAsync(),
		});
	}

	private async Task<IResult> ChangeAsync(HttpContext context, string kind, string path, string action, Guid? id)
	{
		var body = await Input.BodyAsync(context);
		Input.Only(body, action == "delete" ? "confirm_drop_data" : "data");
		var method = action switch { "insert" => "POST", "update" => "PATCH", _ => "DELETE" };
		// a generated uuid is not part of the request: the target is Guid.Empty until the entry exists
		var given = id ?? AggregateSpec.Id((body["data"] as JsonObject)?["uuid"]) ?? Guid.Empty;
		var request = new MutationRequest($"registry.{kind}.{action}", action, method, $"/api/admin/registry/{path}{(id is null ? "" : "/{id}")}", given, id, body);
		var deviations = new List<string>();
		var result = await mutator.RunAsync(CurrentUser.Of(context), request, mutation => ApplyAsync(mutation, kind, action, id, body, deviations), registryChange: true);
		if (deviations.Count > 0)
		{
			logger.LogWarning("The physical schema now differs from the Editor definition: {Deviations}. A redeploy that changes the physical schema is rejected until the definition is restored.", string.Join("; ", deviations));
		}
		return result;
	}

	private static async Task<Outcome> ApplyAsync(Mutation mutation, string kind, string action, Guid? id, JsonObject body, List<string> deviations)
	{
		var (connection, transaction) = (mutation.Db.Connection, mutation.Db.Transaction);
		await mutation.Db.ExecuteAsync("SET LOCAL reg.change_source = 'admin'");
		await using var context = RegContext.On(connection, transaction);
		var all = new Dictionary<string, List<RegEntry>>();
		foreach (var each in new[] { "table", "dto", "enum", "aggregate" }) { all[each] = await EntriesAsync(context, each); }
		var now = DateTime.UtcNow;
		RegEntry entry;
		JsonObject? before = null;
		var fields = new HashSet<string>();
		if (action == "insert")
		{
			entry = kind switch { "table" => new RegTable(), "dto" => new RegDto(), "enum" => new RegEnum(), _ => new RegAggregate() };
			(entry.Uuid, entry.Origin, entry.CreatedAt) = (Guid.NewGuid(), "application", now);
		}
		else
		{
			entry = all[kind].FirstOrDefault(e => e.Uuid == id) ?? throw AppException.NotFound();
			before = View(entry, null);
		}
		if (action == "delete")
		{
			all[kind].Remove(entry);
			context.Remove(entry);
		}
		else
		{
			if (body["data"] is not JsonObject data) { throw AppException.Field("data", "Must be a JSON object."); }
			fields = data.Select(p => p.Key).ToHashSet();
			try { Assign(entry, data, action == "insert"); }
			catch (RegistryFormatException e) { throw AppException.Field(e.Path, e.Reason); }
			if (action == "insert")
			{
				if (all.Values.SelectMany(e => e).Any(e => e.Uuid == entry.Uuid)) { throw AppException.Conflict("An entry with the same uuid already exists.", new Dictionary<string, string[]> { ["uuid"] = ["The uuid is already used."] }); }
				all[kind].Add(entry);
				context.Add(entry);
			}
			entry.UpdatedAt = now;
			if (all[kind].Any(e => e != entry && e.Name == entry.Name && (e as RegTable)?.Schema == (entry as RegTable)?.Schema)) { throw AppException.Conflict("An entry with the same name already exists.", new Dictionary<string, string[]> { ["name"] = ["The name is already used."] }); }
		}
		var errors = RegistryRules.Validate(new RegistryState(all["table"].Cast<RegTable>().ToList(), all["dto"].Cast<RegDto>().ToList(), all["enum"].Cast<RegEnum>().ToList(), all["aggregate"].Cast<RegAggregate>().ToList()));
		// a violation in what the request does not contain is a reference to something the request removes
		var own = errors.Where(e => e.Entity == entry.Uuid && (action == "insert" || fields.Contains(e.Path.Split('.', '[')[0]))).ToList();
		if (own.Count > 0) { throw AppException.Validation(Group(own)); }
		if (errors.Count > 0)
		{
			var names = string.Join(", ", errors.Select(e => all.Values.SelectMany(x => x).First(x => x.Uuid == e.Entity).Name).Distinct());
			throw AppException.Conflict($"The entry is still referenced by: {names}.", Group(errors));
		}
		if (action == "delete" && entry is RegTable dropped)
		{
			var hasRows = await mutation.Db.ScalarAsync<bool>($"SELECT EXISTS (SELECT 1 FROM {Tbl.From(dropped).Qualified})");
			if (hasRows && Input.OptionalBool(body, "confirm_drop_data") != true) { throw new AppException(409, "confirmation_required", "The table has rows. Confirm that its data is deleted."); }
		}
		context.History.Add(new RegistryHistory
		{
			Uuid = Guid.NewGuid(), Registry = kind, EntityUuid = entry.Uuid, Action = action, Before = before?.ToJsonString(), After = action == "delete" ? null : View(entry, null).ToJsonString(), Actor = "admin", User = mutation.User.Uuid, CreatedAt = now,
		});
		try
		{
			await context.SaveChangesAsync();
			if (kind == "enum" && action == "update") { await RegistryRules.CheckEnumRowsAsync(mutation.Db, all["table"].Cast<RegTable>(), entry.Uuid); }
		}
		catch (Exception e) when ((e as PostgresException ?? e.InnerException as PostgresException) is { SqlState: "RG001" } p)
		{
			var field = string.IsNullOrEmpty(p.ColumnName) ? "name" : $"columns.{p.ColumnName}";
			throw AppException.Conflict($"The existing data does not allow the change ({field}: {p.MessageText}).", new Dictionary<string, string[]> { [field] = [p.MessageText] });
		}
		if (entry is RegTable { Origin: "editor" } changed) { deviations.AddRange(await DeviationsAsync(mutation.Db, changed, action == "delete")); }
		return new Outcome(action == "insert" ? 201 : 200, new { mutation_uuid = mutation.Uuid, uuid = entry.Uuid }, entry.Uuid, entry.Uuid);

		static Dictionary<string, string[]> Group(IEnumerable<RegistryError> errors) => errors.GroupBy(e => e.Path).ToDictionary(g => g.Key, g => g.Select(e => e.Message).Distinct().ToArray());
	}

	/// <summary>Physical attributes of an Editor Table that differ from the last deployed definition (§7.4 origin); a redeploy is rejected by the Core while they differ.</summary>
	private static async Task<List<string>> DeviationsAsync(Db db, RegTable table, bool deleted)
	{
		var definition = await db.ScalarAsync<string>("SELECT t::text FROM (SELECT definition FROM reg.deploy_state WHERE status = 'succeeded' ORDER BY finished_at DESC LIMIT 1) d, jsonb_array_elements(d.definition->'registry'->'tables') t WHERE t->>'uuid' = $1", table.Uuid.ToString());
		if (definition is null) { return []; }
		var editor = JsonNode.Parse(definition)!;
		var name = $"{(string)editor["schema"]!}.{(string)editor["name"]!}";
		if (deleted) { return [$"{name} (removed)"]; }
		var result = new List<string>();
		if ((string)editor["schema"]! != table.Schema || (string)editor["name"]! != table.Name) { result.Add($"{name} (renamed to {table.Schema}.{table.Name})"); }
		var columns = JsonNode.Parse(table.Columns)!.AsArray().ToDictionary(c => (string)c!["uuid"]!, c => c!);
		foreach (var column in editor["columns"]!.AsArray())
		{
			var now = columns.GetValueOrDefault((string)column!["uuid"]!);
			string[] fields = now is null ? ["removed"] :
				[.. new[] { "name", "kind", "element_kind", "not_null" }.Where(f => !JsonNode.DeepEquals(column[f], now[f])), .. new[] { "unique", "searchable" }.Where(f => (bool)column[f]! && !(bool)now[f]!)];
			if (fields.Length > 0) { result.Add($"{name}.{(string)column["name"]!} ({string.Join(", ", fields)})"); }
		}
		return result;
	}

	/// <summary>Writes the given fields into the entry; an insert needs every field except the ones the Application can complete (uuid, metadata).</summary>
	private static void Assign(RegEntry entry, JsonObject data, bool insert)
	{
		string[] own = entry switch
		{
			RegTable => ["schema", "columns", "app_metadata"], RegDto => ["main_table", "relations", "search_surface", "calendar_todo_rendering"], RegEnum => ["values", "group_tags"], _ => ["spec"],
		};
		RegistryReader.Known(data, "", insert ? ["uuid", "index", "name", "label", .. own] : ["index", "name", "label", .. own]);
		if (data.ContainsKey("uuid")) { entry.Uuid = RegistryReader.Uuid(data, "uuid", ""); }
		if (Has("index")) { entry.Index = RegistryReader.Int(data, "index", ""); }
		if (Has("name")) { entry.Name = RegistryReader.Text(data, "name", ""); }
		if (Has("label")) { entry.Label = RegistryReader.Text(data, "label", ""); }
		switch (entry)
		{
			case RegTable t:
				if (Has("schema")) { t.Schema = RegistryReader.Text(data, "schema", ""); }
				if (Has("columns"))
				{
					var columns = RegistryReader.Array(data, "columns", "").DeepClone().AsArray();
					foreach (var column in columns.OfType<JsonObject>()) { column.TryAdd("uuid", Guid.NewGuid().ToString()); }
					t.Columns = new JsonArray(RegistryReader.Columns(columns, "columns").OrderBy(c => (int)c!["index"]!).Select(c => c!.DeepClone()).ToArray()).ToJsonString();
				}
				if (data.ContainsKey("app_metadata")) { t.AppMetadata = RegistryReader.Object(data["app_metadata"], "app_metadata").ToJsonString(); }
				break;
			case RegDto t:
				if (Has("main_table")) { t.MainTable = RegistryReader.Uuid(data, "main_table", ""); }
				if (Has("relations")) { t.Relations = RegistryReader.Relations(RegistryReader.Array(data, "relations", ""), "relations").ToJsonString(); }
				if (data.ContainsKey("search_surface")) { t.SearchSurface = RegistryReader.Surface(RegistryReader.Array(data, "search_surface", ""), "search_surface").ToJsonString(); }
				if (data.ContainsKey("calendar_todo_rendering")) { t.CalendarTodoRendering = RegistryReader.Bool(data, "calendar_todo_rendering", ""); }
				break;
			case RegEnum t:
				if (Has("values")) { t.Values = RegistryReader.EnumValues(RegistryReader.Array(data, "values", ""), "values").ToJsonString(); }
				if (Has("group_tags")) { t.GroupTags = RegistryReader.Texts(RegistryReader.Array(data, "group_tags", ""), "group_tags").Select(g => (string)g!).ToArray(); }
				break;
			case RegAggregate t:
				if (Has("spec")) { t.Spec = RegistryReader.Object(data["spec"], "spec").ToJsonString(); }
				break;
		}

		bool Has(string key) => insert || data.ContainsKey(key);
	}
}
