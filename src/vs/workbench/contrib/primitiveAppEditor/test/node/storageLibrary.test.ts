/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Storage Library sources and Storage Conformance Vectors (library.host-storage-contract,
 *  library.storage-postgresql-csharp)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (5. Storage Contract, 7. Library Resource)
 *
 *  The vectors are executed by tools/primitive-app-editor/storage-library-conformance (dotnet test); this suite checks their
 *  format and coverage, the Library Resource and the C# binding of the contract data.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { readdirSync, readFileSync } from 'fs';
import { FileAccess } from '../../../../../base/common/network.js';
import { join, resolve } from '../../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { checkStorageConformanceVectorFile, IStorageConformanceVectorFile, storageConformanceRequiredCases, uncoveredStorageConformanceCases } from '../../common/storageLibrary/conformance.js';
import { storageCapabilities, storedKeyLength } from '../../common/storageLibrary/contract.js';
import { storageLibraryRegistry } from '../../common/storageLibrary/registry.js';
import { storageLibraryResources } from '../../common/storageLibrary/storageLibraryResources.js';

/** storageLibrary/ in the source tree (the test may run from out/, where only compiled JavaScript exists). */
const libraryDir = resolve(FileAccess.asFileUri('vs/workbench/contrib/primitiveAppEditor/common/storageLibrary').fsPath)
	.replaceAll('\\', '/').replace('/out/vs/', '/src/vs/');
const read = (path: string) => readFileSync(join(libraryDir, path), 'utf8').replace(/\r\n/g, '\n');

