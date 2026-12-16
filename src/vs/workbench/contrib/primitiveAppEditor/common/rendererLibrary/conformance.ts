/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Renderer Conformance Vectors format and schema check (renderer.library-contract)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (27. Renderer Library: Renderer Conformance)
 *  Self-contained except for contract.ts: every runner (Editor mocha, React) reads the same vectors/ and this check.
 *--------------------------------------------------------------------------------------------*/

import { IRendererContract, IRendererPresentationSemantics } from './contract.js';

/**
 * ```text
 * vectors/<executor>.json = { executor, cases: case[] }
 *   case   = { name, inputs, assets?, expect }
 *     name   = "<category>: <description>", category = normal | default | boundary | error
 *     inputs = input name -> { value: <JSON value> } | { asset_uuid } | absent (unbound)
 *     assets = resolved Asset descriptors { uuid, kind } (the Host specific resource is not compared)
 *     expect = { projection: <Projection without resource>, presentation: { visible, gauge_ratio?, text?, placement? } } | { error: true }
 * ```
 * Runners never rewrite or skip a case. A runner whose toolchain is absent is "not executed" and never counted as a success.
 * vectors/ and this module are not part of the Library Resource (never output to an Application).
 */

export const rendererConformanceCategories: readonly string[] = Object.freeze(['normal', 'default', 'boundary', 'error']);

export type RendererConformanceInput = { readonly value: unknown } | { readonly asset_uuid: string };

export interface IRendererConformanceAsset {
	readonly uuid: string;
	readonly kind: string;
}

export type RendererConformanceExpect =
	| { readonly projection: Readonly<Record<string, unknown>>; readonly presentation: IRendererPresentationSemantics }
	| { readonly error: true };

export interface IRendererConformanceCase {
	readonly name: string;
	readonly inputs: Readonly<Record<string, RendererConformanceInput>>;
	readonly assets?: readonly IRendererConformanceAsset[];
	readonly expect: RendererConformanceExpect;
}

export interface IRendererConformanceVectorFile {
	readonly executor: string;
	readonly cases: readonly IRendererConformanceCase[];
}

export function isRendererConformanceError(expect: RendererConformanceExpect): expect is { readonly error: true } {
	return Object.prototype.hasOwnProperty.call(expect, 'error');
}

