/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Workbench service (workbench.views)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (39. Structure), Editor UI.md (3, 9, 10, 14)
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../base/common/event.js';
import { VSBuffer } from '../../../../base/common/buffer.js';
import { RunOnceScheduler } from '../../../../base/common/async.js';
import { Disposable, DisposableStore, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { basename, joinPath } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { localize } from '../../../../nls.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IDialogService } from '../../../../platform/dialogs/common/dialogs.js';
import { FileOperationResult, IFileService, toFileOperationResult } from '../../../../platform/files/common/files.js';
import { IQuickInputService } from '../../../../platform/quickinput/common/quickInput.js';
import { IUserDataProfilesService } from '../../../../platform/userDataProfile/common/userDataProfile.js';
import { IViewsService } from '../../../services/views/common/viewsService.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { IEditorGroupsService } from '../../../services/editor/common/editorGroupsService.js';
import { IAsset, readAssetRegistry } from '../common/assetRegistry.js';
import { readBuildAssetFiles } from '../common/assetManifest.js';
import { IBuildExportPlanFile, IDeploySelection, listDeployTemplates } from '../common/buildExportConfiguration.js';
import { BUILD_CONFIGURATION_FILE, buildConfigurationInventory, BuildConfigurationStore, IBuildConfigurationFileAccess } from '../common/buildConfigurationPersistence.js';
import { writeBuildExport } from '../common/buildExportWriter.js';
import { APPLICATION_DEPENDENCIES_FILE } from '../common/applicationDependencies.js';
import { LIBRARY_LOCK_FILE } from '../common/libraryRelease/lock.js';
import { createBuildConfiguration, IBuildAuthoringData, IBuildRawDataTable, normalizeWorkingDirectoryPath } from '../common/buildValidation.js';
import { ISchemaRelease, ISchemaReleaseRecordResult, readSchemaReleases, recordBuildSchemaRelease } from '../common/schemaRelease.js';
import { ISchemaPlanView, recordSchemaReleaseDecisions, SchemaReleaseDecisionDraft } from '../common/schemaReleaseSurface.js';
import { buildDiagnosticTargets, describeDiagnosticTargets, IDiagnosticTargetSource } from '../common/diagnosticTargets.js';
import { DeployHost, DeployTemplateOrigin, DeployValidationError, IDeployTemplateRegistry } from '../common/deployProjection.js';
import { DeployTemplateService, NEW_DEPLOY_TEMPLATE_TAB, findDeployTemplateTabEntry, deployTemplateTabUuid } from '../common/deployTemplateService.js';
import { DataEditorTarget } from '../common/dataEditor.js';
import { IDynamicResolveContext } from '../common/dynamicResolve.js';
import { editorDdlResources } from '../common/editorDdlResources.js';
import { EnumRegistryIndex } from '../common/enumRegistry.js';
import { FunctionBindingService, IFunctionBindingEntry, readFunctionBindings } from '../common/functionBinding.js';
import { FunctionDependencyService, readFunctionDependencies } from '../common/functionDependency.js';
import { createFunctionPrimitiveExecutorCatalog } from '../common/functionPrimitive.js';
import { IFunctionExecutorCatalog } from '../common/functionRegistry.js';
import { IFunctionScanResult } from '../common/functionProgramScan.js';
import { WorkingDirectoryPrograms } from '../common/workingDirectoryPrograms.js';
import { IPrimitiveAppEditorService } from '../common/primitiveAppEditorService.js';
import { IProjectOpenSessionState, loadRegistrySnapshot, ProjectOpenSession, ProjectOpenState } from '../common/projectOpenSession.js';
import { IProjectSqliteDatabaseFactoryService } from '../common/projectSqliteService.js';
import { RawDataService } from '../common/rawData.js';
import { RegistryService } from '../common/registryService.js';
import { IAssetPreview, loadAssetPreview } from '../common/assetEditor.js';
import { registryJsonImportReasonText, RegistryJsonImportOutcome, RegistryJsonImportOutcomeKind, registryJsonImportSuccessText, runRegistryJsonImport } from '../common/registryJsonImport.js';
import { RegistryDefinitionKind, registryDefinitionKindLabel, RegistryEditorModel, rendererCatalogChoices, rendererExecutorLabel } from '../common/registryEditor.js';
import { getRegistryDisplayText } from '../common/registryIdentity.js';
import { compareTableRegistryOrder, ITableRegistryEntry } from '../common/tableRegistry.js';
import { RuntimeLoop } from '../common/runtimeLoop.js';
import { BuildStatusProjection, RuntimeStatusProjection } from '../common/runtimeBuildStatus.js';
import { RuntimeOutputProducer } from '../common/runtimeOutput.js';
import { IResolverServices, Resolver } from '../common/resolver.js';
import { readRendererBindings, RendererBindingService } from '../common/rendererRegistry.js';
import { BottomPanelOutput, bottomPanelViewId, BottomPanelView, BottomPanelSeverity, editorTabOpenTitle, ISideBarContext, ISideBarNode, retitleEditorTabs, SideBarOpen, WorkbenchViewsModel } from '../common/workbenchViews.js';
import { DeployTemplateFileStore } from '../common/deployTemplateFileStore.js';
import { IClipboardService } from '../../../../platform/clipboard/common/clipboardService.js';
import { GitHubActionsScaffoldService } from '../common/githubActionsScaffold.js';
import { GitHubActionsTemplateOrigin, GitHubActionsTemplateValidationError, GITHUB_ACTIONS_TEMPLATE_ID, IGitHubActionsTemplateRegistry } from '../common/githubActionsTemplate.js';
import { createGitHubActionsTemplateFileStore, GitHubActionsTemplateService } from '../common/githubActionsTemplateService.js';
import { findGitHubActionsTemplateTabEntry, gitHubActionsTemplateTabUuid, GitHubActionsScaffoldSurfaceModel, listGitHubActionsTemplates, NEW_GITHUB_ACTIONS_TEMPLATE_TAB } from '../common/githubActionsTemplateUi.js';
import { resolveDisplayTimeZone, TIMESTAMP_TIME_ZONE_SETTING } from '../common/timestampTimeZone.js';
import { PrimitiveAppEditorInput } from './primitiveAppEditorEditorInput.js';

export class PrimitiveAppEditorService extends Disposable implements IPrimitiveAppEditorService {

	declare readonly _serviceBrand: undefined;

	readonly session: ProjectOpenSession;
	readonly views = new WorkbenchViewsModel();
	readonly output = new BottomPanelOutput();
	readonly executorCatalog: IFunctionExecutorCatalog = createFunctionPrimitiveExecutorCatalog();

	private readonly _onDidChangeProject = this._register(new Emitter<void>());
	readonly onDidChangeProject: Event<void> = this._onDidChangeProject.event;

	private readonly _onDidChangeAuthoringData = this._register(new Emitter<void>());
	readonly onDidChangeAuthoringData: Event<void> = this._onDidChangeAuthoringData.event;

	private readonly _onDidChangeBuildConfiguration = this._register(new Emitter<void>());
	readonly onDidChangeBuildConfiguration: Event<void> = this._onDidChangeBuildConfiguration.event;

	private readonly _onDidChangeTimeZone = this._register(new Emitter<void>());
	readonly onDidChangeTimeZone: Event<void> = this._onDidChangeTimeZone.event;

	get timeZone(): string {
		return resolveDisplayTimeZone(this.configurationService.getValue(TIMESTAMP_TIME_ZONE_SETTING));
	}

	/** The Editor-wide Deploy Template Registry: user Templates live in the Editor's global storage, not in the Project. */
	readonly deployTemplates: DeployTemplateService;
	private readonly _onDidChangeDeployTemplates = this._register(new Emitter<void>());
	readonly onDidChangeDeployTemplates: Event<void> = this._onDidChangeDeployTemplates.event;
	/** The Editor-wide GitHub Actions Template Registry: user Templates live in the Editor's global storage, not in the Project. */
	readonly githubActionsTemplates: GitHubActionsTemplateService;
	private readonly _onDidChangeGitHubActionsTemplates = this._register(new Emitter<void>());
	readonly onDidChangeGitHubActionsTemplates: Event<void> = this._onDidChangeGitHubActionsTemplates.event;
	/** The Scaffold Service of the open Project (Selection in memory; the Working Directory follows the Ready Project). */
	private readonly githubActionsScaffoldService: GitHubActionsScaffoldService;
	readonly githubActionsScaffold: GitHubActionsScaffoldSurfaceModel;
	/**
	 * The Build Configuration of the open Project (App Editer 31 Build Configuration Persistence), persisted to
	 * `build.configuration.json`; its `deploy` extension is the Deploy Selection (Deploy Configuration 3.3).
	 */
	readonly buildConfiguration: BuildConfigurationStore;
	/** Watches `build.configuration.json` (correlated) and functions/ / scripts/ / config/ of the Ready Project. */
	private readonly buildConfigurationWatcher = this._register(new MutableDisposable<DisposableStore>());
	/** Names of the Build Log failures: the Authoring Data of the open Project as last read for the Build. */
	private buildLogTargets: IDiagnosticTargetSource | undefined;
	private functionBindings: readonly IFunctionBindingEntry[] = [];
	private readonly runtimeOutputs = new Set<RuntimeOutputProducer>();
	/** Status Bar projections (workbench.status-bar-runtime-build): Runtime / Build results only, never their Authority. */
	readonly runtimeStatus = this._register(new RuntimeStatusProjection());
	readonly buildStatus = this._register(new BuildStatusProjection());
	readonly schemaReleaseDecisions = new SchemaReleaseDecisionDraft();
	private generation = 0;
	/** Watches `functions/` of the Ready Project: a Declaration change re-runs the Function Scan (30). */
	private readonly functionWatcher = this._register(new MutableDisposable<DisposableStore>());
	private readonly assetWatcher = this._register(new MutableDisposable<DisposableStore>());
	/** App Explorer Program listing of the Ready Project (functions/ / scripts/), refreshed on file create / delete / rename. */
	private readonly programs = this._register(new MutableDisposable<WorkingDirectoryPrograms>());

	constructor(
		@IFileService private readonly fileService: IFileService,
		@IUserDataProfilesService userDataProfilesService: IUserDataProfilesService,
		@IDialogService private readonly dialogService: IDialogService,
		@IQuickInputService private readonly quickInputService: IQuickInputService,
		@IProjectSqliteDatabaseFactoryService databaseFactory: IProjectSqliteDatabaseFactoryService,
		@IEditorService private readonly editorService: IEditorService,
		@IViewsService private readonly viewsService: IViewsService,
		@IEditorGroupsService private readonly editorGroupsService: IEditorGroupsService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IClipboardService private readonly clipboardService: IClipboardService,
	) {
		super();
		this._register(configurationService.onDidChangeConfiguration(event => {
			if (event.affectsConfiguration(TIMESTAMP_TIME_ZONE_SETTING)) {
				this._onDidChangeTimeZone.fire();
			}
		}));
		this.buildConfiguration = this._register(new BuildConfigurationStore((text, severity) => this.appendBuildLog(text, severity === 'error' ? BottomPanelSeverity.Error : BottomPanelSeverity.Info)));
		this._register(this.buildConfiguration.onDidChange(() => this._onDidChangeBuildConfiguration.fire()));
		const store = new DeployTemplateFileStore(fileService, joinPath(userDataProfilesService.defaultProfile.globalStorageHome, 'primitive-app-editor', 'deploy-templates'));
		this.deployTemplates = new DeployTemplateService(store, id => this.buildConfiguration.isReferenced(id));
		this._register({ dispose: this.deployTemplates.onDidChange(() => { this.retitleProjectEditors(); this._onDidChangeDeployTemplates.fire(); this._onDidChangeProject.fire(); }) });
		this.deployTemplates.load().catch(error => this.output.append(BottomPanelView.Diagnostics, error instanceof Error ? error.message : String(error), BottomPanelSeverity.Error));
		this.githubActionsTemplates = new GitHubActionsTemplateService(createGitHubActionsTemplateFileStore(fileService, userDataProfilesService.defaultProfile.globalStorageHome));
		this._register({ dispose: this.githubActionsTemplates.onDidChange(() => { this.retitleProjectEditors(); this._onDidChangeGitHubActionsTemplates.fire(); this._onDidChangeProject.fire(); }) });
		this.githubActionsTemplates.load().catch(error => this.output.append(BottomPanelView.Diagnostics, error instanceof Error ? error.message : String(error), BottomPanelSeverity.Error));
		this.githubActionsScaffoldService = new GitHubActionsScaffoldService(fileService, () => this.githubActionsTemplates.registry);
		this.githubActionsScaffold = new GitHubActionsScaffoldSurfaceModel(this.githubActionsScaffoldService, () => this.githubActionsTemplates.registry, () => this.readyRoot());
		this.session = new ProjectOpenSession(fileService, databaseFactory, editorDdlResources, this.executorCatalog);
		this._register(this.session.onDidChangeState(state => this.onDidChangeState(state)));
		this._register({ dispose: () => { void this.session.close(); } });
		this._register({ dispose: () => this.disconnectRuntimeOutputs() });
	}

	connectRuntimeOutput(loop: RuntimeLoop, tables: readonly ITableRegistryEntry[], describeDiagnostic?: (text: string) => string): RuntimeOutputProducer {
		// The Runtime Status follows the connected (Debug Viewer owned) loop until its producer is disconnected.
		const detachStatus = this.runtimeStatus.attach(loop);
		const producer: RuntimeOutputProducer = new RuntimeOutputProducer(loop, tables, this.output, () => { this.runtimeOutputs.delete(producer); detachStatus(); }, describeDiagnostic);
		this.runtimeOutputs.add(producer);
		return producer;
	}

	/**
	 * Build Log line of a Build action. A failure keeps its text and adds the display names of the objects its UUIDs
	 * identify (Editor UI 14. Diagnostic Target Display), resolved from the Authoring Data the Build was given.
	 */
	private appendBuildLog(text: string, severity?: BottomPanelSeverity): void {
		const targets = severity === BottomPanelSeverity.Error ? this.buildLogTargets : undefined;
		this.output.append(BottomPanelView.BuildLog, targets ? describeDiagnosticTargets(text, targets) : text, severity);
	}

	/** The previous Project's Runtime Loops never write to the Bottom Panel again. */
	private disconnectRuntimeOutputs(): void {
		for (const producer of [...this.runtimeOutputs]) {
			producer.dispose();
		}
	}

	private onDidChangeState(state: IProjectOpenSessionState): void {
		const generation = ++this.generation;
		// Project switch / Close: drop the previous Project's Selection and Editor Area tabs (no stale state is shown).
		const ready = state.state === ProjectOpenState.Ready;
		if (this.buildConfiguration.applyProjectState(this.views, ready, state.root?.toString(), ready && state.root ? this.buildConfigurationFile(state.root) : undefined)) {
			this.closeProjectEditors();
		}
		// Project switch / Close drops the Scaffold Selection (GitHub Actions Template 6.1); only a Ready Project can Scaffold.
		this.githubActionsScaffoldService.setProject(ready ? state.root : undefined);
		this.disconnectRuntimeOutputs();
		this.runtimeStatus.reset();
		this.buildStatus.reset();
		this.schemaReleaseDecisions.reset();
		this.output.clear();
		this.buildLogTargets = undefined;
		this.functionBindings = [];
		this.functionWatcher.clear();
		this.assetWatcher.clear();
		this.buildConfigurationWatcher.clear();
		this.programs.clear();
		switch (state.state) {
			case ProjectOpenState.Opening:
				this.output.append(BottomPanelView.Console, localize('primitiveAppEditor.console.opening', "Opening project: {0}", state.root ? basename(state.root) : ''));
				break;
			case ProjectOpenState.Ready:
				this.output.append(BottomPanelView.Console, localize('primitiveAppEditor.console.ready', "Project ready: {0}", state.root ? basename(state.root) : ''));
				this.reportFunctionScan(state.functionScan);
				this.watchFunctionDeclarations(state, generation);
				this.watchAssets(state, generation);
				this.watchPrograms(state, generation);
				this.watchBuildConfiguration(state, generation);
				void this.loadFunctionBindings(generation);
				break;
			case ProjectOpenState.Incomplete:
				this.output.append(BottomPanelView.Diagnostics, localize('primitiveAppEditor.diagnostics.incomplete', "Project open is incomplete: required open steps are missing."), BottomPanelSeverity.Warning);
				break;
			case ProjectOpenState.Failed:
				this.output.append(BottomPanelView.Diagnostics, state.error?.message ?? localize('primitiveAppEditor.diagnostics.failed', "Project failed to open."), BottomPanelSeverity.Error);
				break;
		}
		this._onDidChangeProject.fire();
	}

	/** Function Scan result in the Build Log: rejected and newly created empty Declarations (per Declaration) and the registration summary. */
	private reportFunctionScan(scan: IFunctionScanResult | undefined): void {
		if (!scan) {
			return;
		}
		for (const diagnostic of scan.diagnostics) {
			this.output.append(BottomPanelView.BuildLog, localize('primitiveAppEditor.functionScan.rejected', "Function Declaration rejected: {0}", diagnostic.message), BottomPanelSeverity.Warning);
		}
		for (const notice of scan.notices) {
			this.output.append(BottomPanelView.BuildLog, localize('primitiveAppEditor.functionScan.empty', "Function Declaration is empty and not registered yet: {0}", notice.source), BottomPanelSeverity.Info);
		}
		const registration = scan.registration;
		if (registration && (registration.registered.length || registration.updated.length)) {
			this.output.append(BottomPanelView.BuildLog, localize('primitiveAppEditor.functionScan.registered', "Function Scan: {0} function(s) registered, {1} updated.", registration.registered.length, registration.updated.length));
		}
	}

	/**
	 * Declaration change detection: a change under `functions/` re-runs the Function Scan (debounced). The scan only
	 * registers `*.function.json` Declarations; any other Program change just refreshes Program Discovery.
	 */
	private watchFunctionDeclarations(state: IProjectOpenSessionState, generation: number): void {
		const functions = state.result?.paths.functions;
		if (!functions) {
			return;
		}
		const store = new DisposableStore();
		const scheduler = store.add(new RunOnceScheduler(() => { void this.rescanFunctions(generation); }, 300));
		store.add(this.fileService.watch(functions, { recursive: true, excludes: [] }));
		store.add(this.fileService.onDidFilesChange(event => {
			if (event.affects(functions)) {
				scheduler.schedule();
			}
		}));
		this.functionWatcher.value = store;
	}

	/**
	 * Asset change detection (29. Asset Registry Persistence): a change under `assets/` re-runs the Asset Scan
	 * (debounced); the discovered Assets are registered in asset_registry and a removed file stays stored as Missing.
	 */
	private watchAssets(state: IProjectOpenSessionState, generation: number): void {
		const assets = state.result?.paths.assets;
		if (!assets) {
			return;
		}
		const store = new DisposableStore();
		const scheduler = store.add(new RunOnceScheduler(() => { void this.rescanAssets(generation); }, 300));
		store.add(this.fileService.watch(assets, { recursive: true, excludes: [] }));
		store.add(this.fileService.onDidFilesChange(event => {
			if (event.affects(assets)) {
				scheduler.schedule();
			}
		}));
		this.assetWatcher.value = store;
	}

	private async rescanAssets(generation: number): Promise<void> {
		try {
			const assets = await this.session.rescanAssets();
			if (!assets || generation !== this.generation) {
				return;
			}
			this._onDidChangeProject.fire();
			this._onDidChangeAuthoringData.fire();
		} catch (error) {
			if (generation === this.generation) {
				this.output.append(BottomPanelView.Diagnostics, error instanceof Error ? error.message : String(error), BottomPanelSeverity.Error);
			}
		}
	}

	/** App Explorer (39. Side Bar): lists functions/ and scripts/ and follows their file create / delete / rename. */
	private watchPrograms(state: IProjectOpenSessionState, generation: number): void {
		const paths = state.result?.paths;
		if (!paths) {
			return;
		}
		const programs = new WorkingDirectoryPrograms(this.fileService, { functions: paths.functions, scripts: paths.scripts }, { functions: state.functionScan?.programs });
		programs.onDidChange(() => {
			if (generation === this.generation) {
				this._onDidChangeProject.fire();
			}
		});
		programs.onDidFail(error => {
			if (generation === this.generation) {
				this.output.append(BottomPanelView.Diagnostics, error.message, BottomPanelSeverity.Error);
			}
		});
		this.programs.value = programs;
		void programs.refresh();
	}

	/** `<Project>/build.configuration.json` through IFileService: missing -> `undefined`; written to a temporary file then renamed. */
	private buildConfigurationFile(root: URI): IBuildConfigurationFileAccess {
		const resource = joinPath(root, BUILD_CONFIGURATION_FILE);
		const temporary = joinPath(root, `.${BUILD_CONFIGURATION_FILE}.tmp`);
		return {
			path: BUILD_CONFIGURATION_FILE,
			read: async () => {
				try {
					return (await this.fileService.readFile(resource)).value.toString();
				} catch (error) {
					if (toFileOperationResult(error as Error) === FileOperationResult.FILE_NOT_FOUND) {
						return undefined;
					}
					throw error;
				}
			},
			write: async content => {
				await this.fileService.writeFile(temporary, VSBuffer.fromString(content));
				await this.fileService.move(temporary, resource, true);
			},
		};
	}

	/**
	 * Project Open: loads `build.configuration.json` and Reconciles it with the Authoring Data. Afterwards an external
	 * change of the file (correlated watcher) reloads it, and an Authoring Data / Working Directory change (functions/ /
	 * scripts/ / config/ file create / delete, Registry / Raw Data Mutation) recomputes or Reconciles it.
	 */
	private watchBuildConfiguration(state: IProjectOpenSessionState, generation: number): void {
		const paths = state.result?.paths;
		if (!paths) {
			return;
		}
		const store = new DisposableStore();
		const resource = joinPath(paths.root, BUILD_CONFIGURATION_FILE);
		const reload = store.add(new RunOnceScheduler(() => { void this.buildConfiguration.fileChanged(); }, 100));
		const resync = store.add(new RunOnceScheduler(() => { void this.syncBuildConfiguration(generation); }, 300));
		const watcher = store.add(this.fileService.createWatcher(paths.root, { recursive: false, excludes: [] }));
		store.add(watcher.onDidChange(event => {
			if (event.contains(resource)) {
				reload.schedule();
			}
		}));
		store.add(this.fileService.watch(paths.config, { recursive: true, excludes: [] }));
		store.add(this.fileService.watch(paths.scripts, { recursive: true, excludes: [] }));
		// An edit of the Application Dependency Declaration / Library Lock changes the Build Validation result, not the selection inventory.
		const validated = [APPLICATION_DEPENDENCIES_FILE, LIBRARY_LOCK_FILE].map(path => joinPath(paths.root, path));
		const revalidate = store.add(new RunOnceScheduler(() => { if (generation === this.generation) { this._onDidChangeBuildConfiguration.fire(); } }, 300));
		store.add(this.fileService.onDidFilesChange(event => {
			if (event.affects(paths.functions) || event.affects(paths.scripts) || event.affects(paths.config)) {
				resync.schedule();
			}
			if (validated.some(resource => event.contains(resource))) {
				revalidate.schedule();
			}
		}));
		store.add(this.onDidChangeAuthoringData(() => resync.schedule()));
		this.buildConfigurationWatcher.value = store;
		void this.syncBuildConfiguration(generation);
	}

	private async syncBuildConfiguration(generation: number): Promise<void> {
		try {
			const authoring = await this.loadBuildAuthoringData();
			if (generation === this.generation) {
				await this.buildConfiguration.sync(buildConfigurationInventory(authoring));
			}
		} catch (error) {
			if (generation === this.generation) {
				this.output.append(BottomPanelView.Diagnostics, error instanceof Error ? error.message : String(error), BottomPanelSeverity.Error);
			}
		}
	}

	async loadBuildConfiguration(authoring: IBuildAuthoringData): Promise<BuildConfigurationStore> {
		await this.buildConfiguration.sync(buildConfigurationInventory(authoring));
		return this.buildConfiguration;
	}

	private async rescanFunctions(generation: number): Promise<void> {
		try {
			const scan = await this.session.rescanFunctions();
			if (!scan || generation !== this.generation) {
				return;
			}
			this.reportFunctionScan(scan);
			this.retitleProjectEditors();
			this._onDidChangeProject.fire();
			if (scan.registration && (scan.registration.registered.length || scan.registration.updated.length)) {
				this._onDidChangeAuthoringData.fire();
			}
		} catch (error) {
			if (generation === this.generation) {
				this.output.append(BottomPanelView.Diagnostics, error instanceof Error ? error.message : String(error), BottomPanelSeverity.Error);
			}
		}
	}

	/** Closes every open Editor Area tab of the App Editor; they hold the previous Project's content. */
	private closeProjectEditors(): void {
		for (const group of this.editorGroupsService.groups) {
			const editors = group.editors.filter(editor => editor instanceof PrimitiveAppEditorInput);
			if (editors.length > 0) {
				void group.closeEditors(editors, { preserveFocus: true });
			}
		}
	}

	/**
	 * Open Editor Area tabs show their Target's current name / label (App Editer 39 Views State Consistency): after a
	 * name / label Save (or any Registry reload) every open tab is retitled from the reloaded snapshot. A tab is
	 * matched by its Target Identity (UUID), never by its title; tab identity and reuse are unchanged.
	 */
	private retitleProjectEditors(): void {
		const editors = this.editorGroupsService.groups.flatMap(group => group.editors.filter((editor): editor is PrimitiveAppEditorInput => editor instanceof PrimitiveAppEditorInput));
		retitleEditorTabs(this.getSideBarContext(), editors);
	}

	notifyAuthoringDataChanged(): void {
		if (this.session.state.state !== ProjectOpenState.Ready) {
			return;
		}
		void this.loadFunctionBindings(this.generation);
		void this.reloadRegistry(this.generation);
		this._onDidChangeAuthoringData.fire();
	}

	/** The Side Bar lists the Registry snapshot: re-read it after an Editor Registry Mutation. */
	private async reloadRegistry(generation: number): Promise<void> {
		try {
			await this.session.reloadRegistry();
			if (generation === this.generation) {
				this.retitleProjectEditors();
				this._onDidChangeProject.fire();
			}
		} catch (error) {
			if (generation === this.generation) {
				this.output.append(BottomPanelView.Diagnostics, error instanceof Error ? error.message : String(error), BottomPanelSeverity.Error);
			}
		}
	}

	private async loadFunctionBindings(generation: number): Promise<void> {
		const database = this.session.database;
		if (!database) {
			return;
		}
		try {
			const bindings = await database.transaction(statements => readFunctionBindings(statements));
			if (generation === this.generation) {
				this.functionBindings = bindings;
				this._onDidChangeProject.fire();
			}
		} catch (error) {
			if (generation === this.generation) {
				this.output.append(BottomPanelView.Diagnostics, error instanceof Error ? error.message : String(error), BottomPanelSeverity.Error);
			}
		}
	}

	getSideBarContext(): ISideBarContext {
		const state = this.session.state;
		const ready = state.state === ProjectOpenState.Ready;
		return {
			registry: ready ? state.registry : undefined,
			functionBindings: ready ? this.functionBindings : [],
			assets: ready ? state.assets ?? [] : [],
			programs: ready ? this.programs.value?.listing.functions ?? state.functionScan?.programs ?? [] : [],
			scripts: ready ? this.programs.value?.listing.scripts ?? [] : [],
			rootName: state.root ? basename(state.root) : '',
			deployTemplates: ready ? listDeployTemplates(this.deployTemplates.registry) : [],
			githubActionsTemplates: ready ? listGitHubActionsTemplates(this.githubActionsTemplates.registry) : [],
		};
	}

	/** The Working Directory of the Ready Project; `undefined` otherwise. */
	private readyRoot(): URI | undefined {
		const state = this.session.state;
		return state.state === ProjectOpenState.Ready ? state.root : undefined;
	}

	getGitHubActionsTemplateRegistry(): IGitHubActionsTemplateRegistry {
		return this.githubActionsTemplates.registry;
	}

	/** Template Validation / Mutation failures: Key Path and reason in the Bottom Panel Diagnostics. */
	private reportGitHubActionsTemplateError(error: unknown): void {
		const text = error instanceof GitHubActionsTemplateValidationError
			? localize('primitiveAppEditor.githubActionsTemplate.validation', "GitHub Actions Template Validation: {0}: {1}", error.path, error.reason)
			: error instanceof Error ? error.message : String(error);
		this.output.append(BottomPanelView.Diagnostics, text, BottomPanelSeverity.Error);
	}

	async saveGitHubActionsTemplate(tabUuid: string, body: unknown): Promise<void> {
		try {
			if (tabUuid === NEW_GITHUB_ACTIONS_TEMPLATE_TAB) {
				const created = await this.githubActionsTemplates.create(body);
				this.output.append(BottomPanelView.Diagnostics, localize('primitiveAppEditor.githubActionsTemplate.created', "GitHub Actions Template '{0}' was registered.", created.id));
				await this.open({ kind: 'tab', target: DataEditorTarget.GitHubActionsTemplateEditor, uuid: gitHubActionsTemplateTabUuid(GitHubActionsTemplateOrigin.User, created.id) }, created.label);
				return;
			}
			const target = findGitHubActionsTemplateTabEntry(this.githubActionsTemplates.registry, tabUuid);
			if (!target) {
				throw new GitHubActionsTemplateValidationError('github_actions_template.id', localize('primitiveAppEditor.githubActionsTemplate.unresolvedTab', "Template unresolved: it is not in the Editor GitHub Actions Template Registry."));
			}
			const updated = await this.githubActionsTemplates.update(target.id, body);
			this.output.append(BottomPanelView.Diagnostics, localize('primitiveAppEditor.githubActionsTemplate.saved', "GitHub Actions Template '{0}' was saved. Already scaffolded Workflow files are not affected.", updated.id));
		} catch (error) {
			this.reportGitHubActionsTemplateError(error);
			throw error;
		}
	}

	async duplicateGitHubActionsTemplate(templateId: string): Promise<boolean> {
		const newId = await this.quickInputService.input({
			title: localize('primitiveAppEditor.githubActionsTemplate.duplicateTitle', "Duplicate GitHub Actions Template"),
			prompt: localize('primitiveAppEditor.githubActionsTemplate.duplicatePrompt', "Enter the id of the new Template (a-z, 0-9, '-')."),
			value: `${templateId}-copy`.slice(0, 63),
			validateInput: async value => {
				if (!GITHUB_ACTIONS_TEMPLATE_ID.test(value)) {
					return localize('primitiveAppEditor.githubActionsTemplate.invalidId', "The id must match {0}.", GITHUB_ACTIONS_TEMPLATE_ID.source);
				}
				return this.githubActionsTemplates.registry.entries.some(entry => entry.id === value) ? localize('primitiveAppEditor.githubActionsTemplate.takenId', "The id is already registered (built-in ids are reserved).") : undefined;
			},
		});
		if (newId === undefined) {
			return false;
		}
		try {
			const duplicated = await this.githubActionsTemplates.duplicate(templateId, newId);
			this.output.append(BottomPanelView.Diagnostics, localize('primitiveAppEditor.githubActionsTemplate.duplicated', "GitHub Actions Template '{0}' was created from '{1}'.", duplicated.id, templateId));
			await this.open({ kind: 'tab', target: DataEditorTarget.GitHubActionsTemplateEditor, uuid: gitHubActionsTemplateTabUuid(GitHubActionsTemplateOrigin.User, duplicated.id) }, duplicated.label);
			return true;
		} catch (error) {
			this.reportGitHubActionsTemplateError(error);
			throw error;
		}
	}

	async deleteGitHubActionsTemplate(templateId: string): Promise<boolean> {
		const result = await this.dialogService.confirm({
			message: localize('primitiveAppEditor.githubActionsTemplate.deleteMessage', "Delete the GitHub Actions Template '{0}'?", templateId),
			detail: localize('primitiveAppEditor.githubActionsTemplate.deleteDetail', "Already scaffolded Workflow files are not affected."),
			primaryButton: localize('primitiveAppEditor.githubActionsTemplate.delete', "Delete"),
			type: 'warning',
		});
		if (!result.confirmed) {
			return false;
		}
		try {
			await this.githubActionsTemplates.delete(templateId);
			this.output.append(BottomPanelView.Diagnostics, localize('primitiveAppEditor.githubActionsTemplate.deleted', "GitHub Actions Template '{0}' was deleted.", templateId));
			return true;
		} catch (error) {
			this.reportGitHubActionsTemplateError(error);
			throw error;
		}
	}

	async scaffoldGitHubActionsWorkflow(): Promise<boolean> {
		const { result, log } = await this.githubActionsScaffold.scaffold();
		for (const line of log) {
			this.output.append(BottomPanelView.BuildLog, line, result.success ? BottomPanelSeverity.Info : BottomPanelSeverity.Error);
		}
		if (!result.success) {
			for (const diagnostic of result.diagnostics) {
				this.output.append(BottomPanelView.Diagnostics, localize('primitiveAppEditor.githubActionsScaffold.diagnostic', "GitHub Actions Scaffold: {0}: {1}", diagnostic.path, diagnostic.reason), BottomPanelSeverity.Error);
			}
		}
		return result.success;
	}

	async openGeneratedWorkflow(resource: URI): Promise<void> {
		await this.editorService.openEditor({ resource });
	}

	async copyToClipboard(text: string): Promise<void> {
		await this.clipboardService.writeText(text);
	}

	getDeployTemplateRegistry(): IDeployTemplateRegistry {
		return this.deployTemplates.registry;
	}

	setBuildDeploySelection(templateId: string | undefined, host: DeployHost = this.buildConfiguration.host): Promise<boolean> {
		return this.buildConfiguration.change({ kind: 'deploy', deploy: templateId === undefined ? undefined : { template_id: templateId, host } }, host);
	}

	getBuildDeploySelection(): string | undefined {
		return this.buildConfiguration.deploySelection.templateId;
	}

	isBuildDeploySelectionReferenced(templateId: string): boolean {
		return this.buildConfiguration.isReferenced(templateId);
	}

	getBuildDeploySelectionState(): IDeploySelection {
		return this.buildConfiguration.deploySelection;
	}

	private reportDeployTemplateError(error: unknown): void {
		this.output.append(BottomPanelView.Diagnostics, error instanceof Error ? error.message : String(error), BottomPanelSeverity.Error);
	}

	async saveDeployTemplate(tabUuid: string, body: unknown): Promise<void> {
		try {
			if (tabUuid === NEW_DEPLOY_TEMPLATE_TAB) {
				const created = await this.deployTemplates.create(body);
				this.output.append(BottomPanelView.Diagnostics, localize('primitiveAppEditor.deployTemplate.created', "Deploy Template '{0}' was registered.", created.id));
				await this.open({ kind: 'tab', target: DataEditorTarget.DeployTemplateEditor, uuid: deployTemplateTabUuid(DeployTemplateOrigin.User, created.id) }, created.label);
				return;
			}
			const target = findDeployTemplateTabEntry(this.deployTemplates.registry, tabUuid);
			if (!target) {
				throw new DeployValidationError('deploy_template.id', localize('primitiveAppEditor.deployTemplate.unresolvedTab', "Template unresolved: it is not in the Editor Template Registry."));
			}
			const updated = await this.deployTemplates.update(target.id, body);
			this.output.append(BottomPanelView.Diagnostics, localize('primitiveAppEditor.deployTemplate.saved', "Deploy Template '{0}' was saved. A Selection that references it is not changed; already scaffolded files are not affected.", updated.id));
		} catch (error) {
			this.reportDeployTemplateError(error);
			throw error;
		}
	}

	async duplicateDeployTemplate(templateId: string): Promise<boolean> {
		const newId = await this.quickInputService.input({
			title: localize('primitiveAppEditor.deployTemplate.duplicateTitle', "Duplicate Deploy Template"),
			prompt: localize('primitiveAppEditor.deployTemplate.duplicatePrompt', "Enter the id of the new Template (a-z, 0-9, '-')."),
			value: `${templateId}-copy`.slice(0, 63),
			validateInput: async value => {
				if (!/^[a-z][a-z0-9-]{0,62}$/.test(value)) {
					return localize('primitiveAppEditor.deployTemplate.invalidId', "The id must match ^[a-z][a-z0-9-]{0,62}$.");
				}
				return this.deployTemplates.registry.entries.some(entry => entry.id === value) ? localize('primitiveAppEditor.deployTemplate.takenId', "The id is already registered (built-in ids are reserved).") : undefined;
			},
		});
		if (newId === undefined) {
			return false;
		}
		try {
			const duplicated = await this.deployTemplates.duplicate(templateId, newId);
			this.output.append(BottomPanelView.Diagnostics, localize('primitiveAppEditor.deployTemplate.duplicated', "Deploy Template '{0}' was created from '{1}'.", duplicated.id, templateId));
			await this.open({ kind: 'tab', target: DataEditorTarget.DeployTemplateEditor, uuid: deployTemplateTabUuid(DeployTemplateOrigin.User, duplicated.id) }, duplicated.label);
			return true;
		} catch (error) {
			this.reportDeployTemplateError(error);
			throw error;
		}
	}

	async deleteDeployTemplate(templateId: string): Promise<boolean> {
		const referenced = this.buildConfiguration.isReferenced(templateId);
		const result = await this.dialogService.confirm({
			message: localize('primitiveAppEditor.deployTemplate.deleteMessage', "Delete the Deploy Template '{0}'?", templateId),
			detail: referenced
				? localize('primitiveAppEditor.deployTemplate.deleteReferenced', "The Build / Export Selection references this Template. It is not rewritten; it becomes 'Template unresolved' and cannot be scaffolded until another Template is selected. Already scaffolded files are not affected.")
				: localize('primitiveAppEditor.deployTemplate.deleteDetail', "Already scaffolded files are not affected."),
			primaryButton: localize('primitiveAppEditor.deployTemplate.delete', "Delete"),
			type: 'warning',
		});
		if (!result.confirmed) {
			return false;
		}
		try {
			await this.deployTemplates.delete(templateId, { confirmed: true });
			this.output.append(BottomPanelView.Diagnostics, localize('primitiveAppEditor.deployTemplate.deleted', "Deploy Template '{0}' was deleted.", templateId));
			return true;
		} catch (error) {
			this.reportDeployTemplateError(error);
			throw error;
		}
	}

	async confirmDeleteRawDataRow(tableLabel: string, rowLabel: string): Promise<boolean> {
		const result = await this.dialogService.confirm({
			message: localize('primitiveAppEditor.dataGrid.deleteRowMessage', "Delete the row '{0}' of '{1}'?", rowLabel, tableLabel),
			detail: localize('primitiveAppEditor.dataGrid.deleteRowDetail', "The Raw Data row is deleted from the project. The table definition is not changed."),
			primaryButton: localize('primitiveAppEditor.dataGrid.deleteRow', "Delete"),
			type: 'warning',
		});
		return result.confirmed;
	}

	async createRegistryDefinition(kind: RegistryDefinitionKind): Promise<string | undefined> {
		const services = this.getResolverServices();
		if (!services) {
			throw new Error(localize('primitiveAppEditor.noProject', "No project is open."));
		}
		try {
			const context = await this.loadResolveContext();
			let options: { executor?: string; mainTable?: string } = {};
			if (kind === RegistryDefinitionKind.Renderer) {
				const executor = await this.pickRegistryEditorChoice(localize('primitiveAppEditor.registry.newRendererTitle', "New Renderer: select the Primitive Renderer Catalog executor"), rendererCatalogChoices().map(definition => ({ label: rendererExecutorLabel(definition), value: definition.executor })));
				if (executor === undefined) {
					return undefined;
				}
				options = { executor };
			} else if (kind === RegistryDefinitionKind.Relation) {
				const tables = [...context.tables].sort(compareTableRegistryOrder);
				if (tables.length === 0) {
					throw new Error(localize('primitiveAppEditor.registry.relationNeedsTable', "A Relation needs a main table: create a Table first."));
				}
				const mainTable = await this.pickRegistryEditorChoice(localize('primitiveAppEditor.registry.newRelationTitle', "New Relation: select the main table"), tables.map(table => ({ label: getRegistryDisplayText(table), description: table.name, value: table.uuid })));
				if (mainTable === undefined) {
					return undefined;
				}
				options = { mainTable };
			}
			const uuid = await new RegistryEditorModel(new Resolver(services), context, () => this.loadResolveContext()).create(kind, options);
			this.output.append(BottomPanelView.Diagnostics, localize('primitiveAppEditor.registry.created', "{0} definition was created.", registryDefinitionKindLabel(kind)));
			this.notifyAuthoringDataChanged();
			// Selection + Registry Editor tab of the new definition (its name / label are edited in the Inspector).
			this.views.selection.select(Object.freeze({ uuid }));
			const created = await this.loadResolveContext();
			// A Relation is shown by its own name / label like every definition (App Editer 10 Human Identity).
			const entry = [...created.tables, ...created.enumEntries, ...created.renderers, ...created.relations].find(candidate => candidate.uuid === uuid);
			await this.open({ kind: 'tab', target: DataEditorTarget.RegistryEditor, uuid }, entry ? getRegistryDisplayText(entry) : registryDefinitionKindLabel(kind));
			return uuid;
		} catch (error) {
			this.output.append(BottomPanelView.Diagnostics, error instanceof Error ? error.message : String(error), BottomPanelSeverity.Error);
			throw error;
		}
	}

	async importRegistryJson(resource: URI): Promise<RegistryJsonImportOutcome | undefined> {
		const services = this.getResolverServices();
		const root = this.session.state.root;
		if (!services || !root) {
			return undefined;
		}
		const outcome = await runRegistryJsonImport(resource, {
			root,
			registry: services.registry,
			readFile: async file => (await this.fileService.readFile(file)).value.buffer,
			confirm: async (relativePath, counts) => (await this.dialogService.confirm({
				message: localize('primitiveAppEditor.registryImport.confirmMessage', "Import {0} into the Registry?", relativePath),
				detail: localize('primitiveAppEditor.registryImport.confirmDetail', "Tables: {0}, Enums: {1}, Relations: {2}. The definitions are added to the Registry in one transaction; the file is not referenced afterwards.", counts.tables, counts.enums, counts.relations),
				primaryButton: localize('primitiveAppEditor.registryImport.confirm', "Import"),
			})).confirmed,
		});
		if (outcome.kind === RegistryJsonImportOutcomeKind.Imported) {
			this.output.append(BottomPanelView.Diagnostics, registryJsonImportSuccessText(outcome.relativePath, outcome.result));
			this.notifyAuthoringDataChanged();
			const [first] = outcome.result.tables;
			if (first) {
				this.views.selection.select(Object.freeze({ uuid: first.uuid }));
			}
		} else if (outcome.kind === RegistryJsonImportOutcomeKind.Rejected) {
			for (const reason of outcome.reasons) {
				this.output.append(BottomPanelView.Diagnostics, registryJsonImportReasonText(reason), BottomPanelSeverity.Error);
			}
		}
		return outcome;
	}

	async pickRegistryEditorChoice(title: string, choices: readonly { readonly label: string; readonly description?: string; readonly value: string }[]): Promise<string | undefined> {
		const picked = await this.quickInputService.pick(choices.map(choice => ({ label: choice.label, ...(choice.description === undefined ? {} : { description: choice.description }), value: choice.value })), { title, placeHolder: title });
		return picked?.value;
	}

	async confirmDeleteRegistryDefinition(kindLabel: string, label: string): Promise<boolean> {
		const result = await this.dialogService.confirm({
			message: localize('primitiveAppEditor.registry.deleteMessage', "Delete the {0} '{1}'?", kindLabel, label),
			detail: localize('primitiveAppEditor.registry.deleteDetail', "The Registry definition is deleted from the project. A Table's physical table and Raw Data are dropped; a definition still referenced is not deleted."),
			primaryButton: localize('primitiveAppEditor.registry.delete', "Delete"),
			type: 'warning',
		});
		return result.confirmed;
	}

	async loadBuildAuthoringData(): Promise<IBuildAuthoringData> {
		const services = this.getResolverServices();
		const root = this.session.state.root;
		if (!services || !root) {
			throw new Error(localize('primitiveAppEditor.noProject', "No project is open."));
		}
		const context = await this.loadResolveContext();
		const dependencies = await services.database.transaction(statements => readFunctionDependencies(statements));
		const rawData: IBuildRawDataTable[] = [];
		for (const table of context.tables) {
			const rows = await services.rawData.select(table.uuid);
			if (rows.length > 0) {
				rawData.push({ table_uuid: table.uuid, rows: rows.map(row => ({ uuid: row.uuid, values: row.values })) });
			}
		}
		const workingDirectoryPaths: string[] = [];
		for (const directory of ['functions', 'scripts', 'config']) {
			workingDirectoryPaths.push(...await this.listFiles(joinPath(root, directory), directory));
		}
		// Application Dependency Declaration (App Editer 31.): only this path is a declaration; read, never written.
		const applicationDependencyDeclaration = workingDirectoryPaths.includes(APPLICATION_DEPENDENCIES_FILE)
			? await this.readWorkingDirectoryText(joinPath(root, APPLICATION_DEPENDENCIES_FILE))
			: undefined;
		// Library Lock (Library Release 6.2): the Application's choice of versions; read, never written.
		const libraryLock = workingDirectoryPaths.includes(LIBRARY_LOCK_FILE)
			? await this.readWorkingDirectoryText(joinPath(root, LIBRARY_LOCK_FILE))
			: undefined;
		// Asset Resource Validate input (31. Asset Resource Integration): the stored Missing entries and each present
		// Asset's source read once through IFileService (only read, never written).
		const present = new Set(context.assets.map(asset => asset.uuid.toLowerCase()));
		const missingAssets = (await services.database.transaction(statements => readAssetRegistry(statements))).filter(asset => !present.has(asset.uuid.toLowerCase()));
		const assetFiles = await readBuildAssetFiles(this.fileService, root, context.assets);
		// Schema Release Validate input and the Output's Schema History / Migration files (31. PostgreSQL Schema Migration):
		// only read here; recorded by the Build command.
		const schemaReleases = await services.database.transaction(statements => readSchemaReleases(statements));
		const latestSchemaRelease = schemaReleases.at(-1);
		const authoring: IBuildAuthoringData = {
			tables: context.tables,
			enums: context.enumEntries,
			relations: context.relations,
			functions: context.functions,
			bindings: context.functionBindings,
			dependencies,
			renderers: context.renderers,
			rendererBindings: context.rendererBindings,
			assets: context.assets,
			rawData,
			workingDirectoryPaths,
			applicationDependencyDeclaration,
			libraryLock,
			executorCatalog: this.executorCatalog,
			missingAssets,
			assetFiles,
			latestSchemaRelease,
			schemaReleases,
		};
		if (this.session.database === services.database) {
			this.buildLogTargets = buildDiagnosticTargets(authoring);
		}
		return authoring;
	}

	/** A Working Directory text file through IFileService; `undefined` when it does not exist. */
	private async readWorkingDirectoryText(resource: URI): Promise<string | undefined> {
		try {
			return (await this.fileService.readFile(resource)).value.toString();
		} catch (error) {
			if (toFileOperationResult(error as Error) === FileOperationResult.FILE_NOT_FOUND) {
				return undefined;
			}
			throw error;
		}
	}

	async loadAssetPreview(asset: Pick<IAsset, 'kind' | 'source'>): Promise<IAssetPreview> {
		const root = this.session.state.root;
		if (!root) {
			throw new Error(localize('primitiveAppEditor.noProject', "No project is open."));
		}
		return loadAssetPreview(asset, {
			size: async path => {
				try {
					const stat = await this.fileService.stat(joinPath(root, path));
					return stat.isFile ? stat.size : undefined;
				} catch (error) {
					if (toFileOperationResult(error as Error) === FileOperationResult.FILE_NOT_FOUND) {
						return undefined;
					}
					throw error;
				}
			},
			read: async (path, limit) => (await this.fileService.readFile(joinPath(root, path), { length: limit })).value,
		});
	}

	async listOutputFiles(outputPath: string): Promise<readonly string[]> {
		const root = this.session.state.root;
		const path = normalizeWorkingDirectoryPath(outputPath);
		if (!root || path === undefined) {
			return [];
		}
		return this.listFiles(joinPath(root, path), '');
	}

	/** Files under `directory` (recursively), relative paths prefixed by `prefix`; a missing directory has none. */
	private async listFiles(directory: URI, prefix: string): Promise<string[]> {
		let stat;
		try {
			stat = await this.fileService.resolve(directory);
		} catch (error) {
			if (toFileOperationResult(error as Error) === FileOperationResult.FILE_NOT_FOUND) {
				return [];
			}
			throw error;
		}
		const files: string[] = [];
		for (const child of stat.children ?? []) {
			const path = prefix ? `${prefix}/${child.name}` : child.name;
			if (child.isDirectory) {
				files.push(...await this.listFiles(child.resource, path));
			} else if (child.isFile) {
				files.push(path);
			}
		}
		return files.sort();
	}

	async exportBuild(plan: readonly IBuildExportPlanFile[], configuration?: Record<string, unknown>, replan?: (schemaReleases: readonly ISchemaRelease[]) => readonly IBuildExportPlanFile[], notes: readonly string[] = []): Promise<void> {
		const root = this.session.state.root;
		if (!root) {
			throw new Error(localize('primitiveAppEditor.noProject', "No project is open."));
		}
		const database = this.session.database;
		try {
			if (configuration !== undefined) {
				// 31. PostgreSQL Schema Migration: the Build command records the Schema Release before Build.
				const services = this.getResolverServices();
				if (!services) {
					throw new Error(localize('primitiveAppEditor.noProject', "No project is open."));
				}
				const recorded = await recordBuildSchemaRelease(services.registry, createBuildConfiguration(configuration), (text, severity) =>
					this.appendBuildLog(text, severity === 'error' ? BottomPanelSeverity.Error : severity === 'warning' ? BottomPanelSeverity.Warning : BottomPanelSeverity.Info));
				// The Output carries every recorded release (001 Schema History baseline, api/Migrations/): it is planned again from the
				// releases as recorded now, so a release appended by this Build is included.
				if (recorded && replan) {
					plan = replan(await services.database.transaction(statements => readSchemaReleases(statements)));
				}
			}
			await writeBuildExport(plan, {
				exists: path => this.fileService.exists(joinPath(root, path)),
				write: async (path, content) => { await this.fileService.writeFile(joinPath(root, path), VSBuffer.fromString(content)); },
				// Asset Resource Integration: the bytes the Asset Manifest hashed, written unmodified.
				writeBytes: async (path, bytes) => { await this.fileService.writeFile(joinPath(root, path), VSBuffer.wrap(bytes)); },
				// Application Code Integration: the Working Directory source is only read; the build/ copy is replaced.
				copy: async (source, target) => { await this.fileService.copy(joinPath(root, source), joinPath(root, target), true); },
			}, (text, severity) => this.appendBuildLog(text, severity), notes);
		} catch (error) {
			this.reportBuildAction(root, database, status => status.reportFailed(error));
			throw error;
		}
		this.reportBuildAction(root, database, status => status.reportExported());
	}

	async recordSchemaRelease(view: ISchemaPlanView, seededTables: readonly string[], refresh: () => void): Promise<ISchemaReleaseRecordResult | undefined> {
		const services = this.getResolverServices();
		if (!services) {
			throw new Error(localize('primitiveAppEditor.noProject', "No project is open."));
		}
		// The release is recorded in the Project the action ran for; only that still open Project is logged / re-rendered.
		const database = this.session.database;
		return recordSchemaReleaseDecisions(services.registry, this.schemaReleaseDecisions, view, seededTables, {
			isOpen: () => this.session.database === database,
			log: (text, severity) => this.appendBuildLog(text, severity === 'error' ? BottomPanelSeverity.Error : severity === 'warning' ? BottomPanelSeverity.Warning : BottomPanelSeverity.Info),
			changed: recorded => recorded ? this._onDidChangeAuthoringData.fire() : refresh(),
		});
	}

	/** The Build Status records the Action result only while the Project it ran for is still the open one. */
	private reportBuildAction(root: URI, database: unknown, report: (status: BuildStatusProjection) => void): void {
		if (this.session.state.root?.toString() === root.toString() && this.session.database === database) {
			report(this.buildStatus);
		}
	}

	getResolverServices(): IResolverServices | undefined {
		const database = this.session.database;
		if (!database || this.session.state.state !== ProjectOpenState.Ready) {
			return undefined;
		}
		return {
			database,
			registry: new RegistryService(database),
			rawData: new RawDataService(database),
			functionBinding: new FunctionBindingService(database, this.executorCatalog),
			functionDependency: new FunctionDependencyService(database),
			rendererBinding: new RendererBindingService(database),
		};
	}

	async loadResolveContext(): Promise<IDynamicResolveContext> {
		const database = this.session.database;
		if (!database) {
			throw new Error(localize('primitiveAppEditor.noProject', "No project is open."));
		}
		const snapshot = await loadRegistrySnapshot({ database }, this.executorCatalog);
		const functionBindings = await database.transaction(statements => readFunctionBindings(statements));
		const rendererBindings = await database.transaction(statements => readRendererBindings(statements));
		const assets: readonly IAsset[] = this.session.state.assets ?? [];
		return {
			tables: snapshot.tables,
			enums: new EnumRegistryIndex(snapshot.enums),
			enumEntries: snapshot.enums,
			relations: snapshot.relations,
			functions: snapshot.functions,
			renderers: snapshot.renderers,
			assets,
			functionBindings,
			rendererBindings,
		};
	}

	async activate(node: ISideBarNode): Promise<void> {
		const activation = this.views.activate(node);
		await this.present(activation, node.label);
	}

	async open(request: SideBarOpen, label?: string): Promise<void> {
		await this.present(this.views.open(request), label);
	}

	private async present(activation: ReturnType<WorkbenchViewsModel['open']>, label: string | undefined): Promise<void> {
		switch (activation.kind) {
			case 'tab': {
				// The Function Graph, Debug Viewer and Build / Export Configuration are one tab per project: their tab keeps its kind title.
				// Any other tab is titled with its Target's current name / label (the caller's label only when the snapshot does not list it).
				const title = editorTabOpenTitle(this.getSideBarContext(), activation.tab.target, activation.tab.uuid, label);
				const opened = await this.editorService.openEditor(new PrimitiveAppEditorInput(activation.tab.target, activation.tab.uuid, title), { pinned: true });
				// A reused tab keeps its input: retitle it with the current name / label as well.
				if (opened?.input instanceof PrimitiveAppEditorInput) {
					opened.input.setLabel(title);
				}
				break;
			}
			case 'file': {
				const root = this.session.state.root;
				if (root) {
					await this.editorService.openEditor({ resource: joinPath(root, activation.path) });
				}
				break;
			}
			case 'panel':
				await this.viewsService.openView(bottomPanelViewId(activation.view), true);
				break;
		}
	}
}
