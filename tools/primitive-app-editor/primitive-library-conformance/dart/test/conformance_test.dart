/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library Conformance, dart runner (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Primitive Library Conformance)
 *
 *  Reads the same vectors/<executor>.json as every other runner and executes every case against the Dart Library without
 *  rewriting or skipping cases:
 *    numbers  = binary64; bit equality (==) except transcendental executors: |actual - expect| <= 1e-12 * max(1, |expect|)
 *    error    = { error: true } -> Evaluate fails (any PrimitiveEvaluateException); a non-finite result is never output
 *    JSON     = object key order has no meaning; outputs are detached from the inputs (no alias)
 *--------------------------------------------------------------------------------------------*/

import 'dart:convert';
import 'dart:io';

import 'package:test/test.dart';

import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/linear.dart' as linear_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/sin.dart' as sin_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/exp.dart' as exp_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/logistic.dart' as logistic_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/noise.dart' as noise_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/set.dart' as set_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/add.dart' as add_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/clamp.dart' as clamp_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/toggle.dart' as toggle_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/compare.dart' as compare_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/key.dart' as key_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/axis.dart' as axis_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/pointer.dart' as pointer_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/action.dart' as action_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/move.dart' as move_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/rotate.dart' as rotate_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/scale.dart' as scale_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/distance.dart' as distance_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/trigger.dart' as trigger_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/gate.dart' as gate_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/delay.dart' as delay_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/repeat.dart' as repeat_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/dialogue.dart' as dialogue_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/choice.dart' as choice_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/branch.dart' as branch_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/flag.dart' as flag_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/query.dart' as query_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/filter.dart' as filter_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/aggregate.dart' as aggregate_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/snapshot.dart' as snapshot_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/save.dart' as save_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/load.dart' as load_;
import '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/dart/support.dart';

/// The 32 Catalog executors (17. Catalog Scope) -> Dart implementation file (dart/<file>.dart), public symbol and the
/// Registry-shaped entry point.
final Map<String, ({String file, String symbol, PrimitiveEvaluate evaluate})> catalog = {
	'Linear': (file: 'linear', symbol: 'Linear', evaluate: linear_.Linear.evaluateArguments),
	'Sin': (file: 'sin', symbol: 'Sin', evaluate: sin_.Sin.evaluateArguments),
	'Exp': (file: 'exp', symbol: 'Exp', evaluate: exp_.Exp.evaluateArguments),
	'Logistic': (file: 'logistic', symbol: 'Logistic', evaluate: logistic_.Logistic.evaluateArguments),
	'Noise': (file: 'noise', symbol: 'Noise', evaluate: noise_.Noise.evaluateArguments),
	'Set': (file: 'set', symbol: 'SetPrimitive', evaluate: set_.SetPrimitive.evaluateArguments),
	'Add': (file: 'add', symbol: 'Add', evaluate: add_.Add.evaluateArguments),
	'Clamp': (file: 'clamp', symbol: 'Clamp', evaluate: clamp_.Clamp.evaluateArguments),
	'Toggle': (file: 'toggle', symbol: 'Toggle', evaluate: toggle_.Toggle.evaluateArguments),
	'Compare': (file: 'compare', symbol: 'Compare', evaluate: compare_.Compare.evaluateArguments),
	'Key': (file: 'key', symbol: 'Key', evaluate: key_.Key.evaluateArguments),
	'Axis': (file: 'axis', symbol: 'Axis', evaluate: axis_.Axis.evaluateArguments),
	'Pointer': (file: 'pointer', symbol: 'Pointer', evaluate: pointer_.Pointer.evaluateArguments),
	'Action': (file: 'action', symbol: 'Action', evaluate: action_.Action.evaluateArguments),
	'Move': (file: 'move', symbol: 'Move', evaluate: move_.Move.evaluateArguments),
	'Rotate': (file: 'rotate', symbol: 'Rotate', evaluate: rotate_.Rotate.evaluateArguments),
	'Scale': (file: 'scale', symbol: 'Scale', evaluate: scale_.Scale.evaluateArguments),
	'Distance': (file: 'distance', symbol: 'Distance', evaluate: distance_.Distance.evaluateArguments),
	'Trigger': (file: 'trigger', symbol: 'Trigger', evaluate: trigger_.Trigger.evaluateArguments),
	'Gate': (file: 'gate', symbol: 'Gate', evaluate: gate_.Gate.evaluateArguments),
	'Delay': (file: 'delay', symbol: 'Delay', evaluate: delay_.Delay.evaluateArguments),
	'Repeat': (file: 'repeat', symbol: 'Repeat', evaluate: repeat_.Repeat.evaluateArguments),
	'Dialogue': (file: 'dialogue', symbol: 'Dialogue', evaluate: dialogue_.Dialogue.evaluateArguments),
	'Choice': (file: 'choice', symbol: 'Choice', evaluate: choice_.Choice.evaluateArguments),
	'Branch': (file: 'branch', symbol: 'Branch', evaluate: branch_.Branch.evaluateArguments),
	'Flag': (file: 'flag', symbol: 'Flag', evaluate: flag_.Flag.evaluateArguments),
	'Query': (file: 'query', symbol: 'Query', evaluate: query_.Query.evaluateArguments),
	'Filter': (file: 'filter', symbol: 'Filter', evaluate: filter_.Filter.evaluateArguments),
	'Aggregate': (file: 'aggregate', symbol: 'Aggregate', evaluate: aggregate_.Aggregate.evaluateArguments),
	'Snapshot': (file: 'snapshot', symbol: 'Snapshot', evaluate: snapshot_.Snapshot.evaluateArguments),
	'Save': (file: 'save', symbol: 'Save', evaluate: save_.Save.evaluateArguments),
	'Load': (file: 'load', symbol: 'Load', evaluate: load_.Load.evaluateArguments),
};

