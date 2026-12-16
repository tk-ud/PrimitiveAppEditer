/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Renderer Library, TypeScript Projection support (renderer.library-contract)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (27. Renderer Library: Renderer Contract)
 *  Self-contained: no import at all (no Editor module, Node built-in, npm package, Node-only global or DOM API), so the
 *  Projection is imported by the Editor Preview (common layer) and integrated as source into a Web Frontend.
 *--------------------------------------------------------------------------------------------*/

/**
 * Renderer = `Runtime State -> Projection -> Presentation`. This directory is the Projection stage in TypeScript: it
 * validates the bound input values, applies the contract defaults and decides the Projection value. Presentation (drawing
 * the Projection) belongs to the framework specific implementations.
 */

/** A Projection failure (27. Renderer Contract: never completed with a default, 0, null or a JSON display). */
export class RendererProjectionError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'RendererProjectionError';
	}
}

/** One bound Renderer input: a Runtime State value (`null` = no value) or an Asset reference by UUID. Absent = unbound. */
export type RendererInput =
	| { readonly value: unknown }
	| { readonly asset_uuid: string };

/** Renderer input name -> bound input. Only own properties are read (an inherited name is unbound). */
export type RendererInputs = Readonly<Record<string, RendererInput>>;

/**
 * A resolved Asset as the Host supplies it. `resource` is the Host resolved display Resource reference (Editor: the Working
 * Directory Resource URI of the Asset Editor image preview; Web: the resolveAsset url). `source` (the Working Directory
 * relative path) is supplied by the Editor only; a generated Application has no source.
 */
export interface IRendererAssetDescriptor {
	readonly uuid: string;
	readonly kind: string;
	readonly resource: string;
	readonly source?: string;
}

/** The Host of a Projection: Asset Resolve by UUID (`undefined` = the Asset cannot be resolved). */
export interface IRendererProjectionHost {
	resolveAsset(uuid: string): IRendererAssetDescriptor | undefined;
}

/** A Core Renderer Projection implementation: a pure read of its inputs. */
export interface ICoreRendererProjection<TProjection> {
	readonly executor: string;
	project(inputs: RendererInputs, host: IRendererProjectionHost): TProjection;
}

/** The Asset kinds a Sprite displays (27. Renderer Contract: any other kind is a Projection failure). */
export const spriteAssetKinds: readonly string[] = Object.freeze(['image', 'sprite']);

function ownInput(inputs: RendererInputs, name: string): RendererInput | undefined {
	return Object.prototype.hasOwnProperty.call(inputs, name) ? inputs[name] : undefined;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
	return typeof value === 'object' && value !== null;
}

/** A bound state value; `undefined` when the input is unbound or the state value is null. */
function stateValue(executor: string, inputs: RendererInputs, name: string): unknown {
	const input = ownInput(inputs, name);
	if (input === undefined) {
		return undefined;
	}
	if (!isRecord(input) || !Object.prototype.hasOwnProperty.call(input, 'value')) {
		throw new RendererProjectionError(`${executor}: input '${name}' must be bound to a Runtime State address, not an Asset`);
	}
	const value = (input as { readonly value: unknown }).value;
	return value === null ? undefined : value;
}

/** A finite double, or `fallback` when unbound / null. */
export function readDouble(executor: string, inputs: RendererInputs, name: string, fallback: number): number;
export function readDouble(executor: string, inputs: RendererInputs, name: string, fallback: number | null): number | null;
export function readDouble(executor: string, inputs: RendererInputs, name: string, fallback: number | null): number | null {
	const value = stateValue(executor, inputs, name);
	if (value === undefined) {
		return fallback;
	}
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		throw new RendererProjectionError(`${executor}: input '${name}' must be a finite double`);
	}
	return value;
}

/** A bool, or `fallback` when unbound / null. */
export function readBool(executor: string, inputs: RendererInputs, name: string, fallback: boolean): boolean {
	const value = stateValue(executor, inputs, name);
	if (value === undefined) {
		return fallback;
	}
	if (typeof value !== 'boolean') {
		throw new RendererProjectionError(`${executor}: input '${name}' must be a bool`);
	}
	return value;
}

/** A text, or null when unbound / null. */
export function readText(executor: string, inputs: RendererInputs, name: string): string | null {
	const value = stateValue(executor, inputs, name);
	if (value === undefined) {
		return null;
	}
	if (typeof value !== 'string') {
		throw new RendererProjectionError(`${executor}: input '${name}' must be text`);
	}
	return value;
}

/** The resolved Asset of an `asset_uuid` binding, or null when unbound. The kind must be one of `kinds`. */
export function readAsset(executor: string, inputs: RendererInputs, name: string, host: IRendererProjectionHost, kinds: readonly string[]): IRendererAssetDescriptor | null {
	const input = ownInput(inputs, name);
	if (input === undefined) {
		return null;
	}
	const uuid = isRecord(input) && Object.prototype.hasOwnProperty.call(input, 'asset_uuid') ? (input as { readonly asset_uuid: unknown }).asset_uuid : undefined;
	if (typeof uuid !== 'string') {
		throw new RendererProjectionError(`${executor}: input '${name}' must be bound to an Asset (asset_uuid)`);
	}
	const asset = host.resolveAsset(uuid);
	if (asset === undefined) {
		throw new RendererProjectionError(`${executor}: input '${name}' Asset '${uuid}' cannot be resolved`);
	}
	if (!kinds.includes(asset.kind)) {
		throw new RendererProjectionError(`${executor}: input '${name}' Asset kind '${asset.kind}' is not ${kinds.join(' | ')}`);
	}
	if (typeof asset.resource !== 'string' || asset.resource === '') {
		throw new RendererProjectionError(`${executor}: input '${name}' Asset '${uuid}' has no display resource`);
	}
	return asset;
}
