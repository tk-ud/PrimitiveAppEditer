/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Host / Storage Library Registry tests (library.host-storage-contract)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (2. Dependency direction, 4. - 7.),
 *  AWS Lambda DynamoDB Library.md (7. Registry / External Composition)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { WEB_PROGRAM_GENERATED_DEPENDENCIES } from '../../common/applicationDependencies.js';
import { POSTGRESQL_WEB_APPLICATION_OUTPUT } from '../../common/buildTarget.js';
import { hostCapabilities, hostContract } from '../../common/hostLibrary/contract.js';
import { buildTargetResolution, bundledHostStorageRegistries, externalCompositions, hostLibraryLanguageEnvironments, hostLibraryLanguageRuntimes, hostLibraryRegistry, IBuildTargetContext, IHostLibraryRegistryEntry, IHostStorageRegistries, librariesWithoutResource, validateHostStorageRegistries } from '../../common/hostLibrary/registry.js';
import { primitiveLibraryLanguageEnvironments } from '../../common/primitiveLibrary/registry.js';
import { reservedStorageCapabilities, storageCapabilities, storageOperations } from '../../common/storageLibrary/contract.js';
import { IStorageLibraryRegistryEntry, storageLibraryRegistry } from '../../common/storageLibrary/registry.js';

suite('Primitive App Editor - Host / Storage Library Registry', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const [aspnetcore, lambda, browser] = hostLibraryRegistry;
	// The violations below change the Hosts of the Build Target; the tests of the Lambda Host add it and its composition.
	const bundled: IHostStorageRegistries = { ...bundledHostStorageRegistries(), hosts: [aspnetcore, browser], externalCompositions: {} };
	const [port, postgresql, dynamodb] = storageLibraryRegistry;
	const validate = (change: Partial<IHostStorageRegistries>) => validateHostStorageRegistries({ ...bundled, ...change }).map(({ id, message }) => `${id}: ${message}`);
	const withHost = (change: Partial<IHostLibraryRegistryEntry>) => validate({ hosts: [{ ...aspnetcore, ...change }, browser] });
	const withPort = (change: Partial<IStorageLibraryRegistryEntry>) => validate({ storages: [{ ...port, ...change }, postgresql] });
	const withAdapter = (change: Partial<IStorageLibraryRegistryEntry>) => validate({ storages: [port, { ...postgresql, ...change }] });
	const withContexts = (contexts: Readonly<Record<string, IBuildTargetContext>>) => validate({ buildTargets: { app: { build_target: 'app', contexts } } });
	const { frontend, backend } = buildTargetResolution['postgresql-web-application'].contexts;

	test('the bundled Registries are valid and hold the entries of 7.', () => {
		assert.deepStrictEqual(validateHostStorageRegistries(bundledHostStorageRegistries()), []);
		assert.deepStrictEqual(validate({}), []);
		assert.deepStrictEqual(hostLibraryRegistry, [
			{
				id: 'host-aspnetcore-csharp', language: 'csharp', environment: 'dotnet', instance_scope: 'process',
				capabilities: ['runtime.http', 'runtime.in_process', 'persistence.host', 'persistence.endpoint', 'persistence.scope.named'],
				requires_storage: ['savedata.save_load', 'state.initial_read'], depends_on: ['runtime-csharp', 'storage-port-csharp'], resource: 'aspnetcore/csharp',
			},
			{
				id: 'host-lambda-csharp', language: 'csharp', environment: 'aws-lambda', language_runtime: 'dotnet', instance_scope: 'execution_environment',
				capabilities: ['runtime.http', 'runtime.in_process', 'persistence.host', 'persistence.endpoint', 'persistence.scope.named'],
				requires_storage: ['savedata.save_load', 'state.initial_read'], depends_on: ['host-aspnetcore-csharp', 'storage-port-csharp'],
				external_dependencies: { 'Amazon.Lambda.AspNetCoreServer.Hosting': '2.2.1' }, resource: 'lambda/csharp',
			},
			{
				id: 'host-browser-typescript', language: 'typescript', environment: 'browser',
				capabilities: ['runtime.frame_loop', 'runtime.in_process', 'persistence.remote'], requires_storage: [], depends_on: ['runtime-typescript'], resource: 'web/typescript',
			},
		]);
		assert.deepStrictEqual(storageLibraryRegistry, [
			{ id: 'storage-port-csharp', role: 'port', language: 'csharp', capabilities: [], depends_on: [], external_dependencies: {}, resource: 'port/csharp' },
			{
				id: 'storage-postgresql-csharp', role: 'adapter', language: 'csharp', storage: 'postgresql',
				capabilities: ['savedata.save_load', 'state.initial_read'], depends_on: ['storage-port-csharp'], external_dependencies: { Npgsql: '8.0.3' }, resource: 'postgresql/csharp',
			},
			{
				id: 'storage-dynamodb-csharp', role: 'adapter', language: 'csharp', storage: 'dynamodb',
				capabilities: ['savedata.save_load', 'state.initial_read'], limits: { max_data_bytes: 407463 },
				depends_on: ['storage-port-csharp'], external_dependencies: { 'AWSSDK.DynamoDBv2': '4.0.110' }, resource: 'dynamodb',
			},
		]);
		assert.deepStrictEqual(buildTargetResolution, {
			'postgresql-web-application': {
				build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT,
				contexts: {
					frontend: { host: 'host-browser-typescript', persistence: 'remote', remote_context: 'backend' },
					backend: { host: 'host-aspnetcore-csharp', storage: 'storage-postgresql-csharp' },
				},
			},
		});
	});

	test('external_compositions name the Lambda Host and the DynamoDB adapter, which no Build Target uses', () => {
		assert.deepStrictEqual(externalCompositions, {
			'aws-lambda-dynamodb': {
				frontend: { host: 'host-browser-typescript', persistence: 'remote', remote_context: 'backend' },
				backend: { host: 'host-lambda-csharp', storage: 'storage-dynamodb-csharp' },
			},
		});
		const used = Object.values(buildTargetResolution).flatMap(({ contexts }) => Object.values(contexts).flatMap(({ host, storage }) => [host, storage]));
		assert.deepStrictEqual([lambda.id, dynamodb.id].filter(id => used.includes(id)), []);
	});

	test('external_compositions follow the rules of build_target_resolution', () => {
		const hosts = [aspnetcore, lambda, browser];
		const composition = externalCompositions['aws-lambda-dynamodb'];
		const withComposition = (contexts: Readonly<Record<string, IBuildTargetContext>>, id = 'x') => validate({ hosts, externalCompositions: { [id]: contexts } });
		assert.deepStrictEqual(withComposition(composition), []);
		assert.deepStrictEqual(withComposition(composition, 'postgresql-web-application'), ['postgresql-web-application: external composition has the id of a Build Target']);
		assert.deepStrictEqual(withComposition({ backend: { host: 'host-x', storage: 'storage-x' } }), [`x.backend: host 'host-x' is not registered`, `x.backend: storage 'storage-x' is not a registered adapter`]);
		assert.deepStrictEqual(withComposition({ backend: { host: lambda.id } }), [`x.backend: host 'host-lambda-csharp' requires a storage`]);
		assert.deepStrictEqual(withComposition({ frontend: { host: browser.id, storage: dynamodb.id } }), [`x.frontend: host language 'typescript' differs from storage language 'csharp'`]);
		assert.deepStrictEqual(withComposition({ frontend: composition.frontend }), [`x.frontend: remote_context 'backend' is not a Context of the Build Target that provides persistence.endpoint`]);
	});

	test('the Lambda Host: environment, language runtime, instance scope, dependencies and external dependencies', () => {
		const withLambda = (change: Partial<IHostLibraryRegistryEntry>) => validate({ hosts: [aspnetcore, { ...lambda, ...change }, browser] });
		assert.deepStrictEqual(withLambda({}), []);
		assert.deepStrictEqual(withLambda({ language_runtime: undefined }), [`host-lambda-csharp: language_runtime 'undefined' of environment 'aws-lambda' is not 'dotnet'`]);
		assert.deepStrictEqual(withLambda({ language_runtime: 'browser' }), [`host-lambda-csharp: language_runtime 'browser' of environment 'aws-lambda' is not 'dotnet'`]);
		assert.deepStrictEqual(withHost({ language_runtime: 'dotnet' }), [`host-aspnetcore-csharp: language_runtime 'dotnet' of environment 'dotnet' is not 'undefined'`]);
		assert.deepStrictEqual(withLambda({ instance_scope: 'region' }), [`host-lambda-csharp: instance_scope 'region' is not one of process | execution_environment`]);
		assert.deepStrictEqual(withLambda({ external_dependencies: { 'Amazon.Lambda.AspNetCoreServer.Hosting': '2.*' } }), [`host-lambda-csharp: external dependency Amazon.Lambda.AspNetCoreServer.Hosting '2.*' is not an exact version`]);
		assert.deepStrictEqual(withLambda({ requires_storage: ['savedata.save_load'] }), [`host-lambda-csharp: requires_storage does not include that of the Host 'host-aspnetcore-csharp'`]);
		assert.deepStrictEqual(withLambda({ depends_on: [...lambda.depends_on, 'storage-dynamodb-csharp'] }), [`host-lambda-csharp: a Host does not depend on the concrete Storage Library 'storage-dynamodb-csharp'`]);
		assert.deepStrictEqual(validate({ hosts: [aspnetcore, { ...browser, environment: 'aws-lambda', language_runtime: 'dotnet' }] }), [`host-browser-typescript: environment 'aws-lambda' is not an environment of language 'typescript'`]);
	});

	test('every registered Library has a Resource', () => {
		assert.deepStrictEqual(librariesWithoutResource(bundledHostStorageRegistries()), []);
		assert.deepStrictEqual(librariesWithoutResource({ hosts: [aspnetcore, { ...browser, resource: undefined }], storages: [port, postgresql] }), ['host-browser-typescript']);
	});

	test('the Registry agrees with the contracts, the Library environments and the generated API', () => {
		assert.deepStrictEqual(Object.keys(hostCapabilities), ['runtime.frame_loop', 'runtime.http', 'runtime.in_process', 'persistence.host', 'persistence.remote', 'persistence.endpoint', 'persistence.scope.named']);
		assert.deepStrictEqual(storageCapabilities, ['savedata.save_load', 'state.initial_read']);
		assert.deepStrictEqual(reservedStorageCapabilities, ['table.crud']);
		assert.deepStrictEqual(storageOperations.map(({ operation, capability, results, idempotent }) => [operation, capability, results, idempotent]), [
			['savedata.save', 'savedata.save_load', ['ok', 'failed'], false],
			['savedata.load', 'savedata.save_load', ['ok', 'not_found', 'failed'], true],
			['state.initial_read', 'state.initial_read', ['ok', 'not_found', 'failed'], true],
		]);
		assert.ok(hostContract.frame.entries.every(({ capability }) => Object.hasOwn(hostCapabilities, capability)));
		for (const [language, environments] of Object.entries(hostLibraryLanguageEnvironments)) {
			assert.ok(environments.every(environment => primitiveLibraryLanguageEnvironments[language].includes(hostLibraryLanguageRuntimes[environment] ?? environment)), language);
		}
		assert.strictEqual(postgresql.external_dependencies.Npgsql, WEB_PROGRAM_GENERATED_DEPENDENCIES.nuget.find(({ name }) => name === 'Npgsql')?.version);
	});

	test('ids, languages, environments, storage values and capability names', () => {
		assert.deepStrictEqual(validate({ hosts: [aspnetcore, browser, browser] }), ['host-browser-typescript: id is not unique']);
		assert.deepStrictEqual(validate({ hosts: [aspnetcore, browser, { ...browser, id: 'runtime-csharp' }] }), [
			'runtime-csharp: id is not unique', `host-aspnetcore-csharp: dependency 'runtime-csharp' has language 'typescript', not 'csharp'`,
		]);
		assert.deepStrictEqual(validate({ hosts: [aspnetcore, browser, { ...browser, id: 'Host_X' }] }), ['Host_X: id is not lower-case words joined by -']);
		assert.deepStrictEqual(validate({ hosts: [aspnetcore, browser, { ...browser, id: 'host-dart', language: 'dart', environment: 'dart', depends_on: [] }] }), [
			`host-dart: language 'dart' is not one of typescript | csharp`, `host-dart: environment 'dart' is not an environment of language 'dart'`,
		]);
		assert.deepStrictEqual(withHost({ environment: 'browser' }), [`host-aspnetcore-csharp: environment 'browser' is not an environment of language 'csharp'`]);
		assert.deepStrictEqual(withHost({ capabilities: ['runtime.http', 'runtime.http', 'persistence.endpoint'] }), ['host-aspnetcore-csharp: capabilities / depends_on has a duplicate']);
		assert.deepStrictEqual(withHost({ capabilities: ['persistence.endpoint', 'runtime.unknown'] }), [`host-aspnetcore-csharp: capability 'runtime.unknown' is not a Host capability`]);
		assert.deepStrictEqual(withAdapter({ storage: 'mysql' }), [`storage-postgresql-csharp: storage 'mysql' is not one of postgresql | dynamodb`]);
		assert.deepStrictEqual(withAdapter({ capabilities: [...storageCapabilities, 'table.crud'] }), [`storage-postgresql-csharp: capability 'table.crud' is not a Storage capability`]);
		assert.deepStrictEqual(withAdapter({ external_dependencies: { Npgsql: '^8.0.3' } }), [`storage-postgresql-csharp: external dependency Npgsql '^8.0.3' is not an exact version`]);
		assert.deepStrictEqual(withAdapter({ role: 'driver' }), [
			`storage-postgresql-csharp: role 'driver' is not port | adapter`,
			'host-aspnetcore-csharp: no csharp adapter provides requires_storage savedata.save_load, state.initial_read',
			`postgresql-web-application.backend: storage 'storage-postgresql-csharp' is not a registered adapter`,
		]);
	});

	test('limits are known names with a positive integer', () => {
		const withLimits = (limits: Readonly<Record<string, number>>) => validate({ storages: [port, postgresql, { ...dynamodb, limits }] });
		assert.deepStrictEqual(withLimits({ max_data_bytes: 1 }), []);
		assert.deepStrictEqual(withLimits({ max_rows: 1 }), [`storage-dynamodb-csharp: limit 'max_rows' is not one of max_data_bytes`]);
		assert.deepStrictEqual([0, 1.5, NaN].flatMap(value => withLimits({ max_data_bytes: value })), ['0', '1.5', 'NaN'].map(value => `storage-dynamodb-csharp: limit max_data_bytes '${value}' is not a positive integer`));
	});

	test('requires_storage is provided by one adapter of the same language', () => {
		const missing = 'host-aspnetcore-csharp: no csharp adapter provides requires_storage savedata.save_load, state.initial_read';
		const target = `postgresql-web-application.backend: storage 'storage-postgresql-csharp' does not provide requires_storage of 'host-aspnetcore-csharp'`;
		assert.deepStrictEqual(withAdapter({ capabilities: ['savedata.save_load'] }), [missing, target]);
		assert.deepStrictEqual(withAdapter({ capabilities: [] }), ['storage-postgresql-csharp: an adapter provides no Storage capability', missing, target]);
		// Two adapters that provide it only together do not satisfy it.
		assert.deepStrictEqual(validate({
			storages: [port, { ...postgresql, capabilities: ['savedata.save_load'] }, { ...postgresql, id: 'storage-other-csharp', capabilities: ['state.initial_read'] }],
		}), [missing, target]);
		assert.deepStrictEqual(withHost({ requires_storage: ['table.crud'] }), [
			`host-aspnetcore-csharp: requires_storage 'table.crud' is not a Storage capability`,
			'host-aspnetcore-csharp: no csharp adapter provides requires_storage table.crud',
			target,
		]);
	});

	test('dependency direction, languages and cycles', () => {
		assert.deepStrictEqual(withHost({ depends_on: ['runtime-csharp', 'storage-port-csharp', 'storage-postgresql-csharp'] }), [`host-aspnetcore-csharp: a Host does not depend on the concrete Storage Library 'storage-postgresql-csharp'`]);
		assert.deepStrictEqual(withHost({ depends_on: ['runtime-csharp'] }), ['host-aspnetcore-csharp: requires_storage without a dependency on a Storage Port']);
		assert.deepStrictEqual(withHost({ depends_on: ['storage-port-csharp', 'runtime-typescript', 'runtime-go'] }), [
			`host-aspnetcore-csharp: dependency 'runtime-typescript' has language 'typescript', not 'csharp'`, `host-aspnetcore-csharp: dependency 'runtime-go' does not exist`,
		]);
		assert.deepStrictEqual(withPort({ depends_on: ['runtime-csharp'] }), ['storage-port-csharp: a Storage Port has no storage, capabilities, limits or dependencies']);
		assert.deepStrictEqual(withPort({ limits: { max_data_bytes: 1 } }), ['storage-port-csharp: a Storage Port has no storage, capabilities, limits or dependencies']);
		assert.deepStrictEqual(withAdapter({ depends_on: ['storage-port-csharp', 'runtime-csharp', 'host-aspnetcore-csharp', 'storage-x'] }), [
			`storage-postgresql-csharp: dependency 'runtime-csharp' is not a Storage Port`,
			`storage-postgresql-csharp: dependency 'host-aspnetcore-csharp' is not a Storage Port`,
			`storage-postgresql-csharp: dependency 'storage-x' does not exist`,
		]);
		assert.deepStrictEqual(withAdapter({ depends_on: [] }), ['storage-postgresql-csharp: an adapter depends on no Storage Port']);
		assert.deepStrictEqual(validate({ storages: [port, { ...port, id: 'storage-port-csharp-b' }, postgresql] }), [`storage-port-csharp-b: language 'csharp' already has a Storage Port`]);

		// An environment adapter extends a Host of its language and requires at least the same Storage capabilities.
		const derived: IHostLibraryRegistryEntry = { ...aspnetcore, id: 'host-derived-csharp', depends_on: ['host-aspnetcore-csharp', 'storage-port-csharp'] };
		assert.deepStrictEqual(validate({ hosts: [aspnetcore, browser, derived] }), []);
		assert.deepStrictEqual(validate({ hosts: [aspnetcore, browser, { ...derived, requires_storage: ['savedata.save_load'] }] }), [`host-derived-csharp: requires_storage does not include that of the Host 'host-aspnetcore-csharp'`]);
		assert.deepStrictEqual(validate({ hosts: [{ ...aspnetcore, depends_on: [...aspnetcore.depends_on, 'host-derived-csharp'] }, browser, derived] }), [
			'host-aspnetcore-csharp: dependency cycle', 'host-derived-csharp: dependency cycle',
		]);
	});

	test('a registered resource exists in the Library Resource', () => {
		assert.deepStrictEqual(validate({ storageResources: [] }), [
			`storage-port-csharp: resource 'port/csharp' does not exist in the Library Resource`,
			`storage-postgresql-csharp: resource 'postgresql/csharp' does not exist in the Library Resource`,
			`storage-dynamodb-csharp: resource 'dynamodb' does not exist in the Library Resource`,
		]);
		assert.deepStrictEqual(validate({ hostResources: [] }), [
			`host-aspnetcore-csharp: resource 'aspnetcore/csharp' does not exist in the Library Resource`,
			`host-browser-typescript: resource 'web/typescript' does not exist in the Library Resource`,
		]);
		assert.deepStrictEqual(withHost({ resource: 'aspnetcore/cs' }), [`host-aspnetcore-csharp: resource 'aspnetcore/cs' does not exist in the Library Resource`]);
	});

	test('build_target_resolution names registered Libraries of one language and a remote Context with the endpoint', () => {
		assert.deepStrictEqual(withContexts({ backend: { host: 'host-x', storage: 'storage-x' } }), [`app.backend: host 'host-x' is not registered`, `app.backend: storage 'storage-x' is not a registered adapter`]);
		assert.deepStrictEqual(withContexts({ backend: { ...backend, storage: 'storage-port-csharp' } }), [`app.backend: storage 'storage-port-csharp' is not a registered adapter`]);
		assert.deepStrictEqual(withContexts({ backend: { host: backend.host } }), [`app.backend: host 'host-aspnetcore-csharp' requires a storage`]);
		assert.deepStrictEqual(withContexts({ frontend: { host: frontend.host, storage: backend.storage } }), [`app.frontend: host language 'typescript' differs from storage language 'csharp'`]);
		const remote = (name: string | undefined) => `app.frontend: remote_context '${name}' is not a Context of the Build Target that provides persistence.endpoint`;
		assert.deepStrictEqual(withContexts({ frontend }), [remote('backend')]);
		assert.deepStrictEqual(withContexts({ frontend: { ...frontend, remote_context: 'frontend' }, backend }), [remote('frontend')]);
		assert.deepStrictEqual(withContexts({ frontend: { host: frontend.host, persistence: 'remote' }, backend }), [remote(undefined)]);
		assert.deepStrictEqual(withContexts({ frontend: { host: frontend.host, remote_context: 'backend' }, backend }), ['app.frontend: remote_context without remote persistence']);
		assert.deepStrictEqual(withContexts({ backend: { ...backend, persistence: 'remote', remote_context: 'backend' } }), [`app.backend: host 'host-aspnetcore-csharp' does not provide persistence.remote`]);
	});
});