/// Executors whose result comes from standard library transcendental functions.
const Set<String> transcendental = <String>{'Sin', 'Exp', 'Logistic', 'Rotate', 'Distance'};

/// primitiveLibrary/ resolved from the runner package root (dart test runs with the package root as current directory).
final Directory libraryDirectory = Directory(
	Uri.directory(Directory.current.path)
			.resolve('../../../../src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/')
			.toFilePath(),
);

Directory get vectorsDirectory => Directory('${libraryDirectory.path}vectors');

List<File> vectorFiles() {
	final files = vectorsDirectory.listSync().whereType<File>().where((file) => file.path.endsWith('.json')).toList();
	files.sort((a, b) => a.path.compareTo(b.path));
	return files;
}

String fileName(FileSystemEntity entity) => entity.uri.pathSegments.last;

/// The conformance comparison (same rule as the typescript / csharp runners).
bool conforms(Object? actual, Object? expected, bool tolerant) {
	if (expected == null) {
		return actual == null;
	}
	if (actual == null) {
		return false;
	}
	if (expected is num) {
		if (actual is! num) {
			return false;
		}
		final a = actual.toDouble();
		final e = expected.toDouble();
		return a.isFinite && (tolerant ? (a - e).abs() <= 1e-12 * (e.abs() > 1 ? e.abs() : 1) : a == e);
	}
	if (expected is List) {
		if (actual is! List || actual.length != expected.length) {
			return false;
		}
		for (var i = 0; i < expected.length; i++) {
			if (!conforms(actual[i], expected[i], tolerant)) {
				return false;
			}
		}
		return true;
	}
	if (expected is Map) {
		if (actual is! Map) {
			return false;
		}
		final keys = expected.keys.cast<String>().toList()..sort();
		final actualKeys = actual.keys.cast<String>().toList()..sort();
		if (keys.join('\u0000') != actualKeys.join('\u0000') || keys.length != actualKeys.length) {
			return false;
		}
		return keys.every((key) => conforms(actual[key], expected[key], tolerant));
	}
	if (expected is bool) {
		return actual is bool && actual == expected;
	}
	return expected is String && actual is String && actual == expected;
}

/// Arrays / objects reachable from a JSON value (only containers can alias; scalars are values in Dart).
Iterable<Object> containers(Object? node) sync* {
	if (node is List) {
		yield node;
		for (final item in node) {
			yield* containers(item);
		}
	} else if (node is Map) {
		yield node;
		for (final item in node.values) {
			yield* containers(item);
		}
	}
}

