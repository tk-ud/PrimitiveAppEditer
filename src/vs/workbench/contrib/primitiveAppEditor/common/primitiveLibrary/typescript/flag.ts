/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Flag (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Story Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, FunctionPrimitiveError, isJsonValue, noArguments, boolOutput } from './support.js';

/**
 * Flag: `output = (flags has name as its own key and that value is true)`. `Flag()`, `Evaluate(flags, name) -> bool`;
 * flags must be a JSON object (null / array / others fail Evaluate); name is trimmed and an empty name fails Evaluate.
 */
export class Flag {

	evaluate(flags: unknown, name: unknown): boolean {
		if (flags === null || typeof flags !== 'object' || Array.isArray(flags) || !isJsonValue(flags)) {
			throw new FunctionPrimitiveError(`flag: flags must be a JSON object (got ${flags === null ? 'null' : Array.isArray(flags) ? 'array' : typeof flags})`);
		}
		if (typeof name !== 'string') {
			throw new FunctionPrimitiveError('flag: name must be text');
		}
		const key = name.trim();
		if (key === '') {
			throw new FunctionPrimitiveError('flag: name must not be empty');
		}
		return Object.prototype.hasOwnProperty.call(flags, key) && (flags as Record<string, unknown>)[key] === true;
	}
}

export const flagDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'flag',
	executor: 'Flag',
	formula: 'output = (flags has name as its own key and that value is true)',
	signature: 'Flag(); Evaluate(flags, name) -> bool',
	input: Object.freeze([Object.freeze({ name: 'flags', kind: 'json' })]),
	constructor: noArguments,
	parameters: Object.freeze([Object.freeze({ name: 'name', kind: 'text' })]),
	output: boolOutput,
});

/** Evaluates a Flag with the Registry-shaped arguments (name has no default: an absent name fails Evaluate). */
export function evaluateFlag(values: PrimitiveArguments): boolean {
	return new Flag().evaluate(values.flags, values.name);
}

/** The Code Primitive of `Flag` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const flagImplementation: IPrimitiveImplementation = Object.freeze({
	definition: flagDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateFlag(args),
});
