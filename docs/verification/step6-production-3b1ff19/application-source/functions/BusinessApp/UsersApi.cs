using System.Text.Json.Nodes;
using Npgsql;
using PrimitiveApplication.Api;

namespace BusinessApp;

/// <summary>User administration (§7.6).</summary>
public sealed class UsersApi(NpgsqlDataSource source, Mutator mutator)
{
	private static readonly Guid UsersTable = RegistryIds.Tables["users"].Table;

	public void Map(RouteGroupBuilder api)
	{
		var users = api.MapGroup("/admin/users").RequireAuthorization("Admin");
		users.MapGet("", (Delegate)ListAsync);
		users.MapPatch("/{id}/roles", (Delegate)RolesAsync);
		users.MapDelete("/{id}", (Delegate)DeleteAsync);
	}

	private async Task<IResult> ListAsync(HttpContext context)
	{
		var (limit, offset) = Input.Page(context);
		await using var connection = await source.OpenConnectionAsync();
		var users = (await RegistrySnapshot.LoadAsync(connection)).App("users");
		var (parameters, conditions) = (new Parameters(), new List<string>());
		if (Input.Query(context, "text") is { } text) { conditions.Add($@"{users["name"]} ILIKE {parameters.Add(Search.Like(text))} ESCAPE '\'"); }
		if (!Input.QueryBool(context, "include_deleted")) { conditions.Add($"{users["current_status"]} = 'active'"); }
		var db = new Db(connection, null);
		var total = await db.ScalarAsync<long>($"SELECT count(*) FROM {users}{Search.Where(conditions)}", [.. parameters.Values]);
		var rows = await db.SelectAsync(users, $"{Search.Where(conditions)} ORDER BY {users["created_at"]} DESC, uuid LIMIT {limit} OFFSET {offset}", [.. parameters.Values]);
		return Results.Json(new
		{
			data = rows.Select(r => new
			{
				uuid = r["uuid"], name = r["name"], auth_role = r["auth_role"], business_role = r["business_role"], current_status = r["current_status"], created_at = ResponseValue.FormatTimestamp((DateTime)r["created_at"]!),
			}),
			total,
		});
	}

	/// <summary>Locks the active administrators (in uuid order) and the target user.</summary>
	private static async Task<Dictionary<string, object?>> LockAsync(Mutation mutation, Guid uuid, Func<Dictionary<string, object?>, bool> removesAdmin)
	{
		var users = mutation.Registry.App("users");
		var admins = await mutation.Db.SelectAsync(users, $"WHERE {users["auth_role"]} = 'admin' AND {users["current_status"]} = 'active' ORDER BY uuid FOR UPDATE");
		var user = await mutation.Db.GetAsync(users, uuid, forUpdate: true) ?? throw AppException.NotFound();
		if ((string)user["current_status"]! == "deleted") { throw AppException.Deleted(); }
		return removesAdmin(user) && admins.All(a => (Guid)a["uuid"]! == uuid) ? throw new AppException(409, "last_admin", "The last active administrator cannot be demoted or deleted.") : user;
	}

	private static Outcome Done(Mutation mutation, Guid uuid) => new(200, new { mutation_uuid = mutation.Uuid, table_id = UsersTable, uuid }, uuid);

	private async Task<IResult> RolesAsync(HttpContext context, string id)
	{
		var body = await Input.BodyAsync(context);
		Input.Only(body, "auth_role", "business_role");
		var uuid = BusinessModule.Id(id);
		return await mutator.RunAsync(CurrentUser.Of(context), new("admin.users.roles", "update", "PATCH", "/api/admin/users/{id}/roles", UsersTable, uuid, body), async mutation =>
		{
			var users = mutation.Registry.App("users");
			var values = new Dictionary<string, object?>();
			foreach (var field in new[] { "auth_role", "business_role" })
			{
				if (Input.OptionalText(body, field) is not { } value) { continue; }
				if (!mutation.Registry.EnumValues(users.Columns[field])!.Contains(value)) { throw AppException.Field(field, "Must be one of the enum values."); }
				values[field] = value;
			}
			if (values.Count == 0) { throw AppException.Validation(new Dictionary<string, string[]> { ["auth_role"] = ["A role is required."], ["business_role"] = ["A role is required."] }); }
			var user = await LockAsync(mutation, uuid, u => (string)u["auth_role"]! == "admin" && values.GetValueOrDefault("auth_role") is string role && role != "admin");
			if (uuid == mutation.User.Uuid) { throw new AppException(403, "self_role_change_forbidden", "Another administrator must change your roles."); }
			await mutation.UpdateItemAsync("users", user, values);
			return Done(mutation, uuid);
		});
	}

	private async Task<IResult> DeleteAsync(HttpContext context, string id)
	{
		var body = await Input.BodyAsync(context);
		Input.Only(body);
		var uuid = BusinessModule.Id(id);
		return await mutator.RunAsync(CurrentUser.Of(context), new("admin.users.delete", "delete", "DELETE", "/api/admin/users/{id}", UsersTable, uuid, body), async mutation =>
		{
			var users = mutation.Registry.App("users");
			await LockAsync(mutation, uuid, u => (string)u["auth_role"]! == "admin");
			await mutation.Db.UpdateAsync(users, uuid, new Dictionary<string, object?> { ["current_status"] = "deleted" });
			await mutation.StatusAsync(users.Table, uuid, "delete", "deleted");
			await AuthApi.RevokeAsync(mutation.Db, mutation.Registry, "user", uuid);
			return Done(mutation, uuid);
		});
	}
}
