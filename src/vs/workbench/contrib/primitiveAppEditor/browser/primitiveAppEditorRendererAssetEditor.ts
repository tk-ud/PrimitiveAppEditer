/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Renderer Editor Tab / Asset Editor Tab (editor.renderer-asset-editor)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (39. Renderer Editor Tab, Asset Editor Tab)
 *  Boundary: App Editer.md (27, 28, 29, 39. Tab / Inspector Property Boundary), Editor UI.md (10, 12, 15, 19. UI Marker Regulation)
 *--------------------------------------------------------------------------------------------*/

import { $, append } from '../../../../base/browser/dom.js';
import { localize } from '../../../../nls.js';
import { AssetPreviewKind, IAssetEditorView, IAssetPreview } from '../common/assetEditor.js';
import { DataEditorSelection } from '../common/dataEditor.js';
import { IRendererEditorView, RendererEditorModel, RendererInputState } from '../common/rendererEditor.js';

/**
 * UI Markers of the Renderer Editor / Asset Editor Tabs (Editor UI 19). An input has no UUID: it is identified by
 * its name, unique within the Renderer. The Renderer / Asset UUID is never displayed.
 */
export const RENDERER_EDITOR_MARKERS = Object.freeze({
	title: 'editor.renderer.title',
	executor: 'editor.renderer.executor',
	inputs: 'editor.renderer.inputs',
	input: 'editor.renderer.input',
	addInput: 'editor.renderer.add-input',
	removeInput: 'editor.renderer.remove-input',
	moveInput: 'editor.renderer.move-input',
});

export const ASSET_EDITOR_MARKERS = Object.freeze({
	title: 'editor.asset.title',
	definition: 'editor.asset.definition',
	preview: 'editor.asset.preview',
});

function iconButton(parent: HTMLElement, icon: string, label: string, marker: string, options: { readonly destructive?: boolean; readonly disabled?: boolean } = {}): HTMLButtonElement {
	const button = append(parent, $(`button.pae-icon-button.codicon.codicon-${icon}${options.destructive ? '.pae-destructive' : ''}`, {
		type: 'button', title: label, 'aria-label': label, 'data-pae-marker': marker,
	})) as HTMLButtonElement;
	button.disabled = options.disabled === true;
	return button;
}

// #region Renderer Editor

/** Workbench callbacks of a rendered Renderer Editor Tab. */
export interface IRendererEditorHost {
	/** The Shared Selection Context: selecting the Renderer updates the Inspector (name / label are edited there). */
	readonly selection: DataEditorSelection;
	/** Workbench Quick Pick of the Catalog input to add. */
	pick(title: string, choices: readonly { readonly label: string; readonly description?: string; readonly value: string }[]): Promise<string | undefined>;
	/** A structural edit changed the Registry: surfaces re-read it. */
	changed(): void;
	/** A rejected Mutation (diagnostic text). */
	report(message: string): void;
}

function inputDescription(input: IRendererEditorView['inputs'][number]): string {
	const parts = [input.kind];
	if (input.state === RendererInputState.KindMismatch) {
		parts.push(localize('primitiveAppEditor.rendererEditor.kindMismatch', "kind differs from the Catalog"));
	} else if (input.state === RendererInputState.Unknown) {
		parts.push(localize('primitiveAppEditor.rendererEditor.unknownInput', "not read by the executor"));
	}
	if (input.bindings > 0) {
		parts.push(localize('primitiveAppEditor.rendererEditor.bound', "bound by {0}", input.bindings));
	}
	return parts.join(' · ');
}

/**
 * Renders the Renderer Editor Tab of one Renderer (App Editer 39): the executor and the `inputs` structure with
 * add (a Catalog input not yet present) / remove / reorder Icon Buttons. The Renderer's name / label are edited in
 * the Registry Driven Inspector; Binding values are edited in the Inspector Binding Section (Editor UI 12).
 */
