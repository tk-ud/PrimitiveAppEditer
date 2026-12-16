/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Renderer Library, TypeScript Projection of Gauge (renderer.library-contract)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (27. Primitive Renderer Catalog, 27. Renderer Library: Renderer Contract)
 *  Self-contained: relative imports inside projection/typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { ICoreRendererProjection, IRendererProjectionHost, readDouble, RendererInputs } from './support.js';

/** Bar display of a number. `value` is null when unbound or the state value is null. */
export interface IGaugeProjection {
	readonly kind: 'gauge';
	readonly value: number | null;
}

/** Gauge: inputs value (double) -> { kind: gauge, value: double | null }. */
export const gaugeRenderer: ICoreRendererProjection<IGaugeProjection> = Object.freeze({
	executor: 'Gauge',
	project: (inputs: RendererInputs, _host: IRendererProjectionHost): IGaugeProjection => Object.freeze({
		kind: 'gauge' as const,
		value: readDouble('Gauge', inputs, 'value', null),
	}),
});
