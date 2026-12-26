using Npgsql;
using PrimitiveApplication.Api;

namespace BusinessApp;

/// <summary>A Table or a DTO (main table m + join tables j0..) as a SQL source; deleted Rows are excluded unless asked for the main table.</summary>
public sealed class Source
{
	public required Tbl Main { get; init; }
	public required IReadOnlyList<(string Alias, Tbl Table)> Members { get; init; }
	public required string From { get; init; }

	public static Source Build(RegistrySnapshot registry, Tbl main, RegDto? dto, bool includeDeleted = false)
	{
		var members = new List<(string, Tbl)> { ("m", main) };
		var from = $"{Rows(main, includeDeleted)} m";
		var joins = dto is null ? [] : Json.Parse<List<Join>>(dto.Relations);
		for (var i = 0; i < joins.Count; i++)
		{
			var joined = registry.Find(joins[i].JoinTable)!;
			var alias = $"j{i}";
			members.Add((alias, joined));
			var type = joins[i].RelationType switch { "inner" => "INNER", "left" => "LEFT", "right" => "RIGHT", _ => "FULL" };
			from += $" {type} JOIN {Rows(joined, false)} {alias} ON {Reference("m", main, joins[i].MainColumn)} = {Reference(alias, joined, joins[i].JoinColumn)}";
		}
		return new Source { Main = main, Members = members, From = from };
	}

	private static string Rows(Tbl table, bool includeDeleted) =>
		table.Status is { } status && !includeDeleted ? $"(SELECT * FROM {table.Qualified} WHERE {TableDefinition.Quote(status.Name)} <> 'deleted')" : table.Qualified;

	private static string Reference(string alias, Tbl table, ColumnRef reference) =>
		reference.RowIdentity == true ? $"{alias}.uuid" : Column(alias, table.Columns.First(c => c.Uuid == reference.ColumnUuid));

	public static string Column(string alias, Col column) => $"{alias}.{TableDefinition.Quote(column.Name)}";

	/// <summary>Every Table of a DTO; null when one is not registered any more.</summary>
	public static List<Tbl>? Tables(RegistrySnapshot registry, RegDto dto)
	{
		var tables = new[] { dto.MainTable }.Concat(Json.Parse<List<Join>>(dto.Relations).Select(j => j.JoinTable)).Select(registry.Find).ToList();
		return tables.Any(t => t is null) ? null : tables.Select(t => t!).ToList();
	}
}

/// <summary>Positional parameters of one statement.</summary>
public sealed class Parameters
{
	public List<object?> Values { get; } = [];
	public string Add(object? value)
	{
		Values.Add(value);
		return $"${Values.Count}";
	}
}

/// <summary>Search conditions and result rows (§10); the details endpoint uses the same row shape.</summary>
public static class Search
{
	public static string Like(string text) => "%" + text.Replace(@"\", @"\\").Replace("%", @"\%").Replace("_", @"\_") + "%";

	public static (Col Start, Col End)? Period(Tbl main, CurrentUser user) =>
		main.Role("period_start") is { } start && main.Role("period_end") is { } end && main.IsVisible(start, user) && main.IsVisible(end, user) ? (start, end) : null;

	public static Col? Created(Tbl main) => main.Named("created_at") is { Kind: "timestamp" } column ? column : null;

	public static List<(string Alias, Col Column)> TextColumns(Source source, CurrentUser user) =>
		source.Members.SelectMany(m => m.Table.Visible(user).Where(c => c is { Searchable: true, Kind: "text" }).Select(c => (m.Alias, c))).ToList();

	public static string Mode(Source source, CurrentUser user)
	{
		var text = TextColumns(source, user).Count > 0;
		var date = Period(source.Main, user) is not null || user.IsAdmin && Created(source.Main) is not null;
		return (text, date) switch { (true, true) => "hybrid", (true, false) => "text_only", (false, true) => "date_only", _ => "none" };
	}

	/// <summary>business: overlap (period_end null = open), created: range. Both bounds are inclusive; a missing bound is unlimited.</summary>
	public static IEnumerable<string> PeriodConditions(Tbl main, CurrentUser user, string period, string? start, string? end, Parameters parameters)
	{
		if (period == "created")
		{
			if (!user.IsAdmin) { throw AppException.Forbidden(); }
			var created = Created(main) ?? throw AppException.Field("period", "The table has no creation time.");
			if (start is not null) { yield return $"{Source.Column("m", created)} >= {parameters.Add(QueryValue.Parse("timestamp", "start", start))}"; }
			if (end is not null) { yield return $"{Source.Column("m", created)} <= {parameters.Add(QueryValue.Parse("timestamp", "end", end))}"; }
			yield break;
		}
		if (period != "business") { throw AppException.Field("period", "Must be business or created."); }
		var (from, to) = Period(main, user) ?? throw AppException.Field("period", "The table has no business period.");
		if (end is not null) { yield return $"{Source.Column("m", from)} <= {parameters.Add(QueryValue.Parse(from.Kind, "end", end))}"; }
		if (start is not null) { yield return $"({Source.Column("m", to)} >= {parameters.Add(QueryValue.Parse(to.Kind, "start", start))} OR {Source.Column("m", to)} IS NULL)"; }
	}

	public static async Task<List<Dictionary<string, object?>>> RowsAsync(Db db, Source source, CurrentUser user, IReadOnlyCollection<string> conditions, Parameters parameters, int limit, int offset)
	{
		var columns = source.Members.Select(m => (m.Alias, m.Table, Columns: m.Table.Visible(user).ToList())).ToList();
		var select = string.Join(", ", columns.SelectMany(m => new[] { $"{m.Alias}.uuid" }.Concat(m.Columns.Select(c => Source.Column(m.Alias, c)))));
		var order = Created(source.Main) is { } created ? $"{Source.Column("m", created)} DESC NULLS LAST, m.uuid" : "m.uuid";
		var rows = await db.RowsAsync($"SELECT {select} FROM {source.From}{Where(conditions)} ORDER BY {order} LIMIT {limit} OFFSET {offset}", [.. parameters.Values]);
		return rows.Select(row =>
		{
			var values = new Dictionary<string, object?>();
			var at = 0;
			foreach (var (_, table, visible) in columns)
			{
				var uuid = row[at++];
				var entry = new Dictionary<string, object?> { ["uuid"] = uuid };
				foreach (var column in visible) { entry[column.Name] = Values.Response(column, row[at++]); }
				values[table.Uuid.ToString()] = uuid is null ? null : entry;
			}
			return new Dictionary<string, object?> { ["uuid"] = row[0], ["values"] = values };
		}).ToList();
	}

	public static string Where(IReadOnlyCollection<string> conditions) => conditions.Count == 0 ? "" : " WHERE " + string.Join(" AND ", conditions);
}
