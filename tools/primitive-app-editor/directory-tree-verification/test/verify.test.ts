/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Directory Tree Projection real GitHub verification: local tests
 *  (github-actions.directory-tree-verification)
 *  Run (repo root, after `npm ci --ignore-scripts`):
 *    node --experimental-strip-types --test tools/primitive-app-editor/directory-tree-verification/test/verify.test.ts
 *
 *  These tests prove the harness itself (preconditions, Editor Scaffold, and that its reference projection / jq
 *  expectations agree with the built-in generation script and real jq). They are not the real GitHub verification.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { type IScaffoldModule, loadScaffold } from '../compile.ts';
import { DIRECTORY_TREE_FILE, expectedJqOutput, flattenDocument, flattenListing, parseListing, projectTree, readmeJqExamples, serializeProjection, withArgs } from '../projection.ts';
import { main, pendingEvidence, readConfig, SELF_REPOSITORY } from '../verify.ts';

const hasTools = process.platform !== 'win32' && ['git', 'python3', 'jq', 'bash'].every(tool => spawnSync('/bin/sh', ['-c', `command -v ${tool}`]).status === 0);

let scaffold: IScaffoldModule;
let work: string;

before(async () => {
	scaffold = await loadScaffold();
	work = mkdtempSync(join(tmpdir(), 'pae-dtv-test-'));
});

after(() => rmSync(work, { recursive: true, force: true }));

describe('preconditions (NOT EXECUTED is never success)', () => {

	test('without a verification repository the run is NOT EXECUTED (exit 2) and the report says so', async () => {
		const report = join(work, 'not-executed.json');
		const status = await main({ PAE_VERIFY_REPORT: report, PATH: process.env.PATH });
		assert.equal(status, 2);
		const written = JSON.parse(readFileSync(report, 'utf8'));
		assert.equal(written.executed, false);
		assert.equal(written.result, 'NOT EXECUTED');
		assert.match(written.reason, /PAE_VERIFY_REPOSITORY/);
		assert.deepEqual(written.checks, []);
	});

	test('without a token the run is NOT EXECUTED', async () => {
		const result = readConfig({ PAE_VERIFY_REPOSITORY: 'example-owner/example-app' });
		assert.ok(!result.ok);
		assert.match(result.reason, /PAE_VERIFY_TOKEN/);
	});

	test('this repository is refused as the verification repository (case-insensitive)', () => {
		for (const repository of [SELF_REPOSITORY, SELF_REPOSITORY.toUpperCase()]) {
			const result = readConfig({ PAE_VERIFY_REPOSITORY: repository, PAE_VERIFY_TOKEN: 'x' });
			assert.ok(!result.ok);
			assert.match(result.reason, /this repository/);
		}
	});

	test('a malformed repository name is refused; a valid one with a token is accepted', () => {
		assert.ok(!readConfig({ PAE_VERIFY_REPOSITORY: 'no-slash', PAE_VERIFY_TOKEN: 'x' }).ok);
		const accepted = readConfig({ PAE_VERIFY_REPOSITORY: 'example-owner/example-app', PAE_VERIFY_TOKEN: 'x', PAE_VERIFY_QUIET_WINDOW: '30' });
		assert.ok(accepted.ok);
		assert.equal(accepted.config.quietWindow, 30);
		assert.equal(accepted.config.api, 'https://api.github.com');
	});
});

