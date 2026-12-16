/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Persistence Host, C#: PostgreSQL Storage Operation (build.persistence-host-backend)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Persistence Host: Storage Operation, Persistence Scope,
 *  Backend Persistence Host, Frontend Persistence Host endpoint)
 *  Boundary: App Editer.md (22. Persistence Request, 22. Persistence Result Reflection, 32. Runtime Save Data,
 *  32. Save Identity, 32. Transaction / Integrity, 32. Application Responsibility)
 *  Depends on the .NET standard library and Npgsql only (no Runtime Library type), so the generated API uses it for the
 *  backend Runtime Instances and for POST /api/runtime/persistence alike. Library-specific namespace
 *  PrimitiveAppEditor.PersistenceHost.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Npgsql;
using NpgsqlTypes;

namespace PrimitiveAppEditor.PersistenceHost
{
	/// <summary>Persistence Scope Mode (one per Deploy, decided by the Application).</summary>
	public enum PersistenceScopeMode
	{
		/// <summary>One Save Data space for the whole Application: stored key = the Binding's key (default).</summary>
		Application,

		/// <summary>The Application registered a scope provider: stored key = scope + "/" + the Binding's key.</summary>
		Named,
	}

	/// <summary>
	/// The Persistence Scope of a Storage Operation. In <see cref="PersistenceScopeMode.Named"/> mode <see cref="Scope"/> is what the
	/// Application decided (null when it decided none); Core never infers it from authentication data.
	/// </summary>
	public sealed class PersistenceScope
	{
		/// <summary>A named scope: <c>[A-Za-z0-9_.-]{1,64}</c> (never contains "/").</summary>
		private static readonly Regex Pattern = new Regex("^[A-Za-z0-9_.-]{1,64}\\z", RegexOptions.CultureInvariant);

		private PersistenceScope(PersistenceScopeMode mode, string? scope)
		{
			Mode = mode;
			Scope = scope;
		}

		/// <summary>The application scope: keys are stored as they are.</summary>
		public static PersistenceScope Application { get; } = new PersistenceScope(PersistenceScopeMode.Application, null);

		/// <summary>A named scope (null / invalid = no scope: every Request is refused, never the application scope).</summary>
		public static PersistenceScope Named(string? scope) => new PersistenceScope(PersistenceScopeMode.Named, scope);

		public PersistenceScopeMode Mode { get; }

		public string? Scope { get; }

		/// <summary>True when <paramref name="scope"/> is a valid named scope.</summary>
		public static bool IsValid(string? scope) => scope is not null && Pattern.IsMatch(scope);

		/// <summary>True when Requests can be performed: application mode, or named mode with a valid scope.</summary>
		public bool IsResolved => Mode == PersistenceScopeMode.Application || IsValid(Scope);

		/// <summary>
		/// The <c>registry.current.key</c> of the Binding's <paramref name="key"/>: the key itself (application), scope + "/" + key
		/// (named), or null when named mode has no valid scope.
		/// </summary>
		public string? StoredKey(string key)
		{
			if (key is null)
			{
				throw new ArgumentNullException(nameof(key));
			}
			return Mode == PersistenceScopeMode.Application ? key : IsValid(Scope) ? Scope + "/" + key : null;
		}
	}

	/// <summary>The Persistence Results (one per Request, Request Order) and the Diagnostics of refused Requests.</summary>
	public sealed class PersistenceHostOutcome
	{
		public PersistenceHostOutcome(IReadOnlyList<JsonObject> results, IReadOnlyList<JsonObject> diagnostics)
		{
			Results = results;
			Diagnostics = diagnostics;
		}

		public IReadOnlyList<JsonObject> Results { get; }

		public IReadOnlyList<JsonObject> Diagnostics { get; }
	}

	/// <summary>
	/// The Persistence Host Storage Operation on the Core-owned PostgreSQL Save Data Storage (<c>logs.savedata</c> /
	/// <c>registry.current</c>, 31. Persistence Host: Save Data Storage). Same semantics as the Editor Preview Host:
	///
	///   Save (1 Request) = 1 transaction: INSERT logs.savedata (new Save Identity, Host time UTC)
	///                      + registry.current UPSERT ON CONFLICT (key) (new key -> new uuid; existing key -> uuid kept, saveId / data updated)
	///                      COMMIT -> ok / exception or constraint violation -> ROLLBACK -> failed (nothing remains)
	///   Load (1 Request) = registry.current.data of the stored key -> ok (value) / no row -> not_found / exception -> failed
	///   Request Order    = one Request after another; Requests are never combined into one transaction
	///
	/// The Host decides nothing about what / when to save or load. A Result names the Binding's key; the Storage Operation uses
	/// the stored key of the Persistence Scope. A Request without a resolved scope performs no Storage Operation (failed +
	/// Diagnostics). No exception escapes <see cref="Perform"/>.
	/// </summary>
	public sealed class PostgresqlPersistenceHost
	{
		private const string InsertSaveEvent = "INSERT INTO \"logs\".\"savedata\" (\"uuid\", \"timestamptz\") VALUES (@uuid, @timestamptz)";
		private const string UpsertCurrent = "INSERT INTO \"registry\".\"current\" (\"uuid\", \"saveId\", \"key\", \"data\") VALUES (@uuid, @saveId, @key, @data) "
			+ "ON CONFLICT (\"key\") DO UPDATE SET \"saveId\" = EXCLUDED.\"saveId\", \"data\" = EXCLUDED.\"data\"";
		private const string SelectCurrent = "SELECT \"data\"::text FROM \"registry\".\"current\" WHERE \"key\" = @key";

