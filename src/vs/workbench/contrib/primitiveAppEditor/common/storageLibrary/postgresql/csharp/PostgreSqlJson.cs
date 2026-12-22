/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - PostgreSQL Storage Library, C#: JSON values (library.storage-postgresql-csharp)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (5.1 types: the value read is the value written)
 *  Boundary: App Editer.md (8. Date / Timestamp / Array, 31. PostgreSQL DDL: Kind -> PostgreSQL)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.Storage.PostgreSql
{
	/// <summary>JSON values to and from PostgreSQL. A value that would change on the way is refused.</summary>
	internal static class PostgreSqlJson
	{
		/// <summary>The depth System.Text.Json writes by default; its reading default (64) would refuse data that was saved.</summary>
		private const int MaxDepth = 1000;

		/// <summary>The jsonb text of <paramref name="data"/>.</summary>
		public static string Write(JsonNode? data)
		{
			if (data is null)
			{
				return "null";
			}
			try
			{
				RefuseUnpairedSurrogates(data);
				return data.ToJsonString();
			}
			catch (Exception error) when (error is ArgumentException or InvalidOperationException or JsonException or NotSupportedException)
			{
				// NaN, Infinity, an unpaired surrogate or a depth over the limit.
				throw new PostgreSqlStorageException("the data is not a JSON value that can be stored");
			}
		}

		public static JsonNode? Read(string text) => JsonNode.Parse(text, documentOptions: new JsonDocumentOptions { MaxDepth = MaxDepth });

		/// <summary>
		/// The JSON value of a column by its kind: json as the value itself, timestamp as UTC ISO 8601 (Z), date as yyyy-MM-dd, array
		/// element by element. The representation is that of the generated Table API.
		/// </summary>
		public static JsonNode? FromColumn(PostgreSqlColumn column, object value)
			=> column.Kind == "array" && value is Array items
				? new JsonArray(items.Cast<object>().Select(item => FromKind(column.ElementKind, item)).ToArray())
				: FromKind(column.Kind, value);

		private static JsonNode? FromKind(string? kind, object value) => (kind, value) switch
		{
			("json", string text) => Read(text),
			("timestamp", DateTime instant) => JsonValue.Create(instant.ToUniversalTime().ToString("yyyy'-'MM'-'dd'T'HH':'mm':'ss.FFFFFFF'Z'", CultureInfo.InvariantCulture)),
			("date", DateTime day) => JsonValue.Create(day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)),
			(_, double number) when !double.IsFinite(number) => throw new PostgreSqlStorageException("a stored number is not a JSON value"),
			_ => JsonSerializer.SerializeToNode(value),
		};

		/// <summary>The JSON writer would replace an unpaired surrogate with U+FFFD and so store another text.</summary>
		private static void RefuseUnpairedSurrogates(JsonNode? node)
		{
			switch (node)
			{
				case JsonObject members:
					foreach (var (name, member) in members)
					{
						Check(name);
						RefuseUnpairedSurrogates(member);
					}
					break;
				case JsonArray items:
					foreach (var item in items)
					{
						RefuseUnpairedSurrogates(item);
					}
					break;
				case JsonValue value when value.TryGetValue<string>(out var text):
					Check(text);
					break;
			}

			static void Check(string text)
			{
				for (var index = 0; index < text.Length; index++)
				{
					if (char.IsSurrogatePair(text, index))
					{
						index++;
					}
					else if (char.IsSurrogate(text[index]))
					{
						throw new ArgumentException("unpaired surrogate");
					}
				}
			}
		}
	}
}
