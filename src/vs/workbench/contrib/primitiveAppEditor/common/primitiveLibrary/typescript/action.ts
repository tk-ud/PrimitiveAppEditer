/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Action (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Input Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, FunctionPrimitiveError, normalizeKeyInput, noArguments, jsonValueInput } from './support.js';

export const enum ActionPhase {
	Pressed = 'pressed',
	Released = 'released',
	Held = 'held',
}

export const actionPhases: readonly string[] = Object.freeze([ActionPhase.Pressed, ActionPhase.Released, ActionPhase.Held]);

/**
 * Action: `current = Key normalization(value)`; `pressed = current and not previous`, `released = not current and
 * previous`, `held = current`. `Action(phase)`, `Evaluate(value, previous) -> bool`; `previous` is the previous frame's
 * pressed state (a Key output Target read through `source: state`, i.e. the frame-start Current State, 22). A phase
 * outside the enumeration or a non-bool previous fails Evaluate.
 */
export class Action {

	private readonly _phase: ActionPhase;

	constructor(phase: unknown) {
		if (typeof phase !== 'string' || !actionPhases.includes(phase)) {
			throw new FunctionPrimitiveError(`action: phase ${JSON.stringify(phase) ?? String(phase)} must be one of ${actionPhases.join(' | ')}`);
		}
		this._phase = phase as ActionPhase;
	}

	evaluate(value: unknown, previous: unknown): boolean {
		const current = normalizeKeyInput(value, 'action: value');
		if (typeof previous !== 'boolean') {
			throw new FunctionPrimitiveError('action: previous must be a bool');
		}
		switch (this._phase) {
			case ActionPhase.Pressed: return current && !previous;
			case ActionPhase.Released: return !current && previous;
			case ActionPhase.Held: return current;
		}
	}
}

export const actionDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'action',
	executor: 'Action',
	formula: 'current = Key normalization(value); pressed = current and not previous, released = not current and previous, held = current',
	signature: 'Action(phase); Evaluate(value, previous) -> bool',
	input: Object.freeze([jsonValueInput, Object.freeze({ name: 'previous', kind: 'bool' })]),
	constructor: Object.freeze([Object.freeze({ name: 'phase', kind: 'text', default: ActionPhase.Pressed })]),
	parameters: noArguments,
	output: Object.freeze({ kind: 'bool' }),
});

/** Evaluates an Action with the Registry-shaped arguments; an absent phase takes the Code Primitive default. */
export function evaluateAction(values: PrimitiveArguments): boolean {
	return new Action(values.phase === undefined ? ActionPhase.Pressed : values.phase).evaluate(values.value, values.previous);
}

/** The Code Primitive of `Action` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const actionImplementation: IPrimitiveImplementation = Object.freeze({
	definition: actionDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateAction(args),
});
