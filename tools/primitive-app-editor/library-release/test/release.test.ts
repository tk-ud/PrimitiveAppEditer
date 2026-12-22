/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Library Release check tests (library.release-distribution)
 *  Specification SSOT: docs/primitive-app-editor/Library Release.md (8. Release Verification, 6.1 immutability)
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildLibraryFetch, loadRelease } from '../build.ts';
import { conformanceRunners, type IConformanceRunner, runConformance } from '../release/conformance.ts';
import { parseDartTest, parseMocha, parseNodeTest, parseTrx, reportProblems } from '../release/reports.ts';

const release = await loadRelease();
const { sha256 } = release;
const bundled = release.currentArtifacts(await buildLibraryFetch());

type Artifact = typeof bundled[number];
type Published = Parameters<typeof release.checkReleases>[0]['published'][number];

const entryOf = ({ id, version, sha256: digest }: Artifact) => ({ id, version, sha256: digest, status: 'active' });
const ledgerOf = (...artifacts: Artifact[]) => JSON.stringify({ schema: 1, releases: artifacts.map(entryOf) });
const tagOf = ({ id, version }: Artifact) => `lib-${id}-v${version}`;
const assetOf = ({ id, version }: Artifact) => `${id}-${version}.${id === 'library-fetch' ? 'mjs' : 'tar'}`;
const publishedOf = (artifact: Artifact, bytes = artifact.bytes): Published => ({ tag: tagOf(artifact), assets: [{ name: assetOf(artifact), download: async () => bytes }] });
const get = (id: string) => bundled.find(artifact => artifact.id === id)!;

/** The current artifact `id` with another version and optionally other files. */
function changed(id: string, version: string, edit: (content: string) => string = content => content): Artifact {
	const { manifest, files } = release.readReleaseArtifact(get(id).bytes, sha256);
	const { schema: _schema, files: _files, ...descriptor } = manifest;
	const bytes = release.buildReleaseArtifact({ ...descriptor, version }, files.map(file => ({ ...file, content: edit(file.content) })), sha256);
	return { id, version, sha256: sha256(bytes), bytes };
}
const withCurrent = (artifact: Artifact) => bundled.map(candidate => candidate.id === artifact.id ? artifact : candidate);

test('every Ledger entry without a tag is pending; a published one is verified and not pending', async () => {
	const all = await release.checkReleases({ ledger: ledgerOf(...bundled), current: bundled, published: [] });
	assert.deepEqual(all.problems, []);
	assert.deepEqual(all.pending.map(({ tag, asset }) => `${tag}/${asset}`), bundled.map(artifact => `${tagOf(artifact)}/${assetOf(artifact)}`));
	const rest = await release.checkReleases({ ledger: ledgerOf(...bundled), current: bundled, published: bundled.slice(0, -1).map(artifact => publishedOf(artifact)) });
	assert.deepEqual([rest.problems, rest.pending.map(({ id }) => id), rest.published.length], [[], ['library-fetch'], bundled.length - 1]);
	const empty = await release.checkReleases({ ledger: ledgerOf(), current: bundled, published: [] });
	assert.deepEqual([empty.problems, empty.pending], [[], []]);
});

test('immutability: a changed, removed, additional or unlisted published asset fails', async () => {
	const artifact = get('primitive-csharp');
	const problems = async (published: Published, ledger = ledgerOf(artifact)) => (await release.checkReleases({ ledger, current: bundled, published: [published] })).problems.join('\n');
	assert.match(await problems(publishedOf(artifact, new Uint8Array(3))), /the published asset has sha256 .*, the Ledger has/);
	assert.match(await problems({ tag: tagOf(artifact), assets: [] }), /must have the single asset primitive-csharp-1\.0\.0\.tar, but has \[\]/);
	assert.match(await problems({ tag: tagOf(artifact), assets: [...publishedOf(artifact).assets, { name: 'extra', download: async () => new Uint8Array() }] }), /single asset/);
	assert.match(await problems(publishedOf(artifact), ledgerOf()), /published but not in the Ledger/);
	assert.equal(await problems(publishedOf(artifact)), '');
});

