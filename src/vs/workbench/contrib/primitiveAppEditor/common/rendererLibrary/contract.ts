/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Renderer Library, language / framework independent Renderer Contract (renderer.library-contract)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (27. Primitive Renderer Catalog, 27. Renderer Library: Renderer Contract)
 *  Self-contained data: no import, so every language / framework implementation and runner can read the same contract.
 *--------------------------------------------------------------------------------------------*/

/** One input of a Core Renderer (`renderer_registry.inputs` element). */
export interface IRendererContractInput {
	readonly name: string;
	readonly kind: string;
}

/**
 * The Projection shape of a Core executor: its `kind` and, per Projection field, the value an unbound / null input takes.
 * A field whose default is `null` stays null; Sprite `asset` is null when unbound.
 */
export interface IRendererContractProjection {
	readonly kind: string;
	readonly defaults: Readonly<Record<string, unknown>>;
}

/** The Renderer Contract of one Core executor (27. Renderer Contract). */
export interface IRendererContract {
	/** `renderer_registry.executor` (Core Renderer Identity). */
	readonly executor: string;
	readonly name: string;
	readonly inputs: readonly IRendererContractInput[];
	readonly projection: IRendererContractProjection;
	/** Asset kinds an `asset` input accepts (any other kind is a Projection failure); empty when the executor has no asset input. */
	readonly assetKinds: readonly string[];
	/** Presentation semantics (framework independent; pixel exactness is not required). */
	readonly presentation: string;
}

/**
 * Projection failures (27. Renderer Contract). A failure is never completed with a default, 0, null or a JSON display; the
 * Renderer Binding is shown and reported as an error (the Editor keeps its whole-Canvas error display).
 */
export const rendererContractErrors: readonly string[] = Object.freeze([
	'type mismatch: a non-number or non-finite value for double, a non-bool for bool, a non-text for text',
	'an Asset bound to a state input',
	'an address bound to an asset input',
	'an Asset kind outside the executor asset kinds',
	'an Asset that cannot be resolved',
]);

/**
 * Canvas constants of the Presentation (Editor debugCanvasViewport has the same values): width / height in CSS pixels and
 * the world spacing of unplaced elements (Gauge / Text). The world origin is the Canvas centre. The Web has no camera
 * operation and uses the identity camera.
 */
export const rendererCanvas = Object.freeze({
	width: 640,
	height: 360,
	unplacedSpacing: 32,
	identityCamera: Object.freeze({ x: 0, y: 0, zoom: 1 }),
});

function inputs(list: readonly (readonly [string, string])[]): readonly IRendererContractInput[] {
	return Object.freeze(list.map(([name, kind]) => Object.freeze({ name, kind })));
}

/** The Core executors in Primitive Renderer Catalog order (Gauge / Sprite / Text). */
export const rendererContracts: readonly IRendererContract[] = Object.freeze([
	Object.freeze({
		executor: 'Gauge',
		name: 'gauge',
		inputs: inputs([['value', 'double']]),
		projection: Object.freeze({ kind: 'gauge', defaults: Object.freeze({ value: null }) }),
		assetKinds: Object.freeze([]),
		presentation: 'bar fill = clamp(value, 0, 1), null -> 0; value text = the value as a string, null -> no text; stacked from the origin in Renderer Binding order',
	}),
	Object.freeze({
		executor: 'Sprite',
		name: 'sprite',
		inputs: inputs([['position_x', 'double'], ['position_y', 'double'], ['scale', 'double'], ['visible', 'bool'], ['asset', 'asset']]),
		projection: Object.freeze({ kind: 'sprite', defaults: Object.freeze({ position_x: 0, position_y: 0, scale: 1, visible: true, asset: null }) }),
		assetKinds: Object.freeze(['image', 'sprite']),
		presentation: 'the Asset image at (position_x, position_y) scaled by scale; visible false -> hidden; asset null -> no image',
	}),
	Object.freeze({
		executor: 'Text',
		name: 'text',
		inputs: inputs([['value', 'text']]),
		projection: Object.freeze({ kind: 'text', defaults: Object.freeze({ value: null }) }),
		assetKinds: Object.freeze([]),
		presentation: 'the value as text, null -> empty; stacked from the origin in Renderer Binding order',
	}),
]);

/** Presentation semantics shared by every framework (vectors `expect.presentation`). */
export interface IRendererPresentationSemantics {
	readonly visible: boolean;
	/** Gauge bar fill ratio in 0..1. */
	readonly gauge_ratio?: number;
	/** Displayed text (Gauge value text, Text value). */
	readonly text?: string;
	/** World placement relative to the Canvas centre (identity camera) and the rendered scale. */
	readonly placement?: { readonly x: number; readonly y: number; readonly scale: number };
}

/** Gauge bar fill: clamp(value, 0, 1), null -> 0. */
export function gaugeFillRatio(value: number | null): number {
	return value === null ? 0 : Math.min(1, Math.max(0, value));
}
