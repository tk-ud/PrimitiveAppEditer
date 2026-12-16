/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Renderer Library, React Presentation support: Renderer Canvas (renderer.library-react)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (27. Renderer Library: Renderer Contract Presentation,
 *  31. Renderer Library Integration: Application Contract)
 *  Imports only react and the projection/typescript/ sources (no Next.js, DOM-only or other npm package). Outside the
 *  Code OSS build (src/tsconfig.json compiles *.ts only); embedded in the Library Resource for the generated Next.js UI.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, type ReactElement, type ReactNode } from 'react';
import { type ICoreRendererProjection, type IRendererProjectionHost, type RendererInputs } from '../../projection/typescript/support.js';

/**
 * Renderer = `Runtime State -> Projection -> Presentation`. This directory is the Presentation stage for React: the Renderer
 * Canvas runs the TypeScript Projection of every Renderer Binding and draws the Projection with the executor component.
 *
 * Canvas constants (contract.ts rendererCanvas = Editor debugCanvasViewport): width / height in CSS pixels and the world
 * spacing of unplaced elements. The world origin is the Canvas centre. The Web has no camera operation: identity camera.
 */
export const rendererCanvasLayout = Object.freeze({
	width: 640,
	height: 360,
	unplacedSpacing: 32,
	camera: Object.freeze({ x: 0, y: 0, zoom: 1 }),
});

/** World placement relative to the Canvas centre and the rendered scale. */
export interface IRendererPlacement {
	readonly x: number;
	readonly y: number;
	readonly scale: number;
}

/** Props of a Core Renderer Presentation component. */
export interface IRendererPresentationProps<TProjection> {
	readonly binding_uuid: string;
	readonly projection: TProjection;
	readonly placement: IRendererPlacement;
}

/**
 * A Core Renderer Presentation (Renderer Library Registry `symbol` of presentation/react/<executor>.tsx): the executor, its
 * TypeScript Projection, how it is placed (`position` from the Projection, or stacked from the origin in Renderer Binding
 * order when absent) and the component drawing the Projection.
 */
export interface ICoreRendererPresentation<TProjection> {
	readonly executor: string;
	readonly projection: ICoreRendererProjection<TProjection>;
	// Method signatures (bivariant parameters), so an executor Presentation is an ICoreRendererPresentation<unknown>.
	position?(projection: TProjection): IRendererPlacement;
	Component(props: IRendererPresentationProps<TProjection>): ReactElement;
}

/** One Renderer Binding to draw: binding uuid, logical executor and the bound inputs read from the Runtime State. */
export interface IRendererCanvasItem {
	readonly binding_uuid: string;
	readonly executor: string;
	readonly inputs: RendererInputs;
}

/** onRendererError(binding uuid, executor, reason): Projection failure / Resolve failure (31. Application Contract). */
export type RendererErrorListener = (binding_uuid: string, executor: string, reason: string) => void;

/** An executor without an implementation in the Renderer configuration (no fallback to another / JSON display). */
export class RendererResolveError extends Error {
	constructor(readonly executor: string) {
		super(`missing implementation: no Renderer for executor '${executor}'`);
		this.name = 'RendererResolveError';
	}
}

/** A laid out Renderer Binding: drawn by its Presentation, or an error of this Binding only. */
export type RendererCanvasLayoutItem =
	| { readonly ok: true; readonly binding_uuid: string; readonly executor: string; readonly presentation: ICoreRendererPresentation<unknown>; readonly projection: unknown; readonly placement: IRendererPlacement }
	| { readonly ok: false; readonly binding_uuid: string; readonly executor: string; readonly reason: string };

/** The Renderer configuration: executor -> Presentation. Only own entries are read. */
export type RendererPresentations = Readonly<Record<string, ICoreRendererPresentation<unknown>>>;

function presentationOf(presentations: RendererPresentations, executor: string): ICoreRendererPresentation<unknown> | undefined {
	return Object.prototype.hasOwnProperty.call(presentations, executor) ? presentations[executor] : undefined;
}

/**
 * Lays out the Canvas (pure): per Renderer Binding, Resolve the executor, run its Projection and place it (position, or
 * stacked by `unplacedSpacing` in Binding order). A Resolve or Projection failure becomes an error item of that Binding only
 * (never a default, 0, null or JSON display); the other Bindings are still drawn and an error takes no stacked slot.
 */
