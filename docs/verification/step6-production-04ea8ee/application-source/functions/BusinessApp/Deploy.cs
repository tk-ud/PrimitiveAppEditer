using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using PrimitiveApplication.Api;

namespace BusinessApp;

/// <summary>A Deploy reject: the entity / field and the reason go to reg.deploy_state.summary.</summary>
public sealed class DeployException(IReadOnlyList<(string Entity, string Field, string Reason)> errors) : Exception("Deploy rejected: " + string.Join("; ", errors.Select(Text)))
{
	public IReadOnlyList<(string Entity, string Field, string Reason)> Errors { get; } = errors;
	public static string Text((string Entity, string Field, string Reason) e) => e.Field.Length == 0 ? $"{e.Entity}: {e.Reason}" : $"{e.Entity} {e.Field}: {e.Reason}";
	public DeployException(string entity, string field, string reason) : this([(entity, field, reason)]) { }
}

/// <summary>One change of the Application Registry; Before / After are the whole entries, Fields the readable paths.</summary>
public sealed record PlannedChange(string Action, Entity Entity, JsonObject? Before, JsonObject? After, List<string> Fields);

/// <summary>One registry entry as fields; a table's columns are keyed by column uuid so that the difference is taken per column field.</summary>
public sealed record Entity(string Registry, Guid Uuid, JsonObject Fields, DateTime? CreatedAt = null)
{
	public string Name => $"{Registry} '{Fields["name"]}'";
}

/// <summary>
/// Deploy (業務管理アプリ.md §2.5): applies the Application Definition `registry` and the registry metadata to the Application Registry (reg) before
/// the first request is served. The top-level keys of the Definition are never read.
/// </summary>
public sealed class DeployService(NpgsqlDataSource source, IConfiguration configuration, ILogger<DeployService> logger) : IHostedService
{
	private const long DeployLock = 0x5041455F42415031;

	public Task StopAsync(CancellationToken cancellation) => Task.CompletedTask;

	public async Task StartAsync(CancellationToken cancellation)
	{
		await using var connection = await source.OpenConnectionAsync(cancellation);
		await Execute(connection, null, $"SELECT pg_advisory_lock({DeployLock})");
		try
		{
			await using (var context = RegContext.On(connection))
			{
				await context.Database.MigrateAsync(cancellation);
			}
			await DeployAsync(connection);
		}
		finally
		{
			await Execute(connection, null, $"SELECT pg_advisory_unlock({DeployLock})");
		}
	}

	private async Task DeployAsync(NpgsqlConnection connection)
	{
		var deploy = new DeployState { Uuid = Guid.NewGuid(), StartedAt = DateTime.UtcNow };
		await using (var context = RegContext.On(connection))
		{
			context.Deploys.Add(deploy);
			await context.SaveChangesAsync();
		}
		try
		{
			var baseline = await DeployPlan.BaselineAsync(connection, null);
			var definition = DeployPlan.ReadDefinition(configuration);
			deploy.Definition = Json.Canonical(definition);
			deploy.DefinitionHash = Json.Hash(deploy.Definition);
			var target = DeployPlan.Entities(definition);
			await using var transaction = await connection.BeginTransactionAsync();
			await Execute(connection, transaction, "SET LOCAL reg.change_source = 'deploy'");
			var summary = baseline?.DefinitionHash == deploy.DefinitionHash
				? new JsonObject { ["changes"] = new JsonArray() }
				: await ApplyAsync(connection, transaction, deploy.Uuid, DeployPlan.Entities(baseline), target);
			await new AdminBootstrap(configuration, logger).RunAsync(connection, transaction);
			deploy.Status = "succeeded";
			deploy.Summary = summary.ToJsonString();
			deploy.FinishedAt = DateTime.UtcNow;
			await using (var context = RegContext.On(connection, transaction))
			{
				context.Deploys.Update(deploy);
				await context.SaveChangesAsync();
			}
			await transaction.CommitAsync();
			logger.LogInformation("Deploy {Deploy} succeeded with {Count} change(s).", deploy.Uuid, summary["changes"]!.AsArray().Count);
		}
		catch (Exception e)
		{
			var errors = DeployPlan.Reasons(e);
			deploy.Status = "failed";
			deploy.FinishedAt = DateTime.UtcNow;
			deploy.Summary = new JsonObject { ["errors"] = new JsonArray(errors.Select(r => (JsonNode)new JsonObject { ["entity"] = r.Entity, ["field"] = r.Field, ["reason"] = r.Reason }).ToArray()) }.ToJsonString();
			await using var failed = await source.OpenConnectionAsync();
			await using var context = RegContext.On(failed);
			context.Deploys.Update(deploy);
			await context.SaveChangesAsync();
			logger.LogCritical("Deploy {Deploy} failed: {Summary}", deploy.Uuid, deploy.Summary);
			throw new InvalidOperationException($"The Deploy failed: {deploy.Summary}");
		}
	}

