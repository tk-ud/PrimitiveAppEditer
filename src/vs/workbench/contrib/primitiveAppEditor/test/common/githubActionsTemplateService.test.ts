/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - GitHub Actions Template Service, file store and Scaffold Service tests (github-actions.template-registry)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { VSBuffer } from '../../../../../base/common/buffer.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { joinPath } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { FileService } from '../../../../../platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '../../../../../platform/files/common/inMemoryFilesystemProvider.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import { GitHubActionsScaffoldService, gitHubActionsScaffoldLog } from '../../common/githubActionsScaffold.js';
import {
	BUILTIN_DIRECTORY_TREE_PROJECTION_ID, BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE, GitHubActionsTemplateOrigin, GitHubActionsTemplateValidationError,
	IGitHubActionsTemplateDocument
} from '../../common/githubActionsTemplate.js';
import {
	createGitHubActionsTemplateFileStore, gitHubActionsTemplateDirectory, GitHubActionsTemplateService, IGitHubActionsTemplateStore, InMemoryGitHubActionsTemplateStore
} from '../../common/githubActionsTemplateService.js';

const WORKFLOW = 'name: Hello\non:\n  workflow_dispatch:\npermissions:\n  contents: read\njobs:\n  hello:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: echo hello\n';

function body(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return { id: 'hello', label: 'Hello', workflow_file: 'hello.yml', workflow: WORKFLOW, ...overrides };
}

async function rejectsWith(promise: Promise<unknown>, path: string, reason: RegExp): Promise<void> {
	try {
		await promise;
	} catch (error) {
		assert.ok(error instanceof GitHubActionsTemplateValidationError, String(error));
		assert.strictEqual(error.path, path);
		assert.match(error.reason, reason);
		return;
	}
	assert.fail(`expected a validation error at ${path}`);
}

class FailingStore implements IGitHubActionsTemplateStore {
	readonly inner = new InMemoryGitHubActionsTemplateStore();
	failWrites = false;
	list(): Promise<readonly IGitHubActionsTemplateDocument[]> { return this.inner.list(); }
	async write(source: string, text: string): Promise<void> {
		if (this.failWrites) {
			throw new Error('disk full');
		}
		return this.inner.write(source, text);
	}
	delete(source: string): Promise<void> { return this.inner.delete(source); }
}

