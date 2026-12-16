/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Debug Viewer and runtime inspection (editor.debug-viewer)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (39. Debug Viewer)
 *  Boundary: App Editer.md (24. Runtime State); Editor UI.md (3, 14, 15)
 *--------------------------------------------------------------------------------------------*/

import { assertBoundaryFlow, BoundaryNode } from './authority.js';
import { DataEditorSelection, DataEditorTabs, DataEditorTarget, IDataEditorTab } from './dataEditor.js';
import { EnumRegistryIndex } from './enumRegistry.js';
import { validateEditorValue } from './editorControls.js';
import { IFunctionBindingAddress } from './functionBinding.js';
import { getRegistryDisplayText, normalizeRegistryUuid } from './registryIdentity.js';
import { gaugeFillRatio, rendererCanvas } from './rendererLibrary/contract.js';
import { IRendererProjection, RendererRuntime } from './rendererRuntime.js';
import { IRuntimeFrameInput, IRuntimeFrameResult, RuntimeLoop } from './runtimeLoop.js';
import { IRuntimeState, resolveRuntimeHandle } from './runtimeState.js';
import { ITableRegistryEntry, TableColumnKind } from './tableRegistry.js';

/**
 * ```text
 * Runtime Memory -> Debug Viewer -> Human Inspection
 *
 * Debug Viewer
 * |- Application Canvas       (Renderer Projection of the Next State)
 * |- Runtime State Projection (read-only view of `runtime:`)
 * |- Entity Selection         (Shared Selection Context -> Registry Driven Inspector)
 * |- Direct Manipulation      (Memory Handle write, never SQLite)
 * |- Camera                   (view transform of the canvas)
 * `- Preview                  (Runtime Loop stepping)
 * ```
 *
 * The Debug Viewer is an Editor Area Surface, never the Authority of Authoring Data
 * (`Debug Viewer -> selection / input / preview`; `Registry / Raw Data / Binding = Authority`).
 * It holds a Runtime State and Memory Handles only: it has no database reference, so a Direct
 * Manipulation or a Preview frame cannot become a SQLite write, and Frame State is not Persistent
 * Data. Selecting an Entity updates the Shared Selection Context by Row UUID identity; Display Labels
 * (Table / Column name, label) are derived from the Registry and are never read back as identity.
 */

export class DebugViewerError extends Error {
	constructor(message: string) {
		super(`Primitive App Editor debug viewer: ${message}`);
		this.name = 'DebugViewerError';
	}
}

// #region Editor Area placement

/** The Debug Viewer is one Editor Area Target per project; this fixed Identity keys its tab. */
export const debugViewerTabUuid = '00000000-0000-0000-0000-000000000001';

/** Open (or reuse) the Debug Viewer tab in the Editor Area: opening it again never adds a duplicate. */
export function openDebugViewerTab(tabs: DataEditorTabs): { readonly tab: IDataEditorTab; readonly reused: boolean } {
	return tabs.open(DataEditorTarget.DebugViewer, debugViewerTabUuid);
}

// #endregion

// #region Camera

export interface ICameraPoint {
	readonly x: number;
	readonly y: number;
}

export interface ICameraState {
	/** World point shown at the viewport centre. */
	readonly x: number;
	readonly y: number;
	readonly zoom: number;
}

export interface ICameraViewport {
	readonly width: number;
	readonly height: number;
}

const minZoom = 1 / 64;
const maxZoom = 64;

function finite(value: unknown, where: string): number {
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		throw new DebugViewerError(`${where} must be a finite number`);
	}
	return value;
}

/** View transform of the Application Canvas. Transient: it is not part of Runtime State or Authoring Data. */
export class DebugCamera {

	private current: ICameraState = Object.freeze({ x: 0, y: 0, zoom: 1 });

	get state(): ICameraState {
		return this.current;
	}

