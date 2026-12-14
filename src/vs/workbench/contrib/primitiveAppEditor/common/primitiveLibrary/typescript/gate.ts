/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Gate (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Event Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, requireValueOfKind, noArguments, boolOutput } from './support.js';

/** Gate: `output = signal and open`. `Gate()`, `Evaluate(signal, open) -> bool`. */
export class Gate {

	evaluate(signal: boolean, open: boolean): boolean {
		return signal && open;
	}
}

export const gateDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'gate',
	executor: 'Gate',
	formula: 'output = signal and open',
	signature: 'Gate(); Evaluate(signal, open) -> bool',
	input: Object.freeze([Object.freeze({ name: 'signal', kind: 'bool' })]),
	constructor: noArguments,
	parameters: Object.freeze([Object.freeze({ name: 'open', kind: 'bool', default: true })]),
	output: boolOutput,
});

/** Evaluates a Gate with the Registry-shaped arguments; an absent open takes the Code Primitive default. */
export function evaluateGate(values: PrimitiveArguments): boolean {
	return new Gate().evaluate(
		requireValueOfKind('bool', values.signal, 'gate: signal') as boolean,
		values.open === undefined ? true : requireValueOfKind('bool', values.open, 'gate: open') as boolean,
	);
}

/** The Code Primitive of `Gate` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const gateImplementation: IPrimitiveImplementation = Object.freeze({
	definition: gateDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateGate(args),
});
