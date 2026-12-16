/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Renderer Canvas DOM reading (build.renderer-library-integration)
 *  Specification: App Editer.md 31. Renderer Library Integration (Application Contract: data-pae-renderer / data-pae-item /
 *  data-pae-renderer-error), Deploy Configuration.md 7.2 E2E step 14. Shared by run.ts and renderer.ts.
 *  The Presentation semantics are read from the generated UI DOM markers only; pixel exactness is not compared.
 *--------------------------------------------------------------------------------------------*/

/** One element of the generated Renderer Canvas as the browser rendered it. */
export interface IDomRendererItem {
	readonly binding_uuid: string;
	readonly executor: string;
	/** data-pae-renderer-error (an error element of this Binding), else undefined. */
	readonly error?: string;
	readonly visible?: boolean;
	readonly placement?: { readonly x: number; readonly y: number; readonly scale: number };
	readonly gauge_ratio?: number;
	readonly text?: string;
	/** Sprite: the img src (the resolveAsset url). */
	readonly image?: string;
	/** The element's text content (Application Renderers). */
	readonly content: string;
}

export interface IDomRendererCanvas {
	/** A data-pae-renderer-canvas element exists (the Renderer Canvas is drawn). */
	readonly canvas: boolean;
	readonly items: readonly IDomRendererItem[];
	/** data-pae-renderer-registration-error of the generated Renderer Canvas (RendererRegistrationError), else undefined. */
	readonly registrationError?: { readonly executors: string; readonly message: string };
	/** The Application onRendererError notifications (ui/application/renderers.tsx records them on globalThis). */
	readonly notified: readonly { readonly binding_uuid: string; readonly executor: string; readonly reason: string }[];
	/** A JSON display of the values exists (a <pre> element / GenericRenderer): must never happen. */
	readonly json: boolean;
}

/** Runs in the browser (page.evaluate): reads the Renderer Canvas markers. Self-contained (no closure). */
export function readRendererCanvasInPage(): IDomRendererCanvas {
	const number = (value: string | null) => value === null ? undefined : Number(value);
	const items = Array.from(document.querySelectorAll<HTMLElement>('[data-pae-item]')).map(element => {
		const error = element.getAttribute('data-pae-renderer-error') ?? undefined;
		const ratio = element.querySelector('[data-pae-gauge-ratio]')?.getAttribute('data-pae-gauge-ratio') ?? null;
		const text = element.querySelector('[data-pae-text]');
		const image = element.querySelector('img[data-pae-image]');
		const x = number(element.getAttribute('data-pae-x'));
		return {
			binding_uuid: element.getAttribute('data-pae-item') ?? '',
			executor: element.getAttribute('data-pae-renderer') ?? '',
			...(error !== undefined ? { error } : {}),
			...(element.hasAttribute('data-pae-visible') ? { visible: element.getAttribute('data-pae-visible') === 'true' } : {}),
			...(x !== undefined ? { placement: { x, y: number(element.getAttribute('data-pae-y'))!, scale: number(element.getAttribute('data-pae-scale'))! } } : {}),
			...(ratio !== null ? { gauge_ratio: Number(ratio) } : {}),
			...(text ? { text: text.textContent ?? '' } : {}),
			...(image ? { image: image.getAttribute('src') ?? '' } : {}),
			content: element.textContent ?? '',
		};
	});
	const registration = document.querySelector('[data-pae-renderer-registration-error]');
	return {
		canvas: document.querySelector('[data-pae-renderer-canvas]') !== null,
		items,
		...(registration ? { registrationError: { executors: registration.getAttribute('data-pae-renderer-registration-error') ?? '', message: registration.getAttribute('data-pae-renderer-error') ?? '' } } : {}),
		notified: ((globalThis as unknown as { __paeRendererErrors?: IDomRendererCanvas['notified'] }).__paeRendererErrors ?? []).map(entry => ({ ...entry })),
		json: document.querySelector('main pre, #renderer-check pre') !== null,
	};
}

/** The Editor-comparable semantics of a drawn Core item (the Sprite image is compared by its bytes, not by its reference). */
export function comparableSemantics(item: { readonly binding_uuid: string; readonly executor: string; readonly visible?: boolean; readonly placement?: unknown; readonly gauge_ratio?: number; readonly text?: string }): unknown {
	return {
		binding_uuid: item.binding_uuid,
		executor: item.executor,
		visible: item.visible,
		placement: item.placement,
		...(item.gauge_ratio !== undefined ? { gauge_ratio: item.gauge_ratio } : {}),
		...(item.text !== undefined ? { text: item.text } : {}),
	};
}
