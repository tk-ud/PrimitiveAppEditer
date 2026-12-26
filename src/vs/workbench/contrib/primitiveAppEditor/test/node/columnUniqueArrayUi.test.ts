/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Editor authoring for unique / array columns and Enum group_tags on project.sqlite (editor.column-unique-array-ui)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (6. Component Dispatch, 9. Registry Definition Creation), App Editer.md (11. Usage)
 *  Boundary: App Editer.md (8. Array, 8. Unique, 25. Kind Dispatch), Editor UI.md (6. Inline Validation, 6. Structural / Property Responsibility)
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
import { DataEditorSelection, DataEditorTabs, DataGridModel } from '../../common/dataEditor.js';
import { IDynamicResolveContext } from '../../common/dynamicResolve.js';
import { EditorControlType, UNIQUE_DUPLICATE_MESSAGE } from '../../common/editorControls.js';
import { EditorDdlMigrator } from '../../common/editorDdl.js';
import { editorDdlResources } from '../../common/editorDdlResources.js';
import { EnumRegistryIndex, readEnumRegistry } from '../../common/enumRegistry.js';
import { FunctionBindingService, readFunctionBindings } from '../../common/functionBinding.js';
import { FunctionDependencyService } from '../../common/functionDependency.js';
import { createFunctionExecutorCatalog, readFunctionRegistry } from '../../common/functionRegistry.js';
import { IInspectorViewContent, InspectorCommand, isInspectorEmpty, RegistryDrivenInspector } from '../../common/inspector.js';
import { openProjectDirectory, ProjectOpenStatus } from '../../common/projectDirectory.js';
import { ProjectSqliteStorage } from '../../common/projectSqlite.js';
import { RawDataService } from '../../common/rawData.js';
import { createRegistryEditorView, RegistryDefinitionKind, RegistryEditorModel } from '../../common/registryEditor.js';
import { RegistryService } from '../../common/registryService.js';
import { readRelationRegistry } from '../../common/relationRegistry.js';
import { readRendererBindings, readRendererRegistry, RendererBindingService } from '../../common/rendererRegistry.js';
import { IResolverServices, Resolver } from '../../common/resolver.js';
import { readTableRegistry, TableColumnKind } from '../../common/tableRegistry.js';
import { ProjectSqliteDatabaseFactory } from '../../node/projectSqliteDatabase.js';

const catalog = createFunctionExecutorCatalog([]);
const now = () => new Date('2026-12-07T00:00:00Z');

