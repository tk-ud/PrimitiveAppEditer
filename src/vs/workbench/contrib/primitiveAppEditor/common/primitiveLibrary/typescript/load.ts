/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Load (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Persistence Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, PersistenceOperation, IPersistencePrimitiveRequest, normalizePersistenceKey } from './support.js';

/** Load: `Load()`, `Evaluate(key) -> json` (the json is the Runtime Host's `registry.current.data` of `key`). */
export class Load {

	evaluate(key: unknown): IPersistencePrimitiveRequest {
		return Object.freeze({ operation: PersistenceOperation.Load, key: normalizePersistenceKey(key, 'load') });
	}
}

export const loadDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'load',
	executor: 'Load',
	formula: 'Persistence Request { operation: load, key }; output = Runtime Host registry.current data of key, reflected next frame',
	signature: 'Load(); Evaluate(key) -> json',
	input: Object.freeze([]),
	constructor: Object.freeze([]),
	parameters: Object.freeze([Object.freeze({ name: 'key', kind: 'text' })]),
	output: Object.freeze({ kind: 'json' }),
});

/** Evaluates a Load with the Registry-shaped arguments: the Persistence Request. */
export function evaluateLoad(values: { readonly key?: unknown }): IPersistencePrimitiveRequest {
	return new Load().evaluate(values.key);
}

/** The Code Primitive of `Load` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const loadImplementation: IPrimitiveImplementation = Object.freeze({
	definition: loadDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateLoad(args),
});
