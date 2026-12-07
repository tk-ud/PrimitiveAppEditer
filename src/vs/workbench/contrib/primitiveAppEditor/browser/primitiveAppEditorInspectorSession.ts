/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Inspector view wiring (editor.registry-ui-surface, editor.inspector-property-empty-value, editor.inspector-surface)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (4. Registry Driven Inspector, 5. Binding Section, 6. Empty Value,
 *  7. Inspector Layout, 8. Icon Button Regulation, 11. Binding Section Authoring), App Editer.md (39)
 *  Boundary: Editor UI.md (2, 4, 6, 15, 16, 19)
 *--------------------------------------------------------------------------------------------*/

import { $, append, clearNode } from '../../../../base/browser/dom.js';
import { localize } from '../../../../nls.js';
import { DataEditorSelection, DataEditorTabs, DataEditorTarget } from '../common/dataEditor.js';
import { IDynamicResolveContext, IDynamicSelection } from '../common/dynamicResolve.js';
import { IInspectorView, IInspectorViewContent, isInspectorEmpty, RegistryDrivenInspector } from '../common/inspector.js';
import { IResolverServices, Resolver } from '../common/resolver.js';
import { appendInspectorMessage } from './primitiveAppEditorMarkers.js';
import { appendInspectorProperties } from './primitiveAppEditorInspectorProperties.js';
import { appendFunctionBindingComponent, appendInspectorBindingSection, appendInspectorHeader } from './primitiveAppEditorInspectorBinding.js';

/** Generic Resolver Primitives the Inspector requests (the Inspector holds no Table / column specific API). */
export type InspectorViewApi = ConstructorParameters<typeof RegistryDrivenInspector>[0];

/** What the Inspector view reads from the Workbench: the Registry / Binding snapshot and the Editor Area tabs. */
export interface IInspectorViewSessionHost {
	loadResolveContext(): Promise<IDynamicResolveContext>;
	readonly tabs: DataEditorTabs;
	/** Display time zone of `timestamp` values (Editor UI 6 Date / Timestamp Input); absent = the OS local time zone. */
	timeZone?(): string;
}

/**
 * The Registry Driven Inspector held by the Inspector view. There is one {@link RegistryDrivenInspector} per
 * open project database: it is kept across renders so the unsaved Edit Values (drafts) of the Selection survive
 * a re-render, and it is recreated only when the open project's database changes (a new project never inherits
 * a draft). The Inspector resolves a private copy of the Shared Selection Context, so a Selection change is
 * observed by the Inspector itself, which discards the drafts of the previous Selection.
 */
export class InspectorViewSession {

	private current: { readonly database: IResolverServices['database']; readonly selection: DataEditorSelection; readonly model: RegistryDrivenInspector } | undefined;

	constructor(
		private readonly host: IInspectorViewSessionHost,
		private readonly createApi: (services: IResolverServices) => InspectorViewApi = services => new Resolver(services),
	) { }

	/** The Inspector of the open project database of `services`. */
	inspectorFor(services: IResolverServices): RegistryDrivenInspector {
		if (this.current?.database !== services.database) {
			this.current?.model.dispose();
			const selection = new DataEditorSelection();
			this.current = { database: services.database, selection, model: new RegistryDrivenInspector(this.createApi(services), () => this.host.loadResolveContext(), selection, this.host.tabs) };
		}
		return this.current.model;
	}

	/** Resolve the Shared Selection Context with the Inspector of the open project database (draft-preserving for the same Selection). */
	async resolve(services: IResolverServices, selection: IDynamicSelection): Promise<{ readonly model: RegistryDrivenInspector; readonly view: IInspectorView }> {
		const model = this.inspectorFor(services);
		if (this.host.timeZone) {
			model.timeZone = this.host.timeZone();
		}
		const own = this.current!.selection;
		const previous = own.selection;
		if (!sameInspectorSelection(previous, selection)) {
			own.select(selection);
		}
		return { model, view: await model.refresh() };
	}

	dispose(): void {
		this.current?.model.dispose();
		this.current = undefined;
	}
}

/** The same Shared Selection: UUID, Row table and Row Draft state (a Row Draft and its saved Row differ). */
export function sameInspectorSelection(a: IDynamicSelection | undefined, b: IDynamicSelection | undefined): boolean {
	return a?.uuid === b?.uuid && a?.table_uuid === b?.table_uuid && a?.draft === b?.draft;
}

/** Workbench callbacks of a rendered Inspector view. */
export interface IInspectorViewRenderHost {
	/** Render the current Selection again: after a Mutation, or when the Selection changed under an Edit Value (no Mutation Target). */
	refresh(): void;
	open(target: DataEditorTarget, uuid: string, label: string): void;
	/** The Selected Binding was deleted (Header Delete): clear the Shared Selection Context, its UUID is stale. */
	clearSelection(): void;
	/**
	 * An Inspector Mutation replaced its Selection (a Row Draft Save selects the INSERTed Row): write it to the
	 * Shared Selection Context, so the Draft is not opened again and every surface follows the saved Row.
	 */
	select(selection: IDynamicSelection | undefined): void;
	/** An Inspector Mutation (Save / INSERT / DELETE) changed the Authoring Data: other surfaces re-read it. */
	changed(): void;
}

/**
 * Render a resolved Inspector view in the vertical Inspector Layout (Editor UI 7): Header (Selection Label + Context
 * Actions Save / Delete), Properties Section (Control change -> {@link RegistryDrivenInspector.editProperty}, the row
 * is updated in place and Save follows its state), the Function Binding component of a Selected Function Binding,
 * the Binding Section and Open navigation. The empty view is the neutral state: no Mutation Target, no Save / Delete.
 */
export function renderInspectorView(container: HTMLElement, view: IInspectorView, model: RegistryDrivenInspector, host: IInspectorViewRenderHost): void {
	clearNode(container);
	if (isInspectorEmpty(view)) {
		appendInspectorMessage(container, localize('primitiveAppEditor.inspector.empty', "Select an item to inspect it."));
		return;
	}
	renderInspectorContent(container, view, model, host);
}

function renderInspectorContent(container: HTMLElement, view: IInspectorViewContent, model: RegistryDrivenInspector, host: IInspectorViewRenderHost): void {
	const shellHost = {
		// The shell refreshes only after a Mutation it ran.
		refresh: () => { host.changed(); host.select(model.selected); host.refresh(); },
		render: (next: IInspectorView) => renderInspectorView(container, next, model, host),
		clearSelection: () => host.clearSelection(),
	};
	const updateSave = appendInspectorHeader(container, view, model, shellHost);
	const components = view.properties?.components ?? [];
	if (components.length > 0) {
		appendInspectorProperties(container, components, (columnUuid, input) => {
			try {
				const edited = model.editProperty(columnUuid, input);
				updateSave(edited);
				return isInspectorEmpty(edited) ? undefined : edited.properties?.components.find(component => component.control.columnUuid === columnUuid);
			} catch {
				// The Selection changed under the edit (no Mutation Target): the next render presents the current Selection.
				host.refresh();
				return undefined;
			}
		}, model.timeZone);
	}
	if (view.properties?.functionBinding) {
		appendFunctionBindingComponent(container, view.properties.functionBinding, model, shellHost);
	}
	appendInspectorBindingSection(container, view, model, shellHost);
	for (const open of view.navigation?.open ?? []) {
		const button = append(container, $('button', { type: 'button', title: open.action.tooltip, 'aria-label': open.action.tooltip, 'data-pae-marker': 'inspector.open' }, open.action.tooltip));
		button.addEventListener('click', () => host.open(open.target, open.uuid, view.header.label));
	}
}
