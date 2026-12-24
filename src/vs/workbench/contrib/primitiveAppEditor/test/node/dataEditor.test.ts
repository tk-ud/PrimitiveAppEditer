/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Data Editor and Raw Data authoring on project.sqlite (editor.data-ui)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (26. Editor)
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
import { createDataEditorNavigation, DataEditorSection, DataEditorSelection, DataEditorTabs, DataEditorTarget, DataGridModel, selectDataEditorEntry } from '../../common/dataEditor.js';
import { DynamicResolver, IDynamicResolveContext } from '../../common/dynamicResolve.js';
import { IInspectorViewContent, InspectorCommand, isInspectorEmpty, RegistryDrivenInspector } from '../../common/inspector.js';
import { createRelationSource, EditorControlType } from '../../common/editorControls.js';
import { EditorDdlMigrator } from '../../common/editorDdl.js';
import { editorDdlResources } from '../../common/editorDdlResources.js';
import { EnumRegistryIndex, readEnumRegistry } from '../../common/enumRegistry.js';
import { FunctionBindingService } from '../../common/functionBinding.js';
import { FunctionDependencyService } from '../../common/functionDependency.js';
import { createFunctionExecutorCatalog } from '../../common/functionRegistry.js';
import { openProjectDirectory, ProjectOpenStatus } from '../../common/projectDirectory.js';
import { LogicalNamespace, ProjectSqliteStorage } from '../../common/projectSqlite.js';
import { RawDataService } from '../../common/rawData.js';
import { RegistryService } from '../../common/registryService.js';
import { readRelationRegistry } from '../../common/relationRegistry.js';
import { RendererBindingService } from '../../common/rendererRegistry.js';
import { IResolverServices, Resolver } from '../../common/resolver.js';
import { readTableRegistry, TableColumnKind } from '../../common/tableRegistry.js';
import { ProjectSqliteDatabaseFactory } from '../../node/projectSqliteDatabase.js';

const ENEMY = '00000000-0000-4000-8000-0000000000a1';
const PLAYER = '00000000-0000-4000-8000-0000000000a2';
const ELEMENT = '00000000-0000-4000-8000-0000000000e1';
const HP = '00000000-0000-4000-8000-0000000000c1';
const ELEM_COL = '00000000-0000-4000-8000-0000000000c3';
const OWNER = '00000000-0000-4000-8000-0000000000c4';
const NAME = '00000000-0000-4000-8000-0000000000c6';
const PID = '00000000-0000-4000-8000-0000000000c8';
const LOCKED = '00000000-0000-4000-8000-0000000000c9';
const R1 = '00000000-0000-4000-8000-0000000000b1';
const P1 = '00000000-0000-4000-8000-0000000000b2';
/** player.pid of Alice: the join_column value, not the Row Identity (App Editer 25 Relation Value Resolve). */
const PK1 = '00000000-0000-4000-8000-0000000000e2';
const MISSING = '00000000-0000-4000-8000-0000000000f9';
const REL = '00000000-0000-4000-8000-0000000000d5';

const catalog = createFunctionExecutorCatalog(['math.identity']);
const now = () => new Date('2026-10-15T00:00:00Z');
const col = (uuid: string, index: number, name: string, kind: TableColumnKind, extra: object = {}) => ({ uuid, index, name, kind, not_null: false, writable: true, searchable: true, ...extra });