/** The category of a case name (`normal: ...` -> normal), or undefined. */
export function rendererConformanceCategory(name: string): string | undefined {
	const separator = name.indexOf(':');
	const category = separator < 0 ? '' : name.slice(0, separator);
	return rendererConformanceCategories.includes(category) ? category : undefined;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function keysOf(value: Readonly<Record<string, unknown>>): string[] {
	return Object.keys(value).sort();
}

function sameKeys(value: Readonly<Record<string, unknown>>, keys: readonly string[]): boolean {
	return JSON.stringify(keysOf(value)) === JSON.stringify([...keys].sort());
}

/**
 * Vector JSON schema check against the Renderer Contract of the file's executor: file / case shape, unique case names with
 * a category, input names = contract inputs, each input exactly `{ value }` or `{ asset_uuid }`, Asset descriptors, expect
 * = `{ error: true }` or a Projection with exactly the contract fields (kind = contract kind, Asset `{ uuid, kind }`
 * without resource) and the Presentation semantics keys. Also requires every category to be present. Returns the violations.
 */
export function validateRendererConformanceVectorFile(value: unknown, contracts: readonly IRendererContract[]): readonly string[] {
	const errors: string[] = [];
	if (!isRecord(value) || !sameKeys(value, ['cases', 'executor']) || typeof value.executor !== 'string' || !Array.isArray(value.cases)) {
		return ['file must be { executor, cases[] }'];
	}
	const contract = contracts.find(candidate => candidate.executor === value.executor);
	if (!contract) {
		return [`executor '${value.executor}' has no Renderer Contract`];
	}
	const inputNames = new Set(contract.inputs.map(input => input.name));
	const projectionKeys = ['kind', ...Object.keys(contract.projection.defaults)];
	const names = new Set<string>();
	const categories = new Set<string>();
	for (const [index, item] of (value.cases as unknown[]).entries()) {
		const where = `case ${index}`;
		if (!isRecord(item) || typeof item.name !== 'string' || !isRecord(item.inputs) || !isRecord(item.expect)) {
			errors.push(`${where}: must be { name, inputs, assets?, expect }`);
			continue;
		}
		for (const key of Object.keys(item)) {
			if (!['name', 'inputs', 'assets', 'expect'].includes(key)) {
				errors.push(`${where}: unknown key '${key}'`);
			}
		}
		const category = rendererConformanceCategory(item.name);
		if (!category) {
			errors.push(`${where}: name '${item.name}' has no category (${rendererConformanceCategories.join(' | ')})`);
		} else {
			categories.add(category);
		}
		if (names.has(item.name)) {
			errors.push(`${where}: name '${item.name}' is not unique`);
		}
		names.add(item.name);
		for (const [name, input] of Object.entries(item.inputs)) {
			if (!inputNames.has(name)) {
				errors.push(`${where}: input '${name}' is not a ${contract.executor} input`);
			}
			const valid = isRecord(input) && (sameKeys(input, ['value']) || (sameKeys(input, ['asset_uuid']) && typeof input.asset_uuid === 'string'));
			if (!valid) {
				errors.push(`${where}: input '${name}' must be { value } or { asset_uuid }`);
			}
		}
		if (item.assets !== undefined) {
			if (!Array.isArray(item.assets) || !item.assets.every(asset => isRecord(asset) && sameKeys(asset, ['kind', 'uuid']) && typeof asset.uuid === 'string' && typeof asset.kind === 'string')) {
				errors.push(`${where}: assets must be [{ uuid, kind }]`);
			}
		}
		const expect = item.expect;
		if (Object.prototype.hasOwnProperty.call(expect, 'error')) {
			if (!sameKeys(expect, ['error']) || expect.error !== true) {
				errors.push(`${where}: an error expect is exactly { error: true }`);
			}
			if (category && category !== 'error') {
				errors.push(`${where}: an error expect belongs to the error category`);
			}
			continue;
		}
		if (category === 'error') {
			errors.push(`${where}: an error case must expect { error: true }`);
		}
		if (!sameKeys(expect, ['presentation', 'projection']) || !isRecord(expect.projection) || !isRecord(expect.presentation)) {
			errors.push(`${where}: expect must be { projection, presentation } or { error: true }`);
			continue;
		}
		const projection = expect.projection;
		if (!sameKeys(projection, projectionKeys) || projection.kind !== contract.projection.kind) {
			errors.push(`${where}: projection must have exactly ${projectionKeys.join(' / ')} with kind '${contract.projection.kind}'`);
		}
		if (Object.prototype.hasOwnProperty.call(projection, 'asset') && projection.asset !== null) {
			const asset = projection.asset;
			if (!isRecord(asset) || !sameKeys(asset, ['kind', 'uuid'])) {
				errors.push(`${where}: projection asset must be { uuid, kind } (resource is Host specific and not compared)`);
			}
		}
		const presentation = expect.presentation;
		for (const key of Object.keys(presentation)) {
			if (!['visible', 'gauge_ratio', 'text', 'placement'].includes(key)) {
				errors.push(`${where}: unknown presentation key '${key}'`);
			}
		}
		if (typeof presentation.visible !== 'boolean') {
			errors.push(`${where}: presentation.visible must be a bool`);
		}
		if (presentation.gauge_ratio !== undefined && (typeof presentation.gauge_ratio !== 'number' || presentation.gauge_ratio < 0 || presentation.gauge_ratio > 1)) {
			errors.push(`${where}: presentation.gauge_ratio must be a number in 0..1`);
		}
		if (presentation.text !== undefined && typeof presentation.text !== 'string') {
			errors.push(`${where}: presentation.text must be text`);
		}
		if (presentation.placement !== undefined) {
			const placement = presentation.placement;
			if (!isRecord(placement) || !sameKeys(placement, ['scale', 'x', 'y']) || ![placement.x, placement.y, placement.scale].every(number => typeof number === 'number')) {
				errors.push(`${where}: presentation.placement must be { x, y, scale }`);
			}
		}
	}
	for (const category of rendererConformanceCategories) {
		if (!categories.has(category)) {
			errors.push(`no ${category} case`);
		}
	}
	return Object.freeze(errors);
}

/** The Projection without the Host specific Asset `resource` (and the Editor only `source`), as vectors compare it. */
export function comparableRendererProjection(projection: unknown): unknown {
	if (!isRecord(projection) || !isRecord(projection.asset)) {
		return projection;
	}
	const { uuid, kind } = projection.asset;
	return { ...projection, asset: { uuid, kind } };
}
