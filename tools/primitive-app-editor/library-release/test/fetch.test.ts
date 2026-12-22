/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - library-fetch tests (library.release-distribution)
 *  Specification SSOT: docs/primitive-app-editor/Library Release.md (7.2 library-fetch, 10. verification contract)
 *  Runs the built single file as a process against a local https source.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { buildLibraryFetch, loadRelease } from '../build.ts';
import { type ILocalSource, startLocalSource } from '../external-build/localSource.ts';

const { buildReleaseArtifact, sha256 } = await loadRelease();

const root = mkdtempSync(join(tmpdir(), 'pae-library-fetch-'));
const tool = join(root, 'library-fetch.mjs');
const served = new Map<string, Uint8Array>();
let source: ILocalSource;
let work: string;

before(async () => {
	writeFileSync(tool, await buildLibraryFetch());
	source = await startLocalSource(root, path => served.get(path));
});
after(async () => {
	await source.close();
	rmSync(root, { recursive: true, force: true });
});
beforeEach(() => {
	work = mkdtempSync(join(root, 'case-'));
	served.clear();
	contract('1.0.0');
	library('a', '1.0.0');
	library('a', '1.1.0');
	library('b', '1.0.0', { depends_on: { a: '^1.0.0' } });
});

// #region Artifacts and Locks

const pathOf = (id: string, version: string) => `lib-${id}-v${version}/${id}-${version}.tar`;

function contract(version: string): void {
	served.set(pathOf('c', version), buildReleaseArtifact({ id: 'c', kind: 'contract', version }, [{ path: 'vectors/linear.json', content: `{"version":"${version}"}\n` }], sha256));
}

function library(id: string, version: string, options: { readonly implements?: string; readonly depends_on?: Readonly<Record<string, string>> } = {}): void {
	served.set(pathOf(id, version), buildReleaseArtifact({
		id, kind: 'function', version, language: id, environments: ['test'], implements: { contract: 'c', version: options.implements ?? '1.0.0' }, depends_on: options.depends_on ?? {},
		symbols: [{ executor: 'Linear', path: `${id}/linear.txt`, symbol: 'Linear' }],
	}, [{ path: `${id}/linear.txt`, content: `${id} ${version} \u3042\n` }, { path: `${id}/deep/support.txt`, content: '' }], sha256));
}

interface ILockText { source?: string; contracts: Record<string, { version: string; sha256: string }>; libraries: Record<string, { version: string; sha256: string }> }

function writeLock(name: string, libraries: Readonly<Record<string, string>>, change?: (lock: ILockText) => void, contractVersion = '1.0.0'): string {
	const entry = (id: string, version: string) => ({ version, sha256: sha256(served.get(pathOf(id, version))!) });
	const lock: ILockText = {
		source: source.url, contracts: { c: entry('c', contractVersion) },
		libraries: Object.fromEntries(Object.entries(libraries).map(([id, version]) => [id, entry(id, version)])),
	};
	change?.(lock);
	const path = join(work, name);
	writeFileSync(path, JSON.stringify({ schema: 1, ...lock }));
	return path;
}

// #endregion

function run(...args: string[]): Promise<{ readonly code: number; readonly stdout: string; readonly stderr: string }> {
	return new Promise(resolve => execFile(process.execPath, [tool, ...args], { cwd: work, env: { ...process.env, NODE_EXTRA_CA_CERTS: source.certificate, NODE_USE_ENV_PROXY: '0' } },
		(error, stdout, stderr) => resolve({ code: error ? Number(error.code) : 0, stdout, stderr })));
}

async function rejects(args: string[], message: RegExp, code = 1): Promise<void> {
	const result = await run(...args);
	assert.equal(result.code, code, result.stderr);
	assert.match(result.stderr, message);
}

/** path -> content of every file under `directory`. */
function tree(directory: string): Record<string, string> {
	return Object.fromEntries(readdirSync(directory, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())
		.map(entry => join(entry.parentPath, entry.name)).sort().map(file => [file.slice(directory.length + 1).replaceAll('\\', '/'), readFileSync(file, 'latin1')]));
}

/** A reject writes nothing, not even the output directory's staging. */
const assertNoOutput = (out: string) => assert.deepEqual(readdirSync(work, { recursive: true }).map(String).filter(path => path.startsWith(out)), []);