	pan(dx: number, dy: number): ICameraState {
		this.current = Object.freeze({ ...this.current, x: this.current.x + finite(dx, 'pan dx') / this.current.zoom, y: this.current.y + finite(dy, 'pan dy') / this.current.zoom });
		return this.current;
	}

	/** Multiplies the zoom by `factor`, clamped to the supported range. */
	zoomBy(factor: number): ICameraState {
		if (finite(factor, 'zoom factor') <= 0) {
			throw new DebugViewerError('zoom factor must be positive');
		}
		this.current = Object.freeze({ ...this.current, zoom: Math.min(maxZoom, Math.max(minZoom, this.current.zoom * factor)) });
		return this.current;
	}

	focus(point: ICameraPoint): ICameraState {
		this.current = Object.freeze({ ...this.current, x: finite(point.x, 'focus x'), y: finite(point.y, 'focus y') });
		return this.current;
	}

	reset(): ICameraState {
		this.current = Object.freeze({ x: 0, y: 0, zoom: 1 });
		return this.current;
	}

	worldToScreen(point: ICameraPoint, viewport: ICameraViewport): ICameraPoint {
		return Object.freeze({
			x: (point.x - this.current.x) * this.current.zoom + viewport.width / 2,
			y: (point.y - this.current.y) * this.current.zoom + viewport.height / 2,
		});
	}

	screenToWorld(point: ICameraPoint, viewport: ICameraViewport): ICameraPoint {
		return Object.freeze({
			x: (point.x - viewport.width / 2) / this.current.zoom + this.current.x,
			y: (point.y - viewport.height / 2) / this.current.zoom + this.current.y,
		});
	}
}

// #endregion

// #region Runtime State Projection

export interface IRuntimeStatePropertyView {
	readonly column_uuid: string;
	/** Column label / name (Display). */
	readonly label: string;
	readonly kind: TableColumnKind;
	readonly writable: boolean;
	readonly value: unknown;
}

export interface IRuntimeStateEntityView {
	/** Identity of the Entity. */
	readonly row_uuid: string;
	readonly table_uuid: string;
	/** Table label / name (Display). */
	readonly table: string;
	/** Primary Display: the first non-empty text property, else the table label. */
	readonly label: string;
	readonly properties: readonly IRuntimeStatePropertyView[];
}

/** Read-only snapshot of the `runtime:` structure for human inspection. */
export interface IRuntimeStateView {
	readonly time: number;
	readonly progress: number;
	readonly input: Readonly<Record<string, unknown>>;
	readonly entities: readonly IRuntimeStateEntityView[];
	readonly functions: readonly { readonly binding_uuid: string; readonly output: unknown }[];
	readonly events: readonly unknown[];
}

/** Runtime Memory -> Human Inspection. Pure read: neither the state nor the Registry is changed. */
export function projectRuntimeState(state: IRuntimeState, tables: readonly ITableRegistryEntry[]): IRuntimeStateView {
	const entities: IRuntimeStateEntityView[] = [];
	for (const [rowUuid, entity] of state.entities) {
		const table = tables.find(candidate => candidate.uuid === entity.table_uuid);
		if (!table) {
			throw new DebugViewerError(`table_registry has no table '${entity.table_uuid}' for entity '${rowUuid}' (Missing Definition)`);
		}
		const columns = [...table.columns].sort((a, b) => a.index - b.index);
		const properties = columns.map((column): IRuntimeStatePropertyView => Object.freeze({
			column_uuid: column.uuid,
			label: getRegistryDisplayText(column),
			kind: column.kind,
			writable: column.writable,
			value: entity.properties.get(column.uuid),
		}));
		const text = properties.find(property => property.kind === TableColumnKind.Text && typeof property.value === 'string' && property.value !== '');
		entities.push(Object.freeze({
			row_uuid: rowUuid,
			table_uuid: table.uuid,
			table: getRegistryDisplayText(table),
			label: text ? String(text.value) : getRegistryDisplayText(table),
			properties: Object.freeze(properties),
		}));
	}
	return Object.freeze({
		time: state.time,
		progress: state.progress,
		input: Object.freeze({ ...state.input }),
		entities: Object.freeze(entities),
		functions: Object.freeze([...state.functions].map(([binding_uuid, fn]) => Object.freeze({ binding_uuid, output: fn.output }))),
		events: Object.freeze([...state.events]),
	});
}

