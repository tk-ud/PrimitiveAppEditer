/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - GitHub Actions Template Registrar and Scaffold UI models (github-actions.template-ui)
 *  Specification SSOT: docs/primitive-app-editor/GitHub Actions Template.md (5. UI / Registrar Integration, 6. Workflow Scaffold, 8. README)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { FileService } from '../../../../../platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '../../../../../platform/files/common/inMemoryFilesystemProvider.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import { deployTemplateTabUuid } from '../../common/deployTemplateService.js';
import { DeployTemplateOrigin } from '../../common/deployProjection.js';
import { GitHubActionsScaffoldService } from '../../common/githubActionsScaffold.js';
import {
	BUILTIN_DIRECTORY_TREE_PROJECTION_ID, BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE, GitHubActionsTemplateOrigin, GitHubActionsTemplateValidationError, serializeGitHubActionsTemplate
} from '../../common/githubActionsTemplate.js';
import { GitHubActionsTemplateService, InMemoryGitHubActionsTemplateStore } from '../../common/githubActionsTemplateService.js';
import {
	createGitHubActionsTemplateInspectorView, findGitHubActionsTemplateEntry, findGitHubActionsTemplateTabEntry, GitHubActionsScaffoldSurfaceModel, GitHubActionsTemplateControlKind,
	gitHubActionsDraftForNewTemplate, gitHubActionsDraftForTemplate, gitHubActionsTemplateKey, gitHubActionsTemplateTabUuid, listGitHubActionsTemplates, NEW_GITHUB_ACTIONS_TEMPLATE_TAB
} from '../../common/githubActionsTemplateUi.js';

const BUILTIN_KEY = gitHubActionsTemplateKey(GitHubActionsTemplateOrigin.Builtin, BUILTIN_DIRECTORY_TREE_PROJECTION_ID);
/** A Schema-violating user document (the Workflow has no `permissions`). */
const INVALID_DOCUMENT = [
	'github_actions_template:',
	'  id: broken',
	'  label: "Broken"',
	'  workflow_file: "broken.yml"',
	'  workflow: |',
	'    on: push',
	'    jobs:',
	'      a:',
	'        runs-on: ubuntu-latest',
	'',
].join('\n');

function userDocument(id: string, label = 'Mine'): string {
	return serializeGitHubActionsTemplate({ ...BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE, id, label, workflow_file: `${id}.yml` });
}

