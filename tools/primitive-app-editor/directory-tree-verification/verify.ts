#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Directory Tree Projection real GitHub verification
 *  (github-actions.directory-tree-verification, GitHub Actions Template.md 10, real GitHub verification)
 *
 *  Usage (repo root, after `npm ci --ignore-scripts`):
 *    PAE_VERIFY_REPOSITORY=<owner>/<name> PAE_VERIFY_TOKEN=<token> \
 *      node --experimental-strip-types tools/primitive-app-editor/directory-tree-verification/verify.ts
 *
 *  On an Owner-provided verification Application Repository (never this repository), the Workflow written by the
 *  Editor GitHub Actions Scaffold Service is committed and pushed, and the runs of GitHub Actions are checked
 *  through git and the GitHub REST API. The built-in Workflow is never changed. The harness (not the Editor) runs
 *  git and the GitHub API. Every push is non-force; the only ref removal is the temporary non-default branch.
 *
 *  Exit code: 0 = every check PASS, 1 = a check FAILED, 2 = NOT EXECUTED (no verification repository / token, or
 *  the repository is this one). An unexecuted verification is never reported as success.
 *  The report (JSON) is written to PAE_VERIFY_REPORT (default .build/directory-tree-verification/report.json).
 *--------------------------------------------------------------------------------------------*/

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIRECTORY_TREE_FILE, expectedJqOutput, flattenDocument, flattenListing, type IJqExample, parseListing, projectTree, readmeJqExamples, serializeProjection, withArgs } from './projection.ts';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
/** This repository: the verification never runs against it (Code OSS tree must not be projected). */
export const SELF_REPOSITORY = 'tk-ud/PrimitiveAppEditer';
export const WORKFLOW_FILE = 'directory-tree-projection.yml';
const BOT_LOGIN = 'github-actions[bot]';
const BOT_EMAIL = '41898282+github-actions[bot]@users.noreply.github.com';

// #region Configuration / preconditions

export interface IVerifyConfig {
	readonly repository: string;
	readonly token: string;
	readonly api: string;
	readonly gitHost: string;
	readonly report: string;
	/** Seconds to wait for a run to appear / complete. */
	readonly appearTimeout: number;
	readonly completeTimeout: number;
	/** Seconds a push that must not start a run (paths-ignore, bot commits) is observed. */
	readonly quietWindow: number;
}

export type ConfigResult = { readonly ok: true; readonly config: IVerifyConfig } | { readonly ok: false; readonly reason: string; readonly report: string };

function selfRepositories(): string[] {
	const names = [SELF_REPOSITORY.toLowerCase()];
	const remote = spawnSync('git', ['remote', 'get-url', 'origin'], { cwd: repositoryRoot, encoding: 'utf8' });
	const match = /[/:]([^/:]+\/[^/]+?)(?:\.git)?\s*$/.exec(remote.stdout ?? '');
	if (match) { names.push(match[1].toLowerCase()); }
	return names;
}

/** Reads the environment. Missing repository / token or this repository = NOT EXECUTED (never success). */
export function readConfig(env: NodeJS.ProcessEnv): ConfigResult {
	const report = resolve(env.PAE_VERIFY_REPORT || join(repositoryRoot, '.build', 'directory-tree-verification', 'report.json'));
	const repository = (env.PAE_VERIFY_REPOSITORY ?? '').trim();
	const token = (env.PAE_VERIFY_TOKEN || env.GITHUB_TOKEN || env.GH_TOKEN || '').trim();
	if (!repository) {
		return { ok: false, report, reason: 'PAE_VERIFY_REPOSITORY (<owner>/<name> of the Owner-provided verification Application Repository) is not set' };
	}
	if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(repository)) {
		return { ok: false, report, reason: `PAE_VERIFY_REPOSITORY '${repository}' is not <owner>/<name>` };
	}
	if (selfRepositories().includes(repository.toLowerCase())) {
		return { ok: false, report, reason: `${repository} is this repository; the verification needs another Application Repository (the Code OSS tree must not be projected)` };
	}
	if (!token) {
		return { ok: false, report, reason: 'PAE_VERIFY_TOKEN (or GITHUB_TOKEN / GH_TOKEN) with contents + workflows write and actions read / write on the verification repository is not set' };
	}
	const seconds = (name: string, fallback: number) => {
		const value = Number(env[name]);
		return Number.isFinite(value) && value > 0 ? value : fallback;
	};
	return {
		ok: true, config: {
			repository, token, report,
			api: (env.PAE_VERIFY_API || 'https://api.github.com').replace(/\/$/, ''),
			gitHost: (env.PAE_VERIFY_GIT_HOST || 'https://github.com').replace(/\/$/, ''),
			appearTimeout: seconds('PAE_VERIFY_APPEAR_TIMEOUT', 180),
			completeTimeout: seconds('PAE_VERIFY_COMPLETE_TIMEOUT', 900),
			quietWindow: seconds('PAE_VERIFY_QUIET_WINDOW', 90),
		},
	};
}

// #endregion

// #region Report

interface ICheck { readonly name: string; readonly ok: boolean; readonly detail: string }

