/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Editor Area surfaces (workbench.views)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (10. Editor Area, 14. Debug Viewer), Function Graph.md (2)
 *--------------------------------------------------------------------------------------------*/

import { $, append } from '../../../../base/browser/dom.js';
import { localize } from '../../../../nls.js';
import { BuildExportConfigurationModel, BuildItemState, checklistSurfaceNodes, dependencySurfaceNodes, diagnosticSurfaceNodes, IBuildSurfaceNode, librarySurfaceNodes, targetSurfaceNodes } from '../common/buildExportConfiguration.js';
import { DataEditorTarget, DataGridModel } from '../common/dataEditor.js';
import { buildTargetRuntimeStorageTargets } from '../common/buildValidation.js';
import { buildDiagnosticTargets, describeDiagnosticTargets, previewDiagnosticTargets } from '../common/diagnosticTargets.js';
import { DeployHost, DeployTemplateOrigin } from '../common/deployProjection.js';
import { DeployTemplateControlKind, DeployTemplateDraft, draftForNewTemplate, draftForTemplate, findDeployTemplateTabEntry, NEW_DEPLOY_TEMPLATE_TAB } from '../common/deployTemplateService.js';
import { DebugViewer, DebugViewerOutputOwnership } from '../common/debugViewer.js';
import { GitHubActionsTemplateOrigin } from '../common/githubActionsTemplate.js';
import { findGitHubActionsTemplateTabEntry, GitHubActionsTemplateControlKind, gitHubActionsDraftForNewTemplate, gitHubActionsDraftForTemplate, NEW_GITHUB_ACTIONS_TEMPLATE_TAB } from '../common/githubActionsTemplateUi.js';
import { IDynamicResolveContext } from '../common/dynamicResolve.js';
import { createRelationSource } from '../common/editorControls.js';
import { FunctionGraphModel } from '../common/functionGraph.js';
import { IPrimitiveAppEditorService } from '../common/primitiveAppEditorService.js';
import { getRegistryDisplayText } from '../common/registryIdentity.js';
import { Resolver } from '../common/resolver.js';
import { createPrimitiveRendererExecutorCatalog } from '../common/rendererPrimitive.js';
import { loadRendererRuntime, RendererRuntime } from '../common/rendererRuntime.js';
import { loadRuntimeExecutionPlan } from '../common/runtimeExecutionPlan.js';
import { RuntimeLoop } from '../common/runtimeLoop.js';
import { RuntimeOutputProducer } from '../common/runtimeOutput.js';
import { adoptedComposeFile, resolveSchemaPlanView, schemaPlanSurfaceNodes, SchemaPlanStatus, updateDeploySurfaceNodes } from '../common/schemaReleaseSurface.js';
import { IRuntimeState, loadRuntimeState } from '../common/runtimeState.js';
import { BottomPanelSeverity, BottomPanelView } from '../common/workbenchViews.js';
import { PrimitiveAppEditorInput } from './primitiveAppEditorEditorInput.js';
import { appendDataGrid } from './primitiveAppEditorDataGrid.js';
import { appendDebugViewer } from './primitiveAppEditorDebugViewer.js';
import { appendFunctionGraph } from './primitiveAppEditorFunctionGraph.js';
import { appendRegistryEditor } from './primitiveAppEditorRegistryEditor.js';
import { createRegistryEditorView, RegistryEditorModel } from '../common/registryEditor.js';
import { createRendererEditorView, RendererEditorModel } from '../common/rendererEditor.js';
import { createAssetEditorView, loadRendererAssetResources } from '../common/assetEditor.js';
import { appendAssetEditor, appendRendererEditor } from './primitiveAppEditorRendererAssetEditor.js';

type Rows = readonly (readonly [string, string])[];

function definition(parent: HTMLElement, title: string, rows: Rows): void {
	append(parent, $('h2', undefined, title));
	const list = append(parent, $('dl', { 'data-pae-marker': 'editor.definition' }));
	for (const [key, value] of rows) {
		append(list, $('dt', undefined, key));
		append(list, $('dd', undefined, value));
	}
}

function tableLabel(context: IDynamicResolveContext, uuid: string): string {
	const table = context.tables.find(candidate => candidate.uuid === uuid);
	return table ? getRegistryDisplayText(table) : localize('primitiveAppEditor.missingTable', "Missing table");
}

/** Registry / Renderer / Asset / Relation / Physical Table definitions: structural, read-only views of the Registry. */
function renderDefinition(parent: HTMLElement, input: PrimitiveAppEditorInput, context: IDynamicResolveContext): void {
	const uuid = input.uuid;
	const table = context.tables.find(candidate => candidate.uuid === uuid);
	if (table) {
		definition(parent, getRegistryDisplayText(table), [
			[localize('primitiveAppEditor.schema', "Schema"), table.schema],
			...[...table.columns].sort((a, b) => a.index - b.index).map((column): readonly [string, string] => [getRegistryDisplayText(column), `${column.kind}${column.not_null ? ' · not null' : ''}${column.writable ? '' : ' · read only'}`]),
		]);
		return;
	}
	const enumEntry = context.enumEntries.find(candidate => candidate.uuid === uuid);
	if (enumEntry) {
		definition(parent, getRegistryDisplayText(enumEntry), enumEntry.values.map((value): readonly [string, string] => [value.value, value.label ?? '']));
		return;
	}
	const fn = context.functions.find(candidate => candidate.uuid === uuid);
	if (fn) {
		definition(parent, getRegistryDisplayText(fn), [
			[localize('primitiveAppEditor.executor', "Executor"), fn.executor],
			...fn.input.map((entry): readonly [string, string] => [localize('primitiveAppEditor.inputs', "Input") + ' ' + entry.name, entry.kind]),
			[localize('primitiveAppEditor.output', "Output"), fn.output.kind],
		]);
		return;
	}
	const renderer = context.renderers.find(candidate => candidate.uuid === uuid);
	if (renderer) {
		definition(parent, getRegistryDisplayText(renderer), [
			[localize('primitiveAppEditor.executor', "Executor"), renderer.executor],
			...renderer.inputs.map((entry): readonly [string, string] => [localize('primitiveAppEditor.inputs', "Input") + ' ' + entry.name, entry.kind]),
		]);
		return;
	}
	const asset = context.assets.find(candidate => candidate.uuid === uuid);
	if (asset) {
		definition(parent, getRegistryDisplayText(asset), [[localize('primitiveAppEditor.kind', "Kind"), asset.kind], [localize('primitiveAppEditor.source', "Source"), asset.source]]);
		return;
	}
	const relation = context.relations.find(candidate => candidate.uuid === uuid);
	if (relation) {
		definition(parent, getRegistryDisplayText(relation), relation.relations.map((join): readonly [string, string] => [tableLabel(context, join.join_table), join.relation_type]));
		return;
	}
	append(parent, $('.pae-error', undefined, localize('primitiveAppEditor.missingDefinition', "The definition no longer exists in the Registry.")));
}