suite('Primitive App Editor - GitHub Actions Template Service', () => {

	const disposables = new DisposableStore();
	teardown(() => disposables.clear());

	ensureNoDisposablesAreLeakedInTestSuite();

	const globalStorageHome = URI.from({ scheme: 'pae-test', path: '/global' });

	function fileService(): FileService {
		const service = disposables.add(new FileService(new NullLogService()));
		disposables.add(service.registerProvider('pae-test', disposables.add(new InMemoryFileSystemProvider())));
		return service;
	}

	test('create / update / duplicate / delete through the Service; built-in Templates are read-only and never stored', async () => {
		const store = new InMemoryGitHubActionsTemplateStore();
		const service = new GitHubActionsTemplateService(store);
		let changes = 0;
		const unsubscribe = service.onDidChange(() => changes++);
		await service.load();
		assert.deepStrictEqual(service.registry.entries.map(entry => [entry.id, entry.origin]), [[BUILTIN_DIRECTORY_TREE_PROJECTION_ID, GitHubActionsTemplateOrigin.Builtin]]);
		assert.deepStrictEqual(await store.list(), [], 'the built-in Template is not written to the store');

		await service.create(body());
		await service.update('hello', body({ label: 'Hello 2', description: 'changed' }));
		assert.strictEqual(service.registry.resolve('hello')?.template?.label, 'Hello 2');
		await service.duplicate(BUILTIN_DIRECTORY_TREE_PROJECTION_ID, 'tree-copy');
		const copy = service.registry.resolve('tree-copy')!;
		assert.strictEqual(copy.origin, GitHubActionsTemplateOrigin.User);
		assert.strictEqual(copy.template?.label, 'Directory Tree Projection (copy)');
		assert.strictEqual(copy.template?.workflow, BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE.workflow);
		assert.deepStrictEqual((await store.list()).map(document => document.source), ['hello', 'tree-copy']);

		await rejectsWith(service.create(body({ id: BUILTIN_DIRECTORY_TREE_PROJECTION_ID })), 'github_actions_template.id', /reserved built-in id/);
		await rejectsWith(service.create(body()), 'github_actions_template.id', /already registered/);
		await rejectsWith(service.duplicate('hello', 'tree-copy'), 'github_actions_template.id', /already registered/);
		await rejectsWith(service.update('hello', body({ id: 'renamed' })), 'github_actions_template.id', /cannot be changed/);
		await rejectsWith(service.update(BUILTIN_DIRECTORY_TREE_PROJECTION_ID, body({ id: BUILTIN_DIRECTORY_TREE_PROJECTION_ID })), 'github_actions_template.id', /read-only/);
		await rejectsWith(service.delete(BUILTIN_DIRECTORY_TREE_PROJECTION_ID), 'github_actions_template.id', /read-only/);
		await rejectsWith(service.delete('missing'), 'github_actions_template.id', /not registered/);
		await rejectsWith(service.update('hello', body({ workflow: 'on: push\njobs:\n  a:\n    runs-on: x\n' })), 'github_actions_template.workflow.permissions', /missing/);

		await service.delete('hello');
		assert.deepStrictEqual(service.registry.entries.map(entry => entry.id), [BUILTIN_DIRECTORY_TREE_PROJECTION_ID, 'tree-copy']);
		assert.ok(changes >= 5);
		unsubscribe();
	});

	test('Invalid stored documents are listed and can only be deleted', async () => {
		const store = new InMemoryGitHubActionsTemplateStore([{ source: 'edited', text: 'github_actions_template:\n  id: edited\n  label: "Edited"\n' }]);
		const service = new GitHubActionsTemplateService(store);
		await service.load();
		const entry = service.registry.resolve('edited')!;
		assert.strictEqual(entry.valid, false);
		assert.strictEqual(entry.path, 'github_actions_template.workflow_file');
		assert.deepStrictEqual(service.registry.selectable().map(template => template.id), [BUILTIN_DIRECTORY_TREE_PROJECTION_ID]);
		await rejectsWith(service.update('edited', body({ id: 'edited' })), 'github_actions_template.id', /Invalid; it can only be deleted/);
		await rejectsWith(service.duplicate('edited', 'other'), 'github_actions_template.id', /not a Valid Template/);
		await service.delete('edited');
		assert.deepStrictEqual(await store.list(), []);
	});

	test('a failed store write leaves the Registry unchanged; Mutations are serialized', async () => {
		const store = new FailingStore();
		const service = new GitHubActionsTemplateService(store);
		await service.load();
		store.failWrites = true;
		await assert.rejects(service.create(body()), /disk full/);
		assert.strictEqual(service.registry.resolve('hello'), undefined);
		store.failWrites = false;
		const results = await Promise.allSettled([service.create(body()), service.create(body()), service.duplicate('hello', 'hello-two')]);
		assert.deepStrictEqual(results.map(result => result.status), ['fulfilled', 'rejected', 'fulfilled'], 'the second create sees the first one');
		assert.deepStrictEqual((await store.list()).map(document => document.source), ['hello', 'hello-two']);
	});

	test('the file store lives in github-actions-templates/ of the global storage, separate from deploy-templates/, and persists Editor-wide', async () => {
		const files = fileService();
		const store = createGitHubActionsTemplateFileStore(files, globalStorageHome);
		const directory = gitHubActionsTemplateDirectory(globalStorageHome);
		assert.strictEqual(directory.path, '/global/primitive-app-editor/github-actions-templates');
		const service = new GitHubActionsTemplateService(store);
		await service.load();
		await service.create(body());
		await service.duplicate(BUILTIN_DIRECTORY_TREE_PROJECTION_ID, 'tree-copy');
		const names = (await files.resolve(directory)).children?.map(child => child.name).sort();
		assert.deepStrictEqual(names, ['hello.yml', 'tree-copy.yml'], 'one <id>.yml per user Template, no temp file left, no built-in document');
		assert.strictEqual(await files.exists(joinPath(globalStorageHome, 'primitive-app-editor', 'deploy-templates')), false);

		const other = new GitHubActionsTemplateService(createGitHubActionsTemplateFileStore(files, globalStorageHome));
		await other.load();
		assert.deepStrictEqual(other.registry.entries.map(entry => [entry.id, entry.valid]), [[BUILTIN_DIRECTORY_TREE_PROJECTION_ID, true], ['hello', true], ['tree-copy', true]]);
		assert.deepStrictEqual(other.registry.resolve('tree-copy')?.template, service.registry.resolve('tree-copy')?.template);
		await assert.rejects(store.write('../escape', 'x'), /GitHub Actions Template: '..\/escape' is not a valid Template storage name/);
	});
});

