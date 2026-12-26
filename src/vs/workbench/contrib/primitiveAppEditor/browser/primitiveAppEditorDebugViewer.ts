/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Debug Viewer Workbench Surface (editor.debug-viewer-surface)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (39. Debug Viewer / Debug Viewer Tab, 27. Application Canvas Projection)
 *  Boundary: App Editer.md (24. Runtime State, 27. Primitive Renderer Catalog, 33. Runtime Authority);
 *  Editor UI.md (14. Debug Viewer and Bottom Panel, 15. UI Responsibility Boundary, 19. UI Marker Regulation)
 *--------------------------------------------------------------------------------------------*/

import { $, append, clearNode, isHTMLInputElement } from '../../../../base/browser/dom.js';
import { localize } from '../../../../nls.js';
import {
	cameraStateText, DEBUG_VIEWER_MARKERS, IDebugCanvas, debugCameraPanStep, debugCameraZoomStep, debugCanvasViewport, DebugViewer,
	IRuntimeStateEntityView, IRuntimeStatePropertyView, isManipulableKind, layoutDebugCanvas, parseManipulationValue,
} from '../common/debugViewer.js';
import { formatRuntimeValue } from '../common/runtimeValueText.js';
import { TableColumnKind } from '../common/tableRegistry.js';

/** Workbench callbacks of a rendered Debug Viewer. */
export interface IDebugViewerHost {
	/** Display label (Registry name / label) of the Renderer a Canvas item projects; never a UUID. */
	rendererLabel(rendererUuid: string): string;
	/** Load diagnostics shown on the Surface (e.g. a rejected Execution Plan: Preview is then unavailable). */
	readonly diagnostics: readonly string[];
	/** A frame / Renderer error text with the display names of its UUIDs (Editor UI 14. Diagnostic Target Display). */
	describeDiagnostic(message: string): string;
	/** A rejected Debug Viewer operation (diagnostic text, Bottom Panel Diagnostics). */
	report(message: string): void;
}

function iconButton(parent: HTMLElement, icon: string, label: string, marker: string): HTMLButtonElement {
	return append(parent, $(`button.pae-icon-button.codicon.codicon-${icon}`, { type: 'button', title: label, 'aria-label': label, 'data-pae-marker': marker })) as HTMLButtonElement;
}

function messageOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/**
 * Renders the Debug Viewer (App Editer 39): the Application Canvas as Workbench DOM items of the Primitive Renderer
 * Catalog Projection, the Camera, the Runtime State Projection with Entity Selection and Direct Manipulation, and
 * Preview stepping with the frame display. Every operation goes through {@link DebugViewer}: Runtime Memory only,
 * never Raw Data / SQLite (Debug Viewer -> selection / input / preview; Registry / Raw Data / Binding = Authority).
 */