test('fetch: the same Lock gives the same bytes in two directories, with library.json and the normalized Lock', async () => {
	const lock = writeLock('lock.json', { b: '1.0.0', a: '1.0.0' });
	assert.equal((await run('fetch', '--lock', lock, '--out', 'one')).code, 0);
	assert.equal((await run('fetch', '--lock', lock, '--out', 'nested/two')).code, 0);
	const one = tree(join(work, 'one'));
	assert.deepEqual(one, tree(join(work, 'nested/two')));
	assert.deepEqual(Object.keys(one), ['a/a/deep/support.txt', 'a/a/linear.txt', 'a/library.json', 'b/b/deep/support.txt', 'b/b/linear.txt', 'b/library.json', 'c/library.json', 'c/vectors/linear.json', 'library.lock.json']);
	assert.equal(readFileSync(join(work, 'one/a/a/linear.txt'), 'utf8'), 'a 1.0.0 \u3042\n');
	// library.json is the Artifact entry itself.
	const tar = Buffer.from(served.get(pathOf('a', '1.0.0'))!).toString('latin1');
	assert.ok(tar.includes(one['a/library.json']));
	assert.ok(one['library.lock.json'].endsWith('}\n'));
	assert.deepEqual(Object.keys(JSON.parse(one['library.lock.json']).libraries), ['a', 'b']);
});

test('fetch: two Applications use different versions of one Library', async () => {
	assert.equal((await run('fetch', '--lock', writeLock('one.json', { a: '1.0.0' }), '--out', 'one', '--cache', 'cache')).code, 0);
	assert.equal((await run('fetch', '--lock', writeLock('two.json', { a: '1.1.0' }), '--out', 'two', '--cache', 'cache')).code, 0);
	assert.match(readFileSync(join(work, 'one/a/a/linear.txt'), 'utf8'), /^a 1\.0\.0/);
	assert.match(readFileSync(join(work, 'two/a/a/linear.txt'), 'utf8'), /^a 1\.1\.0/);
});

test('fetch: the cache replaces the download, is verified again, and is the only source of --offline', async () => {
	const lock = writeLock('lock.json', { a: '1.0.0' });
	await rejects(['fetch', '--lock', lock, '--out', 'none', '--cache', 'cache', '--offline'], /artifact missing a 1\.0\.0: .*--offline/);
	assertNoOutput('none');
	assert.equal((await run('fetch', '--lock', lock, '--out', 'online', '--cache', 'cache')).code, 0);
	const digest = sha256(served.get(pathOf('a', '1.0.0'))!);
	assert.deepEqual(readdirSync(join(work, 'cache')).sort(), [`${digest}.tar`, `${sha256(served.get(pathOf('c', '1.0.0'))!)}.tar`].sort());

	const requests = source.requests.length;
	assert.equal((await run('fetch', '--lock', lock, '--out', 'offline', '--cache', 'cache', '--offline')).code, 0);
	assert.equal((await run('fetch', '--lock', lock, '--out', 'cached', '--cache', 'cache')).code, 0);
	assert.equal(source.requests.length, requests);
	assert.deepEqual(tree(join(work, 'offline')), tree(join(work, 'online')));

	writeFileSync(join(work, 'cache', `${digest}.tar`), 'damaged');
	for (const mode of [[], ['--offline']]) {
		await rejects(['fetch', '--lock', lock, '--out', 'damaged', '--cache', 'cache', ...mode], /artifact sha256 mismatch a 1\.0\.0/);
		assertNoOutput('damaged');
	}
});

test('fetch: missing, changed and mismatching Artifacts are rejected without output', async () => {
	const lock = writeLock('lock.json', { a: '1.0.0', b: '1.0.0' });
	const original = served.get(pathOf('a', '1.0.0'))!;
	served.delete(pathOf('a', '1.0.0'));
	await rejects(['fetch', '--lock', lock, '--out', 'out', '--cache', 'cache'], /artifact missing a 1\.0\.0: .* answered 404/);
	const changed = original.slice();
	changed[600] ^= 1;
	served.set(pathOf('a', '1.0.0'), changed);
	await rejects(['fetch', '--lock', lock, '--out', 'out', '--cache', 'cache'], /artifact sha256 mismatch a 1\.0\.0/);
	assert.ok(!readdirSync(join(work, 'cache')).includes(`${sha256(changed)}.tar`));
	// The Lock has the digest of the served bytes, but they are another version / not the deterministic archive.
	served.set(pathOf('a', '1.0.0'), served.get(pathOf('a', '1.1.0'))!);
	await rejects(['fetch', '--lock', writeLock('version.json', { a: '1.0.0' }), '--out', 'out'], /manifest mismatch a 1\.0\.0: library\.json is a 1\.1\.0/);
	served.set(pathOf('a', '1.0.0'), changed);
	await rejects(['fetch', '--lock', writeLock('bytes.json', { a: '1.0.0' }), '--out', 'out'], /manifest mismatch a 1\.0\.0/);
	assertNoOutput('out');
});

