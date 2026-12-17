/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Activity Bar, Side Bar, Editor Tabs and Bottom Panel (workbench.views)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (39. Structure / Editor Tabs / Side Bar / Bottom Panel)
 *  Editor UI.md (3. Workbench Placement, 9. Primary Side Bar, 10. Editor Area, 14. Debug Viewer and Bottom Panel)
 *  Function Graph.md (2. Placement)
 *--------------------------------------------------------------------------------------------*/

import { Event } from '../../../../base/common/event.js';
import { IDisposable } from '../../../../base/common/lifecycle.js';
import { localize } from '../../../../nls.js';
import { IAsset } from './assetRegistry.js';
import {
	createDataEditorNavigation, DataEditorSection, DataEditorSelection, DataEditorTabs, DataEditorTarget, IDataEditorContext,
	IDataEditorEntry, IDataEditorTab,
} from './dataEditor.js';
import { DynamicSurface, IDynamicSelection } from './dynamicResolve.js';
import { buildExportTabUuid, IDeployTemplateListing } from './buildExportConfiguration.js';
import { deployTemplateTabUuid, NEW_DEPLOY_TEMPLATE_TAB } from './deployTemplateService.js';
import { debugViewerTabUuid } from './debugViewer.js';
import { DeployTemplateOrigin } from './deployProjection.js';
import { GitHubActionsTemplateOrigin } from './githubActionsTemplate.js';
import { GITHUB_ACTIONS_SCAFFOLD_TAB, gitHubActionsTemplateKey, gitHubActionsTemplateTabUuid, IGitHubActionsTemplateListing, NEW_GITHUB_ACTIONS_TEMPLATE_TAB } from './githubActionsTemplateUi.js';
import { functionGraphTabUuid } from './functionGraph.js';
import { getRegistryDisplayText } from './registryIdentity.js';
import { RegistryDefinitionKind } from './registryEditor.js';
import { collectFunctionBindingKeys, IFunctionBindingEntry } from './functionBinding.js';
import { IFunctionProgram } from './functionProgramScan.js';
import { IRegistrySnapshot } from './projectOpenSession.js';
import { compareTableRegistryOrder } from './tableRegistry.js';

/**
 * Workbench placement of the App Editor surfaces. The App Editor does not re-implement a Desktop
 * Layout: it fills the existing Code OSS parts.
 *
 * ```text
 * Activity Bar         = Top-level Navigation        ({@link ActivityBarItem})
 * Primary Side Bar     = Tree / List Navigation      ({@link createSideBarTree})
 * Editor Area          = Editor Tabs                 ({@link EditorTabKind}, {@link WorkbenchViewsModel.open})
 * Secondary Side Bar   = Registry Driven Inspector   (reads {@link WorkbenchViewsModel.selection})
 * Bottom Panel         = transient Diagnostic / Execution Output ({@link BottomPanelOutput})
 * ```
 *
 * This module is the model of that placement and is Derived: every Side Bar entry reads the Registry /
 * Binding snapshot and holds no authority. An entry only selects (the Shared Selection Context the
 * Inspector resolves) and optionally opens an Editor Area tab (reusing the tab of the same Target); the
 * Side Bar never edits a property. The Bottom Panel only shows output, never a Persistent Authoring Control.
 */

// #region Activity Bar

/** Activity Bar items (39. Structure). */
export const enum ActivityBarItem {
	Explorer = 'explorer',
	Registry = 'registry',
	Data = 'data',
	Assets = 'assets',
	Functions = 'functions',
	Renderer = 'renderer',
	Debug = 'debug',
	Build = 'build',
}

export const activityBarItems: readonly ActivityBarItem[] = Object.freeze([
	ActivityBarItem.Explorer, ActivityBarItem.Registry, ActivityBarItem.Data, ActivityBarItem.Assets,
	ActivityBarItem.Functions, ActivityBarItem.Renderer, ActivityBarItem.Debug, ActivityBarItem.Build,
]);

/** View Container (Activity Bar entry) and View (Primary Side Bar) ids: stable GUI identifiers (Editor UI 19). */
export function activityBarContainerId(item: ActivityBarItem): string {
	return `workbench.view.primitiveAppEditor.${item}`;
}

export function activityBarViewId(item: ActivityBarItem): string {
	return `primitiveAppEditor.view.${item}`;
}

export function activityBarTitle(item: ActivityBarItem): string {
	switch (item) {
		case ActivityBarItem.Explorer: return localize('primitiveAppEditor.activity.explorer', "App Explorer");
		case ActivityBarItem.Registry: return localize('primitiveAppEditor.activity.registry', "Registry");
		case ActivityBarItem.Data: return localize('primitiveAppEditor.activity.data', "Data");
		case ActivityBarItem.Assets: return localize('primitiveAppEditor.activity.assets', "Assets");
		case ActivityBarItem.Functions: return localize('primitiveAppEditor.activity.functions', "Functions");
		case ActivityBarItem.Renderer: return localize('primitiveAppEditor.activity.renderer', "Renderer");
		case ActivityBarItem.Debug: return localize('primitiveAppEditor.activity.debug', "App Debug");
		case ActivityBarItem.Build: return localize('primitiveAppEditor.activity.build', "Build");
	}
}

