/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Host Conformance Vectors and the Application Definitions of the runners (library.host-aspnetcore-csharp)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (4. Host Conformance Vectors)
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json.Nodes;
using PrimitiveAppEditor.StorageConformance;
using Xunit;

namespace PrimitiveAppEditor.HostConformance
{
	/// <summary>Shared by the runners of every C# Host. No runner changes or skips a case.</summary>
	public static class HostVectors
	{
		public const string Frame = "/api/runtime/frame";
		public const string State = "/api/runtime/state";
		public const string Persistence = "/api/runtime/persistence";

		public const string SaveBinding = "00000000-0000-4000-8000-d00000000051";
		public const string LoadSlot1 = "00000000-0000-4000-8000-d00000000052";
		public const string LoadSlot2 = "00000000-0000-4000-8000-d00000000053";
		public const string Saved = "00000000-0000-4000-8000-c00000000001";
		public const string Loaded = "00000000-0000-4000-8000-c00000000002";
		public const string Missing = "00000000-0000-4000-8000-c00000000003";
		public const string Amount = "00000000-0000-4000-8000-c00000000004";

		// #region Vectors

		public static JsonObject Read(string path) => JsonNode.Parse(File.ReadAllText(Path.Combine(HostUnderTest.ContribDirectory, path)))!.AsObject();

		public static IEnumerable<(string File, JsonObject Case)> CasesOf(string directory)
			=> Directory.GetFiles(Path.Combine(HostUnderTest.ContribDirectory, directory), "*.json").OrderBy(path => path, StringComparer.Ordinal)
				.SelectMany(path => Read(path)["cases"]!.AsArray().Select(entry => ($"{directory}/{Path.GetFileName(path)}", entry!.AsObject())));

		public static IEnumerable<object[]> Names(string directory) => CasesOf(directory).Select(entry => new object[] { entry.File, Text(entry.Case, "name") });

		public static JsonObject Case(string file, string name) => Read(file)["cases"]!.AsArray().Select(entry => entry!.AsObject()).Single(entry => Text(entry, "name") == name);

		public static string Text(JsonNode node, string member) => node[member]!.GetValue<string>();

		public static JsonArray List(IEnumerable<JsonNode?> items) => new JsonArray(items.Select(item => item?.DeepClone()).ToArray());

		public static void AssertJson(string expected, JsonNode? actual) => AssertJson(JsonNode.Parse(expected), actual, "value");

		public static void AssertJson(JsonNode? expected, JsonNode? actual, string where)
			=> Assert.True(StorageVectors.JsonEquals(actual, expected), $"{where}\n  actual:   {actual?.ToJsonString() ?? "null"}\n  expected: {expected?.ToJsonString() ?? "null"}");

		// #endregion

		// #region Application Definition

		/// <summary>application.definition.json as the Build writes it: the row identity column has no uuid.</summary>
		public static JsonObject Definition(JsonArray tables, JsonArray functions, JsonArray bindings, params string[] contexts)
		{
			var declared = bindings.DeepClone().AsArray();
			foreach (var binding in declared)
			{
				binding!["execution"]!["contexts"] = List(contexts.Select(context => (JsonNode?)context));
			}
			return new JsonObject
			{
				["tables"] = List(tables.Select(table => (JsonNode?)new JsonObject
				{
					["uuid"] = Text(table!, "uuid"),
					["schema"] = "items",
					["name"] = Text(table!, "name"),
					["columns"] = List(table!["columns"]!.AsArray().Prepend(new JsonObject { ["uuid"] = null, ["name"] = "uuid", ["kind"] = "uuid" })),
				})),
				["functions"] = functions.DeepClone(),
				["bindings"] = new JsonObject { ["functions"] = declared, ["dependencies"] = new JsonArray(), ["renderers"] = new JsonArray() },
			};
		}

		/// <summary>The Definition and Storage of runtimeLibrary/vectors/persistence.json: Save slot1 on input; Load slot1, Load slot2 and Set on event.</summary>
		public static (JsonObject Definition, JsonObject Initial) RuntimeApplication(params string[] contexts)
		{
			var entry = Read("runtimeLibrary/vectors/persistence.json")["cases"]![0]!;
			var tables = entry["definition"]!["tables"]!.DeepClone().AsArray();
			foreach (var table in tables)
			{
				table!["rows"] = List(entry["initial_state"]!["entities"]!.AsArray().Where(entity => Text(entity!, "table_uuid") == Text(table, "uuid"))
					.Select(entity => (JsonNode?)new JsonObject { ["uuid"] = Text(entity!, "row_uuid"), ["values"] = entity!["properties"]!.DeepClone() }));
			}
			return (Definition(tables, entry["definition"]!["functions"]!.AsArray(), entry["definition"]!["bindings"]!.AsArray(), contexts),
				new JsonObject { ["savedata"] = new JsonArray(), ["current"] = new JsonArray(), ["tables"] = tables.DeepClone() });
		}

		/// <summary>A Definition whose frontend Save / Load Bindings are those the Requests of one vector batch name.</summary>
		public static JsonObject FrontendDefinition(JsonArray requests)
		{
			var (definition, _) = RuntimeApplication("frontend");
			var templates = definition["bindings"]!["functions"]!.AsArray();
			var bindings = requests.GroupBy(request => Text(request!, "binding_uuid")).Select(group =>
			{
				var named = Assert.Single(group.Select(request => (Operation: Text(request!, "operation"), Key: Text(request!, "key"))).Distinct());
				var binding = templates.Single(candidate => Text(candidate!, "uuid") == (named.Operation == "save" ? SaveBinding : LoadSlot1))!.DeepClone();
				binding["uuid"] = group.Key;
				binding["parameters"]!["key"]!["value"] = named.Key;
				return binding;
			}).ToArray();
			definition["bindings"]!["functions"] = List(bindings);
			return definition;
		}

		// #endregion

		/// <summary>The state with every identity that is not an initial one written as new.</summary>
		public static string Normalize(StorageState state, JsonObject initial)
		{
			var kept = initial["savedata"]!.AsArray().Concat(initial["current"]!.AsArray()).Select(item => Guid.Parse(Text(item!, "uuid"))).ToHashSet();
			string Identity(Guid uuid) => kept.Contains(uuid) ? uuid.ToString() : "new";
			return string.Join("\n", state.SaveEvents.Keys.Select(Identity).Concat(state.Current.Select(row => $"{row.Key} {Identity(row.Uuid)} {Identity(row.SaveId)} {Canonical(row.Data)}")).OrderBy(line => line, StringComparer.Ordinal));
		}

		public static string Canonical(JsonNode? node) => node switch
		{
			null => "null",
			JsonObject members => "{" + string.Join(",", members.OrderBy(member => member.Key, StringComparer.Ordinal).Select(member => $"{member.Key}:{Canonical(member.Value)}")) + "}",
			JsonArray items => "[" + string.Join(",", items.Select(Canonical)) + "]",
			_ => node.ToJsonString(),
		};
	}
}
