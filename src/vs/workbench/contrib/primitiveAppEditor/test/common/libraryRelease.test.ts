/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Library Release tests (library.release-registry)
 *  Specification SSOT: docs/primitive-app-editor/Library Release.md (3. Version Model, 4. Registry / Ledger, 5. Release Artifact, 6.2 Library Lock)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { hostLibraryResources } from '../../common/hostLibrary/hostLibraryResources.js';
import { buildReleaseArtifact, IReleaseArtifact, IReleaseDescriptor, IReleaseFile, readReleaseArtifact } from '../../common/libraryRelease/artifact.js';
import { checkReleaseBump, ReleaseChange } from '../../common/libraryRelease/bump.js';
import { buildBundledReleases, bundledLockArtifact, bundledReleaseContext, validateBundledReleases } from '../../common/libraryRelease/bundledRelease.js';
import { IReleaseLedgerEntry, parseReleaseLedger, ReleaseStatus, validateLedgerAppendOnly, validateReleaseLedger } from '../../common/libraryRelease/ledger.js';
import { releaseLedgerSource } from '../../common/libraryRelease/libraryReleaseResources.js';
import { ILibraryLock, LIBRARY_LOCK_DEFAULT_SOURCE, LibraryLockRejectKind, LibraryLockResult, parseLibraryLock, resolveLibraryLock } from '../../common/libraryRelease/lock.js';
import { buildRegisteredArtifact, ILibraryReleaseContext, ILibraryReleaseRegistry, IReleaseLibraryEntry, libraryReleaseRegistry, validateLibraryReleaseRegistry } from '../../common/libraryRelease/registry.js';
import { compareCodePoints, compareLibraryVersions, LibraryReleaseError, libraryVersionInRange, parseLibraryRange, parseLibraryVersion, parseStrictJson, satisfiesContract } from '../../common/libraryRelease/support.js';
import { primitiveLibraryResources } from '../../common/primitiveLibrary/primitiveLibraryResources.js';
import { rendererLibraryResources } from '../../common/rendererLibrary/rendererLibraryResources.js';
import { runtimeLibraryResources } from '../../common/runtimeLibrary/runtimeLibraryResources.js';
import { sha256Hex } from '../../common/sha256.js';
import { storageLibraryResources } from '../../common/storageLibrary/storageLibraryResources.js';

const ascii = (bytes: Uint8Array) => Array.from(bytes, byte => String.fromCharCode(byte)).join('');
const encode = (text: string) => new TextEncoder().encode(text);

function assertRejects(run: () => unknown, message: RegExp): void {
	let thrown: unknown;
	try {
		run();
	} catch (error) {
		thrown = error;
	}
	assert.ok(thrown instanceof LibraryReleaseError, `expected a LibraryReleaseError matching ${message}, got ${thrown}`);
	assert.match(thrown.message, message);
}

const libraryDescriptor: IReleaseDescriptor = {
	id: 'primitive-csharp', kind: 'function', version: '1.0.0', language: 'csharp', environments: ['dotnet'],
	implements: { contract: 'function-contract', version: '1.0.0' }, depends_on: {},
	symbols: [{ executor: 'Sin', path: 'csharp/Sin.cs', symbol: 'Sin' }, { executor: 'Linear', path: 'csharp/Linear.cs', symbol: 'Linear' }],
};
const libraryFiles: readonly IReleaseFile[] = [
	{ path: 'csharp/Sin.cs', content: 'sin' },
	{ path: 'csharp/Linear.cs', content: 'linear \u03a3' },
];

suite('Primitive App Editor - Library Release: version model', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('version format, order, range and satisfies', () => {
		assert.deepStrictEqual(parseLibraryVersion('10.0.3'), [10, 0, 3]);
		for (const invalid of ['1.0', '1.0.0.0', '01.0.0', '1.0.0-beta', '1.0.0+1', 'v1.0.0', '1.0.0\n', '', '99999999999999999999.0.0', 1, undefined]) {
			assert.strictEqual(parseLibraryVersion(invalid), undefined, String(invalid));
		}
		assert.ok(compareLibraryVersions([1, 10, 0], [1, 9, 9]) > 0);
		for (const invalid of ['1.0.0', '*', 'latest', '~1.0.0', '^1.0', '^1.0.0 || ^2.0.0', '>=1.0.0']) {
			assert.strictEqual(parseLibraryRange(invalid), undefined, invalid);
		}
		assert.deepStrictEqual(
			['1.2.3', '1.10.0', '1.2.2', '2.0.0'].map(version => libraryVersionInRange(version, '^1.2.3')),
			[true, true, false, false]);
		const implemented = { contract: 'function-contract', version: '1.2.0' };
		assert.deepStrictEqual(
			['1.0.0', '1.2.0', '1.2.1', '1.3.0', '0.9.0', '2.0.0'].map(version => satisfiesContract(implemented, 'function-contract', version)),
			[true, true, false, false, false, false]);
		assert.strictEqual(satisfiesContract(implemented, 'runtime-contract', '1.0.0'), false);
	});

	test('code point order and duplicate JSON keys', () => {
		// U+FF5E sorts after U+1F600 in UTF-16 code units, but before it in code points.
		assert.ok(compareCodePoints('\uff5e', '\u{1f600}') < 0);
		assert.ok(compareCodePoints('a', 'ab') < 0);
		assert.deepStrictEqual(parseStrictJson('{"a":{"b":1},"b":[{"b":"{\\"b\\":"},{"b":2}]}'), { a: { b: 1 }, b: [{ b: '{"b":' }, { b: 2 }] });
		assertRejects(() => parseStrictJson('{"a":{"b":1,"\\u0062" : 2}}'), /duplicate key 'b'/);
		assertRejects(() => parseStrictJson('{'), /not valid JSON/);
	});
});