// #endregion

// #region Debug Viewer

export interface IDebugViewerSources {
	readonly state: IRuntimeState;
	readonly tables: readonly ITableRegistryEntry[];
	readonly enums: EnumRegistryIndex;
	/** Present when the Preview may step the Runtime Loop. */
	readonly loop?: RuntimeLoop;
	/** Present when the Application Canvas has Renderer Bindings to project. */
	readonly rendering?: RendererRuntime;
	/** Present when the Bottom Panel Runtime State producer is connected (it shows Direct Manipulation writes). */
	readonly output?: { manipulated(address: IFunctionBindingAddress, value: unknown): void };
}

/** One Renderer Projection on the Application Canvas, with the Entities its Memory Handles read. */
export interface IDebugCanvasItem extends IRendererProjection {
	readonly entities: readonly string[];
}

export interface IDebugCanvas {
	readonly camera: ICameraState;
	readonly items: readonly IDebugCanvasItem[];
}

/** Debug Viewer over a Runtime State (Editor Area Surface). */
export class DebugViewer {

	readonly camera = new DebugCamera();

	constructor(
		private readonly sources: IDebugViewerSources,
		private readonly selection: DataEditorSelection,
	) { }

	// Application Canvas

	/** Renderer Projection of the current (Next) State; read-only. */
	canvas(): IDebugCanvas {
		assertBoundaryFlow(BoundaryNode.Runtime, BoundaryNode.Memory);
		const rendering = this.sources.rendering;
		const items = rendering ? rendering.project().map((projection, index): IDebugCanvasItem => Object.freeze({
			...projection,
			entities: Object.freeze([...new Set(Object.values(rendering.bindings[index].handles).map(handle => handle.address.row_uuid))]),
		})) : [];
		return Object.freeze({ camera: this.camera.state, items: Object.freeze(items) });
	}

	// Runtime State Projection

	runtimeState(): IRuntimeStateView {
		return projectRuntimeState(this.sources.state, this.sources.tables);
	}

	// Entity Selection

	/** Selects an Entity by Row UUID; the same Shared Selection Context feeds the Registry Driven Inspector. */
	selectEntity(rowUuid: string): void {
		const uuid = normalizeRegistryUuid(rowUuid);
		const entity = this.sources.state.entities.get(uuid);
		if (!entity) {
			throw new DebugViewerError(`runtime state has no entity '${rowUuid}' (Missing Runtime Object)`);
		}
		this.selection.select({ uuid, table_uuid: entity.table_uuid });
	}

	/** Selects the Entity a Canvas item projects (the Row of its first Memory Handle). */
	selectCanvasItem(bindingUuid: string): void {
		const item = this.canvas().items.find(candidate => candidate.binding_uuid === normalizeRegistryUuid(bindingUuid));
		if (!item) {
			throw new DebugViewerError(`canvas has no renderer binding '${bindingUuid}'`);
		}
		if (item.entities.length === 0) {
			throw new DebugViewerError(`renderer binding '${bindingUuid}' reads no entity`);
		}
		this.selectEntity(item.entities[0]);
	}

	/**
	 * Selects the Renderer Binding a Canvas item projects (Projection Authority = Renderer Binding): the Shared
	 * Selection Context then shows that `renderer_binding` in the Registry Driven Inspector.
	 */
	selectRendererBinding(bindingUuid: string): void {
		const uuid = normalizeRegistryUuid(bindingUuid);
		if (!this.sources.rendering?.bindings.some(item => item.binding.uuid === uuid)) {
			throw new DebugViewerError(`canvas has no renderer binding '${bindingUuid}'`);
		}
		this.selection.select({ uuid });
	}

