/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Choice (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Story Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, FunctionPrimitiveError, isJsonValue, requireValueOfKind, requireStoryIndex, noArguments } from './support.js';

/**
 * Choice: `0 <= selection < length(options) -> options[selection]`, otherwise `null` (not selected).
 * `Choice()`, `Evaluate(options, selection) -> json`; the selected option is detached from options.
 */
export class Choice {

	evaluate(options: unknown, selection: number): unknown {
		if (!Array.isArray(options)) {
			throw new FunctionPrimitiveError(`choice: options must be an array (got ${options === null ? 'null' : typeof options})`);
		}
		if (!isJsonValue(options)) {
			throw new FunctionPrimitiveError('choice: options must be a JSON value');
		}
		const position = requireStoryIndex(selection, 'choice: selection');
		return position >= 0 && position < options.length ? requireValueOfKind('json', options[position], 'choice: option') : null;
	}
}

export const choiceDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'choice',
	executor: 'Choice',
	formula: '0 <= selection < length(options) -> output = options[selection]; otherwise -> output = null (not selected)',
	signature: 'Choice(); Evaluate(options, selection) -> json',
	input: Object.freeze([Object.freeze({ name: 'options', kind: 'json' }), Object.freeze({ name: 'selection', kind: 'double' })]),
	constructor: noArguments,
	parameters: noArguments,
	output: Object.freeze({ kind: 'json' }),
});

/** Evaluates a Choice with the Registry-shaped arguments. */
export function evaluateChoice(values: PrimitiveArguments): unknown {
	return new Choice().evaluate(values.options, requireStoryIndex(values.selection, 'choice: selection'));
}

/** The Code Primitive of `Choice` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const choiceImplementation: IPrimitiveImplementation = Object.freeze({
	definition: choiceDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateChoice(args),
});
