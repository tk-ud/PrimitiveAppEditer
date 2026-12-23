/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Storage Library sources and Storage Conformance Vectors (library.host-storage-contract,
 *  library.storage-postgresql-csharp, library.storage-dynamodb-csharp)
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
		const files = (directory: string): string[] => readdirSync(join(libraryDir, directory), { withFileTypes: true })
			.flatMap(entry => entry.isDirectory() ? files(`${directory}/${entry.name}`) : [`${directory}/${entry.name}`]);
		const sources = storageLibraryRegistry.flatMap(({ resource, language }) => resource === undefined ? [] : files(resource)
			.map(path => ({ language: path.endsWith('.json') ? 'json' : language, path, content: read(path) }))).sort((a, b) => a.path < b.path ? -1 : 1);
		assert.deepStrictEqual(sources.map(({ path }) => path), [
			...['Json', 'Storage', 'StorageServiceCollectionExtensions'].map(name => `dynamodb/csharp/DynamoDb${name}.cs`),
			'dynamodb/tables.json',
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

	test('the DynamoDB adapter depends on the Port and the AWS SDK, and declares what the Registry says', () => {
		const directory = 'dynamodb/csharp';
		const sources = readdirSync(join(libraryDir, directory)).sort().map(name => read(`${directory}/${name}`));
		const usings = new Set(sources.flatMap(source => [...source.matchAll(/^using\s+([\w.]+);/gm)].map(match => match[1])).filter(name => name !== 'System' && !name.startsWith('System.')));
		assert.deepStrictEqual([...usings].sort(), ['Amazon.DynamoDBv2', 'Amazon.DynamoDBv2.Model', 'Amazon.Runtime', 'Microsoft.Extensions.Configuration', 'Microsoft.Extensions.DependencyInjection']);
		assert.ok(sources.every(source => /^namespace PrimitiveAppEditor\.Storage\.DynamoDb$/m.test(source)));
		// Point operations on tables the Application created, which are described once at the start; no other request.
		assert.deepStrictEqual([...new Set(sources.flatMap(source => [...source.matchAll(/_client\.(\w+)\(/g)].map(match => match[1])))].sort(), ['BatchGetItemAsync', 'DescribeTableAsync', 'Dispose', 'GetItemAsync', 'TransactWriteItemsAsync']);
		const adapter = storageLibraryRegistry.find(({ id }) => id === 'storage-dynamodb-csharp')!;
		assert.deepStrictEqual(adapter.capabilities, storageCapabilities);
		assert.match(read(`${directory}/DynamoDbStorage.cs`), /MaxItemBytes = 400 \* 1024;[^]*MaxDataBytes = MaxItemBytes - StoredKey\.MaxCodePoints \* 4 - 2 \* 36 - \(3 \+ 4 \+ 6 \+ 4\);/);
		assert.deepStrictEqual(adapter.limits, { max_data_bytes: 400 * 1024 - storedKeyLength.max * 4 - 2 * 36 - ['key', 'uuid', 'saveId', 'data'].join('').length });
		const project = readFileSync(join(libraryDir, '../../../../../../..', 'tools/primitive-app-editor/storage-library-conformance/dynamodb/StorageDynamoDb.csproj'), 'utf8');
		assert.deepStrictEqual(Object.fromEntries([...project.matchAll(/<PackageReference Include="([^"]+)" Version="([^"]+)"/g)].map(match => [match[1], match[2]])), adapter.external_dependencies);
	});

	test('tables.json defines the key schema of the three tables and names their configuration', () => {
		const { tables } = JSON.parse(read('dynamodb/tables.json')) as { tables: { table: string; configuration: string; KeySchema: { AttributeName: string; KeyType: string }[]; AttributeDefinitions: { AttributeName: string; AttributeType: string }[]; attributes: Record<string, string> }[] };
		assert.deepStrictEqual(tables.map(({ table, configuration, KeySchema, attributes }) => [table, configuration, KeySchema.map(key => `${key.AttributeName} ${key.KeyType}`).join(), Object.keys(attributes).join()]), [
			['current', 'PrimitiveStorage__DynamoDb__CurrentTable', 'key HASH', 'key,uuid,saveId,data'],
			['log', 'PrimitiveStorage__DynamoDb__LogTable', 'uuid HASH', 'uuid,timestamptz'],
			['rows', 'PrimitiveStorage__DynamoDb__RowsTable', 't HASH,r RANGE', 't,r,<column Machine Identity>'],
		]);
		// What the adapter verifies when it is created.
		const verified = [...read('dynamodb/csharp/DynamoDbStorage.cs').matchAll(/\("(\w+Table)", _tables\.\w+, "([^"]+)"\)/g)].map(match => [`PrimitiveStorage__DynamoDb__${match[1]}`, match[2]]);
		assert.deepStrictEqual(verified, tables.map(({ configuration, KeySchema }) => [configuration, KeySchema.map(key => `${key.AttributeName} ${key.KeyType} S`).join(', ')]));
		assert.ok(tables.every(({ KeySchema, AttributeDefinitions }) => JSON.stringify(AttributeDefinitions) === JSON.stringify(KeySchema.map(({ AttributeName }) => ({ AttributeName, AttributeType: 'S' })))));
	});

	test('the adapter runs the SQL of the Persistence Host it supersedes', () => {
		const statements = (source: string) => [...source.matchAll(/private const string (InsertSaveEvent|UpsertCurrent|SelectCurrent) = ([^;]+);/g)].map(match => [match[1], match[2].replace(/\s+/g, ' ')]);
		const adapter = statements(read('postgresql/csharp/PostgreSqlStorage.cs'));
		assert.deepStrictEqual(adapter.map(([name]) => name), ['InsertSaveEvent', 'UpsertCurrent', 'SelectCurrent']);
		assert.deepStrictEqual(adapter, statements(read('../runtimeLibrary/csharpPersistenceHost/PostgresqlPersistenceHost.cs')));
	});
});
