/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Renderer Conformance, react runner (renderer.library-react)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (27. Renderer Library, 27. Renderer Conformance,
 *  31. Renderer Library Integration: Application Contract)
 *
 *  Renders every case of src/.../rendererLibrary/vectors/<executor>.json with react-dom/server through the React
 *  Presentation of the Library Resource (.library/, see scripts/materialize.ts) and compares the Projection and the
 *  Presentation semantics read back from the marker attributes. Cases are never rewritten or skipped.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { GaugeRenderer } from '../.library/presentation/react/gauge.js';
import { SpriteRenderer } from '../.library/presentation/react/sprite.js';
import {
	type ICoreRendererPresentation, type IRendererCanvasItem, layoutRendererCanvas, RendererCanvas, rendererCanvasLayout,
	type RendererPresentations,
} from '../.library/presentation/react/support.js';
import { TextRenderer } from '../.library/presentation/react/text.js';
import { type IRendererAssetDescriptor, type IRendererProjectionHost, type RendererInputs } from '../.library/projection/typescript/support.js';
import {
	comparableRendererProjection, type IRendererConformanceCase, type IRendererConformanceVectorFile, isRendererConformanceError,
	validateRendererConformanceVectorFile,
} from '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/rendererLibrary/conformance.js';
import { type IRendererPresentationSemantics, rendererCanvas, rendererContracts } from '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/rendererLibrary/contract.js';
import { rendererLibraryRegistry, resolveRendererPresentation } from '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/rendererLibrary/registry.js';
import { rendererLibraryResources } from '../../../../../src/vs/workbench/contrib/primitiveAppEditor/common/rendererLibrary/rendererLibraryResources.js';

const here = dirname(fileURLToPath(import.meta.url));
const libraryDir = join(here, '..', '..', '..', '..', '..', 'src', 'vs', 'workbench', 'contrib', 'primitiveAppEditor', 'common', 'rendererLibrary');
const materialized = join(here, '..', '.library');

const presentations: RendererPresentations = Object.freeze({ Gauge: GaugeRenderer, Sprite: SpriteRenderer, Text: TextRenderer });
const bindingUuid = '00000000-0000-4000-8000-00000000b001';

/** The Host resource a runner hands to the Projection (Host specific; never compared with the vectors). */
const vectorResource = (uuid: string) => `vector-resource:${uuid}`;

function vectorHost(item: IRendererConformanceCase): IRendererProjectionHost {
	const assets = new Map((item.assets ?? []).map(asset => [asset.uuid, asset]));
	return {
		resolveAsset: (uuid: string): IRendererAssetDescriptor | undefined => {
			const asset = assets.get(uuid);
			return asset ? { uuid: asset.uuid, kind: asset.kind, resource: vectorResource(asset.uuid) } : undefined;
		},
	};
}

function readVectorFiles(): { readonly file: string; readonly vector: IRendererConformanceVectorFile }[] {
	const dir = join(libraryDir, 'vectors');
	return readdirSync(dir).filter(name => name.endsWith('.json')).sort().map(file => ({ file, vector: JSON.parse(readFileSync(join(dir, file), 'utf8')) }));
}

function parse(markup: string): Document {
	return new JSDOM(`<!DOCTYPE html><body>${markup}</body>`).window.document;
}

/** Inline style of an element as a map (react-dom/server writes `name:value;...`). */
function styleOf(element: Element): Map<string, string> {
	return new Map((element.getAttribute('style') ?? '').split(';').filter(Boolean).map(entry => {
		const separator = entry.indexOf(':');
		return [entry.slice(0, separator).trim(), entry.slice(separator + 1).trim()] as [string, string];
	}));
}

