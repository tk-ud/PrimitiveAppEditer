/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, C# implementation of Noise (function.primitive-library-csharp)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Math Primitive, 17. Primitive Library)
 *  .NET standard library only; Library-specific namespace PrimitiveAppEditor.PrimitiveLibrary.
 *--------------------------------------------------------------------------------------------*/

using System;
using System.Text.Json.Nodes;

namespace PrimitiveAppEditor.PrimitiveLibrary
{
	/// <summary>
	/// Noise: deterministic 1D value noise; the same seed / x returns the same value in Runtime and Build.
	/// Noise(seed), Evaluate(x, amplitude, frequency) -> double.
	///   s = frequency * x; i0 = floor(s), i1 = i0 + 1, t = s - i0
	///   r(i) = hash(i, seed) / 4294967295 * 2 - 1
	///   u = t * t * (3 - 2 * t)
	///   y = amplitude * (r(i0) + (r(i1) - r(i0)) * u)
	/// seed: integer, -2^31 &lt;= seed &lt; 2^31; |frequency * x| &gt;= 2^31 - 1 fails Evaluate.
	/// </summary>
	public sealed class Noise
	{
		public const double SeedMin = -2147483648.0;
		public const double SeedMaxExclusive = 2147483648.0;
		public const double LatticeLimit = 2147483647.0;

		private readonly int _seed;

		public Noise(double seed)
		{
			if (!double.IsFinite(seed) || Math.Floor(seed) != seed || seed < SeedMin || seed >= SeedMaxExclusive)
			{
				throw PrimitiveSupport.Fail($"noise: seed {seed} must be an integer with -2^31 <= seed < 2^31");
			}
			_seed = (int)seed;
		}

		/// <summary>
		/// Noise hash (32bit unsigned, multiplication wraps at 2^32; i / seed as 32bit two's complement):
		///   h = (i * 374761393 + seed * 668265263) mod 2^32
		///   h = ((h xor (h >>> 13)) * 1274126177) mod 2^32
		///   h = h xor (h >>> 16)
		/// </summary>
		public static uint Hash(int i, int seed)
		{
			unchecked
			{
				var h = (uint)i * 374761393u + (uint)seed * 668265263u;
				h = (h ^ (h >> 13)) * 1274126177u;
				return h ^ (h >> 16);
			}
		}

		public double Evaluate(double x, double amplitude, double frequency)
		{
			var s = frequency * x;
			if (!(Math.Abs(s) < LatticeLimit))
			{
				throw PrimitiveSupport.Fail($"noise: |frequency * x| = {Math.Abs(s)} must be less than 2^31 - 1");
			}
			var i0 = Math.Floor(s);
			var i1 = i0 + 1;
			var t = s - i0;
			var r0 = Hash((int)i0, _seed) / 4294967295.0 * 2 - 1;
			var r1 = Hash((int)i1, _seed) / 4294967295.0 * 2 - 1;
			var u = t * t * (3 - 2 * t);
			return PrimitiveSupport.RequireFiniteResult(amplitude * (r0 + (r1 - r0) * u), "noise");
		}

		/// <summary>Evaluates with Registry-shaped arguments; an absent seed / parameter takes the Code Primitive default.</summary>
		public static JsonNode? EvaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds)
		{
			var noise = new Noise(PrimitiveSupport.DoubleOrDefault(args, "seed", 0, "noise: seed"));
			return JsonValue.Create(noise.Evaluate(
				PrimitiveSupport.RequireFiniteDouble(args.Get("x"), "noise: x"),
				PrimitiveSupport.DoubleOrDefault(args, "amplitude", 1, "noise: amplitude"),
				PrimitiveSupport.DoubleOrDefault(args, "frequency", 1, "noise: frequency")));
		}
	}
}
