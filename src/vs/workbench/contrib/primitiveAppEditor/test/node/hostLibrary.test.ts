/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Host Library sources and Host Conformance Vectors (library.host-aspnetcore-csharp)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (4. Host Contract, 7. Library Resource, 8. Capability)
 *
 *  The vectors are executed by tools/primitive-app-editor/host-library-conformance (dotnet test); this suite checks their format, the
 *  Library Resource, the dependencies, and that the Library keeps the contract of the Host the Build generates.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { readdirSync, readFileSync } from 'fs';
import { FileAccess } from '../../../../../base/common/network.js';
import { join, resolve } from '../../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { hostLibraryResources } from '../../common/hostLibrary/hostLibraryResources.js';
import { hostLibraryRegistry } from '../../common/hostLibrary/registry.js';
import { storageCapabilities } from '../../common/storageLibrary/contract.js';

/** common/ in the source tree (the test may run from out/, where only compiled JavaScript exists). */
const commonDir = resolve(FileAccess.asFileUri('vs/workbench/contrib/primitiveAppEditor/common').fsPath).replaceAll('\\', '/').replace('/out/vs/', '/src/vs/');
const read = (path: string) => readFileSync(join(commonDir, path), 'utf8').replace(/\r\n/g, '\n');

interface ILoadVector {
	readonly name: string;
	readonly covers: readonly string[];
	readonly storage: { readonly registered: readonly string[]; readonly capabilities: readonly string[] };
	readonly expect: { readonly load: string; readonly unavailable: readonly string[] };
}