/** The Presentation semantics of the Renderer Binding element, read from the marker attributes and checked against the drawn DOM. */
function semanticsOf(executor: string, element: Element, where: string): { readonly semantics: IRendererPresentationSemantics; readonly image: string | undefined } {
	assert.equal(element.getAttribute('data-pae-renderer'), executor, `${where}: data-pae-renderer`);
	const visible = element.getAttribute('data-pae-visible') === 'true';
	assert.equal(styleOf(element).get('display') === 'none', !visible, `${where}: hidden exactly when not visible`);
	const placement = { x: Number(element.getAttribute('data-pae-x')), y: Number(element.getAttribute('data-pae-y')), scale: Number(element.getAttribute('data-pae-scale')) };
	const style = styleOf(element);
	assert.equal(style.get('position'), 'absolute', where);
	assert.equal(style.get('left'), `${rendererCanvas.width / 2 + placement.x}px`, `${where}: left = Canvas centre + x (identity camera)`);
	assert.equal(style.get('top'), `${rendererCanvas.height / 2 + placement.y}px`, `${where}: top = Canvas centre + y (identity camera)`);
	assert.equal(style.get('transform'), `scale(${placement.scale})`, `${where}: scale`);
	const images = [...element.querySelectorAll('img[data-pae-image]')];
	assert.ok(images.length <= 1, where);
	const image = images[0]?.getAttribute('src') ?? undefined;
	const textElement = element.querySelector('[data-pae-text]');
	switch (executor) {
		case 'Gauge': {
			const fill = element.querySelector('[data-pae-gauge-ratio]');
			assert.ok(fill && textElement, `${where}: Gauge bar and value text`);
			const ratio = Number(fill.getAttribute('data-pae-gauge-ratio'));
			assert.equal(styleOf(fill).get('width'), `${ratio * 100}%`, `${where}: bar fill width = ratio`);
			return { semantics: { visible, gauge_ratio: ratio, text: textElement.textContent ?? '', placement }, image };
		}
		case 'Text':
			assert.ok(textElement, `${where}: Text value`);
			return { semantics: { visible, text: textElement.textContent ?? '', placement }, image };
		default:
			assert.equal(textElement, null, `${where}: Sprite draws no text`);
			return { semantics: { visible, placement }, image };
	}
}

test('the Library Resource is materialized and every react Registry entry resolves to its exported Presentation', async () => {
	const react = rendererLibraryResources.filter(resource => resource.language === 'react').map(resource => resource.path);
	assert.deepEqual(react, ['presentation/react/gauge.tsx', 'presentation/react/sprite.tsx', 'presentation/react/support.tsx', 'presentation/react/text.tsx']);
	for (const resource of rendererLibraryResources) {
		assert.equal(readFileSync(join(materialized, ...resource.path.split('/')), 'utf8'), resource.content, resource.path);
	}
	assert.deepEqual(rendererLibraryRegistry.map(entry => entry.executor), ['Gauge', 'Sprite', 'Text']);
	for (const entry of rendererLibraryRegistry) {
		const resolved = resolveRendererPresentation(entry.executor, 'browser', 'react');
		assert.ok(resolved.ok, entry.executor);
		const { path, symbol } = resolved.implementation;
		assert.ok(path && symbol && react.includes(path), entry.executor);
		const module = await import(`../.library/${path.replace(/\.tsx$/, '.js')}`) as Record<string, unknown>;
		const presentation = module[symbol] as ICoreRendererPresentation<unknown> | undefined;
		assert.ok(presentation, `${path} exports ${symbol}`);
		assert.equal(presentation.executor, entry.executor);
		assert.equal(presentation.projection.executor, entry.executor);
		assert.equal(presentations[entry.executor], presentation);
	}
});

test('canvas constants = contract.ts rendererCanvas, identity camera', () => {
	assert.deepEqual({ ...rendererCanvasLayout, camera: { ...rendererCanvasLayout.camera } }, {
		width: rendererCanvas.width, height: rendererCanvas.height, unplacedSpacing: rendererCanvas.unplacedSpacing, camera: { ...rendererCanvas.identityCamera },
	});
	const document = parse(renderToStaticMarkup(<RendererCanvas items={[]} presentations={presentations} host={{ resolveAsset: () => undefined }} />));
	const canvas = document.querySelector('[data-pae-renderer-canvas]');
	assert.ok(canvas);
	assert.equal(styleOf(canvas).get('width'), `${rendererCanvas.width}px`);
	assert.equal(styleOf(canvas).get('height'), `${rendererCanvas.height}px`);
});

const vectorFiles = readVectorFiles();

test('every Registry executor has one vectors file and every file passes the vector JSON schema check', () => {
	assert.deepEqual(vectorFiles.map(({ file }) => file), ['gauge.json', 'sprite.json', 'text.json']);
	for (const { file, vector } of vectorFiles) {
		assert.deepEqual(validateRendererConformanceVectorFile(vector, rendererContracts), [], file);
	}
});