suite('Primitive App Editor - Library Release: Artifact', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('ustar entry order, header values and library.json', () => {
		const tar = buildReleaseArtifact(libraryDescriptor, libraryFiles, sha256Hex);
		const manifest = [
			'{', '  "schema": 1,', '  "id": "primitive-csharp",', '  "kind": "function",', '  "version": "1.0.0",', '  "language": "csharp",',
			'  "environments": [', '    "dotnet"', '  ],',
			'  "implements": {', '    "contract": "function-contract",', '    "version": "1.0.0"', '  },', '  "depends_on": {},',
			'  "symbols": [',
			'    {', '      "executor": "Linear",', '      "path": "csharp/Linear.cs",', '      "symbol": "Linear"', '    },',
			'    {', '      "executor": "Sin",', '      "path": "csharp/Sin.cs",', '      "symbol": "Sin"', '    }',
			'  ],',
			'  "files": [',
			'    {', '      "path": "csharp/Linear.cs",', `      "sha256": "${sha256Hex(encode('linear \u03a3'))}"`, '    },',
			'    {', '      "path": "csharp/Sin.cs",', `      "sha256": "${sha256Hex(encode('sin'))}"`, '    }',
			'  ]', '}', '',
		].join('\n');
		const headers: object[] = [];
		const contents: string[] = [];
		let offset = 0;
		while (tar[offset] !== 0) {
			const header = tar.subarray(offset, offset + 512);
			const field = (start: number, length: number) => ascii(header.subarray(start, start + length));
			const checksum = header.reduce((sum, byte, i) => sum + (i >= 148 && i < 156 ? 0x20 : byte), 0);
			assert.strictEqual(field(148, 8), `${checksum.toString(8).padStart(6, '0')}\0 `);
			const size = parseInt(field(124, 11), 8);
			headers.push({
				name: field(0, 100).replace(/\0+$/, ''), mode: field(100, 8), uid: field(108, 8), gid: field(116, 8), mtime: field(136, 12),
				type: field(156, 1), magic: field(257, 8), owner: field(265, 64).replace(/\0+$/, ''), prefix: field(345, 167).replace(/\0+$/, ''),
			});
			contents.push(new TextDecoder().decode(tar.subarray(offset + 512, offset + 512 + size)));
			offset += 512 + Math.ceil(size / 512) * 512;
		}
		const common = { mode: '0000644\0', uid: '0000000\0', gid: '0000000\0', mtime: '00000000000\0', type: '0', magic: 'ustar\x0000', owner: '', prefix: '' };
		assert.deepStrictEqual(headers, ['library.json', 'csharp/Linear.cs', 'csharp/Sin.cs'].map(name => ({ name, ...common })));
		assert.deepStrictEqual(contents, [manifest, 'linear \u03a3', 'sin']);
		assert.strictEqual(tar.length, offset + 1024);
		assert.ok(tar.subarray(offset).every(byte => byte === 0));
	});

	test('the bytes do not depend on the input order and round-trip', () => {
		const tar = buildReleaseArtifact(libraryDescriptor, libraryFiles, sha256Hex);
		const reversed = buildReleaseArtifact({ ...libraryDescriptor, symbols: [...libraryDescriptor.symbols!].reverse() }, [...libraryFiles].reverse(), sha256Hex);
		assert.deepStrictEqual(reversed, tar);
		const read = readReleaseArtifact(tar, sha256Hex);
		assert.deepStrictEqual(read.files, [libraryFiles[1], libraryFiles[0]]);
		assert.strictEqual(read.manifest.id, 'primitive-csharp');
	});

	test('long paths use the ustar prefix; invalid paths and manifests are rejected', () => {
		const contract: IReleaseDescriptor = { id: 'x-contract', kind: 'contract', version: '1.0.0' };
		const long = `${'d'.repeat(90)}/${'f'.repeat(60)}.json`;
		assert.strictEqual(readReleaseArtifact(buildReleaseArtifact(contract, [{ path: long, content: '{}' }], sha256Hex), sha256Hex).files[0].path, long);
		for (const path of ['../a', '/a', 'a//b', 'a/./b', 'a\\b', 'C:/a', '', 'a/', '\u03a3', 'library.json', 'f'.repeat(101)]) {
			assertRejects(() => buildReleaseArtifact(contract, [{ path, content: '' }], sha256Hex), /path/);
		}
		assertRejects(() => buildReleaseArtifact(contract, [{ path: 'a', content: '' }, { path: 'a', content: '' }], sha256Hex), /not unique/);
		assertRejects(() => buildReleaseArtifact(contract, [], sha256Hex), /no file/);
		assertRejects(() => buildReleaseArtifact({ ...contract, version: '1.0' }, libraryFiles, sha256Hex), /version/);
		assertRejects(() => buildReleaseArtifact({ ...contract, language: 'csharp' }, libraryFiles, sha256Hex), /Library key 'language'/);
		assertRejects(() => buildReleaseArtifact({ ...libraryDescriptor, kind: 'other' }, libraryFiles, sha256Hex), /kind/);
		assertRejects(() => buildReleaseArtifact({ ...libraryDescriptor, depends_on: { a: '*' } }, libraryFiles, sha256Hex), /depends_on/);
		assertRejects(() => buildReleaseArtifact({ ...libraryDescriptor, implements: undefined }, libraryFiles, sha256Hex), /implements/);
		assertRejects(() => buildReleaseArtifact(libraryDescriptor, libraryFiles.slice(1), sha256Hex), /symbol of Sin/);
	});

	test('an archive that is not the deterministic one is rejected on read', () => {
		const tar = buildReleaseArtifact(libraryDescriptor, libraryFiles, sha256Hex);
		const change = (edit: (bytes: Uint8Array) => void) => { const copy = tar.slice(); edit(copy); return copy; };
		assertRejects(() => readReleaseArtifact(change(bytes => { bytes[146] = 0x31; }), sha256Hex), /deterministic/); // mtime
		assertRejects(() => readReleaseArtifact(change(bytes => { bytes[bytes.length - 1] = 1; }), sha256Hex), /deterministic/);
		assertRejects(() => readReleaseArtifact(change(bytes => { bytes[bytes.length - 1024 - 512] = 0x58; }), sha256Hex), /deterministic/); // file content
		assertRejects(() => readReleaseArtifact(change(bytes => { bytes[bytes.length - 1024 - 512] = 0xff; }), sha256Hex), /not UTF-8/);
		assertRejects(() => readReleaseArtifact(tar.subarray(0, 600), sha256Hex), /truncated/);
		assertRejects(() => readReleaseArtifact(encode('x'.repeat(600)), sha256Hex), /ustar/);
		assertRejects(() => readReleaseArtifact(new Uint8Array(1024), sha256Hex), /first Artifact entry/);
	});
});

