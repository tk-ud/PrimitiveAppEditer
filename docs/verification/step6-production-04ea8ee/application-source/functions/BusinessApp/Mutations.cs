using System.Text.Json;
using System.Text.Json.Nodes;
using Npgsql;

namespace BusinessApp;

/// <summary>What identifies one mutating request (§8 request_hash): method, path template, user, target and the body without its key.</summary>
public sealed record MutationRequest(string Operation, string Action, string Method, string Path, Guid TargetTable, Guid? Target, JsonObject Body)
{
	public Guid Key { get; } = Input.Key(Body);

	public string Hash(Guid user)
	{
		var body = Body.DeepClone().AsObject();
		body.Remove("idempotency_key");
		return Json.Hash(Json.Canonical(new JsonObject { ["method"] = Method, ["path"] = Path, ["user"] = user.ToString(), ["table"] = TargetTable.ToString(), ["target"] = Target?.ToString(), ["body"] = body }));
	}
}

/// <summary><paramref name="TargetTable"/>: set when the target is only known after the work (a Registry entry whose uuid is generated).</summary>
public sealed record Outcome(int Status, object? Body, Guid? Target, Guid? TargetTable = null);

/// <summary>The business transaction T of one mutation.</summary>
public sealed class Mutation(Db db, RegistrySnapshot registry, CurrentUser user, Guid uuid, string action)
{
	public Db Db { get; } = db;
	public RegistrySnapshot Registry { get; } = registry;
	public CurrentUser User { get; } = user;
	public Guid Uuid { get; } = uuid;

	/// <summary>INSERT into a Table of an Application module; an items Table is recorded in logs.items_status / items_data (§9.1).</summary>
	public async Task<Guid> InsertAsync(string logical, Dictionary<string, object?> values)
	{
		var table = Registry.App(logical);
		var uuid = Guid.NewGuid();
		values["created_at"] = await Db.NowAsync();
		await Db.InsertAsync(table, uuid, values);
		if (table.Table.Schema == "items")
		{
			await StatusAsync(table.Table, uuid, "insert", "active");
			await DataAsync(table.Table, uuid, values.Select(v => (table.Columns[v.Key], v.Value)));
		}
		return uuid;
	}

	/// <summary>UPDATE of an items Table Row (already locked): only the Columns whose value changes are written and recorded.</summary>
	public async Task UpdateItemAsync(string logical, Dictionary<string, object?> before, Dictionary<string, object?> values)
	{
		var table = Registry.App(logical);
		var changed = values.Where(v => !Values.Same(table.Columns[v.Key], before[v.Key], v.Value)).ToDictionary();
		if (changed.Count == 0) { return; }
		await Db.UpdateAsync(table, (Guid)before["uuid"]!, changed);
		await DataAsync(table.Table, (Guid)before["uuid"]!, changed.Select(v => (table.Columns[v.Key], v.Value)));
	}

	public async Task StatusAsync(Tbl table, Guid row, string rowAction, string status) =>
		await Db.InsertAsync(Registry.App("items_status"), Guid.NewGuid(), new Dictionary<string, object?>
		{
			["mutation_uuid"] = Uuid, ["table_id"] = table.Uuid, ["row_uuid"] = row, ["action"] = rowAction, ["status"] = status, ["created_at"] = await Db.NowAsync(),
		});

	public async Task DataAsync(Tbl table, Guid row, IEnumerable<(Col Column, object? Value)> values)
	{
		var log = Registry.App("items_data");
		foreach (var (column, value) in values.Where(v => table.Exposure(v.Column) != "hidden"))
		{
			await Db.InsertAsync(log, Guid.NewGuid(), new Dictionary<string, object?>
			{
				["mutation_uuid"] = Uuid, ["table_id"] = table.Uuid, ["row_uuid"] = row, ["column_uuid"] = column.Uuid, ["column_name"] = column.Name, ["column_kind"] = column.Kind,
				["value"] = Values.Typed(column, value), ["created_at"] = await Db.NowAsync(),
			});
		}
	}

	/// <summary>INSERT / UPDATE of a Row by the generic CRUD (any registered Table); an items Table is recorded (§9.1).</summary>
	public async Task InsertRowAsync(Tbl table, Guid uuid, List<(Col Column, object? Value)> values)
	{
		await Db.InsertRowAsync(table, uuid, values);
		if (table.Schema == "items")
		{
			await StatusAsync(table, uuid, "insert", "active");
			await DataAsync(table, uuid, values);
		}
	}