suite('Primitive App Editor - GitHub Actions Template Registrar UI', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('the Side Bar listing distinguishes built-in / user / Invalid and the tab uuid is stable and apart from Deploy Templates', async () => {
		const service = new GitHubActionsTemplateService(new InMemoryGitHubActionsTemplateStore([{ source: 'mine', text: userDocument('mine') }, { source: 'broken', text: INVALID_DOCUMENT }]));
		await service.load();
		const listing = listGitHubActionsTemplates(service.registry);
		assert.deepStrictEqual(listing.map(entry => [entry.id, entry.origin, entry.valid, entry.label]), [
			[BUILTIN_DIRECTORY_TREE_PROJECTION_ID, GitHubActionsTemplateOrigin.Builtin, true, BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE.label],
			['broken', GitHubActionsTemplateOrigin.User, false, 'broken'],
			['mine', GitHubActionsTemplateOrigin.User, true, 'Mine'],
		], 'user documents in store order');
		assert.match(listing[1].diagnostic ?? '', /^github_actions_template\.workflow\.permissions: /, 'the Invalid entry keeps its Key Path and reason');
		const uuid = gitHubActionsTemplateTabUuid(GitHubActionsTemplateOrigin.User, 'mine');
		assert.strictEqual(uuid, gitHubActionsTemplateTabUuid(GitHubActionsTemplateOrigin.User, 'mine'));
		assert.match(uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
		assert.notStrictEqual(uuid, deployTemplateTabUuid(DeployTemplateOrigin.User, 'mine'));
		assert.strictEqual(findGitHubActionsTemplateTabEntry(service.registry, uuid)?.id, 'mine');
		assert.strictEqual(findGitHubActionsTemplateTabEntry(service.registry, NEW_GITHUB_ACTIONS_TEMPLATE_TAB), undefined);
	});

	test('the Inspector shows origin / id / label / workflow_file and Valid / Invalid with the reason', async () => {
		const service = new GitHubActionsTemplateService(new InMemoryGitHubActionsTemplateStore([{ source: 'broken', text: INVALID_DOCUMENT }]));
		await service.load();
		const valid = createGitHubActionsTemplateInspectorView(service.registry, BUILTIN_KEY)!;
		assert.deepStrictEqual(valid.rows, [
			['Origin', 'Built-in'], ['Template ID', BUILTIN_DIRECTORY_TREE_PROJECTION_ID], ['Label', BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE.label],
			['Workflow File', 'directory-tree-projection.yml'], ['Validity', 'Valid'],
		]);
		assert.strictEqual(valid.valid, true);
		const invalid = createGitHubActionsTemplateInspectorView(service.registry, gitHubActionsTemplateKey(GitHubActionsTemplateOrigin.User, 'broken'))!;
		assert.strictEqual(invalid.valid, false);
		assert.strictEqual(invalid.rows[0][1], 'User');
		assert.match(invalid.rows[4][1], /^Invalid: github_actions_template\.workflow\.permissions: required Workflow key is missing$/);
		assert.strictEqual(createGitHubActionsTemplateInspectorView(service.registry, undefined), undefined);
		assert.strictEqual(createGitHubActionsTemplateInspectorView(service.registry, 'user:gone'), undefined);
	});

	test('a built-in Template is read-only: every Control is disabled and set is refused', () => {
		const draft = gitHubActionsDraftForTemplate(BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE, GitHubActionsTemplateOrigin.Builtin);
		assert.strictEqual(draft.readOnly, true);
		const controls = draft.controls();
		assert.deepStrictEqual(controls.map(control => [control.path, control.kind, control.readonlyReason]), [
			['id', GitHubActionsTemplateControlKind.Text, 'built-in'],
			['label', GitHubActionsTemplateControlKind.Text, 'built-in'],
			['description', GitHubActionsTemplateControlKind.Text, 'built-in'],
			['workflow_file', GitHubActionsTemplateControlKind.Text, 'built-in'],
			['workflow', GitHubActionsTemplateControlKind.MultilineText, 'built-in'],
			['readme_example', GitHubActionsTemplateControlKind.MultilineText, 'built-in'],
		], 'the Controls are the 3.1 Schema keys only');
		assert.throws(() => draft.set('label', 'x'), GitHubActionsTemplateValidationError);
		assert.strictEqual(draft.validate().valid, true);
	});

	test('the id of an existing user Template is locked; an unknown path is refused', () => {
		const draft = gitHubActionsDraftForTemplate({ ...BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE, id: 'mine' }, GitHubActionsTemplateOrigin.User);
		assert.deepStrictEqual(draft.controls().filter(control => control.readonlyReason).map(control => [control.path, control.readonlyReason]), [['id', 'id']]);
		assert.throws(() => draft.set('id', 'other'), /read-only/);
		assert.throws(() => draft.set('jobs', 'x'), /not a GitHub Actions Template Schema path/);
		draft.set('label', 'Renamed');
		assert.strictEqual(draft.toBody().label, 'Renamed');
	});

	test('an invalid draft cannot be saved: Validation reports the Key Path and reason; fixing it allows Save through the Service', async () => {
		const service = new GitHubActionsTemplateService();
		await service.load();
		const draft = gitHubActionsDraftForNewTemplate();
		const initial = draft.validate();
		assert.deepStrictEqual(initial.valid ? undefined : initial.path, 'github_actions_template.id', 'a blank new Template is not Valid until it has an id');
		draft.set('id', 'my-workflow');
		draft.set('label', 'My Workflow');
		assert.strictEqual(draft.validate().valid, true);
		const workflow = draft.controls().find(control => control.path === 'workflow')!.value;
		draft.set('workflow', workflow.replace('permissions:\n  contents: read\n', ''));
		const invalid = draft.validate();
		assert.deepStrictEqual(invalid.valid ? undefined : [invalid.path, invalid.reason], ['github_actions_template.workflow.permissions', 'required Workflow key is missing']);
		await assert.rejects(service.create(draft.toBody()), GitHubActionsTemplateValidationError, 'the Service refuses it as well (Save disabled is not the only guard)');
		assert.strictEqual(service.registry.entries.length, 1);
		draft.set('workflow', workflow);
		assert.strictEqual(draft.validate().valid, true);
		assert.deepStrictEqual(Object.keys(draft.toBody()), ['id', 'label', 'workflow_file', 'workflow'], 'empty optional keys are omitted');
		await service.create(draft.toBody());
		assert.deepStrictEqual(listGitHubActionsTemplates(service.registry).map(entry => [entry.id, entry.origin, entry.valid]), [
			[BUILTIN_DIRECTORY_TREE_PROJECTION_ID, GitHubActionsTemplateOrigin.Builtin, true], ['my-workflow', GitHubActionsTemplateOrigin.User, true],
		]);
	});

	test('Duplicate creates a user Template from the built-in one; Delete removes a user Template; an Invalid entry can only be deleted', async () => {
		const service = new GitHubActionsTemplateService(new InMemoryGitHubActionsTemplateStore([{ source: 'broken', text: INVALID_DOCUMENT }]));
		await service.load();
		const changes: number[] = [];
		const off = service.onDidChange(() => changes.push(service.registry.entries.length));
		const duplicated = await service.duplicate(BUILTIN_DIRECTORY_TREE_PROJECTION_ID, 'copy');
		assert.strictEqual(duplicated.workflow, BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE.workflow);
		assert.strictEqual(findGitHubActionsTemplateEntry(service.registry, gitHubActionsTemplateKey(GitHubActionsTemplateOrigin.User, 'copy'))?.valid, true);
		await assert.rejects(service.duplicate('broken', 'again'), /not a Valid Template/);
		await assert.rejects(service.update('broken', {}), /Invalid; it can only be deleted/);
		await assert.rejects(service.delete(BUILTIN_DIRECTORY_TREE_PROJECTION_ID), /read-only/);
		await service.delete('broken');
		await service.delete('copy');
		assert.deepStrictEqual(listGitHubActionsTemplates(service.registry).map(entry => entry.id), [BUILTIN_DIRECTORY_TREE_PROJECTION_ID]);
		assert.deepStrictEqual(changes, [3, 2, 1], 'every Mutation notifies (the Side Bar / Inspector / open Surfaces refresh)');
		off();
	});
});

