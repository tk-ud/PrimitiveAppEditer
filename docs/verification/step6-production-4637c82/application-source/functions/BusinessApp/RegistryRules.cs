using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace BusinessApp;

public sealed record RegistryError(Guid Entity, string Path, string Message);

/// <summary>The whole Application Registry while it is being changed (Deploy §2.5, admin API §7.4).</summary>
public sealed class RegistryState(IReadOnlyList<RegTable> tables, IReadOnlyList<RegDto> dtos, IReadOnlyList<RegEnum> enums, IReadOnlyList<RegAggregate> aggregates)
{
	public IReadOnlyList<RegTable> Tables { get; } = tables;
	public IReadOnlyList<RegDto> Dtos { get; } = dtos;
	public IReadOnlyList<RegEnum> Enums { get; } = enums;
	public IReadOnlyList<RegAggregate> Aggregates { get; } = aggregates;
}

/// <summary>Registry Validation: the Editor's rules (App Editer.md §6 / §8 / §10 / §11) and the Application Metadata rules (§2.3, §14.2).</summary>
public static partial class RegistryRules
{
	private static readonly string[] Kinds = ["uuid", "text", "int", "double", "bool", "date", "timestamp", "enum", "json", "array"];
	private static readonly string[] RelationTypes = ["inner", "left", "right", "full"];
	private static readonly string[] Access = ["all", "admin", "none"];

	[GeneratedRegex("^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$")]
	private static partial Regex PhysicalName();

