/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Dialogue (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Story Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, FunctionPrimitiveError, requireStoryIndex, noArguments, doubleOf, textOutput } from './support.js';

/** Dialogue: `0 <= index < length(lines) -> lines[index]`, otherwise `""` (end of dialogue). `Dialogue()`, `Evaluate(lines, index) -> text`. */
export class Dialogue {

	evaluate(lines: unknown, index: number): string {
		if (!Array.isArray(lines) || !lines.every(line => typeof line === 'string')) {
			throw new FunctionPrimitiveError('dialogue: lines must be an array of text');
		}
		const position = requireStoryIndex(index, 'dialogue: index');
		return position >= 0 && position < lines.length ? lines[position] : '';
	}
}

export const dialogueDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'dialogue',
	executor: 'Dialogue',
	formula: '0 <= index < length(lines) -> output = lines[index]; otherwise -> output = "" (end of dialogue)',
	signature: 'Dialogue(); Evaluate(lines, index) -> text',
	input: Object.freeze([Object.freeze({ name: 'lines', kind: 'json' })]),
	constructor: noArguments,
	parameters: Object.freeze([doubleOf('index', 0)]),
	output: textOutput,
});

/** Evaluates a Dialogue with the Registry-shaped arguments; an absent index takes the Code Primitive default. */
export function evaluateDialogue(values: PrimitiveArguments): string {
	return new Dialogue().evaluate(values.lines, values.index === undefined ? 0 : requireStoryIndex(values.index, 'dialogue: index'));
}

/** The Code Primitive of `Dialogue` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const dialogueImplementation: IPrimitiveImplementation = Object.freeze({
	definition: dialogueDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateDialogue(args),
});
