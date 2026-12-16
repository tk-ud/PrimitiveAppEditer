/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Renderer Editor Tab / Asset Editor Tab models (editor.renderer-asset-editor)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (39. Renderer Editor Tab, Asset Editor Tab)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { decodeBase64, VSBuffer } from '../../../../../base/common/buffer.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { ASSET_PREVIEW_IMAGE_LIMIT, ASSET_PREVIEW_TEXT_LIMIT, AssetPreviewKind, assetPreviewPath, createAssetEditorView, IAssetFileReader, loadAssetPreview, loadRendererAssetResources } from '../../common/assetEditor.js';
import { AssetKind, createAsset } from '../../common/assetRegistry.js';
import { createRendererEditorView, RendererEditorModel, RendererInputState } from '../../common/rendererEditor.js';
import { createRendererBindingEntry, createRendererRegistryEntry, IRendererBindingEntry, IRendererRegistryEntry } from '../../common/rendererRegistry.js';
import { IResolverOperationRequest, ResolverOperation } from '../../common/resolver.js';

const SPRITE = '00000000-0000-4000-8000-0000000000a1';
const CUSTOM = '00000000-0000-4000-8000-0000000000a2';
const HERO = '00000000-0000-4000-8000-0000000000e1';
const TABLE = '00000000-0000-4000-8000-0000000000b1';
const ROW = '00000000-0000-4000-8000-0000000000b2';
const COLUMN = '00000000-0000-4000-8000-0000000000b3';
const now = () => new Date('2026-11-29T00:00:00Z');

function renderers(): IRendererRegistryEntry[] {
	return [
		createRendererRegistryEntry({ uuid: SPRITE, index: 0, name: 'sprite_1', label: 'Hero Sprite', executor: 'Sprite', inputs: [{ name: 'position_x', kind: 'double' }, { name: 'scale', kind: 'int' }, { name: 'tint', kind: 'text' }, { name: 'asset', kind: 'asset' }] }, undefined, now),
		createRendererRegistryEntry({ uuid: CUSTOM, index: 1, name: 'custom', executor: 'custom.program', inputs: [{ name: 'value', kind: 'double' }] }, undefined, now),
	];
}

function bindings(): IRendererBindingEntry[] {
	return [
		createRendererBindingEntry({ uuid: '00000000-0000-4000-8000-0000000000c1', renderer: { uuid: SPRITE }, bindings: { position_x: { address: { table_uuid: TABLE, row_uuid: ROW, column_uuid: COLUMN } }, asset: { asset_uuid: HERO } } }, undefined, now),
		createRendererBindingEntry({ uuid: '00000000-0000-4000-8000-0000000000c2', renderer: { uuid: SPRITE }, bindings: { position_x: { address: { table_uuid: TABLE, row_uuid: ROW, column_uuid: COLUMN } } } }, undefined, now),
	];
}

class MemoryReader implements IAssetFileReader {
	readonly reads: string[] = [];
	constructor(private readonly files: Readonly<Record<string, VSBuffer>>) { }
	async size(path: string) { return this.files[path]?.byteLength; }
	async read(path: string, limit: number) { this.reads.push(`${path}:${limit}`); return this.files[path].slice(0, limit); }
}