test('the Ledger: a source change under a listed version, an entry that cannot be generated and a changed base entry fail', async () => {
	const problems = async (ledger: string, current = bundled, baseLedger?: string) => (await release.checkReleases({ ledger, baseLedger, current, published: [] })).problems.join('\n');
	const source = changed('primitive-csharp', '1.0.0', content => `${content}\n`);
	assert.match(await problems(ledgerOf(get('primitive-csharp')), withCurrent(source)), /primitive-csharp: version 1\.0\.0 is published .* raise the version/);
	const tool = { ...get('library-fetch'), sha256: '0'.repeat(64) };
	assert.match(await problems(ledgerOf(tool)), /library-fetch: version 1\.1\.0 is published .* raise the version/);
	assert.match(await problems(ledgerOf(changed('primitive-csharp', '0.9.0'))), /lib-primitive-csharp-v0\.9\.0 is not published and cannot be generated: the current version is 1\.0\.0/);
	assert.match(await problems(ledgerOf(), bundled, ledgerOf(get('primitive-csharp'))), /the entry was changed or removed/);
	assert.equal(await problems(ledgerOf(...bundled), bundled, ledgerOf(bundled[0])), '');
});

test('bump: an insufficient version bump and an empty Release fail', async () => {
	const check = (previous: Artifact, next: Artifact) => release.checkReleases({ ledger: ledgerOf(previous, next), current: withCurrent(next), published: [publishedOf(previous)] });
	const previous = get('function-contract');
	const removedCase = (content: string) => {
		const value = JSON.parse(content);
		return value.executor === 'Linear' ? JSON.stringify({ ...value, cases: value.cases.slice(1) }) : content;
	};
	assert.match((await check(previous, changed('function-contract', '1.0.1', removedCase))).problems.join('\n'), /function-contract 1\.0\.0 -> 1\.0\.1: .*require MAJOR .*removed/);
	assert.match((await check(previous, changed('function-contract', '1.0.1'))).problems.join('\n'), /same content/);
	const patch = await check(get('primitive-dart'), changed('primitive-dart', '1.0.1', content => `${content}\n`));
	assert.deepEqual([patch.problems, patch.pending.map(({ tag }) => tag), patch.bumps.length], [[], ['lib-primitive-dart-v1.0.1'], 1]);
});

test('the current versions must form a consistent Lock', async () => {
	const next = changed('primitive-csharp', '2.0.0');
	assert.match((await release.checkReleases({ ledger: ledgerOf(), current: withCurrent(next), published: [] })).problems.join('\n'), /dependency not satisfied runtime-csharp/);
});

test('publish: each pending item becomes one Release that is read back; existing tags are not touched', async () => {
	const store = new Map<string, Published>([[tagOf(bundled[0]), publishedOf(bundled[0])]]);
	const calls: string[] = [];
	const host = {
		published: async () => [...store.values()],
		publish: async (tag: string, asset: string, bytes: Uint8Array) => {
			calls.push(`${tag}/${asset}`);
			store.set(tag, { tag, assets: [{ name: asset, download: async () => bytes }] });
			return `https://example.invalid/${tag}`;
		},
	};
	const check = async () => release.checkReleases({ ledger: ledgerOf(bundled[0], bundled[1], bundled.at(-1)!), current: bundled, published: await host.published() });
	const log: string[] = [];
	await release.publishReleases(host, await check(), line => log.push(line));
	assert.deepEqual(calls, [bundled[1], bundled.at(-1)!].map(artifact => `${tagOf(artifact)}/${assetOf(artifact)}`));
	assert.equal(log.length, 2);
	await release.publishReleases(host, await check(), line => log.push(line));
	assert.equal(calls.length, 2);

	store.clear();
	await assert.rejects(release.publishReleases({ ...host, publish: async (tag, asset) => { store.set(tag, { tag, assets: [{ name: asset, download: async () => new Uint8Array() }] }); return ''; } }, await check(), () => { }), /reading it back/);
	await assert.rejects(release.publishReleases(host, { problems: ['x'], pending: [], published: [], bumps: [] }, () => { }), /not published/);
});