/** Registry Editor Tab: structural editing of the definition (columns / values / joins) and its Delete (editor.registry-editor). */
function renderRegistryEditor(parent: HTMLElement, input: PrimitiveAppEditorInput, appEditor: IPrimitiveAppEditorService, context: IDynamicResolveContext): void {
	const services = appEditor.getResolverServices();
	const view = createRegistryEditorView(context, input.uuid);
	if (!services || !view) {
		append(parent, $('.pae-error', undefined, localize('primitiveAppEditor.missingDefinition', "The definition no longer exists in the Registry.")));
		return;
	}
	appendRegistryEditor(parent, context, view, new RegistryEditorModel(new Resolver(services), context, () => appEditor.loadResolveContext()), {
		selection: appEditor.views.selection,
		pick: (title, choices) => appEditor.pickRegistryEditorChoice(title, choices),
		confirmDelete: (kindLabel, label) => appEditor.confirmDeleteRegistryDefinition(kindLabel, label),
		changed: () => appEditor.notifyAuthoringDataChanged(),
		report: message => appEditor.output.append(BottomPanelView.Diagnostics, message, BottomPanelSeverity.Error),
	});
}

/** Renderer Editor Tab: display / structural editing of renderer_registry.inputs (editor.renderer-asset-editor). */
function renderRendererEditor(parent: HTMLElement, input: PrimitiveAppEditorInput, appEditor: IPrimitiveAppEditorService, context: IDynamicResolveContext): void {
	const services = appEditor.getResolverServices();
	const view = createRendererEditorView(context, input.uuid);
	if (!services || !view) {
		append(parent, $('.pae-error', undefined, localize('primitiveAppEditor.missingDefinition', "The definition no longer exists in the Registry.")));
		return;
	}
	appendRendererEditor(parent, view, new RendererEditorModel(new Resolver(services), context), {
		selection: appEditor.views.selection,
		pick: (title, choices) => appEditor.pickRegistryEditorChoice(title, choices),
		changed: () => appEditor.notifyAuthoringDataChanged(),
		report: message => appEditor.output.append(BottomPanelView.Diagnostics, message, BottomPanelSeverity.Error),
	});
}

/** Asset Editor Tab: kind / source of the Asset and the Preview of its Working Directory file (editor.renderer-asset-editor). */
async function renderAssetEditor(parent: HTMLElement, input: PrimitiveAppEditorInput, appEditor: IPrimitiveAppEditorService, context: IDynamicResolveContext): Promise<void> {
	const view = createAssetEditorView(context, input.uuid);
	const asset = context.assets.find(candidate => candidate.uuid === view?.uuid);
	if (!view || !asset) {
		append(parent, $('.pae-error', undefined, localize('primitiveAppEditor.missingDefinition', "The definition no longer exists in the Registry.")));
		return;
	}
	appendAssetEditor(parent, view, appEditor.views.selection, await appEditor.loadAssetPreview(asset));
}

async function renderDataGrid(parent: HTMLElement, input: PrimitiveAppEditorInput, appEditor: IPrimitiveAppEditorService, context: IDynamicResolveContext): Promise<void> {
	const services = appEditor.getResolverServices();
	const table = context.tables.find(candidate => candidate.uuid === input.uuid);
	if (!services || !table) {
		append(parent, $('.pae-error', undefined, localize('primitiveAppEditor.missingDefinition', "The definition no longer exists in the Registry.")));
		return;
	}
	const resolver = new Resolver(services);
	const model = new DataGridModel(resolver, table, context.enums, createRelationSource(resolver, table, context.tables, context.relations), appEditor.timeZone);
	await model.load();
	appendDataGrid(parent, model, {
		selection: appEditor.views.selection,
		confirmDeleteRow: rowLabel => appEditor.confirmDeleteRawDataRow(getRegistryDisplayText(table), rowLabel),
		changed: () => appEditor.notifyAuthoringDataChanged(),
		report: message => appEditor.output.append(BottomPanelView.Diagnostics, message, BottomPanelSeverity.Error),
	});
}

/** Function Graph Tab: Node detail, Dependency connect / delete, executable state and diagnostics (editor.function-graph-edges). */
async function renderFunctionGraph(parent: HTMLElement, appEditor: IPrimitiveAppEditorService, context: IDynamicResolveContext): Promise<void> {
	const services = appEditor.getResolverServices();
	if (!services) {
		return;
	}
	const model = new FunctionGraphModel(new Resolver(services), () => ({ functions: context.functions, tables: context.tables }));
	await model.load();
	appendFunctionGraph(parent, model, {
		selection: appEditor.views.selection,
		changed: () => appEditor.notifyAuthoringDataChanged(),
		report: message => appEditor.output.append(BottomPanelView.Diagnostics, message, BottomPanelSeverity.Error),
	});
}

/** The one Debug Viewer render generation / Bottom Panel producer owner (one Debug Viewer tab per project). */
export const debugViewerOutputs = new DebugViewerOutputOwnership<RuntimeOutputProducer>();

/** What a Debug Viewer Load produced; a rejected step leaves its part undefined and says why in `diagnostics`. */
export interface IDebugViewerLoad {
	readonly state: IRuntimeState;
	readonly loop: RuntimeLoop | undefined;
	readonly rendering: RendererRuntime | undefined;
	readonly diagnostics: readonly string[];
}

export type DebugViewerDatabase = NonNullable<IPrimitiveAppEditorService['session']['database']>;