export function appendDebugViewer(parent: HTMLElement, viewer: DebugViewer, host: IDebugViewerHost): void {
	const root = append(parent, $('.pae-debug-viewer'));
	append(root, $('h2', undefined, localize('primitiveAppEditor.debugViewer', "Debug Viewer")));
	for (const diagnostic of host.diagnostics) {
		append(root, $('.pae-error', undefined, diagnostic));
	}

	// Preview + frame display.
	const preview = append(root, $('.pae-debug-preview'));
	const step = iconButton(preview, 'debug-step-over', localize('primitiveAppEditor.debug.previewStep', "Preview Step"), DEBUG_VIEWER_MARKERS.previewStep);
	const frame = append(preview, $('span.pae-debug-frame', { 'data-pae-marker': DEBUG_VIEWER_MARKERS.frame }));
	const frameMessage = append(preview, $('span.pae-error'));

	// Camera.
	const camera = append(root, $('.pae-debug-camera', { 'data-pae-marker': DEBUG_VIEWER_MARKERS.camera }));
	const pans: readonly (readonly [string, string, number, number])[] = [
		['arrow-left', localize('primitiveAppEditor.debug.panLeft', "Pan Left"), -debugCameraPanStep, 0],
		['arrow-right', localize('primitiveAppEditor.debug.panRight', "Pan Right"), debugCameraPanStep, 0],
		['arrow-up', localize('primitiveAppEditor.debug.panUp', "Pan Up"), 0, -debugCameraPanStep],
		['arrow-down', localize('primitiveAppEditor.debug.panDown', "Pan Down"), 0, debugCameraPanStep],
	];
	for (const [icon, label, dx, dy] of pans) {
		iconButton(camera, icon, label, DEBUG_VIEWER_MARKERS.cameraPan).addEventListener('click', () => { viewer.camera.pan(dx, dy); renderCanvas(); });
	}
	iconButton(camera, 'zoom-in', localize('primitiveAppEditor.debug.zoomIn', "Zoom In"), DEBUG_VIEWER_MARKERS.cameraZoom).addEventListener('click', () => { viewer.camera.zoomBy(debugCameraZoomStep); renderCanvas(); });
	iconButton(camera, 'zoom-out', localize('primitiveAppEditor.debug.zoomOut', "Zoom Out"), DEBUG_VIEWER_MARKERS.cameraZoom).addEventListener('click', () => { viewer.camera.zoomBy(1 / debugCameraZoomStep); renderCanvas(); });
	iconButton(camera, 'discard', localize('primitiveAppEditor.debug.resetCamera', "Reset Camera"), DEBUG_VIEWER_MARKERS.cameraReset).addEventListener('click', () => { viewer.camera.reset(); renderCanvas(); });

	// Application Canvas.
	const canvas = append(root, $('.pae-debug-canvas', { 'data-pae-marker': DEBUG_VIEWER_MARKERS.canvas, role: 'list' }));
	canvas.style.width = `${debugCanvasViewport.width}px`;
	canvas.style.height = `${debugCanvasViewport.height}px`;

	// Runtime State Projection (Entities, Direct Manipulation).
	append(root, $('h3', undefined, localize('primitiveAppEditor.debug.runtimeState', "Runtime State")));
	const entities = append(root, $('ul', { 'data-pae-marker': DEBUG_VIEWER_MARKERS.entities }));

	const renderFrame = () => {
		const view = viewer.frame();
		frame.textContent = localize('primitiveAppEditor.debug.frame', "Frame {0} · time {1} · progress {2}", view.frame, view.time, view.progress);
		step.disabled = !view.previewable;
	};

	const renderCanvas = () => {
		clearNode(canvas);
		let projection: IDebugCanvas;
		try {
			projection = viewer.canvas();
		} catch (error) {
			append(canvas, $('.pae-error', undefined, host.describeDiagnostic(messageOf(error))));
			return;
		}
		camera.setAttribute('data-pae-state', cameraStateText(projection.camera));
		for (const item of layoutDebugCanvas(projection)) {
			const label = host.rendererLabel(projection.items.find(candidate => candidate.binding_uuid === item.binding_uuid)!.renderer_uuid);
			const element = append(canvas, $(`.pae-debug-canvas-item.pae-debug-${item.kind}`, {
				role: 'listitem', tabIndex: 0, title: label, 'aria-label': item.text ? `${label}: ${item.text}` : label,
				'data-pae-marker': DEBUG_VIEWER_MARKERS.canvasItem, 'data-pae-item': item.binding_uuid,
			}));
			element.style.left = `${item.left}px`;
			element.style.top = `${item.top}px`;
			element.style.transform = `scale(${item.scale})`;
			element.style.display = item.visible ? '' : 'none';
			if (item.gauge !== undefined) {
				const bar = append(element, $('.pae-debug-gauge-bar'));
				bar.style.width = `${item.gauge * 100}%`;
			}
			if (item.image !== undefined) {
				// Sprite: the Asset image through the Asset Editor image preview URI (never the Asset source text).
				append(element, $('img.pae-debug-sprite-image', { src: item.image, alt: label, draggable: 'false' }));
			} else {
				append(element, $('span.pae-label', undefined, item.text || label));
			}
			element.addEventListener('click', () => {
				try {
					viewer.selectRendererBinding(item.binding_uuid);
				} catch (error) {
					host.report(messageOf(error));
				}
			});
		}
	};

	const renderProperty = (parentElement: HTMLElement, entity: IRuntimeStateEntityView, property: IRuntimeStatePropertyView) => {
		const row = append(parentElement, $('div.pae-field'));
		append(row, $('label', undefined, property.label));
		if (!property.writable || !isManipulableKind(property.kind)) {
			append(row, $('span', undefined, formatRuntimeValue(property.value)));
			return;
		}
		const message = append(row, $('span.pae-error'));
		const apply = (value: string | boolean) => {
			message.textContent = '';
			try {
				viewer.manipulate({ table_uuid: entity.table_uuid, row_uuid: entity.row_uuid, column_uuid: property.column_uuid }, parseManipulationValue(property.kind, value));
			} catch (error) {
				message.textContent = messageOf(error);
				return;
			}
			renderCanvas();
		};
		const control = property.kind === TableColumnKind.Bool
			? $('input', { type: 'checkbox', 'aria-label': property.label, 'data-pae-marker': DEBUG_VIEWER_MARKERS.manipulate, 'data-pae-item': property.column_uuid }) as HTMLInputElement
			: $('input', { type: property.kind === TableColumnKind.Text ? 'text' : 'number', 'aria-label': property.label, 'data-pae-marker': DEBUG_VIEWER_MARKERS.manipulate, 'data-pae-item': property.column_uuid }) as HTMLInputElement;
		row.insertBefore(control, message);
		if (property.kind === TableColumnKind.Bool) {
			control.checked = property.value === true;
			control.addEventListener('change', () => apply(control.checked));
		} else {
			control.value = property.value === undefined || property.value === null ? '' : String(property.value);
			control.addEventListener('change', () => apply(control.value));
		}
	};

	const renderEntities = () => {
		clearNode(entities);
		for (const entity of viewer.runtimeState().entities) {
			const item = append(entities, $('li', { tabIndex: 0, 'data-pae-marker': DEBUG_VIEWER_MARKERS.entity, 'data-pae-item': entity.row_uuid }));
			append(item, $('span.pae-label', undefined, `${entity.table} · ${entity.label}`));
			// Entity Selection; a Direct Manipulation Control inside the Entity does not change the Selection.
			item.addEventListener('click', event => {
				if (!isHTMLInputElement(event.target)) {
					viewer.selectEntity(entity.row_uuid);
				}
			});
			const properties = append(item, $('.pae-debug-properties'));
			for (const property of entity.properties) {
				renderProperty(properties, entity, property);
			}
		}
	};

	step.addEventListener('click', () => {
		frameMessage.textContent = '';
		try {
			viewer.previewStep();
		} catch (error) {
			// The rejected frame is also reported by the connected Bottom Panel producer; the state is unchanged.
			frameMessage.textContent = host.describeDiagnostic(messageOf(error));
		}
		renderFrame();
		renderCanvas();
		renderEntities();
	});

	renderFrame();
	renderCanvas();
	renderEntities();
}
