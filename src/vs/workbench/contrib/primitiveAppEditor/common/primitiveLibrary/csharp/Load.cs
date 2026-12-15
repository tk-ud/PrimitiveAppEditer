/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Load (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Persistence Primitive, 22. Persistence Request, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>
	/// Load: Load(), Evaluate(key) -> json, where the json is the Runtime Host's registry.current.data of key reflected in
	/// the next frame. The Library only issues the Persistence Request { operation: load, key } and never touches Storage.
	/// </summary>
	public sealed class Load
	{
		public PrimitivePersistenceRequest Evaluate(JsonNode? key)
		{
			return new PrimitivePersistenceRequest(PrimitivePersistenceOperation.Load, PrimitiveSupport.NormalizePersistenceKey(key, "load"), null, false);
		}

		/// <summary>Evaluates with Registry-shaped arguments: the Persistence Request as JSON (an absent key fails Evaluate).</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			return new Load().Evaluate(args.Get("key")).ToJson();
		}
	}
}
