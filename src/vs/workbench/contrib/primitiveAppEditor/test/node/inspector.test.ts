/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Function Graph authoring on project.sqlite (editor.function-graph)
 *  Specification SSOT: docs/primitive-app-editor/Function Graph.md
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
import { DataEditorSelection, DataEditorTabs, DataEditorTarget } from '../../common/dataEditor.js';
import { IDynamicResolveContext } from '../../common/dynamicResolve.js';
import { isInspectorEmpty, IInspectorViewContent, InspectorCommand, RegistryDrivenInspector } from '../../common/inspector.js';
import { EditorDdlMigrator } from '../../common/editorDdl.js';
import { editorDdlResources } from '../../common/editorDdlResources.js';
import { readEnumRegistry, EnumRegistryIndex } from '../../common/enumRegistry.js';
import { FunctionBindingService, readFunctionBindings } from '../../common/functionBinding.js';
import { FunctionDependencyService } from '../../common/functionDependency.js';
import { createFunctionExecutorCatalog, createFunctionRegistryEntry, getFunctionRegistryInsert, readFunctionRegistry } from '../../common/functionRegistry.js';
import { openProjectDirectory, ProjectOpenStatus } from '../../common/projectDirectory.js';
import { LogicalNamespace, ProjectSqliteStorage } from '../../common/projectSqlite.js';
import { RawDataService } from '../../common/rawData.js';
import { RegistryService } from '../../common/registryService.js';
import { readRelationRegistry } from '../../common/relationRegistry.js';
import { createRendererRegistryEntry, getRendererRegistryInsert, readRendererBindings, readRendererRegistry, RendererBindingService } from '../../common/rendererRegistry.js';
import { IResolverServices, Resolver } from '../../common/resolver.js';
import { readTableRegistry, TableColumnKind } from '../../common/tableRegistry.js';
import { ProjectSqliteDatabaseFactory } from '../../node/projectSqliteDatabase.js';

const PLAYER = '00000000-0000-4000-8000-0000000000a2';
const NAME = '00000000-0000-4000-8000-0000000000c0';
const FATIGUE = '00000000-0000-4000-8000-0000000000c1';
const LOCKED = '00000000-0000-4000-8000-0000000000c2';
const ROW = '00000000-0000-4000-8000-0000000000b1';
const FN = '00000000-0000-4000-8000-0000000000f1';
const REND = '00000000-0000-4000-8000-0000000000e2';
const BIND = '00000000-0000-4000-8000-0000000000d1';

const catalog = createFunctionExecutorCatalog(['math.identity']);
const now = () => new Date('2026-10-15T00:00:00Z');

