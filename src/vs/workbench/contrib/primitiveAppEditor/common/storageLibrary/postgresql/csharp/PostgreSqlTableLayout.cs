/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - PostgreSQL Storage Library, C#: Application Table placement (library.storage-postgresql-csharp)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (5.1 state.initial_read: the placement follows the Build
 *  Projection, 9. the inputs are application.definition.json and the Storage)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;

namespace PrimitiveAppEditor.Storage.PostgreSql
{
	/// <summary>
	/// Machine Identity -> PostgreSQL table and column, read from the <c>tables</c> of <c>application.definition.json</c>. It is the only
	/// source of identifiers in state.initial_read.
	/// </summary>
	public sealed class PostgreSqlTableLayout
	{
		public const string DefinitionFile = "application.definition.json";

		/// <summary>The column that holds the row uuid of every Application Table.</summary>
		internal const string RowIdentity = "uuid";

		private readonly Dictionary<string, PostgreSqlTable> _tables;

		private PostgreSqlTableLayout(Dictionary<string, PostgreSqlTable> tables) => _tables = tables;

		/// <summary>The layout of the Application Definition at <paramref name="path"/>.</summary>
		public static PostgreSqlTableLayout Load(string path)
		{
			string text;
			try
			{
				text = File.ReadAllText(path);
			}
			catch (Exception error) when (error is IOException or UnauthorizedAccessException)
			{
				throw new PostgreSqlStorageException($"{DefinitionFile} cannot be read");
			}
			return Parse(text);
		}

		/// <summary>The layout of an Application Definition document.</summary>
		public static PostgreSqlTableLayout Parse(string definition)
		{
			try
			{
				using var document = JsonDocument.Parse(definition);
				return new PostgreSqlTableLayout(document.RootElement.GetProperty("tables").EnumerateArray().ToDictionary(
					table => Text(table, "uuid"),
					table => new PostgreSqlTable(
						Quote(Text(table, "schema")) + "." + Quote(Text(table, "name")),
						// The row identity column may have no Machine Identity; it is then not addressable.
						table.GetProperty("columns").EnumerateArray().Where(column => column.GetProperty("uuid").ValueKind != JsonValueKind.Null).ToDictionary(
							column => Text(column, "uuid"),
							column => new PostgreSqlColumn(Text(column, "name"), Text(column, "kind"), column.TryGetProperty("elementKind", out var element) ? element.GetString() : null),
							StringComparer.OrdinalIgnoreCase)),
					StringComparer.OrdinalIgnoreCase));
			}
			catch (Exception error) when (error is JsonException or KeyNotFoundException or InvalidOperationException or ArgumentException)
			{
				throw new PostgreSqlStorageException($"{DefinitionFile} has no valid tables");
			}
		}

		internal PostgreSqlTable? Find(string table) => _tables.GetValueOrDefault(table);

		internal static string Quote(string identifier) => "\"" + identifier.Replace("\"", "\"\"") + "\"";

		private static string Text(JsonElement element, string member) => element.GetProperty(member).GetString() ?? throw new InvalidOperationException(member);
	}

	internal sealed class PostgreSqlTable
	{
		private readonly Dictionary<string, PostgreSqlColumn> _columns;

		public PostgreSqlTable(string qualified, Dictionary<string, PostgreSqlColumn> columns)
		{
			Qualified = qualified;
			_columns = columns;
		}

		/// <summary>The quoted schema and table name.</summary>
		public string Qualified { get; }

		public PostgreSqlColumn? Find(string column) => _columns.GetValueOrDefault(column);
	}

	internal sealed record PostgreSqlColumn(string Name, string Kind, string? ElementKind);
}
