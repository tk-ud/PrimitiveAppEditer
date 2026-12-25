/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Function Binding Execution Context (binding.execution-context)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (19 Execution Context), Editor UI.md (11 Execution Context)
 *  Boundary: App Editer.md (5 Built-in DDL, 19 Function Binding, 22 Function Runtime), Editor UI.md (6 Inline Validation)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { join } from '../../../../../base/common/path.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { FileService } from '../../../../../platform/files/common/fileService.js';
import { DiskFileSystemProvider } from '../../../../../platform/files/node/diskFileSystemProvider.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import { createApplicationOutput } from '../../common/applicationOutput.js';
import { POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE, validateBuild } from '../../common/buildValidation.js';
import { DataEditorSelection, DataEditorTabs } from '../../common/dataEditor.js';
import { IDynamicResolveContext } from '../../common/dynamicResolve.js';
import { EditorDdlMigrator } from '../../common/editorDdl.js';
import { editorDdlResources } from '../../common/editorDdlResources.js';
import { EnumRegistryIndex, readEnumRegistry } from '../../common/enumRegistry.js';
import {
	createFunctionBindingEntry, createFunctionBindingExecutionContexts, decodeFunctionBindingRow, encodeFunctionBindingRow, FunctionBindingError, functionBindingExecutionContexts,
	functionBindingPhysicalTable, FunctionBindingService, IFunctionBindingEntry, IFunctionBindingEntryInput, readFunctionBindings, sameFunctionBindingExecutionContexts,
} from '../../common/functionBinding.js';
import { FunctionDependencyService } from '../../common/functionDependency.js';
import { createFunctionPrimitiveExecutorCatalog, linearDefinition, toFunctionRegistryEntryInput } from '../../common/functionPrimitive.js';
import { createFunctionRegistryEntry, getFunctionRegistryInsert, readFunctionRegistry } from '../../common/functionRegistry.js';
import {
	executionContextsUnspecifiedNotice, IInspectorFunctionBindingComponent, IInspectorViewContent, InspectorCommand, InspectorExecutionContextsState, isInspectorEmpty, RegistryDrivenInspector,
} from '../../common/inspector.js';
import { openProjectDirectory, ProjectOpenStatus } from '../../common/projectDirectory.js';
import { LogicalNamespace, ProjectSqliteStorage } from '../../common/projectSqlite.js';
import { RawDataService } from '../../common/rawData.js';
import { RegistryService } from '../../common/registryService.js';
import { readRelationRegistry } from '../../common/relationRegistry.js';
import { readRendererBindings, readRendererRegistry, RendererBindingService } from '../../common/rendererRegistry.js';
import { IResolverServices, Resolver } from '../../common/resolver.js';
import { loadRuntimeExecutionPlan } from '../../common/runtimeExecutionPlan.js';
import { RuntimeLoop } from '../../common/runtimeLoop.js';
import { readTableRegistry, TableColumnKind } from '../../common/tableRegistry.js';
import { ProjectSqliteDatabaseFactory } from '../../node/projectSqliteDatabase.js';

const PLAYER = '00000000-0000-4000-8000-0000000000a2';
const FATIGUE = '00000000-0000-4000-8000-0000000000c1';
const ROW = '00000000-0000-4000-8000-0000000000b1';
const FN = '00000000-0000-4000-8000-0000000000f1';
const A = '00000000-0000-4000-8000-0000000000d1';
const B = '00000000-0000-4000-8000-0000000000d2';
const C = '00000000-0000-4000-8000-0000000000d3';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const catalog = createFunctionPrimitiveExecutorCatalog();
const now = () => new Date('2026-12-15T00:00:00Z');
const address = { table_uuid: PLAYER, row_uuid: ROW, column_uuid: FATIGUE };

function binding(uuid: string, index: number, extra: Record<string, unknown> = {}): IFunctionBindingEntryInput {
	return {
		uuid, index, function: { uuid: FN }, constructor: {}, execution: { kind: 'tick' },
		inputs: { x: { source: 'state', address } }, parameters: { a: { source: 'constant', value: 2 }, b: { source: 'constant', value: 1 } },
		target: { address, merge: { kind: 'overwrite' } }, ...extra,
	} as IFunctionBindingEntryInput;
}