	/** Clears the Shared Selection Context. */
	clearSelection(): void {
		this.selection.select(undefined);
	}

	// Direct Manipulation

	/**
	 * Writes one entity property in Runtime Memory through its Memory Handle. The column must be writable
	 * and the value valid for its Kind; nothing reaches SQLite (Frame State != Persistent Data), and the
	 * next Preview frame may overwrite the value like any other Runtime State change.
	 */
	manipulate(address: IFunctionBindingAddress, value: unknown): void {
		const handle = resolveRuntimeHandle(this.sources.state, this.sources.tables, address, 'manipulate');
		if (!handle.column.writable) {
			throw new DebugViewerError(`column '${getRegistryDisplayText(handle.column)}' is not writable`);
		}
		const message = validateEditorValue(handle.column, value, this.sources.enums);
		if (message) {
			throw new DebugViewerError(`column '${getRegistryDisplayText(handle.column)}': ${message}`);
		}
		handle.set(value);
		this.sources.output?.manipulated(handle.address, value);
	}

	// Preview

	/** Steps the Runtime Loop by one frame (Input Capture -> Function Execute -> Next State). */
	preview(frame: IRuntimeFrameInput): IRuntimeFrameResult {
		if (!this.sources.loop) {
			throw new DebugViewerError('no Runtime Loop to preview');
		}
		return this.sources.loop.step(frame);
	}

	/** Preview step: one frame of {@link nextPreviewFrame} (no Input / Event). */
	previewStep(): IRuntimeFrameResult {
		return this.preview(nextPreviewFrame(this.sources.state));
	}

	/** Frame display: committed frame count and the Runtime State time / progress. */
	frame(): IDebugFrameView {
		return Object.freeze({ frame: this.sources.loop?.frames ?? 0, time: this.sources.state.time, progress: this.sources.state.progress, previewable: this.sources.loop !== undefined });
	}
}

// #endregion

// #region Workbench Surface model (editor.debug-viewer-surface)

/** Time advanced by one Preview step. */
export const previewTimeStep = 1;

/** Input Capture of a Preview step: time advances by {@link previewTimeStep}; progress is kept; no Input / Event. */
export function nextPreviewFrame(state: Pick<IRuntimeState, 'time' | 'progress'>): IRuntimeFrameInput {
	return Object.freeze({ time: state.time + previewTimeStep, progress: state.progress, input: Object.freeze({}), events: Object.freeze([]) });
}

export interface IDebugFrameView {
	/** Committed frames of the Runtime Loop (0 before the first Preview step). */
	readonly frame: number;
	readonly time: number;
	readonly progress: number;
	/** A Runtime Loop is connected, so Preview can step. */
	readonly previewable: boolean;
}

/**
 * UI Markers of the Debug Viewer Surface (Editor UI 19). `data-pae-item` reflects a UUID read only: a Canvas item its
 * `renderer_binding.uuid`, an Entity its Row UUID, a Direct Manipulation Control its column UUID (inside the Entity
 * element carrying the Row UUID). Camera pan / zoom Controls share a kind Marker and are told apart by their label.
 */
export const DEBUG_VIEWER_MARKERS = Object.freeze({
	canvas: 'editor.debug.canvas',
	canvasItem: 'editor.debug.canvas.item',
	camera: 'editor.debug.camera',
	cameraPan: 'editor.debug.camera.pan',
	cameraZoom: 'editor.debug.camera.zoom',
	cameraReset: 'editor.debug.camera.reset',
	entities: 'editor.debug.entities',
	entity: 'editor.debug.entity',
	manipulate: 'editor.debug.manipulate',
	previewStep: 'editor.debug.preview.step',
	frame: 'editor.debug.frame',
});

/**
 * Fixed viewport of the Application Canvas (CSS pixels); the Camera centre is its centre. Equal to the Renderer Contract
 * canvas constants (27. Renderer Library: Renderer Contract, renderer.library-contract).
 */
