using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using PrimitiveApplication.Api;

namespace BusinessApp;

public static class Json
{
	public static readonly JsonSerializerOptions Options = new() { PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower };
	public static string Text(object? value) => JsonSerializer.Serialize(value, Options);
	public static T Parse<T>(string text) => JsonSerializer.Deserialize<T>(text, Options)!;
	public static JsonNode Node(object? value) => JsonSerializer.SerializeToNode(value, Options)!;

	/// <summary>Deterministic text: object keys in ordinal order at every level.</summary>
	public static string Canonical(JsonNode? node) => node switch
	{
		null => "null",
		JsonObject o => "{" + string.Join(",", o.OrderBy(p => p.Key, StringComparer.Ordinal).Select(p => JsonSerializer.Serialize(p.Key) + ":" + Canonical(p.Value))) + "}",
		JsonArray a => "[" + string.Join(",", a.Select(Canonical)) + "]",
		_ => node.ToJsonString(),
	};

	public static string Hash(string text) => Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(text))).ToLowerInvariant();
}

// ---- reg entities (EF Core, reg schema only) ----

public abstract class RegEntry
{
	public Guid Uuid { get; set; }
	public int Index { get; set; }
	public string Name { get; set; } = "";
	public string Label { get; set; } = "";
	public string Origin { get; set; } = "editor";
	public DateTime CreatedAt { get; set; }
	public DateTime UpdatedAt { get; set; }
}

public sealed class RegTable : RegEntry
{
	public string Schema { get; set; } = "";
	public string Columns { get; set; } = "[]";
	public string AppMetadata { get; set; } = "{}";
}

public sealed class RegDto : RegEntry
{
	public Guid MainTable { get; set; }
	public string Relations { get; set; } = "[]";
	public string SearchSurface { get; set; } = "[]";
	public bool CalendarTodoRendering { get; set; }
}

public sealed class RegEnum : RegEntry
{
	public string Values { get; set; } = "[]";
	public string[] GroupTags { get; set; } = [];
}

public sealed class RegAggregate : RegEntry
{
	public string Spec { get; set; } = "{}";
}

public sealed class DeployState
{
	public Guid Uuid { get; set; }
	public string Status { get; set; } = "running";
	public string Definition { get; set; } = "{}";
	public string DefinitionHash { get; set; } = "";
	public string Summary { get; set; } = "{}";
	public DateTime StartedAt { get; set; }
	public DateTime? FinishedAt { get; set; }
}

public sealed class RegistryHistory
{
	public Guid Uuid { get; set; }
	public string Registry { get; set; } = "";
	public Guid EntityUuid { get; set; }
	public string Action { get; set; } = "";
	public string? Before { get; set; }
	public string? After { get; set; }
	public string Actor { get; set; } = "";
	public Guid? User { get; set; }
	public Guid? Deploy { get; set; }
	public DateTime CreatedAt { get; set; }
}

public sealed class RegContext(DbContextOptions<RegContext> options) : DbContext(options)
{
	public DbSet<RegTable> Tables => Set<RegTable>();
	public DbSet<RegDto> Dtos => Set<RegDto>();
	public DbSet<RegEnum> Enums => Set<RegEnum>();
	public DbSet<RegAggregate> Aggregates => Set<RegAggregate>();
	public DbSet<DeployState> Deploys => Set<DeployState>();
	public DbSet<RegistryHistory> History => Set<RegistryHistory>();

	/// <summary>A context on an open connection, enlisted in its transaction when one is given.</summary>
	public static RegContext On(NpgsqlConnection connection, NpgsqlTransaction? transaction = null)
	{
		var context = new RegContext(new DbContextOptionsBuilder<RegContext>().UseNpgsql(connection, o => o.MigrationsHistoryTable("__EFMigrationsHistory", "public")).Options);
		if (transaction is not null)
		{
			context.Database.UseTransaction(transaction);
		}
		return context;
	}

	protected override void OnModelCreating(ModelBuilder model)
	{
		model.HasDefaultSchema("reg");
		Entry<RegTable>("table_registry", ("columns", nameof(RegTable.Columns)), ("app_metadata", nameof(RegTable.AppMetadata)));
		Entry<RegDto>("dto_registry", ("relations", nameof(RegDto.Relations)), ("search_surface", nameof(RegDto.SearchSurface)));
		Entry<RegEnum>("enum_registry", ("values", nameof(RegEnum.Values)));
		Entry<RegAggregate>("aggregate_registry", ("spec", nameof(RegAggregate.Spec)));
		Entry<DeployState>("deploy_state", ("definition", nameof(DeployState.Definition)), ("summary", nameof(DeployState.Summary)));
		Entry<RegistryHistory>("registry_history", ("before", nameof(RegistryHistory.Before)), ("after", nameof(RegistryHistory.After)));

		void Entry<T>(string table, params (string Column, string Property)[] json) where T : class
		{
			var entity = model.Entity<T>();
			entity.ToTable(table).HasKey("Uuid");
			foreach (var property in entity.Metadata.GetProperties().ToList())
			{
				property.SetColumnName(JsonNamingPolicy.SnakeCaseLower.ConvertName(property.Name));
				property.ValueGenerated = Microsoft.EntityFrameworkCore.Metadata.ValueGenerated.Never;
			}
			foreach (var (_, property) in json)
			{
				entity.Property(property).HasColumnType("jsonb");
			}
		}
	}
}

// ---- resolved model ----

