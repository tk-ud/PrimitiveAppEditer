/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Renderer Library, React Presentation of Gauge (renderer.library-react)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (27. Renderer Library: Renderer Contract Presentation)
 *  Imports only react and the projection/typescript/ sources. Outside the Code OSS build (src/tsconfig.json: *.ts only).
 *--------------------------------------------------------------------------------------------*/

import { type ReactElement } from 'react';
import { gaugeRenderer, type IGaugeProjection } from '../../projection/typescript/gauge.js';
import { type ICoreRendererPresentation, type IRendererPresentationProps, RendererElement } from './support.js';

/** Bar fill = clamp(value, 0, 1), null -> 0. */
function fillRatio(value: number | null): number {
	return value === null ? 0 : Math.min(1, Math.max(0, value));
}

/**
 * Gauge: a bar filled by clamp(value, 0, 1) (data-pae-gauge-ratio) and the value as a string (data-pae-text; null -> no
 * text). Stacked from the origin in Renderer Binding order.
 */
function GaugeView({ binding_uuid, projection, placement }: IRendererPresentationProps<IGaugeProjection>): ReactElement {
	const ratio = fillRatio(projection.value);
	return (
		<RendererElement binding_uuid={binding_uuid} executor={'Gauge'} placement={placement} visible={true}>
			<div data-pae-gauge-bar={''} style={{ position: 'relative', width: 120, height: 12, border: '1px solid currentColor' }}>
				<div data-pae-gauge-ratio={String(ratio)} style={{ width: `${ratio * 100}%`, height: '100%', background: 'currentColor' }} />
			</div>
			<span data-pae-text={''}>{projection.value === null ? '' : String(projection.value)}</span>
		</RendererElement>
	);
}

export const GaugeRenderer: ICoreRendererPresentation<IGaugeProjection> = Object.freeze({
	executor: 'Gauge',
	projection: gaugeRenderer,
	Component: GaugeView,
});