describe('Issue #349 pending evidence (run / job timestamps)', () => {

	const base = { aCreated: '2026-12-17T04:34:45Z', aJobStarted: '2026-12-17T04:34:47Z', aJobCompleted: '2026-12-17T04:34:55Z', bCreated: '2026-12-17T04:34:48Z', bJobStarted: '2026-12-17T04:34:56Z', bConclusion: 'success', cCreated: '2026-12-17T04:34:50Z' };

	test('B created while A runs, B job started after A job completed and C created inside that window is pending evidence', () => {
		assert.deepEqual(pendingEvidence(base), { pendingWhenCQueued: true, bSucceeded: true, reasons: [] });
		assert.equal(pendingEvidence({ ...base, bJobStarted: base.aJobCompleted }).pendingWhenCQueued, true);
	});

	test('a B created after A completed (the timing of the failed real attempt) is not pending evidence', () => {
		const result = pendingEvidence({ aCreated: '2026-12-17T04:34:45Z', aJobStarted: '2026-12-17T04:34:47Z', aJobCompleted: '2026-12-17T04:34:55Z', bCreated: '2026-12-17T04:34:57Z', bJobStarted: '2026-12-17T04:34:59Z', bConclusion: 'success', cCreated: '2026-12-17T04:34:58Z' });
		assert.equal(result.pendingWhenCQueued, false);
		assert.ok(result.reasons.includes('run B was not created before run A job completed'));
	});

	test('C queued after A completed, B started before A completed, or missing times are not pending evidence; a cancelled B is not success', () => {
		assert.equal(pendingEvidence({ ...base, cCreated: base.aJobCompleted }).pendingWhenCQueued, false);
		assert.equal(pendingEvidence({ ...base, bJobStarted: '2026-12-17T04:34:54Z' }).pendingWhenCQueued, false);
		assert.equal(pendingEvidence({ ...base, cCreated: '2026-12-17T04:34:47Z' }).pendingWhenCQueued, false);
		assert.equal(pendingEvidence({ ...base, aJobStarted: '2026-12-17T04:34:49Z' }).pendingWhenCQueued, false);
		assert.equal(pendingEvidence({ ...base, aJobStarted: null }).pendingWhenCQueued, false);
		assert.equal(pendingEvidence({ ...base, aJobCompleted: null }).pendingWhenCQueued, false);
		assert.equal(pendingEvidence({ ...base, bJobStarted: null }).pendingWhenCQueued, false);
		assert.equal(pendingEvidence({ ...base, bConclusion: 'cancelled' }).bSucceeded, false);
	});
});

describe('Editor Scaffold', () => {

	test('the Scaffold Service writes the built-in Workflow bytes and refuses to overwrite them', async () => {
		const project = join(work, 'scaffold-project');
		mkdirSync(project);
		const outcome = await scaffold.scaffoldDirectoryTreeProjection(project);
		assert.equal(outcome.target, '.github/workflows/directory-tree-projection.yml');
		assert.equal(outcome.content, scaffold.builtinWorkflow());
		assert.equal(readFileSync(join(project, outcome.target), 'utf8'), scaffold.builtinWorkflow());
		await assert.rejects(scaffold.scaffoldDirectoryTreeProjection(project), /collides/);
		assert.equal(readFileSync(join(project, outcome.target), 'utf8'), scaffold.builtinWorkflow());
	});
});

