#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - external Build fixture (library.release-distribution)
 *  Specification SSOT: docs/primitive-app-editor/Library Release.md (7.2 library-fetch, 10. external Build fixture)
 *
 *  Usage: node --experimental-strip-types tools/primitive-app-editor/library-release/external-build/run.ts <releases directory>
 *
 *  An Application Build without the Editor: it gets library-fetch and the Libraries from an https source that holds the
 *  Artifacts of `run.ts check --out`, and executes the vectors of the fetched Contract with the fetched typescript and csharp
 *  Libraries. No Library source, contract or vector of this repository is read.
 *--------------------------------------------------------------------------------------------*/

import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseTrx, reportProblems } from '../release/reports.ts';
import { startLocalSource } from './localSource.ts';

const releases = resolve(process.argv[2] ?? 'releases');
const csharpRunner = resolve(dirname(fileURLToPath(import.meta.url)), '../../primitive-library-conformance/csharp');
const work = mkdtempSync(join(tmpdir(), 'pae-external-build-'));

/** Asynchronous, because the source is served by this process. */
async function run(command: string, args: readonly string[], options: { readonly env?: NodeJS.ProcessEnv; readonly input?: string } = {}): Promise<void> {
	console.log(`> ${[command, ...args].join(' ')}`);
	const child = spawn(command, args, { cwd: work, env: { ...process.env, ...options.env }, stdio: ['pipe', 'inherit', 'inherit'] });
	child.stdin!.end(options.input ?? '');
	const code = await new Promise((done, reject) => child.once('error', reject).once('close', done));
	assert.equal(code, 0, `${command} ended with ${code}`);
}

const versionNumber = (version: string) => version.split('.').reduce((value, part) => value * 1e5 + Number(part), 0);

interface ILedgerEntry { readonly id: string; readonly version: string; readonly sha256: string }

/** The version this Application chooses: the newest one in the Ledger. */
function choose(id: string): ILedgerEntry {
	const { releases: entries } = JSON.parse(readFileSync(join(releases, 'ledger.json'), 'utf8')) as { readonly releases: readonly ILedgerEntry[] };
	const [entry] = entries.filter(candidate => candidate.id === id).sort((a, b) => versionNumber(b.version) - versionNumber(a.version));
	assert.ok(entry, `${id} is not in the Ledger`);
	return entry;
}

const listFiles = (directory: string) => readdirSync(directory, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name).slice(directory.length + 1)).sort();

// #region typescript

interface IVectorCase {
	readonly name: string;
	readonly kinds?: Readonly<Record<string, string>>;
	readonly constructor: object;
	readonly input: object;
	readonly parameters: object;
	readonly expect: { readonly value?: unknown; readonly error?: true };
}

/** 17. Primitive Library Conformance: executors whose result comes from standard library transcendental functions. */
const transcendental = new Set(['Sin', 'Exp', 'Logistic', 'Rotate', 'Distance']);

function conforms(actual: unknown, expected: unknown, tolerant: boolean): boolean {
	if (typeof expected === 'number') {
		return typeof actual === 'number' && Number.isFinite(actual) && (tolerant ? Math.abs(actual - expected) <= 1e-12 * Math.max(1, Math.abs(expected)) : actual === expected);
	}
	if (typeof expected !== 'object' || expected === null || typeof actual !== 'object' || actual === null) {
		return actual === expected;
	}
	const [left, right] = [actual as Record<string, unknown>, expected as Record<string, unknown>];
	const keys = Object.keys(right);
	return Array.isArray(actual) === Array.isArray(expected) && Object.keys(left).length === keys.length && keys.every(key => Object.hasOwn(left, key) && conforms(left[key], right[key], tolerant));
}

