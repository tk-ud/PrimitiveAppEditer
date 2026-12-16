/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Renderer Catalog (renderer.primitive-catalog)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (27. Primitive Renderer Catalog)
 *  Boundary: App Editer.md (27. Application Canvas Projection, 28. renderer_registry, 29. Asset, 34. Boundary Rules)
 *--------------------------------------------------------------------------------------------*/

import { hasKey } from '../../../../base/common/types.js';
import { IRendererRegistryEntryInput, IRendererRegistryInput } from './rendererRegistry.js';
import { rendererContracts } from './rendererLibrary/contract.js';
import {
	IRendererLibraryRegistryDiagnostic, rendererLibraryRegistry, rendererLibraryTypescriptModules, resolveRendererProjectionImplementation,
	validateRendererLibraryRegistry,
} from './rendererLibrary/registry.js';
import { rendererLibraryResources } from './rendererLibrary/rendererLibraryResources.js';
import { IRendererAssetDescriptor, RendererInput, RendererProjectionError } from './rendererLibrary/projection/typescript/support.js';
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
 *
 * renderer.library-contract: the Projection implementations live in the Renderer Library
 * (`rendererLibrary/projection/typescript/`, 27. Renderer Library); this module keeps the Catalog definitions, the public
 * exports and the Editor Load / Projection results, and resolves each executor through the Renderer Library Registry.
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

// #region Library adapter

function setOwn<T>(target: Record<string, T>, name: string, value: T): void {
	// defineProperty keeps any accepted input name (e.g. `__proto__`) as an own data property.
	Object.defineProperty(target, name, { value, enumerable: true, writable: true, configurable: true });
}

/**
 * The Editor Catalog implementation of a Core executor: the Renderer Library TypeScript Projection (27. Renderer Library)
 * resolved through the Renderer Library Registry for the editor environment. The Renderer Runtime inputs are handed over
 * as Library inputs (state value -> `{ value }`, resolved Asset -> `{ asset_uuid }` with the Asset descriptor and its
 * Host resolved `resource`); a Library Projection failure is a {@link RendererRuntimeError}.
 */
function libraryRenderer(executor: string): IRendererImplementation {
	const projection = resolveRendererProjectionImplementation(executor, 'editor');
	if (!projection) {
		throw new RendererRuntimeError(`Renderer Library has no editor projection for '${executor}'`);
	}
	return Object.freeze({
		executor,
		project: (inputs: Readonly<Record<string, IRendererProjectionInput>>): unknown => {
			const libraryInputs: Record<string, RendererInput> = {};
			const assets = new Map<string, IRendererAssetDescriptor>();
			for (const name of Object.keys(inputs)) {
				const input = inputs[name];
				if (hasKey(input, { asset: true })) {
					setOwn(libraryInputs, name, Object.freeze({ asset_uuid: input.asset.uuid }));
					if (typeof input.resource === 'string') {
						assets.set(input.asset.uuid, Object.freeze({ uuid: input.asset.uuid, kind: input.asset.kind, source: input.asset.source, resource: input.resource }));
					}
				} else {
					setOwn(libraryInputs, name, Object.freeze({ value: input.value }));
				}
			}
			try {
				return projection.project(Object.freeze(libraryInputs), { resolveAsset: uuid => assets.get(uuid) });
			} catch (error) {
				if (error instanceof RendererProjectionError) {
					throw new RendererRuntimeError(error.message);
				}
				throw error;
			}
		},
	});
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

export const gaugeRenderer: IRendererImplementation = libraryRenderer(gaugeRendererDefinition.executor);

// #endregion

// #region Sprite

/**
 * The Asset reference of a Sprite projection: Asset identity, kind (image | sprite), the Working Directory relative source
 * and the Host resolved display `resource` (the Asset Editor image preview URI); never display text derived from the UUID.
 */
export interface ISpriteProjectionAsset {
	readonly uuid: string;
	readonly kind: string;
	readonly source: string;
	readonly resource: string;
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

export const spriteRenderer: IRendererImplementation = libraryRenderer(spriteRendererDefinition.executor);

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

export const textRenderer: IRendererImplementation = libraryRenderer(textRendererDefinition.executor);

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

// #region Renderer Library Registry Validate (renderer.library-contract)

/**
 * Registry Validate of the Core Renderer Library (27. Renderer Library Registry) on the real Registry, Library Resource,
 * contract.ts and this Catalog's definitions. A non-empty result rejects the Build (Renderer Validate precondition).
 */
export function validateCoreRendererLibrary(): readonly IRendererLibraryRegistryDiagnostic[] {
	return validateRendererLibraryRegistry(rendererLibraryRegistry, {
		resources: rendererLibraryResources,
		catalogExecutors: primitiveRendererDefinitions.map(definition => definition.executor),
		contracts: rendererContracts,
		definitions: primitiveRendererDefinitions,
		typescriptModules: rendererLibraryTypescriptModules,
	});
}

// #endregion