suite('Primitive App Editor - Host Library: ASP.NET Core Host', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const aspnetcore = hostLibraryRegistry.find(({ id }) => id === 'host-aspnetcore-csharp')!;
	const directory = `hostLibrary/${aspnetcore.resource}`;
	const names = readdirSync(join(commonDir, directory)).sort();
	const library = names.map(name => read(`${directory}/${name}`)).join('\n');

	test('the Library Resource embeds exactly the sources of the registered Libraries (drift check)', () => {
		assert.deepStrictEqual(names, ['BackendRuntimeHost.cs', 'PersistenceScope.cs', 'PrimitiveHost.cs', 'PrimitiveHostDefinition.cs', 'RuntimePersistence.cs', 'StoragePersistenceHost.cs']);
		const sources = hostLibraryRegistry.flatMap(({ language, resource }) => readdirSync(join(commonDir, 'hostLibrary', resource!)).sort()
			.map(name => ({ language, path: `${resource}/${name}`, content: read(`hostLibrary/${resource}/${name}`) })));
		assert.deepStrictEqual(hostLibraryResources, sources,
			'Host Library Resource drift: run node --experimental-strip-types tools/primitive-app-editor/host-library-resources/generate.ts');
	});

	test('the Host depends on the Runtime / Primitive Libraries, the Storage Port and ASP.NET Core, and requires what the Registry says', () => {
		const usings = new Set([...library.matchAll(/^using\s+([\w.]+);/gm)].map(match => match[1]).filter(name => !/^(System|Microsoft\.(AspNetCore|Extensions))(\.|$)/.test(name)));
		assert.deepStrictEqual([...usings].sort(), [
			'PrimitiveAppEditor.HostLibrary', 'PrimitiveAppEditor.PersistenceHost', 'PrimitiveAppEditor.PrimitiveLibrary', 'PrimitiveAppEditor.RuntimeLibrary', 'PrimitiveAppEditor.Storage', 'PrimitiveApplication.Api',
		]);
		assert.doesNotMatch(library, /Npgsql|PostgreSql|AWSSDK|Amazon|SELECT |INSERT |\.AllowAnonymous\(|\.RequireAuthorization\(/);
		assert.strictEqual(/LibraryId = "([^"]+)"/.exec(library)?.[1], aspnetcore.id);
		const constants = new Map([...read('storageLibrary/port/csharp/StoragePort.cs').matchAll(/public const string (\w+) = "([^"]+)";/g)].map(match => [match[1], match[2]]));
		const required = /RequiredStorage \{ get; \} = Array\.AsReadOnly\(new\[\] \{ ([^}]+) \}\)/.exec(library)![1].split(', ').map(name => constants.get(name.replace('StorageCapabilities.', '')));
		assert.deepStrictEqual(required, aspnetcore.requires_storage);
	});

	test('the load vectors cover a start, each missing part of the Port and each missing capability', () => {
		const file = JSON.parse(read('hostLibrary/vectors/load.json')) as { version: number; group: string; cases: readonly ILoadVector[] };
		assert.deepStrictEqual([readdirSync(join(commonDir, 'hostLibrary/vectors')), file.version, file.group], [['load.json'], 1, 'load']);
		assert.strictEqual(new Set(file.cases.map(({ name }) => name)).size, file.cases.length);
		const parts = ['save_data', 'state_reader', 'descriptor'];
		for (const { name, covers, storage, expect } of file.cases) {
			const missingParts = parts.filter(part => !storage.registered.includes(part));
			const missing = missingParts.length > 0 ? missingParts : aspnetcore.requires_storage.filter(capability => !storage.capabilities.includes(capability));
			assert.ok(storage.registered.every(part => parts.includes(part)), name);
			assert.deepStrictEqual(expect, { load: missing.length > 0 ? 'rejected' : 'started', unavailable: missing }, name);
			assert.deepStrictEqual(covers, [missingParts.length > 0 ? 'load.port-missing' : missing.length > 0 ? 'load.capability-missing' : 'load.started'], name);
		}
		const unavailable = new Set(file.cases.flatMap(({ expect }) => expect.unavailable));
		assert.deepStrictEqual([...unavailable].sort(), [...parts, ...storageCapabilities].sort());
	});

	test('the Library keeps the contract of the Host the Build generates until the Build uses this Library', () => {
		const generated = [read('generatedFunctionRuntime.ts'), read('webProgramProjection.ts'), read('runtimeLibrary/csharpPersistenceHost/PostgresqlPersistenceHost.cs')].join('\n')
			.replaceAll('\\t', '\t').replaceAll('${RUNTIME_PERSISTENCE_ENDPOINT}', '/api/runtime/persistence');
		/** The text from `start` to the end of its block, without indentation. */
		const block = (source: string, start: string) => {
			const from = source.indexOf(start);
			assert.ok(from >= 0, `'${start}' exists`);
			const indent = /[\t]*$/.exec(source.slice(0, from))![0];
			const end = source.indexOf(`\n${indent}}`, from);
			return source.slice(from, end).split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('///')).join('\n');
		};
		for (const start of [
			'public interface IPersistenceScopeProvider', 'public sealed class PersistenceScope\n', 'public enum PersistenceScopeMode',
			'public PersistenceScope ScopeOf(string? scope)', 'public static string? ValidateFrameRequest(',
		]) {
			assert.strictEqual(block(library, start), block(generated, start), start);
		}
		assert.strictEqual(block(library, 'public string? ValidateFrontendRequests(').replace('_definition.PersistenceBindings("frontend")', 'FrontendBindings()'), block(generated, 'public string? ValidateFrontendRequests('));
		const endpoint = (source: string, receiver: string, method: string, path: string) => block(source, `${receiver}.${method}("${path}"`).slice(receiver.length);
		for (const [method, path] of [['MapPost', '/api/runtime/frame'], ['MapPost', '/api/runtime/persistence']]) {
			assert.strictEqual(endpoint(library, 'endpoints', method, path).replace('await persistence.Host.PerformAsync(', 'persistence.Host.Perform(').replace('(await runtime.ExecuteFrameAsync(body!.AsObject()))', 'runtime.ExecuteFrame(body!.AsObject())'), endpoint(generated, 'app', method, path), path);
		}
		assert.match(library, /\.MapGet\("\/api\/runtime\/state"/);
		// The frame the Host builds from a request.
		const frame = /var frame = new JsonObject\n[\s\S]*?\n\t+\};/;
		assert.strictEqual(frame.exec(library)?.[0].replace(/\s+/g, ' '), frame.exec(generated)?.[0].replace(/\s+/g, ' '));
	});
});
