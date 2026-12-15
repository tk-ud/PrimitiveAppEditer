/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Trigger (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Event Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>Trigger: output = (number of events &gt; 0). Trigger(), Evaluate(events) -> bool; events that are not an array fail Evaluate.</summary>
	public sealed class Trigger
	{
		public bool Evaluate(JsonNode? events)
		{
			if (events is not JsonArray array)
			{
				throw PrimitiveSupport.Fail("trigger: events must be an array");
			}
			if (!PrimitiveSupport.IsJsonValue(array))
			{
				throw PrimitiveSupport.Fail("trigger: events must be a JSON value");
			}
			return array.Count > 0;
		}

		/// <summary>Evaluates with Registry-shaped arguments.</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			return JsonValue.Create(new Trigger().Evaluate(args.Get("events")));
		}
	}
}
