/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Renderer Catalog (renderer.primitive-catalog)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (27. Primitive Renderer Catalog)
 *  Boundary: App Editer.md (27. Application Canvas Projection, 28. renderer_registry, 29. Asset, 34. Boundary Rules)
 *--------------------------------------------------------------------------------------------*/

import { hasKey } from '../../../../base/common/types.js';
import { IAsset } from './assetRegistry.js';
import { IRendererRegistryEntryInput, IRendererRegistryInput } from './rendererRegistry.js';
import {
	createRendererExecutorCatalog,
	IRendererExecutorCatalog,
	IRendererImplementation,
	IRendererProjectionInput,
	RendererRuntimeError,
} from './rendererRuntime.js';

/**
 * `Renderer Primitive = Code`. Like the Function Primitives (App Editer.md 16 / 17), the Renderer implementations
 * are built into the Editor; `renderer_registry.executor` only names one of them. There is no path that
 * loads a Renderer implementation from a program in the Working Directory, so an executor that is not
 * in this Catalog is rejected at Runtime Load by {@link RendererRuntime.build}.
 *
 * ```text
 * Gauge   inputs: value (double)                                                -> bar display of a number
 * Sprite  inputs: position_x / position_y / scale / visible (double / bool), asset -> placement display of an Asset
 * Text    inputs: value (text)                                                  -> text display
 * ```
 *
 * A Projection is a plain, frozen description of what to draw (`Renderer -> Projection`). Drawing it as
 * Workbench DOM on the Application Canvas belongs to the Debug Viewer surface, not to this Catalog.
 */

// #region Contract

/** One Renderer Primitive implemented in Code: its Registry `executor` and declared inputs. */
export interface IRendererPrimitiveDefinition {
	readonly name: string;
	/** Registry `executor`: the Catalog implementation name. */
	readonly executor: string;
	readonly inputs: readonly IRendererRegistryInput[];
}

/** The Registry input of a primitive definition (`renderer_registry` row without uuid / created_at). */
export function toRendererRegistryEntryInput(definition: IRendererPrimitiveDefinition, index: number): IRendererRegistryEntryInput {
	return {
		index,
		name: definition.name,
		executor: definition.executor,
		inputs: definition.inputs,
	};
}

function freezeInputs(inputs: readonly IRendererRegistryInput[]): readonly IRendererRegistryInput[] {
	return Object.freeze(inputs.map(input => Object.freeze({ ...input })));
}

// #endregion

// #region Input reading

function ownInput(inputs: Readonly<Record<string, IRendererProjectionInput>>, name: string): IRendererProjectionInput | undefined {
	return Object.prototype.hasOwnProperty.call(inputs, name) ? inputs[name] : undefined;
}

/** A bound state value; `undefined` when the input is unbound or the state value is null. */
function stateValue(executor: string, inputs: Readonly<Record<string, IRendererProjectionInput>>, name: string): unknown {
	const input = ownInput(inputs, name);
	if (input === undefined) {
		return undefined;
	}
	if (!hasKey(input, { value: true })) {
		throw new RendererRuntimeError(`${executor}: input '${name}' must be bound to a Runtime State address, not an Asset`);
	}
	return input.value === null ? undefined : input.value;
}

function readDouble(executor: string, inputs: Readonly<Record<string, IRendererProjectionInput>>, name: string, fallback: number | null): number | null {
	const value = stateValue(executor, inputs, name);
	if (value === undefined) {
		return fallback;
	}
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		throw new RendererRuntimeError(`${executor}: input '${name}' must be a finite double`);
	}
	return value;
}

function readBool(executor: string, inputs: Readonly<Record<string, IRendererProjectionInput>>, name: string, fallback: boolean): boolean {
	const value = stateValue(executor, inputs, name);
	if (value === undefined) {
		return fallback;
	}
	if (typeof value !== 'boolean') {
		throw new RendererRuntimeError(`${executor}: input '${name}' must be a bool`);
	}
	return value;
}

function readText(executor: string, inputs: Readonly<Record<string, IRendererProjectionInput>>, name: string): string | null {
	const value = stateValue(executor, inputs, name);
	if (value === undefined) {
		return null;
	}
	if (typeof value !== 'string') {
		throw new RendererRuntimeError(`${executor}: input '${name}' must be text`);
	}
	return value;
}

function readAsset(executor: string, inputs: Readonly<Record<string, IRendererProjectionInput>>, name: string): IAsset | null {
	const input = ownInput(inputs, name);
	if (input === undefined) {
		return null;
	}
	if (!hasKey(input, { asset: true })) {
		throw new RendererRuntimeError(`${executor}: input '${name}' must be bound to an Asset (asset_uuid)`);
	}
	return input.asset;
}