suite('Primitive App Editor - Storage Library: Port and Conformance Vectors', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const files = readdirSync(join(libraryDir, 'vectors')).sort().map(name => ({ name, raw: JSON.parse(read(`vectors/${name}`)) as IStorageConformanceVectorFile }));

	test('every vector file conforms to the format and every required case is covered', () => {
		assert.deepStrictEqual(files.map(({ name, raw }) => [name, raw.group]), ['initial-state', 'savedata', 'stored-key', 'values'].map(group => [`${group}.json`, group]));
		assert.deepStrictEqual(files.flatMap(({ name, raw }) => checkStorageConformanceVectorFile(raw, name)), []);
		assert.deepStrictEqual(uncoveredStorageConformanceCases(files.map(({ raw }) => raw)), []);
		assert.deepStrictEqual(uncoveredStorageConformanceCases([]), storageConformanceRequiredCases);
	});

	test('the format check reports what a runner could misread', () => {
		const savedata = files.find(({ name }) => name === 'savedata.json')!.raw;
		const check = (change: (entry: any) => void) => {
			const file = structuredClone(savedata);
			change(file.cases[0]);
			return checkStorageConformanceVectorFile(file, 'v');
		};
		assert.deepStrictEqual(check(() => { }), []);
		assert.deepStrictEqual(check(entry => { entry.skip = true; }), [`v.cases[0]: unknown member 'skip'`]);
		assert.deepStrictEqual(check(entry => { delete entry.steps[0].data; }), [`v.cases[0].steps[0]: missing 'data'`]);
		assert.deepStrictEqual(check(entry => { entry.steps[0].stored_key = ''; }), ['v.cases[0].steps[0]: status is failed exactly when stored_key is outside 1..512 code points']);
		assert.deepStrictEqual(check(entry => { delete entry.steps[1].value; }), [`v.cases[0].steps[1]: missing 'value'`]);
		assert.deepStrictEqual(check(entry => { entry.expect.save_events = 2; }), ['v.cases[0].expect.save_events: must be the initial Save Events and one per ok save']);
		assert.deepStrictEqual(check(entry => { entry.name = savedata.cases[1].name; }), ['v: case names must be present and unique']);
		assert.strictEqual(checkStorageConformanceVectorFile({ ...savedata, version: 2 }).length, 1);
	});

	test('the Library Resource embeds exactly the Library sources (drift check)', () => {
		const sources = storageLibraryRegistry.flatMap(({ resource, language }) => resource === undefined ? [] : readdirSync(join(libraryDir, resource)).sort()
			.map(name => ({ language, path: `${resource}/${name}`, content: read(`${resource}/${name}`) })));
		assert.deepStrictEqual(sources.map(({ path }) => path), [
			'port/csharp/StoragePort.cs',
			...['Json', 'Storage', 'StorageServiceCollectionExtensions', 'TableLayout'].map(name => `postgresql/csharp/PostgreSql${name}.cs`),
		]);
		assert.deepStrictEqual(storageLibraryResources, sources, 'Storage Library Resource drift: run node --experimental-strip-types tools/primitive-app-editor/storage-library-resources/generate.ts');
	});

	test('the C# Storage Port binds the contract over the .NET standard library only', () => {
		const source = read('port/csharp/StoragePort.cs');
		assert.deepStrictEqual([...source.matchAll(/^using\s+([\w.]+);/gm)].map(match => match[1]), ['System', 'System.Collections.Generic', 'System.Text.Json.Nodes', 'System.Threading', 'System.Threading.Tasks']);
		assert.match(source, /^namespace PrimitiveAppEditor\.Storage$/m);
		assert.doesNotMatch(source, /Npgsql|AWSSDK|Amazon|System\.Data|RuntimeLibrary|PersistenceHost\b/);
		assert.deepStrictEqual([...source.matchAll(/public const string \w+ = "([^"]+)";/g)].map(match => match[1]), storageCapabilities);
		assert.deepStrictEqual([storedKeyLength.min, /MaxCodePoints = (\d+);/.exec(source)?.[1]], [1, String(storedKeyLength.max)]);
	});

	test('the PostgreSQL adapter depends on the Port and Npgsql, and declares what the Registry says', () => {
		const directory = 'postgresql/csharp';
		const sources = readdirSync(join(libraryDir, directory)).sort().map(name => read(`${directory}/${name}`));
		const usings = new Set(sources.flatMap(source => [...source.matchAll(/^using\s+([\w.]+);/gm)].map(match => match[1])).filter(name => name !== 'System' && !name.startsWith('System.')));
		assert.deepStrictEqual([...usings].sort(), ['Microsoft.Extensions.Configuration', 'Microsoft.Extensions.DependencyInjection', 'Npgsql', 'NpgsqlTypes']);
		assert.ok(sources.every(source => /^namespace PrimitiveAppEditor\.Storage\.PostgreSql$/m.test(source)));
		const adapter = storageLibraryRegistry.find(({ id }) => id === 'storage-postgresql-csharp')!;
		assert.strictEqual(adapter.resource, directory);
		assert.deepStrictEqual(adapter.capabilities, storageCapabilities);
		const project = readFileSync(join(libraryDir, '../../../../../../..', 'tools/primitive-app-editor/storage-library-conformance/postgresql/StoragePostgreSql.csproj'), 'utf8');
		assert.deepStrictEqual(Object.fromEntries([...project.matchAll(/<PackageReference Include="([^"]+)" Version="([^"]+)"/g)].map(match => [match[1], match[2]])), adapter.external_dependencies);
	});

	test('the adapter runs the SQL of the Persistence Host the Build outputs until the Build uses this Library', () => {
		const statements = (source: string) => [...source.matchAll(/private const string (InsertSaveEvent|UpsertCurrent|SelectCurrent) = ([^;]+);/g)].map(match => [match[1], match[2].replace(/\s+/g, ' ')]);
		const adapter = statements(read('postgresql/csharp/PostgreSqlStorage.cs'));
		assert.deepStrictEqual(adapter.map(([name]) => name), ['InsertSaveEvent', 'UpsertCurrent', 'SelectCurrent']);
		assert.deepStrictEqual(adapter, statements(read('../runtimeLibrary/csharpPersistenceHost/PostgresqlPersistenceHost.cs')));
	});
});