suite('Primitive App Editor - Library Release: Registry and Ledger', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const context = bundledReleaseContext();

	test('the Registry and the Ledger of this Editor are valid', () => {
		assert.deepStrictEqual(validateBundledReleases(), []);
		assert.deepStrictEqual(
			libraryReleaseRegistry.libraries.map(({ id, kind, language, framework, implements: { contract }, depends_on }) => [id, kind, language ?? framework, contract, ...Object.keys(depends_on)]),
			[
				['primitive-typescript', 'function', 'typescript', 'function-contract'],
				['primitive-csharp', 'function', 'csharp', 'function-contract'],
				['primitive-dart', 'function', 'dart', 'function-contract'],
				['runtime-typescript', 'runtime', 'typescript', 'runtime-contract', 'primitive-typescript'],
				['runtime-csharp', 'runtime', 'csharp', 'runtime-contract', 'primitive-csharp'],
				['renderer-projection-typescript', 'renderer', 'typescript', 'renderer-contract'],
				['renderer-react', 'renderer', 'react', 'renderer-contract', 'renderer-projection-typescript'],
				['storage-port-csharp', 'storage', 'csharp', 'storage-contract'],
				['storage-postgresql-csharp', 'storage', 'csharp', 'storage-contract', 'storage-port-csharp'],
				['storage-dynamodb-csharp', 'storage', 'csharp', 'storage-contract', 'storage-port-csharp'],
				['host-aspnetcore-csharp', 'host', 'csharp', 'host-contract', 'runtime-csharp', 'storage-port-csharp'],
				['host-lambda-csharp', 'host', 'csharp', 'host-contract', 'host-aspnetcore-csharp', 'storage-port-csharp'],
				['host-browser-typescript', 'host', 'typescript', 'host-contract', 'runtime-typescript'],
			]);
	});

	test('the Artifacts carry exactly the Library Resource / Contract data and are reproducible', () => {
		const releases = buildBundledReleases();
		const again = buildBundledReleases();
		const read = (id: string) => readReleaseArtifact(releases.get(id)!.bytes, sha256Hex);
		const resource = (resources: readonly IReleaseFile[], directory: string) => resources.filter(({ path }) => path.startsWith(`${directory}/`)).map(({ path, content }) => ({ path, content }));
		const expected: Record<string, readonly IReleaseFile[]> = {
			'primitive-typescript': resource(primitiveLibraryResources, 'typescript'),
			'primitive-csharp': resource(primitiveLibraryResources, 'csharp'),
			'primitive-dart': resource(primitiveLibraryResources, 'dart'),
			'runtime-typescript': resource(runtimeLibraryResources, 'typescript'),
			'runtime-csharp': resource(runtimeLibraryResources, 'csharp'),
			'renderer-projection-typescript': resource(rendererLibraryResources, 'projection/typescript'),
			'renderer-react': resource(rendererLibraryResources, 'presentation/react'),
			'storage-port-csharp': resource(storageLibraryResources, 'port/csharp'),
			'storage-postgresql-csharp': resource(storageLibraryResources, 'postgresql/csharp'),
			'storage-dynamodb-csharp': resource(storageLibraryResources, 'dynamodb'),
			'host-aspnetcore-csharp': resource(hostLibraryResources, 'aspnetcore/csharp'),
			'host-lambda-csharp': resource(hostLibraryResources, 'lambda/csharp'),
			'host-browser-typescript': resource(hostLibraryResources, 'web/typescript'),
		};
		for (const [id, files] of Object.entries(expected)) {
			assert.ok(files.length > 0, id);
			assert.deepStrictEqual(read(id).files, files, id);
			assert.ok(!files.some(({ path }) => /vectors|conformance/i.test(path)), id);
		}
		for (const [id, release] of releases) {
			assert.strictEqual(again.get(id)!.sha256, release.sha256, id);
			assert.strictEqual(release.version, ['runtime-contract', 'runtime-typescript', 'runtime-csharp'].includes(id) ? '1.1.0' : '1.0.0', id);
		}
		assert.deepStrictEqual(['function-contract', 'runtime-contract', 'renderer-contract', 'storage-contract'].map(id => {
			const { manifest, files } = read(id);
			return [Object.keys(manifest).join(), files.length, files[0].path, files.slice(1).every(({ path }) => path.startsWith('vectors/'))];
		}), [
			['schema,id,kind,version,files', 33, 'contract.json', true],
			['schema,id,kind,version,files', 7, 'vectors/load-reject.json', true],
			['schema,id,kind,version,files', 4, 'contract.json', true],
			['schema,id,kind,version,files', 5, 'contract.json', true],
		]);
		assert.deepStrictEqual(read('host-contract').files.map(({ path }) => path), ['contract.json', 'persistence-vectors/scope.json', 'persistence-vectors/storage.json', 'vectors/load.json']);
		// Only a Library with an SDK has external_dependencies; the others keep the manifest of the published versions.
		assert.deepStrictEqual([...releases.keys()].filter(id => Object.hasOwn(read(id).manifest, 'external_dependencies')), ['storage-postgresql-csharp', 'storage-dynamodb-csharp', 'host-lambda-csharp']);
		assert.deepStrictEqual([read('host-lambda-csharp').manifest.external_dependencies, read('host-lambda-csharp').manifest.environments], [{ 'Amazon.Lambda.AspNetCoreServer.Hosting': '2.2.1' }, ['aws-lambda']]);
		assert.deepStrictEqual(read('storage-dynamodb-csharp').manifest.external_dependencies, { 'AWSSDK.DynamoDBv2': '4.0.110' });
		assert.ok(read('storage-dynamodb-csharp').files.some(({ path }) => path === 'dynamodb/tables.json'));
		assert.deepStrictEqual([read('storage-postgresql-csharp').manifest.external_dependencies, read('storage-postgresql-csharp').manifest.environments], [{ Npgsql: '8.0.3' }, undefined]);
		assert.deepStrictEqual([read('host-browser-typescript').manifest.environments, read('host-browser-typescript').manifest.symbols], [['browser'], []]);
		assert.strictEqual(read('primitive-dart').manifest.symbols!.length, 32);
		assert.deepStrictEqual(read('renderer-react').manifest.symbols![0], { executor: 'Gauge', path: 'presentation/react/gauge.tsx', symbol: 'GaugeRenderer' });
		assert.deepStrictEqual(read('runtime-csharp').manifest.symbols, []);
	});

	function diagnose(change: { contracts?: ILibraryReleaseRegistry['contracts']; library?: Partial<IReleaseLibraryEntry>; libraries?: readonly IReleaseLibraryEntry[]; context?: Partial<ILibraryReleaseContext> }): string[] {
		// `library` changes runtime-csharp.
		const libraries = change.libraries ?? libraryReleaseRegistry.libraries.map(entry => entry.id === 'runtime-csharp' ? { ...entry, ...change.library } : entry);
		return validateLibraryReleaseRegistry({ contracts: change.contracts ?? libraryReleaseRegistry.contracts, libraries }, { ...context, ...change.context }).map(({ id, message }) => `${id}: ${message}`);
	}

	test('Registry Validate reports every violation', () => {
		const { contracts, libraries } = libraryReleaseRegistry;
		assert.deepStrictEqual(diagnose({}), []);
		assert.deepStrictEqual(diagnose({ contracts: [...contracts, contracts[0]] }), ['function-contract: id is not unique']);
		assert.match(diagnose({ library: { version: '1.0' } }).join(), /runtime-csharp: version '1.0' is not/);
		assert.match(diagnose({ library: { kind: 'other' } }).join(), /kind 'other' is not one of.*kind 'other' differs/);
		assert.match(diagnose({ library: { language: 'java' } }).join(), /language 'java' differs from the existing Registry value 'csharp'/);
		assert.match(diagnose({ library: { framework: 'react' } }).join(), /framework 'react' differs/);
		assert.match(diagnose({ library: { implements: { contract: 'none', version: '1.0.0' } } }).join(), /contract 'none' is not registered/);
		assert.match(diagnose({ library: { implements: { contract: 'runtime-contract', version: '1' } } }).join(), /implemented version '1'/);
		for (const version of ['1.1.1', '2.0.0', '0.9.0']) {
			assert.match(diagnose({ library: { implements: { contract: 'runtime-contract', version } } }).join(), /outside the current 1\.1\.0/, version);
		}
		assert.match(diagnose({ library: { depends_on: { none: '^1.0.0' } } }).join(), /dependency 'none' is not a registered Library/);
		for (const range of ['1.0.0', '*', 'latest', '^1.0.0 || ^2.0.0']) {
			assert.match(diagnose({ library: { depends_on: { 'primitive-csharp': range } } }).join(), /is not \^X\.Y\.Z/, range);
		}
		assert.match(diagnose({ library: { depends_on: { 'primitive-csharp': '^1.1.0' } } }).join(), /primitive-csharp 1\.0\.0 is outside \^1\.1\.0/);
		assert.deepStrictEqual(
			diagnose({ libraries: libraries.map(entry => entry.id === 'primitive-csharp' ? { ...entry, depends_on: { 'runtime-csharp': '^1.0.0' } } : entry) }),
			['primitive-csharp: dependency cycle', 'runtime-csharp: dependency cycle']);
		const withHost = (change: Partial<IReleaseLibraryEntry>) => diagnose({ libraries: libraries.map(entry => entry.id === 'host-aspnetcore-csharp' ? { ...entry, ...change } : entry) });
		assert.deepStrictEqual(withHost({ depends_on: { 'runtime-csharp': '^1.0.0' } }), [`host-aspnetcore-csharp: depends_on 'runtime-csharp' differs from the existing Registry value 'runtime-csharp, storage-port-csharp'`]);
		assert.deepStrictEqual(diagnose({ libraries: libraries.filter(({ id }) => id !== 'host-lambda-csharp') }), ['host-lambda-csharp: language / framework of the existing Registries has no Library']);
		assert.match(diagnose({ library: { resource: 'runtimeLibrary/java' } }).join(), /resource 'runtimeLibrary\/java' does not exist/);
		assert.match(diagnose({ contracts: [...contracts.slice(1), { ...contracts[0], sources: ['primitiveLibrary/none.json'] }] }).join(), /source 'primitiveLibrary\/none\.json' does not exist/);
		assert.match(diagnose({ contracts: [...contracts.slice(1), { ...contracts[0], sources: [] }] }).join(), /no sources/);
		assert.deepStrictEqual(diagnose({ libraries: libraries.filter(({ id }) => id !== 'primitive-dart') }), ['primitive-dart: language / framework of the existing Registries has no Library']);
		assert.deepStrictEqual(diagnose({ context: { identities: context.identities.filter(({ id }) => id !== 'primitive-dart') } }), ['primitive-dart: Library has no language / framework in the existing Registries']);
		assert.match(diagnose({ context: { librarySources: [...context.librarySources, { path: 'runtimeLibrary/csharp/vectors/a.json', content: '{}' }] } }).join(), /contains vectors/);
		assert.match(diagnose({ context: { librarySources: context.librarySources.filter(({ path }) => path !== 'primitiveLibrary/csharp/Sin.cs') } }).join(), /symbol of Sin is in 'csharp\/Sin\.cs'/);
	});

	test('Ledger Validate: a source change under a published version fails until the version is raised', () => {
		const digest = (sourceContext: ILibraryReleaseContext, registry = libraryReleaseRegistry) => registry.libraries.map(({ id, version }) => ({ id, version, sha256: sha256Hex(buildRegisteredArtifact(registry, id, sourceContext, sha256Hex)) }));
		const ledger: IReleaseLedgerEntry[] = digest(context).map(release => ({ ...release, status: ReleaseStatus.Active }));
		assert.deepStrictEqual(validateReleaseLedger(ledger, digest(context)), []);

		const changed = { ...context, librarySources: context.librarySources.map(source => source.path === 'primitiveLibrary/dart/sin.dart' ? { ...source, content: `${source.content}\n` } : source) };
		const diagnostics = validateReleaseLedger(ledger, digest(changed));
		assert.deepStrictEqual(diagnostics.map(({ id }) => id), ['primitive-dart']);
		assert.match(diagnostics[0].message, /raise the version/);

		const raised = { ...libraryReleaseRegistry, libraries: libraryReleaseRegistry.libraries.map(entry => entry.id === 'primitive-dart' ? { ...entry, version: '1.0.1' } : entry) };
		assert.deepStrictEqual(validateReleaseLedger(ledger, digest(changed, raised)), []);
		assert.match(validateReleaseLedger([...ledger, ledger[0]], []).map(({ message }) => message).join(), /not unique/);
	});

	test('runtime-contract 1.1.0 only adds the Null Base State cases to the published 1.0.0', () => {
		const published = parseReleaseLedger(releaseLedgerSource).find(({ id, version }) => id === 'runtime-contract' && version === '1.0.0')!;
		const before = buildRegisteredArtifact(
			{ ...libraryReleaseRegistry, contracts: libraryReleaseRegistry.contracts.map(entry => entry.id === 'runtime-contract' ? { ...entry, version: '1.0.0' } : entry) },
			'runtime-contract', { ...context, contractSources: context.contractSources.filter(({ path }) => path !== 'runtimeLibrary/vectors/null-base.json') }, sha256Hex);
		assert.strictEqual(sha256Hex(before), published.sha256, 'the published cases are unchanged');
		const bump = checkReleaseBump(readReleaseArtifact(before, sha256Hex), readReleaseArtifact(buildBundledReleases().get('runtime-contract')!.bytes, sha256Hex));
		assert.deepStrictEqual([bump.ok, bump.required, bump.actual], [true, ReleaseChange.Minor, ReleaseChange.Minor]);
		assert.ok(bump.changes.length > 0 && bump.changes.every(change => /^MINOR: vectors\/null-base\.json /.test(change)), bump.changes.join());
	});

	test('Ledger format and append-only rule', () => {
		const entry: IReleaseLedgerEntry = { id: 'primitive-dart', version: '1.0.0', sha256: 'a'.repeat(64), status: ReleaseStatus.Active };
		const parse = (releases: unknown) => parseReleaseLedger(JSON.stringify({ schema: 1, releases }));
		assert.deepStrictEqual(parse([entry]), [entry]);
		assert.ok(parseReleaseLedger(releaseLedgerSource));
		for (const invalid of [{ status: 'removed' }, { version: '1' }, { sha256: 'A'.repeat(64) }, { id: 'X' }, { reason: 1 }, { extra: 1 }]) {
			assertRejects(() => parse([{ ...entry, ...invalid }]), /releases\[0\]/);
		}
		assertRejects(() => parseReleaseLedger('[]'), /Ledger is not/);

		const appendOnly = (previous: IReleaseLedgerEntry[], next: IReleaseLedgerEntry[]) => validateLedgerAppendOnly(previous, next).map(({ message }) => message).join();
		const withdrawn = { ...entry, status: ReleaseStatus.Withdrawn, reason: 'broken' };
		assert.strictEqual(appendOnly([entry], [withdrawn, { ...entry, version: '1.0.1' }]), '');
		assert.strictEqual(appendOnly([withdrawn], [{ ...withdrawn, reason: 'broken; use 1.0.1' }]), '');
		assert.match(appendOnly([entry], []), /changed or removed/);
		assert.match(appendOnly([entry], [{ ...entry, sha256: 'b'.repeat(64) }]), /changed or removed/);
		assert.match(appendOnly([withdrawn], [{ ...withdrawn, status: ReleaseStatus.Active }]), /cannot return to active/);
		assert.match(appendOnly([withdrawn], [{ ...withdrawn, reason: undefined }]), /reason/);
	});
});