suite('Primitive App Editor - GitHub Actions Scaffold Service', () => {

	const disposables = new DisposableStore();
	teardown(() => disposables.clear());

	ensureNoDisposablesAreLeakedInTestSuite();

	const project = URI.from({ scheme: 'pae-test', path: '/project' });
	const workflows = joinPath(project, '.github', 'workflows');

	async function create(): Promise<{ files: FileService; templates: GitHubActionsTemplateService; scaffold: GitHubActionsScaffoldService }> {
		const files = disposables.add(new FileService(new NullLogService()));
		disposables.add(files.registerProvider('pae-test', disposables.add(new InMemoryFileSystemProvider())));
		await files.createFolder(project);
		const templates = new GitHubActionsTemplateService();
		await templates.load();
		const scaffold = new GitHubActionsScaffoldService(files, () => templates.registry);
		scaffold.setProject(project);
		return { files, templates, scaffold };
	}

	test('select defaults the file name to workflow_file; Scaffold writes the normalized workflow bytes into .github/workflows', async () => {
		const { files, scaffold } = await create();
		assert.deepStrictEqual(scaffold.select(BUILTIN_DIRECTORY_TREE_PROJECTION_ID), { template_id: BUILTIN_DIRECTORY_TREE_PROJECTION_ID, file_name: 'directory-tree-projection.yml' });
		const validation = await scaffold.validate();
		assert.ok(validation.valid);
		assert.strictEqual(validation.target, '.github/workflows/directory-tree-projection.yml');
		const result = await scaffold.scaffold();
		assert.ok(result.success, JSON.stringify(result));
		assert.strictEqual(result.resource.toString(), joinPath(workflows, 'directory-tree-projection.yml').toString());
		assert.strictEqual((await files.readFile(result.resource)).value.toString(), BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE.workflow);
		assert.deepStrictEqual((await files.resolve(workflows)).children?.map(child => child.name), ['directory-tree-projection.yml'], 'no temp file left');
		assert.deepStrictEqual(gitHubActionsScaffoldLog(result)[0], `GitHub Actions Scaffold: '${BUILTIN_DIRECTORY_TREE_PROJECTION_ID}' -> .github/workflows/directory-tree-projection.yml (created)`);
		assert.deepStrictEqual((await files.resolve(project)).children?.map(child => child.name), ['.github'], 'nothing else is written to the Project');
	});

	test('collisions with the same stem (.yml / .yaml, case-insensitive) are rejected without sequenced names and never overwritten', async () => {
		const { files, scaffold } = await create();
		await files.writeFile(joinPath(workflows, 'Directory-Tree-Projection.YAML'), VSBuffer.fromString('mine\n'));
		scaffold.select(BUILTIN_DIRECTORY_TREE_PROJECTION_ID);
		const validation = await scaffold.validate();
		assert.ok(!validation.valid);
		assert.deepStrictEqual(validation.diagnostics.map(diagnostic => diagnostic.path), ['.github/workflows/directory-tree-projection.yml']);
		assert.match(validation.diagnostics[0].reason, /collides with the existing \.github\/workflows\/Directory-Tree-Projection\.YAML/);
		const result = await scaffold.scaffold();
		assert.ok(!result.success);
		assert.deepStrictEqual((await files.resolve(workflows)).children?.map(child => child.name), ['Directory-Tree-Projection.YAML']);
		assert.strictEqual((await files.readFile(joinPath(workflows, 'Directory-Tree-Projection.YAML'))).value.toString(), 'mine\n');

		scaffold.setFileName('tree.yaml');
		const renamed = await scaffold.scaffold();
		assert.ok(renamed.success);
		assert.strictEqual(renamed.target, '.github/workflows/tree.yaml');
		const again = await scaffold.scaffold();
		assert.ok(!again.success, 'a second Scaffold of the same name collides');
	});

	test('Validation: Template resolution / validity, open Project, file name pattern, non-directory parents', async () => {
		const { files, templates, scaffold } = await create();
		scaffold.select(BUILTIN_DIRECTORY_TREE_PROJECTION_ID);
		for (const name of ['../x.yml', 'a/b.yml', '.hidden.yml', 'x.txt', '']) {
			scaffold.setFileName(name);
			const validation = await scaffold.validate();
			assert.ok(!validation.valid && /does not match/.test(validation.diagnostics[0].reason), name);
		}
		scaffold.setFileName('a..b.yml');
		assert.ok((await scaffold.validate()).valid, 'consecutive dots are allowed');

		assert.deepStrictEqual(scaffold.select('missing'), { template_id: 'missing', file_name: '' });
		scaffold.setFileName('x.yml');
		const unresolved = await scaffold.validate();
		assert.ok(!unresolved.valid && /Template unresolved/.test(unresolved.diagnostics[0].reason));

		await templates.create(body());
		scaffold.select('hello');
		assert.ok((await scaffold.validate()).valid);

		await files.writeFile(joinPath(project, '.github'), VSBuffer.fromString('a file'));
		const notDirectory = await scaffold.validate();
		assert.ok(!notDirectory.valid);
		assert.deepStrictEqual(notDirectory.diagnostics, [{ path: '.github', reason: 'exists and is not a directory' }]);

		scaffold.setProject(undefined);
		assert.strictEqual(scaffold.selection, undefined, 'closing the Project drops the Selection');
		assert.throws(() => scaffold.select('hello'), /no Project is open/);
		const closed = await scaffold.validateSelection({ template_id: 'hello', file_name: 'hello.yml' });
		assert.ok(!closed.valid && closed.diagnostics.some(diagnostic => /no Project is open/.test(diagnostic.reason)));
	});

	test('an Invalid Template cannot be scaffolded; Template edits / deletes do not touch scaffolded files', async () => {
		const files = disposables.add(new FileService(new NullLogService()));
		disposables.add(files.registerProvider('pae-test', disposables.add(new InMemoryFileSystemProvider())));
		await files.createFolder(project);
		const templates = new GitHubActionsTemplateService(new InMemoryGitHubActionsTemplateStore([{ source: 'bad', text: 'github_actions_template:\n  id: bad\n' }]));
		await templates.load();
		const scaffold = new GitHubActionsScaffoldService(files, () => templates.registry);
		scaffold.setProject(project);
		scaffold.select('bad');
		scaffold.setFileName('bad.yml');
		const invalid = await scaffold.validate();
		assert.ok(!invalid.valid && /Template is Invalid/.test(invalid.diagnostics[0].reason));

		await templates.create(body());
		scaffold.select('hello');
		const result = await scaffold.scaffold();
		assert.ok(result.success);
		await templates.update('hello', body({ workflow: WORKFLOW.replace('echo hello', 'echo changed') }));
		await templates.delete('hello');
		assert.strictEqual((await files.readFile(result.resource)).value.toString(), WORKFLOW);
	});

	test('switching the Project drops the Selection; the same Project keeps it', async () => {
		const { scaffold } = await create();
		scaffold.select(BUILTIN_DIRECTORY_TREE_PROJECTION_ID);
		scaffold.setProject(project);
		assert.ok(scaffold.selection);
		scaffold.setProject(URI.from({ scheme: 'pae-test', path: '/other' }));
		assert.strictEqual(scaffold.selection, undefined);
	});
});