export function layoutRendererCanvas(items: readonly IRendererCanvasItem[], presentations: RendererPresentations, host: IRendererProjectionHost): readonly RendererCanvasLayoutItem[] {
	let unplaced = 0;
	return Object.freeze(items.map((item): RendererCanvasLayoutItem => {
		const presentation = presentationOf(presentations, item.executor);
		if (!presentation || presentation.executor !== item.executor) {
			return Object.freeze({ ok: false as const, binding_uuid: item.binding_uuid, executor: item.executor, reason: new RendererResolveError(item.executor).message });
		}
		let projection: unknown;
		try {
			projection = presentation.projection.project(item.inputs, host);
		} catch (error) {
			return Object.freeze({ ok: false as const, binding_uuid: item.binding_uuid, executor: item.executor, reason: error instanceof Error ? error.message : String(error) });
		}
		const placement = presentation.position
			? presentation.position(projection)
			: { x: 0, y: rendererCanvasLayout.unplacedSpacing * unplaced++, scale: 1 };
		return Object.freeze({ ok: true as const, binding_uuid: item.binding_uuid, executor: item.executor, presentation, projection, placement: Object.freeze({ ...placement }) });
	}));
}

/** Props of the element a Presentation draws its Projection in. */
export interface IRendererElementProps {
	readonly binding_uuid: string;
	readonly executor: string;
	readonly placement: IRendererPlacement;
	readonly visible: boolean;
	readonly children?: ReactNode;
}

/**
 * The element of one Renderer Binding, placed on the Canvas by the identity camera. Markers (GUI verification / E2E compare
 * the Presentation semantics from the DOM): data-pae-renderer (executor), data-pae-item (binding uuid), data-pae-x / -y /
 * -scale (world placement), data-pae-visible.
 */
export function RendererElement({ binding_uuid, executor, placement, visible, children }: IRendererElementProps): ReactElement {
	const { width, height, camera } = rendererCanvasLayout;
	const left = (placement.x - camera.x) * camera.zoom + width / 2;
	const top = (placement.y - camera.y) * camera.zoom + height / 2;
	return (
		<div
			data-pae-renderer={executor}
			data-pae-item={binding_uuid}
			data-pae-x={String(placement.x)}
			data-pae-y={String(placement.y)}
			data-pae-scale={String(placement.scale * camera.zoom)}
			data-pae-visible={String(visible)}
			style={{ position: 'absolute', left, top, transform: `scale(${placement.scale * camera.zoom})`, transformOrigin: '0 0', display: visible ? undefined : 'none' }}
		>
			{children}
		</div>
	);
}

/** The error element of one Renderer Binding (data-pae-renderer-error = the reason). */
export function RendererErrorElement({ binding_uuid, executor, reason }: { readonly binding_uuid: string; readonly executor: string; readonly reason: string }): ReactElement {
	return (
		<div role={'alert'} data-pae-renderer={executor} data-pae-item={binding_uuid} data-pae-renderer-error={reason}>
			{`${executor}: ${reason}`}
		</div>
	);
}

export interface IRendererCanvasProps {
	readonly items: readonly IRendererCanvasItem[];
	readonly presentations: RendererPresentations;
	readonly host: IRendererProjectionHost;
	readonly onRendererError?: RendererErrorListener;
}

/**
 * RendererCanvas (31. Application Contract): draws the Renderer Bindings on a Canvas of the contract size with the identity
 * camera. Errors are shown per Binding and notified once per distinct error set through onRendererError.
 */
export function RendererCanvas({ items, presentations, host, onRendererError }: IRendererCanvasProps): ReactElement {
	const layout = layoutRendererCanvas(items, presentations, host);
	const errors = layout.filter((item): item is Extract<RendererCanvasLayoutItem, { ok: false }> => !item.ok);
	const errorsKey = JSON.stringify(errors.map(error => [error.binding_uuid, error.executor, error.reason]));
	const listener = useRef(onRendererError);
	listener.current = onRendererError;
	useEffect(() => {
		for (const [binding_uuid, executor, reason] of JSON.parse(errorsKey) as [string, string, string][]) {
			listener.current?.(binding_uuid, executor, reason);
		}
	}, [errorsKey]);
	const { width, height } = rendererCanvasLayout;
	return (
		<div data-pae-renderer-canvas={''} style={{ position: 'relative', width, height, overflow: 'hidden' }}>
			{layout.map(item => {
				if (!item.ok) {
					return <RendererErrorElement key={item.binding_uuid} binding_uuid={item.binding_uuid} executor={item.executor} reason={item.reason} />;
				}
				const { Component } = item.presentation;
				return <Component key={item.binding_uuid} binding_uuid={item.binding_uuid} projection={item.projection} placement={item.placement} />;
			})}
		</div>
	);
}