suite('Primitive App Editor - Library Release: version bump', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const release = (descriptor: IReleaseDescriptor, files: readonly IReleaseFile[]): IReleaseArtifact => readReleaseArtifact(buildReleaseArtifact(descriptor, files, sha256Hex), sha256Hex);

	const linear = {
		executor: 'Linear', name: 'linear', formula: 'y = ax + b', input: [{ name: 'x', kind: 'double' }], constructor: [],
		parameters: [{ name: 'a', kind: 'double', default: 1 }, { name: 'b', kind: 'double', default: 0 }], output: { kind: 'double' }, kindVariables: { T: ['double'] },
	};
	const sprite = { executor: 'Sprite', name: 'sprite', inputs: [{ name: 'scale', kind: 'double' }], projection: { kind: 'sprite', defaults: { scale: 1 } }, assetKinds: ['image'], presentation: 'text' };
	const cases = [{ name: 'one', covers: ['a'], input: { x: 1 }, expect: { value: 1 } }, { name: 'zero', input: { x: 0 }, expect: { value: 0 } }];

	function contractRelease(version: string, executors: readonly object[], vectors: readonly object[], shared: object = {}): IReleaseArtifact {
		return release({ id: 'x-contract', kind: 'contract', version }, [
			{ path: 'contract.json', content: JSON.stringify({ ...shared, executors }) },
			{ path: 'vectors/linear.json', content: JSON.stringify({ executor: 'Linear', cases: vectors }) },
		]);
	}
	const required = (previous: IReleaseArtifact, next: IReleaseArtifact) => checkReleaseBump(previous, next).required;
	const contractChange = (executors: readonly object[], vectors: readonly object[] = cases, shared: object = {}) =>
		required(contractRelease('1.0.0', [linear, sprite], cases), contractRelease('2.0.0', executors, vectors, shared));

	test('Contract vectors', () => {
		const vectors = (list: readonly object[]) => contractChange([linear, sprite], list);
		assert.strictEqual(vectors([cases[0]]), ReleaseChange.Major, 'case removed');
		assert.strictEqual(vectors([cases[0], { ...cases[1], expect: { value: 1 } }]), ReleaseChange.Major, 'expect changed');
		assert.strictEqual(vectors([cases[0], { ...cases[1], input: { x: 2 } }]), ReleaseChange.Major, 'condition changed');
		assert.strictEqual(vectors([...cases, { ...cases[0], name: 'new' }]), ReleaseChange.Minor, 'case added');
		assert.strictEqual(vectors([cases[1], cases[0]]), ReleaseChange.Patch, 'order only');
		assert.strictEqual(vectors([{ ...cases[0], covers: ['b'] }, cases[1]]), ReleaseChange.Patch, 'coverage note only');
		assertRejects(() => vectors([...cases, cases[0]]), /without a unique name/);
	});

	test('Contract data', () => {
		const changed = (value: object) => contractChange([{ ...linear, ...value }, sprite]);
		assert.strictEqual(contractChange([linear]), ReleaseChange.Major, 'executor removed');
		assert.strictEqual(contractChange([linear, sprite, { ...linear, executor: 'Sin' }]), ReleaseChange.Minor, 'executor added');
		assert.strictEqual(changed({ formula: 'y = a * x + b' }), ReleaseChange.Patch, 'description');
		assert.strictEqual(changed({ parameters: [linear.parameters[0]] }), ReleaseChange.Major, 'parameter removed');
		assert.strictEqual(changed({ parameters: [linear.parameters[0], { name: 'b', kind: 'double', default: 1 }] }), ReleaseChange.Major, 'default changed');
		assert.strictEqual(changed({ parameters: [linear.parameters[1], linear.parameters[0]] }), ReleaseChange.Major, 'order changed');
		assert.strictEqual(changed({ parameters: [...linear.parameters, { name: 'c', kind: 'double', default: 0 }] }), ReleaseChange.Minor, 'parameter with default');
		assert.strictEqual(changed({ parameters: [...linear.parameters, { name: 'c', kind: 'double' }] }), ReleaseChange.Major, 'parameter without default');
		assert.strictEqual(changed({ input: [{ name: 'x', kind: 'json' }] }), ReleaseChange.Major, 'input kind');
		assert.strictEqual(changed({ output: { kind: 'text' } }), ReleaseChange.Major, 'output kind');
		assert.strictEqual(changed({ kindVariables: { T: ['double', 'text'] } }), ReleaseChange.Major, 'an error becomes valid');
		assert.strictEqual(contractChange([linear, sprite], cases, { canvas: { width: 1 } }), ReleaseChange.Major, 'shared data');
		assert.strictEqual(contractChange([linear, sprite], cases, { errors: ['text'] }), ReleaseChange.Patch, 'error prose');
		const renderer = (value: object) => contractChange([linear, { ...sprite, ...value }]);
		assert.strictEqual(renderer({ presentation: 'other' }), ReleaseChange.Patch);
		assert.strictEqual(renderer({ projection: { kind: 'sprite', defaults: { scale: 2 } } }), ReleaseChange.Major);
		const inputs = [...sprite.inputs, { name: 'angle', kind: 'double' }];
		assert.strictEqual(renderer({ inputs, projection: { kind: 'sprite', defaults: { scale: 1, angle: 0 } } }), ReleaseChange.Minor);
		assert.strictEqual(renderer({ inputs }), ReleaseChange.Major, 'input without default');
	});

	test('Library manifest', () => {
		const previous = release({ ...libraryDescriptor, depends_on: { base: '^1.0.0' } }, libraryFiles);
		const change = (descriptor: Partial<IReleaseDescriptor>, files = libraryFiles) => required(previous, release({ ...libraryDescriptor, depends_on: { base: '^1.0.0' }, version: '9.0.0', ...descriptor }, files));
		const symbols = libraryDescriptor.symbols!;
		assert.strictEqual(change({ symbols: symbols.slice(1) }), ReleaseChange.Major, 'symbol removed');
		assert.strictEqual(change({ symbols: [symbols[1], { ...symbols[0], symbol: 'Sine' }] }), ReleaseChange.Major, 'symbol renamed');
		assert.strictEqual(change({ symbols: [...symbols, { executor: 'Cos', path: 'csharp/Sin.cs', symbol: 'Cos' }] }), ReleaseChange.Minor, 'symbol added');
		assert.strictEqual(change({ implements: { contract: 'function-contract', version: '2.0.0' } }), ReleaseChange.Major);
		assert.strictEqual(change({ implements: { contract: 'function-contract', version: '1.1.0' } }), ReleaseChange.Minor);
		assert.strictEqual(change({ implements: { contract: 'function-contract', version: '1.0.1' } }), ReleaseChange.Patch);
		assert.strictEqual(change({ depends_on: { base: '^2.0.0' } }), ReleaseChange.Major);
		assert.strictEqual(change({ depends_on: { base: '^1.1.0' } }), ReleaseChange.Patch);
		assert.strictEqual(change({ depends_on: { base: '^1.0.0', other: '^1.0.0' } }), ReleaseChange.Minor);
		assert.strictEqual(change({ environments: [] }), ReleaseChange.Major);
		assert.strictEqual(change({}, [libraryFiles[0], { ...libraryFiles[1], content: 'fixed' }]), ReleaseChange.Patch, 'content only');
	});

	test('Host / Storage contract data: a new capability or vector file is MINOR, any other change MAJOR', () => {
		const data = { capabilities: [{ capability: 'a', meaning: 'x' }], operations: [{ operation: 'o' }], rules: { r: 'text' } };
		const contract = (version: string, value: object, files: readonly IReleaseFile[] = []) => release({ id: 'host-contract', kind: 'contract', version }, [{ path: 'contract.json', content: JSON.stringify(value) }, ...files]);
		const vectors = (name: string): IReleaseFile => ({ path: 'persistence-vectors/scope.json', content: JSON.stringify({ version: 1, cases: [{ name, expect: 1 }] }) });
		const change = (value: object, files?: readonly IReleaseFile[]) => required(contract('1.0.0', data, [vectors('c')]), contract('9.0.0', value, files ?? [vectors('c')]));
		assert.strictEqual(change({ ...data, capabilities: [...data.capabilities, { capability: 'b' }], operations: [...data.operations, { operation: 'p' }] }), ReleaseChange.Minor);
		assert.strictEqual(change({ ...data, capabilities: [] }), ReleaseChange.Major);
		assert.strictEqual(change({ ...data, capabilities: [{ capability: 'a', meaning: 'y' }] }), ReleaseChange.Major);
		assert.strictEqual(change({ ...data, rules: {} }), ReleaseChange.Major);
		assert.strictEqual(change(data, [vectors('d')]), ReleaseChange.Major, 'case removed');
		assert.strictEqual(change(data, [vectors('c'), { ...vectors('d'), path: 'vectors/load.json' }]), ReleaseChange.Minor);
	});

	test('the bump must cover the change, and an unchanged content is rejected', () => {
		const result = (version: string, vectors: readonly object[]) => checkReleaseBump(contractRelease('1.0.0', [linear], cases), contractRelease(version, [linear], vectors));
		const added = [...cases, { ...cases[0], name: 'new' }];
		assert.deepStrictEqual([result('1.0.1', added).ok, result('1.1.0', added).ok, result('2.0.0', added).ok], [false, true, true]);
		assert.match(result('1.0.1', added).reason!, /PATCH bump, but the changes require MINOR/);
		assert.deepStrictEqual(result('1.1.0', added).changes, ['MINOR: vectors/linear.json case \'new\' added']);
		assert.match(result('1.1.0', [cases[0]]).reason!, /require MAJOR/);
		assert.match(result('1.0.0', added).reason!, /not higher/);
		assert.match(result('0.9.0', added).reason!, /not higher/);
		assert.match(result('1.1.0', cases).reason!, /same content as 1\.0\.0/);
		assertRejects(() => checkReleaseBump(contractRelease('1.0.0', [linear], cases), release(libraryDescriptor, libraryFiles)), /not versions of one Library/);
	});
});

