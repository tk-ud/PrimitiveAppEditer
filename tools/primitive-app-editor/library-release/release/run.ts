#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Library Release command (library.release-distribution)
 *  Specification SSOT: docs/primitive-app-editor/Library Release.md (8. Release Verification)
 *
 *  Usage (see README.md):
 *    node --experimental-strip-types tools/primitive-app-editor/library-release/release/run.ts digests
 *    node --experimental-strip-types tools/primitive-app-editor/library-release/release/run.ts check [--base <commit>] [--out <dir>]
 *    node --experimental-strip-types tools/primitive-app-editor/library-release/release/run.ts conformance --out <dir>
 *    node --experimental-strip-types tools/primitive-app-editor/library-release/release/run.ts publish [--base <commit>]
 *--------------------------------------------------------------------------------------------*/

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { buildLibraryFetch, loadRelease, repositoryRoot } from '../build.ts';
import { runConformance } from './conformance.ts';

const LEDGER = 'src/vs/workbench/contrib/primitiveAppEditor/common/libraryRelease/ledger.json';
const generators = ['library-release-resources', 'primitive-library-resources', 'runtime-library-resources', 'renderer-library-resources', 'host-library-resources', 'storage-library-resources'];

const { positionals: [command], values } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' }, base: { type: 'string' } } });

function environment(name: string): string {
	const value = process.env[name];
	if (!value) {
		throw new Error(`the environment variable ${name} is not set`);
	}
	return value;
}

/** Prints the problems and ends the command when there is one. */
function stopOn(problems: readonly string[]): void {
	if (problems.length > 0) {
		problems.forEach(problem => console.error(`problem: ${problem}`));
		process.exit(1);
	}
}

const release = await loadRelease();

async function check() {
	stopOn(generators.filter(name => spawnSync(process.execPath, ['--experimental-strip-types', join('tools/primitive-app-editor', name, 'generate.ts'), '--check'], { cwd: repositoryRoot, stdio: 'inherit' }).status !== 0)
		.map(name => `${name}: the generated Resource differs from its sources`));
	stopOn(release.validateBundledReleases().map(({ id, message }) => `${id}: ${message}`));
	const host = release.createGitHubReleaseHost({
		api: process.env.GITHUB_API_URL ?? 'https://api.github.com', repository: environment('GITHUB_REPOSITORY'), token: environment('GITHUB_TOKEN'),
		commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repositoryRoot, encoding: 'utf8' }).trim(),
	});
	const result = await release.checkReleases({
		ledger: readFileSync(join(repositoryRoot, LEDGER), 'utf8'),
		baseLedger: values.base ? execFileSync('git', ['show', `${values.base}:${LEDGER}`], { cwd: repositoryRoot, encoding: 'utf8' }) : undefined,
		current: release.currentArtifacts(await buildLibraryFetch()),
		published: await host.published(),
	});
	result.published.forEach(({ tag, sha256 }) => console.log(`published, verified: ${tag} sha256 ${sha256}`));
	result.bumps.forEach(bump => console.log(`bump: ${bump}`));
	result.pending.forEach(({ tag, sha256 }) => console.log(`to publish: ${tag} sha256 ${sha256}`));
	stopOn(result.problems);
	return { host, result };
}

switch (command) {
	case 'digests':
		// What a new Ledger entry of each current version has to contain.
		release.currentArtifacts(await buildLibraryFetch()).forEach(({ id, version, sha256 }) => console.log(JSON.stringify({ id, version, sha256, status: 'active' })));
		break;
	case 'check': {
		const { result } = await check();
		if (values.out) {
			// The layout of the Release URLs, <tag>/<asset>, so the directory can stand in for the source.
			const out = resolve(values.out);
			for (const { tag, asset, bytes } of [...result.published, ...result.pending]) {
				mkdirSync(join(out, tag), { recursive: true });
				writeFileSync(join(out, tag, asset), bytes);
			}
			writeFileSync(join(out, 'ledger.json'), readFileSync(join(repositoryRoot, LEDGER)));
		}
		break;
	}
	case 'conformance':
		stopOn(await runConformance(release.libraryReleaseRegistry.libraries.map(({ id }) => id), resolve(values.out ?? join(repositoryRoot, '.build/library-release/conformance'))));
		break;
	case 'publish': {
		const { host, result } = await check();
		await release.publishReleases(host, result, line => console.log(line));
		break;
	}
	default:
		throw new Error('usage: run.ts digests | check | conformance | publish');
}
