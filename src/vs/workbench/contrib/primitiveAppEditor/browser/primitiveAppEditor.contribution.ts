/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Workbench integration (workbench.integration)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (3. Open, 39. Working Directory Integration)
 *  docs/primitive-app-editor/Editor UI.md (3. Workbench Placement: Status Bar = Project / Runtime / Build Status)
 *--------------------------------------------------------------------------------------------*/

import { Disposable, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { localize } from '../../../../nls.js';
import { ConfigurationScope, Extensions as ConfigurationExtensions, IConfigurationRegistry } from '../../../../platform/configuration/common/configurationRegistry.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { IWorkspaceContextService, WorkbenchState } from '../../../../platform/workspace/common/workspace.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { IStatusbarEntry, IStatusbarEntryAccessor, IStatusbarService, StatusbarAlignment } from '../../../services/statusbar/browser/statusbar.js';
import { IPrimitiveAppEditorService } from '../common/primitiveAppEditorService.js';
import { IProjectOpenSessionState, ProjectOpenSession, ProjectOpenState } from '../common/projectOpenSession.js';
import { PROJECT_STATUS_ENTRY_ID, toProjectStatusEntry } from '../common/projectStatusEntry.js';
import { BUILD_STATUS_ENTRY_ID, RUNTIME_STATUS_ENTRY_ID, toBuildStatusEntry, toRuntimeStatusEntry } from '../common/runtimeBuildStatus.js';
import { IProjectSqliteDatabaseFactoryService, UnavailableProjectSqliteDatabaseFactory } from '../common/projectSqliteService.js';
import { TIMESTAMP_TIME_ZONE_SETTING } from '../common/timestampTimeZone.js';

registerSingleton(IProjectSqliteDatabaseFactoryService, UnavailableProjectSqliteDatabaseFactory, InstantiationType.Delayed);

/** Display time zone of `timestamp` values (Editor UI 6 Date / Timestamp Input, editor.timestamp-timezone). */
Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerConfiguration({
	id: 'primitiveAppEditor',
	title: localize('primitiveAppEditor.configuration.title', "Primitive App Editor"),
	type: 'object',
	properties: {
		[TIMESTAMP_TIME_ZONE_SETTING]: {
			type: 'string',
			default: '',
			scope: ConfigurationScope.APPLICATION,
			markdownDescription: localize('primitiveAppEditor.configuration.timestampTimeZone', "Display time zone of `timestamp` values in the Inspector and the Data Grid, as an IANA time zone name (e.g. `Asia/Tokyo`, `America/New_York`). Empty uses the OS local time zone. A datetime entered in the Inspector is read in this time zone and saved as UTC; `date` values are never converted."),
		},
	},
});

/**
 * The {@link ProjectOpenSession} is owned by the {@link IPrimitiveAppEditorService} so the Workbench views
 * read the same Project; this contribution only feeds it the Workbench folder and shows its state.
 *
 * `Open Folder -> Project Directory Resolve -> App Editor Initialize -> SQLite / Registry /
 * Asset / Function Load`: opens the Workbench folder (`Folder = Project`) and shows the Project
 * Open state in the Status Bar. A workspace that is not a single local folder is not a Project.
 */
export class ProjectOpenContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.primitiveAppEditorProjectOpen';

	readonly session: ProjectOpenSession;
	private readonly statusEntry = this._register(new MutableDisposable<IStatusbarEntryAccessor>());
	private readonly runtimeEntry = this._register(new MutableDisposable<IStatusbarEntryAccessor>());
	private readonly buildEntry = this._register(new MutableDisposable<IStatusbarEntryAccessor>());

	constructor(
		@IWorkspaceContextService private readonly contextService: IWorkspaceContextService,
		@IStatusbarService private readonly statusbarService: IStatusbarService,
		@IPrimitiveAppEditorService private readonly appEditor: IPrimitiveAppEditorService,
	) {
		super();
		this.session = appEditor.session;
		this._register(this.session.onDidChangeState(state => this.updateStatus(state)));
		this._register(appEditor.runtimeStatus.onDidChange(() => this.updateRuntimeBuildStatus()));
		this._register(appEditor.buildStatus.onDidChange(() => this.updateRuntimeBuildStatus()));
		this._register(this.contextService.onDidChangeWorkbenchState(() => this.openWorkspaceFolder()));
		this._register(this.contextService.onDidChangeWorkspaceFolders(() => this.openWorkspaceFolder()));
		this.openWorkspaceFolder();
	}

	private openWorkspaceFolder(): void {
		const folders = this.contextService.getWorkspace().folders;
		if (this.contextService.getWorkbenchState() !== WorkbenchState.FOLDER || folders.length !== 1) {
			void this.session.close();
			return;
		}
		if (this.session.state.root?.toString() === folders[0].uri.toString() && this.session.state.state !== ProjectOpenState.None) {
			return;
		}
		void this.session.open(folders[0].uri);
	}

	private updateStatus(state: IProjectOpenSessionState): void {
		if (state.state === ProjectOpenState.None) {
			this.statusEntry.clear();
			this.runtimeEntry.clear();
			this.buildEntry.clear();
			return;
		}
		this.show(this.statusEntry, this.toEntry(state), PROJECT_STATUS_ENTRY_ID, 100);
		this.updateRuntimeBuildStatus();
	}

	/**
	 * Runtime / Build entries (Editor UI.md 3 Status Bar Status): independent entries next to the Project entry,
	 * status only (no command), projected from the service's Runtime / Build status while a Project is open.
	 */
	private updateRuntimeBuildStatus(): void {
		if (this.session.state.state === ProjectOpenState.None) {
			return;
		}
		this.show(this.runtimeEntry, toRuntimeStatusEntry(this.appEditor.runtimeStatus.status), RUNTIME_STATUS_ENTRY_ID, 99);
		this.show(this.buildEntry, toBuildStatusEntry(this.appEditor.buildStatus.status, this.appEditor.buildStatus.detail), BUILD_STATUS_ENTRY_ID, 98);
	}

	private show(slot: MutableDisposable<IStatusbarEntryAccessor>, entry: IStatusbarEntry, id: string, priority: number): void {
		if (slot.value) {
			slot.value.update(entry);
		} else {
			slot.value = this.statusbarService.addEntry(entry, id, StatusbarAlignment.LEFT, priority);
		}
	}

	private toEntry(state: IProjectOpenSessionState): IStatusbarEntry {
		return toProjectStatusEntry(state);
	}
}

registerWorkbenchContribution2(ProjectOpenContribution.ID, ProjectOpenContribution, WorkbenchPhase.AfterRestored);