	public async Task UpdateRowAsync(Tbl table, Dictionary<string, object?> before, IEnumerable<(Col Column, object? Value)> values)
	{
		var changed = values.Where(v => !Values.Same(v.Column, before[v.Column.Name], v.Value)).ToList();
		if (changed.Count == 0) { return; }
		await Db.UpdateRowAsync(table, (Guid)before["uuid"]!, changed);
		if (table.Schema == "items") { await DataAsync(table, (Guid)before["uuid"]!, changed); }
	}

	/// <summary>
	/// The success record, after every business change and while the row locks are still held: applied_order is therefore the order in which the changes
	/// of one Row became final (§9.2). <paramref name="accepted"/> is the time of the first request and is not changed by a retry.
	/// </summary>
	internal async Task RecordAsync(MutationRequest? request, string operation, Guid targetTable, string hash, Outcome outcome, bool retry, DateTime accepted)
	{
		var values = new Dictionary<string, object?>
		{
			["status"] = "success", ["response"] = new JsonObject { ["status"] = outcome.Status, ["body"] = outcome.Body is null ? null : Json.Node(outcome.Body) }.ToJsonString(),
			["target_uuid"] = outcome.Target, ["error_code"] = null,
			["applied_order"] = await Db.ScalarAsync<long>("SELECT nextval('reg.mutation_order')"), ["completed_at"] = await Db.NowAsync(),
		};
		var table = Registry.App("mutations");
		if (retry && outcome.TargetTable is { } resolved) { values["target_table_id"] = resolved; }
		if (retry) { await Db.UpdateAsync(table, Uuid, values); return; }
		foreach (var (key, value) in new Dictionary<string, object?>
		{
			["idempotency_key"] = request?.Key ?? Guid.NewGuid(), ["request_hash"] = hash, ["user"] = User.Uuid, ["action"] = action, ["operation"] = operation, ["target_table_id"] = outcome.TargetTable ?? targetTable, ["created_at"] = accepted,
		}) { values[key] = value; }
		await Db.InsertAsync(table, Uuid, values);
	}
}

/// <summary>Idempotent execution (業務管理アプリ.md §8): claim -> re-read -> business work and success record in one transaction; failures in a second one.</summary>
public sealed class Mutator(NpgsqlDataSource source, ILogger<Mutator> logger)
{
	private const long RegistryLock = 0x5041455F52454701;

