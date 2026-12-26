using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using Npgsql;

namespace BusinessApp;

public sealed record CurrentUser(Guid Uuid, string Name, string AuthRole, string BusinessRole)
{
	public bool IsAdmin => AuthRole == "admin";
	public bool IsManager => BusinessRole == "manager";
	public static CurrentUser Of(HttpContext context) => (CurrentUser)context.Items[typeof(CurrentUser)]!;
	public object Response => new { uuid = Uuid, name = Name, auth_role = AuthRole, business_role = BusinessRole };
}

/// <summary>Deploy environment settings of the authentication (§5.3). A missing or short signing key stops the process.</summary>
public sealed class AuthSettings
{
	public static readonly TimeSpan AccessLifetime = TimeSpan.FromMinutes(15);
	public static readonly TimeSpan RefreshLifetime = TimeSpan.FromDays(7);
	public const int WorkFactor = 12;

	public SymmetricSecurityKey Key { get; }
	public string Issuer { get; }
	public string Audience { get; }

	public AuthSettings(IConfiguration configuration)
	{
		byte[] key;
		try { key = Convert.FromBase64String(configuration["Auth:SigningKey"] ?? ""); }
		catch (FormatException) { throw new InvalidOperationException("Auth:SigningKey must be base64."); }
		if (key.Length < 32) { throw new InvalidOperationException("Auth:SigningKey must be set to at least 32 bytes (base64)."); }
		Key = new SymmetricSecurityKey(key);
		Issuer = configuration["Auth:Issuer"] ?? throw new InvalidOperationException("Auth:Issuer must be set.");
		Audience = configuration["Auth:Audience"] ?? throw new InvalidOperationException("Auth:Audience must be set.");
	}

	public (string Token, DateTime ExpiresAt) Issue(CurrentUser user)
	{
		var now = DateTime.UtcNow;
		var expires = now + AccessLifetime;
		var token = new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
		{
			Subject = new ClaimsIdentity([new("sub", user.Uuid.ToString()), new("name", user.Name), new("auth_role", user.AuthRole), new("business_role", user.BusinessRole), new("jti", Guid.NewGuid().ToString())]),
			Issuer = Issuer, Audience = Audience, IssuedAt = now, NotBefore = now, Expires = expires, SigningCredentials = new SigningCredentials(Key, SecurityAlgorithms.HmacSha256),
		});
		return (token, expires);
	}

	public void Configure(JwtBearerOptions options)
	{
		options.MapInboundClaims = false;
		options.TokenValidationParameters = new TokenValidationParameters
		{
			ValidIssuer = Issuer, ValidAudience = Audience, IssuerSigningKey = Key, ValidAlgorithms = [SecurityAlgorithms.HmacSha256], ClockSkew = TimeSpan.FromSeconds(30), RequireExpirationTime = true, NameClaimType = "name",
		};
		options.Events = new JwtBearerEvents
		{
			OnTokenValidated = async context =>
			{
				// §6.2: active state and roles are read for every request, never taken from the token
				if (!Guid.TryParse(context.Principal!.FindFirstValue("sub"), out var id) || await Users.FindAsync(context.HttpContext.RequestServices.GetRequiredService<NpgsqlDataSource>(), id) is not { } user)
				{
					context.Fail("The user is not active.");
					return;
				}
				context.HttpContext.Items[typeof(CurrentUser)] = user;
				var identity = new ClaimsIdentity(JwtBearerDefaults.AuthenticationScheme);
				identity.AddClaims([new("sub", user.Uuid.ToString()), new("auth_role", user.AuthRole), new("business_role", user.BusinessRole)]);
				context.Principal = new ClaimsPrincipal(identity);
			},
			OnChallenge = context =>
			{
				context.HandleResponse();
				return context.AuthenticateFailure is SecurityTokenExpiredException
					? Problem.WriteAsync(context.HttpContext, 401, "token_expired", "The access token has expired.")
					: Problem.WriteAsync(context.HttpContext, 401, "unauthenticated", "Sign in to continue.");
			},
			OnForbidden = context => Problem.WriteAsync(context.HttpContext, 403, "forbidden", "You do not have permission for this operation."),
		};
	}
}

