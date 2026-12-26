using System.Diagnostics;
using System.Text.Json;
using Npgsql;

namespace BusinessApp;

/// <summary>An expected failure: one code of the error table (業務管理アプリ.md §15, 在庫管理 §9).</summary>
public sealed class AppException(int status, string code, string detail, IReadOnlyDictionary<string, string[]>? errors = null) : Exception(detail)
{
	public int Status { get; } = status;
	public string Code { get; } = code;
	public IReadOnlyDictionary<string, string[]>? Errors { get; } = errors;

	public static AppException Validation(IReadOnlyDictionary<string, string[]> errors) => new(400, "validation_failed", "The request has invalid fields.", errors);
	public static AppException Field(string field, string message) => Validation(new Dictionary<string, string[]> { [field] = [message] });
	public static AppException Request(string detail) => new(400, "invalid_request", detail);
	public static AppException NotFound() => new(404, "not_found", "The requested item does not exist.");
	public static AppException Forbidden() => new(403, "forbidden", "You do not have permission for this operation.");
	public static AppException Transition(string detail) => new(409, "invalid_state_transition", detail);
	public static AppException Unique(string field) => new(409, "unique_violation", "The value is already used.", new Dictionary<string, string[]> { [field] = ["The value is already used."] });
	public static AppException Deleted() => new(409, "row_deleted", "The item is deleted and cannot be changed.");
	public static AppException Conflict(string detail, IReadOnlyDictionary<string, string[]>? errors = null) => new(409, "registry_conflict", detail, errors);
}

public static class Problem
{
	private static readonly IReadOnlyDictionary<string, string> Titles = new Dictionary<string, string>
	{
		["validation_failed"] = "Validation failed.",
		["invalid_request"] = "Invalid request.",
		["unauthenticated"] = "Authentication is required.",
		["token_expired"] = "The access token has expired.",
		["invalid_credentials"] = "The name or password is incorrect.",
		["refresh_invalid"] = "The session is no longer valid.",
		["forbidden"] = "Forbidden.",
		["csrf_rejected"] = "The request origin was rejected.",
		["self_role_change_forbidden"] = "Your own roles cannot be changed.",
		["not_found"] = "Not found.",
		["unique_violation"] = "The value must be unique.",
		["idempotency_key_conflict"] = "The idempotency key was used for another request.",
		["idempotency_in_progress"] = "The same request is being processed.",
		["invalid_state_transition"] = "The state does not allow this operation.",
		["row_deleted"] = "The item is deleted.",
		["registry_conflict"] = "The registry change conflicts with the current state.",
		["confirmation_required"] = "Confirmation is required.",
		["last_admin"] = "The last administrator is protected.",
		["insufficient_stock"] = "The stock is insufficient.",
		["management_mode_locked"] = "The management mode cannot be changed now.",
		["stock_changed_since_request"] = "The stock changed since the request.",
		["integrity_check_failed"] = "The stock integrity check failed.",
		["internal_error"] = "Internal error.",
	};

	public static Task WriteAsync(HttpContext context, int status, string code, string detail, IReadOnlyDictionary<string, string[]>? errors = null)
	{
		var body = new Dictionary<string, object?>
		{
			["type"] = "about:blank",
			["status"] = status,
			["code"] = code,
			["title"] = Titles[code],
			["detail"] = detail,
		};
		if (errors is not null)
		{
			body["errors"] = errors;
		}
		body["traceId"] = Activity.Current?.TraceId.ToString() ?? context.TraceIdentifier;
		context.Response.StatusCode = status;
		context.Response.ContentType = "application/problem+json";
		return context.Response.WriteAsync(JsonSerializer.Serialize(body));
	}

	public static Task WriteAsync(HttpContext context, AppException e) => WriteAsync(context, e.Status, e.Code, e.Message, e.Errors);
}

/// <summary>Outermost middleware: AppException -> its code; everything else -> 500 internal_error with a fixed detail (the cause is only logged).</summary>
public sealed class ErrorStartupFilter : IStartupFilter
{
	public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
	{
		app.Use(async (HttpContext context, RequestDelegate run) =>
		{
			try
			{
				if (context.Request.Query.Any(p => p.Value.Any(v => v?.Contains('\0') == true)))
				{
					throw AppException.Request("The query has characters that cannot be stored.");
				}
				await run(context);
			}
			catch (AppException e) when (!context.Response.HasStarted)
			{
				await Problem.WriteAsync(context, e);
			}
			catch (BadHttpRequestException e) when (!context.Response.HasStarted)
			{
				await Problem.WriteAsync(context, 400, "invalid_request", e.StatusCode == 413 ? "The request body is too large." : "The request could not be read.");
			}
			catch (Exception e) when (!context.Response.HasStarted)
			{
				var logger = context.RequestServices.GetRequiredService<ILogger<ErrorStartupFilter>>();
				logger.LogError(e, "Unhandled error, trace {TraceId}", Activity.Current?.TraceId.ToString() ?? context.TraceIdentifier);
				await Problem.WriteAsync(context, 500, "internal_error", "An unexpected error occurred. Contact the administrator with the trace id.");
			}
		});
		next(app);
	};
}

public static class PostgresErrors
{
	/// <summary>unique violation (23505) -> 409 unique_violation naming the column; other errors are not translated.</summary>
	public static async Task<Exception> TranslateAsync(NpgsqlDataSource source, PostgresException e)
	{
		if (e.SqlState != PostgresErrorCodes.UniqueViolation)
		{
			return e;
		}
		await using var command = source.CreateCommand("""
			SELECT a.attname FROM pg_constraint c JOIN pg_class r ON r.oid = c.conrelid JOIN pg_namespace n ON n.oid = r.relnamespace
			JOIN pg_attribute a ON a.attrelid = r.oid AND a.attnum = c.conkey[1] WHERE c.conname = $1 AND n.nspname = $2 AND r.relname = $3
			""");
		command.Parameters.AddWithValue(e.ConstraintName ?? "");
		command.Parameters.AddWithValue(e.SchemaName ?? "");
		command.Parameters.AddWithValue(e.TableName ?? "");
		return AppException.Unique(await command.ExecuteScalarAsync() as string ?? "");
	}
}
