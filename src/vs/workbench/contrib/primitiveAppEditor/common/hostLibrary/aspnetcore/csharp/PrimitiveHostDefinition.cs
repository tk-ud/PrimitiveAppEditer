/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - ASP.NET Core Host Library, C#: Application Definition (library.host-aspnetcore-csharp)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (4. Host Contract: Load)
 *  Boundary: App Editer.md (31. Generated Function Runtime: Context Plan, 31. Persistence Host: Validation)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using PrimitiveAppEditor.RuntimeLibrary;

namespace PrimitiveAppEditor.HostLibrary
{
	/// <summary>
	/// What the Host reads from <c>application.definition.json</c> to decide its entries: which Contexts have a Binding, and their Save /
	/// Load Bindings. The Plan, its validation and its order are the Runtime Library's.
	/// </summary>
	public sealed class PrimitiveHostDefinition
	{
		public const string FileName = "application.definition.json";

		private readonly string _text;
		private readonly HashSet<string> _contexts = new HashSet<string>(StringComparer.Ordinal);
		private readonly Dictionary<string, Dictionary<string, (string Operation, string? Key)>> _persistence = new Dictionary<string, Dictionary<string, (string Operation, string? Key)>>(StringComparer.Ordinal);

		private PrimitiveHostDefinition(string text, JsonArray functions, JsonArray bindings)
		{
			_text = text;
			var operations = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
			foreach (var function in functions.OfType<JsonObject>())
			{
				if (Text(function["uuid"]) is { } uuid && Text(function["executor"]) is { } executor && RuntimeDefinition.PersistenceOperationOf(executor) is { } operation)
				{
					operations[uuid] = operation;
				}
			}
			foreach (var binding in bindings.OfType<JsonObject>())
			{
				var contexts = ((binding["execution"] as JsonObject)?["contexts"] as JsonArray ?? new JsonArray()).Select(Text).OfType<string>().ToArray();
				_contexts.UnionWith(contexts);
				if (Text(binding["uuid"]) is not { } uuid || Text((binding["function"] as JsonObject)?["uuid"]) is not { } function || !operations.TryGetValue(function, out var operation))
				{
					continue;
				}
				var key = (binding["parameters"] as JsonObject)?["key"] as JsonObject;
				foreach (var context in contexts)
				{
					if (!_persistence.TryGetValue(context, out var declared))
					{
						_persistence[context] = declared = new Dictionary<string, (string Operation, string? Key)>(StringComparer.OrdinalIgnoreCase);
					}
					declared[uuid] = (operation, key is not null && Text(key["source"]) == "constant" ? Text(key["value"]) : null);
				}
			}
		}

		/// <summary>A new copy of the whole document.</summary>
		public JsonObject Document() => JsonNode.Parse(_text)!.AsObject();

		/// <summary>True when a Binding runs in <paramref name="context"/>.</summary>
		public bool RunsIn(string context) => _contexts.Contains(context);

		/// <summary>The Save / Load Bindings of <paramref name="context"/>: binding uuid -> (operation, parameters.key constant).</summary>
		public IReadOnlyDictionary<string, (string Operation, string? Key)> PersistenceBindings(string context)
			=> _persistence.TryGetValue(context, out var declared) ? declared : new Dictionary<string, (string Operation, string? Key)>();

		public static PrimitiveHostDefinition Load(string path)
		{
			string text;
			try
			{
				text = File.ReadAllText(path);
			}
			catch (Exception error) when (error is IOException or UnauthorizedAccessException)
			{
				throw RuntimeSupport.LoadReject($"{FileName} cannot be read: {error.Message}");
			}
			return Parse(text);
		}

		public static PrimitiveHostDefinition Parse(string text)
		{
			try
			{
				// Without this check a broken document would look like an Application without Bindings and start without a Runtime.
				return JsonNode.Parse(text) is JsonObject root && root["functions"] is JsonArray functions && root["bindings"] is JsonObject sections && sections["functions"] is JsonArray bindings
					? new PrimitiveHostDefinition(text, functions, bindings)
					: throw RuntimeSupport.LoadReject($"{FileName} has no list functions or bindings.functions");
			}
			catch (Exception error) when (error is JsonException or ArgumentException)
			{
				// ArgumentException: an object with a duplicate member.
				throw RuntimeSupport.LoadReject($"{FileName} is not a valid JSON document: {error.Message}");
			}
		}

		private static string? Text(JsonNode? node) => RuntimeSupport.TextOrNull(node);
	}
}