/** Load: Runtime State, Execution Plan and Renderer Runtime from `project.sqlite`, read only. */
async function loadDebugViewer(database: DebugViewerDatabase, appEditor: IPrimitiveAppEditorService, context: IDynamicResolveContext): Promise<IDebugViewerLoad> {
	const diagnostics: string[] = [];
	let state: IRuntimeState;
	let loop: RuntimeLoop | undefined;
	try {
		const loaded = await loadRuntimeExecutionPlan(database, appEditor.executorCatalog);
		state = loaded.state;
		loop = new RuntimeLoop(loaded.state, loaded.plan);
	} catch (error) {
		diagnostics.push(localize('primitiveAppEditor.debug.planRejected', "Runtime Load rejected; Preview is unavailable: {0}", error instanceof Error ? error.message : String(error)));
		state = await loadRuntimeState(database);
	}
	let rendering: RendererRuntime | undefined;
	try {
		const resolved = await loadRendererRuntime(database, state, context.assets, createPrimitiveRendererExecutorCatalog());
		// Sprite Asset images: the Asset Editor image preview Resource URI of every bound image / sprite Asset.
		const assetResources = await loadRendererAssetResources(resolved.boundAssets(), asset => appEditor.loadAssetPreview(asset));
		for (const { asset, reason } of assetResources.unresolved) {
			diagnostics.push(localize('primitiveAppEditor.debug.assetUnresolved', "Asset '{0}' ({1}) has no image Resource: {2}", asset.name, asset.source, reason));
		}
		rendering = resolved.withAssetResources(assetResources.resources);
	} catch (error) {
		diagnostics.push(localize('primitiveAppEditor.debug.rendererRejected', "Renderer Load rejected; the Application Canvas is empty: {0}", error instanceof Error ? error.message : String(error)));
	}
	return { state, loop, rendering, diagnostics };
}

/**
 * Debug Viewer Tab (editor.debug-viewer-surface): Load builds the Runtime State, the Execution Plan and the Renderer
 * Runtime from `project.sqlite` once; the Runtime Loop is connected to the Bottom Panel producer. A rejected Load keeps
 * the Surface usable read only (no Preview / no Canvas) and shows why. Nothing here writes Raw Data / SQLite.
 *
 * Runtime Output Ownership (editor.debug-viewer-output-generation): the render takes its generation synchronously at
 * its start (disposing the earlier generations' producer) and, after Load, `adopt` re-checks the generation and the
 * Project right before `connectRuntimeOutput`. A superseded render or one whose Project was switched / closed during
 * Load connects no producer and does not mount its Surface; its Runtime Loop never writes to the Bottom Panel.
 * Returns whether the Surface was adopted.
 */
export async function renderDebugViewer(
	parent: HTMLElement,
	appEditor: IPrimitiveAppEditorService,
	loadContext: () => Promise<IDynamicResolveContext>,
	ownership: DebugViewerOutputOwnership<RuntimeOutputProducer> = debugViewerOutputs,
	load: (database: DebugViewerDatabase, appEditor: IPrimitiveAppEditorService, context: IDynamicResolveContext) => Promise<IDebugViewerLoad> = loadDebugViewer,
): Promise<boolean> {
	const generation = ownership.begin();
	const database = appEditor.session.database;
	if (!database) {
		return false;
	}
	const context = await loadContext();
	const loaded = await load(database, appEditor, context);
	const { loop } = loaded;
	const targets = previewDiagnosticTargets(context, loaded.state);
	const describeDiagnostic = (message: string) => describeDiagnosticTargets(message, targets);
	// No await between the check and the registration (App Editer.md 39 Debug Viewer Runtime Output Ownership).
	const adoption = ownership.adopt(generation, () => appEditor.session.database === database, loop ? () => appEditor.connectRuntimeOutput(loop, context.tables, describeDiagnostic) : undefined);
	if (!adoption.adopted) {
		return false;
	}
	const viewer = new DebugViewer({ state: loaded.state, tables: context.tables, enums: context.enums, loop, rendering: loaded.rendering, output: adoption.output }, appEditor.views.selection);
	appendDebugViewer(parent, viewer, {
		diagnostics: loaded.diagnostics.map(describeDiagnostic),
		describeDiagnostic,
		rendererLabel: uuid => {
			const renderer = context.renderers.find(candidate => candidate.uuid === uuid);
			return renderer ? getRegistryDisplayText(renderer) : localize('primitiveAppEditor.missingDefinitionShort', "Missing definition");
		},
		report: message => appEditor.output.append(BottomPanelView.Diagnostics, message, BottomPanelSeverity.Error),
	});
	return true;
}

// #region Build / Export Configuration

/** Mounts the Surface node structure one to one; only the listeners named by `action` are attached. */
function mountSurfaceNodes(parent: HTMLElement, nodes: readonly IBuildSurfaceNode[], onAction: (node: IBuildSurfaceNode, value: string | boolean) => void): void {
	for (const node of nodes) {
		const element = append(parent, document.createElement(node.tag));
		for (const [name, value] of Object.entries(node.attrs ?? {})) {
			if (name === 'checked') {
				(element as HTMLInputElement).checked = value === true;
			} else if (name === 'selected') {
				(element as HTMLOptionElement).selected = value === true;
			} else if (name === 'disabled') {
				(element as HTMLInputElement).disabled = value === true;
			} else if (name === 'class') {
				element.className = String(value);
			} else if (name !== 'title' || value) {
				element.setAttribute(name, String(value));
			}
		}
		if (node.text !== undefined) {
			element.textContent = node.text;
		}
		if (node.action?.kind === 'toggle') {
			element.addEventListener('change', () => onAction(node, (element as HTMLInputElement).checked));
		} else if (node.action?.kind === 'select-target') {
			element.addEventListener('change', () => onAction(node, (element as HTMLSelectElement).value));
		} else if (node.action?.kind === 'input') {
			element.addEventListener('change', () => onAction(node, (element as HTMLInputElement).value));
		} else if (node.action?.kind === 'click') {
			element.addEventListener('click', () => onAction(node, true));
		}
		mountSurfaceNodes(element, node.children ?? [], onAction);
	}
}

/**
 * Build / Export Configuration (Editor UI 13): Configure / Validate / Build / Export in the Editor Area.
 * Controls are explicit (checkbox, select); the Deploy Template declares every environment value, so the
 * Surface shows them read-only and has no parameter Control. Results go to the Bottom Panel Build Log.
 */
