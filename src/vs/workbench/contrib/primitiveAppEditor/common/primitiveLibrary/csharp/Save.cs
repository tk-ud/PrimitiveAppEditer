/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Save (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Persistence Primitive, 22. Persistence Request, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>
	/// Save: Save(), Evaluate(data, key) -> bool, where the bool is the Runtime Host's Storage commit result reflected in
	/// the next frame. The Library only issues the Persistence Request { operation: save, key, data } and never touches
	/// Storage (22. Persistence Request).
	/// </summary>
	public sealed class Save
	{
		public PrimitivePersistenceRequest Evaluate(JsonNode? data, JsonNode? key)
		{
			var normalized = PrimitiveSupport.NormalizePersistenceKey(key, "save");
			return new PrimitivePersistenceRequest(PrimitivePersistenceOperation.Save, normalized, PrimitiveSupport.RequireJson(data, "save: data"), true);
		}

		/// <summary>Evaluates with Registry-shaped arguments: the Persistence Request as JSON (absent data / key fail Evaluate).</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			if (!args.Has("data"))
			{
				throw PrimitiveSupport.Fail("save: data must be a JSON value");
			}
			return new Save().Evaluate(args.Get("data"), args.Get("key")).ToJson();
		}
	}
}