public static partial class Users
{
	[GeneratedRegex("^[A-Za-z0-9_.-]{3,64}$")]
	private static partial Regex NameRule();

	public static void ValidateName(string? name, Dictionary<string, string[]> errors)
	{
		if (name is null || !NameRule().IsMatch(name)) { errors["name"] = ["Use 3 to 64 letters, digits, '_', '.' or '-'."]; }
	}

	public static void ValidatePassword(string? pass, Dictionary<string, string[]> errors)
	{
		if (pass is null || pass.Length < 8 || Encoding.UTF8.GetByteCount(pass) > 72) { errors["pass"] = ["Use at least 8 characters and at most 72 bytes."]; }
	}

	public static async Task<CurrentUser?> FindAsync(NpgsqlDataSource source, Guid uuid)
	{
		await using var connection = await source.OpenConnectionAsync();
		var registry = await RegistrySnapshot.LoadAsync(connection);
		return await new Db(connection, null).GetAsync(registry.App("users"), uuid) is { } row && (string)row["current_status"]! == "active" ? From(row) : null;
	}

	public static CurrentUser From(Dictionary<string, object?> row) => new((Guid)row["uuid"]!, (string)row["name"]!, (string)row["auth_role"]!, (string)row["business_role"]!);

	/// <summary>Registers a user with its mutation, items_status and items_data records (operation auth.sign_up) and the logs.auth record.</summary>
	public static async Task<Guid> RegisterAsync(Db db, RegistrySnapshot registry, string name, string pass, string authRole)
	{
		var uuid = Guid.NewGuid();
		var accepted = await db.NowAsync();
		var users = registry.App("users");
		var mutation = new Mutation(db, registry, new CurrentUser(uuid, name, authRole, "staff"), Guid.NewGuid(), "insert");
		var values = new Dictionary<string, object?>
		{
			["name"] = name, ["auth_role"] = authRole, ["business_role"] = "staff", ["pass_hash"] = BCrypt.Net.BCrypt.HashPassword(pass, AuthSettings.WorkFactor), ["current_status"] = "active", ["created_at"] = await db.NowAsync(),
		};
		await db.InsertAsync(users, uuid, values);
		await mutation.StatusAsync(users.Table, uuid, "insert", "active");
		await mutation.DataAsync(users.Table, uuid, values.Select(v => (users.Columns[v.Key], v.Value)));
		await LogAsync(db, registry, uuid, name, "sign_up", null);
		await mutation.RecordAsync(null, "auth.sign_up", users.Table.Uuid, Json.Hash($"auth.sign_up:{uuid}"), new Outcome(201, new { user_uuid = uuid }, uuid), false, accepted);
		return uuid;
	}

	public static async Task LogAsync(Db db, RegistrySnapshot registry, Guid? user, string name, string action, string? reason) =>
		await db.InsertAsync(registry.App("auth"), Guid.NewGuid(), new Dictionary<string, object?>
		{
			["user"] = user, ["name"] = name, ["action"] = action, ["status"] = reason is null ? "success" : "failure", ["reason"] = reason, ["created_at"] = await db.NowAsync(),
		});
}