/** Codicon id of an Activity Bar item. */
export function activityBarIcon(item: ActivityBarItem): string {
	switch (item) {
		case ActivityBarItem.Explorer: return 'folder-library';
		case ActivityBarItem.Registry: return 'symbol-structure';
		case ActivityBarItem.Data: return 'database';
		case ActivityBarItem.Assets: return 'file-media';
		case ActivityBarItem.Functions: return 'symbol-function';
		case ActivityBarItem.Renderer: return 'symbol-color';
		case ActivityBarItem.Debug: return 'debug-alt';
		case ActivityBarItem.Build: return 'package';
	}
}

// #endregion

// #region Editor Tabs

/** Editor Tabs (39. Editor Tabs). Code Editor and Debug Viewer are separate tabs. */
export const enum EditorTabKind {
	CodeEditor = 'code_editor',
	RegistryEditor = 'registry_editor',
	DataEditor = 'data_editor',
	FunctionGraph = 'function_graph',
	RendererEditor = 'renderer_editor',
	AssetEditor = 'asset_editor',
	DebugViewer = 'debug_viewer',
	BuildExport = 'build_export',
	DeployTemplateEditor = 'deploy_template_editor',
	GitHubActionsTemplateEditor = 'github_actions_template_editor',
	GitHubActionsScaffold = 'github_actions_scaffold',
}

export const editorTabKinds: readonly EditorTabKind[] = Object.freeze([
	EditorTabKind.CodeEditor, EditorTabKind.RegistryEditor, EditorTabKind.DataEditor, EditorTabKind.FunctionGraph,
	EditorTabKind.RendererEditor, EditorTabKind.AssetEditor, EditorTabKind.DebugViewer, EditorTabKind.BuildExport,
	EditorTabKind.DeployTemplateEditor, EditorTabKind.GitHubActionsTemplateEditor, EditorTabKind.GitHubActionsScaffold,
]);

/**
 * The Editor Tab kind that presents an Editor Area Target. The Code Editor edits the Working Directory
 * Program / Script (the Workbench text editor of a file), so it has no {@link DataEditorTarget}.
 */
export function editorTabKindOf(target: DataEditorTarget): EditorTabKind {
	switch (target) {
		case DataEditorTarget.DataGrid:
		case DataEditorTarget.PhysicalTable:
			return EditorTabKind.DataEditor;
		case DataEditorTarget.RelationGraph:
		case DataEditorTarget.RegistryEditor:
			return EditorTabKind.RegistryEditor;
		case DataEditorTarget.FunctionGraph: return EditorTabKind.FunctionGraph;
		case DataEditorTarget.DebugViewer: return EditorTabKind.DebugViewer;
		case DataEditorTarget.RendererEditor: return EditorTabKind.RendererEditor;
		case DataEditorTarget.AssetEditor: return EditorTabKind.AssetEditor;
		case DataEditorTarget.BuildExport: return EditorTabKind.BuildExport;
		case DataEditorTarget.DeployTemplateEditor: return EditorTabKind.DeployTemplateEditor;
		case DataEditorTarget.GitHubActionsTemplateEditor: return EditorTabKind.GitHubActionsTemplateEditor;
		case DataEditorTarget.GitHubActionsScaffold: return EditorTabKind.GitHubActionsScaffold;
	}
}

// #endregion

// #region Bottom Panel

/** Bottom Panel views (39. Bottom Panel). */
export const enum BottomPanelView {
	Console = 'console',
	BuildLog = 'build_log',
	RuntimeState = 'runtime_state',
	EventLog = 'event_log',
	FunctionOutput = 'function_output',
	Diagnostics = 'diagnostics',
}

export const bottomPanelViews: readonly BottomPanelView[] = Object.freeze([
	BottomPanelView.Console, BottomPanelView.BuildLog, BottomPanelView.RuntimeState,
	BottomPanelView.EventLog, BottomPanelView.FunctionOutput, BottomPanelView.Diagnostics,
]);

export function bottomPanelContainerId(): string {
	return 'workbench.panel.primitiveAppEditor';
}

export function bottomPanelViewId(view: BottomPanelView): string {
	return `primitiveAppEditor.panel.${view}`;
}

export function bottomPanelTitle(view: BottomPanelView): string {
	switch (view) {
		case BottomPanelView.Console: return localize('primitiveAppEditor.panel.console', "Console");
		case BottomPanelView.BuildLog: return localize('primitiveAppEditor.panel.buildLog', "Build Log");
		case BottomPanelView.RuntimeState: return localize('primitiveAppEditor.panel.runtimeState', "Runtime State");
		case BottomPanelView.EventLog: return localize('primitiveAppEditor.panel.eventLog', "Event Log");
		case BottomPanelView.FunctionOutput: return localize('primitiveAppEditor.panel.functionOutput', "Function Output");
		case BottomPanelView.Diagnostics: return localize('primitiveAppEditor.panel.diagnostics', "Diagnostics");
	}
}

export const enum BottomPanelSeverity {
	Info = 'info',
	Warning = 'warning',
	Error = 'error',
}

/** One Bottom Panel line: read-only text, so the Panel carries output only and no authoring control. */
export interface IBottomPanelEntry {
	readonly id: number;
	readonly severity: BottomPanelSeverity;
	readonly text: string;
}

/**
 * Transient Diagnostic / Execution Output of the Bottom Panel views. Output is bounded per view and is
 * dropped with the Project ({@link clear}); nothing is persisted and nothing here is editable.
 */
export class BottomPanelOutput {

	static readonly maxEntries = 1000;