suite('Primitive App Editor - unique / array column and Enum group_tags authoring (editor.column-unique-array-ui)', () => {
	const disposables = new DisposableStore();
	const factory = new ProjectSqliteDatabaseFactory();
	const storages: ProjectSqliteStorage[] = [];
	let fileService: FileService;
	let tempRoot: string;
	let root: URI;

	setup(async () => {
		fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-unique-array-ui-'));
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
		const loadContext = async (): Promise<IDynamicResolveContext> => {
			const enumEntries = await readEnumRegistry(storage.database);
			return {
				tables: await readTableRegistry(storage.database), enums: new EnumRegistryIndex(enumEntries), enumEntries,
				relations: await readRelationRegistry(storage.database), functions: await readFunctionRegistry(storage.database, catalog),
				renderers: await readRendererRegistry(storage.database), assets: [],
				functionBindings: await readFunctionBindings(storage.database), rendererBindings: await readRendererBindings(storage.database),
			};
		};
		const editor = async () => new RegistryEditorModel(resolver, await loadContext(), loadContext);
		const selection = new DataEditorSelection();
		const inspector = new RegistryDrivenInspector(resolver, loadContext, selection, new DataEditorTabs());
		disposables.add({ dispose: () => inspector.dispose() });
		return { storage, resolver, loadContext, editor, selection, inspector };
	}

	const content = (view: unknown) => {
		assert.ok(!isInspectorEmpty(view as never));
		return view as IInspectorViewContent;
	};
	const component = (view: IInspectorViewContent, key: string) => view.properties!.components.find(candidate => candidate.control.columnUuid === key)!;
	const saveDisabled = (view: IInspectorViewContent) => view.header.actions.find(action => action.command === InspectorCommand.Save)?.disabled === true;

	/** An enum with values fire (label Fire) / water, created and filled through the Registry Editor model and the Inspector. */
	async function createElementEnum(editor: () => Promise<RegistryEditorModel>, inspector: RegistryDrivenInspector, selection: DataEditorSelection): Promise<string> {
		const uuid = await (await editor()).create(RegistryDefinitionKind.Enum);
		await (await editor()).addEnumValue(uuid);
		await (await editor()).addEnumValue(uuid);
		selection.select({ uuid });
		await inspector.refresh();
		inspector.editProperty('value:0', 'fire');
		inspector.editProperty('label:0', 'Fire');
		inspector.editProperty('value:1', 'water');
		await inspector.save();
		return uuid;
	}

	test('Add Column offers array with an element kind (and the enum of enum elements); the Inspector edits unique / element kind with inline validation', async () => {
		const { storage, editor, inspector, selection, loadContext } = await open();
		const element = await createElementEnum(editor, inspector, selection);
		const table = await (await editor()).create(RegistryDefinitionKind.Table);

		await assert.rejects((await editor()).addColumn(table, { kind: TableColumnKind.Array }), /kind of its elements/);
		await assert.rejects((await editor()).addColumn(table, { kind: TableColumnKind.Array, element_kind: TableColumnKind.Enum }), /needs the enum/);
		const scores = await (await editor()).addColumn(table, { kind: TableColumnKind.Array, element_kind: TableColumnKind.Int });
		const tags = await (await editor()).addColumn(table, { kind: TableColumnKind.Array, element_kind: TableColumnKind.Enum, enum: element });
		const code = await (await editor()).addColumn(table, { kind: TableColumnKind.Text });
		let context = await loadContext();
		const columns = context.tables.find(candidate => candidate.uuid === table)!.columns;
		assert.deepStrictEqual(columns.map(column => [column.uuid, column.kind, column.element_kind, column.enum, column.unique]), [
			[scores, 'array', 'int', null, false],
			[tags, 'array', 'enum', element, false],
			[code, 'text', null, null, false],
		]);
		const view = createRegistryEditorView(context, table);
		assert.ok(view?.kind === RegistryDefinitionKind.Table);
		assert.deepStrictEqual(view.columns.map(column => column.description), ['array of int', 'array of enum enum_1', 'text']);

		// Column Inspector: element kind / unique are individual properties of the column.
		selection.select({ uuid: code });
		let inspected = content(await inspector.refresh());
		assert.deepStrictEqual(inspected.properties!.components.map(candidate => candidate.control.columnUuid), ['name', 'label', 'kind', 'element_kind', 'enum', 'not_null', 'unique', 'writable', 'searchable']);
		assert.strictEqual(component(inspected, 'unique').control.control, EditorControlType.Checkbox);
		assert.strictEqual(component(inspected, 'unique').state.value, false);

		// json / array cannot be unique: the Inline Message is on the edited property, Save is disabled until fixed.
		inspected = content(inspector.editProperty('unique', true));
		assert.strictEqual(component(inspected, 'unique').state.message, undefined);
		inspected = content(inspector.editProperty('kind', 'json'));
		assert.strictEqual(component(inspected, 'kind').state.message, 'A json or array column cannot be unique.');
		assert.strictEqual(component(inspected, 'unique').state.message, 'A json or array column cannot be unique.');
		assert.strictEqual(saveDisabled(inspected), true);
		await assert.rejects(inspector.saveProperties(), /invalid/);
		// kind array needs an element kind; an element kind of a non-array column is rejected inline.
		inspector.editProperty('unique', false);
		inspected = content(inspector.editProperty('kind', 'array'));
		assert.strictEqual(component(inspected, 'kind').state.message, 'An array column needs an element kind.');
		inspected = content(inspector.editProperty('element_kind', 'enum'));
		assert.strictEqual(component(inspected, 'element_kind').state.message, 'Select the enum the values are taken from.');
		inspected = content(inspector.editProperty('enum', element));
		assert.deepStrictEqual(inspected.properties!.components.filter(candidate => candidate.state.message !== undefined).map(candidate => candidate.control.columnUuid), []);
		inspector.discardPropertyEdits();
		inspected = content(inspector.editProperty('element_kind', 'int'));
		assert.strictEqual(component(inspected, 'element_kind').state.message, 'Only an array column has an element kind.');
		inspector.discardPropertyEdits();

		// unique on a text column is saved through the Registry Service (UNIQUE INDEX).
		inspector.editProperty('unique', true);
		await inspector.save();
		context = await loadContext();
		assert.strictEqual(context.tables.find(candidate => candidate.uuid === table)!.columns.find(column => column.uuid === code)!.unique, true);
		const indexes = await storage.database.all(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'items__table_1' AND sql LIKE 'CREATE UNIQUE INDEX%'`);
		assert.strictEqual(indexes.length, 1);
		const updated = createRegistryEditorView(context, table);
		assert.ok(updated?.kind === RegistryDefinitionKind.Table);
		assert.strictEqual(updated.columns[2].description, 'text · unique');

		// element kind of an array column: a Type migration (int -> double) through the Inspector.
		selection.select({ uuid: scores });
		await inspector.refresh();
		inspector.editProperty('element_kind', 'double');
		await inspector.save();
		assert.strictEqual((await loadContext()).tables.find(candidate => candidate.uuid === table)!.columns.find(column => column.uuid === scores)!.element_kind, 'double');
	});

	test('the Inspector array editor edits elements with element-kind controls; invalid elements and duplicated unique values are Inline Messages before Save; the Data Grid shows the element list', async () => {
		const { resolver, editor, inspector, selection, loadContext } = await open();
		const element = await createElementEnum(editor, inspector, selection);
		const table = await (await editor()).create(RegistryDefinitionKind.Table);
		const code = await (await editor()).addColumn(table, { kind: TableColumnKind.Text });
		const scores = await (await editor()).addColumn(table, { kind: TableColumnKind.Array, element_kind: TableColumnKind.Int });
		const tags = await (await editor()).addColumn(table, { kind: TableColumnKind.Array, element_kind: TableColumnKind.Enum, enum: element });
		selection.select({ uuid: code });
		await inspector.refresh();
		inspector.editProperty('unique', true);
		await inspector.save();

		const first = ((await resolver.insert({ target: { kind: 'raw', uuid: table }, payload: { column_1: 'a', column_2: [1, 2], column_3: ['water'] } })).result as { readonly uuid: string }).uuid;
		const second = ((await resolver.insert({ target: { kind: 'raw', uuid: table }, payload: { column_1: 'b' } })).result as { readonly uuid: string }).uuid;

		selection.select({ uuid: second, table_uuid: table });
		let view = content(await inspector.refresh());
		const scoresControl = component(view, scores).control;
		assert.strictEqual(scoresControl.control, EditorControlType.ArrayEditor);
		assert.deepStrictEqual(scoresControl.element, { kind: 'int', control: EditorControlType.NumberField, integer: true });
		const tagsControl = component(view, tags).control;
		assert.deepStrictEqual(tagsControl.element, { kind: 'enum', control: EditorControlType.Select, options: [{ value: 'fire', label: 'Fire' }, { value: 'water', label: 'water' }] });

		// unique: the value of another row is an Inline Message and disables Save; null (absent) is never a duplicate.
		view = content(inspector.editProperty(code, 'a'));
		assert.strictEqual(component(view, code).state.message, UNIQUE_DUPLICATE_MESSAGE);
		assert.strictEqual(saveDisabled(view), true);
		await assert.rejects(inspector.saveProperty(code, 'a'), /already has this value/);
		view = content(inspector.editProperty(code, ''));
		assert.strictEqual(component(view, code).state.message, undefined);
		view = content(inspector.editProperty(code, 'c'));
		assert.strictEqual(component(view, code).state.message, undefined);

		// array: elements are parsed by the element control, never absent; the first invalid element is named.
		view = content(inspector.editProperty(scores, ['1', 'x']));
		assert.strictEqual(component(view, scores).state.message, 'Element 2: Not a number.');
		view = content(inspector.editProperty(scores, ['1', '']));
		assert.strictEqual(component(view, scores).state.message, 'Element 2: A value is required.');
		view = content(inspector.editProperty(scores, ['1.5']));
		assert.strictEqual(component(view, scores).state.message, 'Element 1: Not a valid int value.');
		assert.strictEqual(saveDisabled(view), true);
		view = content(inspector.editProperty(scores, ['3', '1']));
		assert.deepStrictEqual(component(view, scores).state.value, [3, 1]);
		view = content(inspector.editProperty(tags, ['earth']));
		assert.strictEqual(component(view, tags).state.message, 'Element 1: Not one of the values of the enum.');
		view = content(inspector.editProperty(tags, ['water', 'fire']));
		assert.strictEqual(component(view, tags).state.message, undefined);
		assert.strictEqual(saveDisabled(view), false);
		await inspector.save();

		let rows = (await resolver.select({ target: { kind: 'raw', uuid: table }, payload: {} })).result as readonly { readonly uuid: string; readonly values: Record<string, unknown> }[];
		assert.deepStrictEqual(rows.find(row => row.uuid === second)!.values, { [code]: 'c', [scores]: [3, 1], [tags]: ['water', 'fire'] });

		// reorder / remove elements: the List order is the stored order; no element of a nullable column is the absent value.
		selection.select({ uuid: first, table_uuid: table });
		view = content(await inspector.refresh());
		assert.deepStrictEqual(component(view, scores).state.value, [1, 2]);
		inspector.editProperty(scores, ['2', '1']);
		inspector.editProperty(tags, []);
		await inspector.save();
		rows = (await resolver.select({ target: { kind: 'raw', uuid: table }, payload: {} })).result as typeof rows;
		assert.deepStrictEqual(rows.find(row => row.uuid === first)!.values, { [code]: 'a', [scores]: [2, 1], [tags]: null });

		// Row Draft: a duplicated unique value blocks the INSERT before Save.
		const grid = new DataGridModel(resolver, (await loadContext()).tables.find(candidate => candidate.uuid === table)!, (await loadContext()).enums);
		grid.addRow(selection);
		view = content(await inspector.refresh());
		view = content(inspector.editProperty(code, 'c'));
		assert.strictEqual(component(view, code).state.message, UNIQUE_DUPLICATE_MESSAGE);
		await assert.rejects(inspector.insertRowDraft(), /already has this value/);

		// Data Grid: the element display labels as a List summary (enum elements by label).
		const loaded = await grid.load();
		const cell = (row: string, column: string) => loaded.find(candidate => candidate.uuid === row)!.cells.find(candidate => candidate.columnUuid === column)!;
		assert.strictEqual(cell(second, scores).displayValue, '[3, 1]');
		assert.strictEqual(cell(second, tags).displayValue, '[water, Fire]');
		assert.strictEqual(cell(first, tags).displayValue, undefined);
		assert.strictEqual(grid.columns.find(column => column.columnUuid === scores)!.control, EditorControlType.ArrayEditor);
	});

	test('the Enum Inspector edits group_tags (add / remove / edit / reorder) and saves them through the Registry Service', async () => {
		const { editor, inspector, selection, loadContext } = await open();
		const uuid = await (await editor()).create(RegistryDefinitionKind.Enum);
		selection.select({ uuid });
		let view = content(await inspector.refresh());
		const tags = component(view, 'group_tags');
		assert.strictEqual(tags.control.control, EditorControlType.ArrayEditor);
		assert.deepStrictEqual(tags.control.element, { kind: 'text', control: EditorControlType.TextField });
		assert.deepStrictEqual(tags.state.value, []);

		view = content(inspector.editProperty('group_tags', ['ui', 'core']));
		assert.strictEqual(saveDisabled(view), false);
		await inspector.save();
		assert.deepStrictEqual((await loadContext()).enumEntries.find(entry => entry.uuid === uuid)!.group_tags, ['ui', 'core']);

		view = content(await inspector.refresh());
		assert.deepStrictEqual(component(view, 'group_tags').state.value, ['ui', 'core']);
		inspector.editProperty('group_tags', ['core', 'gameplay']);
		await inspector.save();
		assert.deepStrictEqual((await loadContext()).enumEntries.find(entry => entry.uuid === uuid)!.group_tags, ['core', 'gameplay']);

		// removing every tag saves the empty List (group_tags is always a List)
		await inspector.refresh();
		inspector.editProperty('group_tags', []);
		await inspector.save();
		assert.deepStrictEqual((await loadContext()).enumEntries.find(entry => entry.uuid === uuid)!.group_tags, []);
	});
});
