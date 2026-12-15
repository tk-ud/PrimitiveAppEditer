/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library Integration (build.primitive-library-integration)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Primitive Library Integration);
 *  boundary: 17. Primitive Library Registry, 19. Execution Context
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import {
	BuildValidationError, BuildValidationStage, IBuildAuthoringData, POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE, validateBuild,
} from '../../common/buildValidation.js';
import { createFunctionBindingEntry, IFunctionBindingArgument, IFunctionBindingEntry } from '../../common/functionBinding.js';
import { createFunctionPrimitiveExecutorCatalog, linearDefinition, loadDefinition, saveDefinition, setDefinition, toFunctionRegistryEntryInput } from '../../common/functionPrimitive.js';
import { createFunctionRegistryEntry, IFunctionRegistryEntry } from '../../common/functionRegistry.js';
import { primitiveLibraryResources } from '../../common/primitiveLibrary/primitiveLibraryResources.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import {
	BuildTargetExecutionContexts, postgresqlWebApplicationExecutionContexts, PrimitiveLibraryIntegrationError, projectPrimitiveLibraryFiles, resolvePrimitiveLibraryIntegration,
} from '../../common/primitiveLibraryIntegration.js';
import { createTableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';
import { projectWebProgramApplicationOutput } from '../../common/webProgramProjection.js';

const TABLE = '00000000-0000-4000-8000-0000000001a1';
const ROW = '00000000-0000-4000-8000-0000000001b1';
const VALUE = '00000000-0000-4000-8000-0000000001c1';
const DATA = '00000000-0000-4000-8000-0000000001c2';
const LINEAR = '00000000-0000-4000-8000-0000000001f1';
const SAVE = '00000000-0000-4000-8000-0000000001f2';
const LOAD = '00000000-0000-4000-8000-0000000001f3';
const SET = '00000000-0000-4000-8000-0000000001f4';
const A = '00000000-0000-4000-8000-0000000001d1';
const B = '00000000-0000-4000-8000-0000000001d2';
const NOW = '2026-12-15T00:00:00.000Z';
const now = () => new Date(NOW);

const functions: readonly IFunctionRegistryEntry[] = [
	createFunctionRegistryEntry({ uuid: LINEAR, ...toFunctionRegistryEntryInput(linearDefinition, 0) }, undefined, now),
	createFunctionRegistryEntry({ uuid: SAVE, ...toFunctionRegistryEntryInput(saveDefinition, 1) }, undefined, now),
	createFunctionRegistryEntry({ uuid: LOAD, ...toFunctionRegistryEntryInput(loadDefinition, 2) }, undefined, now),
	createFunctionRegistryEntry({ uuid: SET, ...toFunctionRegistryEntryInput(setDefinition, 3), input: [{ name: 'value', kind: 'double' }], output: { kind: 'double' } }, undefined, now),
];

const address = (column: string) => ({ table_uuid: TABLE, row_uuid: ROW, column_uuid: column });

function binding(uuid: string, fn: string, contexts: readonly string[] | undefined, inputs: Record<string, IFunctionBindingArgument>, column = VALUE): IFunctionBindingEntry {
	return createFunctionBindingEntry({
		uuid, index: 0, function: { uuid: fn }, constructor: {}, execution: contexts ? { kind: 'tick', contexts } : { kind: 'tick' },
		inputs, target: { address: address(column), merge: { kind: 'overwrite' } },
	}, undefined, now);
}

const linear = (uuid: string, contexts: readonly string[] | undefined) => binding(uuid, LINEAR, contexts, { x: { source: 'constant', value: 2 } });

/**
 * `assert.throws` with a predicate: the browser test runner's assert shim treats a function
 * validator as a constructor (`instanceof`), which an arrow function cannot be, so the
 * predicate is checked explicitly here.
 */
function throwsWhere(run: () => unknown, predicate: (error: unknown) => boolean, message: string): void {
	let thrown: { error: unknown } | undefined;
	try {
		run();
	} catch (error) {
		thrown = { error };
	}
	assert.ok(thrown, `expected an error: ${message}`);
	assert.ok(predicate(thrown.error), `unexpected error (${message}): ${thrown.error instanceof Error ? thrown.error.message : String(thrown.error)}`);
}

function rejects(run: () => unknown, message: RegExp): void {
	throwsWhere(run, error => error instanceof PrimitiveLibraryIntegrationError && message.test(error.message), String(message));
}

suite('Primitive App Editor - Primitive Library Integration (31. Function Executor Validate / Library output)', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('PostgreSQL Web Application Output: frontend -> browser / typescript, backend -> dotnet / csharp, both with a Persistence Host', () => {
		const [resolved] = resolvePrimitiveLibraryIntegration([linear(A, ['backend', 'frontend'])], functions, postgresqlWebApplicationExecutionContexts);
		assert.strictEqual(resolved.executor, 'Linear');
		assert.deepStrictEqual(resolved.contexts.map(context => [context.context, context.environment, context.language, context.implementation.path]),
			[['backend', 'dotnet', 'csharp', 'csharp/Linear.cs'], ['frontend', 'browser', 'typescript', 'typescript/linear.ts']]);
		assert.deepStrictEqual({ constructor: resolved.constructor, parameters: resolved.parameters, kinds: resolved.kinds }, { constructor: { subtract_b: false }, parameters: { a: 1, b: 0 }, kinds: {} });
		// Save / Load resolve in both Contexts (the Target supplies a Persistence Host to both).
		assert.strictEqual(resolvePrimitiveLibraryIntegration([binding(A, SAVE, ['frontend', 'backend'], { data: { source: 'constant', value: { hp: 1 } } }, DATA)], functions, postgresqlWebApplicationExecutionContexts).length, 1);
		// Kind Variables are resolved from the Registry entry (Set<T> registered as double).
		assert.deepStrictEqual(resolvePrimitiveLibraryIntegration([binding(A, SET, ['frontend'], { value: { source: 'constant', value: 1 } })], functions, postgresqlWebApplicationExecutionContexts)[0].kinds, { T: 'double' });
	});

	test('rejects: execution context undefined / unsupported execution context / missing implementation / incompatible environment / host capability unavailable', () => {
		rejects(() => resolvePrimitiveLibraryIntegration([linear(A, undefined)], functions, postgresqlWebApplicationExecutionContexts),
			new RegExp(`^binding '${A}' executor 'Linear': execution context undefined`));
		const backendOnly: BuildTargetExecutionContexts = { backend: postgresqlWebApplicationExecutionContexts.backend };
		rejects(() => resolvePrimitiveLibraryIntegration([linear(A, ['frontend', 'backend'])], functions, backendOnly),
			new RegExp(`^binding '${A}' executor 'Linear' context 'frontend': unsupported execution context`));
		rejects(() => resolvePrimitiveLibraryIntegration([linear(A, ['frontend'])], functions, { frontend: { environment: 'jvm', language: 'kotlin', persistenceHost: true } }),
			new RegExp(`^binding '${A}' executor 'Linear' context 'frontend' language 'kotlin': missing implementation`));
		// Dart Library exists but no Target integrates it: a flutter environment is incompatible with the dart (Dart VM) implementation.
		rejects(() => resolvePrimitiveLibraryIntegration([linear(A, ['frontend'])], functions, { frontend: { environment: 'flutter', language: 'dart', persistenceHost: true } }),
			new RegExp(`^binding '${A}' executor 'Linear' context 'frontend' language 'dart': incompatible environment 'flutter'`));
		const noHost: BuildTargetExecutionContexts = { ...postgresqlWebApplicationExecutionContexts, frontend: { ...postgresqlWebApplicationExecutionContexts.frontend, persistenceHost: false } };
		rejects(() => resolvePrimitiveLibraryIntegration([binding(A, LOAD, ['frontend'], {}, DATA)], functions, noHost),
			new RegExp(`^binding '${A}' executor 'Load' context 'frontend' language 'typescript': host capability unavailable`));
		assert.strictEqual(resolvePrimitiveLibraryIntegration([linear(A, ['frontend'])], functions, noHost).length, 1, 'a non-Persistence primitive needs no Host');
	});

	test('cross-context dependency: a function_output consumer runs only in Contexts its producer runs in', () => {
		const consumer = (contexts: readonly string[]) => binding(B, LINEAR, contexts, { x: { source: 'function_output', function_binding_uuid: A } });
		assert.strictEqual(resolvePrimitiveLibraryIntegration([linear(A, ['frontend', 'backend']), consumer(['backend'])], functions, postgresqlWebApplicationExecutionContexts).length, 2);
		rejects(() => resolvePrimitiveLibraryIntegration([linear(A, ['backend']), consumer(['frontend', 'backend'])], functions, postgresqlWebApplicationExecutionContexts),
			new RegExp(`^binding '${B}' executor 'Linear' context 'frontend' language 'typescript': cross-context dependency on the function_output of binding '${A}'`));
	});

	test('Library files: only used executors, per Context, verbatim from the Library Resource, deterministic paths', () => {
		const resolved = resolvePrimitiveLibraryIntegration([linear(A, ['backend']), binding(B, SET, ['frontend'], { value: { source: 'constant', value: 1 } })], functions, postgresqlWebApplicationExecutionContexts);
		const backend = projectPrimitiveLibraryFiles(resolved, 'backend', 'api/PrimitiveLibrary/');
		const frontend = projectPrimitiveLibraryFiles(resolved, 'frontend', 'ui/lib/primitive-library/');
		assert.deepStrictEqual(backend.map(file => [file.path, file.resource]), [['api/PrimitiveLibrary/Linear.cs', 'csharp/Linear.cs'], ['api/PrimitiveLibrary/Support.cs', 'csharp/Support.cs']]);
		assert.deepStrictEqual(frontend.map(file => [file.path, file.resource]), [['ui/lib/primitive-library/set.ts', 'typescript/set.ts'], ['ui/lib/primitive-library/support.ts', 'typescript/support.ts']]);
		for (const file of [...backend, ...frontend]) {
			assert.strictEqual(file.content, primitiveLibraryResources.find(resource => resource.path === file.resource)!.content);
		}
		assert.deepStrictEqual(projectPrimitiveLibraryFiles([], 'backend', 'api/PrimitiveLibrary/'), [], 'no used executor -> no Library file (not even Support)');
	});

	function authoring(bindings: readonly IFunctionBindingEntry[], workingDirectoryPaths: readonly string[] = []): IBuildAuthoringData {
		const columns = [
			{ uuid: VALUE, index: 0, name: 'value', kind: TableColumnKind.Double, not_null: false, writable: true, searchable: true },
			{ uuid: DATA, index: 1, name: 'data', kind: TableColumnKind.Json, not_null: false, writable: true, searchable: false },
		];
		return {
			tables: [createTableRegistryEntry({ uuid: TABLE, index: 0, schema: LogicalNamespace.Items, name: 'state', columns, created_at: NOW })],
			enums: [], relations: [], functions, bindings, dependencies: [], renderers: [], rendererBindings: [], assets: [],
			rawData: [{ table_uuid: TABLE, rows: [{ uuid: ROW, values: { [VALUE]: 0 } }] }],
			workingDirectoryPaths, executorCatalog: createFunctionPrimitiveExecutorCatalog(),
		};
	}

	const configuration = (functionsIncluded: readonly string[] = []) => ({
		build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT, runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
		seed_data: { include: true, raw_data: { tables: [TABLE], exclude_rows: [] } },
		include: { assets: [], functions: functionsIncluded, scripts: [], config: [] }, output_path: 'build/out',
	});

	test('Build: violations are stage FunctionExecutor BuildValidationErrors; nothing is required in include.functions', () => {
		assert.ok(validateBuild(authoring([linear(A, ['frontend'])]), configuration()));
		throwsWhere(() => validateBuild(authoring([linear(A, ['backend']), binding(B, LINEAR, ['frontend'], { x: { source: 'function_output', function_binding_uuid: A } })]), configuration()),
			error => error instanceof BuildValidationError && error.stage === BuildValidationStage.FunctionExecutor && /cross-context dependency/.test(error.message), 'cross-context dependency');
	});

	test('Output: Library files, FunctionRuntime / functions.ts per Context; Application code colliding with a Library path is rejected', () => {
		const { result } = projectWebProgramApplicationOutput(authoring([linear(A, ['backend']), binding(B, SET, ['frontend'], { value: { source: 'constant', value: 1 } })]), configuration());
		const paths = result.files.map(file => file.path);
		assert.ok(paths.includes('api/PrimitiveLibrary/Linear.cs') && paths.includes('ui/lib/primitive-library/set.ts'));
		assert.ok(!paths.includes('api/PrimitiveLibrary/Set.cs') && !paths.includes('ui/lib/primitive-library/linear.ts'), 'an executor is emitted only in the Contexts it is used');
		const content = (path: string) => result.files.find(file => file.path === path)!.content;
		const runtime = content('api/FunctionRuntime.cs');
		assert.match(runtime, /\["Linear"\] = global::PrimitiveAppEditor\.PrimitiveLibrary\.Linear\.EvaluateArguments/);
		assert.doesNotMatch(runtime, /\["Set"\] = /);
		assert.match(runtime, new RegExp(`""${A}"":\\{""executor"":""Linear""`), 'the backend call table is embedded');
		assert.ok(!runtime.includes(B), 'a frontend-only binding is not in the backend table');
		assert.match(runtime, /CorePrimitives\.Executors\.Contains\(function\.Executor\)[\s\S]*throw new InvalidOperationException/);
		const program = content('api/Program.cs');
		assert.ok(program.indexOf('app.Services.GetRequiredService<FunctionRuntime>();') < program.indexOf('app.MapGet('), 'the runtime is created before any endpoint');
		assert.match(program, /FunctionInvocationStatus\.NotInBackendContext => Results\.Problem\(statusCode: StatusCodes\.Status404NotFound/);
		const functionsTs = content('ui/lib/functions.ts');
		assert.match(functionsTs, /import \{ setImplementation \} from '\.\/primitive-library\/set';/);
		assert.ok(functionsTs.includes(`"${B}": {`) && !functionsTs.includes(A), 'only frontend bindings are evaluated locally');
		assert.doesNotMatch(functionsTs, /\bfetch\(|API_BASE|https?:\/\//);
		// Deterministic.
		assert.strictEqual(JSON.stringify(projectWebProgramApplicationOutput(authoring([linear(A, ['backend']), binding(B, SET, ['frontend'], { value: { source: 'constant', value: 1 } })]), configuration()).result), JSON.stringify(result));
		// A hand-written file mapping onto a Library path is rejected (never overwritten).
		// Application C# code always maps under api/Application/, so it never lands on api/PrimitiveLibrary/.
		const csharp = projectWebProgramApplicationOutput(authoring([linear(A, ['backend'])], ['functions/PrimitiveLibrary/Linear.cs']), configuration(['functions/PrimitiveLibrary/Linear.cs'])).result;
		assert.deepStrictEqual(csharp.application.map(file => file.path), ['api/Application/PrimitiveLibrary/Linear.cs']);
		assert.strictEqual(csharp.files.find(file => file.path === 'api/PrimitiveLibrary/Linear.cs')!.content, primitiveLibraryResources.find(resource => resource.path === 'csharp/Linear.cs')!.content);
		throwsWhere(() => projectWebProgramApplicationOutput(authoring([binding(B, SET, ['frontend'], { value: { source: 'constant', value: 1 } })], ['functions/ui/lib/primitive-library/set.ts']), configuration(['functions/ui/lib/primitive-library/set.ts'])),
			error => error instanceof BuildValidationError && /collides with the generated file 'ui\/lib\/primitive-library\/set\.ts'/.test(error.message), 'library path collision');
	});
});
