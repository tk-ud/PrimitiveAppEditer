/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Key (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Input Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, normalizeKeyInput, noArguments, jsonValueInput } from './support.js';

/** Key: `output = Key normalization(value)` (pressed or not). `Key()`, `Evaluate(value) -> bool`. */
export class Key {

	evaluate(value: unknown): boolean {
		return normalizeKeyInput(value, 'key: value');
	}
}

export const keyDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'key',
	executor: 'Key',
	formula: 'output = Key normalization(value) (bool -> as is, finite number -> value != 0, other -> Evaluate fails)',
	signature: 'Key(); Evaluate(value) -> bool',
	input: Object.freeze([jsonValueInput]),
	constructor: noArguments,
	parameters: noArguments,
	output: Object.freeze({ kind: 'bool' }),
});

/** Evaluates a Key with the Registry-shaped arguments. */
export function evaluateKey(values: PrimitiveArguments): boolean {
	return new Key().evaluate(values.value);
}

/** The Code Primitive of `Key` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const keyImplementation: IPrimitiveImplementation = Object.freeze({
	definition: keyDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateKey(args),
});