for (const { file, vector } of vectorFiles) {
	test(`${vector.executor}: every case of vectors/${file} rendered with react-dom/server`, () => {
		let executed = 0;
		for (const item of vector.cases) {
			const where = `${vector.executor} / ${item.name}`;
			const host = vectorHost(item);
			const items: IRendererCanvasItem[] = [{ binding_uuid: bindingUuid, executor: vector.executor, inputs: item.inputs as RendererInputs }];
			const [layout] = layoutRendererCanvas(items, presentations, host);
			const document = parse(renderToStaticMarkup(<RendererCanvas items={items} presentations={presentations} host={host} />));
			const elements = [...document.querySelectorAll(`[data-pae-item="${bindingUuid}"]`)];
			assert.equal(elements.length, 1, `${where}: one element per Renderer Binding`);
			const [element] = elements;
			if (isRendererConformanceError(item.expect)) {
				assert.equal(layout.ok, false, `${where}: Projection failure`);
				assert.ok(element.hasAttribute('data-pae-renderer-error'), `${where}: error element`);
				assert.equal(element.getAttribute('data-pae-renderer'), vector.executor, where);
				assert.ok(element.getAttribute('data-pae-renderer-error'), `${where}: reason`);
				assert.equal(element.querySelector('[data-pae-text], [data-pae-gauge-ratio], img'), null, `${where}: no default / JSON display`);
				executed++;
				continue;
			}
			assert.ok(layout.ok, `${where}: ${layout.ok ? '' : layout.reason}`);
			assert.ok(Object.isFrozen(layout.projection), `${where}: frozen`);
			assert.deepEqual(comparableRendererProjection(layout.projection), item.expect.projection, `${where}: projection`);
			assert.equal(element.hasAttribute('data-pae-renderer-error'), false, where);
			const presentation = semanticsOf(vector.executor, element, where);
			assert.deepEqual(presentation.semantics, item.expect.presentation, `${where}: presentation`);
			const asset = (layout.projection as { readonly asset?: { readonly uuid: string } | null }).asset;
			assert.equal(presentation.image, asset ? vectorResource(asset.uuid) : undefined, `${where}: Sprite image = the resolved Asset resource, none without an Asset`);
			executed++;
		}
		assert.equal(executed, vector.cases.length, 'no case skipped');
	});
}

test('Canvas: Gauge / Text stacked in Binding order, Sprite placed by position, an error affects only its Binding, missing executor is a RendererResolveError', () => {
	const host: IRendererProjectionHost = { resolveAsset: uuid => uuid === 'a1' ? { uuid, kind: 'image', resource: 'img/a1.png' } : undefined };
	const items: IRendererCanvasItem[] = [
		{ binding_uuid: 'b1', executor: 'Gauge', inputs: { value: { value: 0.5 } } },
		{ binding_uuid: 'b2', executor: 'Sprite', inputs: { position_x: { value: 10 }, position_y: { value: 20 }, asset: { asset_uuid: 'a1' } } },
		{ binding_uuid: 'b3', executor: 'Text', inputs: { value: { value: 1 } } },
		{ binding_uuid: 'b4', executor: 'Text', inputs: { value: { value: 'hi' } } },
		{ binding_uuid: 'b5', executor: 'MyRenderer', inputs: {} },
		{ binding_uuid: 'b6', executor: 'Gauge', inputs: {} },
	];
	const document = parse(renderToStaticMarkup(<RendererCanvas items={items} presentations={presentations} host={host} />));
	const at = (uuid: string) => document.querySelector(`[data-pae-item="${uuid}"]`)!;
	assert.deepEqual([...document.querySelectorAll('[data-pae-item]')].map(element => element.getAttribute('data-pae-item')), ['b1', 'b2', 'b3', 'b4', 'b5', 'b6']);
	assert.deepEqual(semanticsOf('Gauge', at('b1'), 'b1').semantics.placement, { x: 0, y: 0, scale: 1 });
	assert.deepEqual(semanticsOf('Sprite', at('b2'), 'b2'), { semantics: { visible: true, placement: { x: 10, y: 20, scale: 1 } }, image: 'img/a1.png' });
	assert.match(at('b3').getAttribute('data-pae-renderer-error') ?? '', /Text: input 'value' must be text/);
	assert.deepEqual(semanticsOf('Text', at('b4'), 'b4').semantics, { visible: true, text: 'hi', placement: { x: 0, y: rendererCanvas.unplacedSpacing, scale: 1 } });
	assert.equal(at('b5').getAttribute('data-pae-renderer'), 'MyRenderer');
	assert.equal(at('b5').getAttribute('data-pae-renderer-error'), `missing implementation: no Renderer for executor 'MyRenderer'`);
	assert.deepEqual(semanticsOf('Gauge', at('b6'), 'b6').semantics, { visible: true, gauge_ratio: 0, text: '', placement: { x: 0, y: 2 * rendererCanvas.unplacedSpacing, scale: 1 } });
	assert.equal(document.body.textContent?.includes('{'), false, 'no JSON display');
	const inherited = Object.create({ Gauge: GaugeRenderer }) as RendererPresentations;
	assert.equal(layoutRendererCanvas([items[0]], inherited, host)[0].ok, false, 'only own Renderer configuration entries resolve');
	assert.equal(layoutRendererCanvas([items[0]], { Gauge: TextRenderer }, host)[0].ok, false, 'a Presentation of another executor is not used');
});

