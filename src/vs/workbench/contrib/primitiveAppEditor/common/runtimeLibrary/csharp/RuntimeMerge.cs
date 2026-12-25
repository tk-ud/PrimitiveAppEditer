/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime Library, C#: Target Merge (runtime.library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (21. Target Merge, 21. Merge Dispatch, 22. Runtime Contract)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.RuntimeLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;
using PrimitiveAppEditor.PrimitiveLibrary;

namespace PrimitiveAppEditor.RuntimeLibrary
{
	/// <summary>One output written to a Target: its binding's merge policy and value.</summary>
	public sealed record RuntimeMergeOutput(string Merge, JsonNode? Value);

	/// <summary>
	/// Merge Policy = Binding (target.merge.kind), Merge Semantics = Type Dispatcher (value kind).
	///   overwrite: the output replaces the running value (Execution Plan order)
	///   overlay:   Base State + Output A + Output B -> Normalize -> Type Merge -> Final State
	/// Merge Dispatch: double / vector -> additive, quaternion -> compose, bool / text -> overwrite, json -> overwrite only.
	/// Every failure here is a frame reject; it is not attributed to a binding (the Target, not one binding, fails).
	/// </summary>
	public static class RuntimeMerge
	{
		public static readonly IReadOnlyList<string> ValueKinds = new[] { "double", "vector", "quaternion", "bool", "text", "json" };

		public static bool IsValueKind(string kind) => ValueKinds.Contains(kind);

		private static double[] Numbers(JsonNode? value) => ((JsonArray)value!).Select(item => item!.GetValue<double>()).ToArray();

		private static JsonArray Vector(IEnumerable<double> components) => new JsonArray(components.Select(component => (JsonNode?)JsonValue.Create(component)).ToArray());

		/// <summary>Normalize: validates the (present) value against its kind; a quaternion is normalized to unit length.</summary>
		public static JsonNode? NormalizeValue(string kind, bool present, JsonNode? value, string where)
		{
			switch (kind)
			{
				case "double":
					if (!present || !RuntimeSupport.IsFiniteNumber(value))
					{
						throw RuntimeSupport.FrameReject($"{where}: double must be a finite number");
					}
					return JsonValue.Create(RuntimeSupport.NumberOf(value));
				case "vector":
					if (!present || !RuntimeSupport.IsFiniteNumberArray(value) || ((JsonArray)value!).Count == 0)
					{
						throw RuntimeSupport.FrameReject($"{where}: vector must be a non-empty array of finite numbers");
					}
					return Vector(Numbers(value));
				case "quaternion":
					{
						if (!present || !RuntimeSupport.IsFiniteNumberArray(value) || ((JsonArray)value!).Count != 4)
						{
							throw RuntimeSupport.FrameReject($"{where}: quaternion must be [x, y, z, w] of finite numbers");
						}
						var components = Numbers(value);
						var length = PrimitiveSupport.Hypot(components);
						if (length == 0)
						{
							throw RuntimeSupport.FrameReject($"{where}: quaternion must not be zero");
						}
						return Vector(components.Select(component => component / length));
					}
				case "bool":
					if (!present || !RuntimeSupport.IsBool(value))
					{
						throw RuntimeSupport.FrameReject($"{where}: bool must be a boolean");
					}
					return RuntimeSupport.Detach(value);
				case "text":
					if (!present || !RuntimeSupport.IsText(value))
					{
						throw RuntimeSupport.FrameReject($"{where}: text must be a string");
					}
					return RuntimeSupport.Detach(value);
				default:
					if (!present || !RuntimeSupport.IsJsonValue(value))
					{
						throw RuntimeSupport.FrameReject($"{where}: json must be a JSON value");
					}
					return RuntimeSupport.Detach(value);
			}
		}

		/// <summary>Hamilton product <c>a * b</c> of two [x, y, z, w] quaternions.</summary>
		private static double[] ComposeQuaternion(double[] a, double[] b)
		{
			double ax = a[0], ay = a[1], az = a[2], aw = a[3];
			double bx = b[0], by = b[1], bz = b[2], bw = b[3];
			return new[]
			{
				aw * bx + ax * bw + ay * bz - az * by,
				aw * by - ax * bz + ay * bw + az * bx,
				aw * bz + ax * by - ay * bx + az * bw,
				aw * bw - ax * bx - ay * by - az * bz,
			};
		}

		private static JsonNode? OverlayValue(string kind, JsonNode? state, JsonNode? overlay, string where)
		{
			switch (kind)
			{
				case "double":
					return JsonValue.Create(RuntimeSupport.NumberOf(state) + RuntimeSupport.NumberOf(overlay));
				case "vector":
					{
						var baseVector = Numbers(state);
						var add = Numbers(overlay);
						if (baseVector.Length != add.Length)
						{
							throw RuntimeSupport.FrameReject($"{where}: vector length {add.Length} does not match {baseVector.Length}");
						}
						return Vector(baseVector.Select((component, i) => component + add[i]));
					}
				case "quaternion":
					return Vector(ComposeQuaternion(Numbers(state), Numbers(overlay)));
				default:
					return overlay;
			}
		}

		/// <summary>
		/// Merges the outputs written to one Target, in Execution Plan order, starting at the Base State: each output applies
		/// its own binding's policy. A json Target accepts overwrite only; a non-finite result (additive overflow) is rejected.
		/// A null or absent Base State is accepted when the first output is overwrite, and stays null without outputs; a first
		/// overlay rejects it. Null is never replaced by a default.
		/// </summary>
		public static JsonNode? MergeTarget(string kind, bool basePresent, JsonNode? baseValue, IReadOnlyList<RuntimeMergeOutput> outputs, string where)
		{
			var baseUnused = (!basePresent || baseValue is null) && (outputs.Count == 0 || outputs[0].Merge == "overwrite");
			var state = baseUnused ? null : NormalizeValue(kind, basePresent, baseValue, $"{where} base");
			for (var i = 0; i < outputs.Count; i++)
			{
				var output = outputs[i];
				if (kind == "json" && output.Merge == "overlay")
				{
					throw RuntimeSupport.FrameReject($"{where} output[{i}]: a json Target accepts merge.kind overwrite only");
				}
				var value = NormalizeValue(kind, true, output.Value, $"{where} output[{i}]");
				state = output.Merge == "overwrite" ? value : OverlayValue(kind, state, value, $"{where} output[{i}]");
				// The result is validated (a non-finite sum rejects); the running value itself is kept as computed.
				NormalizeValue(kind, true, state, $"{where} output[{i}] result");
			}
			return state;
		}
	}
}