	public async Task<IResult> RunAsync(CurrentUser user, MutationRequest request, Func<Mutation, Task<Outcome>> work, bool registryChange = false)
	{
		var hash = request.Hash(user.Uuid);
		await using var connection = await source.OpenConnectionAsync();
		var accepted = await new Db(connection, null).NowAsync();
		Outcome outcome;
		var transaction = await connection.BeginTransactionAsync();
		try
		{
			var db = new Db(connection, transaction);
			await ClaimAsync(db, request.Key);
			// the physical schema only changes while no other mutation is running on it
			await db.ExecuteAsync($"SELECT pg_advisory_xact_lock{(registryChange ? "" : "_shared")}({RegistryLock})");
			var registry = await RegistrySnapshot.LoadAsync(connection, transaction);
			var table = registry.App("mutations");
			var known = (await db.SelectAsync(table, $"WHERE {table["idempotency_key"]} = $1", request.Key)).FirstOrDefault();
			if (known is not null && (string)known["request_hash"]! != hash) { throw new Settled(new(409, "idempotency_key_conflict", "The idempotency key was already used for a different request.")); }
			if (known is not null && (string)known["status"]! == "success")
			{
				var response = JsonNode.Parse((string)known["response"]!)!;
				return Reply((int)response["status"]!, response["body"]);
			}
			var mutation = new Mutation(db, registry, user, known is null ? Guid.NewGuid() : (Guid)known["uuid"]!, request.Action);
			outcome = await work(mutation);
			try { await mutation.RecordAsync(request, request.Operation, request.TargetTable, hash, outcome, known is not null, accepted); }
			catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.UniqueViolation) { throw new Settled(InProgress()); }
			await transaction.CommitAsync();
		}
		catch (Settled e)
		{
			await transaction.DisposeAsync();
			throw e.Error;
		}
		catch (Exception e)
		{
			await transaction.DisposeAsync();
			var error = e is PostgresException p ? await PostgresErrors.TranslateAsync(source, p) : e;
			await RecordFailureAsync(user, request, hash, (error as AppException)?.Code ?? "internal_error", accepted);
			if (ReferenceEquals(error, e)) { throw; }
			throw error;
		}
		finally
		{
			await transaction.DisposeAsync();
		}
		return Reply(outcome.Status, outcome.Body is null ? null : Json.Node(outcome.Body));
	}

	private static IResult Reply(int status, JsonNode? body) => body is null ? Results.StatusCode(status) : Results.Text(body.ToJsonString(), "application/json", statusCode: status);
	private static AppException InProgress() => new(409, "idempotency_in_progress", "The same request is still being processed. Send it again with the same key.");

	/// <summary>An answer given before the business work (§8.1 2 / 3): it is never recorded as a failure.</summary>
	private sealed class Settled(AppException error) : Exception
	{
		public AppException Error { get; } = error;
	}

	private static async Task ClaimAsync(Db db, Guid key)
	{
		await db.ExecuteAsync("SET LOCAL lock_timeout = '5s'");
		try { await db.ExecuteAsync("SELECT pg_advisory_xact_lock(hashtextextended('mutation:' || $1, 0))", key.ToString()); }
		catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.LockNotAvailable) { throw new Settled(InProgress()); }
		await db.ExecuteAsync("SET LOCAL lock_timeout = 0");
	}

	private async Task RecordFailureAsync(CurrentUser user, MutationRequest request, string hash, string code, DateTime accepted)
	{
		try
		{
			await using var connection = await source.OpenConnectionAsync();
			await using var transaction = await connection.BeginTransactionAsync();
			var db = new Db(connection, transaction);
			await ClaimAsync(db, request.Key);
			var table = (await RegistrySnapshot.LoadAsync(connection, transaction)).App("mutations");
			var known = (await db.SelectAsync(table, $"WHERE {table["idempotency_key"]} = $1", request.Key)).FirstOrDefault();
			var now = await db.NowAsync();
			if (known is null)
			{
				await db.InsertAsync(table, Guid.NewGuid(), new Dictionary<string, object?>
				{
					["idempotency_key"] = request.Key, ["request_hash"] = hash, ["user"] = user.Uuid, ["action"] = request.Action, ["operation"] = request.Operation, ["target_table_id"] = request.TargetTable,
					["target_uuid"] = request.Target, ["status"] = "failure", ["error_code"] = code, ["created_at"] = accepted, ["completed_at"] = now,
				});
			}
			else if ((string)known["status"]! == "failure" && (string)known["request_hash"]! == hash)
			{
				await db.UpdateAsync(table, (Guid)known["uuid"]!, new Dictionary<string, object?> { ["error_code"] = code, ["completed_at"] = now });
			}
			await transaction.CommitAsync();
		}
		catch (Exception e)
		{
			logger.LogWarning(e, "The failure of mutation {Key} was not recorded.", request.Key);
		}
	}
}

/// <summary>Request body readers: format errors -> invalid_request, field errors -> validation_failed.</summary>
public static class Input
{
	public static async Task<JsonObject> BodyAsync(HttpContext context)
	{
		if (!context.Request.HasJsonContentType()) { throw AppException.Request("The request body must be JSON."); }
		try
		{
			var body = await JsonNode.ParseAsync(context.Request.Body) as JsonObject ?? throw AppException.Request("The request body must be a JSON object.");
			CheckText(body);
			return body;
		}
		catch (JsonException) { throw AppException.Request("The request body is not valid JSON."); }
		catch (ArgumentException) { throw AppException.Request("The request body has a duplicate key."); }
	}

	/// <summary>PostgreSQL stores neither NUL nor unpaired surrogates in text / jsonb.</summary>
	private static void CheckText(JsonNode? node)
	{
		switch (node)
		{
			case JsonObject members: foreach (var (key, value) in members) { Check(key); CheckText(value); } break;
			case JsonArray elements: foreach (var element in elements) { CheckText(element); } break;
			case JsonValue value when value.GetValueKind() == JsonValueKind.String:
				try { Check(value.GetValue<string>()); }
				catch (InvalidOperationException) { Check("\0"); }
				break;
		}
		static void Check(string text) { if (text.Contains('\0')) { throw AppException.Request("The request body has characters that cannot be stored."); } }
	}