test('fetch: Contract conflict, missing dependency, missing implementation and an invalid Lock are rejected', async () => {
	contract('2.0.0');
	library('d', '1.0.0', { implements: '2.0.0' });
	await rejects(['fetch', '--lock', writeLock('conflict.json', { a: '1.0.0', d: '1.0.0' }), '--out', 'out'], /contract version conflict c 1\.0\.0: a implements 1\.0\.0, d implements 2\.0\.0/);
	await rejects(['fetch', '--lock', writeLock('contract.json', { a: '1.0.0' }, undefined, '2.0.0'), '--out', 'out'], /contract not satisfied a 1\.0\.0/);
	await rejects(['fetch', '--lock', writeLock('dependency.json', { b: '1.0.0' }), '--out', 'out'], /missing dependency b 1\.0\.0: it depends on a \^1\.0\.0/);
	const lock = writeLock('lock.json', { a: '1.0.0' });
	await rejects(['fetch', '--lock', lock, '--out', 'out', '--require', 'a:Linear', '--require', 'a:Sin'], /^missing implementation a 1\.0\.0: the Library does not implement Sin$/m);
	assert.equal((await run('fetch', '--lock', lock, '--out', 'required', '--require', 'a:Linear')).code, 0);
	await rejects(['fetch', '--lock', writeLock('http.json', { a: '1.0.0' }, value => { value.source = 'http://localhost'; }), '--out', 'out'], /lock schema invalid: source/);
	await rejects(['fetch', '--lock', 'absent.json', '--out', 'out'], /absent\.json cannot be read/);
	assertNoOutput('out');
});

test('fetch: existing files are never overwritten', async () => {
	const lock = writeLock('lock.json', { a: '1.0.0' });
	for (const file of ['out/a/mine.txt', 'out/library.lock.json', 'out/c']) {
		mkdirSync(join(work, file, '..'), { recursive: true });
		writeFileSync(join(work, file), 'mine');
		await rejects(['fetch', '--lock', lock, '--out', 'out'], /existing files are not overwritten/);
		assert.deepEqual(tree(join(work, 'out')), { [file.slice('out/'.length)]: 'mine' });
		rmSync(join(work, 'out'), { recursive: true });
	}
	// Unrelated files and empty directories are no conflict.
	mkdirSync(join(work, 'out/a'), { recursive: true });
	writeFileSync(join(work, 'out/other.txt'), 'mine');
	assert.equal((await run('fetch', '--lock', lock, '--out', 'out')).code, 0);
	assert.deepEqual(readdirSync(join(work, 'out')).sort(), ['a', 'c', 'library.lock.json', 'other.txt']);
});

test('lock: records exactly the listed versions, and fetch accepts the result', async () => {
	const result = await run('lock', '--out', 'config/library.lock.json', '--source', source.url, 'b@1.0.0', 'a@1.0.0', 'c@1.0.0');
	assert.equal(result.code, 0, result.stderr);
	const text = readFileSync(join(work, 'config/library.lock.json'), 'utf8');
	const entry = (id: string) => ({ version: '1.0.0', sha256: sha256(served.get(pathOf(id, '1.0.0'))!) });
	assert.equal(text, `${JSON.stringify({ schema: 1, source: source.url, contracts: { c: entry('c') }, libraries: { a: entry('a'), b: entry('b') } }, null, 2)}\n`);
	assert.equal((await run('fetch', '--lock', 'config/library.lock.json', '--out', 'out')).code, 0);
	assert.equal(readFileSync(join(work, 'out/library.lock.json'), 'utf8'), text);
	// The Application updates its Lock with the same command.
	assert.equal((await run('lock', '--out', 'config/library.lock.json', '--source', source.url, 'a@1.1.0', 'c@1.0.0')).code, 0);
	assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(work, 'config/library.lock.json'), 'utf8')).libraries), ['a']);
});