	private nextId = 1;
	private readonly entries = new Map<BottomPanelView, IBottomPanelEntry[]>(bottomPanelViews.map(view => [view, []]));
	private readonly listeners = new Set<(view: BottomPanelView) => void>();

	append(view: BottomPanelView, text: string, severity: BottomPanelSeverity = BottomPanelSeverity.Info): IBottomPanelEntry {
		const entry = Object.freeze({ id: this.nextId++, severity, text });
		const list = this.entries.get(view)!;
		list.push(entry);
		if (list.length > BottomPanelOutput.maxEntries) {
			list.splice(0, list.length - BottomPanelOutput.maxEntries);
		}
		this.fire(view);
		return entry;
	}

	get(view: BottomPanelView): readonly IBottomPanelEntry[] {
		return [...this.entries.get(view)!];
	}

	/** Drops the transient output of one view, or of every view. */
	clear(view?: BottomPanelView): void {
		for (const candidate of view ? [view] : bottomPanelViews) {
			this.entries.get(candidate)!.length = 0;
			this.fire(candidate);
		}
	}

	onDidChange(listener: (view: BottomPanelView) => void): () => void {
		this.listeners.add(listener);
		return () => { this.listeners.delete(listener); };
	}

	private fire(view: BottomPanelView): void {
		for (const listener of [...this.listeners]) {
			listener(view);
		}
	}
}

// #endregion

// #region Primary Side Bar

/** What activating a Side Bar node opens in the Editor Area (optional; Selection is separate). */
export type SideBarOpen =
	/** The tab of a Target of the App Editor (reused when it exists). */
	| { readonly kind: 'tab'; readonly target: DataEditorTarget; readonly uuid: string }
	/** The Code Editor (Workbench text editor) of a Working Directory file, relative path `/` separated. */
	| { readonly kind: 'file'; readonly path: string }
	/** A Bottom Panel view (Build Log etc.): reveals output, edits nothing. */
	| { readonly kind: 'panel'; readonly view: BottomPanelView };

/**
 * One Side Bar Tree / List node. `uuid` is the Item Identity (`data-pae-item`) of a node that represents a
 * Registry / Raw Data / Binding Item; group nodes and path nodes have none. `id` is unique within the
 * view and is never shown.
 */
export interface ISideBarNode {
	readonly id: string;
	/** Display text, never a UUID. */
	readonly label: string;
	readonly description?: string;
	readonly uuid?: string;
	/** Selecting the node writes this to the Shared Selection Context. Absent: not selectable (group). */
	readonly selection?: IDynamicSelection;
	/** Selecting the node writes this Deploy Template id to the Deploy Template selection the Inspector shows. */
	readonly deployTemplateId?: string;
	/** Row actions of a Deploy Template node (Duplicate any Valid Template; Delete a user Template). */
	readonly deployTemplateActions?: readonly DeployTemplateAction[];
	/** Selecting the node writes this GitHub Actions Template key (`origin:id`) to the Selection the Inspector shows. */
	readonly githubActionsTemplateKey?: string;
	/** The Template id of a GitHub Actions Template node (the row actions' target). */
	readonly githubActionsTemplateId?: string;
	/** Row actions of a GitHub Actions Template node (Duplicate any Valid Template; Delete a user Template). */
	readonly githubActionsTemplateActions?: readonly DeployTemplateAction[];
	/** Registry Group Context Action New (Editor UI 9): the kind of definition the group creates. Absent: no New (Function). */
	readonly create?: RegistryDefinitionKind;
	readonly open?: SideBarOpen;
	readonly children: readonly ISideBarNode[];
}

export const enum DeployTemplateAction {
	Duplicate = 'duplicate',
	Delete = 'delete',
}

/** The snapshot the Side Bar lists. Read-only. */
export interface ISideBarContext {
	readonly registry: IRegistrySnapshot | undefined;
	readonly functionBindings: readonly IFunctionBindingEntry[];
	readonly assets: readonly IAsset[];
	/** Programs under `functions/` (path relative to `functions/`). */
	readonly programs: readonly IFunctionProgram[];
	/** Programs under `scripts/` (path relative to `scripts/`); absent = none. */
	readonly scripts?: readonly IFunctionProgram[];
	/** Name of the Working Directory (the opened folder). */
	readonly rootName: string;
	/** The Editor-wide Deploy Template Registry as listed in the Build view (builtin / user / Invalid). */
	readonly deployTemplates?: readonly IDeployTemplateListing[];
	/** The Editor-wide GitHub Actions Template Registry as listed in the Build view (builtin / user / Invalid). */
	readonly githubActionsTemplates?: readonly IGitHubActionsTemplateListing[];
}

function node(id: string, label: string, extra: Partial<Omit<ISideBarNode, 'id' | 'label' | 'children'>> = {}, children: readonly ISideBarNode[] = []): ISideBarNode {
	return Object.freeze({ id, label, ...extra, children: Object.freeze([...children]) });
}

function group(id: string, label: string, children: readonly ISideBarNode[], create?: RegistryDefinitionKind): ISideBarNode {
	return node(id, label, create === undefined ? {} : { create }, children);
}

function tab(target: DataEditorTarget, uuid: string): SideBarOpen {
	return Object.freeze({ kind: 'tab', target, uuid });
}

function byIndex<T extends { readonly index: number }>(entries: readonly T[]): T[] {
	return [...entries].sort((a, b) => a.index - b.index);
}

