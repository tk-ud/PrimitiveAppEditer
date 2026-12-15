/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime Library, C#: Code Primitive contracts (runtime.library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (15. Function Definition Contract, 15. Registry Conformance,
 *  17. Primitive Library: contract.ts is the language-independent Function Definition Contract data)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.RuntimeLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.RuntimeLibrary
{
	/// <summary>
	/// The Function Definition Contract of the Core Primitive executors as the C# Runtime reads it (Registry Conformance and
	/// Code Primitive defaults at Load). The data is <see cref="RuntimePrimitiveContractData.Json"/>, generated from
	/// primitiveLibrary/contract.ts; the drift check fails when the two differ.
	/// </summary>
	public static class RuntimePrimitiveContracts
	{
		private static readonly Lazy<IReadOnlyDictionary<string, RuntimePrimitiveContract>> Table = new Lazy<IReadOnlyDictionary<string, RuntimePrimitiveContract>>(Parse);

		/// <summary>Every executor with a contract, in contract order.</summary>
		public static IReadOnlyList<string> Executors => Table.Value.Keys.ToArray();

		public static bool TryGet(string executor, out RuntimePrimitiveContract contract) => Table.Value.TryGetValue(executor, out contract!);

		private static IReadOnlyList<RuntimeArgumentDefinition> Values(JsonNode? list)
			=> ((JsonArray)list!).Select(item =>
			{
				var value = (JsonObject)item!;
				var hasDefault = value.TryGetPropertyValue("default", out var defaultValue);
				return new RuntimeArgumentDefinition(value["name"]!.GetValue<string>(), value["kind"]!.GetValue<string>(), hasDefault, defaultValue?.DeepClone());
			}).ToArray();

		private static IReadOnlyDictionary<string, RuntimePrimitiveContract> Parse()
		{
			var table = new Dictionary<string, RuntimePrimitiveContract>(StringComparer.Ordinal);
			foreach (var item in JsonNode.Parse(RuntimePrimitiveContractData.Json)!.AsArray())
			{
				var contract = (JsonObject)item!;
				var variables = new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal);
				if (contract.TryGetPropertyValue("kindVariables", out var kindVariables) && kindVariables is JsonObject variableObject)
				{
					foreach (var variable in variableObject)
					{
						variables[variable.Key] = variable.Value!.AsArray().Select(kind => kind!.GetValue<string>()).ToArray();
					}
				}
				var executor = contract["executor"]!.GetValue<string>();
				table[executor] = new RuntimePrimitiveContract(
					executor,
					Values(contract["input"]),
					Values(contract["constructor"]),
					Values(contract["parameters"]),
					contract["output"]!["kind"]!.GetValue<string>(),
					variables);
			}
			return table;
		}
	}
}