test('GitHub host: paging, drafts, tags without a Release, publish order and removal of a failed draft', async () => {
	const requests: string[] = [];
	let failUpload = false;
	const releases = [...Array(100).keys()].map(id => ({ id, tag_name: `v${id}`, draft: false, assets: [] as object[] }));
	const second = [{ id: 200, tag_name: 'lib-a-v1.0.0', draft: false, assets: [{ id: 7, name: 'a-1.0.0.tar' }] }, { id: 201, tag_name: 'lib-b-v1.0.0', draft: true, assets: [] }];
	const server = createServer(async (request, response) => {
		const chunks: Buffer[] = [];
		for await (const chunk of request) {
			chunks.push(chunk);
		}
		const url = new URL(request.url!, 'http://localhost');
		const body = Buffer.concat(chunks).toString();
		requests.push(`${request.method} ${url.pathname}${request.method === 'GET' ? '' : ` ${body}`}`);
		assert.equal(request.headers.authorization, 'Bearer token');
		const reply = (value: unknown, status = 200) => response.writeHead(status).end(JSON.stringify(value));
		const root = '/repos/o/r';
		if (request.method === 'GET' && url.pathname === `${root}/releases`) {
			reply(url.searchParams.get('page') === '1' ? releases : second);
		} else if (url.pathname === `${root}/git/matching-refs/tags/lib-`) {
			reply([{ ref: 'refs/tags/lib-a-v1.0.0' }, { ref: 'refs/tags/lib-orphan-v1.0.0' }]);
		} else if (url.pathname === `${root}/releases/assets/7`) {
			response.end('bytes');
		} else if (request.method === 'POST' && url.pathname === `${root}/releases`) {
			reply({ id: 300, upload_url: `http://${request.headers.host}/upload{?name,label}` }, 201);
		} else if (url.pathname === '/upload') {
			reply({}, failUpload ? 500 : 201);
		} else if (request.method === 'GET') {
			reply({ id: 300, draft: true });
		} else if (request.method === 'DELETE') {
			response.writeHead(204).end();
		} else {
			reply({ html_url: 'https://example.invalid/release' });
		}
	});
	await new Promise<void>(resolve => server.listen(0, 'localhost', resolve));
	try {
		const host = release.createGitHubReleaseHost({ api: `http://localhost:${(server.address() as AddressInfo).port}`, repository: 'o/r', token: 'token', commit: 'abc' });
		const published = await host.published();
		assert.deepEqual(published.map(({ tag, assets }) => [tag, assets.map(({ name }) => name)]), [['lib-a-v1.0.0', ['a-1.0.0.tar']], ['lib-orphan-v1.0.0', []]]);
		assert.equal(Buffer.from(await published[0].assets[0].download()).toString(), 'bytes');

		requests.length = 0;
		assert.equal(await host.publish('lib-c-v1.0.0', 'c-1.0.0.tar', Buffer.from('content'), 'notes'), 'https://example.invalid/release');
		assert.deepEqual(requests, [
			'POST /repos/o/r/releases {"tag_name":"lib-c-v1.0.0","target_commitish":"abc","name":"lib-c-v1.0.0","body":"notes","draft":true}',
			'POST /upload content',
			'PATCH /repos/o/r/releases/300 {"draft":false,"make_latest":"false"}',
		]);
		failUpload = true;
		await assert.rejects(host.publish('lib-c-v1.0.0', 'c-1.0.0.tar', Buffer.from('content'), 'notes'), /answered 500/);
		assert.equal(requests.at(-1), 'DELETE /repos/o/r/releases/300 ');
	} finally {
		server.closeAllConnections();
		server.close();
	}
});