function dataContext(context: ISideBarContext): IDataEditorContext {
	const registry = context.registry;
	return {
		tables: registry?.tables ?? [],
		relations: registry?.relations ?? [],
		functions: registry?.functions ?? [],
		renderers: registry?.renderers ?? [],
		functionBindings: context.functionBindings,
		rendererBindings: registry?.rendererBindings ?? [],
	};
}

function dataEntryNode(entry: IDataEditorEntry): ISideBarNode {
	return node(`${entry.section}:${entry.uuid}`, entry.label, {
		uuid: entry.uuid,
		selection: entry.selection,
		...(entry.description !== undefined ? { description: entry.description } : {}),
		...(entry.open ? { open: tab(entry.open.target, entry.open.uuid) } : {}),
	});
}

/** Nested path tree of a list of `/` separated paths; leaves are built by `leaf`. */
function pathTree<T>(items: readonly T[], pathOf: (item: T) => string, leaf: (item: T, name: string, id: string) => ISideBarNode, idPrefix: string): ISideBarNode[] {
	interface IFolder { readonly name: string; readonly folders: Map<string, IFolder>; readonly leaves: ISideBarNode[] }
	const root: IFolder = { name: '', folders: new Map(), leaves: [] };
	for (const item of items) {
		const segments = pathOf(item).split('/').filter(segment => segment.length > 0);
		const name = segments.pop() ?? pathOf(item);
		let folder = root;
		for (const segment of segments) {
			let next = folder.folders.get(segment);
			if (!next) {
				next = { name: segment, folders: new Map(), leaves: [] };
				folder.folders.set(segment, next);
			}
			folder = next;
		}
		folder.leaves.push(leaf(item, name, `${idPrefix}:${pathOf(item)}`));
	}
	const build = (folder: IFolder, path: string): ISideBarNode[] => [
		...[...folder.folders.values()].sort((a, b) => a.name.localeCompare(b.name)).map(child => group(`${idPrefix}-folder:${path}${child.name}`, child.name, build(child, `${path}${child.name}/`))),
		...folder.leaves,
	];
	return build(root, '');
}

/**
 * Tree of one Activity Bar item (39. Side Bar). Each section lists the Registry / Binding snapshot in its
 * Registry order; without a Ready Project every tree is empty.
 *
 * ```text
 * Explorer   Working Directory / functions / scripts (Program files -> Code Editor)
 * Registry   Table / Column / Relation / Enum / Function / Renderer (-> Registry Editor)
 * Data       Physical Table / Raw Data (+ Relation / Binding Discovery) (-> Data Editor)
 * Assets     Asset Tree (-> Asset Editor)
 * Functions  Function Registry / Function Binding / Input (read-only key Discovery) / Dependency Graph (-> Function Graph)
 * Renderer   Renderer Registry / Renderer Binding (-> Renderer Editor)
 * Debug      Debug Viewer
 * Build      Build Log
 * ```
 */
