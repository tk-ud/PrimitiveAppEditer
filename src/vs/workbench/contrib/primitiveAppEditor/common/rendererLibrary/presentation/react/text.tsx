/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Renderer Library, React Presentation of Text (renderer.library-react)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (27. Renderer Library: Renderer Contract Presentation)
 *  Imports only react and the projection/typescript/ sources. Outside the Code OSS build (src/tsconfig.json: *.ts only).
 *--------------------------------------------------------------------------------------------*/

import { type ReactElement } from 'react';
import { type ITextProjection, textRenderer } from '../../projection/typescript/text.js';
import { type ICoreRendererPresentation, type IRendererPresentationProps, RendererElement } from './support.js';

/** Text: the value (data-pae-text; null -> empty). Stacked from the origin in Renderer Binding order. */
function TextView({ binding_uuid, projection, placement }: IRendererPresentationProps<ITextProjection>): ReactElement {
	return (
		<RendererElement binding_uuid={binding_uuid} executor={'Text'} placement={placement} visible={true}>
			<span data-pae-text={''} style={{ whiteSpace: 'pre' }}>{projection.value ?? ''}</span>
		</RendererElement>
	);
}

export const TextRenderer: ICoreRendererPresentation<ITextProjection> = Object.freeze({
	executor: 'Text',
	projection: textRenderer,
	Component: TextView,
});