async function renderBuildExport(parent: HTMLElement, appEditor: IPrimitiveAppEditorService): Promise<void> {
	const authoring = await appEditor.loadBuildAuthoringData();
	// The Surface displays and changes the Service-held Build Configuration; it never rebuilds the selection from the Authoring Data.
	const store = await appEditor.loadBuildConfiguration(authoring);
	const model = new BuildExportConfigurationModel(authoring, appEditor.getDeployTemplateRegistry(), undefined, undefined, store);
	const root = append(parent, $('div', { 'data-pae-marker': 'build.export.configuration' }));
	const project = appEditor.session.database;
	// Diagnostic Target Display (Editor UI 14): the failure text with the display names of the Authoring Data it was validated from.
	const targets = buildDiagnosticTargets(authoring);
	const failureText = (error: unknown) => describeDiagnosticTargets(error instanceof Error ? error.message : String(error), targets);
	let generation = 0;

	const render = () => {
		const current = ++generation;
		const disabled = model.readOnly;
		// A change is written to build.configuration.json; the Service-held state is shown again when it is applied
		// (the Editor pane re-renders on the change), and immediately when it was not (write failure / invalid file).
		const apply = (change: Promise<boolean>) => { void change.then(applied => { if (!applied) { render(); } }, () => render()); };
		clearContents(root);
		append(root, $('h2', undefined, localize('primitiveAppEditor.build.title', "Build / Export Configuration")));
		const targetSetters: Record<string, (target: string) => Promise<boolean>> = {
			'build.export.build-target': target => model.selectBuildTarget(target),
			'build.export.runtime-storage-target': target => model.selectRuntimeStorageTarget(target),
		};
		const onTarget = (node: IBuildSurfaceNode, value: string | boolean) => apply(targetSetters[node.action!.marker](String(value)));
		mountSurfaceNodes(root, targetSurfaceNodes('build.export.build-target', localize('primitiveAppEditor.build.buildTarget', "Build Target"), model.buildTargetDisplay()), onTarget);
		mountSurfaceNodes(root, targetSurfaceNodes('build.export.runtime-storage-target', localize('primitiveAppEditor.build.runtimeStorageTarget', "Runtime / Storage Target"), model.runtimeStorageTargetDisplay()), onTarget);

		const seed = model.seed();
		const seedBox = append(append(root, $('label')), $('input', { type: 'checkbox', 'data-pae-marker': 'build.export.seed' })) as HTMLInputElement;
		seedBox.checked = seed.include;
		seedBox.disabled = disabled;
		append(seedBox.parentElement!, $('span', undefined, ` ${localize('primitiveAppEditor.build.seed', "Include Seed Data")}`));
		seedBox.addEventListener('change', () => apply(model.setSeedInclude(seedBox.checked)));
		const toggles: Record<string, (id: string, included: boolean) => Promise<boolean>> = {
			'build.export.raw-data': (id, included) => model.setSeedTable(id, included),
			'build.export.rows': (id, included) => model.setRowExcluded(id, !included),
			'build.export.assets': (id, included) => model.setAsset(id, included),
			'build.export.functions': (id, included) => model.setFunction(id, included),
			'build.export.scripts': (id, included) => model.setScript(id, included),
			'build.export.config': (id, included) => model.setConfig(id, included),
		};
		for (const section of model.checklistSections()) {
			mountSurfaceNodes(root, checklistSurfaceNodes(section, disabled), (node, value) => apply(toggles[node.action!.marker](node.action!.kind === 'toggle' ? node.action!.id : '', value === true)));
		}

		append(root, $('h3', undefined, localize('primitiveAppEditor.build.outputPath', "Output Path")));
		const output = append(root, $('input', { type: 'text', value: model.outputPath, 'data-pae-marker': 'build.export.output-path' })) as HTMLInputElement;
		output.disabled = disabled;
		output.addEventListener('change', () => apply(store.change({ kind: 'output-path', path: output.value })));

		append(root, $('h3', undefined, localize('primitiveAppEditor.build.deploy', "Deploy Environment")));
		const host = append(root, $('select', { 'data-pae-marker': 'build.export.host' })) as HTMLSelectElement;
		for (const value of [DeployHost.Linux, DeployHost.WindowsWsl2, DeployHost.MacOs]) {
			const option = append(host, $('option', { value }, value)) as HTMLOptionElement;
			option.selected = value === model.host;
		}
		host.disabled = disabled;
		host.addEventListener('change', () => apply(model.selectHost(host.value as DeployHost)));
		const choices = model.templateChoices();
		const select = append(root, $('select', { 'data-pae-marker': 'build.export.template' })) as HTMLSelectElement;
		append(select, $('option', { value: '' }, localize('primitiveAppEditor.build.noTemplate', "(no Deploy Template)")));
		for (const choice of choices) {
			const option = append(select, $('option', { value: choice.id }, `${choice.label} · ${choice.origin}`)) as HTMLOptionElement;
			option.selected = choice.selected;
		}
		select.disabled = disabled;
		select.addEventListener('change', () => { apply(model.selectTemplate(select.value || undefined)); appEditor.views.selectDeployTemplate(select.value || undefined); });
		const template = model.selectedTemplate();
		if (template) {
			definition(root, template.label, [
				[localize('primitiveAppEditor.build.templateDescription', "Description"), template.description],
				[localize('primitiveAppEditor.build.templateApi', "API port"), `${template.services.api.host_port} → ${template.services.api.internal_port}`],
				[localize('primitiveAppEditor.build.templateUi', "UI port"), `${template.services.ui.host_port} → ${template.services.ui.internal_port}`],
				[localize('primitiveAppEditor.build.templateDatabase', "Database"), `${template.services.database.image} · ${template.services.database.data_volume}`],
			]);
		}

		// Schema Migration Plan (Editor UI 13): the latest Schema Release versus the current Registry with the Decisions
		// the Service holds for this Project. A Decision change shows the section again; Record is the explicit action.
		const seededTables = seed.include ? seed.tables.filter(table => table.state === BuildItemState.Included).map(table => table.id) : [];
		const planInput = { buildTarget: model.buildTarget, tables: authoring.tables, enums: authoring.enums, latest: authoring.latestSchemaRelease, seededTables };
		const draft = appEditor.schemaReleaseDecisions;
		const planRoot = append(root, $('div'));
		let planView = resolveSchemaPlanView(planInput, draft);
		const renderPlan = () => {
			planView = resolveSchemaPlanView(planInput, draft);
			clearContents(planRoot);
			mountSurfaceNodes(planRoot, schemaPlanSurfaceNodes(planView, disabled), (node, value) => {
				const action = node.action!;
				if (action.kind === 'toggle' && action.marker === 'build.export.schema-accept') {
					draft.setAccept(action.id, value === true);
				} else if (action.kind === 'toggle' && action.marker === 'build.export.schema-drop') {
					draft.setDrop(action.id, value === true);
				} else if (action.kind === 'input') {
					draft.setConfirmation(action.id, String(value));
				} else if (action.kind === 'click') {
					void appEditor.recordSchemaRelease(planView, seededTables, () => {
						if (appEditor.session.database === project) {
							renderPlan();
						}
					}).catch(error => appEditor.output.append(BottomPanelView.BuildLog, failureText(error), BottomPanelSeverity.Error));
					return;
				}
				renderPlan();
			});
		};
		renderPlan();

		void appEditor.listOutputFiles(model.outputPath).then(existing => {
			if (current !== generation) {
				return;
			}
			const preview = model.preview(existing);
			// Status Bar Build status: the Validation result of the still open Project only (projection, workbench.status-bar-runtime-build).
			if (appEditor.session.database === project) {
				appEditor.buildStatus.reportValidation(preview.valid);
			}
			const status = append(root, $('div', { 'data-pae-marker': 'build.export.validation', 'data-pae-state': preview.valid ? 'valid' : 'invalid' }));
			append(status, $('h3', undefined, localize('primitiveAppEditor.build.validation', "Validation")));
			if (preview.valid) {
				append(status, $('p', undefined, localize('primitiveAppEditor.build.valid', "Valid.")));
				const files = append(status, $('ul', { 'data-pae-marker': 'build.export.files' }));
				for (const file of preview.scaffoldFiles) {
					append(files, $('li', { 'data-pae-marker': 'build.export.file', 'data-pae-item': file.path }, file.path === file.requested ? file.path : `${file.path} (${file.requested})`));
				}
				if (preview.startCommand) {
					append(status, $('p', undefined, localize('primitiveAppEditor.build.startCommand', "To start (run it yourself; the Editor does not execute it):")));
					append(status, $('code', { 'data-pae-marker': 'build.export.start-command' }, preview.startCommand));
				}
			} else {
				mountSurfaceNodes(status, diagnosticSurfaceNodes(preview.report.diagnostics.map(failureText)), () => { });
			}
			if (preview.report.dependencies) {
				mountSurfaceNodes(status, dependencySurfaceNodes(preview.report.dependencies), () => { });
			}
			if (preview.report.libraries) {
				mountSurfaceNodes(status, librarySurfaceNodes(preview.report.libraries), () => { });
			}
			// Update Deploy (Deploy Configuration 5) with the adopted Compose YAML name: shown, never run.
			const composeFile = planView.status !== SchemaPlanStatus.NotApplicable && model.selectedTemplate() ? adoptedComposeFile(preview.scaffoldFiles, existing) : undefined;
			if (composeFile) {
				mountSurfaceNodes(status, updateDeploySurfaceNodes(composeFile), () => { });
			}
			const button = append(root, $('button', { 'data-pae-marker': 'build.export.action' }, localize('primitiveAppEditor.build.action', "Build / Export / Scaffold"))) as HTMLButtonElement;
			// Decisions missing / Rejected operations keep Build disabled with the reason shown by the Migration Plan.
			button.disabled = !preview.valid || model.readOnly || planView.buildBlocked !== undefined;
			if (planView.buildBlocked) {
				button.title = planView.buildBlocked;
			}
			button.addEventListener('click', () => {
				button.disabled = true;
				appEditor.exportBuild(preview.plan, model.configuration(), schemaReleases => model.planWithSchemaReleases(schemaReleases, existing), preview.buildLog).then(() => render(), error => {
					appEditor.output.append(BottomPanelView.Diagnostics, failureText(error), BottomPanelSeverity.Error);
					button.disabled = false;
				});
			});
		}, error => {
			if (current === generation) {
				append(root, $('.pae-error', undefined, error instanceof Error ? error.message : String(error)));
			}
		});
	};
	render();
	const listener = appEditor.onDidChangeDeployTemplates(() => {
		if (!root.isConnected) {
			listener.dispose();
			return;
		}
		model.updateRegistry(appEditor.getDeployTemplateRegistry());
		render();
	});
}