public sealed record Col(Guid Uuid, int Index, string Name, string Label, string Kind, bool NotNull, bool Unique, bool Writable, bool Searchable, Guid? Enum, string? ElementKind);
public sealed record EnumValue(string Value, string Label);
public sealed record ColumnRef(Guid? ColumnUuid = null, bool? RowIdentity = null);
public sealed record Join(Guid JoinTable, ColumnRef MainColumn, ColumnRef JoinColumn, string RelationType);
public sealed record SurfaceRef(Guid TableId, Guid ColumnUuid);

public sealed class Tbl
{
	public required Guid Uuid { get; init; }
	public required int Index { get; init; }
	public required string Schema { get; init; }
	public required string Name { get; init; }
	public required string Label { get; init; }
	public required string Origin { get; init; }
	public required IReadOnlyList<Col> Columns { get; init; }
	public required JsonObject Meta { get; init; }

	public string Qualified => $"{TableDefinition.Quote(Schema)}.{TableDefinition.Quote(Name)}";
	public string Read => Meta["crud"]?["read"]?.GetValue<string>() ?? "none";
	public string Write => Meta["crud"]?["write"]?.GetValue<string>() ?? "none";
	public string Exposure(Col column) => Meta["columns"]?[column.Uuid.ToString()]?["exposure"]?.GetValue<string>() ?? "all";
	public Col? Role(string role) => Meta["roles"]?[role]?.GetValue<string>() is { } id && Guid.TryParse(id, out var uuid) ? Columns.FirstOrDefault(c => c.Uuid == uuid) : null;
	public Col? Named(string name) => Columns.FirstOrDefault(c => c.Name == name);
	public bool CanRead(CurrentUser user) => Read == "all" || Read == "admin" && user.IsAdmin;
	public bool CanWrite(CurrentUser user) => Write == "all" || Write == "admin" && user.IsAdmin;
	public IEnumerable<Col> Visible(CurrentUser user) => Columns.Where(c => IsVisible(c, user));
	public bool IsVisible(Col column, CurrentUser user) => Exposure(column) switch { "hidden" => false, "admin" => user.IsAdmin, _ => true };
	/// <summary>Logical deletion applies to a table that has the enum column current_status (§3.4).</summary>
	public Col? Status => Columns.FirstOrDefault(c => c.Name == "current_status" && c.Kind == "enum");

	public static Tbl From(RegTable t) => new()
	{
		Uuid = t.Uuid, Index = t.Index, Schema = t.Schema, Name = t.Name, Label = t.Label, Origin = t.Origin,
		Columns = Json.Parse<List<Col>>(t.Columns).OrderBy(c => c.Index).ToList(), Meta = JsonNode.Parse(t.AppMetadata)!.AsObject(),
	};
}

/// <summary>The Application Registry as read in one connection / transaction.</summary>
public sealed class RegistrySnapshot
{
	public required IReadOnlyList<Tbl> Tables { get; init; }
	public required IReadOnlyList<RegDto> Dtos { get; init; }
	public required IReadOnlyList<RegEnum> Enums { get; init; }
	public required IReadOnlyList<RegAggregate> Aggregates { get; init; }

	public static async Task<RegistrySnapshot> LoadAsync(NpgsqlConnection connection, NpgsqlTransaction? transaction = null)
	{
		await using var context = RegContext.On(connection, transaction);
		return new RegistrySnapshot
		{
			Tables = (await context.Tables.AsNoTracking().OrderBy(t => t.Index).ThenBy(t => t.Uuid).ToListAsync()).Select(Tbl.From).ToList(),
			Dtos = await context.Dtos.AsNoTracking().OrderBy(t => t.Index).ThenBy(t => t.Uuid).ToListAsync(),
			Enums = await context.Enums.AsNoTracking().OrderBy(t => t.Index).ThenBy(t => t.Uuid).ToListAsync(),
			Aggregates = await context.Aggregates.AsNoTracking().OrderBy(t => t.Index).ThenBy(t => t.Uuid).ToListAsync(),
		};
	}

	public Tbl? Find(Guid uuid) => Tables.FirstOrDefault(t => t.Uuid == uuid);

	/// <summary>An Application table resolved by its Editor Registry UUID (logical names -> current physical names).</summary>
	public AppTable App(string logical) => AppTable.Resolve(this, logical) ?? throw new InvalidOperationException($"Application table '{logical}' is not registered.");

	public IReadOnlyList<string>? EnumValues(Col column) => column.Enum is { } id
		? Enums.FirstOrDefault(e => e.Uuid == id) is { } entry ? Json.Parse<List<EnumValue>>(entry.Values).Select(v => v.Value).ToList() : []
		: null;

	/// <summary>The generated TableDefinition, so that the Core request validation rules are applied unchanged (§7.5).</summary>
	public TableDefinition Definition(Tbl table, IEnumerable<Col> columns) => new(table.Uuid.ToString(), table.Schema, table.Name,
		columns.Select(c => new ColumnDefinition(c.Uuid.ToString(), c.Name, c.Kind, c.NotNull, c.Searchable, EnumValues(c), c.ElementKind, c.Unique)).ToList());
}

public sealed class AppTable
{
	public required Tbl Table { get; init; }
	public required IReadOnlyDictionary<string, Col> Columns { get; init; }
	public string this[string logical] => TableDefinition.Quote(Columns[logical].Name);
	public override string ToString() => Table.Qualified;

	public static AppTable? Resolve(RegistrySnapshot registry, string logical)
	{
		var (id, ids) = RegistryIds.Tables[logical];
		if (registry.Find(id) is not { } table)
		{
			return null;
		}
		var columns = new Dictionary<string, Col>();
		foreach (var (name, uuid) in ids)
		{
			if (table.Columns.FirstOrDefault(c => c.Uuid == uuid) is { } column)
			{
				columns[name] = column;
			}
		}
		return new AppTable { Table = table, Columns = columns };
	}
}
