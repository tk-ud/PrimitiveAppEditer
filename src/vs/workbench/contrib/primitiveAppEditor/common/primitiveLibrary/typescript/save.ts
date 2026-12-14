/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation of Save (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Persistence Primitive, 17. Primitive Library)
 *  Self-contained: relative imports inside typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { IFunctionPrimitiveDefinition, IPrimitiveImplementation, PrimitiveArguments, PersistenceOperation, IPersistencePrimitiveRequest, normalizePersistenceKey, requirePersistenceJson } from './support.js';

/** Save: `Save()`, `Evaluate(data, key) -> bool` (the bool is the Runtime Host's Storage commit result). */
export class Save {

	evaluate(data: unknown, key: unknown): IPersistencePrimitiveRequest {
		return Object.freeze({ operation: PersistenceOperation.Save, key: normalizePersistenceKey(key, 'save'), data: requirePersistenceJson(data, 'save') });
	}
}

export const saveDefinition: IFunctionPrimitiveDefinition = Object.freeze({
	name: 'save',
	executor: 'Save',
	formula: 'Persistence Request { operation: save, key, data }; output = Runtime Host Storage commit result (true / false), reflected next frame',
	signature: 'Save(); Evaluate(data, key) -> bool',
	input: Object.freeze([Object.freeze({ name: 'data', kind: 'json' })]),
	constructor: Object.freeze([]),
	parameters: Object.freeze([Object.freeze({ name: 'key', kind: 'text' })]),
	output: Object.freeze({ kind: 'bool' }),
});

/** Evaluates a Save with the Registry-shaped arguments: the Persistence Request. */
export function evaluateSave(values: { readonly data?: unknown; readonly key?: unknown }): IPersistencePrimitiveRequest {
	return new Save().evaluate(values.data, values.key);
}

/** The Code Primitive of `Save` as the Dispatcher calls it (Registry-shaped arguments, resolved Kind Variables). */
export const saveImplementation: IPrimitiveImplementation = Object.freeze({
	definition: saveDefinition,
	evaluate: (args: PrimitiveArguments) => evaluateSave(args),
});