/**
 * Deploy Template Editor (Editor Area): the Controls are derived from the Deploy Template Definition Schema
 * (there is no parameter input), a built-in Template is read-only, and Save is possible only when the draft
 * validates; the Mutation goes through the Deploy Template Service. Results go to the Bottom Panel Diagnostics.
 */
function renderDeployTemplateEditor(parent: HTMLElement, input: PrimitiveAppEditorInput, appEditor: IPrimitiveAppEditorService): void {
	const root = append(parent, $('div', { 'data-pae-marker': 'deploy-template.editor' }));
	const buildTargets = [...buildTargetRuntimeStorageTargets.keys()];
	const isNew = input.uuid === NEW_DEPLOY_TEMPLATE_TAB;
	const entry = isNew ? undefined : findDeployTemplateTabEntry(appEditor.getDeployTemplateRegistry(), input.uuid);

	if (!isNew && !entry) {
		append(root, $('.pae-empty', undefined, localize('primitiveAppEditor.deployTemplate.unresolved', "Template unresolved: it is not in the Editor Template Registry.")));
		return;
	}
	const origin = entry?.origin ?? DeployTemplateOrigin.User;
	const title = isNew ? localize('primitiveAppEditor.deployTemplate.newTitle', "New Deploy Template") : entry!.template?.label ?? entry!.id;
	append(root, $('h2', undefined, title));

	const actions = append(root, $('div', { 'data-pae-marker': 'deploy-template.actions' }));
	const button = (marker: string, text: string, onClick: () => void): HTMLButtonElement => {
		const element = append(actions, $('button', { type: 'button', 'data-pae-marker': marker }, text)) as HTMLButtonElement;
		element.addEventListener('click', onClick);
		return element;
	};
	const report = (error: unknown) => appEditor.output.append(BottomPanelView.Diagnostics, error instanceof Error ? error.message : String(error), BottomPanelSeverity.Error);

	if (entry && !entry.valid) {
		append(root, $('.pae-error', { 'data-pae-marker': 'deploy-template.invalid' }, entry.diagnostic ?? ''));
		if (origin === DeployTemplateOrigin.User) {
			button('deploy-template.delete', localize('primitiveAppEditor.deployTemplate.deleteAction', "Delete"), () => { appEditor.deleteDeployTemplate(entry.id).catch(report); });
		}
		return;
	}

	const draft: DeployTemplateDraft = entry?.template ? draftForTemplate(entry.template, origin, buildTargets) : draftForNewTemplate(buildTargets);
	if (draft.readOnly) {
		append(root, $('p', { 'data-pae-marker': 'deploy-template.readonly' }, localize('primitiveAppEditor.deployTemplate.readonly', "Built-in Template (read-only). Duplicate it to create an editable Template.")));
	}
	const save = draft.readOnly ? undefined : button('deploy-template.save', localize('primitiveAppEditor.deployTemplate.save', "Save"), () => {
		appEditor.saveDeployTemplate(input.uuid, draft.toBody()).then(() => validation(), () => validation());
	});
	if (entry) {
		button('deploy-template.duplicate', localize('primitiveAppEditor.deployTemplate.duplicateAction', "Duplicate"), () => { appEditor.duplicateDeployTemplate(entry.id).catch(report); });
		if (origin === DeployTemplateOrigin.User) {
			button('deploy-template.delete', localize('primitiveAppEditor.deployTemplate.deleteAction', "Delete"), () => { appEditor.deleteDeployTemplate(entry.id).catch(report); });
		}
	}

	const status = append(root, $('div', { 'data-pae-marker': 'deploy-template.validation' }));
	const validation = () => {
		clearContents(status);
		const result = draft.validate();
		status.setAttribute('data-pae-state', result.valid ? 'valid' : 'invalid');
		if (result.valid) {
			append(status, $('p', undefined, localize('primitiveAppEditor.deployTemplate.valid', "Valid.")));
		} else {
			append(status, $('.pae-error', { 'data-pae-item': result.path }, result.diagnostic));
		}
		if (save) {
			save.disabled = !result.valid;
		}
	};

	const fields = append(root, $('div', { 'data-pae-marker': 'deploy-template.fields' }));
	for (const control of draft.controls()) {
		const field = append(fields, $('div.pae-field', { 'data-pae-marker': 'deploy-template.field', 'data-pae-item': control.path }));
		append(field, $('label', undefined, control.label));
		const disabled = control.readonlyReason !== undefined;
		const apply = (value: string | number | boolean | readonly string[]) => {
			try {
				draft.set(control.path, value);
			} catch (error) {
				report(error);
			}
			validation();
		};
		switch (control.kind) {
			case DeployTemplateControlKind.Checkbox: {
				const box = append(field, $('input', { type: 'checkbox' })) as HTMLInputElement;
				box.checked = control.value === true;
				box.disabled = disabled;
				box.addEventListener('change', () => apply(box.checked));
				break;
			}
			case DeployTemplateControlKind.MultiSelect: {
				const selected = new Set(control.value as readonly string[]);
				for (const option of control.options ?? []) {
					const label = append(field, $('label'));
					const box = append(label, $('input', { type: 'checkbox' })) as HTMLInputElement;
					box.checked = selected.has(option);
					box.disabled = disabled;
					append(label, $('span', undefined, ` ${option}`));
					box.addEventListener('change', () => {
						if (box.checked) {
							selected.add(option);
						} else {
							selected.delete(option);
						}
						apply((control.options ?? []).filter(candidate => selected.has(candidate)));
					});
				}
				break;
			}
			default: {
				const text = append(field, $('input', { type: 'text', value: String(control.value) })) as HTMLInputElement;
				text.disabled = disabled;
				text.addEventListener('change', () => apply(text.value));
			}
		}
	}
	validation();
}