	public static List<RegistryError> Validate(RegistryState state)
	{
		var errors = new List<RegistryError>();
		foreach (var entry in state.Enums)
		{
			var seen = new HashSet<string>();
			var values = Json.Parse<List<EnumValue>>(entry.Values);
			for (var i = 0; i < values.Count; i++)
			{
				if (string.IsNullOrEmpty(values[i].Value)) { Add(entry.Uuid, $"values[{i}].value", "Must not be empty."); }
				else if (!seen.Add(values[i].Value)) { Add(entry.Uuid, $"values[{i}].value", "The value is duplicated in the enum."); }
			}
		}
		var tables = state.Tables.Select(Tbl.From).ToDictionary(t => t.Uuid);
		var enums = state.Enums.Select(e => e.Uuid).ToHashSet();
		foreach (var table in tables.Values)
		{
			if (table.Schema is not ("items" or "logs")) { Add(table.Uuid, "schema", "Must be items or logs."); }
			if (!PhysicalName().IsMatch(table.Name)) { Add(table.Uuid, "name", "Must match ^[a-z][a-z0-9]*(_[a-z0-9]+)*$."); }
			var names = new HashSet<string>();
			var ids = new HashSet<Guid>();
			foreach (var column in table.Columns)
			{
				var path = $"columns.{column.Name}";
				if (column.Name == "uuid") { Add(table.Uuid, $"{path}.name", "uuid is reserved for the row identity."); }
				else if (!PhysicalName().IsMatch(column.Name)) { Add(table.Uuid, $"{path}.name", "Must match ^[a-z][a-z0-9]*(_[a-z0-9]+)*$."); }
				if (!names.Add(column.Name)) { Add(table.Uuid, $"{path}.name", "The column name is duplicated in the table."); }
				if (!ids.Add(column.Uuid)) { Add(table.Uuid, $"{path}.uuid", "The column uuid is duplicated in the table."); }
				if (!Kinds.Contains(column.Kind)) { Add(table.Uuid, $"{path}.kind", "Unknown kind."); }
				if (column.Kind == "array")
				{
					if (column.ElementKind is null || !Kinds.Contains(column.ElementKind) || column.ElementKind is "array" or "json") { Add(table.Uuid, $"{path}.element_kind", "An array column needs an element kind other than array and json."); }
				}
				else if (column.ElementKind is not null) { Add(table.Uuid, $"{path}.element_kind", "Only an array column has an element kind."); }
				if (column.Kind == "enum" || column.Kind == "array" && column.ElementKind == "enum")
				{
					if (column.Enum is not { } id || !enums.Contains(id)) { Add(table.Uuid, $"{path}.enum", "An existing enum is required."); }
				}
				else if (column.Enum is not null) { Add(table.Uuid, $"{path}.enum", "Only an enum column refers to an enum."); }
				if (column.Unique && column.Kind is "json" or "array") { Add(table.Uuid, $"{path}.unique", "A json or array column cannot be unique."); }
			}
			ValidateMetadata(table);
		}
		foreach (var group in tables.Values.GroupBy(t => (t.Schema, t.Name)).Where(g => g.Count() > 1))
		{
			foreach (var table in group) { Add(table.Uuid, "name", $"The table name is already used in {table.Schema}."); }
		}
		foreach (var dto in state.Dtos) { ValidateDto(dto); }
		foreach (var aggregate in state.Aggregates)
		{
			foreach (var (path, message) in AggregateSpec.Validate(JsonNode.Parse(aggregate.Spec), tables, state.Dtos, null)) { Add(aggregate.Uuid, path, message); }
		}
		return errors;

		void Add(Guid entity, string path, string message) => errors.Add(new(entity, path, message));

		void ValidateMetadata(Tbl table)
		{
			UnknownKeys(table.Uuid, "app_metadata", table.Meta, "crud", "roles", "columns");
			if (table.Meta["crud"] is { } crud)
			{
				UnknownKeys(table.Uuid, "app_metadata.crud", crud, "read", "write");
				foreach (var (key, value) in crud as JsonObject ?? [])
				{
					if (key is "read" or "write" && !Access.Contains(Str(value))) { Add(table.Uuid, $"app_metadata.crud.{key}", "Must be all, admin or none."); }
				}
			}
			if (table.Meta["roles"] is { } roles)
			{
				UnknownKeys(table.Uuid, "app_metadata.roles", roles, "period_start", "period_end", "status", "title");
				foreach (var (role, value) in roles as JsonObject ?? [])
				{
					var path = $"app_metadata.roles.{role}";
					if (table.Columns.FirstOrDefault(c => c.Uuid.ToString() == Str(value)) is not { } column) { Add(table.Uuid, path, "The column does not exist."); continue; }
					var ok = role switch { "period_start" or "period_end" => column.Kind is "date" or "timestamp", "status" => column.Kind == "enum", "title" => column.Kind == "text", _ => true };
					if (!ok) { Add(table.Uuid, path, $"A column of kind {column.Kind} cannot have this role."); }
				}
				var (start, end) = (table.Role("period_start"), table.Role("period_end"));
				if (roles["period_start"] is null != roles["period_end"] is null) { Add(table.Uuid, "app_metadata.roles", "period_start and period_end are required together."); }
				else if (start is not null && end is not null && start.Kind != end.Kind) { Add(table.Uuid, "app_metadata.roles.period_end", "period_start and period_end must have the same kind."); }
			}
			if (table.Meta["columns"] is { } columns)
			{
				if (columns is not JsonObject) { Add(table.Uuid, "app_metadata.columns", "Must be an object."); return; }
				foreach (var (key, value) in columns.AsObject())
				{
					var path = $"app_metadata.columns.{key}";
					if (table.Columns.FirstOrDefault(c => c.Uuid.ToString() == key) is not { } column) { Add(table.Uuid, path, "The column does not exist."); continue; }
					UnknownKeys(table.Uuid, path, value, "exposure");
					var exposure = Str((value as JsonObject)?["exposure"]);
					if (exposure is not (null or "all" or "admin" or "hidden")) { Add(table.Uuid, $"{path}.exposure", "Must be all, admin or hidden."); }
					if (exposure == "hidden" && column.Searchable) { Add(table.Uuid, $"{path}.exposure", "A hidden column must not be searchable."); }
				}
			}
		}

		void ValidateDto(RegDto dto)
		{
			if (!tables.TryGetValue(dto.MainTable, out var main)) { Add(dto.Uuid, "main_table", "The table does not exist."); return; }
			var joins = Json.Parse<List<Join>>(dto.Relations);
			if (joins.Count == 0) { Add(dto.Uuid, "relations", "At least one relation is required."); }
			var members = new HashSet<Guid> { dto.MainTable };
			for (var i = 0; i < joins.Count; i++)
			{
				var (join, path) = (joins[i], $"relations[{i}]");
				if (!tables.TryGetValue(join.JoinTable, out var joined)) { Add(dto.Uuid, $"{path}.join_table", "The table does not exist."); continue; }
				members.Add(join.JoinTable);
				if (!RelationTypes.Contains(join.RelationType)) { Add(dto.Uuid, $"{path}.relation_type", "Must be inner, left, right or full."); }
				var mainColumn = Reference(main, join.MainColumn, $"{path}.main_column");
				var joinColumn = Reference(joined, join.JoinColumn, $"{path}.join_column");
				if (join.MainColumn?.RowIdentity == true && join.JoinColumn?.RowIdentity == true) { Add(dto.Uuid, path, "Both sides cannot be the row identity."); }
				if (join.MainColumn?.RowIdentity == true && joinColumn is { Kind: not "uuid" } || join.JoinColumn?.RowIdentity == true && mainColumn is { Kind: not "uuid" }) { Add(dto.Uuid, path, "The other side of the row identity must be of kind uuid."); }
				if (mainColumn is not null && joinColumn is not null && mainColumn.Kind != joinColumn.Kind) { Add(dto.Uuid, path, "The joined columns must have the same kind."); }
			}
			foreach (var (surface, i) in Json.Parse<List<SurfaceRef>>(dto.SearchSurface).Select((s, i) => (s, i)))
			{
				if (!members.Contains(surface.TableId)) { Add(dto.Uuid, $"search_surface[{i}].table_id", "The table is not part of the DTO."); }
				else if (tables[surface.TableId].Columns.All(c => c.Uuid != surface.ColumnUuid)) { Add(dto.Uuid, $"search_surface[{i}].column_uuid", "The column does not exist."); }
			}
			if (dto.CalendarTodoRendering && (main.Role("period_start") is null || main.Role("period_end") is null || main.Role("title") is null))
			{
				Add(dto.Uuid, "calendar_todo_rendering", "The main table needs the roles period_start, period_end and title.");
			}

			Col? Reference(Tbl table, ColumnRef? reference, string path)
			{
				if (reference is null || reference.ColumnUuid is null == reference.RowIdentity is not true) { Add(dto.Uuid, path, "Exactly one of column_uuid and row_identity is required."); return null; }
				if (reference.ColumnUuid is not { } id) { return null; }
				var column = table.Columns.FirstOrDefault(c => c.Uuid == id);
				if (column is null) { Add(dto.Uuid, path, "The column does not exist."); }
				else if (column.Kind == "array") { Add(dto.Uuid, path, "An array column cannot be joined."); }
				return column;
			}
		}

		void UnknownKeys(Guid entity, string path, JsonNode? node, params string[] allowed)
		{
			if (node is not JsonObject o) { Add(entity, path, "Must be an object."); return; }
			foreach (var (key, _) in o)
			{
				if (!allowed.Contains(key)) { Add(entity, $"{path}.{key}", "Unknown key."); }
			}
		}
	}

