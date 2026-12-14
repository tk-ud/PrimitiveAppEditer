/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Function primitive contract and catalog (function.primitive, function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (15. Function Definition Contract, 16. Linear, 17. Function Catalog,
 *  17. Catalog Primitive Rules, 17. Persistence Primitive, 17. Primitive Library / Primitive Library Registry)
 *--------------------------------------------------------------------------------------------*/

import {
	createFunctionExecutorCatalog,
	IFunctionExecutorCatalog,
	IFunctionRegistryEntryInput,
} from './functionRegistry.js';
import {
	CompareOperator, compareOperators, FunctionKindBindings, FunctionPrimitiveError, IFunctionPrimitiveDefinition, IPersistencePrimitiveRequest,
	normalizeKeyInput, normalizePersistenceKey, PersistenceOperation, requirePersistenceJson, requireValueOfKind,
} from './primitiveLibrary/typescript/support.js';
import { Linear, linearDefinition, evaluateLinear } from './primitiveLibrary/typescript/linear.js';
import { Sin, sinDefinition, evaluateSin } from './primitiveLibrary/typescript/sin.js';
import { Exp, expDefinition, evaluateExp } from './primitiveLibrary/typescript/exp.js';
import { Logistic, logisticDefinition, evaluateLogistic } from './primitiveLibrary/typescript/logistic.js';
import { Noise, noiseDefinition, evaluateNoise, noiseHash, NOISE_SEED_MIN, NOISE_SEED_MAX_EXCLUSIVE, NOISE_LATTICE_LIMIT } from './primitiveLibrary/typescript/noise.js';
import { SetPrimitive, setDefinition, evaluateSet, SET_KIND_VARIABLE, setKinds } from './primitiveLibrary/typescript/set.js';
import { Add, addDefinition, evaluateAdd } from './primitiveLibrary/typescript/add.js';
import { Clamp, clampDefinition, evaluateClamp } from './primitiveLibrary/typescript/clamp.js';
import { Toggle, toggleDefinition, evaluateToggle } from './primitiveLibrary/typescript/toggle.js';
import { Compare, compareDefinition, evaluateCompare } from './primitiveLibrary/typescript/compare.js';
import { Key, keyDefinition, evaluateKey } from './primitiveLibrary/typescript/key.js';
import { Axis, axisDefinition, evaluateAxis } from './primitiveLibrary/typescript/axis.js';
import { Pointer, pointerDefinition, evaluatePointer } from './primitiveLibrary/typescript/pointer.js';
import { Action, actionDefinition, evaluateAction, ActionPhase, actionPhases } from './primitiveLibrary/typescript/action.js';
import { Move, moveDefinition, evaluateMove } from './primitiveLibrary/typescript/move.js';
import { Rotate, rotateDefinition, evaluateRotate, ROTATE_DEFAULT_AXIS } from './primitiveLibrary/typescript/rotate.js';
import { Scale, scaleDefinition, evaluateScale } from './primitiveLibrary/typescript/scale.js';
import { Distance, distanceDefinition, evaluateDistance } from './primitiveLibrary/typescript/distance.js';
import { Trigger, triggerDefinition, evaluateTrigger } from './primitiveLibrary/typescript/trigger.js';
import { Gate, gateDefinition, evaluateGate } from './primitiveLibrary/typescript/gate.js';
import { Delay, delayDefinition, evaluateDelay } from './primitiveLibrary/typescript/delay.js';
import { Repeat, repeatDefinition, evaluateRepeat } from './primitiveLibrary/typescript/repeat.js';
import { Dialogue, dialogueDefinition, evaluateDialogue } from './primitiveLibrary/typescript/dialogue.js';
import { Choice, choiceDefinition, evaluateChoice } from './primitiveLibrary/typescript/choice.js';
import { Branch, branchDefinition, evaluateBranch } from './primitiveLibrary/typescript/branch.js';
import { Flag, flagDefinition, evaluateFlag } from './primitiveLibrary/typescript/flag.js';
import { Query, queryDefinition, evaluateQuery } from './primitiveLibrary/typescript/query.js';
import { Filter, filterDefinition, evaluateFilter } from './primitiveLibrary/typescript/filter.js';
import { Aggregate, aggregateDefinition, evaluateAggregate, AggregateOperator, aggregateOperators } from './primitiveLibrary/typescript/aggregate.js';
import { Snapshot, snapshotDefinition, evaluateSnapshot } from './primitiveLibrary/typescript/snapshot.js';
import { Save, saveDefinition, evaluateSave } from './primitiveLibrary/typescript/save.js';
import { Load, loadDefinition, evaluateLoad } from './primitiveLibrary/typescript/load.js';

/**
 * `Function Primitive = Code`. The Code Primitives (32 Catalog executors) are implemented by the Primitive Library
 * (17. Primitive Library): `primitiveLibrary/typescript/` is the TypeScript implementation the Editor Preview runs and
 * `primitiveLibrary/registry.ts` resolves executor x language. This module keeps the Editor-facing exports (the same
 * names, Dispatch results and error contract as before) and only re-exports the Library implementation. The Registry
 * (`function_registry`) holds only the registrable part of a definition; `formula`, `signature` and `implementation`
 * live in Code and are never completed from, or into, the Registry.
 */

export type { FunctionKindBindings, IFunctionPrimitiveDefinition, IPersistencePrimitiveRequest };
export {
	CompareOperator, compareOperators, FunctionPrimitiveError, normalizeKeyInput, normalizePersistenceKey, PersistenceOperation, requirePersistenceJson, requireValueOfKind,
};
export {
	Linear, linearDefinition, evaluateLinear,
	Sin, sinDefinition, evaluateSin,
	Exp, expDefinition, evaluateExp,
	Logistic, logisticDefinition, evaluateLogistic,
	Noise, noiseDefinition, evaluateNoise, noiseHash, NOISE_SEED_MIN, NOISE_SEED_MAX_EXCLUSIVE, NOISE_LATTICE_LIMIT,
	SetPrimitive, setDefinition, evaluateSet, SET_KIND_VARIABLE, setKinds,
	Add, addDefinition, evaluateAdd,
	Clamp, clampDefinition, evaluateClamp,
	Toggle, toggleDefinition, evaluateToggle,
	Compare, compareDefinition, evaluateCompare,
	Key, keyDefinition, evaluateKey,
	Axis, axisDefinition, evaluateAxis,
	Pointer, pointerDefinition, evaluatePointer,
	Action, actionDefinition, evaluateAction, ActionPhase, actionPhases,
	Move, moveDefinition, evaluateMove,
	Rotate, rotateDefinition, evaluateRotate, ROTATE_DEFAULT_AXIS,
	Scale, scaleDefinition, evaluateScale,
	Distance, distanceDefinition, evaluateDistance,
	Trigger, triggerDefinition, evaluateTrigger,
	Gate, gateDefinition, evaluateGate,
	Delay, delayDefinition, evaluateDelay,
	Repeat, repeatDefinition, evaluateRepeat,
	Dialogue, dialogueDefinition, evaluateDialogue,
	Choice, choiceDefinition, evaluateChoice,
	Branch, branchDefinition, evaluateBranch,
	Flag, flagDefinition, evaluateFlag,
	Query, queryDefinition, evaluateQuery,
	Filter, filterDefinition, evaluateFilter,
	Aggregate, aggregateDefinition, evaluateAggregate, AggregateOperator, aggregateOperators,
	Snapshot, snapshotDefinition, evaluateSnapshot,
	Save, saveDefinition, evaluateSave,
	Load, loadDefinition, evaluateLoad,
};

// #region Contract

/**
 * The Registry input of a primitive definition. Only executor / input / constructor / parameters /
 * output are taken over; formula / signature / implementation stay in Code.
 */
export function toFunctionRegistryEntryInput(definition: IFunctionPrimitiveDefinition, index: number): IFunctionRegistryEntryInput {
	return {
		index,
		name: definition.name,
		executor: definition.executor,
		input: definition.input,
		constructor: definition.constructor,
		parameters: definition.parameters,
		output: definition.output,
	};
}

// #endregion

// #region Persistence Primitive (Save / Load)

const persistenceOperations: ReadonlyMap<string, PersistenceOperation> = new Map([
	[saveDefinition.executor, PersistenceOperation.Save],
	[loadDefinition.executor, PersistenceOperation.Load],
]);

/** The Persistence operation of a Registry `executor`, or undefined for a primitive with a synchronous output. */
export function persistenceOperationOf(executor: string): PersistenceOperation | undefined {
	return persistenceOperations.get(executor);
}

/** Target column kind of a Save / Load binding: Save target = bool, Load target = json. */
export function persistenceTargetKind(operation: PersistenceOperation): 'bool' | 'json' {
	return operation === PersistenceOperation.Save ? 'bool' : 'json';
}

// #endregion

// #region Catalog

/** Function Catalog categories and primitive names (the catalog list ends with an open `...`). */
export const functionCatalog: Readonly<Record<string, readonly string[]>> = Object.freeze({
	Math: Object.freeze(['Linear', 'Sin', 'Exp', 'Logistic', 'Noise']),
	State: Object.freeze(['Set', 'Add', 'Clamp', 'Toggle', 'Compare']),
	Input: Object.freeze(['Key', 'Axis', 'Pointer', 'Action']),
	Spatial: Object.freeze(['Move', 'Rotate', 'Scale', 'Distance']),
	Event: Object.freeze(['Trigger', 'Gate', 'Delay', 'Repeat']),
	Story: Object.freeze(['Dialogue', 'Choice', 'Branch', 'Flag']),
	Data: Object.freeze(['Query', 'Filter', 'Aggregate', 'Snapshot']),
	Persistence: Object.freeze(['Save', 'Load']),
});

/**
 * Primitives whose Function Definition Contract is specified and implemented in Code. Catalog
 * names without an entry here have no definition yet and are not completed.
 */
export const implementedFunctionPrimitives: readonly IFunctionPrimitiveDefinition[] = Object.freeze([
	linearDefinition, sinDefinition, expDefinition, logisticDefinition, noiseDefinition,
	setDefinition, addDefinition, clampDefinition, toggleDefinition, compareDefinition,
	keyDefinition, axisDefinition, pointerDefinition, actionDefinition,
	moveDefinition, rotateDefinition, scaleDefinition, distanceDefinition,
	triggerDefinition, gateDefinition, delayDefinition, repeatDefinition,
	dialogueDefinition, choiceDefinition, branchDefinition, flagDefinition,
	queryDefinition, filterDefinition, aggregateDefinition, snapshotDefinition,
	saveDefinition, loadDefinition,
]);

const implementedByExecutor: ReadonlyMap<string, IFunctionPrimitiveDefinition> = new Map(implementedFunctionPrimitives.map(definition => [definition.executor, definition]));

/** The Code Primitive selected by `executor` (Code Primitive Identity, 18. Executor Dispatch), if implemented. */
export function functionPrimitiveDefinitionOf(executor: string): IFunctionPrimitiveDefinition | undefined {
	return implementedByExecutor.get(executor);
}

/**
 * The Code Primitive `default` of a `constructor` / `parameters` element: used when the Registry entry gives no
 * default (15. Registry Conformance: absent default -> Code Primitive default).
 */
export function functionPrimitiveDefaultOf(executor: string, field: 'constructor' | 'parameters', name: string): unknown {
	return functionPrimitiveDefinitionOf(executor)?.[field].find(item => item.name === name)?.default;
}

/**
 * The text values a Code Primitive enumerates for one of its `constructor` elements (Catalog Primitive Rules: a text
 * selection value is one of the values the Primitive enumerates; any other value fails Evaluate). `undefined` when the
 * element is not an enumerated text value. The enumerations are the ones each Primitive validates against.
 */
export function functionPrimitiveConstructorValuesOf(executor: string, name: string): readonly string[] | undefined {
	return constructorEnumerations.get(executor)?.[name];
}

const constructorEnumerations: ReadonlyMap<string, Readonly<Record<string, readonly string[]>>> = new Map<string, Readonly<Record<string, readonly string[]>>>([
	[compareDefinition.executor, Object.freeze({ op: compareOperators })],
	[actionDefinition.executor, Object.freeze({ phase: actionPhases })],
	[filterDefinition.executor, Object.freeze({ op: compareOperators })],
	[aggregateDefinition.executor, Object.freeze({ op: aggregateOperators })],
]);

/**
 * The `executor` names that exist in Code, with each Code Primitive's Function Definition Contract, for
 * `function_registry` validation and Registry Conformance (15. Registry Conformance).
 */
export function createFunctionPrimitiveExecutorCatalog(): IFunctionExecutorCatalog {
	return createFunctionExecutorCatalog(implementedFunctionPrimitives);
}

// #endregion