/**
 * GitHub Actions Template Editor (Editor Area, GitHub Actions Template 5.1 / 5.2): Controls derived from the 3.1 Schema
 * only, a built-in Template read-only, Save enabled only for a Valid draft (Validation shows the Key Path and reason
 * here and in the Bottom Panel Diagnostics on Save); the Mutation goes through the GitHub Actions Template Service.
 */
function renderGitHubActionsTemplateEditor(parent: HTMLElement, input: PrimitiveAppEditorInput, appEditor: IPrimitiveAppEditorService): void {
	const root = append(parent, $('div', { 'data-pae-marker': 'github-actions-template.editor' }));
	const signature = () => {
		const entry = findGitHubActionsTemplateTabEntry(appEditor.getGitHubActionsTemplateRegistry(), input.uuid);
		return entry ? JSON.stringify([entry.valid, entry.template, entry.path, entry.diagnostic]) : '';
	};
	let shown = signature();
	drawGitHubActionsTemplateEditor(root, input, appEditor);
	if (input.uuid === NEW_GITHUB_ACTIONS_TEMPLATE_TAB) {
		return;
	}
	// A Registry change of this tab's Template (saved / deleted / now Invalid) refreshes it; other changes keep the draft.
	const listener = appEditor.onDidChangeGitHubActionsTemplates(() => {
		if (!root.isConnected) {
			listener.dispose();
			return;
		}
		const next = signature();
		if (next !== shown) {
			shown = next;
			clearContents(root);
			drawGitHubActionsTemplateEditor(root, input, appEditor);
		}
	});
}

