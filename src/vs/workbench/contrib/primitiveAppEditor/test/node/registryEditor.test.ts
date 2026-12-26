/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Registry Editor Tab and Registry definition creation on project.sqlite (editor.registry-editor)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (9. Registry Definition Creation), App Editer.md (39. Registry Editor Tab)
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
import { EditorDdlMigrator } from '../../common/editorDdl.js';
import { editorDdlResources } from '../../common/editorDdlResources.js';
import { EnumRegistryIndex, readEnumRegistry } from '../../common/enumRegistry.js';
import { FunctionBindingService, readFunctionBindings } from '../../common/functionBinding.js';
import { FunctionDependencyService } from '../../common/functionDependency.js';
import { createFunctionExecutorCatalog, createFunctionRegistryEntry, getFunctionRegistryInsert, readFunctionRegistry } from '../../common/functionRegistry.js';
import { IInspectorViewContent, InspectorCommand, isInspectorEmpty, RegistryDrivenInspector } from '../../common/inspector.js';
import { openProjectDirectory, ProjectOpenStatus } from '../../common/projectDirectory.js';
import { listPhysicalTables, ProjectSqliteStorage } from '../../common/projectSqlite.js';
import { RawDataService } from '../../common/rawData.js';
import { createRegistryEditorView, creatableRegistryDefinitionKinds, EnumValuesNotSavedError, nextRegistryName, RegistryDefinitionKind, RegistryEditorModel, ROW_IDENTITY_JOIN_CHOICE } from '../../common/registryEditor.js';
import { RegistryMigrationRejectedError, RegistryService } from '../../common/registryService.js';
import { readRelationRegistry } from '../../common/relationRegistry.js';
import { createRendererEditorView, RendererEditorModel } from '../../common/rendererEditor.js';
import { readRendererBindings, readRendererRegistry, RendererBindingService } from '../../common/rendererRegistry.js';
import { IResolverServices, Resolver } from '../../common/resolver.js';
import { readTableRegistry, TableColumnKind } from '../../common/tableRegistry.js';
import { ProjectSqliteDatabaseFactory } from '../../node/projectSqliteDatabase.js';

const FN = '00000000-0000-4000-8000-0000000000f1';
const catalog = createFunctionExecutorCatalog(['math.identity']);
const now = () => new Date('2026-11-29T00:00:00Z');

