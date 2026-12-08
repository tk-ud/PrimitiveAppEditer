/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Function dispatcher (function.dispatcher)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (18. Function Dispatcher)
 *--------------------------------------------------------------------------------------------*/

import {
	actionDefinition, addDefinition, axisDefinition, clampDefinition, compareDefinition, distanceDefinition,
	branchDefinition, choiceDefinition, dialogueDefinition, evaluateBranch, evaluateChoice, evaluateDialogue, evaluateFlag, flagDefinition,
	aggregateDefinition, evaluateAggregate, evaluateFilter, evaluateQuery, evaluateSnapshot, filterDefinition, queryDefinition, snapshotDefinition,
	delayDefinition, evaluateDelay, evaluateGate, evaluateRepeat, evaluateTrigger, gateDefinition, repeatDefinition, triggerDefinition,
	evaluateDistance, evaluateMove, evaluateRotate, evaluateScale, moveDefinition, rotateDefinition, scaleDefinition,
	evaluateAction, evaluateAdd, evaluateAxis, evaluateKey, evaluatePointer, evaluateClamp, evaluateCompare, evaluateExp, evaluateLinear, evaluateLoad, evaluateLogistic, evaluateNoise, evaluateSave, evaluateSet, evaluateSin, evaluateToggle,
	expDefinition, FunctionKindBindings, linearDefinition, loadDefinition, logisticDefinition, keyDefinition, noiseDefinition, pointerDefinition, saveDefinition, setDefinition, sinDefinition, toggleDefinition,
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

/**
 * A Code Primitive call: the Registry-shaped arguments and, for a primitive with a Kind Variable (15. Kind Variable),
 * the concrete kinds resolved at registration (the Registry entry stores the concrete kind only).
 */
type FunctionExecutor = (args: FunctionArguments, kinds: FunctionKindBindings) => unknown;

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
	// State Primitives (17. State Primitive): Set uses the Kind Variable T resolved at registration.
	[setDefinition.executor, evaluateSet],
	[addDefinition.executor, evaluateAdd],
	[clampDefinition.executor, evaluateClamp],
	[toggleDefinition.executor, evaluateToggle],
	[compareDefinition.executor, evaluateCompare],
	// Input Primitives (17. Input Primitive): normalize the Application-defined frame input value (source: input).
	[keyDefinition.executor, evaluateKey],
	[axisDefinition.executor, evaluateAxis],
	[pointerDefinition.executor, evaluatePointer],
	[actionDefinition.executor, evaluateAction],
	// Spatial Primitives (17. Spatial Primitive): vector / quaternion ([x, y, z, w]) values.
	[moveDefinition.executor, evaluateMove],
	[rotateDefinition.executor, evaluateRotate],
	[scaleDefinition.executor, evaluateScale],
	[distanceDefinition.executor, evaluateDistance],
	// Event Primitives (17. Event Primitive): event list (source: event), bool signal, frame time (source: time).
	[triggerDefinition.executor, evaluateTrigger],
	[gateDefinition.executor, evaluateGate],
	[delayDefinition.executor, evaluateDelay],
	[repeatDefinition.executor, evaluateRepeat],
	// Story Primitives (17. Story Primitive): select values from Application-defined Story Data (json / text).
	[dialogueDefinition.executor, evaluateDialogue],
	[choiceDefinition.executor, evaluateChoice],
	[branchDefinition.executor, evaluateBranch],
	[flagDefinition.executor, evaluateFlag],
	// Data Primitives (17. Data Primitive): json records in Runtime Memory only (no Storage / Resolver access).
	[queryDefinition.executor, evaluateQuery],
	[filterDefinition.executor, evaluateFilter],
	[aggregateDefinition.executor, evaluateAggregate],
	[snapshotDefinition.executor, evaluateSnapshot],
	// Save / Load return their Persistence Request; the Runtime Host performs the Storage Operation.
	[saveDefinition.executor, args => evaluateSave(args)],
	[loadDefinition.executor, args => evaluateLoad(args)],
]);

function executeLinear(args: FunctionArguments): number {
	// Argument Dispatch: the values are forwarded as the Registry-shaped arguments of Linear.
	return evaluateLinear(args as Parameters<typeof evaluateLinear>[0]);
}

/**
 * Runs the Code Primitive selected by `executor` (function_registry `executor`, not `name`). `kinds` carries the
 * Kind Variables resolved at registration (e.g. Set `T`); a primitive without Kind Variables ignores it.
 */
export function dispatch(executor: string, args: FunctionArguments, kinds: FunctionKindBindings = {}): unknown {
	const primitive = executors.get(executor);
	if (!primitive) {
		throw new UnknownFunctionException(executor);
	}
	return primitive(args, kinds);
}