describe('reference projection agrees with the built-in generation script', { skip: !hasTools }, () => {

	let root: string;
	let origin: string;
	let author: string;
	let script: string;
	let env: NodeJS.ProcessEnv;
	let runners = 0;
	let pushed = '';

	before(() => {
		root = join(work, 'local');
		mkdirSync(root);
		origin = join(root, 'origin.git');
		author = join(root, 'author');
		script = join(root, 'project.sh');
		writeFileSync(script, scaffold.generationStepScript(scaffold.builtinWorkflow()));
		env = {
			PATH: process.env.PATH, HOME: root, LANG: 'C.UTF-8', GIT_CONFIG_GLOBAL: join(root, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1',
			GIT_AUTHOR_NAME: 'Developer', GIT_AUTHOR_EMAIL: 'dev@example.invalid', GIT_COMMITTER_NAME: 'Developer', GIT_COMMITTER_EMAIL: 'dev@example.invalid',
		};
		writeFileSync(join(root, 'gitconfig'), '[protocol "file"]\n\tallow = always\n[advice]\n\tdetachedHead = false\n');
		git(root, 'init', '--quiet', '--bare', '--initial-branch=main', origin);
		git(root, 'clone', '--quiet', `file://${origin}`, author);
		git(author, 'checkout', '--quiet', '-b', 'main');
	});

	function git(cwd: string, ...args: string[]): string {
		const result = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
		assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
		return result.stdout.trim();
	}

	function write(path: string, content = `${path}\n`): void {
		mkdirSync(join(author, path, '..'), { recursive: true });
		writeFileSync(join(author, path), content);
		git(author, 'add', '--', path);
	}

	function index(mode: string, path: string, content: string): void {
		const object = mode === '160000' ? content : spawnSync('git', ['hash-object', '-w', '--stdin'], { cwd: author, env, input: content, encoding: 'utf8' }).stdout.trim();
		git(author, 'update-index', '--add', '--cacheinfo', `${mode},${object},${path}`);
	}

	/** Pushes the author commit, runs the unchanged generation script in a fresh runner clone, returns the tip. */
	function pushAndProject(message: string): string {
		git(author, 'commit', '--quiet', '--allow-empty', '-m', message);
		git(author, 'push', '--quiet', 'origin', 'HEAD:refs/heads/main');
		pushed = git(author, 'rev-parse', 'HEAD');
		const runner = join(root, `runner-${++runners}`);
		git(root, 'clone', '--quiet', '--depth', '1', '--branch', 'main', `file://${origin}`, runner);
		const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', script], { cwd: runner, env: { ...env, BRANCH: 'main' }, encoding: 'utf8' });
		assert.equal(result.status, 0, result.stdout + result.stderr);
		git(author, 'pull', '--quiet', '--ff-only', 'origin', 'main');
		return git(origin, 'rev-parse', 'refs/heads/main');
	}

	function assertAgrees(tip: string): string {
		const listing = parseListing(spawnSync('git', ['ls-tree', '-r', '-z', '--full-tree', tip], { cwd: origin, env }).stdout);
		const published = spawnSync('git', ['cat-file', 'blob', `${tip}:${DIRECTORY_TREE_FILE}`], { cwd: origin, env, encoding: 'utf8' }).stdout;
		assert.equal(serializeProjection(projectTree(listing)), published);
		assert.deepEqual(flattenDocument(JSON.parse(published)), flattenListing(listing));
		return published;
	}

	test('empty root, nested directories, non-ASCII / astral names, executable, symlink, submodule', () => {
		assertAgrees(pushAndProject('empty'));
		write('README.md');
		write('Zeta.txt');
		write('a b/c.txt');
		write('\u00E4.txt');
		write('\u{1F600}.txt');
		write('\uFF61.txt');
		write('src/main.ts');
		write('src/lib/util.ts');
		index('100755', 'bin/run.sh', '#!/bin/sh\n');
		index('120000', 'link', 'README.md');
		index('160000', 'vendor/sub', '0123456789abcdef0123456789abcdef01234567');
		assertAgrees(pushAndProject('seed'));
	});

	test('directory move / delete and a content-only change', () => {
		git(author, 'mv', 'src/lib', 'src/library');
		assertAgrees(pushAndProject('move'));
		git(author, 'rm', '--quiet', '-r', 'bin');
		const before = pushAndProject('delete');
		assertAgrees(before);
		write('README.md', 'changed\n');
		const tip = pushAndProject('content only');
		assert.equal(tip, pushed, 'a content-only change must not produce a projection commit');
		assertAgrees(tip);
		assert.notEqual(before, tip);
	});

	test('a tampered directory.json is detected by the byte and the flat comparison', () => {
		const tip = git(origin, 'rev-parse', 'refs/heads/main');
		const listing = parseListing(spawnSync('git', ['ls-tree', '-r', '-z', '--full-tree', tip], { cwd: origin, env }).stdout);
		const document = JSON.parse(serializeProjection(projectTree(listing)));
		document.root.children.pop();
		assert.notDeepEqual(flattenDocument(document), flattenListing(listing));
		assert.notEqual(`${JSON.stringify(document, undefined, 2)}\n`, serializeProjection(projectTree(listing)));
		assert.throws(() => flattenDocument({ format: 'other', version: 1, root: document.root }));
	});

	test('8 readme_example jq examples: the expected output equals real jq on the generated JSON (verbatim and re-targeted)', () => {
		const tip = git(origin, 'rev-parse', 'refs/heads/main');
		const published = assertAgrees(tip);
		const file = join(root, DIRECTORY_TREE_FILE);
		writeFileSync(file, published);
		const examples = readmeJqExamples(scaffold.builtinReadmeExample());
		assert.equal(examples.length, 4);
		const variants = [...examples, ...examples.map(example => withArgs(example, { d: 'src/library', n: 'util.ts' }))];
		let nonEmpty = 0;
		for (const example of variants) {
			const run = spawnSync('jq', [...example.args, DIRECTORY_TREE_FILE], { cwd: root, encoding: 'utf8' });
			assert.equal(run.status, 0, run.stderr);
			assert.equal(expectedJqOutput(JSON.parse(published).root, example), run.stdout, example.args.join(' '));
			nonEmpty += run.stdout ? 1 : 0;
		}
		assert.equal(nonEmpty, variants.length);
		assert.ok(existsSync(file));
	});
});
