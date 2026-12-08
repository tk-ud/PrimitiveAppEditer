/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Function dispatcher (function.dispatcher)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (18. Function Dispatcher)
 *--------------------------------------------------------------------------------------------*/

import {
	evaluateExp, evaluateLinear, evaluateLoad, evaluateLogistic, evaluateNoise, evaluateSave, evaluateSin,
	expDefinition, linearDefinition, loadDefinition, logisticDefinition, noiseDefinition, saveDefinition, sinDefinition,
} from './functionPrimitive.js';

/**
 * Dispatcher = Function Name Resolve -> Primitive Select -> Argument Dispatch -> Output Return.
 * `Dispatcher != Execution Planner`: it holds no Execution Order, no scheduling and no state; it
 * runs exactly the one primitive selected by the call.
 *
 * Executor Dispatch (18): the Primitive is selected by the function_registry `executor` (Code Primitive
 * Identity), never by the Registry `name` (Human Identifier, duplicates allowed):
 * `Function Binding -> function_registry entry -> executor -> Code Primitive`.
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

type FunctionExecutor = (args: FunctionArguments) => unknown;

/**
 * Primitive Select table: executor (Code Primitive Identity) -> Code Primitive. Only primitives
 * implemented in Code (`implementedFunctionPrimitives`) are listed; Catalog names without a definition
 * resolve to UnknownFunctionException instead of being completed.
 */
const executors: ReadonlyMap<string, FunctionExecutor> = new Map<string, FunctionExecutor>([
	[linearDefinition.executor, executeLinear],
	// Math Primitives (17. Math Primitive): pure Evaluate; an invalid value / non-finite result throws (frame reject).
	[sinDefinition.executor, evaluateSin],
	[expDefinition.executor, evaluateExp],
	[logisticDefinition.executor, evaluateLogistic],
	[noiseDefinition.executor, evaluateNoise],
	// Save / Load return their Persistence Request; the Runtime Host performs the Storage Operation.
	[saveDefinition.executor, args => evaluateSave(args)],
	[loadDefinition.executor, args => evaluateLoad(args)],
]);

function executeLinear(args: FunctionArguments): number {
	// Argument Dispatch: the values are forwarded as the Registry-shaped arguments of Linear.
	return evaluateLinear(args as Parameters<typeof evaluateLinear>[0]);
}

/** Runs the Code Primitive selected by `executor` (function_registry `executor`, not `name`). */
export function dispatch(executor: string, args: FunctionArguments): unknown {
	const primitive = executors.get(executor);
	if (!primitive) {
		throw new UnknownFunctionException(executor);
	}
	return primitive(args);
}