/// <summary>Registers the first administrator from the Deploy environment (§2.6); nothing secret is logged.</summary>
public sealed class AdminBootstrap(IConfiguration configuration, ILogger logger)
{
	public async Task RunAsync(NpgsqlConnection connection, NpgsqlTransaction transaction)
	{
		var registry = await RegistrySnapshot.LoadAsync(connection, transaction);
		var db = new Db(connection, transaction);
		if (AppTable.Resolve(registry, "users") is not { } users)
		{
			logger.LogWarning("No administrator is registered: the users table is not in the Registry.");
			return;
		}
		if (await db.ScalarAsync<bool>($"SELECT EXISTS (SELECT 1 FROM {users} WHERE {users["auth_role"]} = 'admin' AND {users["current_status"]} = 'active')"))
		{
			logger.LogInformation("An administrator exists; the bootstrap settings are ignored.");
			return;
		}
		var (name, file) = (configuration["Bootstrap:AdminName"], configuration["Bootstrap:AdminPasswordFile"]);
		if (string.IsNullOrEmpty(name) || string.IsNullOrEmpty(file))
		{
			logger.LogWarning("No administrator is registered (admin 未登録); the administration functions are not available.");
			return;
		}
		if (!File.Exists(file)) { throw new DeployException("bootstrap", "Bootstrap:AdminPasswordFile", "the file does not exist"); }
		var pass = (await File.ReadAllTextAsync(file)).TrimEnd('\r', '\n');
		var errors = new Dictionary<string, string[]>();
		Users.ValidateName(name, errors);
		Users.ValidatePassword(pass, errors);
		if (errors.Count > 0) { throw new DeployException(errors.Select(e => ("bootstrap", e.Key, e.Value[0])).ToList()); }
		if (await db.ScalarAsync<bool>($"SELECT EXISTS (SELECT 1 FROM {users} WHERE {users["name"]} = $1)", name)) { throw new DeployException("bootstrap", "name", "the name is already used"); }
		await Users.RegisterAsync(db, registry, name, pass, "admin");
		logger.LogInformation("The first administrator was registered.");
	}
}

/// <summary>/api/auth (§5): sign in / sign up / refresh with rotation / sign out / me.</summary>
public sealed class AuthApi(NpgsqlDataSource source, AuthSettings settings, IConfiguration configuration, IHostEnvironment environment)
{
	private const string CookieName = "pae_refresh";
	private static readonly string DummyHash = BCrypt.Net.BCrypt.HashPassword(Guid.NewGuid().ToString(), AuthSettings.WorkFactor);

	public void Map(RouteGroupBuilder api)
	{
		var auth = api.MapGroup("/auth");
		auth.MapPost("/sign-in", (Delegate)SignInAsync).AllowAnonymous();
		auth.MapPost("/sign-up", (Delegate)SignUpAsync).AllowAnonymous();
		auth.MapPost("/refresh", (Delegate)RefreshAsync).AllowAnonymous();
		auth.MapPost("/sign-out", (Delegate)SignOutAsync).AllowAnonymous();
		auth.MapGet("/me", (HttpContext context) => Results.Json(CurrentUser.Of(context).Response)).RequireAuthorization("Authenticated");
	}

