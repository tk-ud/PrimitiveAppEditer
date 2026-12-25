/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Workbench service (workbench.views)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (39. Structure), Editor UI.md (3, 9, 10, 14)
 *--------------------------------------------------------------------------------------------*/

import { Event } from '../../../../base/common/event.js';
import { URI } from '../../../../base/common/uri.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { IBuildExportPlanFile, IDeploySelection } from './buildExportConfiguration.js';
import { BuildConfigurationStore } from './buildConfigurationPersistence.js';
import { IBuildAuthoringData } from './buildValidation.js';
import { DeployHost, IDeployTemplateRegistry } from './deployProjection.js';
import { IAsset } from './assetRegistry.js';
import { IAssetPreview } from './assetEditor.js';
import { DeployTemplateService } from './deployTemplateService.js';
import { IGitHubActionsTemplateRegistry } from './githubActionsTemplate.js';
import { GitHubActionsTemplateService } from './githubActionsTemplateService.js';
import { GitHubActionsScaffoldSurfaceModel } from './githubActionsTemplateUi.js';
import { IDynamicResolveContext } from './dynamicResolve.js';
import { IFunctionExecutorCatalog } from './functionRegistry.js';
import { ProjectOpenSession } from './projectOpenSession.js';
import { RegistryDefinitionKind } from './registryEditor.js';
import { RegistryJsonImportOutcome } from './registryJsonImport.js';
import { IResolverServices } from './resolver.js';
import { RuntimeLoop } from './runtimeLoop.js';
import { BuildStatusProjection, RuntimeStatusProjection } from './runtimeBuildStatus.js';
import { RuntimeOutputProducer } from './runtimeOutput.js';
import { ISchemaRelease, ISchemaReleaseRecordResult } from './schemaRelease.js';
import { ISchemaPlanView, SchemaReleaseDecisionDraft } from './schemaReleaseSurface.js';
import { ITableRegistryEntry } from './tableRegistry.js';
import { BottomPanelOutput, ISideBarContext, ISideBarNode, SideBarOpen, WorkbenchViewsModel } from './workbenchViews.js';

/**
 * The one Workbench-side owner of the Project Open session, the Shared Selection Context, the Editor
 * Area tabs and the Bottom Panel output. Views, Editors and the Inspector read the project through it and
 * never open `project.sqlite` themselves.
 */
export const IPrimitiveAppEditorService = createDecorator<IPrimitiveAppEditorService>('primitiveAppEditorService');

export interface IPrimitiveAppEditorService {
	readonly _serviceBrand: undefined;

	readonly session: ProjectOpenSession;
	readonly views: WorkbenchViewsModel;
	readonly output: BottomPanelOutput;
	readonly executorCatalog: IFunctionExecutorCatalog;

	/**
	 * Status Bar Runtime status (workbench.status-bar-runtime-build): the Debug Viewer Preview Runtime Loop state of
	 * the loop connected by {@link connectRuntimeOutput}; reset (Stopped) on every Project Open state change.
	 */
	readonly runtimeStatus: RuntimeStatusProjection;

	/**
	 * Status Bar Build status (workbench.status-bar-runtime-build): Build Validation results reported by the Build /
	 * Export Configuration Surface and the {@link exportBuild} result; reset (Not Built) on every Project Open state change.
	 */
	readonly buildStatus: BuildStatusProjection;

	/** Fires when the Project Open state or the Function Bindings the Side Bar lists change. */
	readonly onDidChangeProject: Event<void>;

	/** Fires after an Editor Mutation of the open Project's Authoring Data (Raw Data / Binding): Editor Area surfaces re-read it. */
	readonly onDidChangeAuthoringData: Event<void>;

	/**
	 * Display time zone (IANA name) of `timestamp` values (Editor UI 6 Date / Timestamp Input): the Workbench setting
	 * `primitiveAppEditor.timestamp.timeZone`, else the OS local time zone. Inspector / Data Grid convert with it.
	 */
	readonly timeZone: string;

	/** Fires when {@link timeZone} changed: the Inspector / Data Grid present `timestamp` values again. */
	readonly onDidChangeTimeZone: Event<void>;

	/**
	 * Reports an Editor Mutation of the open Project's Authoring Data (e.g. an Inspector Save / INSERT / DELETE, a
	 * Registry Editor structural edit): the Registry snapshot and the Side Bar Function Bindings are re-read and
	 * {@link onDidChangeAuthoringData} fires. Nothing is written.
	 */
	notifyAuthoringDataChanged(): void;

	/** The snapshot the Primary Side Bar lists (empty until a Project is Ready). */
	getSideBarContext(): ISideBarContext;

	/** The services of the generic Resolver of the Ready Project; `undefined` without a Ready Project. */
	getResolverServices(): IResolverServices | undefined;

	/** Re-reads the Registry / Binding snapshot the Registry Driven Inspector resolves. */
	loadResolveContext(): Promise<IDynamicResolveContext>;