// #endregion

// #region Gauge

export const enum RendererProjectionKind {
	Gauge = 'gauge',
	Sprite = 'sprite',
	Text = 'text',
}

/** Bar display of a number. `value` is null when unbound or the state value is null. */
export interface IGaugeProjection {
	readonly kind: RendererProjectionKind.Gauge;
	readonly value: number | null;
}

export const gaugeRendererDefinition: IRendererPrimitiveDefinition = Object.freeze({
	name: 'gauge',
	executor: 'Gauge',
	inputs: freezeInputs([{ name: 'value', kind: 'double' }]),
});

export const gaugeRenderer: IRendererImplementation = Object.freeze({
	executor: gaugeRendererDefinition.executor,
	project: (inputs: Readonly<Record<string, IRendererProjectionInput>>): IGaugeProjection => Object.freeze({
		kind: RendererProjectionKind.Gauge,
		value: readDouble('Gauge', inputs, 'value', null),
	}),
});

// #endregion

// #region Sprite

/** The Asset reference of a Sprite projection (Asset identity and source; never display text derived from the UUID). */
export interface ISpriteProjectionAsset {
	readonly uuid: string;
	readonly kind: string;
	readonly source: string;
}

/**
 * Placement display of an Asset. Unbound placement inputs take neutral values
 * (position 0, scale 1, visible true); `asset` is null when unbound.
 */
export interface ISpriteProjection {
	readonly kind: RendererProjectionKind.Sprite;
	readonly position_x: number;
	readonly position_y: number;
	readonly scale: number;
	readonly visible: boolean;
	readonly asset: ISpriteProjectionAsset | null;
}

export const spriteRendererDefinition: IRendererPrimitiveDefinition = Object.freeze({
	name: 'sprite',
	executor: 'Sprite',
	inputs: freezeInputs([
		{ name: 'position_x', kind: 'double' },
		{ name: 'position_y', kind: 'double' },
		{ name: 'scale', kind: 'double' },
		{ name: 'visible', kind: 'bool' },
		{ name: 'asset', kind: 'asset' },
	]),
});

export const spriteRenderer: IRendererImplementation = Object.freeze({
	executor: spriteRendererDefinition.executor,
	project: (inputs: Readonly<Record<string, IRendererProjectionInput>>): ISpriteProjection => {
		const asset = readAsset('Sprite', inputs, 'asset');
		return Object.freeze({
			kind: RendererProjectionKind.Sprite,
			position_x: readDouble('Sprite', inputs, 'position_x', 0)!,
			position_y: readDouble('Sprite', inputs, 'position_y', 0)!,
			scale: readDouble('Sprite', inputs, 'scale', 1)!,
			visible: readBool('Sprite', inputs, 'visible', true),
			asset: asset ? Object.freeze({ uuid: asset.uuid, kind: asset.kind, source: asset.source }) : null,
		});
	},
});

// #endregion

// #region Text

/** Text display. `value` is null when unbound or the state value is null. */
export interface ITextProjection {
	readonly kind: RendererProjectionKind.Text;
	readonly value: string | null;
}

export const textRendererDefinition: IRendererPrimitiveDefinition = Object.freeze({
	name: 'text',
	executor: 'Text',
	inputs: freezeInputs([{ name: 'value', kind: 'text' }]),
});

export const textRenderer: IRendererImplementation = Object.freeze({
	executor: textRendererDefinition.executor,
	project: (inputs: Readonly<Record<string, IRendererProjectionInput>>): ITextProjection => Object.freeze({
		kind: RendererProjectionKind.Text,
		value: readText('Text', inputs, 'value'),
	}),
});

// #endregion

// #region Catalog

export type IPrimitiveRendererProjection = IGaugeProjection | ISpriteProjection | ITextProjection;

/** The Renderer Primitives built into the Editor, in specification order. */
export const primitiveRendererDefinitions: readonly IRendererPrimitiveDefinition[] = Object.freeze([
	gaugeRendererDefinition,
	spriteRendererDefinition,
	textRendererDefinition,
]);

export const primitiveRenderers: readonly IRendererImplementation[] = Object.freeze([
	gaugeRenderer,
	spriteRenderer,
	textRenderer,
]);

/**
 * The Primitive Renderer Catalog: the only Renderer executors that exist in Code. Passed to
 * `loadRendererRuntime` / `RendererRuntime.build`; any other `renderer_registry.executor` rejects at Load.
 */
export function createPrimitiveRendererExecutorCatalog(): IRendererExecutorCatalog {
	return createRendererExecutorCatalog(primitiveRenderers);
}

// #endregion
