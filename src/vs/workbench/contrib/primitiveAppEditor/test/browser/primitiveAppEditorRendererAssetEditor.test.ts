/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Renderer Editor Tab / Asset Editor Tab (editor.renderer-asset-editor)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (39. Renderer Editor Tab, Asset Editor Tab), Editor UI.md (10, 12, 19)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { appendAssetEditor, appendRendererEditor, ASSET_EDITOR_MARKERS, RENDERER_EDITOR_MARKERS } from '../../browser/primitiveAppEditorRendererAssetEditor.js';
import { AssetPreviewKind, createAssetEditorView, IAssetPreview } from '../../common/assetEditor.js';
import { AssetKind, createAsset } from '../../common/assetRegistry.js';
import { DataEditorSelection } from '../../common/dataEditor.js';
import { createRendererEditorView, RendererEditorModel } from '../../common/rendererEditor.js';
import { createRendererBindingEntry, createRendererRegistryEntry } from '../../common/rendererRegistry.js';
import { IResolverOperationRequest, ResolverOperation } from '../../common/resolver.js';

const SPRITE = '00000000-0000-4000-8000-0000000000a1';
const HERO = '00000000-0000-4000-8000-0000000000e1';
const now = () => new Date('2026-11-29T00:00:00Z');

suite('PrimitiveAppEditor Renderer Editor / Asset Editor Tabs', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const settle = async () => { for (let i = 0; i < 10; i++) { await new Promise(resolve => setTimeout(resolve, 0)); } };

	function renderRenderer(options: { readonly picks?: (string | undefined)[]; readonly reject?: string } = {}) {
		const ctx = {
			renderers: [createRendererRegistryEntry({ uuid: SPRITE, index: 0, name: 'sprite_1', label: 'Hero Sprite', executor: 'Sprite', inputs: [{ name: 'position_x', kind: 'double' }, { name: 'scale', kind: 'double' }, { name: 'asset', kind: 'asset' }] }, undefined, now)],
			rendererBindings: [createRendererBindingEntry({ uuid: '00000000-0000-4000-8000-0000000000c1', renderer: { uuid: SPRITE }, bindings: { asset: { asset_uuid: HERO } } }, undefined, now)],
		};
		const requests: IResolverOperationRequest[] = [];
		const model = new RendererEditorModel({
			alter: async request => {
				if (options.reject) {
					throw new Error(options.reject);
				}
				requests.push(request);
				return { operation: ResolverOperation.Alter, kind: 'renderer', result: {} };
			},
		}, ctx);
		const selection = new DataEditorSelection();
		const container = document.createElement('div');
		const picks = [...(options.picks ?? [])];
		const pickTitles: string[] = [];
		const changes: number[] = [];
		const reports: string[] = [];
		appendRendererEditor(container, createRendererEditorView(ctx, SPRITE)!, model, {
			selection,
			pick: async (title, choices) => { pickTitles.push(`${title}: ${choices.map(choice => `${choice.label} ${choice.description}`).join(', ')}`); return picks.shift(); },
			changed: () => changes.push(1),
			report: message => reports.push(message),
		});
		const all = (name: string) => [...container.querySelectorAll<HTMLButtonElement>(`[data-pae-marker="${name}"]`)];
		const inputs = (request: IResolverOperationRequest) => (request.payload as { inputs: { name: string }[] }).inputs.map(input => input.name);
		return { requests, selection, container, pickTitles, changes, reports, all, inputs };
	}

	test('Renderer Editor: executor, inputs by name with state, Icon Buttons with Tooltip / Accessible Label; no property control, UUID never displayed', () => {
		const tab = renderRenderer();
		assert.strictEqual(tab.all(RENDERER_EDITOR_MARKERS.title)[0].textContent, 'Hero Sprite');
		const executor = tab.all(RENDERER_EDITOR_MARKERS.executor)[0];
		assert.strictEqual(executor.textContent, 'Executor: Sprite');
		assert.strictEqual(executor.getAttribute('data-pae-state'), 'catalog');
		assert.strictEqual(tab.all(RENDERER_EDITOR_MARKERS.inputs).length, 1);
		assert.deepStrictEqual(tab.all(RENDERER_EDITOR_MARKERS.input).map(item => [item.querySelector('.pae-label')!.textContent, item.querySelector('.pae-description')!.textContent, item.getAttribute('data-pae-state')]), [
			['position_x', 'double', 'catalog'],
			['scale', 'double', 'catalog'],
			['asset', 'asset · bound by 1', 'catalog'],
		]);
		for (const button of [...tab.all(RENDERER_EDITOR_MARKERS.addInput), ...tab.all(RENDERER_EDITOR_MARKERS.moveInput), ...tab.all(RENDERER_EDITOR_MARKERS.removeInput)]) {
			assert.ok(button.title && button.title === button.getAttribute('aria-label'), button.outerHTML);
			assert.strictEqual(button.textContent, '');
		}
		assert.deepStrictEqual(tab.all(RENDERER_EDITOR_MARKERS.moveInput).map(button => [button.title, button.disabled]), [
			['Move position_x up', true], ['Move position_x down', false], ['Move scale up', false], ['Move scale down', false], ['Move asset up', false], ['Move asset down', true],
		]);
		assert.ok(tab.all(RENDERER_EDITOR_MARKERS.removeInput).every(button => button.classList.contains('pae-destructive')));
		assert.strictEqual(tab.container.querySelectorAll('input, select, textarea').length, 0);
		assert.ok(!tab.container.innerHTML.includes(SPRITE) && !tab.container.innerHTML.includes(HERO));

		tab.all(RENDERER_EDITOR_MARKERS.title)[0].click();
		assert.deepStrictEqual(tab.selection.selection, { uuid: SPRITE });
	});

	test('Renderer Editor: Add Input picks a missing Catalog input; move / remove send one renderer alter; a rejection is reported', async () => {
		const tab = renderRenderer({ picks: ['visible'] });
		tab.all(RENDERER_EDITOR_MARKERS.addInput)[0].click();
		await settle();
		assert.deepStrictEqual(tab.pickTitles, ['Add Input: select an input of Sprite: position_y double, visible bool']);
		tab.all(RENDERER_EDITOR_MARKERS.moveInput)[1].click();
		await settle();
		tab.all(RENDERER_EDITOR_MARKERS.removeInput)[1].click();
		await settle();
		assert.deepStrictEqual(tab.requests.map(request => [request.target, tab.inputs(request)]), [
			[{ kind: 'renderer', uuid: SPRITE }, ['position_x', 'scale', 'asset', 'visible']],
			[{ kind: 'renderer', uuid: SPRITE }, ['scale', 'position_x', 'asset']],
			[{ kind: 'renderer', uuid: SPRITE }, ['position_x', 'asset']],
		]);
		assert.strictEqual(tab.changes.length, 3);

		const cancelled = renderRenderer({ picks: [undefined] });
		cancelled.all(RENDERER_EDITOR_MARKERS.addInput)[0].click();
		await settle();
		assert.deepStrictEqual([cancelled.requests.length, cancelled.changes.length], [0, 0]);

		const rejected = renderRenderer({ reject: `renderer 'sprite_1' input 'asset' is bound by a renderer_binding and cannot be removed` });
		const remove = rejected.all(RENDERER_EDITOR_MARKERS.removeInput)[2];
		remove.click();
		await settle();
		assert.deepStrictEqual(rejected.reports, [`renderer 'sprite_1' input 'asset' is bound by a renderer_binding and cannot be removed`]);
		assert.strictEqual(rejected.changes.length, 0);
		assert.strictEqual(remove.disabled, false);
	});

	test('Renderer Editor: a missing executor is shown and Add Input is disabled; a complete Catalog input list disables Add Input', () => {
		const ctx = { renderers: [createRendererRegistryEntry({ uuid: SPRITE, index: 0, name: 'gauge_1', executor: 'Gauge', inputs: [{ name: 'value', kind: 'double' }] }, undefined, now)], rendererBindings: [] };
		const container = document.createElement('div');
		const host = { selection: new DataEditorSelection(), pick: async () => undefined, changed: () => { }, report: () => { } };
		appendRendererEditor(container, createRendererEditorView(ctx, SPRITE)!, new RendererEditorModel({ alter: async () => { throw new Error('unexpected'); } }, ctx), host);
		assert.strictEqual(container.querySelector<HTMLButtonElement>(`[data-pae-marker="${RENDERER_EDITOR_MARKERS.addInput}"]`)!.disabled, true);

		const custom = { renderers: [createRendererRegistryEntry({ uuid: SPRITE, index: 0, name: 'custom', executor: 'custom.program', inputs: [] }, undefined, now)], rendererBindings: [] };
		const other = document.createElement('div');
		appendRendererEditor(other, createRendererEditorView(custom, SPRITE)!, new RendererEditorModel({ alter: async () => { throw new Error('unexpected'); } }, custom), host);
		const executor = other.querySelector(`[data-pae-marker="${RENDERER_EDITOR_MARKERS.executor}"]`)!;
		assert.strictEqual(executor.getAttribute('data-pae-state'), 'missing');
		assert.match(executor.textContent!, /custom\.program is not in the Primitive Renderer Catalog/);
		assert.strictEqual(other.querySelector<HTMLButtonElement>(`[data-pae-marker="${RENDERER_EDITOR_MARKERS.addInput}"]`)!.disabled, true);
	});

	test('Asset Editor: kind / source / metadata and the Preview by kind; read only, UUID never displayed', () => {
		const asset = createAsset({ uuid: HERO, index: 0, name: 'hero', label: 'Hero', kind: AssetKind.Sprite, source: 'assets/sprite/hero.png', metadata: { frames: 4 } });
		const view = createAssetEditorView({ assets: [asset], rendererBindings: [] }, HERO)!;
		const render = (preview: IAssetPreview) => {
			const container = document.createElement('div');
			const selection = new DataEditorSelection();
			appendAssetEditor(container, view, selection, preview);
			return { container, selection };
		};
		const image = render({ kind: AssetPreviewKind.Image, size: 2048, mime: 'image/png', uri: 'data:image/png;base64,iVBORw==' });
		const definition = image.container.querySelector(`[data-pae-marker="${ASSET_EDITOR_MARKERS.definition}"]`)!;
		assert.deepStrictEqual([...definition.querySelectorAll('dt, dd')].map(element => element.textContent), ['Kind', 'sprite', 'Source', 'assets/sprite/hero.png', 'frames', '4']);
		const preview = image.container.querySelector(`[data-pae-marker="${ASSET_EDITOR_MARKERS.preview}"]`)!;
		assert.strictEqual(preview.getAttribute('data-pae-state'), 'image');
		assert.strictEqual(preview.querySelector('img')!.getAttribute('src'), 'data:image/png;base64,iVBORw==');
		assert.strictEqual(preview.querySelector('img')!.getAttribute('alt'), 'Hero');
		assert.strictEqual(preview.querySelector('.pae-description')!.textContent, 'image/png · 2.0 KB');
		assert.strictEqual(image.container.querySelectorAll('input, select, textarea, button').length, 0);
		assert.ok(!image.container.innerHTML.includes(HERO));
		image.container.querySelector<HTMLElement>(`[data-pae-marker="${ASSET_EDITOR_MARKERS.title}"]`)!.click();
		assert.deepStrictEqual(image.selection.selection, { uuid: HERO });

		const text = render({ kind: AssetPreviewKind.Text, size: 12, text: 'void main(){}', truncated: false }).container.querySelector(`[data-pae-marker="${ASSET_EDITOR_MARKERS.preview}"]`)!;
		assert.deepStrictEqual([text.getAttribute('data-pae-state'), text.querySelector('pre')!.textContent], ['text', 'void main(){}']);
		const none = render({ kind: AssetPreviewKind.None, size: 10, reason: 'no inline Preview for audio assets' }).container.querySelector(`[data-pae-marker="${ASSET_EDITOR_MARKERS.preview}"]`)!;
		assert.deepStrictEqual([none.getAttribute('data-pae-state'), none.textContent], ['none', '10 B · no inline Preview for audio assets']);
		const missing = render({ kind: AssetPreviewKind.Missing, path: 'assets/sprite/hero.png' }).container.querySelector(`[data-pae-marker="${ASSET_EDITOR_MARKERS.preview}"]`)!;
		assert.strictEqual(missing.getAttribute('data-pae-state'), 'missing');
		assert.match(missing.textContent!, /No file at assets\/sprite\/hero\.png/);
		const rejected = render({ kind: AssetPreviewKind.Rejected, reason: 'outside' }).container.querySelector(`[data-pae-marker="${ASSET_EDITOR_MARKERS.preview}"]`)!;
		assert.deepStrictEqual([rejected.getAttribute('data-pae-state'), rejected.textContent], ['rejected', 'outside']);
	});
});