suite('Primitive App Editor - Data Editor on project.sqlite', () => {
	const disposables = new DisposableStore();
	const factory = new ProjectSqliteDatabaseFactory();
	const storages: ProjectSqliteStorage[] = [];
	let fileService: FileService;
	let tempRoot: string;
	let root: URI;

	setup(async () => {
		fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-data-editor-'));
		root = URI.file(join(tempRoot, 'game'));
	});

	teardown(async () => {
		await Promise.all(storages.splice(0).map(storage => storage.close()));
		disposables.clear();
		await fs.rm(tempRoot, { recursive: true, force: true });
	});

	ensureNoDisposablesAreLeakedInTestSuite();

	/** An opened project with an EMPTY Registry: every definition below is created through the Resolver itself. */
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
		return { storage, services, resolver: new Resolver(services) };
	}

	test('Data Editor lists, selects and authors Raw Data through generic Primitives with a Shared Selection Context', async () => {
		const { storage, resolver } = await open();
		await resolver.create({ target: { kind: 'enum' }, payload: { uuid: ELEMENT, index: 0, name: 'element', values: [{ value: 'fire', label: 'Fire' }, { value: 'water' }] } });
		await resolver.create({ target: { kind: 'table' }, payload: { uuid: PLAYER, index: 1, schema: LogicalNamespace.Items, name: 'player', columns: [col(NAME, 0, 'name', TableColumnKind.Text), col(PID, 1, 'pid', TableColumnKind.Uuid)] } });
		await resolver.create({
			target: { kind: 'table' }, payload: {
				uuid: ENEMY, index: 0, schema: LogicalNamespace.Items, name: 'enemy', label: 'Enemy', columns: [
					col(HP, 0, 'hp', TableColumnKind.Int, { not_null: true }),
					col(ELEM_COL, 1, 'element', TableColumnKind.Enum, { enum: ELEMENT }),
					col(OWNER, 2, 'owner', TableColumnKind.Uuid, { label: 'Owner' }),
					col(LOCKED, 3, 'locked', TableColumnKind.Bool, { writable: false }),
				],
			},
		});
		await resolver.create({ target: { kind: 'relation', uuid: REL }, payload: { index: 0, main_table: ENEMY, relations: [{ join_table: PLAYER, main_column: { column_uuid: OWNER }, join_column: { column_uuid: PID }, relation_type: 'left' }] } });
		await resolver.insert({ target: { kind: 'raw', uuid: PLAYER }, address: { row_uuid: P1 }, payload: { name: 'Alice', pid: PK1 } });

		const tables = await readTableRegistry(storage.database);
		const enemy = tables.find(table => table.uuid === ENEMY)!;
		const enums = new EnumRegistryIndex(await readEnumRegistry(storage.database));
		const relations = await readRelationRegistry(storage.database);

		// Primary Side Bar: Discovery / List / Selection in Registry order; labels, never UUIDs
		const navigation = createDataEditorNavigation({ tables, relations, functions: [], renderers: [], functionBindings: [], rendererBindings: [] });
		assert.deepStrictEqual(navigation.map(section => section.section), [DataEditorSection.PhysicalTable, DataEditorSection.RawData, DataEditorSection.Relation, DataEditorSection.FunctionBinding, DataEditorSection.RendererBinding]);
		const rawEntries = navigation[1].entries;
		assert.deepStrictEqual(rawEntries.map(entry => entry.label), ['Enemy', 'player']);
		// a Relation is listed by its own label / name (App Editer 10 Human Identity), its tables are the description
		assert.deepStrictEqual(navigation[2].entries.map(entry => [entry.label, entry.description]), [['relation_1', 'Enemy, player']]);

		// Selecting opens the Data Grid tab once (no duplicate tabs) and sets the Shared Selection Context
		const selection = new DataEditorSelection();
		const tabs = new DataEditorTabs();
		const seen: unknown[] = [];
		selection.onDidChange(value => seen.push(value));
		const first = selectDataEditorEntry(rawEntries[0], selection, tabs);
		const second = selectDataEditorEntry(rawEntries[0], selection, tabs);
		assert.strictEqual(first.reused, false);
		assert.strictEqual(second.reused, true);
		assert.strictEqual(first.tab, second.tab);
		assert.strictEqual(tabs.openTabs.length, 1);
		assert.strictEqual(first.tab!.target, DataEditorTarget.DataGrid);
		assert.deepStrictEqual(selection.selection, { uuid: ENEMY });

		// Data Grid: columns by Kind Dispatch from the Registry
		const grid = new DataGridModel(resolver, enemy, enums, createRelationSource(resolver, enemy, tables, relations));
		assert.deepStrictEqual(grid.columns.map(column => [column.header, column.control, column.readOnly]), [
			['hp', EditorControlType.NumberField, false], ['element', EditorControlType.Select, false],
			['Owner', EditorControlType.RelationSelect, false], ['locked', EditorControlType.Checkbox, true],
		]);

		// Raw Data rows (INSERTed through the generic Primitive) -> Grid load; cells are display text (enum label, related row label)
		const GENERATED = '00000000-0000-4000-8000-0000000000b3';
		await resolver.insert({ target: { kind: 'raw', uuid: ENEMY }, address: { row_uuid: R1 }, payload: { hp: 50, element: 'fire', owner: PK1 } });
		await resolver.insert({ target: { kind: 'raw', uuid: ENEMY }, address: { row_uuid: GENERATED }, payload: { hp: 7 } });
		await grid.load();
		assert.strictEqual(grid.rows.length, 2);
		const row = grid.rows.find(candidate => candidate.uuid === R1)!;
		assert.deepStrictEqual(row.cells.map(cell => cell.displayValue), [undefined, 'Fire', 'Alice', undefined]);
		// a null relation value is Empty Value, not unresolved
		assert.deepStrictEqual(grid.rows.find(candidate => candidate.uuid === GENERATED)!.cells.map(cell => cell.unresolved), [undefined, undefined, undefined, undefined]);
		// Cell values are display only: the Grid has no cell edit / direct INSERT (Editor UI 6 Structural / Property Responsibility)
		assert.strictEqual((grid as unknown as Record<string, unknown>).editCell, undefined);
		assert.strictEqual((grid as unknown as Record<string, unknown>).insertRow, undefined);

		// Grid selection writes the same Shared Selection Context, and the single Inspector resolves it
		grid.selectRow(R1, selection);
		assert.deepStrictEqual(selection.selection, { uuid: R1, table_uuid: ENEMY });
		assert.strictEqual(seen.length, 3);
		const inspector = await new DynamicResolver().resolve(selection.selection, {
			tables, enums, enumEntries: await readEnumRegistry(storage.database), relations, functions: [], renderers: [], assets: [], functionBindings: [], rendererBindings: [],
		}, resolver);
		assert.ok(!(inspector as { empty?: boolean }).empty);
		assert.deepStrictEqual((inspector as { address: unknown }).address, { tableUuid: ENEMY, rowUuid: R1 });
		assert.throws(() => grid.selectRow(MISSING, selection), /not in the loaded Raw Data/);

		// Delete Row by Item Identity -> Raw Data row removed, Registry Definition kept; a Selection of another Row is kept
		await grid.deleteRow(GENERATED, selection);
		assert.deepStrictEqual(grid.rows.map(candidate => candidate.uuid), [R1]);
		assert.deepStrictEqual(selection.selection, { uuid: R1, table_uuid: ENEMY });
		assert.strictEqual((await readTableRegistry(storage.database)).length, 2);
		await assert.rejects(grid.deleteRow(MISSING, selection), /not in the loaded Raw Data/);
	});

	test('Data Grid: a uuid column without a Relation dispatches uuid_field and shows its UUID value; an added Relation switches it to relation/select (editor.uuid-column-input)', async () => {
		const { storage, resolver } = await open();
		await resolver.create({ target: { kind: 'table' }, payload: { uuid: PLAYER, index: 1, schema: LogicalNamespace.Items, name: 'player', columns: [col(NAME, 0, 'name', TableColumnKind.Text), col(PID, 1, 'pid', TableColumnKind.Uuid)] } });
		await resolver.create({ target: { kind: 'table' }, payload: { uuid: ENEMY, index: 0, schema: LogicalNamespace.Items, name: 'enemy', columns: [col(OWNER, 0, 'owner', TableColumnKind.Uuid, { label: 'Owner' })] } });
		await resolver.insert({ target: { kind: 'raw', uuid: PLAYER }, address: { row_uuid: P1 }, payload: { name: 'Alice', pid: PK1 } });
		const EMPTY = '00000000-0000-4000-8000-0000000000b4';
		await resolver.insert({ target: { kind: 'raw', uuid: ENEMY }, address: { row_uuid: R1 }, payload: { owner: P1 } });
		await resolver.insert({ target: { kind: 'raw', uuid: ENEMY }, address: { row_uuid: EMPTY }, payload: {} });
		const grid = async () => {
			const tables = await readTableRegistry(storage.database);
			const enemy = tables.find(table => table.uuid === ENEMY)!;
			const model = new DataGridModel(resolver, enemy, new EnumRegistryIndex(await readEnumRegistry(storage.database)), createRelationSource(resolver, enemy, tables, await readRelationRegistry(storage.database)));
			await model.load();
			return model;
		};
		const cells = (model: DataGridModel) => [R1, EMPTY].map(uuid => model.rows.find(row => row.uuid === uuid)!.cells.map(cell => [cell.displayValue, cell.unresolved]));

		const field = await grid();
		assert.deepStrictEqual(field.columns.map(column => column.control), [EditorControlType.UuidField]);
		// the UUID value is the display (App Editer 7 exception), never an unresolved indication; no value is Empty Value
		assert.deepStrictEqual(cells(field), [[[P1, undefined]], [[undefined, undefined]]]);

		await resolver.create({ target: { kind: 'relation', uuid: REL }, payload: { index: 0, main_table: ENEMY, relations: [{ join_table: PLAYER, main_column: { column_uuid: OWNER }, join_column: { row_identity: true }, relation_type: 'left' }] } });
		const related = await grid();
		assert.deepStrictEqual(related.columns.map(column => column.control), [EditorControlType.RelationSelect]);
		assert.deepStrictEqual(cells(related), [[['Alice', undefined]], [[undefined, undefined]]]);

		await resolver.drop({ target: { kind: 'relation', uuid: REL } });
		const removed = await grid();
		assert.deepStrictEqual([removed.columns.map(column => column.control), cells(removed)], [[EditorControlType.UuidField], [[[P1, undefined]], [[undefined, undefined]]]]);
	});

	test('Data Grid resolves a Row Identity join through the related row Row Identity; an unmatched value is unresolved (editor.relation-identity-ui)', async () => {
		const { storage, resolver } = await open();
		await resolver.create({ target: { kind: 'table' }, payload: { uuid: PLAYER, index: 1, schema: LogicalNamespace.Items, name: 'player', columns: [col(NAME, 0, 'name', TableColumnKind.Text), col(PID, 1, 'pid', TableColumnKind.Uuid)] } });
		await resolver.create({ target: { kind: 'table' }, payload: { uuid: ENEMY, index: 0, schema: LogicalNamespace.Items, name: 'enemy', columns: [col(OWNER, 0, 'owner', TableColumnKind.Uuid, { label: 'Owner' })] } });
		await resolver.create({ target: { kind: 'relation', uuid: REL }, payload: { index: 0, name: 'owner', label: 'Owner', main_table: ENEMY, relations: [{ join_table: PLAYER, main_column: { column_uuid: OWNER }, join_column: { row_identity: true }, relation_type: 'left' }] } });
		await resolver.insert({ target: { kind: 'raw', uuid: PLAYER }, address: { row_uuid: P1 }, payload: { name: 'Alice', pid: PK1 } });
		const UNMATCHED = '00000000-0000-4000-8000-0000000000b4';
		await resolver.insert({ target: { kind: 'raw', uuid: ENEMY }, address: { row_uuid: R1 }, payload: { owner: P1 } });
		await resolver.insert({ target: { kind: 'raw', uuid: ENEMY }, address: { row_uuid: UNMATCHED }, payload: { owner: PK1 } });

		const tables = await readTableRegistry(storage.database);
		const enemy = tables.find(table => table.uuid === ENEMY)!;
		const relations = await readRelationRegistry(storage.database);
		const grid = new DataGridModel(resolver, enemy, new EnumRegistryIndex(await readEnumRegistry(storage.database)), createRelationSource(resolver, enemy, tables, relations));
		await grid.load();
		const cell = (row: string) => grid.rows.find(candidate => candidate.uuid === row)!.cells[0];
		assert.deepStrictEqual([cell(R1).displayValue, cell(R1).unresolved], ['Alice', undefined]);
		// a value that is no related Row Identity is unresolved, never shown as the UUID
		assert.deepStrictEqual([cell(UNMATCHED).displayValue, cell(UNMATCHED).unresolved], [undefined, true]);

		// the Data Editor lists the Relation by its label
		const navigation = createDataEditorNavigation({ tables, relations, functions: [], renderers: [], functionBindings: [], rendererBindings: [] });
		assert.deepStrictEqual(navigation[2].entries.map(entry => [entry.label, entry.description]), [['Owner', 'enemy, player']]);
	});

	test('Grid Add Row opens an unsaved Row Draft in the Inspector and INSERTs only on its validated Save; Delete Row clears the Selection', async () => {
		const { storage, resolver } = await open();
		await resolver.create({ target: { kind: 'enum' }, payload: { uuid: ELEMENT, index: 0, name: 'element', values: [{ value: 'fire', label: 'Fire' }, { value: 'water' }] } });
		await resolver.create({
			target: { kind: 'table' }, payload: {
				uuid: ENEMY, index: 0, schema: LogicalNamespace.Items, name: 'enemy', label: 'Enemy', columns: [
					col(NAME, 0, 'name', TableColumnKind.Text),
					col(HP, 1, 'hp', TableColumnKind.Int, { not_null: true }),
					col(ELEM_COL, 2, 'element', TableColumnKind.Enum, { enum: ELEMENT }),
					col(LOCKED, 3, 'locked', TableColumnKind.Bool, { writable: false }),
				],
			},
		});
		await resolver.insert({ target: { kind: 'raw', uuid: ENEMY }, address: { row_uuid: R1 }, payload: { name: 'Goblin', hp: 10 } });
		const loadContext = async (): Promise<IDynamicResolveContext> => {
			const enumEntries = await readEnumRegistry(storage.database);
			return {
				tables: await readTableRegistry(storage.database), enums: new EnumRegistryIndex(enumEntries), enumEntries, relations: await readRelationRegistry(storage.database),
				functions: [], renderers: [], assets: [], functionBindings: [], rendererBindings: [],
			};
		};
		const context = await loadContext();
		const enemy = context.tables.find(table => table.uuid === ENEMY)!;
		const grid = new DataGridModel(resolver, enemy, context.enums);
		await grid.load();
		const selection = new DataEditorSelection();
		const inspector = new RegistryDrivenInspector(resolver, loadContext, selection, new DataEditorTabs());
		const DRAFT = '00000000-0000-4000-8000-0000000000d1';
		const rawRows = async () => ((await resolver.select({ target: { kind: 'raw', uuid: ENEMY }, payload: {} })).result as readonly { readonly uuid: string }[]).map(row => row.uuid);

		// Add Row: a Row Draft Selection (new Row identity), nothing INSERTed
		assert.strictEqual(grid.addRow(selection, () => DRAFT.toUpperCase()), DRAFT);
		assert.deepStrictEqual(selection.selection, { uuid: DRAFT, table_uuid: ENEMY, draft: true });
		let view = await inspector.refresh();
		assert.ok(!isInspectorEmpty(view));
		assert.strictEqual(view.draft, true);
		assert.strictEqual(view.header.label, 'New Enemy row');
		assert.deepStrictEqual((view.inspector as { address: unknown }).address, { tableUuid: ENEMY, rowUuid: DRAFT });
		// every column is empty (no default fills not_null); only Save (INSERT) is offered, no Binding / Open
		assert.deepStrictEqual(view.properties!.components.map(component => component.state.value), [null, null, null, null]);
		assert.deepStrictEqual(view.properties!.components.map(component => component.state.invalid), [false, true, false, false]);
		assert.deepStrictEqual(view.header.actions.map(entry => [entry.command, entry.disabled === true]), [[InspectorCommand.Save, true]]);
		assert.strictEqual(view.binding, undefined);
		assert.strictEqual(view.navigation, undefined);
		await assert.rejects(inspector.save(), /a value is invalid/);
		await assert.rejects(inspector.insertRowDraft(), /A value is required/);
		await assert.rejects(inspector.saveProperty(NAME, 'x'), /Save the Row Draft/);
		assert.deepStrictEqual(await rawRows(), [R1]);
		await grid.load();
		assert.strictEqual(grid.rows.length, 1);

		// Edit Values -> Validate: an invalid value keeps Save disabled
		view = inspector.editProperty(HP, 'x') as IInspectorViewContent;
		assert.strictEqual(view.header.actions[0].disabled, true);
		view = inspector.editProperty(HP, '42') as IInspectorViewContent;
		view = inspector.editProperty(NAME, 'Orc') as IInspectorViewContent;
		view = inspector.editProperty(ELEM_COL, 'water') as IInspectorViewContent;
		assert.strictEqual(view.header.actions[0].disabled, undefined);
		// a re-render of the same Draft keeps its Edit Values
		view = await inspector.refresh() as IInspectorViewContent;
		assert.strictEqual(view.draft, true);
		assert.deepStrictEqual(view.properties!.components.map(component => component.state.value), ['Orc', 42, 'water', null]);
		assert.deepStrictEqual(await rawRows(), [R1]);

		// Save -> INSERT of the Draft's Row identity; the Selection becomes the INSERTed Row
		await inspector.save();
		assert.deepStrictEqual(await rawRows(), [R1, DRAFT]);
		assert.deepStrictEqual(selection.selection, { uuid: DRAFT, table_uuid: ENEMY });
		view = inspector.view as IInspectorViewContent;
		assert.strictEqual(view.draft, undefined);
		assert.strictEqual(view.header.label, 'Orc');
		assert.deepStrictEqual(view.properties!.components.map(component => component.state.value), ['Orc', 42, 'water', null]);
		await grid.load();
		assert.deepStrictEqual(grid.rows.map(row => row.uuid), [R1, DRAFT]);
		assert.deepStrictEqual(grid.rows.find(row => row.uuid === DRAFT)!.cells.map(cell => cell.displayValue ?? cell.value), ['Orc', 42, 'water', null]);

		// A Draft is discarded when the Selection changes before Save: nothing INSERTed, a new Draft starts empty
		const DISCARDED = '00000000-0000-4000-8000-0000000000d2';
		grid.addRow(selection, () => DISCARDED);
		await inspector.refresh();
		inspector.editProperty(HP, '5');
		grid.selectRow(R1, selection);
		view = await inspector.refresh() as IInspectorViewContent;
		assert.strictEqual(view.draft, undefined);
		assert.strictEqual(view.header.label, 'Goblin');
		grid.addRow(selection, () => DISCARDED);
		view = await inspector.refresh() as IInspectorViewContent;
		assert.deepStrictEqual(view.properties!.components.map(component => component.state.value), [null, null, null, null]);
		grid.selectRow(R1, selection);
		await grid.load();
		assert.deepStrictEqual(grid.rows.map(row => row.uuid), [R1, DRAFT]);
		assert.deepStrictEqual(await rawRows(), [R1, DRAFT]);

		// Delete Row of the Selected Row: DELETE by Item Identity, the Selection is cleared -> Inspector empty
		grid.selectRow(DRAFT, selection);
		await grid.deleteRow(DRAFT.toUpperCase(), selection);
		assert.strictEqual(selection.selection, undefined);
		assert.ok(isInspectorEmpty(await inspector.refresh()));
		assert.deepStrictEqual(grid.rows.map(row => row.uuid), [R1]);
		assert.deepStrictEqual(await rawRows(), [R1]);
		inspector.dispose();
	});

	test('writable=false + not_null columns are authored through the Row Draft (INSERT) and the saved Row (UPDATE) with unchanged Validation (editor.raw-data-runtime-readonly-authoring)', async () => {
		const { storage, resolver } = await open();
		const OPENED = '00000000-0000-4000-8000-0000000000ca';
		const TAGS = '00000000-0000-4000-8000-0000000000cb';
		const DRAFT = '00000000-0000-4000-8000-0000000000d1';
		const SECOND = '00000000-0000-4000-8000-0000000000d2';
		const locked = { not_null: true, writable: false };
		await resolver.create({ target: { kind: 'enum' }, payload: { uuid: ELEMENT, index: 0, name: 'element', values: [{ value: 'fire', label: 'Fire' }, { value: 'water' }] } });
		await resolver.create({
			target: { kind: 'table' }, payload: {
				uuid: ENEMY, index: 0, schema: LogicalNamespace.Items, name: 'enemy', label: 'Enemy', columns: [
					col(NAME, 0, 'name', TableColumnKind.Text),
					col(ELEM_COL, 1, 'element', TableColumnKind.Enum, { ...locked, enum: ELEMENT }),
					col(OPENED, 2, 'opened_on', TableColumnKind.Date, locked),
					col(PID, 3, 'pid', TableColumnKind.Uuid, { ...locked, unique: true }),
					col(TAGS, 4, 'tags', TableColumnKind.Array, { ...locked, element_kind: TableColumnKind.Int, searchable: false }),
				],
			},
		});
		const loadContext = async (): Promise<IDynamicResolveContext> => {
			const enumEntries = await readEnumRegistry(storage.database);
			return {
				tables: await readTableRegistry(storage.database), enums: new EnumRegistryIndex(enumEntries), enumEntries, relations: await readRelationRegistry(storage.database),
				functions: [], renderers: [], assets: [], functionBindings: [], rendererBindings: [],
			};
		};
		const context = await loadContext();
		const grid = new DataGridModel(resolver, context.tables.find(table => table.uuid === ENEMY)!, context.enums);
		await grid.load();
		const selection = new DataEditorSelection();
		const inspector = new RegistryDrivenInspector(resolver, loadContext, selection, new DataEditorTabs());
		const rows = async () => (await resolver.select({ target: { kind: 'raw', uuid: ENEMY }, payload: {} })).result as readonly { readonly uuid: string; readonly values: Record<string, unknown> }[];
		const edit = (columnUuid: string, input: string | readonly string[]) => {
			const view = inspector.editProperty(columnUuid, input) as IInspectorViewContent;
			return [view.properties!.components.find(component => component.control.columnUuid === columnUuid)!.state.message, view.header.actions[0].disabled === true];
		};

		// Draft: no default value; Save stays disabled until every required column has a valid value
		grid.addRow(selection, () => DRAFT);
		const draft = await inspector.refresh() as IInspectorViewContent;
		assert.deepStrictEqual(draft.properties!.components.map(component => [component.state.value, component.state.message]), [
			[null, undefined], [null, 'A value is required.'], [null, 'A value is required.'], [null, 'A value is required.'], [null, 'A value is required.'],
		]);
		assert.ok(!draft.properties!.components.some(component => component.control.columnUuid === DRAFT || component.control.label === 'uuid'), 'the Row Identity has no Control');
		assert.deepStrictEqual([
			edit(NAME, 'Orc'), edit(ELEM_COL, 'fire'), edit(OPENED, '2026-12-25'), edit(PID, 'xyz'), edit(TAGS, ['1', 'x']), edit(TAGS, ['1', '2']),
		].map(([, disabled]) => disabled), [true, true, true, true, true, true]);
		await assert.rejects(inspector.insertRowDraft(), /pid.*Not a valid UUID/);
		assert.deepStrictEqual(await rows(), []);
		assert.deepStrictEqual(edit(PID, PK1), [undefined, false]);
		await inspector.save();
		const inserted = { [NAME]: 'Orc', [ELEM_COL]: 'fire', [OPENED]: '2026-12-25', [PID]: PK1, [TAGS]: [1, 2] };
		assert.deepStrictEqual((await rows()).map(row => [row.uuid, row.values]), [[DRAFT, inserted]]);

		// Saved Row: UPDATE; cleared required value and a value outside the enum are rejected and Raw Data is unchanged
		assert.deepStrictEqual([edit(ELEM_COL, ''), edit(ELEM_COL, 'earth')[1]], [['A value is required.', true], true]);
		await assert.rejects(inspector.saveProperties(), /invalid/);
		await assert.rejects(inspector.saveProperty(OPENED, '2026-02-30'), /Not a valid date value/);
		assert.deepStrictEqual((await rows())[0].values, inserted);
		assert.deepStrictEqual([edit(ELEM_COL, 'water'), edit(TAGS, ['2', '1', '3'])], [[undefined, false], [undefined, false]]);
		await inspector.save();
		assert.deepStrictEqual((await rows())[0].values, { ...inserted, [ELEM_COL]: 'water', [TAGS]: [2, 1, 3] });

		// unique applies to a writable=false column as well
		grid.addRow(selection, () => SECOND);
		await inspector.refresh();
		assert.deepStrictEqual(edit(PID, PK1), ['Another row already has this value (unique).', true]);
		inspector.dispose();
	});
});
