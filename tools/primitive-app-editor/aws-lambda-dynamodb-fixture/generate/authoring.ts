/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - AWS Lambda / DynamoDB fixture, its project (library.aws-lambda-dynamodb-release-fixture)
 *  Specification SSOT: docs/primitive-app-editor/AWS Lambda DynamoDB Library.md (10. external Build fixture)
 *  Runs in the Editor sources only. The Build outside the Editor uses the committed files.
 *--------------------------------------------------------------------------------------------*/

import { IBuildAuthoringData, POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/buildValidation.js';
import { debugCanvasViewport, layoutDebugCanvas } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/debugViewer.js';
import { BUILTIN_DEPLOY_TEMPLATE_ID, createDeployTemplateRegistry, projectDeployScaffold } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/deployProjection.js';
import { editorDdlResources } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/editorDdlResources.js';
import { externalCompositions } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/hostLibrary/registry.js';
import { parseReleaseLedger } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/libraryRelease/ledger.js';
import { ILibraryLockEntry, LIBRARY_LOCK_DEFAULT_SOURCE, serializeLibraryLock } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/libraryRelease/lock.js';
import { libraryReleaseRegistry } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/libraryRelease/registry.js';
import { IProjectSqliteDatabase } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/projectSqlite.js';
import { rendererCanvas } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/rendererLibrary/contract.js';
import { createPrimitiveRendererExecutorCatalog } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/rendererPrimitive.js';
import { createRendererBindingEntry } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/rendererRegistry.js';
import { RendererRuntime } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/rendererRuntime.js';
import { buildRuntimeExecutionPlan } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/runtimeExecutionPlan.js';
import { IRuntimeFrameInput, RuntimeLoop } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/runtimeLoop.js';
import { RuntimePersistenceHost } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/runtimePersistenceHost.js';
import { createRuntimeState, setRuntimeEntity } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/runtimeState.js';
import { createSchemaSnapshot, prepareSchemaRelease, SchemaReleaseRecordMode } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/schemaRelease.js';
import { authoring, comparableFrame, editorSnapshot, IComparedFrame, persistenceAuthoring, RUNTIME_ACCUM_BINDING, RUNTIME_CHAIN, RUNTIME_CHECK, RUNTIME_INPUT } from '../../e2e/fixture.js';

/** The External Composition whose Libraries the Lock names. */
const COMPOSITION = 'aws-lambda-dynamodb';
const GAUGE_BINDING = '00000000-0000-4000-8000-0000000008e1';

/**
 * The Deploy E2E fixtures as one project: the runtime_check chain (function_output, overwrite and overlay targets) in both Contexts,
 * the Save / Load Bindings of both Contexts, and a Gauge on the end of the chain.
 */
function project(): IBuildAuthoringData {
	const runtime = authoring({});
	const persistence = persistenceAuthoring();
	const chain = [RUNTIME_INPUT, RUNTIME_CHAIN, RUNTIME_ACCUM_BINDING];
	const bindings = runtime.bindings.filter(({ uuid }) => chain.includes(uuid));
	const functions = runtime.functions.filter(({ uuid }) => bindings.some(binding => binding.function.uuid === uuid));
	const renderers = runtime.renderers.filter(({ executor }) => executor === 'Gauge');
	const indexed = <T extends object>(entries: readonly T[]) => entries.map((entry, index) => ({ ...entry, index }));
	return {
		...persistence,
		tables: indexed([...runtime.tables.filter(({ uuid }) => uuid === RUNTIME_CHECK), ...persistence.tables]),
		functions: indexed([...functions, ...persistence.functions]),
		bindings: indexed([...bindings, ...persistence.bindings]),
		dependencies: runtime.dependencies,
		renderers: indexed(renderers),
		rendererBindings: [createRendererBindingEntry({
			uuid: GAUGE_BINDING, renderer: { uuid: renderers[0].uuid }, created_at: renderers[0].created_at,
			bindings: { value: { address: bindings.find(({ uuid }) => uuid === RUNTIME_ACCUM_BINDING)!.target.address } },
		})],
		rawData: [...runtime.rawData.filter(({ table_uuid }) => table_uuid === RUNTIME_CHECK), ...persistence.rawData],
	};
}

/** application.definition.json of the Editor Build of the project. */
function buildDefinition(data: IBuildAuthoringData): string {
	const baseline = prepareSchemaRelease(undefined, createSchemaSnapshot(data.tables, data.enums), { mode: SchemaReleaseRecordMode.Build }, { uuid: '00000000-0000-4000-8000-0000000008ff', createdAt: '2026-12-16T00:00:00.000Z' }).release;
	const { result } = projectDeployScaffold({ ...data, schemaReleases: [baseline], latestSchemaRelease: baseline }, {
		build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT,
		runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
		seed_data: { include: true, raw_data: { tables: data.tables.map(({ uuid }) => uuid), exclude_rows: [] } },
		include: { assets: [], functions: [], scripts: [], config: [] },
		output_path: 'build/out',
		deploy: { template_id: BUILTIN_DEPLOY_TEMPLATE_ID, host: 'linux' },
	}, createDeployTemplateRegistry(), []);
	return result.webProgram.files.find(({ path }) => path === 'application.definition.json')!.content;
}

interface IInitialRow { readonly table: string; readonly row: string; readonly values: Readonly<Record<string, unknown>> }

/** The Raw Data rows, by Machine Identity. A column without a value is null, as the Table read API would answer. */
function initialRows(data: IBuildAuthoringData): readonly IInitialRow[] {
	return data.rawData.flatMap(({ table_uuid, rows }) => rows.map(row => ({
		table: table_uuid, row: row.uuid,
		values: Object.fromEntries(data.tables.find(({ uuid }) => uuid === table_uuid)!.columns.map(({ uuid }) => [uuid, row.values[uuid] ?? null])),
	})));
}

/** The Libraries of the composition, those they depend on and the react Renderer, at the versions of the Ledger, with their Contracts. */
function buildLock(ledger: string): string {
	const { frontend, backend } = externalCompositions[COMPOSITION];
	const entryOf = (id: string) => libraryReleaseRegistry.libraries.find(library => library.id === id)!;
	const ids = new Set<string>();
	const pending = [frontend.host, backend.host, backend.storage!, 'renderer-react'];
	for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
		ids.add(id);
		pending.push(...Object.keys(entryOf(id).depends_on));
	}
	const released = parseReleaseLedger(ledger);
	const locked = (entries: readonly { readonly id: string; readonly version: string }[]) => new Map<string, ILibraryLockEntry>(entries.map(({ id, version }) => {
		const release = released.find(candidate => candidate.id === id && candidate.version === version);
		if (!release) {
			throw new Error(`${id} ${version} is not in the Ledger`);
		}
		return [id, { version, sha256: release.sha256 }];
	}));
	const libraries = [...ids].sort().map(entryOf);
	const contracts = [...new Set(libraries.map(library => library.implements.contract))].sort().map(id => libraryReleaseRegistry.contracts.find(contract => contract.id === id)!);
	return serializeLibraryLock({ schema: 1, source: LIBRARY_LOCK_DEFAULT_SOURCE, contracts: locked(contracts), libraries: locked(libraries) });
}