export function createSideBarTree(item: ActivityBarItem, context: ISideBarContext): readonly ISideBarNode[] {
	const registry = context.registry;
	if (!registry) {
		return Object.freeze([]);
	}
	const data = dataContext(context);
	const tables = [...registry.tables].sort(compareTableRegistryOrder);
	switch (item) {
		case ActivityBarItem.Explorer:
			// Working Directory -> Program directories (3. Program = functions/ / scripts/). Files open in the Code Editor;
			// the App Explorer has no create action of its own (creation / editing stays with the Code OSS Explorer).
			return Object.freeze([node('explorer:working-directory', context.rootName, {}, [
				group('explorer:functions', 'functions', pathTree(context.programs, program => program.path, (program, name, id) => node(id, name, { open: Object.freeze({ kind: 'file', path: `functions/${program.path}` }) }), 'program')),
				group('explorer:scripts', 'scripts', pathTree(context.scripts ?? [], program => program.path, (program, name, id) => node(id, name, { open: Object.freeze({ kind: 'file', path: `scripts/${program.path}` }) }), 'script')),
			])]);
		case ActivityBarItem.Registry:
			return Object.freeze([
				group('registry:table', localize('primitiveAppEditor.sideBar.table', "Table"), tables.map(table => node(`table:${table.uuid}`, getRegistryDisplayText(table), {
					uuid: table.uuid, selection: Object.freeze({ uuid: table.uuid }), open: tab(DataEditorTarget.RegistryEditor, table.uuid),
				})), RegistryDefinitionKind.Table),
				group('registry:column', localize('primitiveAppEditor.sideBar.column', "Column"), tables.map(table => node(`column-table:${table.uuid}`, getRegistryDisplayText(table), {
					uuid: table.uuid, selection: Object.freeze({ uuid: table.uuid }),
				}, [...table.columns].sort((a, b) => a.index - b.index).map(column => node(`column:${column.uuid}`, getRegistryDisplayText(column), {
					uuid: column.uuid, description: column.kind, selection: Object.freeze({ uuid: table.uuid }), open: tab(DataEditorTarget.RegistryEditor, table.uuid),
				}))))),
				// A Relation's joins are Registry structure: the Registry view opens its Registry Editor Tab.
				group('registry:relation', localize('primitiveAppEditor.sideBar.relation', "Relation"), dataEntryChildren(data, DataEditorSection.Relation).map(child => Object.freeze({ ...child, open: tab(DataEditorTarget.RegistryEditor, child.uuid!) })), RegistryDefinitionKind.Relation),
				group('registry:enum', localize('primitiveAppEditor.sideBar.enum', "Enum"), byIndex(registry.enums).map(entry => node(`enum:${entry.uuid}`, getRegistryDisplayText(entry), {
					uuid: entry.uuid, selection: Object.freeze({ uuid: entry.uuid }), open: tab(DataEditorTarget.RegistryEditor, entry.uuid),
				})), RegistryDefinitionKind.Enum),
				group('registry:function', localize('primitiveAppEditor.sideBar.function', "Function"), byIndex(registry.functions).map(entry => node(`function:${entry.uuid}`, getRegistryDisplayText(entry), {
					uuid: entry.uuid, selection: Object.freeze({ uuid: entry.uuid }), open: tab(DataEditorTarget.RegistryEditor, entry.uuid),
				}))),
				group('registry:renderer', localize('primitiveAppEditor.sideBar.renderer', "Renderer"), byIndex(registry.renderers).map(entry => node(`renderer:${entry.uuid}`, getRegistryDisplayText(entry), {
					uuid: entry.uuid, selection: Object.freeze({ uuid: entry.uuid }), open: tab(DataEditorTarget.RegistryEditor, entry.uuid),
				})), RegistryDefinitionKind.Renderer),
			]);
		case ActivityBarItem.Data:
			return Object.freeze([
				group('data:physical-table', localize('primitiveAppEditor.sideBar.physicalTable', "Physical Table"), dataEntryChildren(data, DataEditorSection.PhysicalTable)),
				group('data:raw-data', localize('primitiveAppEditor.sideBar.rawData', "Raw Data"), dataEntryChildren(data, DataEditorSection.RawData)),
			]);
		case ActivityBarItem.Assets:
			return Object.freeze([group('assets:tree', localize('primitiveAppEditor.sideBar.assetTree', "Asset Tree"), pathTree(context.assets, asset => asset.source, (asset, name, id) => node(id, getRegistryDisplayText(asset) || name, {
				uuid: asset.uuid, description: asset.kind, selection: Object.freeze({ uuid: asset.uuid }), open: tab(DataEditorTarget.AssetEditor, asset.uuid),
			}), 'asset'))]);
		case ActivityBarItem.Functions: {
			const functionBindingNodes = new Map(createDataEditorNavigation(data)
				.filter(section => section.section === DataEditorSection.FunctionBinding)
				.flatMap(section => section.entries)
				.map(entry => [entry.uuid, entry] as const));
			return Object.freeze([
				group('functions:registry', localize('primitiveAppEditor.sideBar.functionRegistry', "Function Registry"), byIndex(registry.functions).map(entry => node(`function-registry:${entry.uuid}`, getRegistryDisplayText(entry), {
					uuid: entry.uuid, selection: Object.freeze({ uuid: entry.uuid }), open: tab(DataEditorTarget.FunctionGraph, functionGraphTabUuid),
				}))),
				group('functions:binding', localize('primitiveAppEditor.sideBar.functionBinding', "Function Binding"), createDataEditorNavigation(data)
					.filter(section => section.section === DataEditorSection.FunctionBinding)
					.flatMap(section => section.entries)
					.map(entry => dataEntryNode({ ...entry, open: Object.freeze({ surface: DynamicSurface.EditorArea, target: DataEditorTarget.FunctionGraph, uuid: functionGraphTabUuid }) }))),
				// Input Discovery (read only): the input / event keys the Function Bindings reference. A key has no
				// Item Identity of its own and is never created here; its bindings are the Items that author it.
				group('functions:input', localize('primitiveAppEditor.sideBar.input', "Input"), collectFunctionBindingKeys(context.functionBindings).map(reference => node(`input:${reference.source}:${reference.key}`, reference.key, {
					description: reference.source,
				}, reference.bindings.flatMap(uuid => {
					const entry = functionBindingNodes.get(uuid);
					return entry ? [Object.freeze({ ...dataEntryNode({ ...entry, open: Object.freeze({ surface: DynamicSurface.EditorArea, target: DataEditorTarget.FunctionGraph, uuid: functionGraphTabUuid }) }), id: `input:${reference.source}:${reference.key}:${uuid}` })] : [];
				})))),
				node('functions:dependency-graph', localize('primitiveAppEditor.sideBar.dependencyGraph', "Dependency Graph"), { open: tab(DataEditorTarget.FunctionGraph, functionGraphTabUuid) }),
			]);
		}
		case ActivityBarItem.Renderer:
			return Object.freeze([
				group('renderer:registry', localize('primitiveAppEditor.sideBar.rendererRegistry', "Renderer Registry"), byIndex(registry.renderers).map(entry => node(`renderer-registry:${entry.uuid}`, getRegistryDisplayText(entry), {
					uuid: entry.uuid, selection: Object.freeze({ uuid: entry.uuid }), open: tab(DataEditorTarget.RendererEditor, entry.uuid),
				}))),
				group('renderer:binding', localize('primitiveAppEditor.sideBar.rendererBinding', "Renderer Binding"), dataEntryChildren(data, DataEditorSection.RendererBinding)),
			]);
		case ActivityBarItem.Debug:
			return Object.freeze([node('debug:viewer', localize('primitiveAppEditor.sideBar.debugViewer', "Debug Viewer"), { open: tab(DataEditorTarget.DebugViewer, debugViewerTabUuid) })]);
		case ActivityBarItem.Build:
			return Object.freeze([
				node('build:configuration', localize('primitiveAppEditor.sideBar.buildExport', "Build / Export Configuration"), { open: tab(DataEditorTarget.BuildExport, buildExportTabUuid) }),
				group('build:templates', localize('primitiveAppEditor.sideBar.deployTemplates', "Deploy Templates"), (context.deployTemplates ?? []).map(entry => node(`build-template:${entry.origin}:${entry.id}`, entry.label, {
					description: entry.valid ? deployTemplateOriginLabel(entry.origin) : localize('primitiveAppEditor.sideBar.deployTemplateInvalid', "Invalid"),
					deployTemplateId: entry.id,
					deployTemplateActions: Object.freeze([
						...entry.valid ? [DeployTemplateAction.Duplicate] : [],
						...entry.origin === DeployTemplateOrigin.User ? [DeployTemplateAction.Delete] : [],
					]),
					open: tab(DataEditorTarget.DeployTemplateEditor, deployTemplateTabUuid(entry.origin, entry.id)),
				})).concat([node('build:new-template', localize('primitiveAppEditor.sideBar.newDeployTemplate', "New Deploy Template"), { open: tab(DataEditorTarget.DeployTemplateEditor, NEW_DEPLOY_TEMPLATE_TAB) })])),
				group('build:github-actions-templates', localize('primitiveAppEditor.sideBar.githubActionsTemplates', "GitHub Actions Templates"), (context.githubActionsTemplates ?? []).map(entry => node(`build-github-actions-template:${entry.origin}:${entry.id}`, entry.label, {
					description: entry.valid ? githubActionsTemplateOriginLabel(entry.origin) : localize('primitiveAppEditor.sideBar.githubActionsTemplateInvalid', "Invalid"),
					githubActionsTemplateKey: gitHubActionsTemplateKey(entry.origin, entry.id),
					githubActionsTemplateId: entry.id,
					githubActionsTemplateActions: Object.freeze([
						...entry.valid ? [DeployTemplateAction.Duplicate] : [],
						...entry.origin === GitHubActionsTemplateOrigin.User ? [DeployTemplateAction.Delete] : [],
					]),
					open: tab(DataEditorTarget.GitHubActionsTemplateEditor, gitHubActionsTemplateTabUuid(entry.origin, entry.id)),
				})).concat([
					node('build:new-github-actions-template', localize('primitiveAppEditor.sideBar.newGitHubActionsTemplate', "New GitHub Actions Template"), { open: tab(DataEditorTarget.GitHubActionsTemplateEditor, NEW_GITHUB_ACTIONS_TEMPLATE_TAB) }),
					// Listed with the Ready Project only (every tree is empty without one), so the Scaffold is never offered without a Project.
					node('build:github-actions-scaffold', localize('primitiveAppEditor.sideBar.githubActionsScaffold', "Scaffold Workflow"), { open: tab(DataEditorTarget.GitHubActionsScaffold, GITHUB_ACTIONS_SCAFFOLD_TAB) }),
				])),
				node('build:log', localize('primitiveAppEditor.sideBar.buildLog', "Build Log"), { open: Object.freeze({ kind: 'panel', view: BottomPanelView.BuildLog }) }),
			]);
	}
}