	/// <summary>Writes the planned changes; the trigger verifies every changed Table against the physical schema (change source deploy, no DDL).</summary>
	private async Task<JsonObject> ApplyAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, Guid deploy, List<Entity> baseline, List<Entity> target)
	{
		var (changes, entries, state) = await DeployPlan.CreateAsync(connection, transaction, configuration, baseline, target);

		string[] order = ["enum", "table", "dto", "aggregate"];
		// enum -> table (trigger) -> dto -> aggregate; deletions in the opposite order
		foreach (var change in changes.Where(c => c.Action != "delete").OrderBy(c => Array.IndexOf(order, c.Entity.Registry)).ThenBy(c => (int)c.After!["index"]!)
			.Concat(changes.Where(c => c.Action == "delete").OrderByDescending(c => Array.IndexOf(order, c.Entity.Registry))))
		{
			var key = (change.Entity.Registry, change.Entity.Uuid);
			await using var step = RegContext.On(connection, transaction);
			if (change.Action == "insert") { step.Add(entries[key]); }
			else if (change.Action == "update") { step.Update(entries[key]); }
			else { step.Remove(DeployPlan.New(change.Entity.Registry, change.Entity.Uuid, null)); }
			step.History.Add(new RegistryHistory
			{
				Uuid = Guid.NewGuid(), Registry = change.Entity.Registry, EntityUuid = change.Entity.Uuid, Action = change.Action, Before = change.Before?.ToJsonString(), After = change.After?.ToJsonString(),
				Actor = "deploy", Deploy = deploy, CreatedAt = DateTime.UtcNow,
			});
			try { await step.SaveChangesAsync(); }
			catch (DbUpdateException e) when (e.InnerException is PostgresException p) { p.Data["entity"] = change.Entity.Name; throw; }
		}
		foreach (var change in changes.Where(c => c.Action == "update" && c.Entity.Registry == "enum")) { await RegistryRules.CheckEnumRowsAsync(new Db(connection, transaction), state.Tables, change.Entity.Uuid); }
		return new JsonObject
		{
			["changes"] = new JsonArray(changes.Select(c => (JsonNode)new JsonObject { ["action"] = c.Action, ["entity"] = c.Entity.Name, ["fields"] = Json.Node(c.Fields) }).ToArray()),
		};
	}

	private static async Task Execute(NpgsqlConnection connection, NpgsqlTransaction? transaction, string sql)
	{
		await using var command = new NpgsqlCommand(sql, connection, transaction);
		await command.ExecuteNonQueryAsync();
	}
}

/// <summary>
/// What a Deploy changes, and why it is rejected (§2.5). The start-up application and the Application Migration Check use this one difference and these
/// rules; nothing here writes to the database.
/// </summary>
public static class DeployPlan
{
	private const string MetadataSetting = "Registry:MetadataFile";

