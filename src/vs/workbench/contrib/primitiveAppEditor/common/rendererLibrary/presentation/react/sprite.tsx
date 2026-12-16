/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Renderer Library, React Presentation of Sprite (renderer.library-react)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (27. Renderer Library: Renderer Contract Presentation)
 *  Imports only react and the projection/typescript/ sources. Outside the Code OSS build (src/tsconfig.json: *.ts only).
 *--------------------------------------------------------------------------------------------*/

import { type ReactElement } from 'react';
import { type ISpriteProjection, spriteRenderer } from '../../projection/typescript/sprite.js';
import { type ICoreRendererPresentation, type IRendererPresentationProps, RendererElement } from './support.js';

/**
 * Sprite: the Asset image (the Host resolved `resource`, data-pae-image) at (position_x, position_y) scaled by scale;
 * visible false -> hidden; asset null -> no image.
 */
function SpriteView({ binding_uuid, projection, placement }: IRendererPresentationProps<ISpriteProjection>): ReactElement {
	return (
		<RendererElement binding_uuid={binding_uuid} executor={'Sprite'} placement={placement} visible={projection.visible}>
			{projection.asset ? <img data-pae-image={''} src={projection.asset.resource} alt={''} draggable={false} /> : null}
		</RendererElement>
	);
}

export const SpriteRenderer: ICoreRendererPresentation<ISpriteProjection> = Object.freeze({
	executor: 'Sprite',
	projection: spriteRenderer,
	position: (projection: ISpriteProjection) => ({ x: projection.position_x, y: projection.position_y, scale: projection.scale }),
	Component: SpriteView,
});