/** One-per-project tabs (Function Graph / Debug Viewer / Build / Export Configuration) keep their kind title. */
function isSingletonEditorTab(target: DataEditorTarget): boolean {
	const kind = editorTabKindOf(target);
	return kind === EditorTabKind.FunctionGraph || kind === EditorTabKind.DebugViewer || kind === EditorTabKind.BuildExport || kind === EditorTabKind.GitHubActionsScaffold;
}

/**
 * The label of the node of `nodes` (depth first, in order) that represents the Target itself: a node opening the
 * Target's tab AND carrying the Target's own UUID (or its Deploy Template). A child that merely opens its parent's
 * tab (a Column opening its Table) never names it, whatever the order. Matched by UUID, never by a name.
 */
export function findEditorTabLabel(nodes: readonly ISideBarNode[], target: DataEditorTarget, uuid: string): string | undefined {
	const wanted = uuid.toLowerCase();
	for (const candidate of nodes) {
		const open = candidate.open;
		if (open?.kind === 'tab' && open.target === target && open.uuid.toLowerCase() === wanted
			&& (candidate.uuid?.toLowerCase() === wanted || candidate.deployTemplateId !== undefined || candidate.githubActionsTemplateKey !== undefined)) {
			return candidate.label;
		}
		const found = findEditorTabLabel(candidate.children, target, uuid);
		if (found !== undefined) {
			return found;
		}
	}
	return undefined;
}

/**
 * The current title of the Editor Area tab of a Target (App Editer 39 Views State Consistency): the current name /
 * label of the definition the tab represents, read from the same snapshot the Side Bar lists. `undefined`: a
 * one-per-project tab (kind title) or a Target the snapshot does not list (the caller keeps the current title).
 * Read-only: the Target Identity (UUID) is matched, never inferred from a name.
 */
export function resolveEditorTabLabel(context: ISideBarContext, target: DataEditorTarget, uuid: string): string | undefined {
	if (isSingletonEditorTab(target)) {
		return undefined;
	}
	for (const item of activityBarItems) {
		const found = findEditorTabLabel(createSideBarTree(item, context), target, uuid);
		if (found !== undefined) {
			return found;
		}
	}
	return undefined;
}