	/// <summary>The reasons for which the Deploy of this Build Output would be rejected; runs inside the read-only transaction of the Migration Runner.</summary>
	public static async Task<IReadOnlyList<string>> CheckAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, IConfiguration configuration)
	{
		var db = new Db(connection, transaction);
		// before the introduction of the Application Registry there is nothing to compare
		if (!await db.ScalarAsync<bool>("SELECT to_regclass('reg.deploy_state') IS NOT NULL")) { return []; }
		try
		{
			var definition = ReadDefinition(configuration);
			var baseline = await BaselineAsync(connection, transaction);
			if (baseline?.DefinitionHash == Json.Hash(Json.Canonical(definition))) { return []; }
			var before = Entities(baseline);
			var (changes, _, _) = await CreateAsync(connection, transaction, configuration, before, Entities(definition));
			return await EnumValuesInUseAsync(db, connection, transaction, before, changes);
		}
		catch (Exception e) when (e is DeployException or RegistryFormatException) { return Reasons(e).Select(DeployException.Text).ToList(); }
	}

	/// <summary>Columns added at runtime that hold a value the target removes from an Enum. The Core checks the Columns of the Editor.</summary>
	private static async Task<List<string>> EnumValuesInUseAsync(Db db, NpgsqlConnection connection, NpgsqlTransaction transaction, List<Entity> baseline, IReadOnlyList<PlannedChange> changes)
	{
		var reasons = new List<string>();
		var deployed = baseline.Where(e => e.Registry == "table").SelectMany(e => e.Fields["columns"]!.AsObject().Select(c => Guid.Parse(c.Key))).ToHashSet();
		await using var context = RegContext.On(connection, transaction);
		var tables = (await context.Tables.AsNoTracking().ToListAsync()).Select(Tbl.From).ToList();
		foreach (var change in changes.Where(c => c.Action == "update" && c.Entity.Registry == "enum"))
		{
			var values = change.After!["values"]!.AsArray().Select(v => (string)v!["value"]!).ToArray();
			foreach (var (table, column) in tables.SelectMany(t => t.Columns.Where(c => c.Enum == change.Entity.Uuid && !deployed.Contains(c.Uuid)).Select(c => (t, c))))
			{
				var name = TableDefinition.Quote(column.Name);
				if (await db.ScalarAsync<bool>($"SELECT EXISTS (SELECT 1 FROM {table.Qualified} WHERE {name} IS NOT NULL AND NOT ({(column.Kind == "array" ? name : $"ARRAY[{name}]")} <@ $1))", (object)values))
				{
					reasons.Add($"table '{table.Name}' columns.{column.Name}: existing rows hold a value that is removed from the {change.Entity.Name}");
				}
			}
		}
		return reasons;
	}

	/// <summary>The three-way difference: base (last succeeded) -> target is planned where current still equals base; every conflict is reported.</summary>
	public static async Task<(List<PlannedChange> Changes, Dictionary<(string Registry, Guid Uuid), RegEntry> Entries, RegistryState State)> CreateAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, IConfiguration configuration, List<Entity> baseline, List<Entity> target)
	{
		await using var context = RegContext.On(connection, transaction);
		var entries = new Dictionary<(string, Guid), RegEntry>();
		foreach (var e in await context.Enums.ToListAsync()) { entries[("enum", e.Uuid)] = e; }
		foreach (var e in await context.Tables.ToListAsync()) { entries[("table", e.Uuid)] = e; }
		foreach (var e in await context.Dtos.ToListAsync()) { entries[("dto", e.Uuid)] = e; }
		foreach (var e in await context.Aggregates.ToListAsync()) { entries[("aggregate", e.Uuid)] = e; }
		var current = entries.ToDictionary(p => p.Key, p => Current(p.Value));
		var before = baseline.ToDictionary(e => (e.Registry, e.Uuid));
		var after = target.ToDictionary(e => (e.Registry, e.Uuid));
		var errors = new List<(string, string, string)>();
		var changes = new List<PlannedChange>();

		foreach (var (key, wanted) in after)
		{
			current.TryGetValue(key, out var now);
			if (!before.TryGetValue(key, out var old))
			{
				if (now is not null) { errors.Add((wanted.Name, "uuid", "an entry with the same uuid already exists")); }
				else if (current.Values.Any(c => c.Registry == wanted.Registry && (string?)c.Fields["name"] == (string?)wanted.Fields["name"] && (string?)c.Fields["schema"] == (string?)wanted.Fields["schema"])) { errors.Add((wanted.Name, "name", "an entry with the same name already exists")); }
				else { changes.Add(new("insert", wanted, null, wanted.Fields, [])); }
				continue;
			}
			var paths = Differences(old.Fields, wanted.Fields).ToList();
			if (paths.Count == 0) { continue; }
			if (now is null) { errors.Add((wanted.Name, "", "the entry to change does not exist any more")); continue; }
			var merged = now.Fields.DeepClone().AsObject();
			foreach (var path in paths)
			{
				if (!JsonNode.DeepEquals(Get(old.Fields, path), Get(now.Fields, path))) { errors.Add((wanted.Name, string.Join('.', Readable(wanted, old, path)), "the field was changed at runtime")); continue; }
				if (path.Length == 2 && Get(wanted.Fields, path) is JsonObject added && now.Fields["columns"]!.AsObject().Any(c => (string?)c.Value!["name"] == (string?)added["name"]))
				{
					errors.Add((wanted.Name, $"columns.{added["name"]}", "a column with the same name already exists"));
					continue;
				}
				Set(merged, path, Get(wanted.Fields, path)?.DeepClone(), Has(wanted.Fields, path));
			}
			changes.Add(new("update", wanted, now.Fields, merged, paths.Select(p => string.Join('.', Readable(wanted, old, p))).ToList()));
		}
		foreach (var (key, old) in before.Where(p => !after.ContainsKey(p.Key)))
		{
			if (!current.TryGetValue(key, out var now)) { continue; }
			if (!JsonNode.DeepEquals(old.Fields, now.Fields)) { errors.Add((old.Name, "", "the entry to delete was changed at runtime")); }
			else if (old.Registry == "table" && !configuration.GetValue("Deploy:AllowDropTables", false)) { errors.Add((old.Name, "", "dropping a table needs Deploy:AllowDropTables")); }
			else { changes.Add(new("delete", old, now.Fields, null, [])); }
		}
		if (errors.Count > 0) { throw new DeployException(errors); }

		foreach (var change in changes.Where(c => c.Action != "delete"))
		{
			var key = (change.Entity.Registry, change.Entity.Uuid);
			if (change.Action == "insert") { entries[key] = New(change.Entity.Registry, change.Entity.Uuid, change.Entity.CreatedAt); }
			Assign(entries[key], change.After!);
			entries[key].UpdatedAt = DateTime.UtcNow;
		}
		foreach (var change in changes.Where(c => c.Action == "delete")) { entries.Remove((change.Entity.Registry, change.Entity.Uuid)); }
		var state = new RegistryState(entries.Values.OfType<RegTable>().ToList(), entries.Values.OfType<RegDto>().ToList(), entries.Values.OfType<RegEnum>().ToList(), entries.Values.OfType<RegAggregate>().ToList());
		var invalid = RegistryRules.Validate(state);
		if (invalid.Count > 0) { throw new DeployException(invalid.Select(e => (entries.Values.First(x => x.Uuid == e.Entity) is var x ? Current(x).Name : "", e.Path, e.Message)).ToList()); }
		foreach (var same in state.Tables.GroupBy(t => (t.Schema, t.Name)).Where(g => g.Count() > 1)) { throw new DeployException($"table '{same.Key.Name}'", "name", "an entry with the same name already exists"); }
		return (changes, entries, state);
	}

	public static IReadOnlyList<(string Entity, string Field, string Reason)> Reasons(Exception e) => e switch
	{
		DeployException d => d.Errors,
		RegistryFormatException f => [("definition", f.Path, f.Reason)],
		DbUpdateException { InnerException: PostgresException p } => [(p.Data["entity"] as string ?? "physical schema", p.ColumnName ?? "", p.SqlState == "RG001" ? p.MessageText : $"database error {p.SqlState}")],
		PostgresException p => [("database", p.ColumnName ?? "", p.SqlState == "RG001" ? p.MessageText : $"database error {p.SqlState}")],
		_ => [("deploy", "", e.GetType().Name)],
	};

	public static async Task<DeployState?> BaselineAsync(NpgsqlConnection connection, NpgsqlTransaction? transaction)
	{
		await using var context = RegContext.On(connection, transaction);
		return await context.Deploys.AsNoTracking().Where(d => d.Status == "succeeded").OrderByDescending(d => d.FinishedAt).FirstOrDefaultAsync();
	}

	/// <summary>{ registry, metadata } with uuid-ordered entries. Only the `registry` key of the Definition is an input (§2.3).</summary>
	public static JsonObject ReadDefinition(IConfiguration configuration)
	{
		var definition = Parse(Path.Combine(AppContext.BaseDirectory, "application.definition.json"), "application.definition.json");
		var file = configuration[MetadataSetting];
		if (string.IsNullOrEmpty(file)) { throw new RegistryFormatException(MetadataSetting, "the setting is missing (environment variable Registry__MetadataFile)"); }
		var metadata = Parse(file, $"{MetadataSetting} (application.registry-metadata.json)");
		var registry = RegistryReader.Object(definition["registry"], "registry");
		return new JsonObject
		{
			["registry"] = new JsonObject
			{
				["tables"] = Sorted(RegistryReader.Array(registry, "tables", "registry"), "registry.tables"),
				["enums"] = Sorted(RegistryReader.Array(registry, "enums", "registry"), "registry.enums"),
				["relations"] = Sorted(RegistryReader.Array(registry, "relations", "registry"), "registry.relations"),
			},
			["metadata"] = metadata.DeepClone(),
		};

		static JsonObject Parse(string path, string name)
		{
			if (!File.Exists(path)) { throw new RegistryFormatException(name, "the file does not exist"); }
			try { return RegistryReader.Object(JsonNode.Parse(File.ReadAllText(path)), name); }
			catch (System.Text.Json.JsonException) { throw new RegistryFormatException(name, "the file is not JSON"); }
		}

		static JsonArray Sorted(JsonArray entries, string path) =>
			new(entries.Select((e, i) => RegistryReader.Object(e, $"{path}[{i}]")).OrderBy(e => (string?)e["uuid"], StringComparer.Ordinal).Select(e => (JsonNode)e.DeepClone()).ToArray());
	}

	public static List<Entity> Entities(DeployState? deployed) => deployed is null ? [] : Entities(JsonNode.Parse(deployed.Definition)!.AsObject());

	public static List<Entity> Entities(JsonObject definition)
	{
		var registry = definition["registry"]!.AsObject();
		var metadata = definition["metadata"]!.AsObject();
		RegistryReader.Known(metadata, "metadata", "tables", "dtos", "aggregates");
		var (tableMeta, dtoMeta) = (Section("tables"), Section("dtos"));
		var entities = new List<Entity>();
		Each("enums", (e, at) => new JsonObject
		{
			["index"] = RegistryReader.Int(e, "index", at), ["name"] = RegistryReader.Text(e, "name", at), ["label"] = RegistryReader.Text(e, "label", at),
			["values"] = RegistryReader.EnumValues(RegistryReader.Array(e, "values", at), $"{at}.values"), ["group_tags"] = RegistryReader.Texts(RegistryReader.Array(e, "group_tags", at), $"{at}.group_tags"),
		}, "enum");
		Each("tables", (e, at) => new JsonObject
		{
			["index"] = RegistryReader.Int(e, "index", at), ["schema"] = RegistryReader.Text(e, "schema", at), ["name"] = RegistryReader.Text(e, "name", at), ["label"] = RegistryReader.Text(e, "label", at),
			["columns"] = ByUuid(RegistryReader.Columns(RegistryReader.Array(e, "columns", at), $"{at}.columns")),
			["app_metadata"] = (Take(tableMeta, RegistryReader.Uuid(e, "uuid", at), "metadata.tables") ?? new JsonObject()).DeepClone(),
		}, "table");
		Each("relations", (e, at) =>
		{
			var uuid = RegistryReader.Uuid(e, "uuid", at);
			var path = $"metadata.dtos.{uuid}";
			var meta = Take(dtoMeta, uuid, "metadata.dtos") ?? new JsonObject();
			RegistryReader.Known(meta, path, "search_surface", "calendar_todo_rendering");
			return new JsonObject
			{
				["index"] = RegistryReader.Int(e, "index", at), ["name"] = RegistryReader.Text(e, "name", at), ["label"] = RegistryReader.Text(e, "label", at), ["main_table"] = RegistryReader.Uuid(e, "main_table", at).ToString(),
				["relations"] = RegistryReader.Relations(RegistryReader.Array(e, "relations", at), $"{at}.relations"),
				["search_surface"] = meta.ContainsKey("search_surface") ? RegistryReader.Surface(RegistryReader.Array(meta, "search_surface", path), $"{path}.search_surface") : new JsonArray(),
				["calendar_todo_rendering"] = meta.ContainsKey("calendar_todo_rendering") && RegistryReader.Bool(meta, "calendar_todo_rendering", path),
			};
		}, "dto");
		if (metadata.ContainsKey("aggregates"))
		{
			foreach (var (node, i) in RegistryReader.Array(metadata, "aggregates", "metadata").Select((n, i) => (n, i)))
			{
				var at = $"metadata.aggregates[{i}]";
				var a = RegistryReader.Object(node, at);
				RegistryReader.Known(a, at, "uuid", "index", "name", "label", "spec");
				entities.Add(new("aggregate", RegistryReader.Uuid(a, "uuid", at), new JsonObject
				{
					["index"] = RegistryReader.Int(a, "index", at), ["name"] = RegistryReader.Text(a, "name", at), ["label"] = RegistryReader.Text(a, "label", at), ["spec"] = RegistryReader.Object(RegistryReader.Key(a, "spec", at), $"{at}.spec").DeepClone(),
				}));
			}
		}
		foreach (var (key, _) in tableMeta) { throw new RegistryFormatException($"metadata.tables.{key}", "the table does not exist in the Registry"); }
		foreach (var (key, _) in dtoMeta) { throw new RegistryFormatException($"metadata.dtos.{key}", "the DTO does not exist in the Registry"); }
		return entities;

		JsonObject Section(string key) => metadata.ContainsKey(key) ? RegistryReader.Object(metadata[key], $"metadata.{key}").DeepClone().AsObject() : [];
		void Each(string key, Func<JsonObject, string, JsonObject> read, string name)
		{
			foreach (var (node, i) in RegistryReader.Array(registry, key, "registry").Select((n, i) => (n, i)))
			{
				var at = $"registry.{key}[{i}]";
				var entry = RegistryReader.Object(node, at);
				entities.Add(new(name, RegistryReader.Uuid(entry, "uuid", at), read(entry, at), RegistryReader.Timestamp(entry, "created_at", at)));
			}
		}
		static JsonObject? Take(JsonObject section, Guid uuid, string path)
		{
			if (!section.TryGetPropertyValue(uuid.ToString(), out var node)) { return null; }
			section.Remove(uuid.ToString());
			return RegistryReader.Object(node, $"{path}.{uuid}");
		}
	}

	private static JsonObject ByUuid(JsonArray columns)
	{
		var result = new JsonObject();
		foreach (var column in columns)
		{
			var c = column!.DeepClone().AsObject();
			var uuid = (string)c["uuid"]!;
			c.Remove("uuid");
			result[uuid] = c;
		}
		return result;
	}

	private static Entity Current(RegEntry e) => e switch
	{
		RegTable t => new("table", t.Uuid, new JsonObject { ["index"] = t.Index, ["schema"] = t.Schema, ["name"] = t.Name, ["label"] = t.Label, ["columns"] = ByUuid(JsonNode.Parse(t.Columns)!.AsArray()), ["app_metadata"] = JsonNode.Parse(t.AppMetadata) }),
		RegEnum t => new("enum", t.Uuid, new JsonObject { ["index"] = t.Index, ["name"] = t.Name, ["label"] = t.Label, ["values"] = JsonNode.Parse(t.Values), ["group_tags"] = Json.Node(t.GroupTags) }),
		RegDto t => new("dto", t.Uuid, new JsonObject
		{
			["index"] = t.Index, ["name"] = t.Name, ["label"] = t.Label, ["main_table"] = t.MainTable.ToString(), ["relations"] = JsonNode.Parse(t.Relations),
			["search_surface"] = JsonNode.Parse(t.SearchSurface), ["calendar_todo_rendering"] = t.CalendarTodoRendering,
		}),
		RegAggregate t => new("aggregate", t.Uuid, new JsonObject { ["index"] = t.Index, ["name"] = t.Name, ["label"] = t.Label, ["spec"] = JsonNode.Parse(t.Spec) }),
		_ => throw new InvalidOperationException(),
	};

	private static void Assign(RegEntry entry, JsonObject f)
	{
		(entry.Index, entry.Name, entry.Label) = ((int)f["index"]!, (string)f["name"]!, (string)f["label"]!);
		switch (entry)
		{
			case RegTable t:
				t.Schema = (string)f["schema"]!;
				t.AppMetadata = f["app_metadata"]!.ToJsonString();
				t.Columns = new JsonArray(f["columns"]!.AsObject().Select(p =>
				{
					var column = p.Value!.DeepClone().AsObject();
					column["uuid"] = p.Key;
					return (JsonNode)column;
				}).OrderBy(c => (int)c["index"]!).ToArray()).ToJsonString();
				break;
			case RegEnum t:
				(t.Values, t.GroupTags) = (f["values"]!.ToJsonString(), f["group_tags"]!.AsArray().Select(g => (string)g!).ToArray());
				break;
			case RegDto t:
				(t.MainTable, t.Relations, t.SearchSurface, t.CalendarTodoRendering) = (Guid.Parse((string)f["main_table"]!), f["relations"]!.ToJsonString(), f["search_surface"]!.ToJsonString(), (bool)f["calendar_todo_rendering"]!);
				break;
			case RegAggregate t:
				t.Spec = f["spec"]!.ToJsonString();
				break;
		}
	}

	public static RegEntry New(string registry, Guid uuid, DateTime? createdAt)
	{
		RegEntry entry = registry switch { "table" => new RegTable(), "enum" => new RegEnum(), "dto" => new RegDto(), _ => new RegAggregate() };
		(entry.Uuid, entry.Origin, entry.CreatedAt) = (uuid, "editor", createdAt ?? DateTime.UtcNow);
		return entry;
	}

	/// <summary>Changed field paths: a table column that exists on both sides is compared field by field, everything else as one value.</summary>
	private static IEnumerable<string[]> Differences(JsonObject old, JsonObject wanted)
	{
		foreach (var (key, value) in wanted)
		{
			if (key != "columns")
			{
				if (!JsonNode.DeepEquals(old[key], value)) { yield return [key]; }
				continue;
			}
			var (a, b) = (old[key]!.AsObject(), value!.AsObject());
			foreach (var uuid in a.Select(p => p.Key).Union(b.Select(p => p.Key)).ToList())
			{
				if (!a.ContainsKey(uuid) || !b.ContainsKey(uuid)) { yield return [key, uuid]; continue; }
				foreach (var (field, v) in b[uuid]!.AsObject())
				{
					if (!JsonNode.DeepEquals(a[uuid]![field], v)) { yield return [key, uuid, field]; }
				}
			}
		}
	}

	private static JsonNode? Get(JsonObject o, string[] path) => path.Aggregate((JsonNode?)o, (node, key) => (node as JsonObject)?[key]);
	private static bool Has(JsonObject o, string[] path) => Get(o, path[..^1]) is JsonObject parent && parent.ContainsKey(path[^1]);
	private static void Set(JsonObject o, string[] path, JsonNode? value, bool present)
	{
		if (Get(o, path[..^1]) is not JsonObject parent) { return; }
		if (present) { parent[path[^1]] = value; } else { parent.Remove(path[^1]); }
	}
	private static IEnumerable<string> Readable(Entity wanted, Entity old, string[] path) =>
		path.Select((p, i) => i == 1 ? (string?)(wanted.Fields["columns"]?[p]?["name"] ?? old.Fields["columns"]?[p]?["name"]) ?? p : p);
}