function drawGitHubActionsTemplateEditor(root: HTMLElement, input: PrimitiveAppEditorInput, appEditor: IPrimitiveAppEditorService): void {
	const isNew = input.uuid === NEW_GITHUB_ACTIONS_TEMPLATE_TAB;
	const entry = isNew ? undefined : findGitHubActionsTemplateTabEntry(appEditor.getGitHubActionsTemplateRegistry(), input.uuid);
	if (!isNew && !entry) {
		append(root, $('.pae-empty', undefined, localize('primitiveAppEditor.githubActionsTemplate.unresolved', "Template unresolved: it is not in the Editor GitHub Actions Template Registry.")));
		return;
	}
	const origin = entry?.origin ?? GitHubActionsTemplateOrigin.User;
	append(root, $('h2', undefined, isNew ? localize('primitiveAppEditor.githubActionsTemplate.newTitle', "New GitHub Actions Template") : entry!.template?.label ?? entry!.id));

	const actions = append(root, $('div', { 'data-pae-marker': 'github-actions-template.actions' }));
	const button = (marker: string, text: string, onClick: () => void): HTMLButtonElement => {
		const element = append(actions, $('button', { type: 'button', 'data-pae-marker': marker }, text)) as HTMLButtonElement;
		element.addEventListener('click', onClick);
		return element;
	};
	const ignore = () => { /* reported to the Bottom Panel Diagnostics */ };
	const deleteButton = () => {
		if (entry && origin === GitHubActionsTemplateOrigin.User) {
			button('github-actions-template.delete', localize('primitiveAppEditor.githubActionsTemplate.deleteAction', "Delete"), () => { appEditor.deleteGitHubActionsTemplate(entry.id).catch(ignore); });
		}
	};

	if (entry && !entry.valid) {
		// An Invalid document is listed with its Key Path and reason; Delete is its only operation.
		append(root, $('.pae-error', { 'data-pae-marker': 'github-actions-template.invalid', 'data-pae-item': entry.path ?? 'document' }, `${entry.path ? `${entry.path}: ` : ''}${entry.diagnostic ?? ''}`));
		deleteButton();
		return;
	}

	const draft = entry?.template ? gitHubActionsDraftForTemplate(entry.template, origin) : gitHubActionsDraftForNewTemplate();
	if (draft.readOnly) {
		append(root, $('p', { 'data-pae-marker': 'github-actions-template.readonly' }, localize('primitiveAppEditor.githubActionsTemplate.readonly', "Built-in Template (read-only). Duplicate it to create an editable Template.")));
	}
	const save = draft.readOnly ? undefined : button('github-actions-template.save', localize('primitiveAppEditor.githubActionsTemplate.save', "Save"), () => {
		appEditor.saveGitHubActionsTemplate(input.uuid, draft.toBody()).then(() => validation(), () => validation());
	});
	if (entry) {
		button('github-actions-template.duplicate', localize('primitiveAppEditor.githubActionsTemplate.duplicateAction', "Duplicate"), () => { appEditor.duplicateGitHubActionsTemplate(entry.id).catch(ignore); });
		deleteButton();
	}

	const status = append(root, $('div', { 'data-pae-marker': 'github-actions-template.validation' }));
	const validation = () => {
		clearContents(status);
		const result = draft.validate();
		status.setAttribute('data-pae-state', result.valid ? 'valid' : 'invalid');
		if (result.valid) {
			append(status, $('p', undefined, localize('primitiveAppEditor.githubActionsTemplate.valid', "Valid.")));
		} else {
			append(status, $('.pae-error', { 'data-pae-item': result.path }, `${result.path}: ${result.reason}`));
		}
		if (save) {
			save.disabled = !result.valid;
		}
	};

	const fields = append(root, $('div', { 'data-pae-marker': 'github-actions-template.fields' }));
	for (const control of draft.controls()) {
		const field = append(fields, $('div.pae-field', { 'data-pae-marker': 'github-actions-template.field', 'data-pae-item': control.path }));
		append(field, $('label', undefined, control.label));
		const editor = control.kind === GitHubActionsTemplateControlKind.MultilineText
			? append(field, $('textarea', { rows: '12', spellcheck: 'false', style: 'font-family: var(--monaco-monospace-font); width: 100%;' })) as HTMLTextAreaElement
			: append(field, $('input', { type: 'text' })) as HTMLInputElement;
		editor.value = control.value;
		editor.disabled = control.readonlyReason !== undefined;
		editor.addEventListener('input', () => {
			try {
				draft.set(control.path, editor.value);
			} catch (error) {
				appEditor.output.append(BottomPanelView.Diagnostics, error instanceof Error ? error.message : String(error), BottomPanelSeverity.Error);
			}
			validation();
		});
	}
	validation();
}

/**
 * GitHub Actions Scaffold Surface (Editor Area, GitHub Actions Template 5.1 / 6 / 8): Template select (Valid built-in +
 * user), file name (default workflow_file) and the target `.github/workflows/<file>`, the read-only content, the
 * Scaffold Validation, the explicit Scaffold action, opening the generated file in the Code Editor, and the
 * readme_example with a Copy action. The Editor runs no git / GitHub operation and never writes a README.
 */
