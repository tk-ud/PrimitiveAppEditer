/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Trigger (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Event Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, FunctionPrimitiveError, isJsonValue, noArguments, boolOutput } from './support.js';

/** Trigger: `output = (number of events > 0)`. `Trigger()`, `Evaluate(events) -> bool`; events that are not an array fail Evaluate. */
export class Trigger {

	evaluate(events: unknown): boolean {
		if (!Array.isArray(events)) {
			throw new FunctionPrimitiveError(`trigger: events must be an array (got ${events === null ? 'null' : typeof events})`);
		}
		if (!isJsonValue(events)) {
			throw new FunctionPrimitiveError('trigger: events must be a JSON value');
		}
		return events.length > 0;
	}
}

export const triggerDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'trigger',
	executor: 'Trigger',
	formula: 'output = (number of events > 0) (events = the frame events of key, source: event)',
	signature: 'Trigger(); Evaluate(events) -> bool',
	input: Object.freeze([Object.freeze({ name: 'events', kind: 'json' })]),
	constructor: noArguments,
	parameters: noArguments,
	output: boolOutput,
});

/** Evaluates a Trigger with the Registry-shaped arguments. */
export function evaluateTrigger(values: PrimitiveArguments): boolean {
	return new Trigger().evaluate(values.events);
}

/** The Code Primitive of `Trigger` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const triggerImplementation: IPrimitiveImplementation = Object.freeze({
	definition: triggerDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateTrigger(args),
});
