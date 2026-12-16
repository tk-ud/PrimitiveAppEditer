/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - GitHub Actions Scaffold on the disk file system (github-actions.template-registry)
 *  Specification SSOT: docs/primitive-app-editor/GitHub Actions Template.md (6.2 Validation, 6.3 Write)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { VSBuffer } from '../../../../../base/common/buffer.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { join } from '../../../../../base/common/path.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { FileService } from '../../../../../platform/files/common/fileService.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { DiskFileSystemProvider } from '../../../../../platform/files/node/diskFileSystemProvider.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import { GitHubActionsScaffoldService } from '../../common/githubActionsScaffold.js';
import { BUILTIN_DIRECTORY_TREE_PROJECTION_ID, BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE } from '../../common/githubActionsTemplate.js';
import { GitHubActionsTemplateService } from '../../common/githubActionsTemplateService.js';

const isPosix = process.platform !== 'win32';

suite('Primitive App Editor - GitHub Actions Scaffold (disk)', () => {

	const disposables = new DisposableStore();
	let root: string;
	let project: string;

	setup(() => {
		root = mkdtempSync(join(tmpdir(), 'pae-gha-scaffold-'));
		project = join(root, 'project');
		mkdirSync(project);
	});
	teardown(() => {
		disposables.clear();
		rmSync(root, { recursive: true, force: true });
	});

	ensureNoDisposablesAreLeakedInTestSuite();

	async function create(fileService?: (files: IFileService) => IFileService): Promise<GitHubActionsScaffoldService> {
		const files = disposables.add(new FileService(new NullLogService()));
		disposables.add(files.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		const templates = new GitHubActionsTemplateService();
		await templates.load();
		const scaffold = new GitHubActionsScaffoldService(fileService ? fileService(files) : files, () => templates.registry);
		scaffold.setProject(URI.file(project));
		scaffold.select(BUILTIN_DIRECTORY_TREE_PROJECTION_ID);
		return scaffold;
	}

	test('creates .github/workflows and writes exactly the Template bytes', async () => {
		const scaffold = await create();
		const result = await scaffold.scaffold();
		assert.ok(result.success, JSON.stringify(result));
		assert.strictEqual(readFileSync(join(project, '.github', 'workflows', 'directory-tree-projection.yml'), 'utf8'), BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE.workflow);
		assert.deepStrictEqual(readdirSync(join(project, '.github', 'workflows')), ['directory-tree-projection.yml']);
	});

	(isPosix ? test : test.skip)('a symbolic link .github or .github/workflows (path escape) is rejected and nothing is written outside', async () => {
		const outside = join(root, 'outside');
		mkdirSync(join(outside, 'workflows'), { recursive: true });
		symlinkSync(outside, join(project, '.github'));
		const scaffold = await create();
		const validation = await scaffold.validate();
		assert.ok(!validation.valid);
		assert.deepStrictEqual(validation.diagnostics.map(diagnostic => diagnostic.path), ['.github']);
		assert.match(validation.diagnostics[0].reason, /symbolic link/);
		assert.ok(!(await scaffold.scaffold()).success);
		assert.deepStrictEqual(readdirSync(join(outside, 'workflows')), []);

		rmSync(join(project, '.github'));
		mkdirSync(join(project, '.github'));
		symlinkSync(join(outside, 'workflows'), join(project, '.github', 'workflows'));
		const nested = await scaffold.validate();
		assert.ok(!nested.valid);
		assert.deepStrictEqual(nested.diagnostics.map(diagnostic => diagnostic.path), ['.github/workflows']);
		assert.ok(!(await scaffold.scaffold()).success);
		assert.deepStrictEqual(readdirSync(join(outside, 'workflows')), []);
	});

	test('a file that appears after Validation aborts the Scaffold without overwriting it', async () => {
		const target = join(project, '.github', 'workflows', 'directory-tree-projection.yml');
		const scaffold = await create(files => new Proxy(files, {
			get(service, key, receiver) {
				if (key === 'writeFile') {
					// Another process creates the target right after the temp file is written.
					return async (resource: URI, content: VSBuffer) => {
						const written = await service.writeFile(resource, content);
						writeFileSync(target, 'theirs\n');
						return written;
					};
				}
				const value = Reflect.get(service, key, receiver);
				return typeof value === 'function' ? value.bind(service) : value;
			}
		}));
		const result = await scaffold.scaffold();
		assert.ok(!result.success);
		assert.match(result.diagnostics[0].reason, /collides with the existing/);
		assert.strictEqual(readFileSync(target, 'utf8'), 'theirs\n');
		assert.deepStrictEqual(readdirSync(join(project, '.github', 'workflows')), ['directory-tree-projection.yml'], 'the temp file is removed');
	});
});