function renderGitHubActionsScaffold(parent: HTMLElement, appEditor: IPrimitiveAppEditorService): void {
	const root = append(parent, $('div', { 'data-pae-marker': 'github-actions-scaffold.surface' }));
	const model = appEditor.githubActionsScaffold;
	let generation = 0;
	const report = (error: unknown) => appEditor.output.append(BottomPanelView.Diagnostics, error instanceof Error ? error.message : String(error), BottomPanelSeverity.Error);
	const render = (): void => {
		const current = ++generation;
		model.view().then(view => {
			if (current !== generation) {
				return;
			}
			clearContents(root);
			append(root, $('h2', undefined, localize('primitiveAppEditor.githubActionsScaffold.title', "Scaffold Workflow")));

			const templateRow = append(root, $('div.pae-field'));
			append(templateRow, $('label', undefined, localize('primitiveAppEditor.githubActionsScaffold.template', "Template")));
			const select = append(templateRow, $('select', { 'data-pae-marker': 'github-actions-scaffold.template' })) as HTMLSelectElement;
			append(select, $('option', { value: '' }, localize('primitiveAppEditor.githubActionsScaffold.chooseTemplate', "Select a Template")));
			for (const candidate of view.candidates) {
				const option = append(select, $('option', { value: candidate.key, 'data-pae-item': candidate.key }, `${candidate.label} (${candidate.id})`)) as HTMLOptionElement;
				option.selected = candidate.key === view.selectedKey;
			}
			select.disabled = !view.projectOpen;
			select.addEventListener('change', () => {
				try {
					if (select.value) {
						model.select(select.value);
					}
				} catch (error) {
					report(error);
				}
				render();
			});

			const fileRow = append(root, $('div.pae-field'));
			append(fileRow, $('label', undefined, localize('primitiveAppEditor.githubActionsScaffold.fileName', "Workflow file name")));
			const fileName = append(fileRow, $('input', { type: 'text', 'data-pae-marker': 'github-actions-scaffold.file-name' })) as HTMLInputElement;
			fileName.value = view.fileName;
			fileName.disabled = !view.projectOpen || view.selectedKey === undefined;
			fileName.addEventListener('change', () => {
				try {
					model.setFileName(fileName.value);
				} catch (error) {
					report(error);
				}
				render();
			});
			const targetRow = append(root, $('div.pae-field'));
			append(targetRow, $('label', undefined, localize('primitiveAppEditor.githubActionsScaffold.target', "Target")));
			append(targetRow, $('code', { 'data-pae-marker': 'github-actions-scaffold.target' }, view.target));

			const status = append(root, $('div', { 'data-pae-marker': 'github-actions-scaffold.validation', 'data-pae-state': view.valid ? 'valid' : 'invalid' }));
			if (view.valid) {
				append(status, $('p', undefined, localize('primitiveAppEditor.githubActionsScaffold.valid', "Valid: the Scaffold creates {0}.", view.target)));
			}
			for (const diagnostic of view.diagnostics) {
				append(status, $('.pae-error', { 'data-pae-marker': 'github-actions-scaffold.diagnostic', 'data-pae-item': diagnostic.path }, `${diagnostic.path}: ${diagnostic.reason}`));
			}

			const actions = append(root, $('div'));
			const scaffold = append(actions, $('button', { type: 'button', 'data-pae-marker': 'github-actions-scaffold.action' }, localize('primitiveAppEditor.githubActionsScaffold.action', "Scaffold"))) as HTMLButtonElement;
			scaffold.disabled = !view.canScaffold;
			scaffold.addEventListener('click', () => {
				scaffold.disabled = true;
				appEditor.scaffoldGitHubActionsWorkflow().then(() => render(), error => { report(error); render(); });
			});
			const open = append(actions, $('button', { type: 'button', 'data-pae-marker': 'github-actions-scaffold.open' }, localize('primitiveAppEditor.githubActionsScaffold.open', "Open Generated File"))) as HTMLButtonElement;
			const generated = view.generated;
			open.disabled = generated === undefined;
			open.addEventListener('click', () => {
				if (generated) {
					appEditor.openGeneratedWorkflow(generated).catch(report);
				}
			});
			append(root, $('p', undefined, localize('primitiveAppEditor.githubActionsScaffold.next', "After the Scaffold, review the file, then commit and push it yourself. The Editor does not run git or GitHub; Repository settings are configured on GitHub.")));

			append(root, $('h3', undefined, localize('primitiveAppEditor.githubActionsScaffold.content', "Content (read-only)")));
			append(root, $('pre', { 'data-pae-marker': 'github-actions-scaffold.content', style: 'font-family: var(--monaco-monospace-font); white-space: pre; overflow: auto;' }, view.content));

			append(root, $('h3', undefined, localize('primitiveAppEditor.githubActionsScaffold.readme', "Application README")));
			append(root, $('p', undefined, localize('primitiveAppEditor.githubActionsScaffold.readmeGuide', "Copy this example, add it to the Application README and commit it yourself. The Editor does not write the README.")));
			append(root, $('pre', { 'data-pae-marker': 'github-actions-scaffold.readme-example', style: 'font-family: var(--monaco-monospace-font); white-space: pre-wrap;' }, view.readmeExample));
			const copy = append(root, $('button', { type: 'button', 'data-pae-marker': 'github-actions-scaffold.copy' }, localize('primitiveAppEditor.githubActionsScaffold.copy', "Copy"))) as HTMLButtonElement;
			copy.disabled = view.readmeExample === '';
			const readme = view.readmeExample;
			copy.addEventListener('click', () => { appEditor.copyToClipboard(readme).catch(report); });
		}, error => {
			if (current === generation) {
				clearContents(root);
				append(root, $('.pae-error', undefined, error instanceof Error ? error.message : String(error)));
			}
		});
	};
	render();
	// Registry changes (create / edit / delete / load) refresh the open Surface.
	const listener = appEditor.onDidChangeGitHubActionsTemplates(() => {
		if (!root.isConnected) {
			listener.dispose();
			return;
		}
		render();
	});
}

function clearContents(element: HTMLElement): void {
	while (element.firstChild) {
		element.removeChild(element.firstChild);
	}
}

// #endregion

/** Renders the surface of one Editor Area tab from the Ready Project's Registry / Raw Data. */
export async function renderEditorSurface(parent: HTMLElement, input: PrimitiveAppEditorInput, appEditor: IPrimitiveAppEditorService): Promise<void> {
	if (!appEditor.getResolverServices()) {
		append(parent, $('.pae-empty', undefined, localize('primitiveAppEditor.editor.noProject', "Open a folder to use it as a project.")));
		return;
	}
	if (input.target === DataEditorTarget.DebugViewer) {
		// The render generation is taken before any await, in the same order as the Editor pane's own generation.
		await renderDebugViewer(parent, appEditor, () => appEditor.loadResolveContext());
		return;
	}
	const context = await appEditor.loadResolveContext();
	switch (input.target) {
		case DataEditorTarget.DataGrid: return renderDataGrid(parent, input, appEditor, context);
		case DataEditorTarget.FunctionGraph: return renderFunctionGraph(parent, appEditor, context);
		case DataEditorTarget.BuildExport: return renderBuildExport(parent, appEditor);
		case DataEditorTarget.DeployTemplateEditor: return renderDeployTemplateEditor(parent, input, appEditor);
		case DataEditorTarget.GitHubActionsTemplateEditor: return renderGitHubActionsTemplateEditor(parent, input, appEditor);
		case DataEditorTarget.GitHubActionsScaffold: return renderGitHubActionsScaffold(parent, appEditor);
		case DataEditorTarget.RegistryEditor: return renderRegistryEditor(parent, input, appEditor, context);
		case DataEditorTarget.RendererEditor: return renderRendererEditor(parent, input, appEditor, context);
		case DataEditorTarget.AssetEditor: return renderAssetEditor(parent, input, appEditor, context);
		default: return renderDefinition(parent, input, context);
	}
}
