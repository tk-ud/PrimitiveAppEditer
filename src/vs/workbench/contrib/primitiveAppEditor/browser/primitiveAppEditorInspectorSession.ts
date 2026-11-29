/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Inspector view wiring (editor.registry-ui-surface, editor.inspector-property-empty-value)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (4. Registry Driven Inspector, 6. Empty Value), App Editer.md (39)
 *  Boundary: Editor UI.md (4, 6, 15, 19)
 *--------------------------------------------------------------------------------------------*/

import { $, append, clearNode } from '../../../../base/browser/dom.js';
import { localize } from '../../../../nls.js';
import { DataEditorSelection, DataEditorTabs, DataEditorTarget } from '../common/dataEditor.js';
import { IDynamicResolveContext, IDynamicSelection } from '../common/dynamicResolve.js';
import { IInspectorView, IInspectorViewContent, isInspectorEmpty, RegistryDrivenInspector } from '../common/inspector.js';
import { IResolverServices, Resolver } from '../common/resolver.js';
import { appendInspectorMessage } from './primitiveAppEditorMarkers.js';
import { appendInspectorProperties } from './primitiveAppEditorInspectorProperties.js';

/** Generic Resolver Primitives the Inspector requests (the Inspector holds no Table / column specific API). */
export type InspectorViewApi = ConstructorParameters<typeof RegistryDrivenInspector>[0];

/** What the Inspector view reads from the Workbench: the Registry / Binding snapshot and the Editor Area tabs. */
export interface IInspectorViewSessionHost {
	loadResolveContext(): Promise<IDynamicResolveContext>;
	readonly tabs: DataEditorTabs;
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
		const own = this.current!.selection;
		const previous = own.selection;
		if (previous?.uuid !== selection.uuid || previous?.table_uuid !== selection.table_uuid) {
			own.select(selection);
		}
		return { model, view: await model.refresh() };
	}

	dispose(): void {
		this.current?.model.dispose();
		this.current = undefined;
	}
}

/** Workbench callbacks of a rendered Inspector view. */
export interface IInspectorViewRenderHost {
	/** The Selection changed under an Edit Value (no Mutation Target): render the current Selection again. */
	refresh(): void;
	open(target: DataEditorTarget, uuid: string, label: string): void;
}

/**
 * Render a resolved Inspector view: header, Properties Section (Control change -> {@link RegistryDrivenInspector.editProperty},
 * the row is updated in place), Bindings and Open navigation. The empty view is the neutral state.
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
	append(container, $('h3', { 'data-pae-marker': 'inspector.header' }, view.header.label));
	const components = view.properties?.components ?? [];
	if (components.length > 0) {
		appendInspectorProperties(container, components, (columnUuid, input) => {
			try {
				const edited = model.editProperty(columnUuid, input);
				return isInspectorEmpty(edited) ? undefined : edited.properties?.components.find(component => component.control.columnUuid === columnUuid);
			} catch {
				// The Selection changed under the edit (no Mutation Target): the next render presents the current Selection.
				host.refresh();
				return undefined;
			}
		});
	}
	const entries = view.binding?.entries ?? [];
	if (entries.length > 0) {
		append(container, $('h3', undefined, localize('primitiveAppEditor.inspector.bindings', "Bindings")));
		const list = append(container, $('ul', { 'data-pae-marker': 'inspector.bindings' }));
		for (const entry of entries) {
			append(list, $('li', undefined, entry.binding.label));
		}
	}
	for (const open of view.navigation?.open ?? []) {
		const button = append(container, $('button', { type: 'button', title: open.action.tooltip, 'aria-label': open.action.tooltip, 'data-pae-marker': 'inspector.open' }, open.action.tooltip));
		button.addEventListener('click', () => host.open(open.target, open.uuid, view.header.label));
	}
}