export const debugCanvasViewport: ICameraViewport = Object.freeze({ width: rendererCanvas.width, height: rendererCanvas.height });

/** Camera pan distance of one pan Control (screen pixels) and zoom factor of one zoom Control. */
export const debugCameraPanStep = 40;
export const debugCameraZoomStep = 1.25;

/** `data-pae-state` of the Camera: a read-only reflection of its view transform. */
export function cameraStateText(state: ICameraState): string {
	const round = (value: number) => Math.round(value * 1000) / 1000;
	return `x=${round(state.x)} y=${round(state.y)} zoom=${round(state.zoom)}`;
}

/** World spacing of Canvas items without a placement input (Gauge / Text), stacked from the world origin (Renderer Contract). */
const unplacedSpacing = rendererCanvas.unplacedSpacing;

export interface IDebugCanvasLayoutItem {
	readonly binding_uuid: string;
	readonly executor: string;
	/** Projection kind (`gauge` / `sprite` / `text`), or `unknown` for a projection outside the Catalog shapes. */
	readonly kind: string;
	/** Screen position (top-left) within {@link debugCanvasViewport}. */
	readonly left: number;
	readonly top: number;
	/** Rendered scale: Projection scale x Camera zoom. */
	readonly scale: number;
	readonly visible: boolean;
	/** Gauge ratio in 0..1 (value clamped), else undefined. */
	readonly gauge?: number;
	/** Display text from the projection (Text value, Gauge value); never a UUID. A Sprite has no text (it shows its image). */
	readonly text: string;
	/**
	 * Sprite: the image Resource of its Asset (the Host resolved `resource`, i.e. the Asset Editor image preview URI); absent
	 * when the Sprite has no Asset. The Asset source text is never shown in its place.
	 */
	readonly image?: string;
}

function projectionShape(output: unknown): { readonly kind: string; readonly record: Readonly<Record<string, unknown>> } {
	if (typeof output === 'object' && output !== null && typeof (output as { kind?: unknown }).kind === 'string') {
		return { kind: (output as { kind: string }).kind, record: output as Readonly<Record<string, unknown>> };
	}
	return { kind: 'unknown', record: {} };
}

/**
 * Lays the Canvas Projection out as Workbench DOM placement (App Editer 27 Application Canvas Projection). Pure:
 * reads the Projection and the Camera only. A Sprite is placed at its position / scale; a Gauge / Text has no
 * placement input and is stacked from the world origin in Renderer Binding order.
 */
export function layoutDebugCanvas(canvas: IDebugCanvas, viewport: ICameraViewport = debugCanvasViewport): readonly IDebugCanvasLayoutItem[] {
	const { x: cx, y: cy, zoom } = canvas.camera;
	let unplaced = 0;
	return Object.freeze(canvas.items.map((item): IDebugCanvasLayoutItem => {
		const { kind, record } = projectionShape(item.output);
		const sprite = kind === 'sprite';
		const world = sprite
			? { x: Number(record.position_x ?? 0), y: Number(record.position_y ?? 0) }
			: { x: 0, y: unplacedSpacing * unplaced++ };
		// Same transform as DebugCamera.worldToScreen, on the Camera state the canvas was projected with.
		const screen = { x: (world.x - cx) * zoom + viewport.width / 2, y: (world.y - cy) * zoom + viewport.height / 2 };
		const scale = (sprite ? Number(record.scale ?? 1) : 1) * zoom;
		let text = '';
		let gauge: number | undefined;
		let image: string | undefined;
		if (kind === 'gauge') {
			const value = record.value;
			gauge = gaugeFillRatio(typeof value === 'number' ? value : null);
			text = typeof value === 'number' ? String(value) : '';
		} else if (kind === 'text') {
			text = typeof record.value === 'string' ? record.value : '';
		} else if (sprite) {
			const asset = record.asset as { readonly resource?: unknown } | null | undefined;
			image = asset && typeof asset.resource === 'string' ? asset.resource : undefined;
		}
		return Object.freeze({
			binding_uuid: item.binding_uuid,
			executor: item.executor,
			kind,
			left: screen.x,
			top: screen.y,
			scale,
			visible: sprite ? record.visible !== false : true,
			...(gauge === undefined ? {} : { gauge }),
			text,
			...(image === undefined ? {} : { image }),
		});
	}));
}

