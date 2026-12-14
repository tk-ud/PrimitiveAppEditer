/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Function dispatcher (function.dispatcher, function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (18. Function Dispatcher, 18. Executor Dispatch,
 *  17. Primitive Library Registry)
 *--------------------------------------------------------------------------------------------*/

import { FunctionKindBindings } from './functionPrimitive.js';
import { PrimitiveLibraryLanguage, resolvePrimitiveLibraryImplementation } from './primitiveLibrary/registry.js';
import { typescriptPrimitiveModules } from './primitiveLibrary/typescriptLibrary.js';

/**
 * Dispatcher = Function Name Resolve -> Primitive Select -> Argument Dispatch -> Output Return.
 * `Dispatcher != Execution Planner`: it holds no Execution Order, no scheduling and no state; it
 * runs exactly the one primitive selected by the call.
 *
 * Executor Dispatch (18): the Primitive is selected by the function_registry `executor` (Code Primitive
 * Identity), never by the Registry `name` (Human Identifier, duplicates allowed):
 * `Function Binding -> function_registry entry -> executor -> Code Primitive`.
 *
 * Editor Preview Code Primitive = the typescript implementation of the Primitive Library Registry (17):
 * `executor -> Resolve (executor, typescript) -> path -> primitiveLibrary/typescript/<executor>.ts`.
 */

/** Registry-shaped arguments (constructor / input / parameters values keyed by their Registry names). */
export type FunctionArguments = Readonly<Record<string, unknown>>;

export class UnknownFunctionException extends Error {
	/** The unknown `executor` (Code Primitive Identity). */
	readonly functionName: string;

	constructor(executor: string) {
		super(`Primitive App Editor function dispatcher: unknown executor '${executor}'`);
		this.name = 'UnknownFunctionException';
		this.functionName = executor;
	}
}

/**
 * Runs the Code Primitive selected by `executor` (function_registry `executor`, not `name`). `kinds` carries the
 * Kind Variables resolved at registration (e.g. Set `T`); a primitive without Kind Variables ignores it. An executor
 * outside the Primitive Library Registry (including a Registry `name`) raises UnknownFunctionException; no other
 * language implementation is used as a fallback.
 */
export function dispatch(executor: string, args: FunctionArguments, kinds: FunctionKindBindings = {}): unknown {
	const resolved = resolvePrimitiveLibraryImplementation(executor, PrimitiveLibraryLanguage.TypeScript);
	const primitive = resolved.ok ? typescriptPrimitiveModules.get(resolved.implementation.path) : undefined;
	if (!primitive) {
		throw new UnknownFunctionException(executor);
	}
	return primitive.implementation.evaluate(args, kinds);
}