async function runTypescript(library: string, contract: string): Promise<void> {
	const { symbols } = JSON.parse(readFileSync(join(library, 'library.json'), 'utf8')) as { readonly symbols: readonly { readonly executor: string; readonly path: string; readonly symbol: string }[] };
	const output = join(work, 'typescript', 'library.mjs');
	await build({
		stdin: { contents: symbols.map(({ executor, path }) => `export * as ${executor} from ${JSON.stringify(join(library, path))};`).join('\n'), resolveDir: work },
		bundle: true, platform: 'neutral', format: 'esm', outfile: output, tsconfigRaw: {},
	});
	const modules = await import(pathToFileURL(output).href) as Record<string, Record<string, unknown>>;
	const files = readdirSync(join(contract, 'vectors'));
	const executed: string[] = [];
	let cases = 0;
	for (const file of files) {
		const vector = JSON.parse(readFileSync(join(contract, 'vectors', file), 'utf8')) as { readonly executor: string; readonly cases: readonly IVectorCase[] };
		const { symbol } = symbols.find(({ executor }) => executor === vector.executor)!;
		assert.equal(typeof modules[vector.executor][symbol], 'function', `${vector.executor}: ${symbol} is not exported`);
		const implementation = Object.values(modules[vector.executor]).find((value): value is { evaluate(args: object, kinds: object): unknown } =>
			typeof value === 'object' && value !== null && 'evaluate' in value && 'definition' in value);
		assert.ok(implementation, vector.executor);
		for (const { name, kinds = {}, constructor, input, parameters, expect } of vector.cases) {
			const args = { ...constructor, ...input, ...parameters };
			const where = `${vector.executor} / ${name}`;
			if (expect.error) {
				assert.throws(() => implementation.evaluate(args, kinds), Error, where);
			} else {
				const actual = implementation.evaluate(args, kinds);
				assert.ok(conforms(actual, expect.value, transcendental.has(vector.executor)), `${where}: ${JSON.stringify(actual)} != ${JSON.stringify(expect.value)}`);
			}
			cases++;
		}
		executed.push(vector.executor);
	}
	assert.deepEqual(executed.sort(), symbols.map(({ executor }) => executor).sort());
	console.log(`primitive-typescript: ${cases} cases of ${files.length} vector files passed`);
}

// #endregion

/** The csharp conformance project, compiled from a copy that holds only the fetched sources and vectors. */
async function runCSharp(library: string, contract: string): Promise<void> {
	const project = join(work, 'csharp');
	mkdirSync(project);
	for (const file of ['PrimitiveLibraryConformance.csproj', 'ConformanceTests.cs']) {
		cpSync(join(csharpRunner, file), join(project, file));
	}
	const sources = join(work, 'csharp-library');
	cpSync(join(library, 'csharp'), join(sources, 'csharp'), { recursive: true });
	cpSync(join(contract, 'vectors'), join(sources, 'vectors'), { recursive: true });
	const results = join(work, 'results');
	await run('dotnet', ['test', project, `-p:PrimitiveLibraryDirectory=${sources}`, '--logger', 'trx;LogFileName=report.trx', '--results-directory', results]);
	const report = parseTrx(readFileSync(join(results, 'report.trx'), 'utf8'));
	const files = readdirSync(join(contract, 'vectors'));
	assert.deepEqual(reportProblems(report, files), []);
	console.log(`primitive-csharp: ${report.passed.length} tests over ${files.length} vector files passed`);
}

const source = await startLocalSource(work, path => {
	try {
		return readFileSync(join(releases, path));
	} catch {
		return undefined;
	}
});
try {
	// Bootstrap: a fixed URL and sha256.
	const tool = choose('library-fetch');
	const asset = `library-fetch-${tool.version}.mjs`;
	await run('curl', ['-fsSL', '--noproxy', 'localhost', '--cacert', source.certificate, '-o', asset, `${source.url}/lib-library-fetch-v${tool.version}/${asset}`]);
	await run('sha256sum', ['-c', '-'], { input: `${tool.sha256}  ${asset}\n` });

	const env = { NODE_EXTRA_CA_CERTS: source.certificate, NODE_USE_ENV_PROXY: '0' };
	const lock = join('config', 'library.lock.json');
	const chosen = ['function-contract', 'primitive-typescript', 'primitive-csharp'].map(choose);
	await run(process.execPath, [asset, 'lock', '--out', lock, '--source', source.url, '--ledger', join(releases, 'ledger.json'), ...chosen.map(({ id, version }) => `${id}@${version}`)], { env });
	await run(process.execPath, [asset, 'fetch', '--lock', lock, '--out', 'libraries', '--cache', 'cache', '--require', 'primitive-typescript:Linear', '--require', 'primitive-csharp:Linear'], { env });
	await run(process.execPath, [asset, 'fetch', '--lock', lock, '--out', 'libraries-again', '--cache', 'cache', '--offline']);
	const [libraries, again] = [join(work, 'libraries'), join(work, 'libraries-again')];
	assert.deepEqual(listFiles(again), listFiles(libraries));
	listFiles(libraries).forEach(file => assert.deepEqual(readFileSync(join(again, file)), readFileSync(join(libraries, file)), file));

	await runTypescript(join(libraries, 'primitive-typescript'), join(libraries, 'function-contract'));
	await runCSharp(join(libraries, 'primitive-csharp'), join(libraries, 'function-contract'));
	console.log(`external Build passed: ${chosen.map(({ id, version, sha256 }) => `${id} ${version} ${sha256}`).join(', ')}`);
} finally {
	await source.close();
	rmSync(work, { recursive: true, force: true });
}