suite('Primitive App Editor - GitHub Actions Scaffold Surface model', () => {

	const disposables = new DisposableStore();
	teardown(() => disposables.clear());
	ensureNoDisposablesAreLeakedInTestSuite();

	const projectA = URI.from({ scheme: 'pae-test', path: '/a' });
	const projectB = URI.from({ scheme: 'pae-test', path: '/b' });

	async function setup(documents: { source: string; text: string }[] = []) {
		const files = disposables.add(new FileService(new NullLogService()));
		disposables.add(files.registerProvider('pae-test', disposables.add(new InMemoryFileSystemProvider())));
		await files.createFolder(projectA);
		await files.createFolder(projectB);
		const templates = new GitHubActionsTemplateService(new InMemoryGitHubActionsTemplateStore(documents));
		await templates.load();
		const scaffold = new GitHubActionsScaffoldService(files, () => templates.registry);
		let project: URI | undefined;
		const model = new GitHubActionsScaffoldSurfaceModel(scaffold, () => templates.registry, () => project);
		const openProject = (root: URI | undefined) => {
			project = root;
			scaffold.setProject(root);
		};
		return { files, templates, scaffold, model, openProject };
	}

	test('without an open Project the Surface and the Scaffold action are disabled', async () => {
		const { model } = await setup();
		const view = await model.view();
		assert.strictEqual(view.projectOpen, false);
		assert.strictEqual(view.canScaffold, false);
		assert.strictEqual(view.valid, false);
		assert.deepStrictEqual(view.diagnostics.map(diagnostic => diagnostic.path), ['.github/workflows']);
		assert.throws(() => model.select(BUILTIN_KEY), /no Project is open/);
	});

	test('candidates are the Valid built-in + user Templates; the Selection shows the target, content and readme_example', async () => {
		const { model, openProject } = await setup([{ source: 'mine', text: userDocument('mine') }, { source: 'broken', text: INVALID_DOCUMENT }]);
		openProject(projectA);
		const empty = await model.view();
		assert.deepStrictEqual(empty.candidates.map(candidate => candidate.key), [BUILTIN_KEY, 'user:mine'], 'an Invalid Template is never offered');
		assert.strictEqual(empty.canScaffold, false);
		assert.deepStrictEqual(empty.diagnostics, [{ path: 'template_id', reason: 'no Template is selected' }]);
		assert.throws(() => model.select('user:broken'), /not a Valid Template/);

		model.select(BUILTIN_KEY);
		const view = await model.view();
		assert.strictEqual(view.selectedKey, BUILTIN_KEY);
		assert.strictEqual(view.fileName, 'directory-tree-projection.yml', 'the file name defaults to workflow_file');
		assert.strictEqual(view.target, '.github/workflows/directory-tree-projection.yml');
		assert.strictEqual(view.content, BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE.workflow);
		assert.strictEqual(view.readmeExample, BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE.readme_example);
		assert.strictEqual(view.valid, true);
		assert.strictEqual(view.canScaffold, true);
		assert.deepStrictEqual(view.diagnostics, []);
	});

	test('Scaffold Validation messages: file name pattern / path escape, then the collision after a successful Scaffold', async () => {
		const { files, model, openProject } = await setup();
		openProject(projectA);
		model.select(BUILTIN_KEY);
		model.setFileName('../x.yml');
		const escape = await model.view();
		assert.strictEqual(escape.valid, false);
		assert.strictEqual(escape.canScaffold, false);
		assert.deepStrictEqual(escape.diagnostics.map(diagnostic => diagnostic.path), ['.github/workflows/../x.yml']);
		assert.match(escape.diagnostics[0].reason, /does not match/);

		model.setFileName('directory-tree-projection.yml');
		const { result, log } = await model.scaffold();
		assert.strictEqual(result.success, true);
		assert.deepStrictEqual(log, [
			`GitHub Actions Scaffold: '${BUILTIN_DIRECTORY_TREE_PROJECTION_ID}' -> .github/workflows/directory-tree-projection.yml (created)`,
			'Next: review .github/workflows/directory-tree-projection.yml, then commit and push it yourself; the Editor does not run git or GitHub. Repository settings (for example allowing the Workflow to push) are configured on GitHub.',
		]);
		const written = await files.readFile(URI.joinPath(projectA, '.github', 'workflows', 'directory-tree-projection.yml'));
		assert.strictEqual(written.value.toString(), BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE.workflow);

		const again = await model.view();
		assert.strictEqual(again.valid, false, 're-Validation reports the collision');
		assert.strictEqual(again.canScaffold, false);
		assert.strictEqual(again.generated?.toString(), URI.joinPath(projectA, '.github', 'workflows', 'directory-tree-projection.yml').toString(), 'the Open action opens the generated file');
		assert.deepStrictEqual(again.diagnostics.map(diagnostic => diagnostic.path), ['.github/workflows/directory-tree-projection.yml']);
		assert.match(again.diagnostics[0].reason, /collides with the existing \.github\/workflows\/directory-tree-projection\.yml/);
		assert.doesNotMatch(again.diagnostics[0].reason, /-1\.yml|-2\.yml/, 'no numbered alternative is proposed');

		model.setFileName('DIRECTORY-TREE-PROJECTION.yaml');
		assert.strictEqual((await model.view()).valid, false, 'the collision ignores the extension and case');
		const failed = await model.scaffold();
		assert.strictEqual(failed.result.success, false);
		assert.match(failed.log[0], /^GitHub Actions Scaffold failed \(\.github\/workflows\/DIRECTORY-TREE-PROJECTION\.yaml\); nothing was written\.$/);
		assert.strictEqual((await files.readFile(URI.joinPath(projectA, '.github', 'workflows', 'directory-tree-projection.yml'))).value.toString(), BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE.workflow, 'the existing file is unchanged');
	});

	test('Project switch / Close drops the Scaffold Selection and the generated file of the previous Project', async () => {
		const { files, model, openProject } = await setup();
		openProject(projectA);
		model.select(BUILTIN_KEY);
		assert.strictEqual((await model.scaffold()).result.success, true);
		openProject(projectB);
		const switched = await model.view();
		assert.strictEqual(switched.selectedKey, undefined);
		assert.strictEqual(switched.fileName, '');
		assert.strictEqual(switched.generated, undefined);
		assert.strictEqual(switched.canScaffold, false);
		model.select(BUILTIN_KEY);
		openProject(undefined);
		const closed = await model.view();
		assert.strictEqual(closed.projectOpen, false);
		assert.strictEqual(closed.selectedKey, undefined);
		assert.strictEqual(await files.exists(URI.joinPath(projectB, '.github')), false, 'nothing was written to the other Project');
	});

	test('a Registry change is reflected: a deleted user Template leaves the candidates and its Selection becomes unresolved', async () => {
		const { model, templates, openProject, files } = await setup([{ source: 'mine', text: userDocument('mine') }]);
		openProject(projectA);
		model.select('user:mine');
		assert.strictEqual((await model.view()).valid, true);
		await templates.delete('mine');
		const view = await model.view();
		assert.deepStrictEqual(view.candidates.map(candidate => candidate.key), [BUILTIN_KEY]);
		assert.strictEqual(view.selectedKey, undefined);
		assert.strictEqual(view.canScaffold, false);
		assert.match(view.diagnostics[0].reason, /Template unresolved/);
		assert.strictEqual(await files.exists(URI.joinPath(projectA, '.github')), false);
	});
});