interface IRunRecord { readonly id: number; readonly url: string; readonly event: string; readonly head_sha: string; readonly head_branch: string; readonly status: string; readonly conclusion: string | null; readonly created_at?: string }

/** Timestamps (GitHub REST, ISO 8601) used to establish after the fact that run B waited in the concurrency group. */
export interface IPendingTimeline {
	/** run A (default branch) creation and its `project` job start / completion */
	readonly aCreated: string; readonly aJobStarted: string | null; readonly aJobCompleted: string | null;
	/** run B (default branch) creation, its `project` job start and the run conclusion */
	readonly bCreated: string; readonly bJobStarted: string | null; readonly bConclusion: string | null;
	/** run C (non-default branch) creation */
	readonly cCreated: string;
}

/**
 * Issue #349 pending evidence (GitHub Actions Template.md §7.1 / §10): run B was created while run A's job was still running
 * and its own job started only after A's job completed, so B waited as the pending run of the fixed concurrency group; run C
 * (non-default branch) was created after B and before A's job completed, i.e. while B was pending. Timestamps have second
 * resolution, so every ordering that proves the pending window is strict.
 */
export function pendingEvidence(t: IPendingTimeline): { pendingWhenCQueued: boolean; bSucceeded: boolean; reasons: string[] } {
	const ms = (value: string | null) => value === null ? NaN : Date.parse(value);
	const reasons: string[] = [];
	const aDone = ms(t.aJobCompleted);
	if (Number.isNaN(aDone)) { reasons.push('run A job has no completion time'); }
	if (!(ms(t.aCreated) <= ms(t.bCreated))) { reasons.push('run B was not created after run A'); }
	if (!(ms(t.aJobStarted) <= ms(t.bCreated))) { reasons.push('run B was not created while run A job was running'); }
	if (!(ms(t.bCreated) < aDone)) { reasons.push('run B was not created before run A job completed'); }
	if (!(ms(t.bJobStarted) >= aDone)) { reasons.push('run B job did not wait for run A job to complete'); }
	if (!(ms(t.bCreated) <= ms(t.cCreated))) { reasons.push('run C was not created after run B'); }
	if (!(ms(t.cCreated) < aDone)) { reasons.push('run C was not created before run A job completed (B pending window)'); }
	return { pendingWhenCQueued: reasons.length === 0, bSucceeded: t.bConclusion === 'success', reasons };
}

export interface IReport {
	executed: boolean;
	reason?: string;
	repository?: string;
	default_branch?: string;
	started_at: string;
	finished_at?: string;
	verifier_commit?: string;
	workflow?: { target: string; scaffolded: boolean; scaffold_log: readonly string[] };
	checks: ICheck[];
	scenarios: Record<string, unknown>[];
	result: 'PASS' | 'FAIL' | 'NOT EXECUTED';
	/** Temporary branch cleanup; recorded separately and never part of `result`. */
	cleanup?: { ok: boolean; leftover_branches: string[]; detail: string };
}

export function writeReport(path: string, report: IReport): void {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, `${JSON.stringify(report, undefined, 2)}\n`);
}

// #endregion

const sleep = (ms: number) => new Promise(resolveSleep => setTimeout(resolveSleep, ms));

class Verification {

	private readonly report: IReport;
	private readonly work = mkdtempSync(join(tmpdir(), 'pae-dtv-'));
	private readonly clone = join(this.work, 'clone');
	private branch = '';
	private readonly started = new Date();
	/** Every sha pushed to the default branch by this verification (1 push = 1 run). */
	private readonly pushed: string[] = [];
	/** Every sha pushed to the non-default branch. */
	private readonly pushedOther: string[] = [];
	private readonly seenRuns = new Set<number>();
	private startTip: string | undefined;
	private readonly namespace = `pae-verification/${new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '')}`;
	private readonly otherBranch = `pae-verification-${Date.now()}`;

	private readonly config: IVerifyConfig;

	constructor(config: IVerifyConfig, report: IReport) {
		this.config = config;
		this.report = report;
	}