test('lock: a missing dependency or Contract is rejected with the required range, and nothing is chosen for the user', async () => {
	await rejects(['lock', '--out', 'lock.json', '--source', source.url, 'b@1.0.0', 'c@1.0.0'], /missing dependency b 1\.0\.0: it depends on a \^1\.0\.0, which is not in the Lock/);
	await rejects(['lock', '--out', 'lock.json', '--source', source.url, 'a@1.0.0'], /missing dependency a 1\.0\.0: it implements c 1\.0\.0, but the Contract is not in the Lock \(required: the same MAJOR, not higher than 1\.0\.0\)/);
	await rejects(['lock', '--out', 'lock.json', '--source', source.url, 'a@9.0.0', 'c@1.0.0'], /artifact missing a 9\.0\.0/);
	assertNoOutput('lock.json');
});

test('lock --ledger: withdrawn and changed Artifacts are rejected, deprecated ones give a warning', async () => {
	const ledger = (status: string, digest = sha256(served.get(pathOf('a', '1.0.0'))!)) => JSON.stringify({
		schema: 1, releases: [{ id: 'a', version: '1.0.0', sha256: digest, status, reason: 'use 1.1.0' }, { id: 'c', version: '1.0.0', sha256: sha256(served.get(pathOf('c', '1.0.0'))!), status: 'active' }],
	});
	const lock = (location: string) => ['lock', '--out', 'lock.json', '--source', source.url, '--ledger', location, 'a@1.0.0', 'c@1.0.0'];
	writeFileSync(join(work, 'withdrawn.json'), ledger('withdrawn'));
	await rejects(lock('withdrawn.json'), /withdrawn a 1\.0\.0: use 1\.1\.0/);
	served.set('ledger.json', Buffer.from(ledger('withdrawn')));
	await rejects(lock(`${source.url}/ledger.json`), /withdrawn a 1\.0\.0/);
	writeFileSync(join(work, 'changed.json'), ledger('active', '0'.repeat(64)));
	await rejects(lock('changed.json'), /artifact sha256 mismatch a 1\.0\.0: the Ledger has 0/);
	await rejects(lock('absent.json'), /the Ledger absent\.json cannot be used/);
	assertNoOutput('lock.json');

	// An existing Lock still reproduces a withdrawn version: fetch reads no Ledger.
	assert.equal((await run('fetch', '--lock', writeLock('existing.json', { a: '1.0.0' }), '--out', 'out')).code, 0);

	writeFileSync(join(work, 'deprecated.json'), ledger('deprecated'));
	const result = await run(...lock('deprecated.json'));
	assert.equal(result.code, 0, result.stderr);
	assert.match(result.stderr, /warning: deprecated a 1\.0\.0: use 1\.1\.0/);
});

test('a wrong command line ends with 2', async () => {
	const lock = writeLock('lock.json', { a: '1.0.0' });
	const wrong: string[][] = [
		[], ['update'], ['fetch', '--out', 'out'], ['fetch', '--lock', lock], ['fetch', '--lock', lock, '--out', 'out', '--latest'], ['fetch', '--lock', lock, '--out', 'out', 'a@1.0.0'],
		['fetch', '--lock', lock, '--lock', lock, '--out', 'out'], ['fetch', '--lock', lock, '--out', 'out', '--offline'], ['fetch', '--lock', lock, '--out', 'out', '--require', 'Linear'],
		['lock', '--out', 'x.json'], ['lock', 'a@1.0.0'], ['lock', '--out', 'x.json', 'a'], ['lock', '--out', 'x.json', 'a@latest'], ['lock', '--out', 'x.json', 'a@^1.0.0'], ['lock', '--out', 'x.json', 'a@1.0.0', 'a@1.1.0'],
		['lock', '--out', 'x.json', '--source', 'http://localhost', 'a@1.0.0'], ['lock', '--out', 'x.json', '--source', 'https://user:secret@localhost', 'a@1.0.0'], ['lock', '--out', 'x.json', '--ledger', 'http://localhost/l.json', 'a@1.0.0'],
	];
	await Promise.all(wrong.map(args => rejects(args, /usage:/, 2)));
	assertNoOutput('out');
	assertNoOutput('x.json');
});

test('the built file is reproducible and imports Node.js standard modules only', async () => {
	const bytes = Buffer.from(await buildLibraryFetch());
	assert.ok(bytes.equals(readFileSync(tool)));
	const text = bytes.toString('utf8');
	assert.ok(!text.includes(process.cwd()));
	assert.deepEqual([...text.matchAll(/^import .* from "([^"]+)";$/gm)].map(match => match[1]).filter(name => !name.startsWith('node:')), []);
});
