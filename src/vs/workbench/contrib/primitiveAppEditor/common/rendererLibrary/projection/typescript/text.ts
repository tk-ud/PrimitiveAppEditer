/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Renderer Library, TypeScript Projection of Text (renderer.library-contract)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (27. Primitive Renderer Catalog, 27. Renderer Library: Renderer Contract)
 *  Self-contained: relative imports inside projection/typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { ICoreRendererProjection, IRendererProjectionHost, readText, RendererInputs } from './support.js';

/** Text display. `value` is null when unbound or the state value is null. */
export interface ITextProjection {
	readonly kind: 'text';
	readonly value: string | null;
}

/** Text: inputs value (text) -> { kind: text, value: text | null }. */
export const textRenderer: ICoreRendererProjection<ITextProjection> = Object.freeze({
	executor: 'Text',
	project: (inputs: RendererInputs, _host: IRendererProjectionHost): ITextProjection => Object.freeze({
		kind: 'text' as const,
		value: readText('Text', inputs, 'value'),
	}),
});
