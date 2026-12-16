/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Renderer Library, TypeScript Projection of Sprite (renderer.library-contract)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (27. Primitive Renderer Catalog, 27. Renderer Library: Renderer Contract)
 *  Self-contained: relative imports inside projection/typescript/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { ICoreRendererProjection, IRendererProjectionHost, readAsset, readBool, readDouble, RendererInputs, spriteAssetKinds } from './support.js';

/**
 * The Asset of a Sprite projection: Asset identity, kind (image | sprite) and the Host resolved display `resource`. The
 * Editor keeps `source` (Working Directory relative path); a generated Application has none. Never display text derived
 * from the UUID.
 */
export interface ISpriteProjectionAsset {
	readonly uuid: string;
	readonly kind: string;
	readonly source?: string;
	readonly resource: string;
}

/**
 * Placement display of an Asset. Unbound placement inputs take neutral values (position 0, scale 1, visible true);
 * `asset` is null when unbound.
 */
export interface ISpriteProjection {
	readonly kind: 'sprite';
	readonly position_x: number;
	readonly position_y: number;
	readonly scale: number;
	readonly visible: boolean;
	readonly asset: ISpriteProjectionAsset | null;
}

/** Sprite: inputs position_x / position_y / scale (double), visible (bool), asset -> placement of an image | sprite Asset. */
export const spriteRenderer: ICoreRendererProjection<ISpriteProjection> = Object.freeze({
	executor: 'Sprite',
	project: (inputs: RendererInputs, host: IRendererProjectionHost): ISpriteProjection => {
		const asset = readAsset('Sprite', inputs, 'asset', host, spriteAssetKinds);
		return Object.freeze({
			kind: 'sprite' as const,
			position_x: readDouble('Sprite', inputs, 'position_x', 0),
			position_y: readDouble('Sprite', inputs, 'position_y', 0),
			scale: readDouble('Sprite', inputs, 'scale', 1),
			visible: readBool('Sprite', inputs, 'visible', true),
			asset: asset ? Object.freeze({
				uuid: asset.uuid,
				kind: asset.kind,
				...(typeof asset.source === 'string' ? { source: asset.source } : {}),
				resource: asset.resource,
			}) : null,
		});
	},
});
