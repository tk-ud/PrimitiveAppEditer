using Npgsql;
using PrimitiveApplication.Api;

namespace BusinessApp;

/// <summary>Notification service (§13.2): one Row per recipient in the caller's transaction; it does not interpret the business content.</summary>
public static class Notifier
{
	public static async Task NotifyAsync(Mutation mutation, IEnumerable<Guid> recipients, string kind, string title, string body, (Guid Table, Guid Uuid)? source = null)
	{
		foreach (var recipient in recipients)
		{
			await mutation.InsertAsync("notifications", new Dictionary<string, object?>
			{
				["recipient"] = recipient, ["kind"] = kind, ["title"] = title, ["body"] = body, ["source_table_id"] = source?.Table, ["source_uuid"] = source?.Uuid,
			});
		}
	}

	public static async Task<List<Guid>> ActiveUsersAsync(Mutation mutation, bool managersOnly)
	{
		var users = mutation.Registry.App("users");
		var rows = await mutation.Db.RowsAsync($"SELECT uuid FROM {users} WHERE {users["current_status"]} = 'active'{(managersOnly ? $" AND {users["business_role"]} = 'manager'" : "")} ORDER BY uuid");
		return rows.Select(r => (Guid)r[0]!).ToList();
	}
}

/// <summary>Dashboard and notifications (§13).</summary>
public sealed class CommunicationApi(NpgsqlDataSource source, Mutator mutator)
{
	public void Map(RouteGroupBuilder api)
	{
		api.MapPost("/dashboard", (Delegate)PostDashboardAsync).RequireAuthorization("Admin");
		api.MapGet("/dashboard/latest", (Delegate)LatestAsync).RequireAuthorization("Authenticated");
		api.MapPost("/admin/announcements", (Delegate)AnnounceAsync).RequireAuthorization("Admin");
		var notifications = api.MapGroup("/notifications").RequireAuthorization("Authenticated");
		notifications.MapGet("", (Delegate)ListAsync);
		notifications.MapGet("/unread-count", (Delegate)CountAsync);
		notifications.MapPost("/read-all", (Delegate)ReadAllAsync);
		notifications.MapPost("/{id}/read", (Delegate)ReadAsync);
	}

	private async Task<IResult> PostDashboardAsync(HttpContext context)
	{
		var body = await Input.BodyAsync(context);
		Input.Only(body, "body_markdown");
		return await mutator.RunAsync(CurrentUser.Of(context), new("dashboard.post", "insert", "POST", "/api/dashboard", RegistryIds.Tables["dashboard"].Table, null, body), async mutation =>
		{
			var text = Input.Text(body, "body_markdown");
			if (text.Length is < 1 or > 20000) { throw AppException.Field("body_markdown", "Use 1 to 20000 characters."); }
			var uuid = await mutation.InsertAsync("dashboard", new Dictionary<string, object?> { ["body_markdown"] = text, ["author"] = mutation.User.Uuid });
			return new Outcome(201, new { mutation_uuid = mutation.Uuid, uuid }, uuid);
		});
	}

	private async Task<IResult> LatestAsync()
	{
		await using var connection = await source.OpenConnectionAsync();
		var registry = await RegistrySnapshot.LoadAsync(connection);
		var (dashboard, db) = (registry.App("dashboard"), new Db(connection, null));
		if ((await db.SelectAsync(dashboard, $"ORDER BY {dashboard["created_at"]} DESC, uuid LIMIT 1")).FirstOrDefault() is not { } row) { return Results.NoContent(); }
		var author = await db.GetAsync(registry.App("users"), (Guid)row["author"]!);
		return Results.Json(new { uuid = row["uuid"], body_markdown = row["body_markdown"], author_name = author?["name"], created_at = ResponseValue.FormatTimestamp((DateTime)row["created_at"]!) });
	}

	private async Task<IResult> AnnounceAsync(HttpContext context)
	{
		var body = await Input.BodyAsync(context);
		Input.Only(body, "title", "body");
		return await mutator.RunAsync(CurrentUser.Of(context), new("admin.announcements", "insert", "POST", "/api/admin/announcements", RegistryIds.Tables["notifications"].Table, null, body), async mutation =>
		{
			var errors = new[] { "title", "body" }.Where(f => string.IsNullOrWhiteSpace(Input.OptionalText(body, f))).ToDictionary(f => f, _ => new[] { "A value is required." });
			if (errors.Count > 0) { throw AppException.Validation(errors); }
			var recipients = await Notifier.ActiveUsersAsync(mutation, managersOnly: false);
			await Notifier.NotifyAsync(mutation, recipients, "announcement", Input.Text(body, "title"), Input.Text(body, "body"));
			return new Outcome(201, new { count = recipients.Count }, null);
		});
	}

	private async Task<IResult> ListAsync(HttpContext context)
	{
		var (limit, offset) = Input.Page(context);
		var unread = Input.QueryBool(context, "unread_only");
		await using var connection = await source.OpenConnectionAsync();
		var (table, db) = ((await RegistrySnapshot.LoadAsync(connection)).App("notifications"), new Db(connection, null));
		var where = $"WHERE {table["recipient"]} = $1{(unread ? $" AND {table["read_at"]} IS NULL" : "")}";
		var user = CurrentUser.Of(context).Uuid;
		var total = await db.ScalarAsync<long>($"SELECT count(*) FROM {table} {where}", user);
		var rows = await db.SelectAsync(table, $"{where} ORDER BY {table["created_at"]} DESC, uuid LIMIT {limit} OFFSET {offset}", user);
		string[] fields = ["kind", "title", "body", "source_table_id", "source_uuid", "read_at", "created_at"];
		return Results.Json(new
		{
			data = rows.Select(r =>
			{
				var item = new Dictionary<string, object?> { ["uuid"] = r["uuid"] };
				foreach (var field in fields) { item[field] = Values.Response(table.Columns[field], r[field]); }
				return item;
			}),
			total,
		});
	}

	private async Task<IResult> CountAsync(HttpContext context)
	{
		await using var connection = await source.OpenConnectionAsync();
		var table = (await RegistrySnapshot.LoadAsync(connection)).App("notifications");
		return Results.Json(new { count = await new Db(connection, null).ScalarAsync<long>($"SELECT count(*) FROM {table} WHERE {table["recipient"]} = $1 AND {table["read_at"]} IS NULL", CurrentUser.Of(context).Uuid) });
	}

	private async Task<IResult> ReadAsync(HttpContext context, string id)
	{
		await using var connection = await source.OpenConnectionAsync();
		var table = (await RegistrySnapshot.LoadAsync(connection)).App("notifications");
		var found = await new Db(connection, null).ExecuteAsync($"UPDATE {table} SET {table["read_at"]} = COALESCE({table["read_at"]}, clock_timestamp()) WHERE uuid = $1 AND {table["recipient"]} = $2", BusinessModule.Id(id), CurrentUser.Of(context).Uuid);
		return found == 0 ? throw AppException.NotFound() : Results.NoContent();
	}

	private async Task<IResult> ReadAllAsync(HttpContext context)
	{
		await using var connection = await source.OpenConnectionAsync();
		var table = (await RegistrySnapshot.LoadAsync(connection)).App("notifications");
		await new Db(connection, null).ExecuteAsync($"UPDATE {table} SET {table["read_at"]} = clock_timestamp() WHERE {table["recipient"]} = $1 AND {table["read_at"]} IS NULL", CurrentUser.Of(context).Uuid);
		return Results.NoContent();
	}
}
