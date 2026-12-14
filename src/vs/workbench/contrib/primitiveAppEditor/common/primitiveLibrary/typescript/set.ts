/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Set (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. State Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, FunctionKindBindings, FunctionPrimitiveError, requireValueOfKind, noArguments } from './support.js';

/** Kind Variable `T` of Set (15. Kind Variable): the allowed concrete kinds. */
export const SET_KIND_VARIABLE = 'T';
export const setKinds: readonly string[] = Object.freeze(['double', 'vector', 'quaternion', 'bool', 'text', 'json']);

/**
 * Set: `output = value` (assignment; a json value is detached). `Set()`, `Evaluate(value) -> T`.
 * `T` is resolved to one concrete kind at registration (15. Kind Variable); the Function Instance carries it.
 * (Named `SetPrimitive` in Code so the module does not shadow the global `Set`; its executor is `Set`.)
 */
export class SetPrimitive {

	private readonly _kind: string;

	constructor(kind: string) {
		if (!setKinds.includes(kind)) {
			throw new FunctionPrimitiveError(`set: Kind Variable T resolved to '${String(kind)}' is not one of ${setKinds.join(' | ')}`);
		}
		this._kind = kind;
	}

	evaluate(value: unknown): unknown {
		return requireValueOfKind(this._kind, value, 'set: value');
	}
}

export const setDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'set',
	executor: 'Set',
	formula: 'output = value (assignment; json output is a detached value)',
	signature: 'Set(); Evaluate(value) -> T',
	input: Object.freeze([Object.freeze({ name: 'value', kind: SET_KIND_VARIABLE })]),
	constructor: noArguments,
	parameters: noArguments,
	output: Object.freeze({ kind: SET_KIND_VARIABLE }),
	kindVariables: Object.freeze({ [SET_KIND_VARIABLE]: setKinds }),
});

/** Evaluates a Set: `kinds.T` is the concrete kind resolved at registration (absent -> Evaluate fails, no completion). */
export function evaluateSet(values: PrimitiveArguments, kinds: FunctionKindBindings = {}): unknown {
	return new SetPrimitive(kinds[SET_KIND_VARIABLE]).evaluate(values.value);
}

/** The Code Primitive of `Set` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const setImplementation: IPrimitiveImplementation = Object.freeze({
	definition: setDefinition,
	evaluate: (args: PrimitiveArguments, kinds: FunctionKindBindings) => evaluateSet(args, kinds),
});
