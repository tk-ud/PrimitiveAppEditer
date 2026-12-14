/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library, TypeScript implementation modules (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Primitive Library, 17. Primitive Library Registry, 18. Executor Dispatch)
 *--------------------------------------------------------------------------------------------*/

import * as linearModule from './typescript/linear.js';
import * as sinModule from './typescript/sin.js';
import * as expModule from './typescript/exp.js';
import * as logisticModule from './typescript/logistic.js';
import * as noiseModule from './typescript/noise.js';
import * as setModule from './typescript/set.js';
import * as addModule from './typescript/add.js';
import * as clampModule from './typescript/clamp.js';
import * as toggleModule from './typescript/toggle.js';
import * as compareModule from './typescript/compare.js';
import * as keyModule from './typescript/key.js';
import * as axisModule from './typescript/axis.js';
import * as pointerModule from './typescript/pointer.js';
import * as actionModule from './typescript/action.js';
import * as moveModule from './typescript/move.js';
import * as rotateModule from './typescript/rotate.js';
import * as scaleModule from './typescript/scale.js';
import * as distanceModule from './typescript/distance.js';
import * as triggerModule from './typescript/trigger.js';
import * as gateModule from './typescript/gate.js';
import * as delayModule from './typescript/delay.js';
import * as repeatModule from './typescript/repeat.js';
import * as dialogueModule from './typescript/dialogue.js';
import * as choiceModule from './typescript/choice.js';
import * as branchModule from './typescript/branch.js';
import * as flagModule from './typescript/flag.js';
import * as queryModule from './typescript/query.js';
import * as filterModule from './typescript/filter.js';
import * as aggregateModule from './typescript/aggregate.js';
import * as snapshotModule from './typescript/snapshot.js';
import * as saveModule from './typescript/save.js';
import * as loadModule from './typescript/load.js';
import { IPrimitiveImplementation } from './typescript/support.js';

/** A TypeScript implementation module of the Library: its exports (Registry `symbol`) and its Code Primitive. */
export interface ITypescriptPrimitiveModule {
	readonly exports: Readonly<Record<string, unknown>>;
	readonly implementation: IPrimitiveImplementation;
	/** The Function Definition of the Code Primitive (Registry Validate compares it with contract.ts). */
	readonly definition: IPrimitiveImplementation['definition'];
}

function moduleOf(exports: Readonly<Record<string, unknown>>, implementation: IPrimitiveImplementation): ITypescriptPrimitiveModule {
	return Object.freeze({ exports, implementation, definition: implementation.definition });
}

/**
 * The TypeScript sources of the Library keyed by their Registry `path` (17. Primitive Library Registry). The Editor
 * Preview Dispatcher (18) reaches a Code Primitive only through Resolve (executor, typescript) -> path -> this module.
 */
export const typescriptPrimitiveModules: ReadonlyMap<string, ITypescriptPrimitiveModule> = new Map<string, ITypescriptPrimitiveModule>([
	['typescript/linear.ts', moduleOf(linearModule, linearModule.linearImplementation)],
	['typescript/sin.ts', moduleOf(sinModule, sinModule.sinImplementation)],
	['typescript/exp.ts', moduleOf(expModule, expModule.expImplementation)],
	['typescript/logistic.ts', moduleOf(logisticModule, logisticModule.logisticImplementation)],
	['typescript/noise.ts', moduleOf(noiseModule, noiseModule.noiseImplementation)],
	['typescript/set.ts', moduleOf(setModule, setModule.setImplementation)],
	['typescript/add.ts', moduleOf(addModule, addModule.addImplementation)],
	['typescript/clamp.ts', moduleOf(clampModule, clampModule.clampImplementation)],
	['typescript/toggle.ts', moduleOf(toggleModule, toggleModule.toggleImplementation)],
	['typescript/compare.ts', moduleOf(compareModule, compareModule.compareImplementation)],
	['typescript/key.ts', moduleOf(keyModule, keyModule.keyImplementation)],
	['typescript/axis.ts', moduleOf(axisModule, axisModule.axisImplementation)],
	['typescript/pointer.ts', moduleOf(pointerModule, pointerModule.pointerImplementation)],
	['typescript/action.ts', moduleOf(actionModule, actionModule.actionImplementation)],
	['typescript/move.ts', moduleOf(moveModule, moveModule.moveImplementation)],
	['typescript/rotate.ts', moduleOf(rotateModule, rotateModule.rotateImplementation)],
	['typescript/scale.ts', moduleOf(scaleModule, scaleModule.scaleImplementation)],
	['typescript/distance.ts', moduleOf(distanceModule, distanceModule.distanceImplementation)],
	['typescript/trigger.ts', moduleOf(triggerModule, triggerModule.triggerImplementation)],
	['typescript/gate.ts', moduleOf(gateModule, gateModule.gateImplementation)],
	['typescript/delay.ts', moduleOf(delayModule, delayModule.delayImplementation)],
	['typescript/repeat.ts', moduleOf(repeatModule, repeatModule.repeatImplementation)],
	['typescript/dialogue.ts', moduleOf(dialogueModule, dialogueModule.dialogueImplementation)],
	['typescript/choice.ts', moduleOf(choiceModule, choiceModule.choiceImplementation)],
	['typescript/branch.ts', moduleOf(branchModule, branchModule.branchImplementation)],
	['typescript/flag.ts', moduleOf(flagModule, flagModule.flagImplementation)],
	['typescript/query.ts', moduleOf(queryModule, queryModule.queryImplementation)],
	['typescript/filter.ts', moduleOf(filterModule, filterModule.filterImplementation)],
	['typescript/aggregate.ts', moduleOf(aggregateModule, aggregateModule.aggregateImplementation)],
	['typescript/snapshot.ts', moduleOf(snapshotModule, snapshotModule.snapshotImplementation)],
	['typescript/save.ts', moduleOf(saveModule, saveModule.saveImplementation)],
	['typescript/load.ts', moduleOf(loadModule, loadModule.loadImplementation)],
]);
