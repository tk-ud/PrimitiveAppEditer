/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Host / Storage Library Integration of the Build tests (library.host-storage-build-integration)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (7. Build Target resolution, 8. Capability, 11. Verification)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { BuildValidationError, BuildValidationStage, IBuildAuthoringData, POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE, validateBuild } from '../../common/buildValidation.js';
import { createFunctionBindingEntry } from '../../common/functionBinding.js';
import { createFunctionPrimitiveExecutorCatalog, linearDefinition, loadDefinition, saveDefinition, toFunctionRegistryEntryInput } from '../../common/functionPrimitive.js';
import { createFunctionRegistryEntry } from '../../common/functionRegistry.js';
import { buildTargetResolution, hostLibraryRegistry, IBuildTargetContext } from '../../common/hostLibrary/registry.js';
import { executionContextsOf, HostStorageIntegrationError, IBuildTargetRegistries, IHostIntegrationInput, integratedHostContexts, projectHostStorageFiles, requiredCapabilities, resolveBuildTarget, validateHostCapabilities } from '../../common/hostStorageIntegration.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { storageLibraryRegistry } from '../../common/storageLibrary/registry.js';
import { createTableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';
import { projectWebProgramApplicationOutput } from '../../common/webProgramProjection.js';

const uuid = (suffix: string) => `00000000-0000-4000-8000-0000000009${suffix}`;
const [TABLE, ROW, VALUE, DATA, SAVED, BINDING] = ['a1', 'b1', 'c1', 'c2', 'c3', 'd1'].map(uuid);
const NOW = '2026-12-22T00:00:00.000Z';
const now = () => new Date(NOW);
const address = (column: string) => ({ table_uuid: TABLE, row_uuid: ROW, column_uuid: column });

const functions = [linearDefinition, saveDefinition, loadDefinition].map((definition, i) => createFunctionRegistryEntry({ uuid: uuid(`f${i}`), ...toFunctionRegistryEntryInput(definition, i) }, undefined, now));

function binding(executor: 'Linear' | 'Save' | 'Load', contexts: readonly string[]) {
	const persistence = executor !== 'Linear';
	return createFunctionBindingEntry({
		uuid: BINDING, index: 0, function: { uuid: functions.find(entry => entry.executor === executor)!.uuid }, constructor: {},
		execution: { kind: persistence ? 'input' : 'tick', contexts },
		inputs: executor === 'Load' ? {} : executor === 'Save' ? { data: { source: 'state', address: address(DATA) } } : { x: { source: 'state', address: address(VALUE) } },
		parameters: persistence ? { key: { source: 'constant', value: 'slot' } } : {},
		target: { address: address(executor === 'Linear' ? VALUE : executor === 'Save' ? SAVED : DATA), merge: { kind: 'overwrite' } },
	}, undefined, now);
}

const input = (executor: 'Linear' | 'Save' | 'Load', contexts: readonly string[]): IHostIntegrationInput => ({ bindings: [binding(executor, contexts)], functions, rendererBindings: [], rendererEnvironment: 'browser' });

interface IChange {
	readonly without?: string;
	readonly contexts?: (contexts: Readonly<Record<string, IBuildTargetContext>>) => Readonly<Record<string, IBuildTargetContext>>;
}

/** The bundled Registries where no Library provides `without`, or with other Contexts. */
function registries({ without, contexts }: IChange): IBuildTargetRegistries {
	const reduce = <T extends { readonly capabilities: readonly string[] }>(entry: T): T => ({ ...entry, capabilities: entry.capabilities.filter(capability => capability !== without) });
	const resolution = buildTargetResolution['postgresql-web-application'];
	return {
		hosts: hostLibraryRegistry.map(reduce), storages: storageLibraryRegistry.map(reduce),
		buildTargets: { app: { build_target: resolution.build_target, contexts: contexts?.(resolution.contexts) ?? resolution.contexts } },
	};
}

const configuration = {
	build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT, runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
	seed_data: { include: true, raw_data: { tables: [TABLE], exclude_rows: [] } }, include: { assets: [], functions: [], scripts: [], config: [] }, output_path: 'build/out',
};

function authoring(executor: 'Linear' | 'Save' | 'Load', contexts: readonly string[]): IBuildAuthoringData {
	const columns = ([[VALUE, 'value', TableColumnKind.Double], [DATA, 'data', TableColumnKind.Json], [SAVED, 'saved', TableColumnKind.Bool]] as const)
		.map(([column, name, kind], index) => ({ uuid: column, index, name, kind, not_null: false, writable: true, searchable: false }));
	return {
		tables: [createTableRegistryEntry({ uuid: TABLE, index: 0, schema: LogicalNamespace.Items, name: 'state', columns, created_at: NOW })],
		enums: [], relations: [], functions, bindings: [binding(executor, contexts)], dependencies: [], renderers: [], rendererBindings: [], assets: [],
		rawData: [{ table_uuid: TABLE, rows: [{ uuid: ROW, values: { [VALUE]: 1 } }] }], workingDirectoryPaths: [], executorCatalog: createFunctionPrimitiveExecutorCatalog(),
	};
}

/** The Function Executor Validate reject of a Build. (`assert.throws` of the browser runner takes no arrow function.) */
function rejected(run: () => unknown): string {
	try {
		run();
	} catch (error) {
		assert.ok(error instanceof BuildValidationError, String(error));
		assert.strictEqual(error.stage, BuildValidationStage.FunctionExecutor);
		return error.message;
	}
	assert.fail('expected a reject');
}

suite('Primitive App Editor - Host / Storage Library Integration (Host Storage Library 7. / 8.)', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const bundled = resolveBuildTarget(POSTGRESQL_WEB_APPLICATION_OUTPUT);

	test('a Build Target is resolved through build_target_resolution only', () => {
		assert.deepStrictEqual([...bundled.values()].map(({ context, host, storage, remoteContext }) => [context, host.id, storage?.id, remoteContext]), [
			['frontend', 'host-browser-typescript', undefined, 'backend'], ['backend', 'host-aspnetcore-csharp', 'storage-postgresql-csharp', undefined],
		]);
		assert.deepStrictEqual(executionContextsOf(bundled), { frontend: { environment: 'browser', language: 'typescript' }, backend: { environment: 'dotnet', language: 'csharp' } });
		assert.strictEqual(resolveBuildTarget('Another Output').size, 0);
		assert.throws(() => resolveBuildTarget(POSTGRESQL_WEB_APPLICATION_OUTPUT, { ...registries({}), storages: [] }), HostStorageIntegrationError);
	});

	test('the required capabilities follow the Contexts and executors of the Bindings', () => {
		const required = (value: IHostIntegrationInput) => requiredCapabilities(value, bundled).map(({ context, capability, library }) => `${context} ${capability} ${library?.id}`);
		assert.deepStrictEqual(required(input('Linear', ['frontend', 'backend'])), [
			'backend runtime.http host-aspnetcore-csharp', 'backend state.initial_read storage-postgresql-csharp', 'frontend runtime.frame_loop host-browser-typescript',
		]);
		const performed = ['backend persistence.host host-aspnetcore-csharp', 'backend savedata.save_load storage-postgresql-csharp'];
		assert.deepStrictEqual(required(input('Save', ['backend'])), ['backend runtime.http host-aspnetcore-csharp', 'backend state.initial_read storage-postgresql-csharp', ...performed]);
		assert.deepStrictEqual(required(input('Load', ['frontend'])), [
			'frontend runtime.frame_loop host-browser-typescript', 'frontend persistence.remote host-browser-typescript', 'backend persistence.endpoint host-aspnetcore-csharp', ...performed,
		]);
		const renderer = { bindings: [], functions, rendererBindings: [{ uuid: BINDING }], rendererEnvironment: 'browser' };
		assert.deepStrictEqual(required(renderer), ['frontend runtime.frame_loop host-browser-typescript']);
		assert.deepStrictEqual(required({ ...renderer, rendererBindings: [] }), []);
	});

	test('the Contexts whose Host runs, and the files of their Libraries', () => {
		const contexts = (value: IHostIntegrationInput) => integratedHostContexts(value, bundled).map(({ context }) => context);
		assert.deepStrictEqual(contexts(input('Linear', ['backend'])), ['backend']);
		assert.deepStrictEqual(contexts(input('Linear', ['frontend'])), ['frontend']);
		assert.deepStrictEqual(contexts(input('Save', ['frontend'])), ['frontend', 'backend'], 'the backend performs the Save');
		assert.deepStrictEqual(contexts({ ...input('Linear', ['backend']), bindings: [], rendererBindings: [{ uuid: BINDING }] }), ['frontend']);
		assert.deepStrictEqual(contexts({ ...input('Linear', ['backend']), bindings: [] }), []);

		assert.deepStrictEqual(projectHostStorageFiles([]), []);
		const files = projectHostStorageFiles([...bundled.values()]);
		assert.deepStrictEqual(projectHostStorageFiles([...bundled.values()].reverse()), files, 'deterministic');
		assert.deepStrictEqual([...new Set(files.map(({ path }) => path.slice(0, path.lastIndexOf('/') + 1)))], ['api/PrimitiveHost/', 'api/PrimitiveStorage/Port/', 'api/PrimitiveStorage/PostgreSql/', 'ui/lib/primitive-host/']);
		const renamed = [{ ...bundled.get('backend')!, host: { ...hostLibraryRegistry[0], id: 'host-x' } }];
		assert.throws(() => projectHostStorageFiles(renamed, { ...registries({}), hosts: [renamed[0].host] }), /'host-x' has no Output directory/);
	});

	test('Build: the Runtime Library of the backend and its support source are output exactly when the backend Host is (Issue #371)', () => {
		const output = (executor: 'Linear' | 'Save' | 'Load', contexts: readonly string[]) => {
			const paths = projectWebProgramApplicationOutput(authoring(executor, contexts), configuration).result.files.map(({ path }) => path);
			return {
				host: paths.includes('api/PrimitiveHost/PrimitiveHost.cs'), runtime: paths.some(path => path.startsWith('api/RuntimeCore/')),
				primitives: paths.filter(path => path.startsWith('api/PrimitiveLibrary/')).map(path => path.slice(path.lastIndexOf('/') + 1)),
			};
		};
		for (const executor of ['Save', 'Load'] as const) {
			assert.deepStrictEqual(output(executor, ['frontend']), { host: true, runtime: true, primitives: ['Support.cs'] }, `${executor}: no executor implementation, because none runs in the backend`);
			for (const contexts of [['backend'], ['frontend', 'backend']]) {
				assert.deepStrictEqual(output(executor, contexts), { host: true, runtime: true, primitives: [`${executor}.cs`, 'Support.cs'] }, `${executor} ${contexts}`);
			}
		}
		assert.deepStrictEqual(output('Linear', ['frontend']), { host: false, runtime: false, primitives: [] }, 'no backend Host is needed');
	});

	test('Build: every missing capability rejects at Function Executor Validate, naming context, capability and library', () => {
		for (const [executor, contexts, without, context, library] of [
			['Linear', ['frontend'], 'runtime.frame_loop', 'frontend', 'host-browser-typescript'],
			['Linear', ['backend'], 'runtime.http', 'backend', 'host-aspnetcore-csharp'],
			['Linear', ['backend'], 'state.initial_read', 'backend', 'storage-postgresql-csharp'],
			['Save', ['backend'], 'persistence.host', 'backend', 'host-aspnetcore-csharp'],
			['Load', ['backend'], 'savedata.save_load', 'backend', 'storage-postgresql-csharp'],
			['Save', ['frontend'], 'persistence.remote', 'frontend', 'host-browser-typescript'],
			['Load', ['frontend'], 'persistence.endpoint', 'backend', 'host-aspnetcore-csharp'],
			['Save', ['frontend'], 'savedata.save_load', 'backend', 'storage-postgresql-csharp'],
		] as const) {
			validateBuild(authoring(executor, contexts), configuration);
			const message = rejected(() => validateBuild(authoring(executor, contexts), configuration, registries({ without })));
			assert.ok(message.includes(`binding '${BINDING}' executor '${executor}' context '${contexts[0]}'`), message);
			assert.ok(message.includes(`host capability unavailable (context '${context}' capability '${without}' library '${library}')`), message);
		}
		validateBuild(authoring('Linear', ['frontend', 'backend']), configuration, registries({ without: 'savedata.save_load' }));
	});

	test('a Context without a Storage or remote Context rejects a Save, and an undefined Context is not replaced', () => {
		const noStorage = resolveBuildTarget(POSTGRESQL_WEB_APPLICATION_OUTPUT, registries({ contexts: ({ backend }) => ({ backend: { host: backend.host } }) }));
		assert.throws(() => validateHostCapabilities(input('Save', ['backend']), noStorage), /context 'backend' capability 'savedata\.save_load' has no library/);
		const noRemote = resolveBuildTarget(POSTGRESQL_WEB_APPLICATION_OUTPUT, registries({ contexts: ({ frontend, backend }) => ({ frontend: { host: frontend.host }, backend }) }));
		assert.throws(() => validateHostCapabilities(input('Save', ['frontend']), noRemote), /context 'frontend' capability 'persistence\.host' library 'host-browser-typescript'/);
		assert.match(rejected(() => validateBuild(authoring('Linear', ['frontend']), configuration, registries({ contexts: ({ backend }) => ({ backend }) }))), /unsupported execution context/);
	});
});