	/** The Authoring Data the Build reads (Registry / Raw Data / Binding / Working Directory), read-only. */
	loadBuildAuthoringData(): Promise<IBuildAuthoringData>;

	/** The Editor-wide Deploy Template Registry as of now (built-in + user Templates; replaced on every Mutation). */
	getDeployTemplateRegistry(): IDeployTemplateRegistry;

	/** The Deploy Template Service: the only Mutation path of the Editor-wide Template Registry. */
	readonly deployTemplates: DeployTemplateService;

	/** Fires when the Editor-wide Deploy Template Registry changed (create / edit / duplicate / delete / load). */
	readonly onDidChangeDeployTemplates: Event<void>;

	/**
	 * The Build Configuration of the open Project (App Editer 31 Build Configuration Persistence): held by the Service,
	 * persisted to `build.configuration.json`, dropped on Project switch / Close and kept across a re-Ready.
	 */
	readonly buildConfiguration: BuildConfigurationStore;

	/** Fires when the held Build Configuration changed (user change, Reconcile, external file change, Project switch). */
	readonly onDidChangeBuildConfiguration: Event<void>;

	/** Loads (on first use) and Reconciles the held Build Configuration with `authoring`; the Surface displays it. */
	loadBuildConfiguration(authoring: IBuildAuthoringData): Promise<BuildConfigurationStore>;

	/**
	 * The Template id the Build / Export Configuration Selection currently references (for the delete confirmation and the
	 * Inspector): the `deploy` extension of the held Build Configuration, persisted with it.
	 */
	setBuildDeploySelection(templateId: string | undefined, host?: DeployHost): Promise<boolean>;
	getBuildDeploySelection(): string | undefined;
	/** The full Selection (`template_id` / `host`) held for the open Project's lifetime; the Surface Model restores from it. */
	getBuildDeploySelectionState(): IDeploySelection;
	isBuildDeploySelectionReferenced(templateId: string): boolean;

	/**
	 * Saves the Deploy Template Editor draft through the Deploy Template Service: a new Template for the `new`
	 * tab, else the user Template of `tabUuid`. Validation failures are reported to the Bottom Panel Diagnostics
	 * and rethrown; nothing is written then.
	 */
	saveDeployTemplate(tabUuid: string, body: unknown): Promise<void>;

	/** Asks for a new id and duplicates the Template (built-in or user). Resolves `false` when cancelled. */
	duplicateDeployTemplate(templateId: string): Promise<boolean>;

	/** Asks for confirmation and deletes the user Template. Resolves `false` when cancelled. The Selection is not rewritten. */
	deleteDeployTemplate(templateId: string): Promise<boolean>;

	/** The Editor-wide GitHub Actions Template Registry as of now (built-in + user Templates; replaced on every Mutation). */
	getGitHubActionsTemplateRegistry(): IGitHubActionsTemplateRegistry;

	/** The GitHub Actions Template Service: the only Mutation path of the Editor-wide GitHub Actions Template Registry. */
	readonly githubActionsTemplates: GitHubActionsTemplateService;

	/** Fires when the Editor-wide GitHub Actions Template Registry changed (create / edit / duplicate / delete / load). */
	readonly onDidChangeGitHubActionsTemplates: Event<void>;

	/**
	 * The GitHub Actions Scaffold Surface model of the open Project. Its Scaffold Selection is in memory only and is
	 * dropped on Project switch / Close.
	 */
	readonly githubActionsScaffold: GitHubActionsScaffoldSurfaceModel;

	/**
	 * Saves the GitHub Actions Template Editor draft through the GitHub Actions Template Service: a new Template for
	 * the `new` tab, else the user Template of `tabUuid`. Template Validation failures go to the Bottom Panel
	 * Diagnostics (Key Path and reason) and are rethrown; nothing is written then.
	 */
	saveGitHubActionsTemplate(tabUuid: string, body: unknown): Promise<void>;

	/** Asks for a new id (Quick Input) and duplicates the Template (built-in or user). Resolves `false` when cancelled. */
	duplicateGitHubActionsTemplate(templateId: string): Promise<boolean>;

	/** Asks for confirmation (dialog) and deletes the user Template. Resolves `false` when cancelled. */
	deleteGitHubActionsTemplate(templateId: string): Promise<boolean>;

	/**
	 * The explicit Scaffold action of the Scaffold Surface: writes the Workflow file through the Scaffold Service and
	 * records the Scaffold Log (Build Log) and the failure reasons (Diagnostics). Runs no git / GitHub operation.
	 * Resolves whether the file was created.
	 */
	scaffoldGitHubActionsWorkflow(): Promise<boolean>;

	/** Opens a generated Workflow file in the Code Editor. */
	openGeneratedWorkflow(resource: URI): Promise<void>;

	/** Copies text (the `readme_example`) to the clipboard; nothing is written to the Application README. */
	copyToClipboard(text: string): Promise<void>;