suite('Primitive App Editor - Registry Driven Inspector on project.sqlite', () => {
	const disposables = new DisposableStore();
	const factory = new ProjectSqliteDatabaseFactory();
	const storages: ProjectSqliteStorage[] = [];
	let fileService: FileService;
	let tempRoot: string;
	let root: URI;

	setup(async () => {
		fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-inspector-'));
		root = URI.file(join(tempRoot, 'game'));
	});

	teardown(async () => {
		await Promise.all(storages.splice(0).map(storage => storage.close()));
		disposables.clear();
		await fs.rm(tempRoot, { recursive: true, force: true });
	});

	ensureNoDisposablesAreLeakedInTestSuite();

	async function open() {
		const storage = new ProjectSqliteStorage(factory);
		storages.push(storage);
		const migrator = new EditorDdlMigrator(storage, editorDdlResources);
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
		const services: IResolverServices = {
			database: storage.database,
			registry: new RegistryService(storage.database),
			rawData: new RawDataService(storage.database),
			functionBinding: new FunctionBindingService(storage.database, catalog, { now }),
			functionDependency: new FunctionDependencyService(storage.database, { now }),
			rendererBinding: new RendererBindingService(storage.database, { now }),
		};
		const resolver = new Resolver(services);
		await resolver.create({
			target: { kind: 'table' }, payload: {
				uuid: PLAYER, index: 0, schema: LogicalNamespace.Items, name: 'player', label: 'Player',
				columns: [
					{ uuid: NAME, index: 0, name: 'name', kind: TableColumnKind.Text, not_null: false, writable: true, searchable: true },
					{ uuid: FATIGUE, index: 1, name: 'fatigue', label: 'Fatigue', kind: TableColumnKind.Double, not_null: false, writable: true, searchable: true },
					{ uuid: LOCKED, index: 2, name: 'locked', kind: TableColumnKind.Bool, not_null: false, writable: false, searchable: false },
				],
			},
		});
		await resolver.insert({ target: { kind: 'raw', uuid: PLAYER }, address: { row_uuid: ROW }, payload: { name: 'Alice', fatigue: 1.5 } });
		const fn = createFunctionRegistryEntry({
			uuid: FN, index: 0, name: 'identity', label: 'Identity', executor: 'math.identity',
			input: [{ name: 'x', kind: 'double' }], constructor: [], parameters: [{ name: 'a', kind: 'double', default: 1 }], output: { kind: 'double' },
		}, undefined, now);
		const insert = getFunctionRegistryInsert(fn, catalog);
		await storage.database.run(insert.sql, insert.params);
		const renderer = createRendererRegistryEntry({ uuid: REND, index: 0, name: 'sprite', label: 'Sprite', executor: 'canvas.sprite', inputs: [{ name: 'x', kind: 'double' }, { name: 'image', kind: 'asset' }] }, undefined, now);
		const rinsert = getRendererRegistryInsert(renderer);
		await storage.database.run(rinsert.sql, rinsert.params);
		const loadContext = async (): Promise<IDynamicResolveContext> => {
			const enumEntries = await readEnumRegistry(storage.database);
			return {
				tables: await readTableRegistry(storage.database), enums: new EnumRegistryIndex(enumEntries), enumEntries,
				relations: await readRelationRegistry(storage.database), functions: await readFunctionRegistry(storage.database, catalog),
				renderers: await readRendererRegistry(storage.database), assets: [],
				functionBindings: await readFunctionBindings(storage.database), rendererBindings: await readRendererBindings(storage.database),
			};
		};
		const selection = new DataEditorSelection();
		const tabs = new DataEditorTabs();
		const inspector = new RegistryDrivenInspector(resolver, loadContext, selection, tabs);
		return { storage, resolver, inspector, selection, tabs, loadContext };
	}

	const content = (view: unknown) => {
		assert.ok(!isInspectorEmpty(view as never));
		return view as IInspectorViewContent;
	};

	test('Inspector resolves the Selection, edits properties, authors Bindings through the Resolver and opens Editor Area tabs', async () => {
		const { storage, inspector, selection, tabs } = await open();

		// Empty Selection: neutral, no Mutation Target
		assert.ok(isInspectorEmpty(inspector.view));
		await assert.rejects(inspector.saveProperty(FATIGUE, 2), /no Selection/);
		await assert.rejects(inspector.deleteBinding(BIND), /no Selection/);
		await assert.rejects(inspector.open(), /no Selection/);

		// Row Selection -> Properties (Registry-driven Components), Header by label, Save is an Icon Button with a Tooltip
		selection.select({ uuid: ROW, table_uuid: PLAYER });
		const row = content(await inspector.refresh());
		assert.strictEqual(row.header.label, 'Alice');
		assert.deepStrictEqual(row.properties!.components.map(c => [c.control.label, c.control.value, c.save?.command, c.save?.icon, c.save?.tooltip]), [
			['name', 'Alice', InspectorCommand.Save, 'save', 'Save name'],
			['Fatigue', 1.5, InspectorCommand.Save, 'save', 'Save Fatigue'],
			['locked', null, InspectorCommand.Save, 'save', 'Save locked'],
		]);
		assert.deepStrictEqual(row.binding!.candidates.functions, [{ uuid: FN, label: 'Identity', inputs: [{ name: 'x', kind: 'double' }], parameters: [{ name: 'a', kind: 'double', default: 1 }] }]);
		assert.deepStrictEqual(row.binding!.candidates.renderers, [{ uuid: REND, label: 'Sprite', inputs: [{ name: 'x', kind: 'double' }, { name: 'image', kind: 'asset' }] }]);
		assert.deepStrictEqual(row.header.actions.map(a => [a.command, a.disabled === true]), [[InspectorCommand.Save, true]], 'Header Save: nothing edited yet');
		assert.deepStrictEqual(row.binding!.candidates.columns.map(c => [c.label, c.writable]), [['name', true], ['Fatigue', true], ['locked', false]]);
		assert.strictEqual(row.binding!.add.tooltip, 'Add Binding');
		assert.strictEqual(row.navigation!.open[0].target, DataEditorTarget.DataGrid);
		assert.ok(!JSON.stringify(row.header).includes(ROW), 'UUID is not a Primary UI value');

		// Properties Save = update; invalid / unknown are rejected and Raw Data is unchanged
		await inspector.saveProperty(FATIGUE, 2.5);
		assert.strictEqual(content(inspector.view).properties!.components[1].control.value, 2.5);
		await assert.rejects(inspector.saveProperty(FATIGUE, 'abc'), /Fatigue/);
		await assert.rejects(inspector.saveProperty(LOCKED, 'x'), /locked.*Not a valid bool value/);
		await assert.rejects(inspector.saveProperty('00000000-0000-4000-8000-0000000000ff', 1), /no property component/);
		assert.strictEqual(content(await inspector.refresh()).properties!.components[1].control.value, 2.5);

		// Binding Section: INSERT function_binding; selection never implies ownership
		await assert.rejects(inspector.insertFunctionBinding({}), /select the Function/);
		await assert.rejects(inspector.insertFunctionBinding({ functionUuid: FN }), /write target is not defined/);
		await assert.rejects(inspector.insertFunctionBinding({ functionUuid: FN, columnUuid: '00000000-0000-4000-8000-0000000000ff' }), /not a column/);
		assert.strictEqual((await readFunctionBindings(storage.database)).length, 0);
		const bindingUuid = await inspector.insertFunctionBinding({ functionUuid: FN, columnUuid: FATIGUE, execution: 'event', inputs: { x: { source: 'time' } } });
		const stored = (await readFunctionBindings(storage.database))[0];
		assert.strictEqual(stored.uuid, bindingUuid);
		assert.deepStrictEqual([stored.execution.kind, stored.target, stored.parameters], ['event', { address: { table_uuid: PLAYER, row_uuid: ROW, column_uuid: FATIGUE }, merge: { kind: 'overwrite' } }, { a: { source: 'constant', value: 1 } }]);
		const withBinding = content(inspector.view);
		assert.deepStrictEqual(withBinding.binding!.entries.map(e => [e.binding.label, e.remove.command, e.remove.destructive, e.remove.tooltip]), [['Identity → Player > Fatigue', InspectorCommand.Delete, true, 'Remove Identity → Player > Fatigue']]);

		// Renderer binding: column -> Persistent Address of the Selected Row; asset only by explicit uuid
		await assert.rejects(inspector.insertRendererBinding({ bindings: {} }), /select the Renderer/);
		const rendererBindingUuid = await inspector.insertRendererBinding({ rendererUuid: REND, bindings: { x: { column_uuid: FATIGUE } } });
		assert.deepStrictEqual((await readRendererBindings(storage.database))[0].bindings, { x: { address: { table_uuid: PLAYER, row_uuid: ROW, column_uuid: FATIGUE } } });
		assert.strictEqual(content(inspector.view).binding!.entries.length, 2);

		// Selecting the Function Binding: compact Source / Execution component = UPDATE function_binding
		selection.select({ uuid: bindingUuid });
		const fb = content(await inspector.refresh());
		assert.strictEqual(fb.header.label, 'Identity → Player > Fatigue');
		assert.deepStrictEqual(fb.header.actions.map(a => [a.command, a.destructive, a.disabled === true]), [[InspectorCommand.Save, false, true], [InspectorCommand.Delete, true, false]]);
		assert.deepStrictEqual([fb.properties!.functionBinding!.execution.kind, fb.properties!.functionBinding!.target, fb.properties!.functionBinding!.inputs.map(i => [i.name, i.source])], ['event', 'Player > Fatigue', [['x', 'time']]]);
		assert.strictEqual(fb.navigation!.open[0].target, DataEditorTarget.FunctionGraph);
		await assert.rejects(inspector.saveFunctionBinding({ execution: 'every_frame' }), /execution.kind/);
		await assert.rejects(inspector.saveFunctionBinding({ inputs: { x: 'nonsense' } }), /source must be/);
		await assert.rejects(inspector.saveFunctionBinding({ inputs: { y: 'time' } }), /no input 'y'/);
		await assert.rejects(inspector.saveFunctionBinding({}), /nothing to save/);
		await assert.rejects(inspector.saveFunctionBinding({ inputs: { x: 'input' } }), /source input requires a key/);
		await assert.rejects(inspector.saveFunctionBinding({ inputs: { x: { source: 'input', key: ' \t ' } } }), /source input requires a key/);
		// Key Normalization: the Inspector patch path stores the trimmed key like every model path
		await inspector.saveFunctionBinding({ execution: 'tick', merge: 'overlay', inputs: { x: { source: 'input', key: ' jump ' } } });
		const updated = (await readFunctionBindings(storage.database))[0];
		assert.deepStrictEqual([updated.execution.kind, updated.target.merge.kind, updated.inputs.x], ['tick', 'overlay', { source: 'input', key: 'jump' }]);
		await assert.rejects(inspector.saveProperty(FATIGUE, 1), /not a Raw Data Row/);

		// Open Action reuses the Editor Area tab; Graph Node selection shares the same Inspector (no second one)
		assert.strictEqual((await inspector.open()).reused, false);
		assert.strictEqual((await inspector.open()).reused, true);
		assert.strictEqual(tabs.openTabs.length, 1);
		assert.strictEqual(tabs.openTabs[0].target, DataEditorTarget.FunctionGraph);

		// Delete = DELETE; a Binding not in the Selection's Binding Section is not deleted; Registry / Raw Data untouched
		selection.select({ uuid: ROW, table_uuid: PLAYER });
		await inspector.refresh();
		await assert.rejects(inspector.deleteBinding('00000000-0000-4000-8000-0000000000ff'), /not in the Binding Section/);
		await inspector.deleteBinding(rendererBindingUuid);
		assert.deepStrictEqual(await readRendererBindings(storage.database), []);
		assert.strictEqual((await readFunctionBindings(storage.database)).length, 1);
		selection.select({ uuid: bindingUuid });
		await inspector.refresh();
		await inspector.deleteSelectedBinding();
		assert.deepStrictEqual(await readFunctionBindings(storage.database), []);
		assert.strictEqual(selection.selection, undefined);
		assert.ok(isInspectorEmpty(inspector.view));
		assert.strictEqual((await readFunctionRegistry(storage.database, catalog)).length, 1);

		// A stale Selection is rejected and the view returns to neutral
		selection.select({ uuid: bindingUuid });
		await assert.rejects(inspector.refresh(), /Missing Definition/);
		assert.ok(isInspectorEmpty(inspector.view));
		await assert.rejects(inspector.deleteSelectedBinding(), /Missing Definition/);
		inspector.dispose();
	});

	test('Registry-driven property Components: Kind-dispatched Edit Value, Inline Message and invalid state disable Save, writable=false is edited like any other column (editor.registry-ui-surface, editor.raw-data-runtime-readonly-authoring)', async () => {
		const { storage, inspector, selection } = await open();
		assert.throws(() => inspector.editProperty(FATIGUE, '2'), /no Selection/);
		await assert.rejects(inspector.saveProperties(), /no Selection/);

		selection.select({ uuid: ROW, table_uuid: PLAYER });
		const row = content(await inspector.refresh());
		assert.deepStrictEqual(row.properties!.components.map(c => [c.control.label, c.control.control, c.control.explanation.tooltip, c.state.dirty, c.state.invalid]), [
			['name', 'text_field', 'name: text', false, false],
			['Fatigue', 'number_field', 'Fatigue: double', false, false],
			['locked', 'checkbox', 'locked: bool (read-only at runtime)', false, false],
		]);
		assert.deepStrictEqual(row.properties!.save, { dirty: false, invalid: false, enabled: false });
		await assert.rejects(inspector.saveProperties(), /nothing to save/);

		// Invalid Edit Value: Inline Message, Save disabled, Raw Data unchanged
		const invalid = content(inspector.editProperty(FATIGUE, 'abc'));
		const fatigue = invalid.properties!.components[1];
		assert.deepStrictEqual([fatigue.state.invalid, fatigue.state.message, fatigue.save?.disabled], [true, 'Not a number.', true]);
		assert.deepStrictEqual(invalid.properties!.save, { dirty: true, invalid: true, enabled: false });
		await assert.rejects(inspector.saveProperties(), /invalid/);
		const raw = async (columnUuid = FATIGUE) => (await new RawDataService(storage.database).select(PLAYER))[0].values[columnUuid];
		assert.strictEqual(await raw(), 1.5);

		// writable=false column (read-only at runtime): an Edit Value like any other column
		const locked = content(inspector.editProperty(LOCKED, true)).properties!.components[2];
		assert.deepStrictEqual([locked.state.value, locked.state.dirty, locked.state.invalid, locked.save.disabled === true], [true, true, false, false]);
		assert.throws(() => inspector.editProperty('00000000-0000-4000-8000-0000000000ff', '1'), /no property component/);

		// Correction: valid draft enables Save; a draft survives a refresh of the same Selection
		const valid = content(inspector.editProperty(FATIGUE, '3.25'));
		assert.deepStrictEqual([valid.properties!.components[1].state.value, valid.properties!.components[1].state.invalid, valid.properties!.save.enabled], [3.25, false, true]);
		assert.strictEqual(content(await inspector.refresh()).properties!.components[1].state.value, 3.25);
		assert.strictEqual(await raw(), 1.5, 'Edit Value is not a Mutation');
		await inspector.saveProperties();
		assert.deepStrictEqual([await raw(), await raw(LOCKED)], [3.25, true]);
		const saved = content(inspector.view);
		assert.deepStrictEqual([saved.properties!.components[1].control.value, saved.properties!.components[1].state.dirty, saved.properties!.save.enabled], [3.25, false, false]);

		// A draft belongs to its Selection: discard, and a new Selection never inherits it
		inspector.editProperty(NAME, 'Bob');
		assert.strictEqual(content(inspector.discardPropertyEdits()).properties!.components[0].state.value, 'Alice');
		inspector.editProperty(NAME, 'Bob');
		selection.select({ uuid: FN });
		await inspector.refresh();
		selection.select({ uuid: ROW, table_uuid: PLAYER });
		assert.strictEqual(content(await inspector.refresh()).properties!.components[0].state.dirty, false);
		inspector.dispose();
	});

	test('uuid column without a Relation: uuid_field Edit Value -> Inline Message / Save; re-rendered Inspector follows an added / removed Relation; no Row Identity control (editor.uuid-column-input)', async () => {
		const { storage, resolver, inspector, selection } = await open();
		const ENEMY = '00000000-0000-4000-8000-0000000000a3';
		const TARGET = '00000000-0000-4000-8000-0000000000c3';
		const FOE = '00000000-0000-4000-8000-0000000000b9';
		const REL = '00000000-0000-4000-8000-0000000000e9';
		await resolver.create({ target: { kind: 'table' }, payload: { uuid: ENEMY, index: 1, schema: LogicalNamespace.Items, name: 'enemy', columns: [{ uuid: TARGET, index: 0, name: 'target', label: 'Target', kind: TableColumnKind.Uuid, not_null: false, writable: true, searchable: false }] } });
		await resolver.insert({ target: { kind: 'raw', uuid: ENEMY }, address: { row_uuid: FOE }, payload: {} });
		const raw = async () => (await new RawDataService(storage.database).select(ENEMY))[0].values[TARGET];

		selection.select({ uuid: FOE, table_uuid: ENEMY });
		const field = content(await inspector.refresh());
		// Registry Columns only: the row's own Row Identity has no input control
		assert.deepStrictEqual(field.properties!.components.map(c => [c.control.label, c.control.control, c.control.value, c.control.options]), [['Target', 'uuid_field', null, undefined]]);
		assert.ok(!field.properties!.components.some(c => c.control.columnUuid === FOE));

		// Invalid UUID text: Inline Message, Save disabled, Raw Data unchanged
		const invalid = content(inspector.editProperty(TARGET, 'not-a-uuid')).properties!;
		assert.deepStrictEqual([invalid.components[0].state.invalid, invalid.components[0].state.message, invalid.save.enabled], [true, 'Not a valid UUID (8-4-4-4-12 hex).', false]);
		await assert.rejects(inspector.saveProperties(), /invalid/);
		// Empty input of a nullable column is absent (null): equal to the stored value, nothing to save
		const cleared = content(inspector.editProperty(TARGET, '')).properties!;
		assert.deepStrictEqual([cleared.components[0].state.value, cleared.components[0].state.dirty, cleared.components[0].state.invalid], [null, false, false]);
		// A valid UUID (any case) is saved lower-case through the generic update
		const valid = content(inspector.editProperty(TARGET, ROW.toUpperCase())).properties!;
		assert.deepStrictEqual([valid.components[0].state.value, valid.save.enabled], [ROW, true]);
		await inspector.saveProperties();
		assert.strictEqual(await raw(), ROW);
		assert.strictEqual(content(inspector.view).properties!.components[0].control.value, ROW);

		// Relation added (Row Identity join to player): the re-rendered Inspector dispatches relation/select with the related row label
		await resolver.create({ target: { kind: 'relation', uuid: REL }, payload: { index: 0, name: 'target', main_table: ENEMY, relations: [{ join_table: PLAYER, main_column: { column_uuid: TARGET }, join_column: { row_identity: true }, relation_type: 'left' }] } });
		const related = content(await inspector.refresh()).properties!.components[0].control;
		assert.deepStrictEqual([related.control, related.options, related.displayValue], ['relation/select', [{ value: ROW, label: 'Alice' }], 'Alice']);

		// Relation removed: back to uuid_field with the stored UUID value
		await resolver.drop({ target: { kind: 'relation', uuid: REL } });
		const again = content(await inspector.refresh()).properties!.components[0].control;
		assert.deepStrictEqual([again.control, again.value, again.options], ['uuid_field', ROW, undefined]);
		inspector.dispose();
	});

	test('Inspector shell: Header Save / Delete, Binding Section INSERT with an Initial Binding Definition, Function Binding component Edit -> Save = UPDATE (editor.inspector-surface)', async () => {
		const { storage, inspector, selection } = await open();
		const uuidPattern = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

		// Empty Selection: no Mutation Target, no Save / Delete
		assert.ok(isInspectorEmpty(inspector.view));
		await assert.rejects(inspector.save(), /no Selection/);
		assert.throws(() => inspector.editFunctionBinding({ execution: 'tick' }), /no Selection/);

		// Row: Header Save follows the Properties save state (disabled while invalid, enabled when a valid edit exists)
		selection.select({ uuid: ROW, table_uuid: PLAYER });
		await inspector.refresh();
		const headerSave = (view: unknown) => content(view).header.actions.find(a => a.command === InspectorCommand.Save)!;
		assert.strictEqual(headerSave(inspector.view).disabled, true);
		await assert.rejects(inspector.save(), /nothing to save/);
		assert.deepStrictEqual([headerSave(inspector.editProperty(FATIGUE, 'abc')).disabled, headerSave(inspector.view).icon], [true, 'save']);
		await assert.rejects(inspector.save(), /invalid/);
		assert.strictEqual(headerSave(inspector.editProperty(FATIGUE, '4')).disabled, undefined);
		await inspector.save();
		assert.strictEqual((await new RawDataService(storage.database).select(PLAYER))[0].values[FATIGUE], 4);
		assert.strictEqual(headerSave(inspector.view).disabled, true, 'saved: nothing edited');
		assert.ok(!content(inspector.view).header.actions.some(a => a.command === InspectorCommand.Delete), 'a Row has no Header Delete');

		// Binding Section INSERT from an Initial Binding Definition: state input = a column of the Selected Row, constant parameter
		const producer = await inspector.insertFunctionBinding({
			functionUuid: FN, columnUuid: NAME, execution: 'tick', merge: 'overwrite',
			inputs: { x: { source: 'state', address: { table_uuid: PLAYER, row_uuid: ROW, column_uuid: FATIGUE } } }, parameters: { a: { source: 'constant', value: 2 } },
		});
		const consumer = await inspector.insertFunctionBinding({ functionUuid: FN, columnUuid: FATIGUE, inputs: { x: { source: 'function_output', function_binding_uuid: producer } } });
		assert.deepStrictEqual(content(inspector.view).binding!.candidates.producers.map(p => p.uuid), [producer, consumer]);
		assert.ok(!content(inspector.view).binding!.candidates.producers.some(p => uuidPattern.test(p.label)), 'producer labels are names, never UUIDs');

		// Function Binding component: Edit Values are drafts (no Mutation) validated against the model / Registry
		selection.select({ uuid: consumer });
		let fb = content(await inspector.refresh()).properties!.functionBinding!;
		assert.deepStrictEqual(fb.producers.map(p => p.uuid), [producer], 'a binding is not its own producer');
		assert.deepStrictEqual(fb.inputs.map(i => [i.name, i.source, i.producer, i.detail]), [['x', 'function_output', producer, 'Identity → Player > name']]);
		assert.deepStrictEqual([fb.dirty, fb.invalid, fb.save.disabled], [false, false, true]);
		fb = content(inspector.editFunctionBinding({ execution: 'input', merge: 'overlay', parameters: { a: { source: 'constant', value: 0.5 } } })).properties!.functionBinding!;
		assert.deepStrictEqual([fb.execution.kind, fb.merge.kind, fb.parameters.map(p => [p.name, p.source, p.value]), fb.dirty, fb.invalid], ['input', 'overlay', [['a', 'constant', 0.5]], true, false]);
		assert.strictEqual(headerSave(inspector.view).disabled, undefined);
		assert.strictEqual((await readFunctionBindings(storage.database)).find(b => b.uuid === consumer)!.execution.kind, 'tick', 'Edit Value is not a Mutation');

		// Invalid edits: Inline Message (no UUID), Save disabled and rejected; the edited source stays presented
		for (const patch of [{ inputs: { x: 'state' } }, { inputs: { x: { source: 'constant', value: undefined } } }]) {
			const invalid = content(inspector.editFunctionBinding(patch)).properties!.functionBinding!;
			assert.deepStrictEqual([invalid.invalid, invalid.save.disabled, headerSave(inspector.view).disabled], [true, true, true]);
			assert.ok(invalid.message && !uuidPattern.test(invalid.message), `message without UUID: ${invalid.message}`);
			assert.strictEqual(invalid.inputs[0].source, typeof patch.inputs.x === 'string' ? patch.inputs.x : patch.inputs.x.source);
			await assert.rejects(inspector.save(), /invalid/);
		}
		assert.throws(() => inspector.editFunctionBinding({ inputs: { y: 'time' } }), /no input 'y'/);
		fb = content(inspector.editFunctionBinding({ inputs: { x: { source: 'constant', value: 3 } } })).properties!.functionBinding!;
		assert.deepStrictEqual([fb.inputs[0].source, fb.inputs[0].value, fb.invalid], ['constant', 3, false]);

		// Header Save = UPDATE function_binding of exactly the Function Binding model fields; the draft is consumed
		await inspector.save();
		const updated = (await readFunctionBindings(storage.database)).find(b => b.uuid === consumer)!;
		assert.deepStrictEqual([updated.execution, updated.inputs, updated.parameters, updated.target], [
			{ kind: 'input' }, { x: { source: 'constant', value: 3 } }, { a: { source: 'constant', value: 0.5 } },
			{ address: { table_uuid: PLAYER, row_uuid: ROW, column_uuid: FATIGUE }, merge: { kind: 'overlay' } },
		]);
		fb = content(inspector.view).properties!.functionBinding!;
		assert.deepStrictEqual([fb.dirty, fb.save.disabled, headerSave(inspector.view).disabled], [false, true, true]);

		// source: input | event names the Application-defined input / event by key: required, edited here, kept per source
		fb = content(inspector.editFunctionBinding({ inputs: { x: 'input' } })).properties!.functionBinding!;
		assert.deepStrictEqual([fb.inputs[0].source, fb.inputs[0].key, fb.invalid], ['input', undefined, true]);
		assert.ok(fb.message && /requires a key/.test(fb.message), `key is required: ${fb.message}`);
		fb = content(inspector.editFunctionBinding({ inputs: { x: { source: 'input', key: '' } } })).properties!.functionBinding!;
		assert.strictEqual(fb.invalid, true, 'an emptied key is no key');
		fb = content(inspector.editFunctionBinding({ inputs: { x: { source: 'input', key: 'jump' } } })).properties!.functionBinding!;
		assert.deepStrictEqual([fb.inputs[0].source, fb.inputs[0].key, fb.invalid, fb.dirty], ['input', 'jump', false, true]);
		await inspector.save();
		assert.deepStrictEqual((await readFunctionBindings(storage.database)).find(b => b.uuid === consumer)!.inputs, { x: { source: 'input', key: 'jump' } });
		fb = content(inspector.view).properties!.functionBinding!;
		assert.deepStrictEqual([fb.inputs[0].key, fb.dirty], ['jump', false]);
		assert.strictEqual(content(inspector.editFunctionBinding({ inputs: { x: 'input' } })).properties!.functionBinding!.dirty, false, 'a bare source keeps the stored key of the same source');
		fb = content(inspector.editFunctionBinding({ inputs: { x: 'event' } })).properties!.functionBinding!;
		assert.deepStrictEqual([fb.inputs[0].source, fb.inputs[0].key, fb.invalid], ['event', undefined, true], 'the key of another source is not taken over');
		fb = content(inspector.editFunctionBinding({ inputs: { x: { source: 'event', key: 'save_requested' } } })).properties!.functionBinding!;
		await inspector.save();
		assert.deepStrictEqual((await readFunctionBindings(storage.database)).find(b => b.uuid === consumer)!.inputs, { x: { source: 'event', key: 'save_requested' } });

		// Key Normalization applies to the Inspector patch as to every model path: trimmed key, whitespace only is no key
		fb = content(inspector.editFunctionBinding({ inputs: { x: { source: 'event', key: ' save_requested\t' } } })).properties!.functionBinding!;
		assert.deepStrictEqual([fb.inputs[0].key, fb.invalid, fb.dirty], ['save_requested', false, false], 'a key that differs only by surrounding whitespace is the same key');
		fb = content(inspector.editFunctionBinding({ inputs: { x: { source: 'event', key: '   ' } } })).properties!.functionBinding!;
		assert.deepStrictEqual([fb.invalid, fb.save.disabled], [true, true], 'a whitespace-only key is invalid: Inline Message, Save disabled');
		assert.ok(fb.message && /requires a key/.test(fb.message), `whitespace-only key: ${fb.message}`);
		await assert.rejects(inspector.save(), /invalid/);
		fb = content(inspector.editFunctionBinding({ inputs: { x: { source: 'event', key: '  Save  Requested ' } } })).properties!.functionBinding!;
		assert.deepStrictEqual([fb.inputs[0].key, fb.invalid, fb.dirty], ['Save  Requested', false, true]);
		await inspector.save();
		assert.deepStrictEqual((await readFunctionBindings(storage.database)).find(b => b.uuid === consumer)!.inputs, { x: { source: 'event', key: 'Save  Requested' } }, 'internal whitespace / case are unchanged');
		content(inspector.editFunctionBinding({ inputs: { x: { source: 'event', key: 'save_requested' } } }));
		await inspector.save();

		// A source change keeps the stored member only for the same source; a state address is kept
		selection.select({ uuid: producer });
		fb = content(await inspector.refresh()).properties!.functionBinding!;
		assert.deepStrictEqual(fb.inputs.map(i => [i.source, i.detail]), [['state', 'Player > Fatigue']]);
		assert.strictEqual(content(inspector.editFunctionBinding({ inputs: { x: 'state' } })).properties!.functionBinding!.dirty, false);

		// A Selection change discards the component draft
		inspector.editFunctionBinding({ execution: 'event' });
		selection.select({ uuid: consumer });
		await inspector.refresh();
		selection.select({ uuid: producer });
		fb = content(await inspector.refresh()).properties!.functionBinding!;
		assert.deepStrictEqual([fb.execution.kind, fb.dirty], ['tick', false]);
		inspector.dispose();
	});
});