		private readonly NpgsqlDataSource _dataSource;
		private readonly Func<Guid> _generateUuid;
		private readonly Func<DateTime> _now;

		/// <param name="dataSource">The Application database (ConnectionStrings__Application).</param>
		/// <param name="generateUuid">Save Identity / new <c>registry.current.uuid</c> generator (default: <see cref="Guid.NewGuid"/>).</param>
		/// <param name="now">Save Event time in UTC (default: <see cref="DateTime.UtcNow"/>).</param>
		public PostgresqlPersistenceHost(NpgsqlDataSource dataSource, Func<Guid>? generateUuid = null, Func<DateTime>? now = null)
		{
			_dataSource = dataSource ?? throw new ArgumentNullException(nameof(dataSource));
			_generateUuid = generateUuid ?? Guid.NewGuid;
			_now = now ?? (() => DateTime.UtcNow);
		}

		/// <summary>
		/// Performs <paramref name="requests"/> (<c>{ binding_uuid, operation, key, data? }</c>, one committed frame or one endpoint
		/// batch) in Request Order under <paramref name="scope"/>.
		/// </summary>
		public PersistenceHostOutcome Perform(IReadOnlyList<JsonObject> requests, PersistenceScope scope)
		{
			if (requests is null || scope is null)
			{
				throw new ArgumentNullException(requests is null ? nameof(requests) : nameof(scope));
			}
			var results = new List<JsonObject>(requests.Count);
			var diagnostics = new List<JsonObject>();
			foreach (var request in requests)
			{
				var bindingUuid = Text(request, "binding_uuid");
				var operation = Text(request, "operation");
				var key = Text(request, "key");
				JsonObject Result(string status, JsonNode? value = null, bool hasValue = false)
				{
					var result = new JsonObject { ["binding_uuid"] = bindingUuid, ["operation"] = operation, ["key"] = key, ["status"] = status };
					if (hasValue)
					{
						result["value"] = value;
					}
					return result;
				}
				var storedKey = key is null ? null : scope.StoredKey(key);
				if (storedKey is null)
				{
					var message = key is null
						? "Persistence Request without a text key; no Storage Operation was performed"
						: $"Persistence Scope: named mode has no valid scope for '{key}'; the {operation} was refused without a Storage Operation";
					diagnostics.Add(new JsonObject { ["binding_uuid"] = bindingUuid, ["operation"] = operation, ["key"] = key, ["status"] = "failed", ["message"] = message });
					results.Add(Result("failed"));
				}
				else if (operation == "save")
				{
					results.Add(Result(Save(storedKey, request.TryGetPropertyValue("data", out var data), data) ? "ok" : "failed"));
				}
				else if (operation == "load")
				{
					var (status, value) = Load(storedKey);
					results.Add(Result(status, value, status == "ok"));
				}
				else
				{
					results.Add(Result("failed"));
				}
			}
			return new PersistenceHostOutcome(results, diagnostics);
		}

		private static string? Text(JsonObject request, string name)
			=> request.TryGetPropertyValue(name, out var value) && value is JsonValue text && text.TryGetValue<string>(out var result) ? result : null;

		/// <summary>One Save in one transaction; false after ROLLBACK (neither the Save Event nor the current is written).</summary>
		private bool Save(string storedKey, bool hasData, JsonNode? data)
		{
			try
			{
				using var connection = _dataSource.OpenConnection();
				using var transaction = connection.BeginTransaction();
				try
				{
					var saveId = _generateUuid();
					using (var command = new NpgsqlCommand(InsertSaveEvent, connection, transaction))
					{
						command.Parameters.Add(new NpgsqlParameter("uuid", NpgsqlDbType.Uuid) { Value = saveId });
						command.Parameters.Add(new NpgsqlParameter("timestamptz", NpgsqlDbType.TimestampTz) { Value = DateTime.SpecifyKind(_now(), DateTimeKind.Utc) });
						command.ExecuteNonQuery();
					}
					using (var command = new NpgsqlCommand(UpsertCurrent, connection, transaction))
					{
						command.Parameters.Add(new NpgsqlParameter("uuid", NpgsqlDbType.Uuid) { Value = _generateUuid() });
						command.Parameters.Add(new NpgsqlParameter("saveId", NpgsqlDbType.Uuid) { Value = saveId });
						command.Parameters.Add(new NpgsqlParameter("key", NpgsqlDbType.Text) { Value = storedKey });
						// A Save without data violates "data" NOT NULL: the transaction is rolled back (status failed).
						command.Parameters.Add(new NpgsqlParameter("data", NpgsqlDbType.Jsonb) { Value = hasData ? (data is null ? "null" : data.ToJsonString()) : DBNull.Value });
						command.ExecuteNonQuery();
					}
					transaction.Commit();
					return true;
				}
				catch
				{
					try
					{
						transaction.Rollback();
					}
					catch
					{
						// The connection is gone: PostgreSQL discards the uncommitted transaction.
					}
					return false;
				}
			}
			catch
			{
				return false;
			}
		}

		/// <summary>registry.current.data of the stored key: ok (value) / not_found / failed.</summary>
		private (string Status, JsonNode? Value) Load(string storedKey)
		{
			try
			{
				using var connection = _dataSource.OpenConnection();
				using var command = new NpgsqlCommand(SelectCurrent, connection);
				command.Parameters.Add(new NpgsqlParameter("key", NpgsqlDbType.Text) { Value = storedKey });
				using var reader = command.ExecuteReader();
				if (!reader.Read())
				{
					return ("not_found", null);
				}
				return ("ok", JsonNode.Parse(reader.GetString(0)));
			}
			catch
			{
				return ("failed", null);
			}
		}
	}
}
