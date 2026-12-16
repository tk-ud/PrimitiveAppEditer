/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Renderer Catalog (renderer.primitive-catalog)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (27. Primitive Renderer Catalog)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { AssetKind, createAsset } from '../../common/assetRegistry.js';
import { createRendererRegistryEntry } from '../../common/rendererRegistry.js';
import {
	createPrimitiveRendererExecutorCatalog,
	gaugeRenderer,
	gaugeRendererDefinition,
	primitiveRendererDefinitions,
	spriteRenderer,
	spriteRendererDefinition,
	textRenderer,
	textRendererDefinition,
	toRendererRegistryEntryInput,
} from '../../common/rendererPrimitive.js';
import { IRendererProjectionInput, RendererRuntimeError } from '../../common/rendererRuntime.js';

const asset = createAsset({ uuid: '00000000-0000-4000-8000-0000000000a5', index: 0, name: 'hero', kind: AssetKind.Sprite, source: 'assets/sprite/hero.png' });
const v = (kind: string, value: unknown): IRendererProjectionInput => ({ kind, value });

suite('Primitive App Editor - Primitive Renderer Catalog', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('Catalog holds exactly Gauge / Sprite / Text with the specified inputs', () => {
		assert.deepStrictEqual(primitiveRendererDefinitions.map(d => d.executor), ['Gauge', 'Sprite', 'Text']);
		assert.deepStrictEqual(gaugeRendererDefinition.inputs, [{ name: 'value', kind: 'double' }]);
		assert.deepStrictEqual(spriteRendererDefinition.inputs, [
			{ name: 'position_x', kind: 'double' }, { name: 'position_y', kind: 'double' },
			{ name: 'scale', kind: 'double' }, { name: 'visible', kind: 'bool' }, { name: 'asset', kind: 'asset' },
		]);
		assert.deepStrictEqual(textRendererDefinition.inputs, [{ name: 'value', kind: 'text' }]);
		const catalog = createPrimitiveRendererExecutorCatalog();
		assert.strictEqual(catalog.get('Gauge'), gaugeRenderer);
		assert.strictEqual(catalog.get('Sprite'), spriteRenderer);
		assert.strictEqual(catalog.get('Text'), textRenderer);
		// not completed: no other executor, no case folding, no prototype lookup
		for (const missing of ['gauge', 'Particle', 'renderer.sprite', 'toString', '__proto__', '']) {
			assert.strictEqual(catalog.get(missing), undefined, missing);
		}
	});

	test('definitions register as renderer_registry entries', () => {
		const entries = primitiveRendererDefinitions.map((definition, index) => createRendererRegistryEntry(toRendererRegistryEntryInput(definition, index)));
		assert.deepStrictEqual(entries.map(e => [e.index, e.name, e.executor]), [[0, 'gauge', 'Gauge'], [1, 'sprite', 'Sprite'], [2, 'text', 'Text']]);
		assert.deepStrictEqual(entries[1].inputs, spriteRendererDefinition.inputs);
	});

	test('Gauge projects a numeric bar value', () => {
		assert.deepStrictEqual(gaugeRenderer.project({ value: v('double', 0.25) }), { kind: 'gauge', value: 0.25 });
		assert.deepStrictEqual(gaugeRenderer.project({}), { kind: 'gauge', value: null });
		assert.deepStrictEqual(gaugeRenderer.project({ value: v('double', null) }), { kind: 'gauge', value: null });
		assert.ok(Object.isFrozen(gaugeRenderer.project({ value: v('double', 1) })));
		for (const bad of ['1', true, NaN, Infinity]) {
			assert.throws(() => gaugeRenderer.project({ value: v('double', bad) }), RendererRuntimeError);
		}
		assert.throws(() => gaugeRenderer.project({ value: { kind: 'asset', asset } }), /must be bound to a Runtime State address/);
	});

	test('Sprite projects Asset placement with neutral defaults for unbound inputs', () => {
		assert.deepStrictEqual(spriteRenderer.project({
			position_x: v('double', 3), position_y: v('double', -2), scale: v('double', 2), visible: v('bool', false),
			asset: { kind: 'asset', asset, resource: 'data:image/png;base64,AA==' },
		}), {
			kind: 'sprite', position_x: 3, position_y: -2, scale: 2, visible: false,
			asset: { uuid: asset.uuid, kind: 'sprite', source: 'assets/sprite/hero.png', resource: 'data:image/png;base64,AA==' },
		});
		assert.deepStrictEqual(spriteRenderer.project({}), { kind: 'sprite', position_x: 0, position_y: 0, scale: 1, visible: true, asset: null });
		assert.throws(() => spriteRenderer.project({ visible: v('bool', 1) }), /'visible' must be a bool/);
		assert.throws(() => spriteRenderer.project({ scale: v('double', 'big') }), /'scale' must be a finite double/);
		assert.throws(() => spriteRenderer.project({ asset: v('asset', 'x') }), /must be bound to an Asset/);
	});

	test('Sprite rejects an Asset without a Host resource (unresolved) and an Asset kind other than image | sprite', () => {
		assert.throws(() => spriteRenderer.project({ asset: { kind: 'asset', asset } }), /cannot be resolved/);
		const audio = createAsset({ uuid: '00000000-0000-4000-8000-0000000000a6', index: 1, name: 'bgm', kind: AssetKind.Audio, source: 'assets/audio/bgm.ogg' });
		assert.throws(() => spriteRenderer.project({ asset: { kind: 'asset', asset: audio, resource: 'data:audio/ogg;base64,AA==' } }), /Asset kind 'audio' is not image \| sprite/);
		const image = createAsset({ uuid: '00000000-0000-4000-8000-0000000000a7', index: 2, name: 'bg', kind: AssetKind.Image, source: 'assets/image/bg.png' });
		assert.deepStrictEqual((spriteRenderer.project({ asset: { kind: 'asset', asset: image, resource: 'data:image/png;base64,AA==' } }) as { asset: unknown }).asset,
			{ uuid: image.uuid, kind: 'image', source: 'assets/image/bg.png', resource: 'data:image/png;base64,AA==' });
	});

	test('Text projects a string', () => {
		assert.deepStrictEqual(textRenderer.project({ value: v('text', 'Hello') }), { kind: 'text', value: 'Hello' });
		assert.deepStrictEqual(textRenderer.project({ value: v('text', '') }), { kind: 'text', value: '' });
		assert.deepStrictEqual(textRenderer.project({}), { kind: 'text', value: null });
		assert.throws(() => textRenderer.project({ value: v('text', 1) }), /must be text/);
	});

	test('inherited input names are not read as bound inputs', () => {
		const inputs = Object.create({ value: v('double', 9) });
		assert.deepStrictEqual(gaugeRenderer.project(inputs), { kind: 'gauge', value: null });
	});
});
