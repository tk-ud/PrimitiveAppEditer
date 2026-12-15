/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Gate (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Event Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>Gate: output = signal and open. Gate(), Evaluate(signal, open) -> bool.</summary>
	public sealed class Gate
	{
		public bool Evaluate(bool signal, bool open)
		{
			return signal && open;
		}

		/// <summary>Evaluates with Registry-shaped arguments; an absent open takes the Code Primitive default.</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			var signal = PrimitiveSupport.RequireBool(args.Get("signal"), "gate: signal");
			var open = !args.Has("open") || PrimitiveSupport.RequireBool(args.Get("open"), "gate: open");
			return JsonValue.Create(new Gate().Evaluate(signal, open));
		}
	}
}