suite('PrimitiveAppEditor Renderer Editor / Asset Editor models', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('Renderer Editor view: inputs with Catalog state and binding count, addable Catalog inputs, missing executor', () => {
		const view = createRendererEditorView({ renderers: renderers(), rendererBindings: bindings() }, SPRITE.toUpperCase())!;
		assert.strictEqual(view.uuid, SPRITE);
		assert.strictEqual(view.label, 'Hero Sprite');
		assert.strictEqual(view.catalog, true);
		assert.strictEqual(view.bindings, 2);
		assert.deepStrictEqual(view.inputs.map(input => [input.position, input.name, input.kind, input.state, input.bindings, input.first, input.last]), [
			[0, 'position_x', 'double', RendererInputState.Catalog, 2, true, false],
			[1, 'scale', 'int', RendererInputState.KindMismatch, 0, false, false],
			[2, 'tint', 'text', RendererInputState.Unknown, 0, false, false],
			[3, 'asset', 'asset', RendererInputState.Catalog, 1, false, true],
		]);
		assert.deepStrictEqual(view.addable, [{ name: 'position_y', kind: 'double' }, { name: 'visible', kind: 'bool' }]);

		const custom = createRendererEditorView({ renderers: renderers(), rendererBindings: [] }, CUSTOM)!;
		assert.strictEqual(custom.catalog, false);
		assert.deepStrictEqual(custom.addable, []);
		assert.deepStrictEqual(custom.inputs.map(input => input.state), [RendererInputState.Unknown]);
		assert.strictEqual(createRendererEditorView({ renderers: renderers(), rendererBindings: [] }, HERO), undefined);
	});

	test('Renderer Editor model: add / remove / move are one renderer alter of the whole inputs list', async () => {
		const requests: IResolverOperationRequest[] = [];
		const model = new RendererEditorModel({ alter: async request => { requests.push(request); return { operation: ResolverOperation.Alter, kind: 'renderer', result: {} }; } }, { renderers: renderers() });
		await model.addInput(SPRITE, 'visible');
		await model.removeInput(SPRITE, 'tint');
		await model.moveInput(SPRITE, 'asset', -10);
		await model.moveInput(SPRITE, 'position_x', 1);
		const names = (request: IResolverOperationRequest) => (request.payload as { inputs: { name: string; kind: string }[] }).inputs.map(input => `${input.name}:${input.kind}`);
		assert.deepStrictEqual(requests.map(request => request.target), [
			{ kind: 'renderer', uuid: SPRITE }, { kind: 'renderer', uuid: SPRITE }, { kind: 'renderer', uuid: SPRITE }, { kind: 'renderer', uuid: SPRITE },
		]);
		assert.deepStrictEqual(requests.map(names), [
			['position_x:double', 'scale:int', 'tint:text', 'asset:asset', 'visible:bool'],
			['position_x:double', 'scale:int', 'asset:asset'],
			['asset:asset', 'position_x:double', 'scale:int', 'tint:text'],
			['scale:int', 'position_x:double', 'tint:text', 'asset:asset'],
		]);
		await assert.rejects(model.addInput(SPRITE, 'asset'), /already/);
		await assert.rejects(model.addInput(SPRITE, 'color'), /declares no input 'color'/);
		await assert.rejects(model.addInput(CUSTOM, 'value'), /not in the Primitive Renderer Catalog/);
		await assert.rejects(model.removeInput(SPRITE, 'missing'), /no input 'missing'/);
		await assert.rejects(model.moveInput(HERO, 'asset', 1), /no longer in the Registry/);
		assert.strictEqual(requests.length, 4);
	});

	test('Asset Editor view: kind / source / metadata and the binding count; UUID only as identity', () => {
		const asset = createAsset({ uuid: HERO, index: 0, name: 'hero', label: 'Hero', kind: AssetKind.Sprite, source: 'assets/sprite/hero.png', metadata: { frames: 4, tags: ['player'] } });
		const view = createAssetEditorView({ assets: [asset], rendererBindings: bindings() }, HERO)!;
		assert.deepStrictEqual({ ...view, metadata: view.metadata.map(entry => [...entry]) }, {
			uuid: HERO, label: 'Hero', kind: AssetKind.Sprite, source: 'assets/sprite/hero.png', metadata: [['frames', '4'], ['tags', '["player"]']], bindings: 1,
		});
		assert.strictEqual(createAssetEditorView({ assets: [asset], rendererBindings: [] }, SPRITE), undefined);
	});

	test('Asset Preview: image / sprite inline, shader text, other kinds as file information; only below assets/', async () => {
		const png = VSBuffer.wrap(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
		const shader = VSBuffer.fromString('void main() {}\n');
		const reader = new MemoryReader({
			'assets/image/a.png': png,
			'assets/image/a.tga': png,
			'assets/shader/a.frag': shader,
			'assets/shader/big.glsl': VSBuffer.fromString('x'.repeat(ASSET_PREVIEW_TEXT_LIMIT + 5)),
			'assets/audio/a.ogg': png,
		});
		const image = await loadAssetPreview({ kind: AssetKind.Image, source: 'assets/image/a.png' }, reader);
		assert.strictEqual(image.kind, AssetPreviewKind.Image);
		assert.ok(image.kind === AssetPreviewKind.Image && image.mime === 'image/png' && image.size === 4);
		assert.ok(image.kind === AssetPreviewKind.Image && image.uri.startsWith('data:image/png;base64,'));
		assert.deepStrictEqual(image.kind === AssetPreviewKind.Image && [...decodeBase64(image.uri.slice('data:image/png;base64,'.length)).buffer], [...png.buffer]);
		assert.strictEqual((await loadAssetPreview({ kind: AssetKind.Sprite, source: 'assets/image/a.png' }, reader)).kind, AssetPreviewKind.Image);
		assert.deepStrictEqual(await loadAssetPreview({ kind: AssetKind.Image, source: 'assets/image/a.tga' }, reader), { kind: AssetPreviewKind.None, size: 4, reason: `no inline Preview for the 'tga' image format` });
		assert.deepStrictEqual(await loadAssetPreview({ kind: AssetKind.Shader, source: 'assets/shader/a.frag' }, reader), { kind: AssetPreviewKind.Text, size: shader.byteLength, text: 'void main() {}\n', truncated: false });
		const big = await loadAssetPreview({ kind: AssetKind.Shader, source: 'assets/shader/big.glsl' }, reader);
		assert.ok(big.kind === AssetPreviewKind.Text && big.truncated && big.text.length === ASSET_PREVIEW_TEXT_LIMIT);
		assert.deepStrictEqual(await loadAssetPreview({ kind: AssetKind.Audio, source: 'assets/audio/a.ogg' }, reader), { kind: AssetPreviewKind.None, size: 4, reason: 'no inline Preview for audio assets' });
		assert.deepStrictEqual(await loadAssetPreview({ kind: AssetKind.Image, source: 'assets/image/gone.png' }, reader), { kind: AssetPreviewKind.Missing, path: 'assets/image/gone.png' });
		for (const source of ['../secret.png', '/etc/passwd', 'project.sqlite', 'assets/../project.sqlite', 'C:/a.png', 'assets\\a.png']) {
			assert.strictEqual(assetPreviewPath(source), undefined, source);
			assert.strictEqual((await loadAssetPreview({ kind: AssetKind.Image, source }, reader)).kind, AssetPreviewKind.Rejected, source);
		}
		assert.strictEqual(assetPreviewPath('assets/./image//a.png'), 'assets/image/a.png');
		assert.deepStrictEqual(reader.reads, ['assets/image/a.png:4', 'assets/image/a.png:4', 'assets/shader/a.frag:15', `assets/shader/big.glsl:${ASSET_PREVIEW_TEXT_LIMIT}`]);

		const huge = new MemoryReader({});
		huge.size = async () => ASSET_PREVIEW_IMAGE_LIMIT + 1;
		assert.deepStrictEqual(await loadAssetPreview({ kind: AssetKind.Image, source: 'assets/image/huge.png' }, huge), { kind: AssetPreviewKind.None, size: ASSET_PREVIEW_IMAGE_LIMIT + 1, reason: 'the image is too large for an inline Preview' });
		assert.deepStrictEqual(huge.reads, []);
	});

	test('Renderer Asset Resources: image / sprite Assets get the image preview URI; a missing / non-image file is unresolved (renderer.library-contract)', async () => {
		const png = VSBuffer.wrap(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
		const reader = new MemoryReader({ 'assets/sprite/hero.png': png, 'assets/image/bg.tga': png, 'assets/audio/a.ogg': png });
		const hero = createAsset({ uuid: '00000000-0000-4000-8000-0000000000d1', index: 0, name: 'hero', kind: AssetKind.Sprite, source: 'assets/sprite/hero.png' });
		const bg = createAsset({ uuid: '00000000-0000-4000-8000-0000000000d2', index: 1, name: 'bg', kind: AssetKind.Image, source: 'assets/image/bg.tga' });
		const gone = createAsset({ uuid: '00000000-0000-4000-8000-0000000000d3', index: 2, name: 'gone', kind: AssetKind.Image, source: 'assets/image/gone.png' });
		const bgm = createAsset({ uuid: '00000000-0000-4000-8000-0000000000d4', index: 3, name: 'bgm', kind: AssetKind.Audio, source: 'assets/audio/a.ogg' });
		const previewed: string[] = [];
		const result = await loadRendererAssetResources([hero, bg, gone, bgm], asset => { previewed.push(asset.source); return loadAssetPreview(asset, reader); });
		const heroPreview = await loadAssetPreview(hero, reader);
		assert.ok(heroPreview.kind === AssetPreviewKind.Image);
		assert.deepStrictEqual([...result.resources], [[hero.uuid, heroPreview.uri]], 'the same Resource URI derivation as the Asset Editor image preview');
		assert.deepStrictEqual(result.unresolved.map(item => [item.asset.name, item.reason]), [['bg', `no inline Preview for the 'tga' image format`], ['gone', `file 'assets/image/gone.png' is missing`]]);
		assert.deepStrictEqual(previewed, ['assets/sprite/hero.png', 'assets/image/bg.tga', 'assets/image/gone.png'], 'non-image Assets are not read');
	});
});
