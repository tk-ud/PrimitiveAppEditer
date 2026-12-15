/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, Dart implementation of Action (function.primitive-library-dart)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Input Primitive, 17. Primitive Library)
 *  Dart standard library only (dart:core / dart:math / dart:convert); no Flutter SDK.
 *--------------------------------------------------------------------------------------------*/

import 'support.dart';

/// Action: current = Key normalization(value); pressed = current and not previous, released = not current and
/// previous, held = current. Action(phase), evaluate(value, previous) -> bool; previous is the previous frame's pressed
/// state (source: state). A phase outside the enumeration or a non-bool previous fails Evaluate.
final class Action {
	Action(String? phase) : _phase = _requirePhase(phase);

	static const List<String> phases = <String>['pressed', 'released', 'held'];

	final String _phase;

	static String _requirePhase(String? phase) {
		if (phase == null || !PrimitiveSupport.isOneOf(phases, phase)) {
			throw PrimitiveSupport.fail("action: phase '$phase' must be one of ${phases.join(' | ')}");
		}
		return phase;
	}

	bool evaluate(Object? value, Object? previous) {
		final current = PrimitiveSupport.normalizeKeyInput(value, 'action: value');
		final before = PrimitiveSupport.requireBool(previous, 'action: previous');
		switch (_phase) {
			case 'pressed':
				return current && !before;
			case 'released':
				return !current && before;
			default:
				return current;
		}
	}

	/// Evaluates with Registry-shaped arguments; an absent phase takes the Code Primitive default.
	static Object? evaluateArguments(PrimitiveArguments args, PrimitiveKindBindings kinds) {
		final action = Action(PrimitiveSupport.requireEnumerated(args, 'phase', 'pressed', phases, 'action'));
		if (!args.has('value')) {
			throw PrimitiveSupport.fail('action: value is absent');
		}
		return action.evaluate(args.get('value'), args.get('previous'));
	}
}
