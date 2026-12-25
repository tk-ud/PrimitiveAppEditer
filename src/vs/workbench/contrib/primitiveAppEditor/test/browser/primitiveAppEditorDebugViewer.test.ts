/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Debug Viewer Workbench Surface (editor.debug-viewer-surface)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (39. Debug Viewer, 27. Application Canvas Projection), Editor UI.md (14, 19)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { appendDebugViewer } from '../../browser/primitiveAppEditorDebugViewer.js';
import { DataEditorSelection } from '../../common/dataEditor.js';
import { DEBUG_VIEWER_MARKERS, DebugViewer } from '../../common/debugViewer.js';
import { EnumRegistryIndex } from '../../common/enumRegistry.js';
import { IFunctionBindingAddress } from '../../common/functionBinding.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { AssetKind, createAsset } from '../../common/assetRegistry.js';
import { createPrimitiveRendererExecutorCatalog, gaugeRendererDefinition, spriteRendererDefinition, toRendererRegistryEntryInput } from '../../common/rendererPrimitive.js';
import { createRendererBindingEntry, createRendererRegistryEntry } from '../../common/rendererRegistry.js';
import { RendererRuntime } from '../../common/rendererRuntime.js';
import { RuntimeLoop } from '../../common/runtimeLoop.js';
import { createRuntimeState, setRuntimeEntity } from '../../common/runtimeState.js';
import { createTableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';

const PLAYER = '00000000-0000-4000-8000-0000000000a2';
const X = '00000000-0000-4000-8000-0000000000c1';
const NAME = '00000000-0000-4000-8000-0000000000c2';
const ROW = '00000000-0000-4000-8000-0000000000b1';
const GAUGE = '00000000-0000-4000-8000-0000000000e1';
const RB = '00000000-0000-4000-8000-0000000000e2';
const now = () => new Date('2026-11-30T00:00:00Z');
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-/;

suite('PrimitiveAppEditor Debug Viewer Workbench Surface', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	function render(options: { loop?: boolean; diagnostics?: string[] } = {}) {
		const table = createTableRegistryEntry({
			uuid: PLAYER, index: 0, schema: LogicalNamespace.Items, name: 'player', label: 'Player',
			columns: [
				{ uuid: X, index: 0, name: 'x', label: 'X', kind: TableColumnKind.Double, not_null: false, writable: true, searchable: true },
				{ uuid: NAME, index: 1, name: 'name', label: 'Name', kind: TableColumnKind.Text, not_null: false, writable: false, searchable: true },
			],
		}, undefined, now);
		const state = createRuntimeState();
		setRuntimeEntity(state, PLAYER, ROW, { [X]: 0.25, [NAME]: 'Hero' });
		const renderer = createRendererRegistryEntry({ uuid: GAUGE, ...toRendererRegistryEntryInput(gaugeRendererDefinition, 0) }, undefined, now);
		const binding = createRendererBindingEntry({ uuid: RB, renderer: { uuid: GAUGE }, bindings: { value: { address: { table_uuid: PLAYER, row_uuid: ROW, column_uuid: X } } } }, undefined, now);
		const rendering = RendererRuntime.build(state, { renderers: [renderer], bindings: [binding], tables: [table], assets: [], catalog: createPrimitiveRendererExecutorCatalog() });
		const selection = new DataEditorSelection();
		const manipulated: [IFunctionBindingAddress, unknown][] = [];
		const reports: string[] = [];
		const viewer = new DebugViewer({
			state, tables: [table], enums: new EnumRegistryIndex([]), rendering,
			loop: options.loop === false ? undefined : new RuntimeLoop(state, []),
			output: { manipulated: (address, value) => { manipulated.push([address, value]); } },
		}, selection);
		const parent = document.createElement('div');
		appendDebugViewer(parent, viewer, { rendererLabel: uuid => uuid === GAUGE ? 'Gauge' : 'Missing', diagnostics: options.diagnostics ?? [], describeDiagnostic: message => message, report: message => reports.push(message) });
		const marker = (name: string) => [...parent.querySelectorAll<HTMLElement>(`[data-pae-marker="${name}"]`)];
		return { parent, state, selection, viewer, manipulated, reports, marker };
	}

	test('Application Canvas renders one DOM item per Renderer Binding; click selects the renderer_binding', () => {
		const { selection, marker } = render();
		assert.strictEqual(marker(DEBUG_VIEWER_MARKERS.canvas).length, 1);
		const items = marker(DEBUG_VIEWER_MARKERS.canvasItem);
		assert.deepStrictEqual(items.map(item => [item.getAttribute('data-pae-item'), item.textContent, item.title]), [[RB, '0.25', 'Gauge']]);
		assert.ok(!UUID.test(items[0].textContent ?? '') && !UUID.test(items[0].title) && !UUID.test(items[0].getAttribute('aria-label') ?? ''));
		assert.strictEqual(items[0].querySelector<HTMLElement>('.pae-debug-gauge-bar')!.style.width, '25%');
		items[0].click();
		assert.deepStrictEqual(selection.selection, { uuid: RB });
	});

	test('Camera pan / zoom / reset move the items and reflect the view transform in data-pae-state', () => {
		const { marker } = render();
		const camera = marker(DEBUG_VIEWER_MARKERS.camera)[0];
		const item = () => marker(DEBUG_VIEWER_MARKERS.canvasItem)[0];
		assert.strictEqual(camera.getAttribute('data-pae-state'), 'x=0 y=0 zoom=1');
		assert.deepStrictEqual([item().style.left, item().style.top], ['320px', '180px']);
		const pans = marker(DEBUG_VIEWER_MARKERS.cameraPan);
		assert.deepStrictEqual(pans.map(button => button.getAttribute('aria-label')), ['Pan Left', 'Pan Right', 'Pan Up', 'Pan Down']);
		pans[1].click();
		assert.strictEqual(camera.getAttribute('data-pae-state'), 'x=40 y=0 zoom=1');
		assert.strictEqual(item().style.left, '280px');
		const zooms = marker(DEBUG_VIEWER_MARKERS.cameraZoom);
		assert.deepStrictEqual(zooms.map(button => button.title), ['Zoom In', 'Zoom Out']);
		zooms[0].click();
		assert.strictEqual(camera.getAttribute('data-pae-state'), 'x=40 y=0 zoom=1.25');
		assert.strictEqual(item().style.transform, 'scale(1.25)');
		marker(DEBUG_VIEWER_MARKERS.cameraReset)[0].click();
		assert.strictEqual(camera.getAttribute('data-pae-state'), 'x=0 y=0 zoom=1');
		assert.deepStrictEqual([item().style.left, item().style.transform], ['320px', 'scale(1)']);
	});

	test('Direct Manipulation writes Runtime Memory only for writable values; invalid input shows an inline message', () => {
		const { state, manipulated, marker, selection } = render();
		const controls = marker(DEBUG_VIEWER_MARKERS.manipulate);
		assert.deepStrictEqual(controls.map(control => control.getAttribute('data-pae-item')), [X], 'read only column has no Control');
		assert.strictEqual(controls[0].closest(`[data-pae-marker="${DEBUG_VIEWER_MARKERS.entity}"]`)!.getAttribute('data-pae-item'), ROW);
		const input = controls[0] as HTMLInputElement;
		input.value = '0.75';
		input.dispatchEvent(new Event('change'));
		assert.strictEqual(state.entities.get(ROW)!.properties.get(X), 0.75);
		assert.deepStrictEqual(manipulated, [[{ table_uuid: PLAYER, row_uuid: ROW, column_uuid: X }, 0.75]]);
		assert.strictEqual(marker(DEBUG_VIEWER_MARKERS.canvasItem)[0].textContent, '0.75');
		input.value = '';
		input.dispatchEvent(new Event('change'));
		assert.strictEqual(state.entities.get(ROW)!.properties.get(X), 0.75, 'rejected value leaves Runtime State unchanged');
		assert.ok(input.parentElement!.querySelector('.pae-error')!.textContent!.length > 0);
		input.click();
		assert.strictEqual(selection.selection, undefined, 'a Control click does not select the Entity');
		marker(DEBUG_VIEWER_MARKERS.entity)[0].click();
		assert.deepStrictEqual(selection.selection, { uuid: ROW, table_uuid: PLAYER });
	});

	test('Preview step advances the frame display; without a Runtime Loop Preview is disabled', () => {
		const { marker, state } = render();
		const frame = marker(DEBUG_VIEWER_MARKERS.frame)[0];
		assert.strictEqual(frame.textContent, 'Frame 0 · time 0 · progress 0');
		const step = marker(DEBUG_VIEWER_MARKERS.previewStep)[0] as HTMLButtonElement;
		assert.strictEqual(step.title, 'Preview Step');
		step.click();
		step.click();
		assert.strictEqual(frame.textContent, 'Frame 2 · time 2 · progress 0');
		assert.strictEqual(state.time, 2);

		const disabled = render({ loop: false, diagnostics: ['Runtime Load rejected'] });
		assert.strictEqual((disabled.marker(DEBUG_VIEWER_MARKERS.previewStep)[0] as HTMLButtonElement).disabled, true);
		assert.strictEqual(disabled.parent.querySelector('.pae-error')!.textContent, 'Runtime Load rejected');
	});

	test('Sprite is drawn with its Asset image through the image preview Resource URI, never the Asset source text (renderer.library-contract)', () => {
		const SPRITE = '00000000-0000-4000-8000-0000000000e3';
		const RB_SPRITE = '00000000-0000-4000-8000-0000000000e4';
		const ASSET = '00000000-0000-4000-8000-0000000000d1';
		const URI = 'data:image/png;base64,iVBORw0KGgo=';
		const table = createTableRegistryEntry({
			uuid: PLAYER, index: 0, schema: LogicalNamespace.Items, name: 'player', label: 'Player',
			columns: [{ uuid: X, index: 0, name: 'x', label: 'X', kind: TableColumnKind.Double, not_null: false, writable: true, searchable: true }],
		}, undefined, now);
		const state = createRuntimeState();
		setRuntimeEntity(state, PLAYER, ROW, { [X]: 10 });
		const asset = createAsset({ uuid: ASSET, index: 0, name: 'hero', kind: AssetKind.Sprite, source: 'assets/sprite/hero.png' });
		const renderer = createRendererRegistryEntry({ uuid: SPRITE, ...toRendererRegistryEntryInput(spriteRendererDefinition, 0) }, undefined, now);
		const binding = createRendererBindingEntry({ uuid: RB_SPRITE, renderer: { uuid: SPRITE }, bindings: { position_x: { address: { table_uuid: PLAYER, row_uuid: ROW, column_uuid: X } }, asset: { asset_uuid: ASSET } } }, undefined, now);
		const built = RendererRuntime.build(state, { renderers: [renderer], bindings: [binding], tables: [table], assets: [asset], catalog: createPrimitiveRendererExecutorCatalog() });
		const draw = (rendering: RendererRuntime) => {
			const parent = document.createElement('div');
			const viewer = new DebugViewer({ state, tables: [table], enums: new EnumRegistryIndex([]), rendering }, new DataEditorSelection());
			appendDebugViewer(parent, viewer, { rendererLabel: () => 'Hero Sprite', diagnostics: [], describeDiagnostic: message => message, report: () => { } });
			return parent;
		};

		const parent = draw(built.withAssetResources(new Map([[ASSET, URI]])));
		const item = parent.querySelector<HTMLElement>(`[data-pae-marker="${DEBUG_VIEWER_MARKERS.canvasItem}"]`)!;
		const image = item.querySelector<HTMLImageElement>('img')!;
		assert.strictEqual(image.getAttribute('src'), URI);
		assert.strictEqual(image.alt, 'Hero Sprite');
		assert.ok(!(item.textContent ?? '').includes('assets/sprite/hero.png'), 'the Asset source is not shown in place of the image');
		assert.strictEqual(item.style.left, `${320 + 10}px`);

		// Without the image Resource the Asset is unresolved: the Canvas shows the error, not the source text.
		const unresolved = draw(built);
		assert.strictEqual(unresolved.querySelector(`[data-pae-marker="${DEBUG_VIEWER_MARKERS.canvasItem}"]`), null);
		assert.match(unresolved.querySelector(`[data-pae-marker="${DEBUG_VIEWER_MARKERS.canvas}"] .pae-error`)!.textContent ?? '', /cannot be resolved/);
	});
});