	/// <summary>Rejects (RG001) a change of an Enum while a Row still has a value that is not in it any more.</summary>
	public static async Task CheckEnumRowsAsync(Db db, IEnumerable<RegTable> tables, Guid entry)
	{
		foreach (var table in tables.Select(Tbl.From))
		{
			foreach (var column in table.Columns.Where(c => c.Enum == entry))
			{
				await db.ExecuteAsync("SELECT reg.check_enum($1::text::regclass, $2::text::jsonb)", table.Qualified, Json.Text(column));
			}
		}
	}

	private static string? Str(JsonNode? node) => node is JsonValue v && v.GetValueKind() == JsonValueKind.String ? v.GetValue<string>() : null;
}

/// <summary>Strict readers of Registry entries in JSON: every key of App Editer.md §8 / §10 / §11 is required, with its JSON type; nothing is completed.</summary>
public static class RegistryReader
{
	public static readonly string[] ColumnKeys = ["uuid", "index", "name", "label", "kind", "not_null", "unique", "writable", "searchable", "enum", "element_kind"];

	public static JsonObject Object(JsonNode? node, string path) => node as JsonObject ?? throw new RegistryFormatException(path, node is null ? "missing key" : "must be an object");
	public static JsonArray Array(JsonObject o, string key, string path) => Key(o, key, path) as JsonArray ?? throw new RegistryFormatException($"{path}.{key}", "must be an array");

	public static JsonNode? Key(JsonObject o, string key, string path) => o.TryGetPropertyValue(key, out var value) ? value : throw new RegistryFormatException($"{path}.{key}", "missing key");

