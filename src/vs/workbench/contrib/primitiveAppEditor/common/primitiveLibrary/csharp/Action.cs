/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Action (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Input Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>
	/// Action: current = Key normalization(value); pressed = current and not previous, released = not current and
	/// previous, held = current. Action(phase), Evaluate(value, previous) -> bool; previous is the previous frame's pressed
	/// state (source: state). A phase outside the enumeration or a non-bool previous fails Evaluate.
	/// (Referenced as PrimitiveAppEditor.PrimitiveLibrary.Action where System.Action is also in scope.)
	/// </summary>
	public sealed class Action
	{
		public static readonly string[] Phases = { "pressed", "released", "held" };

		private readonly string _phase;

		public Action(string phase)
		{
			if (phase is null || !PrimitiveSupport.IsOneOf(Phases, phase))
			{
				throw PrimitiveSupport.Fail($"action: phase '{phase}' must be one of {string.Join(" | ", Phases)}");
			}
			_phase = phase;
		}

		public bool Evaluate(JsonNode? value, JsonNode? previous)
		{
			var current = PrimitiveSupport.NormalizeKeyInput(value, "action: value");
			var before = PrimitiveSupport.RequireBool(previous, "action: previous");
			switch (_phase)
			{
				case "pressed": return current && !before;
				case "released": return !current && before;
				default: return current;
			}
		}

		/// <summary>Evaluates with Registry-shaped arguments; an absent phase takes the Code Primitive default.</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			var action = new Action(PrimitiveSupport.RequireEnumerated(args, "phase", "pressed", Phases, "action"));
			if (!args.Has("value"))
			{
				throw PrimitiveSupport.Fail("action: value is absent");
			}
			return JsonValue.Create(action.Evaluate(args.Get("value"), args.Get("previous")));
		}
	}
}