/** Kinds a Direct Manipulation Control is offered for (a plain value Control); other Kinds are shown read only. */
export function isManipulableKind(kind: TableColumnKind): boolean {
	return kind === TableColumnKind.Int || kind === TableColumnKind.Double || kind === TableColumnKind.Bool || kind === TableColumnKind.Text;
}

/** Control text -> value of a Direct Manipulation for `kind` (number Kinds parse; an empty number is rejected by Kind validation). */
export function parseManipulationValue(kind: TableColumnKind, text: string | boolean): unknown {
	switch (kind) {
		case TableColumnKind.Bool: return text === true || text === 'true';
		case TableColumnKind.Int:
		case TableColumnKind.Double: {
			const trimmed = String(text).trim();
			return trimmed === '' ? trimmed : Number(trimmed);
		}
		default: return String(text);
	}
}

// #endregion

/** A Bottom Panel producer whose lifetime a Debug Viewer render owns (`RuntimeOutputProducer`). */
export interface IDebugViewerOwnedOutput {
	dispose(): void;
}

/** The outcome of `DebugViewerOutputOwnership.adopt`: an adopted render shows its Surface; a discarded one shows nothing. */
export type DebugViewerAdoption<T> = { readonly adopted: true; readonly output: T | undefined } | { readonly adopted: false };

/**
 * Debug Viewer Runtime Output Ownership (App Editer.md 39): every Debug Viewer render takes a generation, and a new
 * generation disposes the producer of every earlier one. After its Load a render calls `adopt`, which re-checks the
 * generation and the Project and connects / registers the producer synchronously (no await in between): a superseded
 * render, or one whose Project was switched / closed during Load, connects nothing and its Surface is not adopted. At
 * most one connected Debug Viewer producer exists, owned by the latest generation. Only Runtime Memory / producer
 * ownership is managed here; nothing writes Raw Data / SQLite. The Project switch / Close disconnect of every producer
 * (`workbench.runtime-output`) is unchanged and independent.
 */
export class DebugViewerOutputOwnership<T extends IDebugViewerOwnedOutput = IDebugViewerOwnedOutput> {

	private generation = 0;
	private owned: { readonly generation: number; readonly output: T } | undefined;

	/** The producer of the latest adopted render, if it is still owned. */
	get output(): T | undefined {
		return this.owned?.output;
	}

	/** Starts a render: advances the generation and disposes the producer owned by an earlier generation. */
	begin(): number {
		const generation = ++this.generation;
		this.release();
		return generation;
	}

	isCurrent(generation: number): boolean {
		return generation === this.generation;
	}

	/**
	 * Synchronously decides whether the render of `generation` is adopted: it must be the latest generation and its
	 * Project must still be the current one (`projectCurrent`). Only then is `connect` called (when given) and its
	 * producer registered as the one owned Debug Viewer producer.
	 */
	adopt(generation: number, projectCurrent: () => boolean, connect: (() => T) | undefined): DebugViewerAdoption<T> {
		if (!this.isCurrent(generation) || !projectCurrent()) {
			return { adopted: false };
		}
		this.release();
		const output = connect?.();
		if (output) {
			this.owned = { generation, output };
		}
		return { adopted: true, output };
	}

	/** Disposes the owned producer (e.g. the Debug Viewer is gone); a later `begin` starts a fresh generation. */
	release(): void {
		const owned = this.owned;
		this.owned = undefined;
		owned?.output.dispose();
	}
}