	private async Task<IResult> SignUpAsync(HttpContext context)
	{
		var body = await Input.BodyAsync(context);
		var (name, pass, confirm) = (Input.OptionalText(body, "name"), Input.OptionalText(body, "pass"), Input.OptionalText(body, "pass_confirm"));
		try
		{
			var errors = new Dictionary<string, string[]>();
			foreach (var (key, _) in body) { if (key is not ("name" or "pass" or "pass_confirm")) { errors[key] = ["Unknown field."]; } }
			Users.ValidateName(name, errors);
			Users.ValidatePassword(pass, errors);
			if (pass != confirm) { errors["pass_confirm"] = ["The passwords do not match."]; }
			if (errors.Count > 0) { throw AppException.Validation(errors); }
			await using var connection = await source.OpenConnectionAsync();
			await using var transaction = await connection.BeginTransactionAsync();
			var registry = await RegistrySnapshot.LoadAsync(connection, transaction);
			Guid uuid;
			try { uuid = await Users.RegisterAsync(new Db(connection, transaction), registry, name!, pass!, "normal"); }
			catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.UniqueViolation) { throw AppException.Unique("name"); }
			await transaction.CommitAsync();
			return Results.Json(new { user_uuid = uuid }, statusCode: 201);
		}
		catch (AppException e)
		{
			await LogFailureAsync(null, name ?? "", "sign_up", e.Code);
			throw;
		}
	}

	private async Task<IResult> SignInAsync(HttpContext context)
	{
		var body = await Input.BodyAsync(context);
		var (name, pass) = (Input.OptionalText(body, "name"), Input.OptionalText(body, "pass"));
		var errors = new Dictionary<string, string[]>();
		foreach (var (key, _) in body) { if (key is not ("name" or "pass")) { errors[key] = ["Unknown field."]; } }
		if (string.IsNullOrEmpty(name)) { errors["name"] = ["A value is required."]; }
		if (string.IsNullOrEmpty(pass)) { errors["pass"] = ["A value is required."]; }
		if (errors.Count > 0)
		{
			await LogFailureAsync(null, name ?? "", "sign_in", "validation_failed");
			throw AppException.Validation(errors);
		}
		await using var connection = await source.OpenConnectionAsync();
		var registry = await RegistrySnapshot.LoadAsync(connection);
		var users = registry.App("users");
		var row = (await new Db(connection, null).SelectAsync(users, $"WHERE {users["name"]} = $1", name)).FirstOrDefault();
		var verified = BCrypt.Net.BCrypt.Verify(pass, (string?)row?["pass_hash"] ?? DummyHash);
		if (row is null || !verified || (string)row["current_status"]! != "active")
		{
			await LogFailureAsync((Guid?)row?["uuid"], name!, "sign_in", "invalid_credentials");
			throw new AppException(401, "invalid_credentials", "The name or password is incorrect.");
		}
		var user = Users.From(row);
		await using var transaction = await connection.BeginTransactionAsync();
		var db = new Db(connection, transaction);
		var (_, token, expires) = await CreateSessionAsync(db, registry, user.Uuid, Guid.NewGuid());
		await Users.LogAsync(db, registry, user.Uuid, user.Name, "sign_in", null);
		await transaction.CommitAsync();
		return Signed(context, user, token, expires);
	}

	private IResult Signed(HttpContext context, CurrentUser user, string refresh, DateTime expires)
	{
		context.Response.Cookies.Append(CookieName, refresh, Options(expires - DateTime.UtcNow));
		context.Response.Headers.CacheControl = "no-store";
		var (token, expiresAt) = settings.Issue(user);
		return Results.Json(new { access_token = token, expires_at = expiresAt, user = user.Response });
	}

	private CookieOptions Options(TimeSpan maxAge) => new() { HttpOnly = true, Secure = !environment.IsDevelopment(), SameSite = SameSiteMode.Strict, Path = "/api/auth", MaxAge = maxAge };
	private void Clear(HttpContext context) => context.Response.Cookies.Append(CookieName, "", Options(TimeSpan.Zero));

	private static async Task<(Guid Uuid, string Token, DateTime Expires)> CreateSessionAsync(Db db, RegistrySnapshot registry, Guid user, Guid family)
	{
		var token = Base64UrlEncoder.Encode(RandomNumberGenerator.GetBytes(32));
		var (uuid, now) = (Guid.NewGuid(), await db.NowAsync());
		await db.InsertAsync(registry.App("auth_sessions"), uuid, new Dictionary<string, object?>
		{
			["user"] = user, ["family_id"] = family, ["token_hash"] = Json.Hash(token), ["expires_at"] = now + AuthSettings.RefreshLifetime, ["created_at"] = now,
		});
		return (uuid, token, now + AuthSettings.RefreshLifetime);
	}

	/// <summary>§5.5: the endpoints authenticated by the cookie need the UI origin and the custom header.</summary>
	private void CheckCsrf(HttpContext context)
	{
		if (context.Request.Headers.Origin != (configuration["Ui:Origin"] ?? "http://localhost:3000") || context.Request.Headers["X-CSRF-Protection"] != "1")
		{
			throw new AppException(403, "csrf_rejected", "The request did not come from the application UI.");
		}
	}

	private async Task<IResult> RefreshAsync(HttpContext context)
	{
		CheckCsrf(context);
		await using var connection = await source.OpenConnectionAsync();
		await using var transaction = await connection.BeginTransactionAsync();
		var db = new Db(connection, transaction);
		var registry = await RegistrySnapshot.LoadAsync(connection, transaction);
		var (sessions, users) = (registry.App("auth_sessions"), registry.App("users"));
		var session = context.Request.Cookies[CookieName] is { Length: > 0 } cookie ? (await db.SelectAsync(sessions, $"WHERE {sessions["token_hash"]} = $1 FOR UPDATE", Json.Hash(cookie))).FirstOrDefault() : null;
		var row = session is null ? null : await db.GetAsync(users, (Guid)session["user"]!);
		var now = await db.NowAsync();
		if (session is null || row is null || session["revoked_at"] is not null || (DateTime)session["expires_at"]! <= now || (string)row["current_status"]! != "active")
		{
			if (session?["revoked_at"] is not null) { await RevokeAsync(db, registry, "family_id", (Guid)session["family_id"]!); }
			await Users.LogAsync(db, registry, (Guid?)row?["uuid"], (string?)row?["name"] ?? "", "refresh", "refresh_invalid");
			await transaction.CommitAsync();
			Clear(context);
			throw new AppException(401, "refresh_invalid", "The session has ended. Sign in again.");
		}
		var user = Users.From(row);
		var (uuid, token, expires) = await CreateSessionAsync(db, registry, user.Uuid, (Guid)session["family_id"]!);
		await db.UpdateAsync(sessions, (Guid)session["uuid"]!, new Dictionary<string, object?> { ["revoked_at"] = now, ["replaced_by"] = uuid });
		await Users.LogAsync(db, registry, user.Uuid, user.Name, "refresh", null);
		await transaction.CommitAsync();
		return Signed(context, user, token, expires);
	}

	/// <summary>Revokes every active session of a family_id or a user.</summary>
	public static async Task RevokeAsync(Db db, RegistrySnapshot registry, string by, Guid value)
	{
		var sessions = registry.App("auth_sessions");
		await db.ExecuteAsync($"UPDATE {sessions} SET {sessions["revoked_at"]} = clock_timestamp() WHERE {sessions[by]} = $1 AND {sessions["revoked_at"]} IS NULL", value);
	}

	private async Task<IResult> SignOutAsync(HttpContext context)
	{
		CheckCsrf(context);
		if (context.Request.Cookies[CookieName] is { Length: > 0 } cookie)
		{
			await using var connection = await source.OpenConnectionAsync();
			await using var transaction = await connection.BeginTransactionAsync();
			var db = new Db(connection, transaction);
			var registry = await RegistrySnapshot.LoadAsync(connection, transaction);
			var sessions = registry.App("auth_sessions");
			if ((await db.SelectAsync(sessions, $"WHERE {sessions["token_hash"]} = $1 FOR UPDATE", Json.Hash(cookie))).FirstOrDefault() is { } session)
			{
				if (session["revoked_at"] is null) { await db.UpdateAsync(sessions, (Guid)session["uuid"]!, new Dictionary<string, object?> { ["revoked_at"] = await db.NowAsync() }); }
				var row = await db.GetAsync(registry.App("users"), (Guid)session["user"]!);
				await Users.LogAsync(db, registry, (Guid?)row?["uuid"], (string?)row?["name"] ?? "", "sign_out", null);
			}
			await transaction.CommitAsync();
		}
		Clear(context);
		return Results.NoContent();
	}

	private async Task LogFailureAsync(Guid? user, string name, string action, string code)
	{
		await using var connection = await source.OpenConnectionAsync();
		await Users.LogAsync(new Db(connection, null), await RegistrySnapshot.LoadAsync(connection), user, name, action, code);
	}
}