void main() {
	test('the vectors directory is found from the runner package root', () {
		expect(vectorsDirectory.existsSync(), isTrue,
				reason: 'run dart test from tools/primitive-app-editor/primitive-library-conformance/dart');
		expect(vectorFiles(), isNotEmpty);
	});

	group('every case of the vector file', () {
		for (final file in vectorFiles()) {
			test(fileName(file), () {
				final vector = jsonDecode(file.readAsStringSync()) as Map<String, Object?>;
				final executor = vector['executor'] as String;
				final implementation = catalog[executor];
				expect(implementation, isNotNull, reason: '$executor: no Dart implementation');
				final cases = (vector['cases'] as List).cast<Map<String, Object?>>();
				expect(cases.length, greaterThanOrEqualTo(3), reason: '${fileName(file)}: normal / boundary / error cases');
				final failures = <String>[];
				var executed = 0;
				for (final item in cases) {
					final where = '$executor / ${item['name']}';
					// absent key = the Function Definition Contract default; null is a value, never absent.
					final values = <String, Object?>{};
					for (final section in const <String>['constructor', 'input', 'parameters']) {
						values.addAll((item[section] as Map).cast<String, Object?>());
					}
					final kinds = <String, String>{};
					if (item['kinds'] is Map) {
						kinds.addAll((item['kinds'] as Map).cast<String, String>());
					}
					final args = PrimitiveArguments(values);
					final bindings = PrimitiveKindBindings(kinds);
					final expectation = (item['expect'] as Map).cast<String, Object?>();
					executed++;
					if (expectation.containsKey('error')) {
						try {
							final unexpected = implementation!.evaluate(args, bindings);
							failures.add('$where: expected Evaluate to fail, got ${jsonEncode(unexpected)}');
						} on PrimitiveEvaluateException {
							// expected failure
						} catch (error) {
							failures.add('$where: failed with ${error.runtimeType} instead of PrimitiveEvaluateException: $error');
						}
						continue;
					}
					Object? actual;
					try {
						actual = implementation!.evaluate(args, bindings);
					} catch (error) {
						failures.add('$where: unexpected ${error.runtimeType}: $error');
						continue;
					}
					final expected = expectation['value'];
					if (!conforms(actual, expected, transcendental.contains(executor))) {
						failures.add('$where: ${jsonEncode(actual)} != ${jsonEncode(expected)}');
					}
					// json / vector outputs are detached from the input (no alias).
					final inputs = values.values.expand(containers).toList();
					if (containers(actual).any((node) => inputs.any((input) => identical(input, node)))) {
						failures.add('$where: output aliases an input');
					}
				}
				expect(executed, cases.length);
				expect(failures, isEmpty, reason: failures.join('\n'));
			});
		}
	});

	test('every Catalog executor has a vector file and a Dart implementation file', () {
		final executors = vectorFiles().map((file) => (jsonDecode(file.readAsStringSync()) as Map)['executor'] as String).toList()..sort();
		expect(executors, catalog.keys.toList()..sort());
		expect(catalog.length, 32);
		for (final entry in catalog.entries) {
			final source = File('${libraryDirectory.path}dart/${entry.value.file}.dart');
			expect(source.existsSync(), isTrue, reason: 'dart/${entry.value.file}.dart');
			expect(source.readAsStringSync(), contains('final class ${entry.value.symbol} '),
					reason: '${entry.key}: symbol ${entry.value.symbol}');
		}
		final sources =
				Directory('${libraryDirectory.path}dart').listSync().whereType<File>().where((file) => file.path.endsWith('.dart')).toList();
		expect(sources.length, 33, reason: 'support.dart + 32 executor files');
	});

	test('the Library depends on the Dart standard library only (dart:core / dart:math / dart:convert, no Flutter SDK)', () {
		final directive = RegExp(r'^\s*(import|export|part)\b');
		final allowed = RegExp(r"^(import 'dart:(math|convert)'( as [a-z]+)?;|import '[a-z_]+\.dart';)$");
		for (final file in Directory('${libraryDirectory.path}dart').listSync().whereType<File>()) {
			for (final line in file.readAsLinesSync().where(directive.hasMatch)) {
				expect(line.trim(), matches(allowed), reason: fileName(file));
			}
			expect(file.readAsStringSync().contains(RegExp(r"'(package:|dart:ui|dart:io|dart:html)")), isFalse,
					reason: '${fileName(file)}: no package / Flutter (dart:ui) / platform import');
		}
	});

	test('text order is code point order, not UTF-16 code unit order', () {
		// U+FF5E < U+1F600 by code point; UTF-16 code units would order U+1F600 (0xD83D) first.
		expect(PrimitiveSupport.compareTextCodePoints('\uFF5E', '\u{1F600}'), lessThan(0));
		expect('\uFF5E'.compareTo('\u{1F600}'), greaterThan(0));
		expect(PrimitiveSupport.compareTextCodePoints('abc', 'abc'), 0);
		expect(PrimitiveSupport.compareTextCodePoints('ab', 'abc'), lessThan(0));
		expect(PrimitiveSupport.compareTextCodePoints('b', 'abc'), greaterThan(0));
	});

	test('Save and Load only build the Persistence Request', () {
		final data = <String, Object?>{'hp': 3};
		final save = const save_.Save().evaluate(data, ' slot1 ');
		expect(save.operation, PrimitivePersistenceOperation.save);
		expect(save.key, 'slot1');
		expect(jsonEncode(save.data), '{"hp":3}');
		expect(identical(save.data, data), isFalse);
		final load = const load_.Load().evaluate('slot1');
		expect(load.operation, PrimitivePersistenceOperation.load);
		expect(load.hasData, isFalse);
		expect(jsonEncode(load.toJson()), '{"operation":"load","key":"slot1"}');
	});

	test('typed Linear matches the specification representation', () {
		expect(const linear_.Linear(false).evaluate(3, 2, 1), 7.0);
		expect(const linear_.Linear(true).evaluate(3, 2, 1), 5.0);
		expect(() => const linear_.Linear(false).evaluate(double.maxFinite, 2, 0), throwsA(isA<PrimitiveEvaluateException>()));
	});

	test('Noise hash wraps at 2^32 like the 32bit unsigned reference (values of the typescript implementation)', () {
		expect(noise_.Noise.hash(0, 0), 0);
		expect(noise_.Noise.hash(1, 0), 2182377942);
		expect(noise_.Noise.hash(-1, -1), 731167729);
		expect(noise_.Noise.hash(2147483646, -2147483648), 1705418753);
		expect(noise_.Noise.hash(-2147483647, 2147483647), 3423575782);
		expect(noise_.Noise.hash(12345, 42), 1773608174);
	});
}