	/**
	 * Destructive confirmation of a Data Grid Delete Row (Editor UI 6) through the Workbench dialog; `rowLabel` is
	 * the human Row text (never its UUID). Resolves `true` only when confirmed. Nothing is deleted here.
	 */
	confirmDeleteRawDataRow(tableLabel: string, rowLabel: string): Promise<boolean>;

	/**
	 * Registry Group Context Action New (Editor UI 9): asks for what the kind needs (Renderer: a Primitive Renderer
	 * Catalog executor; Relation: its main table), creates the definition through the Registry Service, selects it and
	 * opens its Registry Editor tab. Resolves the new UUID, or `undefined` when cancelled. Failures are reported to the
	 * Bottom Panel Diagnostics and rethrown. Function is never created here.
	 */
	createRegistryDefinition(kind: RegistryDefinitionKind): Promise<string | undefined>;

	/**
	 * Registry JSON Import (Editor UI 9) of a `.json` file of the Ready Project's Working Directory: confirmation Dialog
	 * (relative path, Table / Enum / Relation counts) -> Registry Service Import in one transaction. On success the
	 * Registry snapshot is re-read and the first imported Table is selected; reasons are written to the Bottom Panel
	 * Diagnostics. The Notification is the caller's. `undefined` without a Ready Project (the entry is disabled then).
	 */
	importRegistryJson(resource: URI): Promise<RegistryJsonImportOutcome | undefined>;

	/** One choice of a Workbench Quick Pick (Registry Editor structural parameters such as a column kind). `undefined` when cancelled. */
	pickRegistryEditorChoice(title: string, choices: readonly { readonly label: string; readonly description?: string; readonly value: string }[]): Promise<string | undefined>;

	/** Destructive confirmation of a Registry definition Delete through the Workbench dialog (`label` is human text, never a UUID). */
	confirmDeleteRegistryDefinition(kindLabel: string, label: string): Promise<boolean>;

	/**
	 * Asset Editor Preview (App Editer 39): reads the Asset's `source` below `assets/` of the open Project's Working
	 * Directory, read only. Nothing is written and the Asset Registry is not changed.
	 */
	loadAssetPreview(asset: Pick<IAsset, 'kind' | 'source'>): Promise<IAssetPreview>;

	/** Files already present under `outputPath` (relative to it, `/` separated); empty when the directory does not exist. */
	listOutputFiles(outputPath: string): Promise<readonly string[]>;

	/**
	 * Writes the Build / Export plan under the Working Directory and logs to the Bottom Panel Build Log.
	 * Scaffold files are never overwritten (an existing file rejects); the Editor never executes a generated file.
	 * With the Build `configuration` of a PostgreSQL Web Application Output, the Build command first records the
	 * Schema Release (baseline / Safe-only, 31. PostgreSQL Schema Migration); a refused record writes nothing.
	 */
	/**
	 * Writes the Build / Export plan. With `configuration` the Build command first records the Schema Release (31. PostgreSQL
	 * Schema Migration); `replan` then derives the plan again from every recorded release so the Output carries it.
	 */
	exportBuild(plan: readonly IBuildExportPlanFile[], configuration?: Record<string, unknown>, replan?: (schemaReleases: readonly ISchemaRelease[]) => readonly IBuildExportPlanFile[], notes?: readonly string[]): Promise<void>;

	/**
	 * The Schema Migration Plan Decisions of the open Project (Editor UI 13): kept across re-renders of the Build /
	 * Export Surface, dropped when the Plan changes and on every Project Open state change.
	 */
	readonly schemaReleaseDecisions: SchemaReleaseDecisionDraft;

	/**
	 * Record Schema Release (Editor UI 13): the user's explicit action records `view`'s Plan with its Decisions through
	 * the Registry Service transaction. A failure is logged to the Build Log and keeps the Plan / Decisions. `refresh`
	 * shows the Record state again while the Project is still open; a recorded release re-reads the Authoring Data.
	 * After a Project switch / Close the new Project's Surface is left unchanged. Never runs a migration.
	 */
	recordSchemaRelease(view: ISchemaPlanView, seededTables: readonly string[], refresh: () => void): Promise<ISchemaReleaseRecordResult | undefined>;

	/**
	 * Connects the Bottom Panel Runtime State / Function Output / Event Log producers to a Runtime Loop of the open
	 * Project: every frame it steps is written to {@link output}. Disconnected by `dispose()` and on every Project
	 * Open state change (switch / Close), so a previous Project's loop never writes to the Bottom Panel.
	 * `describeDiagnostic` adds the display names to a frame reject (Editor UI 14. Diagnostic Target Display).
	 */
	connectRuntimeOutput(loop: RuntimeLoop, tables: readonly ITableRegistryEntry[], describeDiagnostic?: (text: string) => string): RuntimeOutputProducer;

	/** Tree / List Select: Shared Selection Context + optional Editor Area / Bottom Panel Open. */
	activate(node: ISideBarNode): Promise<void>;

	/** Opens (or reuses) the Editor Area tab, text editor or Bottom Panel view of a request. `label` names a new tab. */
	open(request: SideBarOpen, label?: string): Promise<void>;
}