// #region Editor Runtime

type Frame = Pick<IRuntimeFrameInput, 'progress' | 'input' | 'events'>;
const frame = (input: Record<string, unknown> = {}, ...events: string[]): Frame => ({ progress: 0, input, events: events.map(key => ({ key })) });

/** Each run is a new Runtime (a cold start, or a page load) on the Storage the runs before it left. */
const runs: readonly (readonly Frame[])[] = [
	// The Load finds nothing; the chain runs with an input, a frame reject and without the input.
	[frame({}, 'load'), frame({ boost: 2 }), frame({ boost: 'not-a-number' }), frame()],
	[frame({ save: true }), frame({}, 'load'), frame({ boost: -1.5 })],
	[frame({}, 'load'), frame()],
];

async function editorRuns(data: IBuildAuthoringData, context: 'frontend' | 'backend', rows: readonly IInitialRow[], database: Pick<IProjectSqliteDatabase, 'transaction'>) {
	const bindings = data.bindings.filter(binding => (binding.execution.contexts as readonly string[]).includes(context));
	const results: object[] = [];
	for (const frames of runs) {
		const state = createRuntimeState();
		rows.forEach(({ table, row, values }) => setRuntimeEntity(state, table, row, structuredClone(values)));
		const plan = buildRuntimeExecutionPlan(state, { functions: data.functions, bindings, dependencies: data.dependencies, tables: data.tables, catalog: data.executorCatalog });
		const host = new RuntimePersistenceHost(new RuntimeLoop(state, plan), database);
		const canvas = RendererRuntime.build(state, { renderers: data.renderers, bindings: data.rendererBindings, tables: data.tables, assets: [], catalog: createPrimitiveRendererExecutorCatalog() });
		const initial = comparableFrame(false, undefined, editorSnapshot(host.loop.state)).state;
		const compared: { readonly input: Frame; readonly expect: IComparedFrame }[] = [];
		for (const [time, input] of frames.entries()) {
			let expect: IComparedFrame;
			try {
				const result = await host.step(structuredClone({ time: time + 1, ...input }));
				const targets = [...result.targets].map(([key, value]) => {
					const [table_uuid, row_uuid, column_uuid] = key.split('/');
					return { table_uuid, row_uuid, column_uuid, value };
				});
				expect = comparableFrame(true, structuredClone({ executed: result.executed, targets, persistence: result.persistence, diagnostics: result.diagnostics }), editorSnapshot(host.loop.state));
			} catch {
				expect = comparableFrame(false, undefined, editorSnapshot(host.loop.state));
			}
			compared.push({ input, expect });
		}
		const items = layoutDebugCanvas({ camera: rendererCanvas.identityCamera, items: canvas.project().map(projection => ({ ...projection, entities: [] })) });
		results.push({
			initial, frames: compared,
			...(context === 'frontend' ? {
				canvas: items.map(item => ({
					binding_uuid: item.binding_uuid, executor: item.executor, x: item.left - debugCanvasViewport.width / 2, y: item.top - debugCanvasViewport.height / 2,
					...(item.kind === 'gauge' ? { gauge_ratio: item.gauge, text: item.text } : {}),
				})),
			} : {}),
		});
	}
	return results;
}

// #endregion

/** file name -> content. `openDatabase` returns an empty database with the given schema. */
export async function generateFixture(ledger: string, openDatabase: (ddl: string) => Pick<IProjectSqliteDatabase, 'transaction'>): Promise<Record<string, string>> {
	const data = project();
	const rows = initialRows(data);
	const json = (value: unknown) => `${JSON.stringify(value, undefined, '\t')}\n`;
	const database = openDatabase(editorDdlResources.find(({ name }) => name === '001_savedata.sql')!.sql);
	return {
		'application.definition.json': buildDefinition(data),
		'initial-state.json': json({ rows }),
		'library.lock.json': buildLock(ledger),
		'e2e/editor-runtime.json': json({
			// Both Contexts use the same Storage, as in the deployed Application.
			backend: await editorRuns(data, 'backend', rows, database),
			frontend: await editorRuns(data, 'frontend', rows, database),
		}),
	};
}