/**
 * The title an opened (new or reused) tab gets: the Target's current name / label, else the caller's label (a
 * definition just created and not yet in the snapshot). One-per-project tabs: `undefined` (kind title).
 */
export function editorTabOpenTitle(context: ISideBarContext, target: DataEditorTarget, uuid: string, fallback: string | undefined): string | undefined {
	return isSingletonEditorTab(target) ? undefined : resolveEditorTabLabel(context, target, uuid) ?? fallback;
}

/** An open Editor Area tab that can be retitled (the Workbench tab input). Its identity is `target` + `uuid`. */
export interface IRetitlableEditorTab {
	readonly target: DataEditorTarget;
	readonly uuid: string;
	/** Retitles the tab; `undefined` keeps the current title. Returns whether the title changed. */
	setLabel(label: string | undefined): boolean;
}

/**
 * Retitles every open tab with its Target's current name / label from `context` (after a name / label Save, i.e. a
 * Registry reload). Tabs are matched by their Target Identity, never by their title; identity and reuse are
 * unchanged. Returns the tabs whose title changed.
 */
export function retitleEditorTabs<T extends IRetitlableEditorTab>(context: ISideBarContext, tabs: Iterable<T>): T[] {
	const changed: T[] = [];
	for (const tab of tabs) {
		if (tab.setLabel(resolveEditorTabLabel(context, tab.target, tab.uuid))) {
			changed.push(tab);
		}
	}
	return changed;
}

function deployTemplateOriginLabel(origin: DeployTemplateOrigin): string {
	return origin === DeployTemplateOrigin.Builtin ? localize('primitiveAppEditor.sideBar.deployTemplateBuiltin', "Built-in") : localize('primitiveAppEditor.sideBar.deployTemplateUser', "User");
}

function githubActionsTemplateOriginLabel(origin: GitHubActionsTemplateOrigin): string {
	return origin === GitHubActionsTemplateOrigin.Builtin ? localize('primitiveAppEditor.sideBar.githubActionsTemplateBuiltin', "Built-in") : localize('primitiveAppEditor.sideBar.githubActionsTemplateUser', "User");
}

function dataEntryChildren(data: IDataEditorContext, section: DataEditorSection): ISideBarNode[] {
	return createDataEditorNavigation(data).filter(navigation => navigation.section === section).flatMap(navigation => navigation.entries).map(dataEntryNode);
}

// #endregion

// #region Activation (Selection + optional Editor Area Open)

/** The result of activating a Side Bar node: what the Workbench opens (nothing for a selection-only node). */
export type SideBarActivation =
	| { readonly kind: 'none' }
	| { readonly kind: 'tab'; readonly tab: IDataEditorTab; readonly tabKind: EditorTabKind; readonly reused: boolean }
	| { readonly kind: 'file'; readonly path: string }
	| { readonly kind: 'panel'; readonly view: BottomPanelView };

/** The selected Deploy Template id. */
export class DeployTemplateSelection {

	private current: string | undefined;
	private readonly listeners = new Set<(templateId: string | undefined) => void>();

	get selection(): string | undefined {
		return this.current;
	}

	select(templateId: string | undefined): void {
		this.current = templateId;
		for (const listener of [...this.listeners]) {
			listener(templateId);
		}
	}

	onDidChange(listener: (templateId: string | undefined) => void): () => void {
		this.listeners.add(listener);
		return () => { this.listeners.delete(listener); };
	}
}

/**
 * Inspector reveal (Deploy Configuration.md section 4 Inspector Reveal). The Inspector View Container is registered in
 * the Secondary Side Bar lazily, on the first reveal and never at startup (a registered Secondary Side Bar
 * container is a default container and would keep the Secondary Side Bar visible), and every later trigger opens
 * it again through the Workbench views service.
 */
export class InspectorRevealer {

	private registeredContainer = false;

	constructor(
		private readonly registerContainer: () => void,
		private readonly openContainer: () => Promise<unknown>,
	) { }

	get registered(): boolean {
		return this.registeredContainer;
	}

	async reveal(): Promise<void> {
		if (!this.registeredContainer) {
			this.registeredContainer = true;
			this.registerContainer();
		}
		await this.openContainer();
	}
}

/**
 * Subscribes the Inspector reveal triggers: a defined Registry Selection (Shared Selection Context) and a defined
 * Deploy Template Selection template_id. Clearing either (undefined, including the exclusive clear by the other
 * selection) does not reveal. Every Template selection path (Build / Export Configuration Template select, Build
 * Side Bar Template node) changes {@link WorkbenchViewsModel.deployTemplateSelection}, so no path reveals on its own.
 * Returns the unsubscribe function.
 */
export function subscribeInspectorRevealTriggers(views: WorkbenchViewsModel, reveal: () => void): () => void {
	const offSelection = views.selection.onDidChange(selection => {
		if (selection) {
			reveal();
		}
	});
	const offTemplate = views.deployTemplateSelection.onDidChange(templateId => {
		if (templateId !== undefined) {
			reveal();
		}
	});
	const offGitHubActionsTemplate = views.githubActionsTemplateSelection.onDidChange(key => {
		if (key !== undefined) {
			reveal();
		}
	});
	return () => {
		offSelection();
		offTemplate();
		offGitHubActionsTemplate();
	};
}

