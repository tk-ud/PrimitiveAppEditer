/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Branch (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Story Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, requireValueOfKind, noArguments, textOf, textOutput } from './support.js';

/** Branch: `output = condition ? when_true : when_false`. `Branch()`, `Evaluate(condition, when_true, when_false) -> text`. */
export class Branch {

	evaluate(condition: boolean, whenTrue: string, whenFalse: string): string {
		return condition ? whenTrue : whenFalse;
	}
}

export const branchDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'branch',
	executor: 'Branch',
	formula: 'output = condition ? when_true : when_false',
	signature: 'Branch(); Evaluate(condition, when_true, when_false) -> text',
	input: Object.freeze([Object.freeze({ name: 'condition', kind: 'bool' })]),
	constructor: noArguments,
	parameters: Object.freeze([textOf('when_true', ''), textOf('when_false', '')]),
	output: textOutput,
});

/** Evaluates a Branch with the Registry-shaped arguments; absent when_true / when_false take the Code Primitive default "". */
export function evaluateBranch(values: PrimitiveArguments): string {
	return new Branch().evaluate(
		requireValueOfKind('bool', values.condition, 'branch: condition') as boolean,
		values.when_true === undefined ? '' : requireValueOfKind('text', values.when_true, 'branch: when_true') as string,
		values.when_false === undefined ? '' : requireValueOfKind('text', values.when_false, 'branch: when_false') as string,
	);
}

/** The Code Primitive of `Branch` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const branchImplementation: IPrimitiveImplementation = Object.freeze({
	definition: branchDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateBranch(args),
});