suite('Primitive App Editor - Function Binding Execution Context (binding.execution-context)', () => {
	const disposables = new DisposableStore();
	const factory = new ProjectSqliteDatabaseFactory();
	const storages: ProjectSqliteStorage[] = [];
	let fileService: FileService;
	let tempRoot: string;
	let root: URI;

	setup(async () => {
		fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-execution-context-'));
		root = URI.file(join(tempRoot, 'game'));
	});

	teardown(async () => {
		await Promise.all(storages.splice(0).map(storage => storage.close()));
		disposables.clear();
		await fs.rm(tempRoot, { recursive: true, force: true });
	});

	ensureNoDisposablesAreLeakedInTestSuite();

	/** Opens (or creates) the project with the given Built-in DDL resources; seeds Registry / Raw Data on Create only. */
	async function open(resources = editorDdlResources) {
		const storage = new ProjectSqliteStorage(factory);
		storages.push(storage);
		const migrator = new EditorDdlMigrator(storage, resources);
		const done = async () => { };
		const result = await openProjectDirectory(fileService, root, {
			createStorage: context => storage.createStorage(context),
			openStorage: context => storage.openStorage(context),
			editorDdlScan: context => migrator.editorDdlScan(context),
			schemaVersionResolve: context => migrator.schemaVersionResolve(context),
			migrationApply: context => migrator.migrationApply(context),
			registryLoad: done,
			functionScan: done,
			assetScan: done,
		});
		assert.strictEqual(result.status, ProjectOpenStatus.Ready);
		if (!(await readTableRegistry(storage.database)).length) {
			await new RegistryService(storage.database).create({
				uuid: PLAYER, index: 0, schema: LogicalNamespace.Items, name: 'player', label: 'Player',
				columns: [{ uuid: FATIGUE, index: 0, name: 'fatigue', label: 'Fatigue', kind: TableColumnKind.Double, not_null: false, writable: true, searchable: true }],
			});
			const fn = createFunctionRegistryEntry({ uuid: FN, ...toFunctionRegistryEntryInput(linearDefinition, 0) }, undefined, now);
			const insert = getFunctionRegistryInsert(fn, catalog);
			await storage.database.run(insert.sql, insert.params);
			await new RawDataService(storage.database).insert(PLAYER, { uuid: ROW, fatigue: 2 });
		}
		const services: IResolverServices = {
			database: storage.database,
			registry: new RegistryService(storage.database),
			rawData: new RawDataService(storage.database),
			functionBinding: new FunctionBindingService(storage.database, catalog, { now }),
			functionDependency: new FunctionDependencyService(storage.database, { now }),
			rendererBinding: new RendererBindingService(storage.database, { now }),
		};
		const resolver = new Resolver(services);
		const loadContext = async (): Promise<IDynamicResolveContext> => {
			const enumEntries = await readEnumRegistry(storage.database);
			return {
				tables: await readTableRegistry(storage.database), enums: new EnumRegistryIndex(enumEntries), enumEntries,
				relations: await readRelationRegistry(storage.database), functions: await readFunctionRegistry(storage.database, catalog),
				renderers: await readRendererRegistry(storage.database), assets: [],
				functionBindings: await readFunctionBindings(storage.database), rendererBindings: await readRendererBindings(storage.database),
			};
		};
		const stored = async (uuid: string): Promise<IFunctionBindingEntry> => (await readFunctionBindings(storage.database)).find(entry => entry.uuid === uuid)!;
		const rawContexts = async (uuid: string) => (await storage.database.get(`SELECT "execution_contexts" AS c FROM "${functionBindingPhysicalTable}" WHERE "uuid" = ?`, [uuid]))?.c;
		return { storage, resolver, loadContext, stored, rawContexts, bindings: services.functionBinding, dependencies: services.functionDependency };
	}

	test('Function Binding Validate: contexts is a non-empty set of frontend | backend without duplicates; absent stays absent (no default)', () => {
		assert.deepStrictEqual(functionBindingExecutionContexts, ['frontend', 'backend']);
		const create = (contexts: unknown) => createFunctionBindingEntry(binding(A, 0, { execution: { kind: 'tick', contexts: contexts as string[] } }), undefined, now);
		assert.deepStrictEqual(create(['frontend']).execution, { kind: 'tick', contexts: ['frontend'] });
		assert.deepStrictEqual(create(['backend', 'frontend']).execution.contexts, ['backend', 'frontend'], 'order carries no meaning and is kept as given');
		const absent = createFunctionBindingEntry(binding(A, 0), undefined, now);
		assert.deepStrictEqual(absent.execution, { kind: 'tick' });
		assert.ok(!Object.prototype.hasOwnProperty.call(absent.execution, 'contexts'), 'unspecified is not an empty set or a default');
		for (const [contexts, pattern] of [
			[[], /at least one/],
			[['editor'], /'editor' is not one of frontend \| backend/],
			[['Frontend'], /'Frontend' is not one of/],
			[['frontend', 'frontend'], /'frontend' is duplicated/],
			[null, /must be a list/],
			['frontend', /must be a list/],
		] as const) {
			assert.throws(() => create(contexts), (error: Error) => error instanceof FunctionBindingError && pattern.test(error.message), JSON.stringify(contexts));
		}
		assert.throws(() => createFunctionBindingExecutionContexts([], 'x'), /at least one/);
		assert.ok(sameFunctionBindingExecutionContexts(['frontend', 'backend'], ['backend', 'frontend']));
		assert.ok(!sameFunctionBindingExecutionContexts(['frontend'], ['frontend', 'backend']));
		assert.ok(!sameFunctionBindingExecutionContexts(undefined, ['frontend']));
		assert.ok(sameFunctionBindingExecutionContexts(undefined, undefined));

		// Stored form: execution_kind unchanged, contexts in the nullable JSON array column; NULL decodes to no contexts.
		const row = encodeFunctionBindingRow(create(['frontend', 'backend']));
		assert.deepStrictEqual([row.execution_kind, row.execution_contexts], ['tick', '["frontend","backend"]']);
		assert.strictEqual(encodeFunctionBindingRow(absent).execution_contexts, null);
		assert.deepStrictEqual(decodeFunctionBindingRow({ ...row, execution_contexts: null }).execution, { kind: 'tick' });
		assert.deepStrictEqual(decodeFunctionBindingRow(row).execution, { kind: 'tick', contexts: ['frontend', 'backend'] });
		assert.throws(() => decodeFunctionBindingRow({ ...row, execution_contexts: '[]' }), /at least one/);
		assert.throws(() => decodeFunctionBindingRow({ ...row, execution_contexts: '["cloud"]' }), /'cloud' is not one of/);
	});

	test('012 Built-in DDL adds the nullable execution_contexts column; 006 / execution_kind unchanged; rows created before it stay NULL and load without contexts', async () => {
		const at = editorDdlResources.findIndex(resource => resource.name === '012_function_binding_execution_contexts.sql');
		const before = editorDdlResources.slice(0, at);
		assert.strictEqual(before.length, 11);
		assert.ok(editorDdlResources.find(resource => resource.name === '006_function_binding.sql')!.sql.includes('"execution_kind" TEXT NOT NULL'), '006 is unchanged');
		const migration = editorDdlResources[at];
		assert.strictEqual(migration.name, '012_function_binding_execution_contexts.sql');
		assert.ok(/^ALTER TABLE "binding__function_binding" ADD COLUMN "execution_contexts" TEXT CHECK/.test(migration.sql) && !/CREATE TABLE|UPDATE|DROP/.test(migration.sql), migration.sql);

		// A project.sqlite of an Editor before 012 with an existing (Issue #286 earlier) binding.
		const old = await open(before);
		await old.storage.database.run(
			`INSERT INTO "${functionBindingPhysicalTable}" ("uuid", "index", "function_uuid", "constructor", "execution_kind", "inputs", "parameters", "target", "created_at") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			[A, 0, FN, '{}', 'tick', JSON.stringify({ x: { source: 'state', address } }), JSON.stringify({ a: { source: 'constant', value: 2 }, b: { source: 'constant', value: 1 } }), JSON.stringify({ address, merge: { kind: 'overwrite' } }), '2026-12-01T00:00:00.000Z']);
		await old.storage.close();
		storages.splice(storages.indexOf(old.storage), 1);

		// The current Editor applies only 012; the existing row is not written (NULL) and loads without contexts.
		const current = await open();
		const columns = await current.storage.database.all(`PRAGMA table_info("${functionBindingPhysicalTable}")`);
		const column = columns.find(candidate => candidate.name === 'execution_contexts')!;
		assert.deepStrictEqual([column.type, column.notnull, column.dflt_value], ['TEXT', 0, null]);
		assert.ok(columns.some(candidate => candidate.name === 'execution_kind'));
		assert.strictEqual(await current.rawContexts(A), null);
		assert.deepStrictEqual((await current.stored(A)).execution, { kind: 'tick' });
		// The column CHECK accepts NULL or a JSON array only.
		await assert.rejects(current.storage.database.run(`UPDATE "${functionBindingPhysicalTable}" SET "execution_contexts" = ? WHERE "uuid" = ?`, ['{"a":1}', A]), /CHECK constraint failed/);
		await assert.rejects(current.storage.database.run(`UPDATE "${functionBindingPhysicalTable}" SET "execution_contexts" = ? WHERE "uuid" = ?`, ['frontend', A]), /CHECK constraint failed/);
		assert.strictEqual(await current.rawContexts(A), null);
	});

	test('FunctionBindingService: insert / update / upsert / select persist contexts; update merges execution members; no return to unspecified', async () => {
		const { bindings, stored, rawContexts } = await open();
		await bindings.insert(binding(A, 0, { execution: { kind: 'tick', contexts: ['backend'] } }));
		await bindings.insert(binding(B, 1));
		assert.strictEqual(await rawContexts(A), '["backend"]');
		assert.strictEqual(await rawContexts(B), null, 'an insert without contexts stores NULL (no default)');
		assert.deepStrictEqual((await stored(A)).execution, { kind: 'tick', contexts: ['backend'] });
		assert.deepStrictEqual((await bindings.select({ where: { uuid: A } }))[0].binding.execution, { kind: 'tick', contexts: ['backend'] });
		await assert.rejects(bindings.insert(binding(C, 2, { execution: { kind: 'tick', contexts: [] } })), /at least one/);
		await assert.rejects(bindings.insert(binding(C, 2, { execution: { kind: 'tick', contexts: ['frontend', 'frontend'] } })), /duplicated/);

		// update of contexts only keeps execution.kind and every other field
		const beforeB = await stored(B);
		await bindings.update(B, { execution: { contexts: ['frontend', 'backend'] } });
		const afterB = await stored(B);
		assert.deepStrictEqual(afterB.execution, { kind: 'tick', contexts: ['frontend', 'backend'] });
		assert.deepStrictEqual([afterB.constructor, afterB.inputs, afterB.parameters, afterB.target, afterB.index], [beforeB.constructor, beforeB.inputs, beforeB.parameters, beforeB.target, beforeB.index]);
		// update of kind only keeps the stored contexts
		await bindings.update(B, { execution: { kind: 'event' } });
		assert.deepStrictEqual((await stored(B)).execution, { kind: 'event', contexts: ['frontend', 'backend'] });
		// an update without execution keeps it
		await bindings.update(B, { index: 4 });
		assert.deepStrictEqual((await stored(B)).execution, { kind: 'event', contexts: ['frontend', 'backend'] });
		// no return to unspecified: an empty set / null are rejected and nothing is written
		await assert.rejects(bindings.update(B, { execution: { contexts: [] } }), /at least one/);
		await assert.rejects(bindings.update(B, { execution: { contexts: null as never } }), /must be a list/);
		await assert.rejects(bindings.update(B, { execution: { kind: 'tick', other: 1 } as never }), /cannot change execution 'other'/);
		assert.strictEqual(await rawContexts(B), '["frontend","backend"]');

		// upsert writes the requested contexts
		await bindings.upsert(binding(A, 0, { execution: { kind: 'tick', contexts: ['frontend'] } }));
		assert.deepStrictEqual((await stored(A)).execution, { kind: 'tick', contexts: ['frontend'] });
	});

	test('Editor Preview ignores contexts: Load / Execution Plan / Dispatch / Target Merge are the same with and without contexts (unspecified bindings run)', async () => {
		const run = async (contexts: readonly (readonly string[] | undefined)[]) => {
			const project = await open();
			const [first, second] = contexts;
			await project.bindings.insert(binding(A, 5, first === undefined ? {} : { execution: { kind: 'tick', contexts: [...first] } }));
			await project.bindings.insert(binding(B, 9, {
				inputs: { x: { source: 'function_output', function_binding_uuid: A } }, target: { address, merge: { kind: 'overlay' } },
				...(second === undefined ? {} : { execution: { kind: 'tick', contexts: [...second] } }),
			}));
			await project.dependencies.insert({ source_binding: { uuid: A }, target_binding: { uuid: B }, target_input: { name: 'x' } });
			const { state, plan } = await loadRuntimeExecutionPlan(project.storage.database, catalog);
			const loop = new RuntimeLoop(state, plan);
			const frames = [loop.step({ time: 1, progress: 0 }), loop.step({ time: 2, progress: 0 })];
			const result = { executed: frames.map(frame => frame.executed), fatigue: state.entities.get(ROW)!.properties.get(FATIGUE), outputs: [state.functions.get(A)!.output, state.functions.get(B)!.output] };
			await project.storage.close();
			storages.splice(storages.indexOf(project.storage), 1);
			await fs.rm(join(tempRoot, 'game'), { recursive: true, force: true });
			return result;
		};
		const unspecified = await run([undefined, undefined]);
		assert.deepStrictEqual(unspecified.executed, [[A, B], [A, B]], 'unspecified bindings still run in the Editor Preview');
		// A backend-only producer feeding a frontend-only consumer (a Build cross-context violation) is not a Preview reject.
		assert.deepStrictEqual(await run([['backend'], ['frontend']]), unspecified);
		assert.deepStrictEqual(await run([['frontend', 'backend'], ['backend']]), unspecified);
	});

	test('Inspector: unspecified notice, frontend / backend multi-select, Inline Validation, Save updates execution.contexts only; Application Definition carries contexts unchanged', async () => {
		const { resolver, loadContext, stored, rawContexts } = await open();
		const selection = new DataEditorSelection();
		const inspector = new RegistryDrivenInspector(resolver, loadContext, selection, new DataEditorTabs());
		const component = (view: unknown): IInspectorFunctionBindingComponent => {
			assert.ok(!isInspectorEmpty(view as never));
			return (view as IInspectorViewContent).properties!.functionBinding!;
		};
		const headerSave = () => (inspector.view as IInspectorViewContent).header.actions.find(action => action.command === InspectorCommand.Save)!;

		// Binding creation flow unchanged: no contexts default is set implicitly
		selection.select({ uuid: ROW, table_uuid: PLAYER });
		await inspector.refresh();
		const created = await inspector.insertFunctionBinding({ functionUuid: FN, columnUuid: FATIGUE, inputs: { x: { source: 'state', address } }, parameters: { a: { source: 'constant', value: 2 }, b: { source: 'constant', value: 1 } } });
		assert.strictEqual(await rawContexts(created), null);
		assert.deepStrictEqual((await stored(created)).execution, { kind: 'tick' });

		// Unspecified: no selection, the Build reject notice, not dirty, nothing written by presenting it
		selection.select({ uuid: created });
		let fb = component(await inspector.refresh());
		assert.deepStrictEqual([fb.execution.contexts.state, fb.execution.contexts.values, fb.execution.contexts.options, fb.execution.contexts.notice, fb.execution.contexts.message, fb.dirty, fb.save.disabled],
			[InspectorExecutionContextsState.Unspecified, [], ['frontend', 'backend'], executionContextsUnspecifiedNotice, undefined, false, true]);
		assert.ok(/execution context undefined/.test(executionContextsUnspecifiedNotice));
		assert.strictEqual(await rawContexts(created), null, 'presenting unspecified does not write');

		// Empty selection: Inline Message, Save disabled (no return to unspecified)
		fb = component(inspector.editFunctionBinding({ contexts: [] }));
		assert.deepStrictEqual([fb.invalid, fb.save.disabled, headerSave().disabled, fb.execution.contexts.state, fb.execution.contexts.values], [true, true, true, InspectorExecutionContextsState.Specified, []]);
		assert.ok(fb.execution.contexts.message && /at least one/.test(fb.execution.contexts.message) && !UUID.test(fb.execution.contexts.message), `message: ${fb.execution.contexts.message}`);
		await assert.rejects(inspector.save(), /invalid/);
		await assert.rejects(inspector.saveFunctionBinding({ contexts: [] }), /at least one/);
		// Values outside the options / duplicates: Inline Message
		fb = component(inspector.editFunctionBinding({ contexts: ['frontend', 'editor'] }));
		assert.ok(fb.invalid && /'editor' is not one of frontend \| backend/.test(fb.execution.contexts.message!), fb.execution.contexts.message);
		fb = component(inspector.editFunctionBinding({ contexts: ['backend', 'backend'] }));
		assert.ok(fb.invalid && /duplicated/.test(fb.execution.contexts.message!), fb.execution.contexts.message);

		// A valid selection: dirty, Save -> UPDATE execution.contexts only
		const before = await stored(created);
		fb = component(inspector.editFunctionBinding({ contexts: ['frontend', 'backend'] }));
		assert.deepStrictEqual([fb.invalid, fb.dirty, fb.save.disabled, fb.execution.contexts.state, fb.execution.contexts.values, fb.execution.contexts.notice], [false, true, undefined, InspectorExecutionContextsState.Specified, ['frontend', 'backend'], undefined]);
		const updates: unknown[] = [];
		const update = resolver.update.bind(resolver);
		resolver.update = request => { updates.push(request.payload); return update(request); };
		await inspector.save();
		assert.deepStrictEqual(updates, [{ execution: { contexts: ['frontend', 'backend'] } }], 'Save updates execution.contexts only');
		const after = await stored(created);
		assert.deepStrictEqual(after.execution, { kind: 'tick', contexts: ['frontend', 'backend'] });
		assert.deepStrictEqual([after.constructor, after.inputs, after.parameters, after.target], [before.constructor, before.inputs, before.parameters, before.target]);
		fb = component(inspector.view);
		assert.deepStrictEqual([fb.execution.contexts.state, fb.execution.contexts.values, fb.dirty], [InspectorExecutionContextsState.Specified, ['frontend', 'backend'], false]);

		// The same set in another order is no change; kind edits keep the contexts
		fb = component(inspector.editFunctionBinding({ contexts: ['backend', 'frontend'] }));
		assert.deepStrictEqual([fb.dirty, fb.save.disabled], [false, true]);
		inspector.editFunctionBinding({ contexts: ['frontend', 'backend'] });
		inspector.editFunctionBinding({ execution: 'event' });
		await inspector.save();
		assert.deepStrictEqual(updates[1], { execution: { kind: 'event' } });
		assert.deepStrictEqual((await stored(created)).execution, { kind: 'event', contexts: ['frontend', 'backend'] });
		// kind + contexts in one draft: one UPDATE carrying both members
		inspector.editFunctionBinding({ execution: 'tick', contexts: ['backend'] });
		await inspector.save();
		assert.deepStrictEqual(updates[2], { execution: { kind: 'tick', contexts: ['backend'] } });
		assert.deepStrictEqual((await stored(created)).execution, { kind: 'tick', contexts: ['backend'] });
		// Clearing a specified set is invalid (no return to unspecified)
		fb = component(inspector.editFunctionBinding({ contexts: [] }));
		assert.deepStrictEqual([fb.invalid, fb.save.disabled], [true, true]);
		assert.strictEqual(await rawContexts(created), '["backend"]');
		inspector.editFunctionBinding({ contexts: ['backend'] });

		// Application Definition projection carries contexts unchanged (and an unspecified binding without contexts)
		selection.select({ uuid: ROW, table_uuid: PLAYER });
		await inspector.refresh();
		const other = await inspector.insertFunctionBinding({ functionUuid: FN, columnUuid: FATIGUE, inputs: { x: { source: 'state', address } }, parameters: { a: { source: 'constant', value: 1 }, b: { source: 'constant', value: 0 } } });
		const context = await loadContext();
		const authoringData = {
			tables: context.tables, enums: [], relations: [], functions: context.functions, bindings: context.functionBindings, dependencies: [],
			renderers: [], rendererBindings: [], assets: [], rawData: [], workingDirectoryPaths: ['functions/linear.ts'],
			executorCatalog: catalog,
		};
		const buildConfiguration = {
			build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT, runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
			seed_data: { include: false, raw_data: { tables: [], exclude_rows: [] } },
			include: { assets: [], functions: [], scripts: [], config: [] }, output_path: 'build/out',
		};
		// A Build that includes the unspecified binding is rejected (31. Primitive Library Integration: execution context undefined).
		assert.throws(() => validateBuild(authoringData, buildConfiguration), new RegExp(`binding '${other}' executor 'Linear': execution context undefined`));
		const { configuration, view } = validateBuild({ ...authoringData, bindings: authoringData.bindings.filter(entry => entry.uuid !== other) }, buildConfiguration);
		const output = createApplicationOutput(view, configuration);
		assert.deepStrictEqual(Object.fromEntries(output.definition.binding.functions.map(entry => [entry.uuid, entry.execution])), { [created]: { kind: 'tick', contexts: ['backend'] } });
		assert.deepStrictEqual(JSON.parse(JSON.stringify(output.definition.binding.functions.find(entry => entry.uuid === created)!.execution)), { kind: 'tick', contexts: ['backend'] });
		// The model still loads the unspecified binding without contexts (never defaulted).
		assert.deepStrictEqual(context.functionBindings.find(entry => entry.uuid === other)!.execution, { kind: 'tick' });
		inspector.dispose();
	});

	test('Inspector creation: selected contexts are stored by the same INSERT; no selection stays NULL, never an empty set or a default (editor.binding-create-execution-context)', async () => {
		const { resolver, loadContext, stored, rawContexts } = await open();
		const selection = new DataEditorSelection();
		const inspector = new RegistryDrivenInspector(resolver, loadContext, selection, new DataEditorTabs());
		selection.select({ uuid: ROW, table_uuid: PLAYER });
		const view = await inspector.refresh();
		assert.ok(!isInspectorEmpty(view));
		assert.deepStrictEqual(view.binding!.candidates.executionContexts, ['frontend', 'backend']);

		const operations: string[] = [];
		const insert = resolver.insert.bind(resolver);
		const update = resolver.update.bind(resolver);
		resolver.insert = request => { operations.push('insert'); return insert(request); };
		resolver.update = request => { operations.push('update'); return update(request); };
		const create = (contexts?: readonly string[]) => inspector.insertFunctionBinding({
			functionUuid: FN, columnUuid: FATIGUE, execution: 'event', inputs: { x: { source: 'state', address } },
			parameters: { a: { source: 'constant', value: 2 }, b: { source: 'constant', value: 1 } }, ...(contexts === undefined ? {} : { contexts }),
		});
		for (const [contexts, raw, execution] of [
			[['backend'], '["backend"]', { kind: 'event', contexts: ['backend'] }],
			[['frontend', 'backend'], '["frontend","backend"]', { kind: 'event', contexts: ['frontend', 'backend'] }],
			[[], null, { kind: 'event' }],
			[undefined, null, { kind: 'event' }],
		] as const) {
			const uuid = await create(contexts);
			assert.deepStrictEqual([await rawContexts(uuid), (await stored(uuid)).execution], [raw, execution], JSON.stringify(contexts));
		}
		assert.deepStrictEqual(operations, ['insert', 'insert', 'insert', 'insert'], 'one INSERT per creation, no UPDATE');

		// Function Binding Validate is unchanged: rejected before any request
		await assert.rejects(create(['editor']), /'editor' is not one of frontend \| backend/);
		await assert.rejects(create(['backend', 'backend']), /duplicated/);
		assert.strictEqual(operations.length, 4);
		inspector.dispose();
	});
});