test('onRendererError(binding uuid, executor, reason) notifies each error once per distinct error set (react-dom/client)', async () => {
	const dom = new JSDOM('<!DOCTYPE html><body><div id="root"></div></body>');
	const globals = globalThis as Record<string, unknown>;
	const saved = { window: globals.window, document: globals.document, IS_REACT_ACT_ENVIRONMENT: globals.IS_REACT_ACT_ENVIRONMENT };
	globals.window = dom.window;
	globals.document = dom.window.document;
	globals.IS_REACT_ACT_ENVIRONMENT = true;
	try {
		const host: IRendererProjectionHost = { resolveAsset: () => undefined };
		const calls: [string, string, string][] = [];
		const onRendererError = (binding_uuid: string, executor: string, reason: string) => calls.push([binding_uuid, executor, reason]);
		const root = createRoot(dom.window.document.getElementById('root')!);
		const failing: IRendererCanvasItem[] = [
			{ binding_uuid: 'b1', executor: 'Sprite', inputs: { asset: { asset_uuid: 'missing' } } },
			{ binding_uuid: 'b2', executor: 'Gauge', inputs: { value: { value: 0.5 } } },
			{ binding_uuid: 'b3', executor: 'Particle', inputs: {} },
		];
		await act(async () => root.render(<RendererCanvas items={failing} presentations={presentations} host={host} onRendererError={onRendererError} />));
		assert.deepEqual(calls, [
			['b1', 'Sprite', `Sprite: input 'asset' Asset 'missing' cannot be resolved`],
			['b3', 'Particle', `missing implementation: no Renderer for executor 'Particle'`],
		]);
		assert.equal(dom.window.document.querySelectorAll('[data-pae-renderer-error]').length, 2);
		assert.equal(dom.window.document.querySelector('[data-pae-item="b2"]')?.getAttribute('data-pae-renderer'), 'Gauge', 'the other Binding is still drawn');
		await act(async () => root.render(<RendererCanvas items={[...failing]} presentations={presentations} host={host} onRendererError={onRendererError} />));
		assert.equal(calls.length, 2, 'a re-render with the same errors does not notify again');
		await act(async () => root.render(<RendererCanvas items={[failing[1]]} presentations={presentations} host={host} onRendererError={onRendererError} />));
		assert.equal(calls.length, 2, 'no error, no notification');
		assert.equal(dom.window.document.querySelectorAll('[data-pae-renderer-error]').length, 0);
		await act(async () => root.render(<RendererCanvas items={[failing[1], { ...failing[1], binding_uuid: 'b4', inputs: { value: { value: Number.NaN } } }]} presentations={presentations} host={host} onRendererError={onRendererError} />));
		assert.deepEqual(calls.slice(2), [['b4', 'Gauge', `Gauge: input 'value' must be a finite double`]]);
		await act(async () => root.unmount());
	} finally {
		Object.assign(globals, saved);
	}
});