	public static string Text(JsonObject o, string key, string path) =>
		Key(o, key, path) is JsonValue v && v.GetValueKind() == JsonValueKind.String ? v.GetValue<string>() : throw new RegistryFormatException($"{path}.{key}", "must be text");
	public static bool Bool(JsonObject o, string key, string path) =>
		Key(o, key, path)?.GetValueKind() switch { JsonValueKind.True => true, JsonValueKind.False => false, _ => throw new RegistryFormatException($"{path}.{key}", "must be true or false") };
	public static int Int(JsonObject o, string key, string path) =>
		Key(o, key, path) is JsonValue v && v.GetValueKind() == JsonValueKind.Number && int.TryParse(v.ToJsonString(), out var i) ? i : throw new RegistryFormatException($"{path}.{key}", "must be an integer");
	public static DateTime Timestamp(JsonObject entry, string key, string path) =>
		DateTimeOffset.TryParse(Text(entry, key, path), System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AssumeUniversal, out var value)
			? value.UtcDateTime : throw new RegistryFormatException($"{path}.{key}", "must be a timestamp");

	public static Guid Uuid(JsonObject o, string key, string path) =>
		Guid.TryParse(Text(o, key, path), out var id) ? id : throw new RegistryFormatException($"{path}.{key}", "must be a uuid");

	public static JsonArray Columns(JsonArray columns, string path)
	{
		var result = new JsonArray();
		for (var i = 0; i < columns.Count; i++)
		{
			var at = $"{path}[{i}]";
			var c = Object(columns[i], at);
			Known(c, at, ColumnKeys);
			result.Add(Json.Node(new Col(Uuid(c, "uuid", at), Int(c, "index", at), Text(c, "name", at), Text(c, "label", at), Text(c, "kind", at), Bool(c, "not_null", at), Bool(c, "unique", at),
				Bool(c, "writable", at), Bool(c, "searchable", at), Key(c, "enum", at) is null ? null : Uuid(c, "enum", at), Key(c, "element_kind", at) is null ? null : Text(c, "element_kind", at))));
		}
		return result;
	}

	public static JsonArray EnumValues(JsonArray values, string path)
	{
		var result = new JsonArray();
		for (var i = 0; i < values.Count; i++)
		{
			var at = $"{path}[{i}]";
			var v = Object(values[i], at);
			Known(v, at, "value", "label");
			result.Add(Json.Node(new EnumValue(Text(v, "value", at), Text(v, "label", at))));
		}
		return result;
	}

	public static JsonArray Relations(JsonArray relations, string path)
	{
		var result = new JsonArray();
		for (var i = 0; i < relations.Count; i++)
		{
			var at = $"{path}[{i}]";
			var r = Object(relations[i], at);
			Known(r, at, "join_table", "main_column", "join_column", "relation_type");
			result.Add(new JsonObject { ["join_table"] = Uuid(r, "join_table", at).ToString(), ["main_column"] = Reference(r, "main_column", at), ["join_column"] = Reference(r, "join_column", at), ["relation_type"] = Text(r, "relation_type", at) });
		}
		return result;

		static JsonObject Reference(JsonObject o, string key, string path)
		{
			var at = $"{path}.{key}";
			var reference = Object(Key(o, key, path), at);
			Known(reference, at, "column_uuid", "row_identity");
			return reference.ContainsKey("column_uuid") ? new JsonObject { ["column_uuid"] = Uuid(reference, "column_uuid", at).ToString() } : new JsonObject { ["row_identity"] = Bool(reference, "row_identity", at) };
		}
	}

	public static JsonArray Surface(JsonArray surface, string path)
	{
		var result = new JsonArray();
		for (var i = 0; i < surface.Count; i++)
		{
			var at = $"{path}[{i}]";
			var s = Object(surface[i], at);
			Known(s, at, "table_id", "column_uuid");
			result.Add(Json.Node(new SurfaceRef(Uuid(s, "table_id", at), Uuid(s, "column_uuid", at))));
		}
		return result;
	}

	public static JsonArray Texts(JsonArray texts, string path)
	{
		if (texts.Any(t => t?.GetValueKind() != JsonValueKind.String)) { throw new RegistryFormatException(path, "must be an array of text"); }
		return texts.DeepClone().AsArray();
	}

	public static void Known(JsonObject o, string path, params string[] allowed)
	{
		foreach (var (key, _) in o)
		{
			if (!allowed.Contains(key)) { throw new RegistryFormatException(path.Length == 0 ? key : $"{path}.{key}", "unknown key"); }
		}
	}
}

public sealed class RegistryFormatException(string path, string reason) : Exception($"{path}: {reason}")
{
	public string Path { get; } = path.TrimStart('.');
	public string Reason { get; } = reason;
}
