/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Noise (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Math Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Noise: deterministic 1D value noise; the same seed / x returns the same value in Runtime and Build.
/// Noise(seed), evaluate(x, amplitude, frequency) -> double.
///   s = frequency * x; i0 = floor(s), i1 = i0 + 1, t = s - i0
///   r(i) = hash(i, seed) / 4294967295 * 2 - 1
///   u = t * t * (3 - 2 * t)
///   y = amplitude * (r(i0) + (r(i1) - r(i0)) * u)
/// seed: integer, -2^31 <= seed < 2^31; |frequency * x| >= 2^31 - 1 fails Evaluate.
final class Noise {
	Noise(double seed) : _seed = _requireSeed(seed);

	static const double seedMin = -2147483648.0;
	static const double seedMaxExclusive = 2147483648.0;
	static const double latticeLimit = 2147483647.0;

	static const int _mask32 = 0xFFFFFFFF;

	final int _seed;

	static int _requireSeed(double seed) {
		if (!seed.isFinite || seed.floorToDouble() != seed || seed < seedMin || seed >= seedMaxExclusive) {
			throw PrimitiveSupport.fail('noise: seed $seed must be an integer with -2^31 <= seed < 2^31');
		}
		return seed.toInt();
	}

	/// Noise hash (32bit unsigned, multiplication wraps at 2^32; i / seed as 32bit two's complement):
	///   h = (i * 374761393 + seed * 668265263) mod 2^32
	///   h = ((h xor (h >>> 13)) * 1274126177) mod 2^32
	///   h = h xor (h >>> 16)
	/// Dart VM int is 64bit: every product of a 32bit operand and a 31bit constant stays below 2^63 before the mask.
	static int hash(int i, int seed) {
		var h = ((i & _mask32) * 374761393 + (seed & _mask32) * 668265263) & _mask32;
		h = ((h ^ (h >> 13)) * 1274126177) & _mask32;
		return h ^ (h >> 16);
	}

	double evaluate(double x, double amplitude, double frequency) {
		final s = frequency * x;
		if (!(s.abs() < latticeLimit)) {
			throw PrimitiveSupport.fail('noise: |frequency * x| = ${s.abs()} must be less than 2^31 - 1');
		}
		final i0 = s.floorToDouble();
		final i1 = i0 + 1;
		final t = s - i0;
		final r0 = hash(i0.toInt(), _seed) / 4294967295.0 * 2 - 1;
		final r1 = hash(i1.toInt(), _seed) / 4294967295.0 * 2 - 1;
		final u = t * t * (3 - 2 * t);
		return PrimitiveSupport.requireFiniteResult(amplitude * (r0 + (r1 - r0) * u), 'noise');
	}

	/// Evaluates with Registry-shaped arguments; an absent seed / parameter takes the Code Primitive default.
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		final noise = Noise(PrimitiveSupport.doubleOrDefault(args, 'seed', 0, 'noise: seed'));
		return noise.evaluate(
			PrimitiveSupport.requireFiniteDouble(args.get('x'), 'noise: x'),
			PrimitiveSupport.doubleOrDefault(args, 'amplitude', 1, 'noise: amplitude'),
			PrimitiveSupport.doubleOrDefault(args, 'frequency', 1, 'noise: frequency'),
		);
	}
}