	/// <summary>Only the listed keys are accepted (every other key is a validation error).</summary>
	public static void Only(JsonObject body, params string[] keys)
	{
		var unknown = Keys(body).Where(k => k != "idempotency_key" && !keys.Contains(k)).ToDictionary(k => k, _ => new[] { "Unknown field." });
		if (unknown.Count > 0) { throw AppException.Validation(unknown); }
	}

	private static List<string> Keys(JsonObject body)
	{
		try { return body.Select(p => p.Key).ToList(); }
		catch (ArgumentException) { throw AppException.Request("The request body has a duplicate key."); }
	}

	public static Guid Key(JsonObject body)
	{
		Keys(body);
		return Uuid(body, "idempotency_key");
	}

	private static JsonElement? Value(JsonObject body, string field) => body.TryGetPropertyValue(field, out var node) && node is not null ? JsonSerializer.SerializeToElement(node) : null;

	public static Guid Uuid(JsonObject body, string field) => OptionalUuid(body, field) ?? throw AppException.Field(field, "A value is required.");
	public static Guid? OptionalUuid(JsonObject body, string field) => Value(body, field) is not { } v ? null
		: v.ValueKind == JsonValueKind.String && v.TryGetGuid(out var id) ? id : throw AppException.Field(field, "Must be a UUID string.");

	public static string Text(JsonObject body, string field) => OptionalText(body, field) ?? throw AppException.Field(field, "A value is required.");
	public static string? OptionalText(JsonObject body, string field) => Value(body, field) is not { } v ? null : v.ValueKind == JsonValueKind.String ? v.GetString() : throw AppException.Field(field, "Must be text.");

	public static bool Bool(JsonObject body, string field) => OptionalBool(body, field) ?? throw AppException.Field(field, "A value is required.");
	public static bool? OptionalBool(JsonObject body, string field) => Value(body, field)?.ValueKind switch { null => null, JsonValueKind.True => true, JsonValueKind.False => false, _ => throw AppException.Field(field, "Must be true or false.") };

	public static double Number(JsonObject body, string field) => Value(body, field) is not { } v ? throw AppException.Field(field, "A value is required.")
		: v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out var d) && double.IsFinite(d) ? d : throw AppException.Field(field, "Must be a finite number.");

	public static Guid[]? OptionalUuids(JsonObject body, string field)
	{
		if (Value(body, field) is not { } v) { return null; }
		if (v.ValueKind != JsonValueKind.Array || v.EnumerateArray().Any(i => i.ValueKind != JsonValueKind.String || !i.TryGetGuid(out _))) { throw AppException.Field(field, "Must be an array of UUID strings."); }
		return v.EnumerateArray().Select(i => i.GetGuid()).ToArray();
	}

	public static DateOnly Date(JsonObject body, string field) => (DateOnly)QueryValue.Parse("date", field, Text(body, field));

	public static (int Limit, int Offset) Page(HttpContext context)
	{
		return (Int("limit", 50, 1, 200), Int("offset", 0, 0, int.MaxValue));

		int Int(string field, int fallback, int min, int max)
		{
			var text = Query(context, field);
			if (text is null) { return fallback; }
			return int.TryParse(text, out var value) && value >= min && value <= max ? value : throw AppException.Field(field, $"Must be an integer from {min} to {max}.");
		}
	}

	public static string? Query(HttpContext context, string field) => context.Request.Query.TryGetValue(field, out var value) && value.Count > 0 && value[0]!.Length > 0 ? value[0] : null;
	public static Guid? QueryUuid(HttpContext context, string field) => Query(context, field) is not { } text ? null : Guid.TryParse(text, out var id) ? id : throw AppException.Field(field, "Must be a UUID.");
	public static Guid RequiredUuid(HttpContext context, string field) => QueryUuid(context, field) ?? throw AppException.Request($"The query '{field}' is required.");
	public static bool QueryBool(HttpContext context, string field) => Query(context, field) switch { null or "false" => false, "true" => true, _ => throw AppException.Field(field, "Must be true or false.") };
}