suite('Primitive App Editor - Library Release: Library Lock', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const digest = 'a'.repeat(64);
	const kinds = (result: LibraryLockResult<unknown>) => result.ok ? [] : result.rejects.map(({ kind, id }) => id === undefined ? kind : `${kind}: ${id}`);

	test('schema: valid Locks', () => {
		const parsed = parseLibraryLock(JSON.stringify({ schema: 1, contracts: { 'function-contract': { version: '1.0.0', sha256: digest } }, libraries: {} }));
		assert.ok(parsed.ok);
		assert.strictEqual(parsed.value.source, LIBRARY_LOCK_DEFAULT_SOURCE);
		assert.deepStrictEqual([...parsed.value.contracts], [['function-contract', { version: '1.0.0', sha256: digest }]]);
		const mirror = parseLibraryLock('{ "schema": 1, "source": "https://example.com:8443/mirror", "contracts": {}, "libraries": {} }');
		assert.ok(mirror.ok);
		assert.strictEqual(mirror.value.source, 'https://example.com:8443/mirror');
	});

	test('schema: every violation is rejected', () => {
		const valid = { schema: 1, contracts: {}, libraries: { 'primitive-csharp': { version: '1.0.0', sha256: digest } } };
		const entry = (value: unknown) => ({ ...valid, libraries: { 'primitive-csharp': value } });
		const source = (value: unknown) => ({ ...valid, source: value });
		const invalid: unknown[] = [
			[], null, { ...valid, schema: 2 }, { ...valid, schema: '1' }, { ...valid, extra: 1 }, { schema: 1, contracts: {} }, { ...valid, contracts: [] },
			entry('1.0.0'), entry({ version: '^1.0.0', sha256: digest }), entry({ version: 'latest', sha256: digest }), entry({ version: '1.0.0' }),
			entry({ version: '1.0.0', sha256: digest.toUpperCase() }), entry({ version: '1.0.0', sha256: digest, url: 'x' }),
			{ ...valid, libraries: { '../x': { version: '1.0.0', sha256: digest } } }, { ...valid, contracts: valid.libraries },
			source('http://example.com'), source('file:///tmp'), source('https://user:secret@example.com/x'), source('https://token@example.com'),
			source('https://example.com/'), source('https://example.com/x?token=1'), source('https://example.com/#x'), source('https://'), source(''), source(null), source(1),
		];
		for (const value of invalid) {
			assert.deepStrictEqual(kinds(parseLibraryLock(JSON.stringify(value))), [LibraryLockRejectKind.SchemaInvalid], JSON.stringify(value));
		}
		const texts = [
			'', '{', '{"schema":1,"schema":1,"contracts":{},"libraries":{}}',
			`{"schema":1,"contracts":{},"libraries":{"a":{"version":"1.0.0","sha256":"${digest}"},"a":{"version":"1.0.1","sha256":"${digest}"}}}`,
			`{"schema":1,"contracts":{},"libraries":{"__proto__":{"version":"1.0.0","sha256":"${digest}"}}}`,
		];
		for (const text of texts) {
			assert.deepStrictEqual(kinds(parseLibraryLock(text)), [LibraryLockRejectKind.SchemaInvalid], text);
		}
	});

	interface IEntry { readonly version?: string; readonly implements?: string; readonly depends_on?: Readonly<Record<string, string>> }

	/** A Lock over synthetic Artifacts: contract `c` and the given Libraries. */
	function scenario(contractVersion: string | undefined, libraries: Readonly<Record<string, IEntry>>) {
		const artifacts = new Map<string, Uint8Array>();
		const contracts = new Map<string, { version: string; sha256: string }>();
		const entries = new Map<string, { version: string; sha256: string }>();
		if (contractVersion) {
			const bytes = buildReleaseArtifact({ id: 'c', kind: 'contract', version: contractVersion }, [{ path: 'contract.json', content: '{}' }], sha256Hex);
			artifacts.set('c', bytes);
			contracts.set('c', { version: contractVersion, sha256: sha256Hex(bytes) });
		}
		for (const [id, entry] of Object.entries(libraries)) {
			const version = entry.version ?? '1.0.0';
			const bytes = buildReleaseArtifact({
				id, kind: 'function', version, implements: { contract: 'c', version: entry.implements ?? '1.0.0' }, depends_on: entry.depends_on ?? {},
				symbols: [{ executor: 'Linear', path: 'linear', symbol: 'Linear' }],
			}, [{ path: 'linear', content: id }], sha256Hex);
			artifacts.set(id, bytes);
			entries.set(id, { version, sha256: sha256Hex(bytes) });
		}
		const lock: ILibraryLock = { schema: 1, source: LIBRARY_LOCK_DEFAULT_SOURCE, contracts, libraries: entries };
		const resolve = (from: ILibraryLock = lock, required?: { library: string; executor: string }[]) => resolveLibraryLock(from, {
			sha256: sha256Hex, required,
			artifactOf: id => {
				const bytes = artifacts.get(id);
				return bytes ? { ok: true, bytes } : { ok: false, kind: LibraryLockRejectKind.ArtifactMissing, reason: 'not found' };
			},
		});
		return { artifacts, lock, resolve };
	}

	test('a consistent Lock resolves to its own versions', () => {
		const { resolve } = scenario('1.1.0', { a: { version: '1.4.2', implements: '1.2.0' }, b: { implements: '1.1.0', depends_on: { a: '^1.4.0' } } });
		const result = resolve(undefined, [{ library: 'a', executor: 'Linear' }]);
		assert.ok(result.ok, JSON.stringify(result));
		assert.deepStrictEqual([...result.value].map(([id, { manifest }]) => `${id} ${manifest.version}`), ['c 1.1.0', 'a 1.4.2', 'b 1.0.0']);
	});

	test('artifact missing, sha256 mismatch and manifest mismatch', () => {
		const { artifacts, lock, resolve } = scenario('1.0.0', { a: {}, b: {} });
		const withLibrary = (id: string, entry: { version: string; sha256: string }): ILibraryLock => ({ ...lock, libraries: new Map([...lock.libraries, [id, entry]]) });
		assert.deepStrictEqual(kinds(resolve(withLibrary('none', { version: '1.0.0', sha256: digest }))), ['artifact missing: none']);
		assert.deepStrictEqual(kinds(resolve(withLibrary('a', { version: '1.0.0', sha256: digest }))), ['artifact sha256 mismatch: a']);
		assert.deepStrictEqual(kinds(resolve(withLibrary('a', { ...lock.libraries.get('a')!, version: '1.0.1' }))), ['manifest mismatch: a']);
		artifacts.set('a', artifacts.get('b')!);
		assert.deepStrictEqual(kinds(resolve(withLibrary('a', lock.libraries.get('b')!))), ['manifest mismatch: a']);
		const garbage = encode('garbage');
		artifacts.set('a', garbage);
		assert.deepStrictEqual(kinds(resolve(withLibrary('a', { version: '1.0.0', sha256: sha256Hex(garbage) }))), ['manifest mismatch: a']);
		// A contract listed as a Library.
		const { lock: other, resolve: resolveOther } = scenario('1.0.0', {});
		assert.deepStrictEqual(kinds(resolveOther({ ...other, contracts: new Map(), libraries: other.contracts })), ['manifest mismatch: c']);
	});

	test('contract conflict, contract / dependency not satisfied, missing dependency and implementation', () => {
		assert.deepStrictEqual(kinds(scenario('1.0.0', { a: { implements: '1.0.0' }, b: { implements: '2.0.0' } }).resolve()), ['contract version conflict: c']);
		assert.deepStrictEqual(kinds(scenario('1.1.0', { a: { implements: '1.0.0' }, b: { implements: '1.1.0' } }).resolve()), ['contract not satisfied: a']);
		assert.deepStrictEqual(kinds(scenario('2.0.0', { a: { implements: '1.0.0' } }).resolve()), ['contract not satisfied: a']);
		assert.deepStrictEqual(kinds(scenario('1.0.0', { a: { version: '2.0.0' }, b: { depends_on: { a: '^1.0.0' } } }).resolve()), ['dependency not satisfied: b']);
		assert.deepStrictEqual(kinds(scenario('1.0.0', { b: { depends_on: { a: '^1.0.0' } } }).resolve()), ['missing dependency: b']);
		assert.deepStrictEqual(kinds(scenario(undefined, { a: {} }).resolve()), ['missing dependency: a']);
		const { resolve } = scenario('1.0.0', { a: {} });
		assert.deepStrictEqual(kinds(resolve(undefined, [{ library: 'a', executor: 'Sin' }, { library: 'b', executor: 'Linear' }])), ['missing implementation: a', 'missing dependency: b']);
	});

	test('a Contract and its Library raised by MINOR: a Lock of either version resolves with the same dependents, a mixed one does not', () => {
		const host = { depends_on: { runtime: '^1.0.0' }, implements: '1.0.0' };
		const versions = (contract: string, runtime: string) => kinds(scenario(contract, { runtime: { version: runtime, implements: runtime } }).resolve());
		assert.deepStrictEqual([versions('1.0.0', '1.0.0'), versions('1.1.0', '1.1.0')], [[], []]);
		assert.deepStrictEqual(versions('1.1.0', '1.0.0'), ['contract not satisfied: runtime']);
		for (const version of ['1.0.0', '1.1.0']) {
			assert.deepStrictEqual(kinds(scenario('1.0.0', { runtime: { version }, host }).resolve()), [], version);
		}
	});

	test('the bundled versions resolve; another version or id is never substituted', () => {
		const releases = buildBundledReleases();
		const entries = (ids: readonly { readonly id: string }[]) => new Map(ids.map(({ id }) => [id, { version: releases.get(id)!.version, sha256: releases.get(id)!.sha256 }]));
		const lock: ILibraryLock = { schema: 1, source: LIBRARY_LOCK_DEFAULT_SOURCE, contracts: entries(libraryReleaseRegistry.contracts), libraries: entries(libraryReleaseRegistry.libraries) };
		const resolve = (value: ILibraryLock) => resolveLibraryLock(value, { sha256: sha256Hex, artifactOf: (id, version) => bundledLockArtifact(releases, id, version), required: [{ library: 'renderer-react', executor: 'Text' }] });
		assert.deepStrictEqual(kinds(resolve(lock)), []);
		const replaced = resolve({ ...lock, libraries: new Map([...lock.libraries, ['primitive-dart', { version: '1.0.1', sha256: digest }], ['primitive-java', { version: '1.0.0', sha256: digest }]]) });
		assert.deepStrictEqual(kinds(replaced), ['version not bundled: primitive-dart', 'artifact missing: primitive-java']);
		assert.ok(!replaced.ok && /bundles primitive-dart 1\.0\.0/.test(replaced.rejects[0].reason));
	});
});
