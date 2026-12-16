/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Directory Tree Projection conformance (github-actions.template-registry)
 *  Specification SSOT: docs/primitive-app-editor/GitHub Actions Template.md (7.2 Generation, 7.3 Update / concurrency, 8. Application README)
 *
 *  The generation step script is extracted from the built-in Workflow and executed unchanged (bash -eo pipefail, as
 *  GitHub Actions runs `shell: bash`) against a local bare repository and clones. Real GitHub Actions execution is
 *  github-actions.directory-tree-verification.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { spawnSync, SpawnSyncReturns } from 'child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from '../../../../../base/common/path.js';
import { parse as parseYaml, YamlNode } from '../../../../../base/common/yaml.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE, DIRECTORY_TREE_PROJECTION_STEP } from '../../common/githubActionsTemplate.js';

const isPosix = process.platform !== 'win32';
const hasTools = isPosix && ['git', 'python3', 'jq', 'bash'].every(tool => spawnSync('/bin/sh', ['-c', `command -v ${tool}`]).status === 0);

function property(node: YamlNode | undefined, key: string): YamlNode | undefined {
	return node?.type === 'map' ? node.properties.find(candidate => candidate.key.value === key)?.value : undefined;
}

/** The `run` script of the generation step, exactly as the built-in Workflow carries it. */
function extractScript(): string {
	const workflow = parseYaml(BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE.workflow, []);
	const steps = property(property(property(workflow, 'jobs'), 'project'), 'steps');
	assert.ok(steps?.type === 'sequence');
	const step = steps.items.find(item => {
		const name = property(item, 'name');
		return name?.type === 'scalar' && name.value === DIRECTORY_TREE_PROJECTION_STEP;
	});
	const run = property(step, 'run');
	assert.ok(run?.type === 'scalar' && run.format === 'literal');
	return run.value;
}

interface INode { name: string; path: string; type: string; children?: INode[] }

function directory(path: string, children: INode[]): INode {
	return { name: path === '.' ? '' : path.split('/').pop()!, path, type: 'directory', children };
}

function leaf(path: string, type = 'file'): INode {
	return { name: path.split('/').pop()!, path, type };
}

function projection(root: INode): string {
	return `${JSON.stringify({ format: 'primitive-app-editor.directory-tree', version: 1, root }, undefined, 2)}\n`;
}