export function appendRendererEditor(parent: HTMLElement, view: IRendererEditorView, model: RendererEditorModel, host: IRendererEditorHost): void {
	const title = append(parent, $('h2', { tabIndex: 0, 'data-pae-marker': RENDERER_EDITOR_MARKERS.title }, view.label));
	title.addEventListener('click', () => host.selection.select(Object.freeze({ uuid: view.uuid })));

	const run = async (button: HTMLButtonElement, work: () => Promise<unknown>) => {
		if (button.disabled) {
			return;
		}
		button.disabled = true;
		try {
			await work();
		} catch (error) {
			button.disabled = false;
			host.report(error instanceof Error ? error.message : String(error));
			return;
		}
		host.changed();
	};

	append(parent, $('p.pae-description', { 'data-pae-marker': RENDERER_EDITOR_MARKERS.executor, 'data-pae-state': view.catalog ? 'catalog' : 'missing' }, view.catalog
		? localize('primitiveAppEditor.rendererEditor.executor', "Executor: {0}", view.executor)
		: localize('primitiveAppEditor.rendererEditor.missingExecutor', "Executor: {0} is not in the Primitive Renderer Catalog (Runtime Load rejects this Renderer)", view.executor)));

	const toolbar = append(parent, $('.pae-grid-actions'));
	const add = iconButton(toolbar, 'add', localize('primitiveAppEditor.rendererEditor.addInput', "Add Input"), RENDERER_EDITOR_MARKERS.addInput, { disabled: view.addable.length === 0 });
	add.addEventListener('click', () => void (async () => {
		if (add.disabled) {
			return;
		}
		const name = await host.pick(localize('primitiveAppEditor.rendererEditor.addInputTitle', "Add Input: select an input of {0}", view.executor), view.addable.map(input => ({ label: input.name, description: input.kind, value: input.name })));
		if (name !== undefined) {
			await run(add, () => model.addInput(view.uuid, name));
		}
	})());

	const list = append(parent, $('ul', { role: 'list', 'data-pae-marker': RENDERER_EDITOR_MARKERS.inputs }));
	if (view.inputs.length === 0) {
		append(parent, $('p.pae-description', undefined, localize('primitiveAppEditor.rendererEditor.noInputs', "The Renderer has no inputs.")));
	}
	for (const input of view.inputs) {
		const item = append(list, $('li', { 'data-pae-marker': RENDERER_EDITOR_MARKERS.input, 'data-pae-state': input.state }));
		append(item, $('span.pae-label', undefined, input.name));
		append(item, $('span.pae-description', undefined, inputDescription(input)));
		const actions = append(item, $('span.pae-actions'));
		const up = iconButton(actions, 'arrow-up', localize('primitiveAppEditor.rendererEditor.moveUp', "Move {0} up", input.name), RENDERER_EDITOR_MARKERS.moveInput, { disabled: input.first });
		const down = iconButton(actions, 'arrow-down', localize('primitiveAppEditor.rendererEditor.moveDown', "Move {0} down", input.name), RENDERER_EDITOR_MARKERS.moveInput, { disabled: input.last });
		const remove = iconButton(actions, 'trash', localize('primitiveAppEditor.rendererEditor.removeInput', "Remove {0}", input.name), RENDERER_EDITOR_MARKERS.removeInput, { destructive: true });
		up.addEventListener('click', () => void run(up, () => model.moveInput(view.uuid, input.name, -1)));
		down.addEventListener('click', () => void run(down, () => model.moveInput(view.uuid, input.name, 1)));
		remove.addEventListener('click', () => void run(remove, () => model.removeInput(view.uuid, input.name)));
	}
}

// #endregion

// #region Asset Editor

function formatSize(size: number): string {
	return size < 1024 ? `${size} B` : size < 1024 * 1024 ? `${(size / 1024).toFixed(1)} KB` : `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Renders the Asset Editor Tab of one Asset (App Editer 39): `kind` / `source` (/ `metadata`) of the Asset Registry
 * entry and the Preview of its Working Directory file. Read only; selecting the title puts the Asset in the
 * Shared Selection Context (its name / label are presented in the Inspector).
 */
export function appendAssetEditor(parent: HTMLElement, view: IAssetEditorView, selection: DataEditorSelection, preview: IAssetPreview): void {
	const title = append(parent, $('h2', { tabIndex: 0, 'data-pae-marker': ASSET_EDITOR_MARKERS.title }, view.label));
	title.addEventListener('click', () => selection.select(Object.freeze({ uuid: view.uuid })));

	const list = append(parent, $('dl', { 'data-pae-marker': ASSET_EDITOR_MARKERS.definition }));
	const row = (key: string, value: string) => {
		append(list, $('dt', undefined, key));
		append(list, $('dd', undefined, value));
	};
	row(localize('primitiveAppEditor.kind', "Kind"), view.kind);
	row(localize('primitiveAppEditor.source', "Source"), view.source);
	for (const [key, value] of view.metadata) {
		row(key, value);
	}
	if (view.bindings > 0) {
		row(localize('primitiveAppEditor.assetEditor.bindings', "Renderer Bindings"), String(view.bindings));
	}

	const area = append(parent, $('.pae-asset-preview', { 'data-pae-marker': ASSET_EDITOR_MARKERS.preview, 'data-pae-state': preview.kind }));
	switch (preview.kind) {
		case AssetPreviewKind.Image: {
			const image = append(area, $('img', { alt: view.label })) as HTMLImageElement;
			image.src = preview.uri;
			append(area, $('p.pae-description', undefined, `${preview.mime} · ${formatSize(preview.size)}`));
			break;
		}
		case AssetPreviewKind.Text:
			append(area, $('pre', undefined, preview.text));
			append(area, $('p.pae-description', undefined, preview.truncated
				? localize('primitiveAppEditor.assetEditor.truncated', "{0} (first part shown)", formatSize(preview.size))
				: formatSize(preview.size)));
			break;
		case AssetPreviewKind.None:
			append(area, $('p.pae-description', undefined, `${formatSize(preview.size)} · ${preview.reason}`));
			break;
		case AssetPreviewKind.Missing:
			append(area, $('.pae-error', undefined, localize('primitiveAppEditor.assetEditor.missing', "No file at {0} in the Working Directory. Re-open the project to scan the assets again.", preview.path)));
			break;
		case AssetPreviewKind.Rejected:
			append(area, $('.pae-error', undefined, preview.reason));
			break;
	}
}

// #endregion