test('runner reports: passed, failed, skipped and missing vector files', () => {
	// allow-any-unicode-next-line
	const mocha = parseMocha('  suite\n    \x1b[32m✔\x1b[0m Add: every case of vectors/add.json (x)\n    ✔ set.json: case (12ms)\n    1) bad\n\n  2 passing (3ms)\n  1 pending\n  1 failing\n');
	assert.deepEqual(mocha, { passed: ['Add: every case of vectors/add.json (x)', 'set.json: case'], failed: 1, skipped: 1 });
	assert.deepEqual(reportProblems(mocha, ['add.json', 'set.json', 'sin.json']), ['1 failed', '1 skipped', 'not executed: sin.json']);
	assert.deepEqual(reportProblems({ passed: ['subset.json'], failed: 0, skipped: 0 }, ['set.json']), ['not executed: set.json']);
	assert.deepEqual(reportProblems({ passed: ['x'], failed: 0, skipped: 0 }, []), ['no vector file']);
	// allow-any-unicode-next-line
	assert.deepEqual(parseNodeTest('✔ Gauge: vectors/gauge.json rendered (1.5ms)\nℹ fail 0\nℹ cancelled 0\nℹ skipped 1\nℹ todo 0\n'), { passed: ['Gauge: vectors/gauge.json rendered'], failed: 0, skipped: 1 });
	assert.throws(() => parseNodeTest(''), /no 'fail' count/);
	assert.deepEqual(parseTrx('<UnitTestResult testName="T(file: &quot;add.json&quot;)" outcome="Passed" /><UnitTestResult testName="F" outcome="Failed"><Output/></UnitTestResult><UnitTestResult testName="S" outcome="NotExecuted" />'),
		{ passed: ['T(file: "add.json")'], failed: 1, skipped: 1 });
	const dart = [
		{ type: 'testStart', test: { id: 1, name: 'loading' } }, { type: 'testDone', testID: 1, result: 'success', hidden: true, skipped: false },
		{ type: 'testStart', test: { id: 2, name: 'every case add.json' } }, { type: 'testDone', testID: 2, result: 'success', hidden: false, skipped: false },
		{ type: 'testStart', test: { id: 3, name: 's' } }, { type: 'testDone', testID: 3, result: 'success', hidden: false, skipped: true },
		{ type: 'testStart', test: { id: 4, name: 'f' } }, { type: 'testDone', testID: 4, result: 'error', hidden: false, skipped: false },
	];
	assert.deepEqual(parseDartTest(dart.map(event => JSON.stringify(event)).join('\n')), { passed: ['every case add.json'], failed: 1, skipped: 1 });
});

test('a missing toolchain, a failing runner and a Library without a runner are problems', async () => {
	const logs = mkdtempSync(join(tmpdir(), 'pae-conformance-'));
	try {
		const base: IConformanceRunner = { libraries: ['a'], name: 'a', vectors: ['rendererLibrary/vectors'], directory: logs, commands: () => [['pae-no-such-toolchain']], report: parseMocha };
		assert.match((await runConformance(['a'], logs, [base])).join(), /^a: not executed: .*ENOENT/);
		assert.deepEqual(await runConformance(['a', 'b'], logs, [{ ...base, commands: () => [[process.execPath, '-e', 'process.exit(3)']] }]), ['b: no conformance runner', `a: ${process.execPath} ended with 3`]);
		assert.deepEqual(await runConformance(['a'], logs, [{ ...base, commands: () => [[process.execPath, '-e', '']] }]), ['a: not executed: gauge.json, sprite.json, text.json']);
	} finally {
		rmSync(logs, { recursive: true, force: true });
	}
	assert.deepEqual(release.libraryReleaseRegistry.libraries.map(({ id }) => id).filter(id => !conformanceRunners.some(({ libraries }) => libraries.includes(id))), []);
});