/**
 * Inspector Selection Sync (Deploy Configuration 4): re-renders the Inspector on the Service Build Configuration change
 * notification while it shows a Deploy Template, so "Referenced by Selection" follows the Service Selection once its
 * asynchronous write completed (App Editer 31). The re-render reads the Service Selection at that time; this
 * subscription keeps no copy of it. While no Deploy Template is shown (Registry Selection / none) the notification
 * changes nothing and never reveals. Returns the subscription to dispose with the Inspector View.
 */
export function subscribeInspectorDeployTemplateSync(views: WorkbenchViewsModel, onDidChangeBuildConfiguration: Event<void>, rerender: () => void): IDisposable {
	return onDidChangeBuildConfiguration(() => {
		if (views.deployTemplateSelection.selection !== undefined) {
			rerender();
		}
	});
}

/**
 * Generation guard for asynchronous renders that depend on the Selection (Inspector etc.). `begin()` starts a
 * render; a result that arrives after a later `begin()` is no longer `isCurrent` and must be discarded.
 */
export class GenerationGuard {

	private generation = 0;

	begin(): number {
		return ++this.generation;
	}

	isCurrent(generation: number): boolean {
		return generation === this.generation;
	}
}

/**
 * The Shared Selection Context and Editor Area tabs of the Workbench. Side Bar Selection, Editor Area
 * Selection and Debug Viewer Selection all write {@link selection}, which the single Registry Driven
 * Inspector (Secondary Side Bar) resolves; the Editor tab of a Target is reused, never duplicated.
 */
export class WorkbenchViewsModel {

	readonly selection = new DataEditorSelection();
	/**
	 * The selected Deploy Template id (Editor-wide Template Registry, not an Application Registry item). It is
	 * exclusive with {@link selection}: the Inspector shows whichever was selected last.
	 */
	readonly deployTemplateSelection = new DeployTemplateSelection();
	/**
	 * The selected GitHub Actions Template (`origin:id` key of the Editor-wide GitHub Actions Template Registry). Exclusive
	 * with {@link selection} and {@link deployTemplateSelection}: the Inspector shows whichever was selected last.
	 */
	readonly githubActionsTemplateSelection = new DeployTemplateSelection();
	readonly tabs = new DataEditorTabs();

	private readyProject: string | undefined;

	constructor() {
		// Any Registry Selection (Side Bar, Editor Area, Debug Viewer) replaces the Template selection in the Inspector.
		this.selection.onDidChange(selected => {
			if (selected !== undefined) {
				this.deployTemplateSelection.select(undefined);
				this.githubActionsTemplateSelection.select(undefined);
			}
		});
		this.deployTemplateSelection.onDidChange(templateId => {
			if (templateId !== undefined) {
				this.githubActionsTemplateSelection.select(undefined);
			}
		});
	}

	/**
	 * Discards the Shared Selection Context, the Deploy Template selection and the Editor Area tab state, so a
	 * uuid Selection or tab of the previous Project is never carried into the next one.
	 */
	resetForProject(): void {
		this.selection.select(undefined);
		this.deployTemplateSelection.select(undefined);
		this.githubActionsTemplateSelection.select(undefined);
		this.tabs.clear();
	}

	/**
	 * Applies a Project Open state change. Anything but Ready (Opening / Incomplete / Failed / None = switch or
	 * Close) and a Ready for a different Project than the last Ready one reset the views state. Returns whether
	 * it was reset (the Workbench then closes / re-resolves the open Editor Area tabs).
	 */
	applyProjectState(ready: boolean, project: string | undefined): boolean {
		const previous = this.readyProject;
		this.readyProject = ready ? project : undefined;
		if (ready && previous === project) {
			return false;
		}
		this.resetForProject();
		return true;
	}

	/** Selects a Deploy Template (clears the Registry Selection) or clears the Template selection. */
	selectDeployTemplate(templateId: string | undefined): void {
		if (templateId !== undefined) {
			this.selection.select(undefined);
		}
		this.deployTemplateSelection.select(templateId);
	}

	/** Selects a GitHub Actions Template (`origin:id`; clears the Registry and Deploy Template Selections) or clears it. */
	selectGitHubActionsTemplate(key: string | undefined): void {
		if (key !== undefined) {
			this.selection.select(undefined);
			this.deployTemplateSelection.select(undefined);
		}
		this.githubActionsTemplateSelection.select(key);
	}

	/** Tree / List Select -> Registry Driven Inspector Update + Optional Editor Area Open. */
	activate(target: ISideBarNode): SideBarActivation {
		if (target.githubActionsTemplateKey !== undefined) {
			this.selectGitHubActionsTemplate(target.githubActionsTemplateKey);
		} else if (target.deployTemplateId !== undefined) {
			this.selectDeployTemplate(target.deployTemplateId);
		} else if (target.selection) {
			this.deployTemplateSelection.select(undefined);
			this.githubActionsTemplateSelection.select(undefined);
			this.selection.select(target.selection);
		}
		return target.open ? this.open(target.open) : { kind: 'none' };
	}

	/** Opens (or reuses) the Editor Area content of an open request. */
	open(request: SideBarOpen): SideBarActivation {
		switch (request.kind) {
			case 'file': return Object.freeze({ kind: 'file', path: request.path });
			case 'panel': return Object.freeze({ kind: 'panel', view: request.view });
			case 'tab': {
				const opened = this.tabs.open(request.target, request.uuid);
				return Object.freeze({ kind: 'tab', tab: opened.tab, tabKind: editorTabKindOf(request.target), reused: opened.reused });
			}
		}
	}
}

// #endregion