suite('Primitive App Editor - Registry Editor on project.sqlite (editor.registry-editor)', () => {
	const disposables = new DisposableStore();
	const factory = new ProjectSqliteDatabaseFactory();
	const storages: ProjectSqliteStorage[] = [];
	let fileService: FileService;
	let tempRoot: string;
	let root: URI;

	setup(async () => {
		fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-registry-editor-'));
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
		const fn = createFunctionRegistryEntry({
			uuid: FN, index: 0, name: 'identity', executor: 'math.identity',
			input: [{ name: 'x', kind: 'double' }], constructor: [], parameters: [], output: { kind: 'double' },
		}, undefined, now);
		const insert = getFunctionRegistryInsert(fn, catalog);
		await storage.database.run(insert.sql, insert.params);
		const loadContext = async (): Promise<IDynamicResolveContext> => {
			const enumEntries = await readEnumRegistry(storage.database);
			return {
				tables: await readTableRegistry(storage.database), enums: new EnumRegistryIndex(enumEntries), enumEntries,
				relations: await readRelationRegistry(storage.database), functions: await readFunctionRegistry(storage.database, catalog),
				renderers: await readRendererRegistry(storage.database), assets: [],
				functionBindings: await readFunctionBindings(storage.database), rendererBindings: await readRendererBindings(storage.database),
			};
		};
		/** The model of the current Registry snapshot (the Registry is re-read after every Mutation). */
		const editor = async () => new RegistryEditorModel(resolver, await loadContext(), loadContext);
		const selection = new DataEditorSelection();
		const inspector = new RegistryDrivenInspector(resolver, loadContext, selection, new DataEditorTabs());
		return { storage, resolver, loadContext, editor, selection, inspector };
	}

	const content = (view: unknown) => {
		assert.ok(!isInspectorEmpty(view as never));
		return view as IInspectorViewContent;
	};
	const columnsOf = async (storage: ProjectSqliteStorage, table: string) => (await storage.database.all(`PRAGMA table_info("${table}")`)).map(row => String(row.name));

	test('New: Table / Relation / Enum / Renderer are created with an unused snake case name; Function is not created from the Editor', async () => {
		const { storage, editor, loadContext } = await open();
		assert.deepStrictEqual(creatableRegistryDefinitionKinds, [RegistryDefinitionKind.Table, RegistryDefinitionKind.Relation, RegistryDefinitionKind.Enum, RegistryDefinitionKind.Renderer]);
		assert.strictEqual(nextRegistryName('table', ['table_1', 'table_3']), 'table_2');

		const first = await (await editor()).create(RegistryDefinitionKind.Table);
		const second = await (await editor()).create(RegistryDefinitionKind.Table);
		let context = await loadContext();
		assert.deepStrictEqual(context.tables.map(table => [table.uuid, table.name, table.columns.length]), [[first, 'table_1', 0], [second, 'table_2', 0]]);
		assert.ok((await listPhysicalTables(storage.database)).includes('items__table_1'), 'the Registry Service projects the new table (CREATE TABLE)');

		const enumUuid = await (await editor()).create(RegistryDefinitionKind.Enum);
		const relationUuid = await (await editor()).create(RegistryDefinitionKind.Relation, { mainTable: first });
		const rendererUuid = await (await editor()).create(RegistryDefinitionKind.Renderer, { executor: 'Gauge' });
		context = await loadContext();
		assert.deepStrictEqual(context.enumEntries.map(entry => [entry.uuid, entry.name, entry.values.length]), [[enumUuid, 'enum_1', 0]]);
		assert.deepStrictEqual(context.relations.map(entry => [entry.uuid, entry.main_table, entry.relations.length]), [[relationUuid, first, 0]]);
		assert.deepStrictEqual(context.renderers.map(entry => [entry.uuid, entry.name, entry.executor, entry.inputs.map(input => input.name)]), [[rendererUuid, 'gauge_1', 'Gauge', ['value']]]);

		await assert.rejects((await editor()).create(RegistryDefinitionKind.Renderer, { executor: 'custom.program' }), /Primitive Renderer Catalog/);
		await assert.rejects((await editor()).create(RegistryDefinitionKind.Relation), /main table/);
		await assert.rejects((await editor()).create(RegistryDefinitionKind.Function), /not created from the Editor/);
		assert.strictEqual((await loadContext()).functions.length, 1, 'function_registry is registered by the Function Scan only');
		const fnView = createRegistryEditorView(await loadContext(), FN)!;
		assert.strictEqual(fnView.kind, RegistryDefinitionKind.Function);
		assert.strictEqual(fnView.deletable, false);
		await assert.rejects((await editor()).delete(FN), /not deleted from the Editor/);
	});

	test('Inspector edits name / label of a new Table; duplicate labels are allowed and identified by UUID', async () => {
		const { editor, inspector, selection, loadContext, storage } = await open();
		const tables: string[] = [];
		for (let i = 0; i < 3; i++) {
			const uuid = await (await editor()).create(RegistryDefinitionKind.Table);
			tables.push(uuid);
			selection.select({ uuid });
			let view = content(await inspector.refresh());
			assert.deepStrictEqual(view.properties!.components.map(component => [component.control.columnUuid, component.control.label, component.state.value]), [['name', 'Name', `table_${i + 1}`], ['label', 'Label', null], ['schema', 'Schema', 'items']]);
			assert.ok(!view.header.label.includes(uuid));
			view = content(inspector.editProperty('label', 'Enemy'));
			const save = view.header.actions.find(action => action.command === InspectorCommand.Save);
			assert.ok(save && !save.disabled, 'Header Save is enabled for a valid edited property');
			await inspector.save();
		}
		const context = await loadContext();
		assert.deepStrictEqual(context.tables.map(table => [table.uuid, table.label]), tables.map(uuid => [uuid, 'Enemy']));
		assert.deepStrictEqual(createRegistryEditorView(context, tables[1])?.label, 'Enemy');

		// name: required, no surrounding whitespace (inline); a rename is a physical rename of the same uuid
		selection.select({ uuid: tables[0] });
		await inspector.refresh();
		let view = content(inspector.editProperty('name', ''));
		assert.strictEqual(view.properties!.components[0].state.message, 'A value is required.');
		assert.strictEqual(view.header.actions.find(action => action.command === InspectorCommand.Save)?.disabled, true);
		view = content(inspector.editProperty('name', ' enemy '));
		assert.match(view.properties!.components[0].state.message!, /whitespace/);
		inspector.editProperty('name', 'enemy');
		await inspector.save();
		assert.strictEqual((await loadContext()).tables.find(table => table.uuid === tables[0])?.name, 'enemy');
		const physical = await listPhysicalTables(storage.database);
		assert.ok(physical.includes('items__enemy') && !physical.includes('items__table_1'));

		// an emptied label is removed (the name is shown)
		inspector.editProperty('label', '');
		await inspector.save();
		assert.strictEqual((await loadContext()).tables.find(table => table.uuid === tables[0])?.label, undefined);
	});

	test('Table schema (Logical Namespace): New Table is items, the Inspector Schema select moves it items -> logs -> items keeping UUIDs / Raw Data / Relation; a physical name collision is a migration reject', async () => {
		const { editor, inspector, selection, loadContext, storage, resolver } = await open();
		const table = await (await editor()).create(RegistryDefinitionKind.Table);
		const hp = await (await editor()).addColumn(table, { kind: TableColumnKind.Int });
		const relation = await (await editor()).create(RegistryDefinitionKind.Relation, { mainTable: table });
		const renderer = await (await editor()).create(RegistryDefinitionKind.Renderer, { executor: 'Gauge' });
		let entry = (await loadContext()).tables.find(candidate => candidate.uuid === table)!;
		assert.strictEqual(entry.schema, 'items', 'New Table defaults to items');
		const row = ((await resolver.insert({ target: { kind: 'raw', uuid: table }, payload: { column_1: 7 } })).result as { readonly uuid: string }).uuid;
		const binding = ((await resolver.insert({ target: { kind: 'renderer_binding' }, payload: { renderer: { uuid: renderer }, bindings: { value: { address: { table_uuid: table, row_uuid: row, column_uuid: hp } } } } })).result as { readonly uuid: string }).uuid;
		const references = async () => {
			const context = await loadContext();
			return { relations: context.relations.map(candidate => [candidate.uuid, candidate.main_table]), bindings: context.rendererBindings.map(candidate => [candidate.uuid, candidate.bindings]) };
		};
		const referencesBefore = await references();
		assert.deepStrictEqual(referencesBefore.relations, [[relation, table]]);
		assert.deepStrictEqual(referencesBefore.bindings.map(([uuid]) => uuid), [binding]);
		const rowsOf = async () => ((await resolver.select({ target: { kind: 'raw', uuid: table } })).result as { uuid: string; values: Record<string, unknown> }[]).map(candidate => [candidate.uuid, candidate.values[hp]]);

		// Inspector: Schema select (items | logs), never a UUID
		selection.select({ uuid: table });
		let view = content(await inspector.refresh());
		const schema = view.properties!.components.find(component => component.control.columnUuid === 'schema')!;
		assert.deepStrictEqual([schema.control.label, schema.control.control, schema.state.value, schema.control.options?.map(option => option.value)], ['Schema', 'select', 'items', ['items', 'logs']]);
		view = content(inspector.editProperty('schema', 'raw'));
		assert.strictEqual(view.properties!.components.find(component => component.control.columnUuid === 'schema')!.state.message, 'Not one of the options.');
		assert.strictEqual(view.header.actions.find(action => action.command === InspectorCommand.Save)?.disabled, true);

		// items -> logs: Physical Table rename, same Table / Column / Row UUIDs, Relation reference kept
		inspector.editProperty('schema', 'logs');
		await inspector.save();
		entry = (await loadContext()).tables.find(candidate => candidate.uuid === table)!;
		assert.deepStrictEqual([entry.schema, entry.name, entry.columns.map(column => column.uuid)], ['logs', 'table_1', [hp]]);
		let physical = await listPhysicalTables(storage.database);
		assert.ok(physical.includes('logs__table_1') && !physical.includes('items__table_1'));
		assert.deepStrictEqual(await rowsOf(), [[row, 7]], 'Raw Data is kept and read through the new namespace');
		assert.deepStrictEqual(await references(), referencesBefore, 'Relation / Binding references (UUID) are unchanged');
		const tabView = createRegistryEditorView(await loadContext(), table)!;
		assert.ok(tabView.kind === RegistryDefinitionKind.Table && tabView.schema === 'logs', 'the Registry Editor Tab follows the namespace');

		// another Table takes the freed items__table_1
		const other = await (await editor()).create(RegistryDefinitionKind.Table);
		selection.select({ uuid: other });
		await inspector.refresh();
		inspector.editProperty('name', 'table_1');
		await inspector.save();
		assert.ok((await listPhysicalTables(storage.database)).includes('items__table_1'));

		// logs -> items collides with items__table_1 of another Registry table: the Registry Service rule is the Inline
		// Message of Schema before Save (Editor UI 6 Inline Validation), Save is disabled, nothing is written
		const before = { registry: await readTableRegistry(storage.database), physical: await listPhysicalTables(storage.database), rows: await rowsOf() };
		selection.select({ uuid: table });
		await inspector.refresh();
		view = content(inspector.editProperty('schema', 'items'));
		assert.strictEqual(view.properties!.components.find(component => component.control.columnUuid === 'schema')!.state.message, `Table 'table_1' already uses this name in this schema. Choose another name or schema.`);
		assert.strictEqual(view.header.actions.find(action => action.command === InspectorCommand.Save)?.disabled, true);
		await assert.rejects(inspector.save(), /invalid/);
		// the Registry Service applies the same rule on Save: migration reject, ROLLBACK (Registry / Physical / Raw Data unchanged)
		await assert.rejects(resolver.alter({ target: { kind: 'table', uuid: table }, payload: { schema: 'items' } }), /migration rejected: table 'table_1' cannot move to items: the physical table 'items__table_1' already exists/);
		assert.deepStrictEqual({ registry: await readTableRegistry(storage.database), physical: await listPhysicalTables(storage.database), rows: await rowsOf() }, before);
		inspector.discardPropertyEdits();

		// once the name is free, logs -> items keeps the Raw Data again
		selection.select({ uuid: other });
		await inspector.refresh();
		inspector.editProperty('name', 'table_2');
		await inspector.save();
		selection.select({ uuid: table });
		await inspector.refresh();
		inspector.editProperty('schema', 'items');
		await inspector.save();
		entry = (await loadContext()).tables.find(candidate => candidate.uuid === table)!;
		assert.strictEqual(entry.schema, 'items');
		physical = await listPhysicalTables(storage.database);
		assert.ok(physical.includes('items__table_1') && !physical.includes('logs__table_1'));
		assert.deepStrictEqual(await rowsOf(), [[row, 7]]);
		assert.deepStrictEqual(await references(), referencesBefore);
	});

	test('Inspector Inline Validation of Registry Service Save rules: Table name uppercase / duplicate physical name, column name, enum value; a Save rejected for a rule not checkable beforehand keeps an unsaved draft with the reason (editor.inspector-inline-validation)', async () => {
		const { editor, inspector, selection, loadContext, storage } = await open();
		const first = await (await editor()).create(RegistryDefinitionKind.Table);
		const second = await (await editor()).create(RegistryDefinitionKind.Table);
		const component = (view: IInspectorViewContent, key: string) => view.properties!.components.find(candidate => candidate.control.columnUuid === key)!;
		const saveOf = (view: IInspectorViewContent) => view.header.actions.find(action => action.command === InspectorCommand.Save)!;
		const snapshot = async () => ({ registry: await readTableRegistry(storage.database), physical: await listPhysicalTables(storage.database) });
		const before = await snapshot();

		// Table name with uppercase: the physical name rule of the Registry Service (Schema Validate), before Save
		selection.select({ uuid: second });
		await inspector.refresh();
		let view = content(inspector.editProperty('name', 'Enemy'));
		assert.strictEqual(component(view, 'name').state.message, `Use only lowercase letters (a-z), digits and single underscores, starting with a letter (for example 'player_stats').`);
		assert.strictEqual(component(view, 'name').state.invalid, true);
		assert.strictEqual(saveOf(view).disabled, true);
		await assert.rejects(inspector.save(), /invalid/);
		assert.deepStrictEqual(await snapshot(), before, 'nothing is written');

		// duplicate physical name: table_1 is already items__table_1 of another Registry table
		view = content(inspector.editProperty('name', 'table_1'));
		assert.strictEqual(component(view, 'name').state.message, `Table 'table_1' already uses this name in this schema. Choose another name or schema.`);
		assert.strictEqual(saveOf(view).disabled, true);
		assert.ok(!component(view, 'name').state.message!.includes(first), 'no Machine UUID in the message');
		// the edits are validated together: in logs the name resolves to logs__table_1, which is free
		view = content(inspector.editProperty('schema', 'logs'));
		assert.strictEqual(component(view, 'name').state.message, undefined);
		assert.strictEqual(component(view, 'schema').state.message, undefined);
		assert.ok(!saveOf(view).disabled);
		await inspector.save();
		let entry = (await loadContext()).tables.find(candidate => candidate.uuid === second)!;
		assert.deepStrictEqual([entry.name, entry.schema], ['table_1', 'logs']);
		assert.ok((await listPhysicalTables(storage.database)).includes('logs__table_1'));

		// back to items with the same name collides again: the Inline Message is on the edited Schema
		view = content(inspector.editProperty('schema', 'items'));
		assert.strictEqual(component(view, 'schema').state.message, `Table 'table_1' already uses this name in this schema. Choose another name or schema.`);
		assert.strictEqual(saveOf(view).disabled, true);
		inspector.discardPropertyEdits();

		// a rule not checkable before Save: a physical table outside the Registry holds the name. The Registry Service
		// rejects the Save; the reason is the Inline Message of the Control, the value stays an unsaved draft
		await storage.database.exec('CREATE TABLE "items__legacy" ("x" TEXT)');
		view = content(inspector.editProperty('name', 'legacy'));
		view = content(inspector.editProperty('schema', 'items'));
		assert.ok(!saveOf(view).disabled, 'not decidable before Save');
		await assert.rejects(inspector.save(), /Not saved: The project already has a table 'items__legacy'\. Choose another name or schema\. The edited value is kept as an unsaved draft\./);
		view = content(inspector.view);
		for (const [key, value] of [['name', 'legacy'], ['schema', 'items']] as const) {
			const state = component(view, key).state;
			assert.deepStrictEqual([state.value, state.dirty, state.invalid, state.rejected], [value, true, true, true], `${key} is a rejected unsaved draft`);
			assert.match(state.message!, /^Not saved: The project already has a table 'items__legacy'/);
		}
		assert.strictEqual(saveOf(view).disabled, true);
		entry = (await loadContext()).tables.find(candidate => candidate.uuid === second)!;
		assert.deepStrictEqual([entry.name, entry.schema], ['table_1', 'logs'], 'the rejected value is not stored');
		// a refresh keeps the rejected draft (never presented as the stored value)
		view = content(await inspector.refresh());
		assert.deepStrictEqual([component(view, 'name').state.value, component(view, 'name').state.rejected], ['legacy', true]);
		// editing it again re-validates: a new value clears the rejection of that Control
		view = content(inspector.editProperty('name', 'legacy_2'));
		assert.deepStrictEqual([component(view, 'name').state.message, component(view, 'name').state.rejected], [undefined, undefined]);
		assert.strictEqual(component(view, 'schema').state.rejected, true, 'the other rejected draft keeps its reason until it is edited');
		inspector.editProperty('schema', 'items');
		await inspector.save();
		entry = (await loadContext()).tables.find(candidate => candidate.uuid === second)!;
		assert.deepStrictEqual([entry.name, entry.schema], ['legacy_2', 'items']);

		// Column name: the physical column name rule, the row identity column, unique within the table (Column Validate)
		const hp = await (await editor()).addColumn(first, { kind: TableColumnKind.Int });
		await (await editor()).addColumn(first, { kind: TableColumnKind.Text });
		selection.select({ uuid: hp });
		await inspector.refresh();
		view = content(inspector.editProperty('name', 'HP'));
		assert.strictEqual(component(view, 'name').state.message, `Use only lowercase letters (a-z), digits and single underscores, starting with a letter (for example 'player_stats').`);
		view = content(inspector.editProperty('name', 'uuid'));
		assert.strictEqual(component(view, 'name').state.message, `'uuid' is reserved for the row identity. Choose another name.`);
		view = content(inspector.editProperty('name', 'column_2'));
		assert.strictEqual(component(view, 'name').state.message, 'Another column of this table already has this name.');
		assert.strictEqual(saveOf(view).disabled, true);
		view = content(inspector.editProperty('name', 'hp'));
		assert.ok(!saveOf(view).disabled);
		await inspector.save();
		assert.strictEqual((await loadContext()).tables.find(candidate => candidate.uuid === first)!.columns.find(column => column.uuid === hp)!.name, 'hp');

		// Enum value: unique within the enum (enum_registry contract)
		const team = await (await editor()).create(RegistryDefinitionKind.Enum);
		await (await editor()).addEnumValue(team);
		await (await editor()).addEnumValue(team);
		selection.select({ uuid: team });
		await inspector.refresh();
		view = content(inspector.editProperty('value:1', 'value_1'));
		assert.strictEqual(component(view, 'value:1').state.message, 'Another value of this enum already has this text.');
		assert.strictEqual(saveOf(view).disabled, true);
		// swapping both texts is valid together
		inspector.editProperty('value:0', 'value_2');
		view = content(inspector.view);
		assert.deepStrictEqual([component(view, 'value:0').state.message, component(view, 'value:1').state.message, saveOf(view).disabled === true], [undefined, undefined, false]);
		await inspector.save();
		assert.deepStrictEqual((await loadContext()).enumEntries[0].values.map(value => value.value), ['value_2', 'value_1']);
	});

	test('Table structure: Add Column (kind) / reorder / column properties in the Inspector / Remove Column / Delete Table', async () => {
		const { editor, inspector, selection, loadContext, storage, resolver } = await open();
		const table = await (await editor()).create(RegistryDefinitionKind.Table);
		const hp = await (await editor()).addColumn(table, { kind: TableColumnKind.Int });
		const name = await (await editor()).addColumn(table, { kind: TableColumnKind.Text });
		await assert.rejects((await editor()).addColumn(table, { kind: TableColumnKind.Enum }), /enum/);
		let view = createRegistryEditorView(await loadContext(), table)!;
		assert.ok(view.kind === RegistryDefinitionKind.Table);
		assert.deepStrictEqual(view.columns.map(column => [column.uuid, column.label, column.kind, column.first, column.last]), [[hp, 'column_1', 'int', true, false], [name, 'column_2', 'text', false, true]]);
		assert.deepStrictEqual(await columnsOf(storage, 'items__table_1'), ['uuid', 'column_1', 'column_2']);

		// reorder: Registry index only (no DDL), Raw Data kept
		await resolver.insert({ target: { kind: 'raw', uuid: table }, payload: { column_1: 7, column_2: 'Alice' } });
		await (await editor()).moveColumn(table, name, -1);
		view = createRegistryEditorView(await loadContext(), table)! as typeof view;
		assert.ok(view.kind === RegistryDefinitionKind.Table);
		assert.deepStrictEqual(view.columns.map(column => column.uuid), [name, hp]);
		assert.deepStrictEqual((await loadContext()).tables[0].columns.map(column => [column.uuid, column.index]).sort(), [[hp, 1], [name, 0]].sort());

		// column Selection: the Inspector edits its individual properties (label / kind / ...) as one alter
		selection.select({ uuid: hp });
		const inspected = content(await inspector.refresh());
		assert.strictEqual(inspected.inspector.kind, 'column');
		assert.deepStrictEqual(inspected.properties!.components.map(component => component.control.columnUuid), ['name', 'label', 'kind', 'element_kind', 'enum', 'not_null', 'unique', 'writable', 'searchable']);
		assert.deepStrictEqual(inspected.navigation!.open.map(open => [open.target, open.uuid]), [[DataEditorTarget.RegistryEditor, table]]);
		inspector.editProperty('label', 'HP');
		inspector.editProperty('kind', 'text');
		await inspector.save();
		let column = (await loadContext()).tables[0].columns.find(candidate => candidate.uuid === hp)!;
		assert.deepStrictEqual([column.label, column.kind, column.enum], ['HP', 'text', null]);
		const rows = (await resolver.select({ target: { kind: 'raw', uuid: table } })).result as { values: Record<string, unknown> }[];
		assert.deepStrictEqual(rows.map(row => row.values[hp]), ['7'], 'Type migration of the stored value');
		inspector.editProperty('not_null', true);
		await inspector.save();
		column = (await loadContext()).tables[0].columns.find(candidate => candidate.uuid === hp)!;
		assert.strictEqual(column.not_null, true);

		// Remove Column: DROP COLUMN
		await (await editor()).removeColumn(table, name);
		assert.deepStrictEqual(await columnsOf(storage, 'items__table_1'), ['uuid', 'column_1']);

		// Delete Table: DROP TABLE; the Selection of a column of it is owned by the table
		const context = await loadContext();
		assert.ok(RegistryEditorModel.isOwnedSelection(context, table, { uuid: hp }));
		assert.ok(RegistryEditorModel.isOwnedSelection(context, table, { uuid: '00000000-0000-4000-8000-0000000000b9', table_uuid: table }));
		assert.ok(!RegistryEditorModel.isOwnedSelection(context, table, { uuid: FN }));
		await (await editor()).delete(table);
		assert.deepStrictEqual((await loadContext()).tables, []);
		assert.ok(!(await listPhysicalTables(storage.database)).includes('items__table_1'));
	});

	test('Enum structure: Add / reorder / Remove Value; value text / label and name in the Inspector; referenced enum is not deleted', async () => {
		const { editor, inspector, selection, loadContext, resolver } = await open();
		const entry = await (await editor()).create(RegistryDefinitionKind.Enum);
		await (await editor()).addEnumValue(entry);
		await (await editor()).addEnumValue(entry);
		assert.deepStrictEqual((await loadContext()).enumEntries[0].values, [{ value: 'value_1' }, { value: 'value_2' }]);

		selection.select({ uuid: entry });
		const view = content(await inspector.refresh());
		assert.deepStrictEqual(view.properties!.components.map(component => component.control.columnUuid), ['name', 'label', 'value:0', 'label:0', 'value:1', 'label:1', 'group_tags']);
		inspector.editProperty('label', 'Team');
		inspector.editProperty('value:0', 'red');
		inspector.editProperty('label:0', 'Red');
		inspector.editProperty('value:1', 'blue');
		await inspector.save();
		assert.deepStrictEqual((await loadContext()).enumEntries[0].label, 'Team');
		assert.deepStrictEqual((await loadContext()).enumEntries[0].values, [{ value: 'red', label: 'Red' }, { value: 'blue' }]);

		await (await editor()).moveEnumValue(entry, 1, -1);
		let tabView = createRegistryEditorView(await loadContext(), entry)!;
		assert.ok(tabView.kind === RegistryDefinitionKind.Enum);
		assert.deepStrictEqual(tabView.values.map(value => [value.label, value.value]), [['blue', 'blue'], ['Red', 'red']]);

		// a value still stored in Raw Data cannot be removed; the referenced enum cannot be deleted
		const table = await (await editor()).create(RegistryDefinitionKind.Table);
		await (await editor()).addColumn(table, { kind: TableColumnKind.Enum, enum: entry });
		await resolver.insert({ target: { kind: 'raw', uuid: table }, payload: { column_1: 'red' } });
		await assert.rejects((await editor()).removeEnumValue(entry, 1));
		await assert.rejects((await editor()).delete(entry), /referenced/);
		await (await editor()).removeEnumValue(entry, 0);
		tabView = createRegistryEditorView(await loadContext(), entry)!;
		assert.ok(tabView.kind === RegistryDefinitionKind.Enum);
		assert.deepStrictEqual(tabView.values.map(value => value.value), ['red']);

		await (await editor()).delete(table);
		await (await editor()).delete(entry);
		assert.deepStrictEqual((await loadContext()).enumEntries, []);
	});

	test('Relation structure: Add / reorder / Remove Join (validated by the Registry) and Delete', async () => {
		const { editor, loadContext } = await open();
		const player = await (await editor()).create(RegistryDefinitionKind.Table);
		const team = await (await editor()).create(RegistryDefinitionKind.Table);
		const playerTeam = await (await editor()).addColumn(player, { kind: TableColumnKind.Uuid });
		const teamId = await (await editor()).addColumn(team, { kind: TableColumnKind.Uuid });
		const relation = await (await editor()).create(RegistryDefinitionKind.Relation, { mainTable: player });
		const choices = (await editor()).joinChoices(relation);
		// the candidates are the Registry Columns and the Row Identity ("Row Identity"), never a UUID label
		assert.deepStrictEqual(choices.mainColumns.map(column => [column.value, column.label]), [[playerTeam, 'column_1'], [ROW_IDENTITY_JOIN_CHOICE, 'Row Identity']]);
		assert.deepStrictEqual(choices.tables.map(table => [table.uuid, table.columns.map(column => column.label)]), [[player, ['column_1', 'Row Identity']], [team, ['column_1', 'Row Identity']]]);

		await (await editor()).addRelationJoin(relation, { joinTable: team, mainColumn: playerTeam, joinColumn: teamId, relationType: 'left' });
		await (await editor()).addRelationJoin(relation, { joinTable: player, mainColumn: playerTeam, joinColumn: playerTeam, relationType: 'inner' });
		await assert.rejects((await editor()).addRelationJoin(relation, { joinTable: team, mainColumn: playerTeam, joinColumn: teamId, relationType: 'cross' }));
		let view = createRegistryEditorView(await loadContext(), relation)!;
		assert.ok(view.kind === RegistryDefinitionKind.Relation);
		assert.deepStrictEqual(view.joins.map(join => join.label), ['table_1 > column_1 = table_2 > column_1 (left)', 'table_1 > column_1 = table_1 > column_1 (inner)']);

		await (await editor()).moveRelationJoin(relation, 1, -1);
		await (await editor()).removeRelationJoin(relation, 1);
		view = createRegistryEditorView(await loadContext(), relation)!;
		assert.ok(view.kind === RegistryDefinitionKind.Relation);
		assert.deepStrictEqual(view.joins.map(join => join.label), ['table_1 > column_1 = table_1 > column_1 (inner)']);
		// a column a Relation references cannot be removed
		await assert.rejects((await editor()).removeColumn(player, playerTeam));

		await (await editor()).delete(relation);
		assert.deepStrictEqual((await loadContext()).relations, []);
	});

	test('Renderer: name / label in the Inspector, Delete rejected while a renderer_binding references it', async () => {
		const { editor, inspector, selection, loadContext, resolver } = await open();
		const renderer = await (await editor()).create(RegistryDefinitionKind.Renderer, { executor: 'Text' });
		selection.select({ uuid: renderer });
		content(await inspector.refresh());
		inspector.editProperty('label', 'Score');
		await inspector.save();
		assert.strictEqual((await loadContext()).renderers[0].label, 'Score');

		const binding = (await resolver.insert({ target: { kind: 'renderer_binding' }, payload: { renderer: { uuid: renderer }, bindings: {} } })).result as { uuid: string };
		await assert.rejects((await editor()).delete(renderer), /referenced/);
		await resolver.delete({ target: { kind: 'renderer_binding', uuid: binding.uuid } });
		await (await editor()).delete(renderer);
		assert.deepStrictEqual((await loadContext()).renderers, []);
	});

	test('Renderer Editor: inputs add (Catalog input) / reorder / remove through renderer alter; a bound input is not removed (editor.renderer-asset-editor)', async () => {
		const { editor, loadContext, resolver } = await open();
		const renderer = await (await editor()).create(RegistryDefinitionKind.Renderer, { executor: 'Sprite' });
		const inputs = async () => (await loadContext()).renderers[0].inputs.map(input => `${input.name}:${input.kind}`);
		const renderers = async () => new RendererEditorModel(resolver, await loadContext());

		await (await renderers()).removeInput(renderer, 'scale');
		assert.deepStrictEqual(await inputs(), ['position_x:double', 'position_y:double', 'visible:bool', 'asset:asset']);
		assert.deepStrictEqual(createRendererEditorView(await loadContext(), renderer)!.addable, [{ name: 'scale', kind: 'double' }]);
		await (await renderers()).addInput(renderer, 'scale');
		assert.deepStrictEqual(await inputs(), ['position_x:double', 'position_y:double', 'visible:bool', 'asset:asset', 'scale:double']);
		await (await renderers()).moveInput(renderer, 'scale', -2);
		assert.deepStrictEqual(await inputs(), ['position_x:double', 'position_y:double', 'scale:double', 'visible:bool', 'asset:asset']);
		await assert.rejects((await renderers()).addInput(renderer, 'scale'), /already/);
		await assert.rejects((await renderers()).addInput(renderer, 'color'), /declares no input 'color'/);
		const uuid = (await loadContext()).renderers[0].uuid;
		assert.strictEqual(uuid, renderer);

		// A renderer_binding keyed by an input name keeps that input: removing it is rejected by the Registry Service.
		const table = await (await editor()).create(RegistryDefinitionKind.Table);
		const column = await (await editor()).addColumn(table, { kind: TableColumnKind.Double });
		const binding = (await resolver.insert({ target: { kind: 'renderer_binding' }, payload: { renderer: { uuid: renderer }, bindings: { scale: { address: { table_uuid: table, row_uuid: '00000000-0000-4000-8000-0000000000b1', column_uuid: column } } } } })).result as { uuid: string };
		const view = createRendererEditorView(await loadContext(), renderer)!;
		assert.deepStrictEqual(view.inputs.map(input => [input.name, input.bindings]), [['position_x', 0], ['position_y', 0], ['scale', 1], ['visible', 0], ['asset', 0]]);
		await assert.rejects((await renderers()).removeInput(renderer, 'scale'), /input 'scale' is bound by a renderer_binding/);
		assert.deepStrictEqual(await inputs(), ['position_x:double', 'position_y:double', 'scale:double', 'visible:bool', 'asset:asset']);
		await (await renderers()).removeInput(renderer, 'visible');
		await (await renderers()).moveInput(renderer, 'scale', 5);
		assert.deepStrictEqual(await inputs(), ['position_x:double', 'position_y:double', 'asset:asset', 'scale:double']);
		await resolver.delete({ target: { kind: 'renderer_binding', uuid: binding.uuid } });
		await (await renderers()).removeInput(renderer, 'scale');
		assert.deepStrictEqual(await inputs(), ['position_x:double', 'position_y:double', 'asset:asset']);
	});

	test('Relation human identity and Row Identity join: name / label in the Inspector, label shown instead of the main table, Row Identity join candidate (editor.relation-identity-ui)', async () => {
		const { editor, inspector, selection, loadContext } = await open();
		const config = await (await editor()).create(RegistryDefinitionKind.Table);
		const verification = await (await editor()).create(RegistryDefinitionKind.Table);
		const target = await (await editor()).addColumn(verification, { kind: TableColumnKind.Uuid });
		const relation = await (await editor()).create(RegistryDefinitionKind.Relation, { mainTable: verification });

		// a created Relation is shown by its default name, not by the main table name
		let view = createRegistryEditorView(await loadContext(), relation)!;
		assert.ok(view.kind === RegistryDefinitionKind.Relation);
		assert.strictEqual(view.label, 'relation_1');

		// Inspector header and properties: the Relation's name / label (no UUID), edited through one relation alter
		selection.select({ uuid: relation });
		let shown = content(await inspector.refresh());
		assert.strictEqual(shown.inspector.label, 'relation_1');
		assert.deepStrictEqual(shown.properties!.components.map(component => [component.control.columnUuid, component.control.value]), [['name', 'relation_1'], ['label', null]]);
		assert.ok(!JSON.stringify(shown.properties!.components.map(component => [component.control.label, component.control.value])).includes(relation));
		inspector.editProperty('name', 'stock_target');
		inspector.editProperty('label', 'Stock Target');
		await inspector.save();
		let stored = (await loadContext()).relations.find(entry => entry.uuid === relation)!;
		assert.deepStrictEqual([stored.uuid, stored.name, stored.label, stored.main_table], [relation, 'stock_target', 'Stock Target', verification]);
		shown = content(await inspector.refresh());
		assert.strictEqual(shown.inspector.label, 'Stock Target');
		view = createRegistryEditorView(await loadContext(), relation)!;
		assert.strictEqual(view.label, 'Stock Target');
		// an emptied label falls back to the name
		inspector.editProperty('label', '');
		await inspector.save();
		stored = (await loadContext()).relations.find(entry => entry.uuid === relation)!;
		assert.strictEqual(stored.label, undefined);
		assert.strictEqual(content(await inspector.refresh()).inspector.label, 'stock_target');

		// Row Identity join: verification.target (uuid) = config Row Identity, chosen from the Add Join candidates
		const choices = (await editor()).joinChoices(relation);
		const mainColumn = choices.mainColumns.find(column => column.value === target)!;
		const joinColumn = choices.tables.find(table => table.uuid === config)!.columns.find(column => column.label === 'Row Identity')!;
		await (await editor()).addRelationJoin(relation, { joinTable: config, mainColumn: mainColumn.reference, joinColumn: joinColumn.reference, relationType: 'left' });
		stored = (await loadContext()).relations.find(entry => entry.uuid === relation)!;
		assert.deepStrictEqual(stored.relations.map(join => [join.join_table, join.main_column, join.join_column]), [[config, { column_uuid: target }, { row_identity: true }]]);
		view = createRegistryEditorView(await loadContext(), relation)!;
		assert.ok(view.kind === RegistryDefinitionKind.Relation);
		assert.deepStrictEqual(view.joins.map(join => join.label), ['table_2 > column_1 = table_1 > Row Identity (left)']);
		// both sides Row Identity is rejected by the Registry
		await assert.rejects((await editor()).addRelationJoin(relation, { joinTable: config, mainColumn: ROW_IDENTITY_JOIN_CHOICE, joinColumn: ROW_IDENTITY_JOIN_CHOICE, relationType: 'left' }));
		assert.strictEqual((await loadContext()).relations.find(entry => entry.uuid === relation)!.relations.length, 1);
	});
	test('Relation join Inline Validation: an invalid join leaves the join list unchanged and exposes the inline reason; a valid join clears it (editor.registry-editor-relation-inline-validation)', async () => {
		const { editor, loadContext, resolver } = await open();
		const config = await (await editor()).create(RegistryDefinitionKind.Table);
		const verification = await (await editor()).create(RegistryDefinitionKind.Table);
		const target = await (await editor()).addColumn(verification, { kind: TableColumnKind.Uuid });
		const count = await (await editor()).addColumn(verification, { kind: TableColumnKind.Int });
		const relation = await (await editor()).create(RegistryDefinitionKind.Relation, { mainTable: verification });
		const joins = async () => (await loadContext()).relations.find(entry => entry.uuid === relation)!.relations;
		const noUuid = (text: string | undefined) => {
			assert.ok(text);
			assert.doesNotMatch(text, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
		};

		// kind mismatch with the Row Identity: shown before selection, not saved when selected
		const model = await editor();
		const candidate = model.joinColumnChoices(relation, config, count).find(column => column.value === ROW_IDENTITY_JOIN_CHOICE)!;
		assert.strictEqual(candidate.invalidReason, 'column_2 is of kind int: Row Identity can only be joined with a uuid column.');
		assert.strictEqual(model.selectRelationJoinCandidate(relation, candidate), false);
		await assert.rejects(model.addRelationJoin(relation, { joinTable: config, mainColumn: count, joinColumn: ROW_IDENTITY_JOIN_CHOICE, relationType: 'left' }));
		assert.deepStrictEqual(await joins(), [], 'the join list is unchanged');
		assert.strictEqual(model.relationJoinMessage(relation), 'column_2 is of kind int: Row Identity can only be joined with a uuid column.');
		noUuid(model.relationJoinMessage(relation));

		// a valid join (uuid column = Row Identity) is saved and clears the reason
		await model.addRelationJoin(relation, { joinTable: config, mainColumn: target, joinColumn: ROW_IDENTITY_JOIN_CHOICE, relationType: 'left' });
		assert.deepStrictEqual((await joins()).map(join => [join.join_table, join.main_column, join.join_column]), [[config, { column_uuid: target }, { row_identity: true }]]);
		assert.strictEqual(model.relationJoinMessage(relation), undefined);

		// a reject the snapshot cannot foresee (the join table was deleted meanwhile): the Registry Service rejects the
		// Save, the stored join list is kept and the reason is user-facing without UUID
		const stale = await editor();
		const other = await (await editor()).create(RegistryDefinitionKind.Table);
		const staleChoices = (await editor()).joinChoices(relation);
		assert.ok(staleChoices.tables.some(table => table.uuid === other));
		const staleModel = new RegistryEditorModel(resolver, { ...(await loadContext()) }, loadContext);
		await (await editor()).delete(other);
		await assert.rejects(staleModel.addRelationJoin(relation, { joinTable: other, mainColumn: target, joinColumn: ROW_IDENTITY_JOIN_CHOICE, relationType: 'inner' }));
		assert.strictEqual((await joins()).length, 1, 'the stored join list is kept');
		const message = staleModel.relationJoinMessage(relation);
		assert.match(message!, /^The join was not saved: /);
		noUuid(message);
		assert.strictEqual(stale.relationJoinMessage(relation), undefined);
	});

	test('Registry Save Rejection Target (editor.registry-save-rejection-target): existing Raw Data that rejects a definition Save is named by Table / Row / Column; the draft is kept and Registry / Raw Data / physical schema are unchanged', async () => {
		const { editor, inspector, selection, loadContext, storage } = await open();
		const registry = new RegistryService(storage.database);
		const rawData = new RawDataService(storage.database);
		const rowIds = [1, 2, 3].map(n => `00000000-0000-4000-8000-0000000000b${n}`);
		const rank = await (await editor()).create(RegistryDefinitionKind.Enum);
		await registry.alterEnum({ uuid: rank, index: 0, name: 'rank', label: 'Rank', values: [{ value: 'junior' }, { value: 'senior' }] });
		const created = await registry.create({
			index: 0, schema: 'items', name: 'employees', label: 'Employees', columns: [
				{ index: 0, name: 'name', label: 'Name', kind: TableColumnKind.Text, not_null: false, writable: true, searchable: true },
				{ index: 1, name: 'kana', label: 'Kana', kind: TableColumnKind.Text, not_null: false, writable: true, searchable: true },
				{ index: 2, name: 'rank', kind: TableColumnKind.Enum, enum: rank, not_null: false, writable: true, searchable: true },
			],
		});
		const table = created.entry!;
		const [name, kana, rankColumn] = table.columns.map(column => column.uuid);
		await rawData.insert(table.uuid, { uuid: rowIds[0], [name]: 'Aoi', [kana]: 'aoi', [rankColumn]: 'junior' });
		await rawData.insert(table.uuid, { uuid: rowIds[1], [name]: 'Sato', [kana]: 'sato', [rankColumn]: 'senior' });
		await rawData.insert(table.uuid, { uuid: rowIds[2], [name]: 'Sato' });

		const snapshot = async () => ({
			registry: await readTableRegistry(storage.database), enums: await readEnumRegistry(storage.database),
			rows: await storage.database.all('SELECT * FROM "items__employees" ORDER BY "uuid"'),
			schema: await storage.database.all('SELECT "name", "sql" FROM sqlite_master ORDER BY "name"'),
		});
		const before = await snapshot();
		/** Edits and saves; returns the Inline Message of the property after the rejection. */
		const rejectSave = async (uuid: string, key: string, value: string | boolean) => {
			selection.select({ uuid });
			await inspector.refresh();
			// the rejected draft of a previous Save belongs to the same Selection and would keep Save disabled
			inspector.discardPropertyEdits();
			const edited = content(inspector.editProperty(key, value));
			assert.strictEqual(edited.properties!.components.find(candidate => candidate.control.columnUuid === key)!.state.message, undefined, 'not decidable before Save');
			let thrown: Error | undefined;
			await inspector.save().catch(error => { thrown = error; });
			const state = content(inspector.view).properties!.components.find(candidate => candidate.control.columnUuid === key)!.state;
			assert.deepStrictEqual([state.value, state.dirty, state.invalid, state.rejected], [value, true, true, true], 'the edited value is a rejected unsaved draft');
			assert.ok(thrown?.message.endsWith(state.message!));
			assert.ok(!/items__|[0-9a-f]{8}-[0-9a-f]{4}-/i.test(state.message!), state.message);
			assert.deepStrictEqual(await snapshot(), before, 'Registry, Raw Data and physical schema are unchanged');
			return state.message!.replace(/^Not saved: /, '').replace(/ The edited value is kept as an unsaved draft\.$/, '');
		};

		assert.deepStrictEqual([
			await rejectSave(kana, 'not_null', true),
			await rejectSave(name, 'kind', TableColumnKind.Int),
			await rejectSave(name, 'unique', true),
			// the old text of the renamed enum value is removed while a Row of another definition (the Table) stores it
			await rejectSave(rank, 'value:1', 'lead'),
		], [
			`Employees · Sato (row 3) · Kana: null does not satisfy 'Not null'.`,
			`Employees · Aoi · Name: "Aoi" (text) is not a value of kind 'int'.`,
			`Employees · Name cannot be unique: "Sato" is held by 2 rows.`,
			`Employees · Sato (row 2) · rank: "senior" (enum) is not a value of enum 'Rank'.`,
		]);

		// the error of the Registry Service itself keeps its type and wording
		const [stored] = (await loadContext()).tables;
		await assert.rejects(registry.alter({ ...stored, columns: stored.columns.map(column => column.uuid === kana ? { ...column, not_null: true } : column) }),
			(error: Error) => error instanceof RegistryMigrationRejectedError
				&& error.message === `Primitive App Editor Registry Service: migration rejected: table 'items__employees' row '${rowIds[2]}' column 'kana': null (text) is not a value of kind 'text' not_null`);
	});

	test('Enum value edit rejected in the Registry Editor Tab (editor.registry-editor-enum-value-rejection): a value in use by an enum column / an array of enum is not removed and its Table / Row / Column is named; an unused value is removed', async () => {
		const { editor, loadContext, storage } = await open();
		const registry = new RegistryService(storage.database);
		const rawData = new RawDataService(storage.database);
		const rank = await (await editor()).create(RegistryDefinitionKind.Enum);
		await registry.alterEnum({ uuid: rank, index: 0, name: 'rank', label: 'Rank', values: [{ value: 'junior' }, { value: 'senior' }, { value: 'lead' }] });
		const table = (await registry.create({
			index: 0, schema: 'items', name: 'employees', label: 'Employees', columns: [
				{ index: 0, name: 'name', label: 'Name', kind: TableColumnKind.Text, not_null: false, writable: true, searchable: true },
				{ index: 1, name: 'rank', label: 'Grade', kind: TableColumnKind.Enum, enum: rank, not_null: false, writable: true, searchable: true },
				{ index: 2, name: 'history', label: 'History', kind: TableColumnKind.Array, element_kind: TableColumnKind.Enum, enum: rank, not_null: false, writable: true, searchable: false },
			],
		})).entry!;
		const [name, grade, history] = table.columns.map(column => column.uuid);
		await rawData.insert(table.uuid, { uuid: '00000000-0000-4000-8000-0000000000b1', [name]: 'Aoi', [grade]: 'junior' });
		await rawData.insert(table.uuid, { uuid: '00000000-0000-4000-8000-0000000000b2', [name]: 'Sato', [history]: ['senior'] });
		const snapshot = async () => ({
			tables: await readTableRegistry(storage.database), enums: await readEnumRegistry(storage.database),
			rows: await storage.database.all('SELECT * FROM "items__employees" ORDER BY "uuid"'),
			schema: await storage.database.all('SELECT "name", "sql" FROM sqlite_master ORDER BY "name"'),
		});
		const before = await snapshot();
		const model = await editor();
		const rejectRemove = async (position: number) => {
			let thrown: unknown;
			await model.removeEnumValue(rank, position).catch(error => { thrown = error; });
			assert.ok(thrown instanceof EnumValuesNotSavedError);
			const described = await thrown.described;
			assert.strictEqual(model.enumValuesMessage(rank), described);
			assert.ok(!/items__|[0-9a-f]{8}-[0-9a-f]{4}-|draft/i.test(`${thrown.message} ${described}`), described);
			assert.deepStrictEqual(await snapshot(), before, 'Registry, Raw Data and physical schema are unchanged');
			return described;
		};
		assert.deepStrictEqual([await rejectRemove(0), await rejectRemove(1)], [
			`The change was not saved: Employees · Aoi · Grade: "junior" (enum) is not a value of enum 'Rank'.`,
			`The change was not saved: Employees · Sato · History: ["senior"] (array<enum>) is not a value of enum 'Rank'.`,
		]);
		await model.removeEnumValue(rank, 2);
		assert.strictEqual(model.enumValuesMessage(rank), undefined);
		assert.deepStrictEqual((await loadContext()).enumEntries[0].values.map(value => value.value), ['junior', 'senior']);
	});
});
