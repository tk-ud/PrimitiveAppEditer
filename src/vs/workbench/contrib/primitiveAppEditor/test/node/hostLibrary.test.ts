/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Host Library sources and Host Conformance Vectors (library.host-aspnetcore-csharp, library.host-lambda-csharp)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (4. Host Contract, 7. Library Resource, 8. Capability)
 *
 *  The vectors are executed by tools/primitive-app-editor/host-library-conformance (dotnet test); this suite checks their format, the
 *  Library Resource, the dependencies, and the public names an Application uses.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { readdirSync, readFileSync } from 'fs';
import { FileAccess } from '../../../../../base/common/network.js';
import { join, resolve } from '../../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { hostLibraryResources } from '../../common/hostLibrary/hostLibraryResources.js';
import { hostLibraryRegistry } from '../../common/hostLibrary/registry.js';
import { storageCapabilities } from '../../common/storageLibrary/contract.js';
import { storageLibraryRegistry } from '../../common/storageLibrary/registry.js';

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

	test('the Lambda Host extends the ASP.NET Core Host without a Storage Library, and knows what the Registries say', () => {
		const lambda = hostLibraryRegistry.find(({ id }) => id === 'host-lambda-csharp')!;
		const files = readdirSync(join(commonDir, `hostLibrary/${lambda.resource}`)).sort();
		assert.deepStrictEqual(files, ['LambdaCapabilities.cs', 'LambdaHttpServer.cs', 'PrimitiveLambdaHost.cs']);
		const source = files.map(name => read(`hostLibrary/${lambda.resource}/${name}`)).join('\n');
		const usings = new Set([...source.matchAll(/^using\s+([\w.]+);/gm)].map(match => match[1]).filter(name => !/^(System|Microsoft\.(AspNetCore|Extensions))(\.|$)/.test(name)));
		assert.deepStrictEqual([...usings].sort(), [
			'Amazon.Lambda.APIGatewayEvents', 'Amazon.Lambda.AspNetCoreServer.Hosting', 'Amazon.Lambda.AspNetCoreServer.Hosting.Internal', 'Amazon.Lambda.Core', 'Amazon.Lambda.RuntimeSupport', 'PrimitiveAppEditor.Storage',
		]);
		assert.doesNotMatch(source, /Npgsql|AWSSDK|Amazon\.DynamoDB|UseKestrel|\.AllowAnonymous\(|\.RequireAuthorization\(/);
		assert.strictEqual(/LibraryId = "([^"]+)"/.exec(source)?.[1], lambda.id);
		assert.deepStrictEqual([.../Host \{ get; \} = Array\.AsReadOnly\(new\[\]\s*\{([^}]+)\}/.exec(source)![1].matchAll(/"([^"]+)"/g)].map(match => match[1]), lambda.capabilities);
		assert.deepStrictEqual([...source.matchAll(/\["([^"]+)"\] = "(storage-[^"]+)"/g)].map(match => [match[1], match[2]]),
			storageLibraryRegistry.filter(({ language, storage }) => language === lambda.language && storage !== undefined).map(({ storage, id }) => [storage, id]));
		const project = readFileSync(join(commonDir, '../../../../../..', 'tools/primitive-app-editor/host-library-conformance/lambda/HostLambda.csproj'), 'utf8');
		assert.deepStrictEqual(Object.fromEntries([...project.matchAll(/<PackageReference Include="([^"]+)" Version="([^"]+)"/g)].map(match => [match[1], match[2]])), lambda.external_dependencies);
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

	test('the Library provides the endpoints and public names of App Editer 31.', () => {
		for (const name of [
			'public interface IPersistenceScopeProvider', 'string? GetScope(HttpContext context);', 'public RuntimeInstance Instance', 'public RuntimeFrameResult ExecuteFrame(JsonObject request)',
			'public Task<RuntimeInstance> CreateInstanceAsync(CancellationToken cancellation)', 'public Task<RuntimeInstance> CreateInstanceAsync(string? persistenceScope, CancellationToken cancellation)',
		]) {
			assert.ok(library.includes(name), name);
		}
		assert.deepStrictEqual([...library.matchAll(/endpoints\.(Map\w+)\("([^"]+)"/g)].map(match => [match[1], match[2]]), [
			['MapPost', '/api/runtime/frame'], ['MapGet', '/api/runtime/state'], ['MapPost', '/api/runtime/persistence'],
		]);
		const endpoint = library.slice(library.indexOf('"/api/runtime/persistence"'));
		const [validate, scope, perform] = ['ValidateFrontendRequests(', 'persistence.ScopeOf(context)', 'persistence.Host.PerformAsync('].map(call => endpoint.indexOf(call));
		assert.ok(validate > 0 && validate < scope && scope < perform, 'the batch is validated (400) and the scope resolved (403) before any Storage operation');
		assert.doesNotMatch(library, /Request\.Headers|\["scope"\]|TryGetPropertyValue\("scope"/, 'a scope of the body / headers is not read');
	});
});