	private check(name: string, ok: boolean, detail = ''): boolean {
		this.report.checks.push({ name, ok, detail });
		console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` - ${detail}` : ''}`);
		return ok;
	}

	// #region git / REST

	private gitEnv(): NodeJS.ProcessEnv {
		const basic = Buffer.from(`x-access-token:${this.config.token}`).toString('base64');
		// The token travels in the environment (git config through GIT_CONFIG_*), never on a command line.
		return {
			...process.env,
			GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(this.work, 'gitconfig'),
			GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `http.${this.config.gitHost}/.extraheader`, GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${basic}`,
			GIT_AUTHOR_NAME: 'pae-directory-tree-verification', GIT_AUTHOR_EMAIL: 'pae-directory-tree-verification@users.noreply.github.com',
			GIT_COMMITTER_NAME: 'pae-directory-tree-verification', GIT_COMMITTER_EMAIL: 'pae-directory-tree-verification@users.noreply.github.com',
		};
	}

	private gitRaw(args: readonly string[], cwd = this.clone, extra: NodeJS.ProcessEnv = {}, input?: string): { status: number | null; stdout: Buffer; stderr: string } {
		const result = spawnSync('git', args, { cwd, env: { ...this.gitEnv(), ...extra }, input, maxBuffer: 256 * 1024 * 1024 });
		return { status: result.status, stdout: result.stdout ?? Buffer.alloc(0), stderr: (result.stderr ?? Buffer.alloc(0)).toString('utf8') };
	}

	private git(...args: string[]): string {
		const result = this.gitRaw(args);
		if (result.status !== 0) {
			throw new Error(`git ${args.join(' ')} failed: ${result.stderr.replaceAll(this.config.token, '***')}`);
		}
		return result.stdout.toString('utf8').trim();
	}

	private async api<T>(method: string, path: string, body?: unknown, allow404 = false): Promise<T | undefined> {
		for (let attempt = 1; ; attempt++) {
			const response = await fetch(`${this.config.api}${path}`, {
				method,
				headers: { authorization: `Bearer ${this.config.token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'pae-directory-tree-verification', ...(body ? { 'content-type': 'application/json' } : {}) },
				body: body ? JSON.stringify(body) : undefined,
			});
			if (response.status === 404 && allow404) { return undefined; }
			if (response.status >= 500 && attempt < 4) { await sleep(2000 * attempt); continue; }
			if (!response.ok) {
				throw new Error(`GitHub REST ${method} ${path}: ${response.status} ${(await response.text()).slice(0, 500)}`);
			}
			const text = await response.text();
			return (text ? JSON.parse(text) : undefined) as T;
		}
	}

	private async runsFor(query: string): Promise<IRunRecord[]> {
		const runs: IRunRecord[] = [];
		for (let page = 1; page <= 10; page++) {
			const result = await this.api<{ workflow_runs: (IRunRecord & { html_url: string; created_at: string })[] }>('GET', `/repos/${this.config.repository}/actions/workflows/${WORKFLOW_FILE}/runs?${query}&per_page=100&page=${page}`, undefined, true);
			const batch = result?.workflow_runs ?? [];
			runs.push(...batch.map(run => ({ id: run.id, url: run.html_url, event: run.event, head_sha: run.head_sha, head_branch: run.head_branch, status: run.status, conclusion: run.conclusion, created_at: run.created_at })));
			if (batch.length < 100) { break; }
		}
		return runs;
	}

	private remoteTip(branch = this.branch): string | undefined {
		const result = this.gitRaw(['ls-remote', 'origin', `refs/heads/${branch}`]);
		if (result.status !== 0) { throw new Error(`git ls-remote failed: ${result.stderr}`); }
		return result.stdout.toString('utf8').split(/\s/)[0] || undefined;
	}

	/** Fast-forwards the local default branch to the remote one (bot commits included). */
	private sync(): string {
		this.git('fetch', '--quiet', 'origin', `+refs/heads/${this.branch}:refs/remotes/origin/${this.branch}`);
		this.git('merge', '--quiet', '--ff-only', `refs/remotes/origin/${this.branch}`);
		return this.git('rev-parse', 'HEAD');
	}

	/** Commits the staged change and pushes it to the default branch without force (rebasing only the local commit if a bot commit landed first). */
	private commitAndPush(message: string): string {
		this.git('commit', '--quiet', '--allow-empty', '-m', message);
		for (let attempt = 1; attempt <= 5; attempt++) {
			const push = this.gitRaw(['push', '--porcelain', 'origin', `HEAD:refs/heads/${this.branch}`]);
			if (push.status === 0) {
				const sha = this.git('rev-parse', 'HEAD');
				this.pushed.push(sha);
				return sha;
			}
			this.git('fetch', '--quiet', 'origin', `+refs/heads/${this.branch}:refs/remotes/origin/${this.branch}`);
			this.git('rebase', '--quiet', `refs/remotes/origin/${this.branch}`);
		}
		throw new Error(`push of '${message}' was rejected 5 times`);
	}

	private write(path: string, content: string): void {
		const absolute = join(this.clone, path);
		mkdirSync(dirname(absolute), { recursive: true });
		writeFileSync(absolute, content);
		this.git('add', '--', path);
	}

	// #endregion

	// #region Runs

	/** Waits until the push run(s) of `sha` exist and are completed. */
	private async waitForRuns(sha: string, minimum = 1): Promise<IRunRecord[]> {
		const appearBy = Date.now() + this.config.appearTimeout * 1000;
		const completeBy = Date.now() + this.config.completeTimeout * 1000;
		for (; ;) {
			const runs = await this.runsFor(`head_sha=${sha}`);
			if (runs.length >= minimum && runs.every(run => run.status === 'completed')) {
				runs.forEach(run => this.seenRuns.add(run.id));
				return runs;
			}
			if (runs.length < minimum && Date.now() > appearBy) { throw new Error(`no run appeared for ${sha} within ${this.config.appearTimeout}s`); }
			if (Date.now() > completeBy) { throw new Error(`runs of ${sha} did not complete within ${this.config.completeTimeout}s: ${JSON.stringify(runs)}`); }
			await sleep(5000);
		}
	}

	/** Observes `sha` for the quiet window: no run may be created for it. */
	private async expectNoRun(sha: string): Promise<IRunRecord[]> {
		await sleep(this.config.quietWindow * 1000);
		return this.runsFor(`head_sha=${sha}`);
	}

	// #endregion

	// #region Projection checks

	private blob(commit: string, path: string): string | undefined {
		const result = this.gitRaw(['cat-file', 'blob', `${commit}:${path}`]);
		return result.status === 0 ? result.stdout.toString('utf8') : undefined;
	}

	/** directory.json of `commit` equals the projection of its own tree; returns the comparison record. */
	private compare(commit: string): { ok: boolean; record: Record<string, unknown> } {
		const listing = parseListing(this.gitRaw(['ls-tree', '-r', '-z', '--full-tree', commit]).stdout);
		const expected = serializeProjection(projectTree(listing));
		const actual = this.blob(commit, DIRECTORY_TREE_FILE);
		const fromTree = flattenListing(listing);
		let fromJson: string[] = [];
		let parseError = '';
		try {
			fromJson = actual === undefined ? [] : flattenDocument(JSON.parse(actual));
		} catch (error) {
			parseError = String(error);
		}
		const missing = fromTree.filter(line => !fromJson.includes(line));
		const extra = fromJson.filter(line => !fromTree.includes(line));
		const ok = actual === expected && missing.length === 0 && extra.length === 0 && !parseError;
		return {
			ok, record: {
				commit, directory_json_present: actual !== undefined, byte_identical: actual === expected,
				ls_tree_entries: fromTree.length, json_entries: fromJson.length, missing_in_json: missing.slice(0, 20), extra_in_json: extra.slice(0, 20),
				...(parseError ? { parse_error: parseError } : {}),
			},
		};
	}

	/**
	 * After the run(s) of `sha` completed: the tip is either `sha` (no change) or one bot commit whose parent is `sha`,
	 * and directory.json of the tip is the projection of the tip tree.
	 */
	private async settle(name: string, sha: string, expectCommit: boolean, minimumRuns = 1): Promise<Record<string, unknown>> {
		const runs = await this.waitForRuns(sha, minimumRuns);
		const pushRuns = runs.filter(run => run.event === 'push');
		const tip = this.sync();
		const parents = this.git('log', '-1', '--format=%P', tip);
		const author = this.git('log', '-1', '--format=%an <%ae>', tip);
		const botCommit = tip !== sha && parents === sha && author === `${BOT_LOGIN} <${BOT_EMAIL}>`;
		const changedOnly = botCommit ? this.git('diff', '--name-only', sha, tip) : '';
		const comparison = this.compare(tip);
		const record = { scenario: name, pushed: sha, tip, bot_commit: botCommit ? tip : null, runs, comparison: comparison.record };
		this.report.scenarios.push(record);
		this.check(`${name}: one push run, completed successfully`, pushRuns.length === 1 && pushRuns[0].conclusion === 'success', runs.map(run => `${run.id} ${run.event} ${run.conclusion} ${run.url}`).join(', '));
		if (expectCommit) {
			this.check(`${name}: directory.json committed by ${BOT_LOGIN} with parent ${sha.slice(0, 12)} changing only directory.json`, botCommit && changedOnly === DIRECTORY_TREE_FILE, `tip ${tip}, parent ${parents}, author ${author}, changed ${JSON.stringify(changedOnly)}`);
		} else {
			this.check(`${name}: no commit (Directory Tree unchanged)`, tip === sha, `tip ${tip}`);
		}
		this.check(`${name}: directory.json equals the projection of git ls-tree ${tip.slice(0, 12)}`, comparison.ok, JSON.stringify(comparison.record));
		return record;
	}

	// #endregion

	async run(): Promise<void> {
		const repository = await this.api<{ full_name: string; default_branch: string; html_url: string; fork: boolean; parent?: { full_name: string } }>('GET', `/repos/${this.config.repository}`);
		if (!repository) { throw new Error(`${this.config.repository} is not accessible`); }
		if ([repository.full_name, repository.parent?.full_name].some(name => name && selfRepositories().includes(name.toLowerCase()))) {
			throw new Error(`${repository.full_name} is this repository or its fork; the verification needs another Application Repository`);
		}
		this.branch = repository.default_branch;
		this.report.repository = repository.full_name;
		this.report.default_branch = this.branch;
		writeFileSync(join(this.work, 'gitconfig'), '[advice]\n\tdetachedHead = false\n[init]\n\tdefaultBranch = main\n');
		const cloned = this.gitRaw(['clone', '--quiet', `${this.config.gitHost}/${repository.full_name}.git`, this.clone], this.work);
		if (cloned.status !== 0) { throw new Error(`clone failed: ${cloned.stderr}`); }
		this.startTip = this.remoteTip();
		if (this.startTip) {
			this.git('checkout', '--quiet', '-B', this.branch, `refs/remotes/origin/${this.branch}`);
		} else {
			this.git('checkout', '--quiet', '--orphan', this.branch);
		}
		const scaffold = await (await import('./compile.ts')).loadScaffold();

		// 1. Workflow from the Editor Scaffold Service + initial generation (push)
		const target = `.github/workflows/${WORKFLOW_FILE}`;
		const existing = this.blob('HEAD', target);
		let scaffoldLog: readonly string[];
		if (existing === undefined) {
			const outcome = await scaffold.scaffoldDirectoryTreeProjection(this.clone);
			scaffoldLog = outcome.log;
			this.check('Scaffold: the Editor Scaffold Service wrote the built-in Workflow bytes', outcome.target === target && outcome.content === scaffold.builtinWorkflow(), outcome.target);
			this.git('add', '--', target);
		} else {
			// A previous verification already committed the Scaffold output: it must be the same bytes (the Workflow is never changed).
			const fresh = mkdtempSync(join(this.work, 'scaffold-'));
			const outcome = await scaffold.scaffoldDirectoryTreeProjection(fresh);
			scaffoldLog = [...outcome.log, `existing ${target} compared with a fresh Scaffold output`];
			this.check('Scaffold: the committed Workflow is byte-identical to the Editor Scaffold Service output', existing === outcome.content && outcome.content === scaffold.builtinWorkflow(), target);
		}
		this.report.workflow = { target, scaffolded: existing === undefined, scaffold_log: scaffoldLog };
		this.write(`${this.namespace}/README.md`, 'Directory Tree Projection verification\n');
		this.write(`${this.namespace}/src/main.ts`, 'export {};\n');
		const initial = this.commitAndPush('verification: scaffold directory-tree-projection workflow and seed');
		await this.settle('initial push generation', initial, true);

		// 2. directory.json-only push does not start a run (paths-ignore); workflow_dispatch regenerates it
		this.git('rm', '--quiet', '--', DIRECTORY_TREE_FILE);
		const removed = this.commitAndPush('verification: remove directory.json (paths-ignore)');
		const quiet = await this.expectNoRun(removed);
		this.check('paths-ignore: a push changing only directory.json starts no run', quiet.length === 0, `${removed}: ${quiet.map(run => run.id).join(', ')}`);
		const before = new Set((await this.runsFor('event=workflow_dispatch')).map(run => run.id));
		await this.api('POST', `/repos/${this.config.repository}/actions/workflows/${WORKFLOW_FILE}/dispatches`, { ref: this.branch });
		let dispatch: IRunRecord | undefined;
		const dispatchBy = Date.now() + this.config.appearTimeout * 1000;
		while (!dispatch && Date.now() < dispatchBy) {
			await sleep(5000);
			dispatch = (await this.runsFor('event=workflow_dispatch')).find(run => !before.has(run.id));
		}
		if (!this.check('workflow_dispatch: a run was created', !!dispatch)) { return; }
		const dispatchRuns = await this.waitForRuns(dispatch!.head_sha);
		const dispatched = dispatchRuns.find(run => run.id === dispatch!.id)!;
		const dispatchTip = this.sync();
		const dispatchComparison = this.compare(dispatchTip);
		this.report.scenarios.push({ scenario: 'workflow_dispatch generation', dispatched_on: dispatch!.head_sha, tip: dispatchTip, runs: dispatchRuns, comparison: dispatchComparison.record });
		this.check('workflow_dispatch: run succeeded and regenerated directory.json from the latest tree', dispatched.conclusion === 'success' && dispatchTip !== removed && this.git('log', '-1', '--format=%P', dispatchTip) === removed && dispatchComparison.ok, `${dispatched.url} ${JSON.stringify(dispatchComparison.record)}`);

		// 3. Directory add / move / delete
		this.write(`${this.namespace}/docs/guide.md`, 'guide\n');
		this.write(`${this.namespace}/src/lib/util.ts`, 'export const util = 1;\n');
		await this.settle('directory add', this.commitAndPush('verification: add directories'), true);
		this.git('mv', `${this.namespace}/docs`, `${this.namespace}/manual`);
		await this.settle('directory move', this.commitAndPush('verification: move a directory'), true);
		this.git('rm', '--quiet', '-r', '--', `${this.namespace}/src/lib`);
		await this.settle('directory delete', this.commitAndPush('verification: delete a directory'), true);

		// 4. File content only (Directory Tree unchanged): no commit
		this.write(`${this.namespace}/README.md`, 'Directory Tree Projection verification (content changed)\n');
		await this.settle('content-only push', this.commitAndPush('verification: change file content only'), false);

		// 5. Several rapid pushes: the final directory.json is the latest tree, never an older snapshot
		const rapid: string[] = [];
		for (let index = 1; index <= 4; index++) {
			this.write(`${this.namespace}/rapid/${index}/item.txt`, `${index}\n`);
			rapid.push(this.commitAndPush(`verification: rapid push ${index}`));
		}
		const rapidRuns = [];
		for (const sha of rapid) {
			rapidRuns.push(...await this.waitForRuns(sha));
		}
		await this.waitForQuietBranch();
		const rapidTip = this.sync();
		const rapidComparison = this.compare(rapidTip);
		this.report.scenarios.push({ scenario: 'rapid pushes', pushed: rapid, tip: rapidTip, runs: rapidRuns, comparison: rapidComparison.record });
		this.check('rapid pushes: every run succeeded or was a replaced pending run (cancelled)', rapidRuns.every(run => run.conclusion === 'success' || run.conclusion === 'cancelled') && rapidRuns.at(-1)?.conclusion === 'success', rapidRuns.map(run => `${run.id} ${run.conclusion}`).join(', '));
		this.check('rapid pushes: the final directory.json equals the latest tree', rapidComparison.ok && this.git('merge-base', '--is-ancestor', rapid.at(-1)!, rapidTip) === '', JSON.stringify(rapidComparison.record));

		// 6. Issue #349: a later non-default push does not cancel a pending default-branch run
		await this.issue349();

		// 7. History-wide checks
		await this.historyChecks();
	}

	/** Waits until no run of the workflow is queued / in progress. */
	private async waitForQuietBranch(): Promise<void> {
		const by = Date.now() + this.config.completeTimeout * 1000;
		while (Date.now() < by) {
			const active = [...await this.runsFor('status=in_progress'), ...await this.runsFor('status=queued'), ...await this.runsFor('status=pending'), ...await this.runsFor('status=waiting')];
			if (active.length === 0) { return; }
			await sleep(5000);
		}
		throw new Error('the workflow runs did not become idle');
	}

	private async job(runId: number): Promise<{ started_at: string | null; completed_at: string | null; status: string; conclusion: string | null } | undefined> {
		const result = await this.api<{ jobs: { name: string; started_at: string | null; completed_at: string | null; status: string; conclusion: string | null }[] }>('GET', `/repos/${this.config.repository}/actions/runs/${runId}/jobs?per_page=100`);
		return result?.jobs.find(job => job.name === 'project') ?? result?.jobs[0];
	}

	private async runById(runId: number): Promise<IRunRecord & { created_at: string }> {
		const run = (await this.api<IRunRecord & { html_url: string; created_at: string }>('GET', `/repos/${this.config.repository}/actions/runs/${runId}`))!;
		return { id: run.id, url: run.html_url, event: run.event, head_sha: run.head_sha, head_branch: run.head_branch, status: run.status, conclusion: run.conclusion, created_at: run.created_at };
	}

	/**
	 * Issue #349: run A in progress on the default branch, push B to the default branch (B pending in the fixed group), then push C
	 * to a non-default branch. The projection job takes only seconds, less than observing run A through the REST API and then
	 * pushing, so B is pushed a fixed delay after A (varied per attempt) and C right after B; whether B was pending when C was
	 * queued is then established from the GitHub run / job timestamps (pendingEvidence). An attempt whose timing does not prove
	 * the pending window is retried (6 attempts, otherwise FAIL); a B that did not succeed fails at once in any attempt.
	 */
	private async issue349(): Promise<void> {
		const delays = [2000, 1000, 3000, 1500, 2500, 500];
		for (let attempt = 1; attempt <= delays.length; attempt++) {
			await this.waitForQuietBranch();
			this.sync();
			this.write(`${this.namespace}/issue349/${attempt}/a.txt`, 'a\n');
			const a = this.commitAndPush(`verification: issue 349 attempt ${attempt} (A)`);
			await sleep(delays[attempt - 1]);
			// B: default-branch push while A is active (A has normally not pushed yet; a bot commit that landed first is rebased onto)
			this.write(`${this.namespace}/issue349/${attempt}/b.txt`, 'b\n');
			const b = this.commitAndPush(`verification: issue 349 attempt ${attempt} (B)`);
			// C: non-default branch push right after B. The commit adds a file of its own so that it is never filtered by paths-ignore.
			const index = { GIT_INDEX_FILE: join(this.work, `index-${attempt}`) };
			const blob = this.gitRaw(['hash-object', '-w', '--stdin'], this.clone, {}, 'non-default branch\n').stdout.toString('utf8').trim();
			for (const args of [['read-tree', b], ['update-index', '--add', '--cacheinfo', `100644,${blob},${this.namespace}/issue349/${attempt}/other-branch.txt`]]) {
				if (this.gitRaw(args, this.clone, index).status !== 0) { throw new Error(`git ${args[0]} for the non-default commit failed`); }
			}
			const tree = this.gitRaw(['write-tree'], this.clone, index).stdout.toString('utf8').trim();
			// The commit of an earlier attempt is a second parent, so that a retry stays a fast-forward of the same branch (never a force push).
			const previous = this.pushedOther.at(-1);
			const c = this.git('commit-tree', tree, '-p', b, ...(previous ? ['-p', previous] : []), '-m', `verification: issue 349 attempt ${attempt} (non-default branch)`);
			const pushC = this.gitRaw(['push', '--porcelain', 'origin', `${c}:refs/heads/${this.otherBranch}`]);
			if (pushC.status !== 0) { throw new Error(`push to ${this.otherBranch} failed: ${pushC.stderr}`); }
			this.pushedOther.push(c);
			const liveB = (await this.runsFor(`head_sha=${b}`))[0];
			const runsC = await this.waitForRuns(c);
			const runsA = await this.waitForRuns(a);
			const runsB = await this.waitForRuns(b);
			await this.waitForQuietBranch();
			const tip = this.sync();
			const comparison = this.compare(tip);
			const [fullA, fullB, fullC] = await Promise.all([this.runById(runsA[0].id), this.runById(runsB[0].id), this.runById(runsC[0].id)]);
			const [jobA, jobB] = await Promise.all([this.job(fullA.id), this.job(fullB.id)]);
			const timeline: IPendingTimeline = { aCreated: fullA.created_at, aJobStarted: jobA?.started_at ?? null, aJobCompleted: jobA?.completed_at ?? null, bCreated: fullB.created_at, bJobStarted: jobB?.started_at ?? null, bConclusion: fullB.conclusion, cCreated: fullC.created_at };
			const evidence = pendingEvidence(timeline);
			this.report.scenarios.push({ scenario: 'issue 349', attempt, default_a: a, default_b: b, non_default: c, branch: this.otherBranch, live_b_after_c_push: liveB, timeline, pending_evidence: evidence, runs: [...runsA, ...runsB, ...runsC], tip, comparison: comparison.record });
			if (!evidence.bSucceeded) {
				// Nothing but C was queued after B, so a B that did not succeed is a violation whatever the timing; it is never retried away.
				this.check('Issue #349: the default-branch run B was not cancelled and succeeded', false, `attempt ${attempt}: ${fullB.id} ${fullB.conclusion} ${fullB.url}`);
				return;
			}
			if (!evidence.pendingWhenCQueued) {
				this.report.scenarios.push({ scenario: 'issue 349', attempt, note: `the pending window was not established with a delay of ${delays[attempt - 1]} ms (${evidence.reasons.join('; ')}); retrying` });
				continue;
			}
			this.check('Issue #349: run B was pending behind in-progress run A when the non-default branch push C was queued (run / job timestamps)', true, JSON.stringify(timeline));
			this.check('Issue #349: the non-default branch push ran no projection (one completed run, no commit on that branch)', runsC.length === 1 && runsC[0].status === 'completed' && this.remoteTip(this.otherBranch) === c, runsC.map(run => `${run.id} ${run.status}/${run.conclusion} ${run.url}`).join(', '));
			this.check('Issue #349: the pending default-branch run B was not cancelled and succeeded', runsB.length === 1 && evidence.bSucceeded, runsB.map(run => `${run.id} ${run.conclusion} ${run.url}`).join(', '));
			this.check('Issue #349: the final directory.json equals the latest tree', comparison.ok && this.git('merge-base', '--is-ancestor', b, tip) === '', JSON.stringify(comparison.record));
			return;
		}
		this.check('Issue #349: a pending default-branch run behind an in-progress run was reached', false, `the pending window of run B was not established in ${delays.length} attempts; the scenario is not executed (not counted as success)`);
	}

	private async historyChecks(): Promise<void> {
		await this.waitForQuietBranch();
		const tip = this.sync();
		// No force push: the starting tip and every pushed sha are ancestors of the final tip.
		const lost = [...(this.startTip ? [this.startTip] : []), ...this.pushed].filter(sha => this.gitRaw(['merge-base', '--is-ancestor', sha, tip]).status !== 0);
		this.check('no force push: the starting tip and every pushed commit remain ancestors of the final tip', lost.length === 0, lost.join(', ') || `${this.pushed.length} pushes`);
		try {
			const activity = await this.api<{ activity_type: string; ref: string; timestamp: string }[]>('GET', `/repos/${this.config.repository}/activity?ref=refs/heads/${encodeURIComponent(this.branch)}&activity_type=force_push&time_period=day&per_page=100`);
			const forced = (activity ?? []).filter(entry => new Date(entry.timestamp) >= this.started);
			this.check('no force push: the repository activity has no force_push on the default branch since the start', forced.length === 0, JSON.stringify(forced));
		} catch (error) {
			this.report.scenarios.push({ scenario: 'force push activity', note: `activity API unavailable: ${error}` });
		}
		// Bot commits: authored by github-actions[bot], change only directory.json, equal the projection of their parent, start no run.
		const range = this.startTip ? `${this.startTip}..${tip}` : tip;
		const bots = this.git('log', '--format=%H %ae', range).split('\n').filter(line => line.endsWith(` ${BOT_EMAIL}`)).map(line => line.split(' ')[0]);
		const botRuns: Record<string, number> = {};
		await sleep(this.config.quietWindow * 1000);
		for (const sha of bots) {
			botRuns[sha] = (await this.runsFor(`head_sha=${sha}`)).length;
		}
		const invariant = bots.filter(sha => !this.compare(sha).ok || this.git('diff', '--name-only', `${sha}^`, sha) !== DIRECTORY_TREE_FILE);
		this.report.scenarios.push({ scenario: 'bot commits', commits: bots, runs_per_commit: botRuns });
		this.check('bot commits start no run', bots.length > 0 && Object.values(botRuns).every(count => count === 0), JSON.stringify(botRuns));
		this.check('bot commits: each directory.json is the projection of its parent tree (no older snapshot)', bots.length > 0 && invariant.length === 0, invariant.join(', ') || `${bots.length} bot commits`);
		// 1 push = 1 run
		const perPush: Record<string, number> = {};
		for (const sha of [...this.pushed, ...this.pushedOther]) {
			perPush[sha] = (await this.runsFor(`head_sha=${sha}`)).filter(run => run.event === 'push').length;
		}
		const ignored = this.pushed.filter(sha => this.gitRaw(['diff', '--quiet', `${sha}^`, sha, '--', ':!directory.json']).status === 0);
		this.check('run list: exactly one push run per push (none for the directory.json-only push)', Object.entries(perPush).every(([sha, count]) => count === (ignored.includes(sha) ? 0 : 1)), JSON.stringify(perPush));
		// Final state + 8 jq examples on the updated JSON
		const final = this.compare(tip);
		this.check('final directory.json equals the projection of the final tree', final.ok, JSON.stringify(final.record));
		await this.jqChecks(tip);
	}

	private async jqChecks(tip: string): Promise<void> {
		const scaffold = await (await import('./compile.ts')).loadScaffold();
		const examples = readmeJqExamples(scaffold.builtinReadmeExample());
		const document = this.blob(tip, DIRECTORY_TREE_FILE) ?? '';
		const root = JSON.parse(document).root;
		const file = join(this.work, DIRECTORY_TREE_FILE);
		writeFileSync(file, document);
		const variants: IJqExample[] = [
			...examples,
			...examples.map(example => withArgs(example, { d: `${this.namespace}/src`, n: 'main.ts' })),
			...examples.map(example => withArgs(example, { d: `${this.namespace}/manual`, n: 'item.txt' })),
		];
		const results = [];
		for (const example of variants) {
			const run = spawnSync('jq', [...example.args, DIRECTORY_TREE_FILE], { cwd: this.work, encoding: 'utf8' });
			let expected: string;
			try {
				expected = expectedJqOutput(root, example);
			} catch (error) {
				expected = `<${error}>`;
			}
			results.push({ title: example.title, args: example.args, status: run.status, ok: run.status === 0 && run.stdout === expected, lines: run.stdout.split('\n').length - 1 });
		}
		this.report.scenarios.push({ scenario: 'readme_example jq', results });
		this.check('8 readme_example jq examples run on the updated directory.json with the expected output', results.length === examples.length * 3 && results.every(result => result.ok) && results.some(result => result.lines > 0), `${results.filter(result => result.ok).length}/${results.length}`);
	}

	/**
	 * Deletes the temporary non-default branch (a ref deletion through git, never a force push). Cleanup is housekeeping outside
	 * the §10 verification contract: its outcome is recorded in `report.cleanup` (with any leftover branch for the Owner to delete)
	 * and does not change the verification result.
	 */
	async cleanup(): Promise<NonNullable<IReport['cleanup']>> {
		try {
			if (this.pushedOther.length === 0) { return { ok: true, leftover_branches: [], detail: 'no temporary branch was pushed' }; }
			const deleted = this.gitRaw(['push', '--porcelain', 'origin', '--delete', `refs/heads/${this.otherBranch}`]);
			const leftover = this.remoteTip(this.otherBranch) !== undefined;
			return { ok: !leftover, leftover_branches: leftover ? [this.otherBranch] : [], detail: leftover ? `git push --delete failed: ${deleted.stderr.replaceAll(this.config.token, '***').trim()}` : `deleted ${this.otherBranch}` };
		} catch (error) {
			return { ok: false, leftover_branches: [this.otherBranch], detail: String(error instanceof Error ? error.message : error).replaceAll(this.config.token, '***') };
		} finally {
			rmSync(this.work, { recursive: true, force: true });
		}
	}
}

export async function main(env: NodeJS.ProcessEnv = process.env): Promise<number> {
	const report: IReport = { executed: false, started_at: new Date().toISOString(), checks: [], scenarios: [], result: 'NOT EXECUTED' };
	const verifier = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repositoryRoot, encoding: 'utf8' });
	report.verifier_commit = verifier.stdout?.trim() || undefined;
	const config = readConfig(env);
	if (!config.ok) {
		report.reason = config.reason;
		report.finished_at = new Date().toISOString();
		writeReport(config.report, report);
		console.log(`NOT EXECUTED  ${config.reason}`);
		console.log(`report: ${config.report}`);
		return 2;
	}
	report.executed = true;
	const verification = new Verification(config.config, report);
	try {
		await verification.run();
	} catch (error) {
		report.checks.push({ name: 'verification aborted', ok: false, detail: String(error instanceof Error ? error.message : error).replaceAll(config.config.token, '***') });
		console.log(`FAIL  verification aborted - ${error}`);
	} finally {
		report.cleanup = await verification.cleanup();
		if (!report.cleanup.ok) { console.log(`WARN  cleanup (not part of the verification result) - leftover ${report.cleanup.leftover_branches.join(', ')}: ${report.cleanup.detail}`); }
	}
	report.result = report.checks.length > 0 && report.checks.every(check => check.ok) ? 'PASS' : 'FAIL';
	report.finished_at = new Date().toISOString();
	writeReport(config.config.report, report);
	console.log(`${report.result}  ${report.checks.filter(check => check.ok).length}/${report.checks.length} checks; report: ${config.config.report}`);
	return report.result === 'PASS' ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	process.exitCode = await main();
}
