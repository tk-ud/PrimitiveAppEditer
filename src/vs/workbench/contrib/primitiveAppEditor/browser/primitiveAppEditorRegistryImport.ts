/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Registry JSON Import entry (editor.registry-json-import)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (9. Registry JSON Import), App Editer.md (6. Registry JSON Import)
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../base/common/lifecycle.js';
import { URI } from '../../../../base/common/uri.js';
import { localize, localize2 } from '../../../../nls.js';
import { Action2, MenuId, MenuRegistry, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { ContextKeyExpr, IContextKeyService, RawContextKey } from '../../../../platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { INotificationService, Severity } from '../../../../platform/notification/common/notification.js';
import { ResourceContextKey } from '../../../common/contextkeys.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { EditorResourceAccessor, SideBySideEditor } from '../../../common/editor.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { ExplorerFolderContext } from '../../files/common/files.js';
import { IExplorerService } from '../../files/browser/files.js';
import { IPrimitiveAppEditorService } from '../common/primitiveAppEditorService.js';
import { ProjectOpenState } from '../common/projectOpenSession.js';
import { registryJsonImportFailureText, RegistryJsonImportOutcomeKind, registryJsonImportSuccessText, resolveRegistryJsonImportTarget } from '../common/registryJsonImport.js';

/** `true` while a Project is Ready: the Registry JSON Import entries are disabled before (Editor UI 9). */
export const PrimitiveAppEditorProjectReadyContext = new RawContextKey<boolean>('primitiveAppEditor.projectReady', false, localize('primitiveAppEditor.projectReady', "Whether a Primitive App Editor Project is Ready"));

export const IMPORT_REGISTRY_JSON_COMMAND_ID = 'primitiveAppEditor.importRegistryJson';

const jsonResource = ResourceContextKey.Extension.isEqualTo('.json');

/** Feeds {@link PrimitiveAppEditorProjectReadyContext} from the Project Open session. */
class ProjectReadyContextContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.primitiveAppEditorProjectReadyContext';

	constructor(
		@IContextKeyService contextKeyService: IContextKeyService,
		@IPrimitiveAppEditorService appEditor: IPrimitiveAppEditorService,
	) {
		super();
		const ready = PrimitiveAppEditorProjectReadyContext.bindTo(contextKeyService);
		const update = () => ready.set(appEditor.session.state.state === ProjectOpenState.Ready);
		this._register(appEditor.session.onDidChangeState(update));
		update();
	}
}

registerWorkbenchContribution2(ProjectReadyContextContribution.ID, ProjectReadyContextContribution, WorkbenchPhase.AfterRestored);

/**
 * Command Palette "Primitive App Editor: Import Registry JSON" (the `.json` file selected in the Explorer, else the
 * Active Editor's) and the Explorer Context Menu "Import into Registry" (the `.json` file clicked). Both are disabled
 * before the Project is Ready. No OS file dialog is involved.
 */
registerAction2(class ImportRegistryJsonAction extends Action2 {
	constructor() {
		super({
			id: IMPORT_REGISTRY_JSON_COMMAND_ID,
			title: localize2('primitiveAppEditor.importRegistryJson', "Import Registry JSON"),
			category: localize2('primitiveAppEditor.category', "Primitive App Editor"),
			precondition: PrimitiveAppEditorProjectReadyContext,
			menu: { id: MenuId.CommandPalette, when: jsonResource },
		});
	}

	async run(accessor: ServicesAccessor, resource?: unknown): Promise<void> {
		const appEditor = accessor.get(IPrimitiveAppEditorService);
		const notificationService = accessor.get(INotificationService);
		const editorService = accessor.get(IEditorService);
		const explorerService = accessor.get(IExplorerService);
		const target = URI.isUri(resource) ? resource : resolveRegistryJsonImportTarget(
			explorerService.getContext(false).filter(item => !item.isDirectory).map(item => item.resource),
			EditorResourceAccessor.getOriginalUri(editorService.activeEditor, { supportSideBySide: SideBySideEditor.PRIMARY }),
		);
		if (!target) {
			notificationService.notify({ severity: Severity.Error, message: localize('primitiveAppEditor.registryImport.noTarget', "Select a .json file in the Explorer or open one in the editor to import it into the Registry.") });
			return;
		}
		const outcome = await appEditor.importRegistryJson(target);
		if (!outcome) {
			notificationService.notify({ severity: Severity.Error, message: localize('primitiveAppEditor.registryImport.notReady', "Registry JSON Import needs a Ready Project.") });
		} else if (outcome.kind === RegistryJsonImportOutcomeKind.Imported) {
			notificationService.notify({ severity: Severity.Info, message: registryJsonImportSuccessText(outcome.relativePath, outcome.result) });
		} else if (outcome.kind === RegistryJsonImportOutcomeKind.Rejected) {
			notificationService.notify({ severity: Severity.Error, message: registryJsonImportFailureText(outcome.relativePath, outcome.reasons) });
		}
	}
});

MenuRegistry.appendMenuItem(MenuId.ExplorerContext, {
	group: '7_primitiveAppEditor',
	order: 10,
	command: {
		id: IMPORT_REGISTRY_JSON_COMMAND_ID,
		title: localize('primitiveAppEditor.importIntoRegistry', "Import into Registry"),
		precondition: PrimitiveAppEditorProjectReadyContext,
	},
	when: ContextKeyExpr.and(ExplorerFolderContext.toNegated(), jsonResource),
});
