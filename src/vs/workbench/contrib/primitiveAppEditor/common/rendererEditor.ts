/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Renderer Editor Tab (editor.renderer-asset-editor)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (39. Renderer Editor Tab)
 *  Boundary: App Editer.md (27. Primitive Renderer Catalog, 28. renderer_registry, 39. Tab / Inspector Property Boundary),
 *            Editor UI.md (10, 12, 15, 19)
 *--------------------------------------------------------------------------------------------*/

import { IDynamicResolveContext } from './dynamicResolve.js';
import { getRegistryDisplayText } from './registryIdentity.js';
import { IRendererRegistryEntry, IRendererRegistryInput } from './rendererRegistry.js';
import { IRendererPrimitiveDefinition, primitiveRendererDefinitions } from './rendererPrimitive.js';
import { IAppEditorApi } from './resolver.js';

/**
 * Renderer Editor = display / editing of the renderer_registry inputs structure (App Editer 39).
 *
 * ```text
 * Renderer Editor Tab       = inputs structure: list / add / remove / reorder
 * Registry Driven Inspector = individual properties of the Renderer (name / label)
 * Renderer Binding          = which Runtime State / Asset an input reads (Inspector Binding Section)
 * ```
 *
 * The Renderer implementation is Code (Primitive Renderer Catalog, App Editer 27): the executor reads only the
 * inputs it declares, by name, with its kind. An input the Tab adds is therefore one the Catalog executor declares
 * and is not yet in `inputs` — its name / kind come from the Catalog, never from free text — so the structural
 * edit cannot produce an input the Renderer would never read. Every Mutation is one generic `alter` of the
 * renderer_registry entry dispatched to the Resolver (Registry Service = Mutation Executor); removing an input a
 * renderer_binding still binds is rejected there. The model holds no Registry state and re-reads the snapshot
 * after a Mutation. Inputs have no UUID: an input is identified by its name, unique within the Renderer.
 */

export class RendererEditorError extends Error {
	constructor(message: string) {
		super(`Primitive App Editor renderer editor: ${message}`);
		this.name = 'RendererEditorError';
	}
}

/** Whether an input matches the Catalog executor's declaration (`data-pae-state`, read-only reflection). */
export const enum RendererInputState {
	/** Declared by the Catalog executor with the same kind. */
	Catalog = 'catalog',
	/** The executor declares the name with another kind. */
	KindMismatch = 'kind-mismatch',
	/** The executor does not declare the name (it is never read), or the executor is not in the Catalog. */
	Unknown = 'unknown',
}

export interface IRendererEditorInput {
	readonly position: number;
	readonly name: string;
	readonly kind: string;
	readonly state: RendererInputState;
	/** renderer_binding entries of this Renderer that bind the input. */
	readonly bindings: number;
	readonly first: boolean;
	readonly last: boolean;
}

/** What the Renderer Editor Tab of one Renderer shows. */
export interface IRendererEditorView {
	readonly uuid: string;
	readonly label: string;
	readonly executor: string;
	/** Whether `executor` is a Primitive Renderer Catalog implementation (missing: Runtime Load rejects, App Editer 27). */
	readonly catalog: boolean;
	readonly inputs: readonly IRendererEditorInput[];
	/** Catalog inputs of the executor not yet in `inputs` (the Add Input choices). */
	readonly addable: readonly IRendererRegistryInput[];
	/** renderer_binding entries of this Renderer. */
	readonly bindings: number;
}

function sameUuid(a: string, b: string): boolean {
	return a.toLowerCase() === b.toLowerCase();
}

export function findRendererCatalogDefinition(executor: string): IRendererPrimitiveDefinition | undefined {
	return primitiveRendererDefinitions.find(candidate => candidate.executor === executor);
}

function inputState(definition: IRendererPrimitiveDefinition | undefined, input: IRendererRegistryInput): RendererInputState {
	const declared = definition?.inputs.find(candidate => candidate.name === input.name);
	return !declared ? RendererInputState.Unknown : declared.kind === input.kind ? RendererInputState.Catalog : RendererInputState.KindMismatch;
}