(hasTools ? suite : suite.skip)('Primitive App Editor - Directory Tree Projection script', function () {

	this.timeout(120_000);
	ensureNoDisposablesAreLeakedInTestSuite();

	let root: string;
	let origin: string;
	let author: string;
	let script: string;
	let env: NodeJS.ProcessEnv;
	let clones = 0;

	setup(() => {
		root = mkdtempSync(join(tmpdir(), 'pae-dtp-'));
		origin = join(root, 'origin.git');
		author = join(root, 'author');
		script = join(root, 'project-directory-tree.sh');
		writeFileSync(script, extractScript());
		env = {
			PATH: process.env.PATH, HOME: root, LANG: 'C.UTF-8',
			GIT_CONFIG_GLOBAL: join(root, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1',
			GIT_AUTHOR_NAME: 'Developer', GIT_AUTHOR_EMAIL: 'dev@example.invalid', GIT_COMMITTER_NAME: 'Developer', GIT_COMMITTER_EMAIL: 'dev@example.invalid',
		};
		writeFileSync(join(root, 'gitconfig'), '[protocol "file"]\n\tallow = always\n[advice]\n\tdetachedHead = false\n');
		git(root, 'init', '--quiet', '--bare', '--initial-branch=main', origin);
		git(root, 'clone', '--quiet', `file://${origin}`, author);
		git(author, 'checkout', '--quiet', '-b', 'main');
	});
	teardown(() => rmSync(root, { recursive: true, force: true }));

	function run(cwd: string, command: string, args: readonly string[], extra: NodeJS.ProcessEnv = {}): SpawnSyncReturns<string> {
		return spawnSync(command, args, { cwd, env: { ...env, ...extra }, encoding: 'utf8' });
	}

	function git(cwd: string, ...args: string[]): string {
		const result = run(cwd, 'git', args);
		assert.strictEqual(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
		return result.stdout.trim();
	}

	function write(path: string, content = `${path}\n`): void {
		mkdirSync(join(author, path, '..'), { recursive: true });
		writeFileSync(join(author, path), content);
		git(author, 'add', '--', path);
	}

	/** Stages a special index entry (symlink / submodule / executable) in the author clone. */
	function index(mode: string, path: string, content: string): void {
		const object = mode === '160000' ? content : spawnSync('git', ['hash-object', '-w', '--stdin'], { cwd: author, env, input: content, encoding: 'utf8' }).stdout.trim();
		git(author, 'update-index', '--add', '--cacheinfo', `${mode},${object},${path}`);
	}

	function commit(message: string): string {
		git(author, 'commit', '--quiet', '--allow-empty', '-m', message);
		git(author, 'push', '--quiet', 'origin', 'HEAD:refs/heads/main');
		return git(author, 'rev-parse', 'HEAD');
	}

	function tip(): string {
		return git(origin, 'rev-parse', 'refs/heads/main');
	}

	function published(): string {
		return git(origin, 'cat-file', 'blob', 'main:directory.json') + '\n';
	}

	/** A fresh runner checkout (actions/checkout with fetch-depth 1), then the extracted script. */
	function project(prepare?: (clone: string) => NodeJS.ProcessEnv | void, branch = 'main'): { result: SpawnSyncReturns<string>; clone: string } {
		const clone = join(root, `runner-${++clones}`);
		git(root, 'clone', '--quiet', '--depth', '1', '--branch', 'main', `file://${origin}`, clone);
		const extra = prepare?.(clone) ?? {};
		const result = run(clone, 'bash', ['--noprofile', '--norc', '-eo', 'pipefail', script], { BRANCH: branch, ...extra });
		return { result, clone };
	}

	function seed(): void {
		write('.gitignore', 'ignored.log\n');
		write('README.md');
		write('Zeta.txt');
		// allow-any-unicode-next-line
		write('ä.txt');
		write('docs/guide.md');
		write('src/main.ts');
		write('src/lib/util.ts');
		index('100755', 'bin/run.sh', '#!/bin/sh\n');
		index('120000', 'link', 'README.md');
		index('160000', 'vendor/sub', '0123456789abcdef0123456789abcdef01234567');
	}

	const seeded = () => directory('.', [
		leaf('.gitignore'),
		leaf('README.md'),
		leaf('Zeta.txt'),
		directory('bin', [leaf('bin/run.sh')]),
		directory('docs', [leaf('docs/guide.md')]),
		leaf('link', 'symlink'),
		directory('src', [directory('src/lib', [leaf('src/lib/util.ts')]), leaf('src/main.ts')]),
		directory('vendor', [leaf('vendor/sub', 'submodule')]),
		// allow-any-unicode-next-line
		leaf('ä.txt'),
	]);

	test('initial generation: file / symlink / submodule types, code point order, root-relative paths, bot commit on the latest tip', () => {
		write('first.txt');
		commit('first');
		git(author, 'rm', '--quiet', 'first.txt');
		seed();
		const before = commit('seed');
		const { result, clone } = project(clone => {
			writeFileSync(join(clone, 'untracked.txt'), 'untracked\n');
			writeFileSync(join(clone, 'ignored.log'), 'secret\n');
		});
		assert.strictEqual(result.status, 0, result.stdout + result.stderr);
		assert.strictEqual(published(), projection(seeded()));
		assert.strictEqual(git(origin, 'rev-parse', 'main^'), before, 'the parent of the projection commit is P');
		assert.strictEqual(git(origin, 'log', '-1', '--format=%an <%ae>|%cn', 'main'), 'github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>|github-actions[bot]');
		assert.deepStrictEqual(git(origin, 'diff-tree', '--no-commit-id', '--name-only', '-r', 'main').split('\n'), ['directory.json'], 'only directory.json changes');
		assert.ok(!published().includes('untracked') && !published().includes('ignored.log'), 'untracked / ignored files are excluded');
		assert.ok(!published().includes(before) && !/\d{4}-\d{2}-\d{2}/.test(published()), 'no commit SHA, no time');
		assert.strictEqual(readFileSync(join(clone, 'untracked.txt'), 'utf8'), 'untracked\n');
	});

	test('a repository with only directory.json projects an empty root with "children": []', () => {
		write('directory.json', '{"stale": true}\n');
		commit('only the projection');
		const { result } = project();
		assert.strictEqual(result.status, 0, result.stdout + result.stderr);
		assert.strictEqual(published(), '{\n  "format": "primitive-app-editor.directory-tree",\n  "version": 1,\n  "root": {\n    "name": "",\n    "path": ".",\n    "type": "directory",\n    "children": []\n  }\n}\n');
	});

	test('no change: no commit and no push; directory add / delete / move are reflected by the next full generation', () => {
		seed();
		commit('seed');
		assert.strictEqual(project().result.status, 0);
		const projected = tip();
		const unchanged = project();
		assert.strictEqual(unchanged.result.status, 0, unchanged.result.stderr);
		assert.match(unchanged.result.stdout, /up to date/);
		assert.strictEqual(tip(), projected, 'no commit when directory.json is byte-identical');

		git(author, 'pull', '--quiet', 'origin', 'main');
		git(author, 'mv', 'src/lib', 'lib2');
		git(author, 'rm', '-r', '--quiet', 'docs');
		write('assets/image/a.png', 'png');
		commit('restructure');
		assert.strictEqual(project().result.status, 0);
		const expected = seeded();
		expected.children = [
			leaf('.gitignore'), leaf('README.md'), leaf('Zeta.txt'),
			directory('assets', [directory('assets/image', [leaf('assets/image/a.png')])]),
			directory('bin', [leaf('bin/run.sh')]),
			directory('lib2', [leaf('lib2/util.ts')]),
			leaf('link', 'symlink'),
			directory('src', [leaf('src/main.ts')]),
			directory('vendor', [leaf('vendor/sub', 'submodule')]),
			// allow-any-unicode-next-line
		leaf('ä.txt'),
		];
		assert.strictEqual(published(), projection(expected));
	});

	test('determinism: separate runs over the same tree produce the same bytes', () => {
		seed();
		commit('seed');
		const { clone } = project();
		const first = published();
		git(author, 'pull', '--quiet', 'origin', 'main');
		git(author, 'rm', '--quiet', 'directory.json');
		commit('drop the projection');
		assert.strictEqual(project().result.status, 0);
		assert.strictEqual(published(), first);
		assert.ok(clone);
	});

	/**
	 * Makes the default branch move between the script's fetch of P and its push: a `git` wrapper on PATH lets another
	 * clone push a commit whenever the script builds its projection commit (`git commit-tree`), for the first `limit`
	 * times. The script itself is unchanged; its push then meets a non-fast-forward rejection.
	 */
	function concurrentPushes(limit: number): { bin: string; counter: string } {
		const other = join(root, `concurrent-${clones}`);
		const counter = join(root, `commits-${clones}`);
		const bin = join(root, `bin-${clones}`);
		const realGit = spawnSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
		git(root, 'clone', '--quiet', `file://${origin}`, other);
		mkdirSync(bin);
		writeFileSync(join(bin, 'git'), [
			'#!/bin/sh',
			'if [ "$1" = commit-tree ]; then',
			`  n=$(cat '${counter}' 2>/dev/null || echo 0); n=$((n + 1)); echo "$n" > '${counter}'`,
			`  if [ "$n" -le ${limit} ]; then`,
			`    (unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE; export GIT_AUTHOR_NAME=Developer GIT_COMMITTER_NAME=Developer; cd '${other}' && '${realGit}' pull --quiet origin main && echo "$n" > "concurrent-$n.txt" && '${realGit}' add . && '${realGit}' commit --quiet -m "concurrent $n" && '${realGit}' push --quiet origin HEAD:refs/heads/main) >&2 || exit 99`,
			'  fi',
			'fi',
			`exec '${realGit}' "$@"`,
			'',
		].join('\n'));
		chmodSync(join(bin, 'git'), 0o755);
		return { bin, counter };
	}

	test('non-fast-forward rejection: the script regenerates from the newer tip and the newer state wins', () => {
		seed();
		commit('seed');
		let counter = '';
		const { result } = project(() => {
			const wrapper = concurrentPushes(1);
			counter = wrapper.counter;
			return { PATH: `${wrapper.bin}:${process.env.PATH}` };
		});
		assert.strictEqual(result.status, 0, result.stdout + result.stderr);
		assert.match(result.stdout, /non-fast-forward/);
		assert.strictEqual(readFileSync(counter, 'utf8').trim(), '2', 'one rejected attempt, one accepted attempt');
		assert.strictEqual(git(origin, 'log', '-1', '--format=%s', 'main^'), 'concurrent 1', 'the parent is the newer tip, not the event commit');
		const expected = seeded();
		expected.children!.splice(4, 0, leaf('concurrent-1.txt'));
		assert.strictEqual(published(), projection(expected));
	});

	test('the run fails after 5 rejected pushes and leaves the branch to the queued run', () => {
		seed();
		commit('seed');
		let counter = '';
		const { result } = project(() => {
			const wrapper = concurrentPushes(100);
			counter = wrapper.counter;
			return { PATH: `${wrapper.bin}:${process.env.PATH}` };
		});
		assert.notStrictEqual(result.status, 0);
		assert.match(result.stdout, /rejected as non-fast-forward 5 times/);
		assert.strictEqual(readFileSync(counter, 'utf8').trim(), '5');
		assert.strictEqual(git(origin, 'log', '-1', '--format=%an|%s', 'main'), 'Developer|concurrent 5');
		assert.strictEqual(run(origin, 'git', ['cat-file', '-e', 'main:directory.json']).status === 0, false, 'no projection was pushed');
	});

	test('a rejection other than non-fast-forward (protection) fails at once without retry; a non-UTF-8 path fails the run', () => {
		seed();
		commit('seed');
		writeFileSync(join(origin, 'hooks', 'pre-receive'), '#!/bin/sh\necho "protected branch" >&2\nexit 1\n');
		chmodSync(join(origin, 'hooks', 'pre-receive'), 0o755);
		const before = tip();
		const protectedRun = project();
		assert.notStrictEqual(protectedRun.result.status, 0);
		assert.match(protectedRun.result.stdout, /was rejected \(branch protection or another reason\)/);
		assert.ok(!/regenerating/.test(protectedRun.result.stdout));
		assert.strictEqual(tip(), before);
		rmSync(join(origin, 'hooks', 'pre-receive'));

		const blob = spawnSync('git', ['hash-object', '-w', '--stdin'], { cwd: author, env, input: 'x', encoding: 'utf8' }).stdout.trim();
		assert.strictEqual(run(author, 'bash', ['-c', `git update-index --add --cacheinfo "100644,${blob},bad$(printf '\\377').txt"`]).status, 0);
		commit('non-UTF-8 path');
		const invalid = project();
		assert.notStrictEqual(invalid.result.status, 0);
		assert.match(invalid.result.stderr, /not valid UTF-8/);
	});

	test('the README jq examples (8) answer against the generated directory.json', () => {
		seed();
		commit('seed');
		assert.strictEqual(project().result.status, 0);
		const work = join(root, 'jq');
		mkdirSync(work);
		writeFileSync(join(work, 'directory.json'), published());
		const commands = BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE.readme_example.split('\n').filter(line => line.startsWith('jq '));
		const expected = [
			'.\nbin\ndocs\nsrc\nsrc/lib\nvendor\n',
			'directory\tlib\nfile\tmain.ts\n',
			'src/lib/util.ts\nsrc/main.ts\n',
			'src/main.ts\n',
		];
		assert.strictEqual(commands.length, expected.length);
		for (const [index, command] of commands.entries()) {
			const result = run(work, 'bash', ['-c', command]);
			assert.strictEqual(result.status, 0, `${command}: ${result.stderr}`);
			assert.strictEqual(result.stdout, expected[index], command);
		}
	});
});
