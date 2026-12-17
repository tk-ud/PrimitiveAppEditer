/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - GitHub Actions Template Registrar / Scaffold through the Workbench service (github-actions.template-ui)
 *  Specification SSOT: docs/primitive-app-editor/GitHub Actions Template.md (5. UI / Registrar Integration, 6. Workflow Scaffold, 8. README, 9. Validation)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IClipboardService } from '../../../../../platform/clipboard/common/clipboardService.js';
import { TestConfigurationService } from '../../../../../platform/configuration/test/common/testConfigurationService.js';
import { IConfirmation, IConfirmationResult, IDialogService } from '../../../../../platform/dialogs/common/dialogs.js';
import { FileService } from '../../../../../platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '../../../../../platform/files/common/inMemoryFilesystemProvider.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import { IInputOptions, IQuickInputService } from '../../../../../platform/quickinput/common/quickInput.js';
import { IUserDataProfilesService } from '../../../../../platform/userDataProfile/common/userDataProfile.js';
import { IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { IViewsService } from '../../../../services/views/common/viewsService.js';
import { PrimitiveAppEditorService } from '../../browser/primitiveAppEditorService.js';
import { BUILTIN_DIRECTORY_TREE_PROJECTION_ID, BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE, GitHubActionsTemplateOrigin } from '../../common/githubActionsTemplate.js';
import { gitHubActionsTemplateTabUuid, NEW_GITHUB_ACTIONS_TEMPLATE_TAB, newGitHubActionsTemplateBody } from '../../common/githubActionsTemplateUi.js';
import { UnavailableProjectSqliteDatabaseFactory } from '../../common/projectSqliteService.js';
import { BottomPanelView } from '../../common/workbenchViews.js';

suite('PrimitiveAppEditor service - GitHub Actions Template Registrar and Scaffold', () => {
	const disposables = new DisposableStore();

	teardown(() => disposables.clear());

	ensureNoDisposablesAreLeakedInTestSuite();

	function createService() {
		const fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new InMemoryFileSystemProvider())));
		const profiles = { defaultProfile: { globalStorageHome: URI.file('/user/globalStorage') } } as unknown as IUserDataProfilesService;
		const confirmations: IConfirmation[] = [];
		const inputs: IInputOptions[] = [];
		const answers = { confirm: true, input: undefined as string | undefined };
		const dialogs = { confirm: async (confirmation: IConfirmation): Promise<IConfirmationResult> => { confirmations.push(confirmation); return { confirmed: answers.confirm }; } } as unknown as IDialogService;
		const quickInput = { input: async (options: IInputOptions) => { inputs.push(options); return answers.input; } } as unknown as IQuickInputService;
		const opened: unknown[] = [];
		// The stub Workbench does not keep the opened tab input: dispose it like a closed editor would.
		const editors = { openEditor: async (input: { dispose?(): void }) => { opened.push(input); input.dispose?.(); return undefined; } } as unknown as IEditorService;
		const clipboard: string[] = [];
		const clipboardService = { writeText: async (text: string) => { clipboard.push(text); } } as unknown as IClipboardService;
		const service = new PrimitiveAppEditorService(
			fileService, profiles, dialogs, quickInput,
			new UnavailableProjectSqliteDatabaseFactory(), editors, {} as IViewsService, { groups: [] } as unknown as IEditorGroupsService, new TestConfigurationService(), clipboardService,
		);
		disposables.add(service);
		const text = (view: BottomPanelView) => service.output.get(view).map(entry => entry.text);
		return { service, fileService, confirmations, inputs, answers, opened, clipboard, text };
	}

	test('Save of the New tab: an invalid draft is refused with its Key Path in Diagnostics; a Valid one is registered and opened', async () => {
		const { service, opened, text, fileService } = createService();
		let changes = 0;
		disposables.add(service.onDidChangeGitHubActionsTemplates(() => changes++));
		const body = { ...newGitHubActionsTemplateBody(), id: 'mine', label: 'Mine' };
		await assert.rejects(service.saveGitHubActionsTemplate(NEW_GITHUB_ACTIONS_TEMPLATE_TAB, { ...body, workflow: body.workflow.replace('permissions:\n  contents: read\n', '') }));
		assert.deepStrictEqual(text(BottomPanelView.Diagnostics), ['GitHub Actions Template Validation: github_actions_template.workflow.permissions: required Workflow key is missing']);
		assert.strictEqual(service.getGitHubActionsTemplateRegistry().entries.length, 1, 'nothing was written');

		await service.saveGitHubActionsTemplate(NEW_GITHUB_ACTIONS_TEMPLATE_TAB, body);
		assert.deepStrictEqual(service.getGitHubActionsTemplateRegistry().entries.map(entry => [entry.id, entry.origin, entry.valid]), [
			[BUILTIN_DIRECTORY_TREE_PROJECTION_ID, GitHubActionsTemplateOrigin.Builtin, true], ['mine', GitHubActionsTemplateOrigin.User, true],
		]);
		assert.strictEqual(text(BottomPanelView.Diagnostics)[1], 'GitHub Actions Template \'mine\' was registered.');
		assert.strictEqual(opened.length, 1, 'the new Template opens in its own Editor tab');
		assert.ok(changes > 0, 'the Registry change is notified (Side Bar / Inspector / open Surfaces refresh)');
		assert.ok(await fileService.exists(URI.file('/user/globalStorage/primitive-app-editor/github-actions-templates/mine.yml')), 'user Templates live in the Editor global storage');

		// Editing the saved Template through its tab; the built-in Template cannot be saved.
		await service.saveGitHubActionsTemplate(gitHubActionsTemplateTabUuid(GitHubActionsTemplateOrigin.User, 'mine'), { ...body, label: 'Renamed' });
		assert.strictEqual(service.getGitHubActionsTemplateRegistry().resolve('mine')?.template?.label, 'Renamed');
		await assert.rejects(service.saveGitHubActionsTemplate(gitHubActionsTemplateTabUuid(GitHubActionsTemplateOrigin.Builtin, BUILTIN_DIRECTORY_TREE_PROJECTION_ID), {}), /read-only/);
	});

	test('Duplicate asks for the id through Quick Input (cancel keeps the Registry); Delete asks for confirmation (cancel keeps it)', async () => {
		const { service, inputs, answers, confirmations, text } = createService();
		assert.strictEqual(await service.duplicateGitHubActionsTemplate(BUILTIN_DIRECTORY_TREE_PROJECTION_ID), false);
		assert.strictEqual(service.getGitHubActionsTemplateRegistry().entries.length, 1);
		const validateInput = inputs[0].validateInput!;
		assert.match(String(await validateInput('Bad Id')), /must match/);
		assert.match(String(await validateInput(BUILTIN_DIRECTORY_TREE_PROJECTION_ID)), /already registered/);
		assert.strictEqual(await validateInput('my-copy'), undefined);

		answers.input = 'my-copy';
		assert.strictEqual(await service.duplicateGitHubActionsTemplate(BUILTIN_DIRECTORY_TREE_PROJECTION_ID), true);
		assert.strictEqual(service.getGitHubActionsTemplateRegistry().resolve('my-copy')?.template?.workflow, BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE.workflow);
		assert.ok(text(BottomPanelView.Diagnostics).includes(`GitHub Actions Template 'my-copy' was created from '${BUILTIN_DIRECTORY_TREE_PROJECTION_ID}'.`));

		answers.confirm = false;
		assert.strictEqual(await service.deleteGitHubActionsTemplate('my-copy'), false);
		assert.strictEqual(confirmations.length, 1);
		assert.match(confirmations[0].message, /Delete the GitHub Actions Template 'my-copy'\?/);
		assert.ok(service.getGitHubActionsTemplateRegistry().resolve('my-copy'), 'a cancelled Delete keeps the Template');
		answers.confirm = true;
		assert.strictEqual(await service.deleteGitHubActionsTemplate('my-copy'), true);
		assert.strictEqual(service.getGitHubActionsTemplateRegistry().resolve('my-copy'), undefined);
		assert.ok(text(BottomPanelView.Diagnostics).includes('GitHub Actions Template \'my-copy\' was deleted.'));
	});

	test('without an open Project the Scaffold is disabled and does nothing; the Copy action writes the readme_example to the clipboard only', async () => {
		const { service, text, clipboard, fileService } = createService();
		const view = await service.githubActionsScaffold.view();
		assert.deepStrictEqual([view.projectOpen, view.canScaffold], [false, false]);
		assert.deepStrictEqual(service.getSideBarContext().githubActionsTemplates, [], 'the Build view lists nothing without a Ready Project');
		assert.strictEqual(await service.scaffoldGitHubActionsWorkflow(), false);
		assert.deepStrictEqual(text(BottomPanelView.BuildLog), ['GitHub Actions Scaffold failed; nothing was written.', 'template_id: no Template is selected']);
		assert.deepStrictEqual(text(BottomPanelView.Diagnostics), ['GitHub Actions Scaffold: template_id: no Template is selected']);
		await service.copyToClipboard(BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE.readme_example);
		assert.deepStrictEqual(clipboard, [BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE.readme_example]);
		assert.strictEqual(await fileService.exists(URI.file('/README.md')), false);
	});
});