/** The Renderer Editor Tab content of the Renderer `uuid`; `undefined` when it is not in the Registry. */
export function createRendererEditorView(context: Pick<IDynamicResolveContext, 'renderers' | 'rendererBindings'>, uuid: string): IRendererEditorView | undefined {
	const renderer = context.renderers.find(candidate => sameUuid(candidate.uuid, uuid));
	if (!renderer) {
		return undefined;
	}
	const definition = findRendererCatalogDefinition(renderer.executor);
	const bindings = context.rendererBindings.filter(binding => sameUuid(binding.renderer.uuid, renderer.uuid));
	const present = new Set(renderer.inputs.map(input => input.name));
	return Object.freeze({
		uuid: renderer.uuid,
		label: getRegistryDisplayText(renderer),
		executor: renderer.executor,
		catalog: definition !== undefined,
		bindings: bindings.length,
		addable: Object.freeze((definition?.inputs ?? []).filter(input => !present.has(input.name)).map(input => Object.freeze({ ...input }))),
		inputs: Object.freeze(renderer.inputs.map((input, position): IRendererEditorInput => Object.freeze({
			position,
			name: input.name,
			kind: input.kind,
			state: inputState(definition, input),
			bindings: bindings.filter(binding => Object.prototype.hasOwnProperty.call(binding.bindings, input.name)).length,
			first: position === 0,
			last: position === renderer.inputs.length - 1,
		}))),
	});
}

type RendererEditorApi = Pick<IAppEditorApi, 'alter'>;

/** Renderer Editor model of one Registry snapshot: structural edits of `renderer_registry.inputs`. */
export class RendererEditorModel {

	constructor(
		private readonly api: RendererEditorApi,
		private readonly context: Pick<IDynamicResolveContext, 'renderers'>,
	) { }

	private renderer(uuid: string): IRendererRegistryEntry {
		const renderer = this.context.renderers.find(candidate => sameUuid(candidate.uuid, uuid));
		if (!renderer) {
			throw new RendererEditorError('the renderer is no longer in the Registry');
		}
		return renderer;
	}

	private async alterInputs(renderer: IRendererRegistryEntry, inputs: readonly IRendererRegistryInput[]): Promise<void> {
		await this.api.alter({ target: { kind: 'renderer', uuid: renderer.uuid }, payload: { inputs: inputs.map(input => ({ name: input.name, kind: input.kind })) } });
	}

	/** Add Input: a Catalog input of the executor that is not in `inputs` yet, appended with its declared kind. */
	async addInput(rendererUuid: string, name: string): Promise<void> {
		const renderer = this.renderer(rendererUuid);
		const definition = findRendererCatalogDefinition(renderer.executor);
		if (!definition) {
			throw new RendererEditorError(`executor '${renderer.executor}' is not in the Primitive Renderer Catalog: it declares no inputs`);
		}
		if (renderer.inputs.some(input => input.name === name)) {
			throw new RendererEditorError(`input '${name}' is already in the renderer`);
		}
		const declared = definition.inputs.find(input => input.name === name);
		if (!declared) {
			throw new RendererEditorError(`executor '${definition.executor}' declares no input '${name}' (${definition.inputs.map(input => input.name).join(' | ')})`);
		}
		await this.alterInputs(renderer, [...renderer.inputs, declared]);
	}

	/** Remove Input (rejected by the Registry Service while a renderer_binding binds it). */
	async removeInput(rendererUuid: string, name: string): Promise<void> {
		const renderer = this.renderer(rendererUuid);
		if (!renderer.inputs.some(input => input.name === name)) {
			throw new RendererEditorError(`the renderer has no input '${name}'`);
		}
		await this.alterInputs(renderer, renderer.inputs.filter(input => input.name !== name));
	}

	/** Reorder: the input moves by `delta` positions (clamped to the list). */
	async moveInput(rendererUuid: string, name: string, delta: number): Promise<void> {
		const renderer = this.renderer(rendererUuid);
		const from = renderer.inputs.findIndex(input => input.name === name);
		if (from < 0) {
			throw new RendererEditorError(`the renderer has no input '${name}'`);
		}
		const to = Math.min(renderer.inputs.length - 1, Math.max(0, from + delta));
		const next = [...renderer.inputs];
		const [input] = next.splice(from, 1);
		next.splice(to, 0, input);
		await this.alterInputs(renderer, next);
	}
}
