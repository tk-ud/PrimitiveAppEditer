/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - DynamoDB Storage Library, C#: canonical JSON text (library.storage-dynamodb-csharp)
 *  Specification SSOT: docs/primitive-app-editor/AWS Lambda DynamoDB Library.md (5.2 type mapping)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.Storage.DynamoDb
{
	/// <summary>
	/// JSON values as canonical JSON text: members in UTF-16 code unit order, numbers as the shortest text that reads back as the
	/// same binary64, no white space, minimal escapes. A value that would change on the way is refused.
	/// </summary>
	public static class DynamoDbJson
	{
		/// <summary>The depth System.Text.Json writes by default; its reading default (64) would refuse data that was saved.</summary>
		private const int MaxDepth = 1000;

		private static readonly JsonDocumentOptions Options = new JsonDocumentOptions { MaxDepth = MaxDepth };

		/// <summary>The canonical text of <paramref name="value"/>; an Application uses it to write the rows table.</summary>
		public static string Write(JsonNode? value)
		{
			try
			{
				RefuseUnpairedSurrogates(value);
				// The text is read again because a node can hold any .NET number type.
				using var document = JsonDocument.Parse(value?.ToJsonString() ?? "null", Options);
				var text = new StringBuilder();
				Append(text, document.RootElement);
				return text.ToString();
			}
			catch (Exception error) when (error is ArgumentException or InvalidOperationException or JsonException or NotSupportedException)
			{
				// NaN, Infinity, an unpaired surrogate, a repeated member or a depth over the limit.
				throw new DynamoDbStorageException("the data is not a JSON value that can be stored");
			}
		}

		public static JsonNode? Read(string text)
		{
			try
			{
				var value = JsonNode.Parse(text, documentOptions: Options);
				// Nodes are created on access: a repeated member must fail here, not in the Host.
				RefuseUnpairedSurrogates(value);
				return value;
			}
			catch (Exception error) when (error is ArgumentException or InvalidOperationException or JsonException)
			{
				throw new DynamoDbStorageException("a stored value is not JSON text");
			}
		}

		private static void Append(StringBuilder text, JsonElement value)
		{
			switch (value.ValueKind)
			{
				case JsonValueKind.Object:
					text.Append('{');
					var first = true;
					foreach (var member in value.EnumerateObject().OrderBy(member => member.Name, StringComparer.Ordinal))
					{
						if (!first)
						{
							text.Append(',');
						}
						first = false;
						Append(text, member.Name);
						text.Append(':');
						Append(text, member.Value);
					}
					text.Append('}');
					break;
				case JsonValueKind.Array:
					text.Append('[');
					for (var index = 0; index < value.GetArrayLength(); index++)
					{
						if (index > 0)
						{
							text.Append(',');
						}
						Append(text, value[index]);
					}
					text.Append(']');
					break;
				case JsonValueKind.String:
					Append(text, value.GetString()!);
					break;
				case JsonValueKind.Number:
					var number = value.GetDouble();
					if (!double.IsFinite(number))
					{
						throw new ArgumentException("a number outside binary64");
					}
					text.Append(number.ToString("R", CultureInfo.InvariantCulture));
					break;
				default:
					text.Append(value.GetRawText());
					break;
			}
		}

		private static void Append(StringBuilder text, string value)
		{
			text.Append('"');
			foreach (var unit in value)
			{
				switch (unit)
				{
					case '"': text.Append("\\\""); break;
					case '\\': text.Append("\\\\"); break;
					case '\b': text.Append("\\b"); break;
					case '\f': text.Append("\\f"); break;
					case '\n': text.Append("\\n"); break;
					case '\r': text.Append("\\r"); break;
					case '\t': text.Append("\\t"); break;
					case < ' ': text.Append("\\u").Append(((int)unit).ToString("x4", CultureInfo.InvariantCulture)); break;
					default: text.Append(unit); break;
				}
			}
			text.Append('"');
		}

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
