/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Data Grid json cell display on project.sqlite (editor.data-grid-json-display)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (6. Structural / Property Responsibility)
 *  Boundary: App Editer.md (8. Semantic Type, 25. Kind Dispatch)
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
import { EditorControlType, summarizeJsonValue } from '../../common/editorControls.js';
import { EditorDdlMigrator } from '../../common/editorDdl.js';
import { editorDdlResources } from '../../common/editorDdlResources.js';
import { EnumRegistryIndex, readEnumRegistry } from '../../common/enumRegistry.js';
import { FunctionBindingService, readFunctionBindings } from '../../common/functionBinding.js';
import { FunctionDependencyService } from '../../common/functionDependency.js';
import { createFunctionExecutorCatalog, readFunctionRegistry } from '../../common/functionRegistry.js';
import { IInspectorViewContent, isInspectorEmpty, RegistryDrivenInspector } from '../../common/inspector.js';
import { openProjectDirectory, ProjectOpenStatus } from '../../common/projectDirectory.js';
import { ProjectSqliteStorage } from '../../common/projectSqlite.js';
import { RawDataService } from '../../common/rawData.js';
import { RegistryDefinitionKind, RegistryEditorModel } from '../../common/registryEditor.js';
import { RegistryService } from '../../common/registryService.js';
import { readRelationRegistry } from '../../common/relationRegistry.js';
import { readRendererBindings, readRendererRegistry, RendererBindingService } from '../../common/rendererRegistry.js';
import { IResolverServices, Resolver } from '../../common/resolver.js';
import { readTableRegistry, TableColumnKind } from '../../common/tableRegistry.js';
import { ProjectSqliteDatabaseFactory } from '../../node/projectSqliteDatabase.js';

const catalog = createFunctionExecutorCatalog([]);
const now = () => new Date('2026-12-07T00:00:00Z');

suite('Primitive App Editor - Data Grid json cell display (editor.data-grid-json-display)', () => {
	const disposables = new DisposableStore();
	const factory = new ProjectSqliteDatabaseFactory();
	const storages: ProjectSqliteStorage[] = [];
	let fileService: FileService;
	let tempRoot: string;
	let root: URI;

	setup(async () => {
		fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-grid-json-'));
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

	test('summarizeJsonValue is single-line JSON text for object / array / scalar values', () => {
		assert.strictEqual(summarizeJsonValue({ a: 1, b: [true, null], c: { d: 'x' } }), '{"a":1,"b":[true,null],"c":{"d":"x"}}');
		assert.strictEqual(summarizeJsonValue([1, 'two', { three: 3 }]), '[1,"two",{"three":3}]');
		assert.strictEqual(summarizeJsonValue({}), '{}');
		assert.strictEqual(summarizeJsonValue([]), '[]');
		assert.strictEqual(summarizeJsonValue('text'), '"text"');
		assert.strictEqual(summarizeJsonValue(42), '42');
		assert.strictEqual(summarizeJsonValue(false), 'false');
	});

	test('a json cell shows the JSON text summary of the stored value (never [object Object]); editing stays in the Inspector json editor', async () => {
		const { resolver, editor, inspector, selection, loadContext } = await open();
		const table = await (await editor()).create(RegistryDefinitionKind.Table);
		const name = await (await editor()).addColumn(table, { kind: TableColumnKind.Text });
		const data = await (await editor()).addColumn(table, { kind: TableColumnKind.Json });

		const insert = async (values: Record<string, unknown>) => ((await resolver.insert({ target: { kind: 'raw', uuid: table }, payload: values })).result as { readonly uuid: string }).uuid;
		const object = await insert({ column_1: 'object', column_2: { hp: 10, tags: ['a', 'b'], nested: { ok: true } } });
		const array = await insert({ column_1: 'array', column_2: [1, 'x', null] });
		const text = await insert({ column_1: 'text', column_2: 'plain' });
		const number = await insert({ column_1: 'number', column_2: 3.5 });
		const bool = await insert({ column_1: 'bool', column_2: true });
		const empty = await insert({ column_1: 'empty' });

		const entry = (await loadContext()).tables.find(candidate => candidate.uuid === table)!;
		const grid = new DataGridModel(resolver, entry, (await loadContext()).enums);
		const loaded = await grid.load();
		const cell = (row: string) => loaded.find(candidate => candidate.uuid === row)!.cells.find(candidate => candidate.columnUuid === data)!;

		assert.strictEqual(cell(object).displayValue, '{"hp":10,"tags":["a","b"],"nested":{"ok":true}}');
		assert.deepStrictEqual(cell(object).value, { hp: 10, tags: ['a', 'b'], nested: { ok: true } });
		assert.strictEqual(cell(array).displayValue, '[1,"x",null]');
		assert.strictEqual(cell(text).displayValue, '"plain"');
		assert.strictEqual(cell(number).displayValue, '3.5');
		assert.strictEqual(cell(bool).displayValue, 'true');
		// absent (null) json: no summary, the Grid shows the empty cell.
		assert.strictEqual(cell(empty).displayValue, undefined);
		assert.strictEqual(cell(empty).value, null);
		for (const row of loaded) {
			for (const candidate of row.cells) {
				assert.ok(!String(candidate.displayValue ?? '').includes('[object Object]'));
			}
		}
		// the text column keeps its default display.
		assert.strictEqual(loaded.find(candidate => candidate.uuid === object)!.cells.find(candidate => candidate.columnUuid === name)!.displayValue, undefined);

		// display only: the Grid column dispatches json_editor, and the value is edited in the Inspector json editor.
		assert.strictEqual(grid.columns.find(column => column.columnUuid === data)!.control, EditorControlType.JsonEditor);
		selection.select({ uuid: object, table_uuid: table });
		let view = content(await inspector.refresh());
		const jsonComponent = () => view.properties!.components.find(candidate => candidate.control.columnUuid === data)!;
		assert.strictEqual(jsonComponent().control.control, EditorControlType.JsonEditor);
		view = content(inspector.editProperty(data, '{"hp":12}'));
		assert.strictEqual(jsonComponent().state.message, undefined);
		await inspector.save();
		const reloaded = await grid.load();
		assert.strictEqual(reloaded.find(candidate => candidate.uuid === object)!.cells.find(candidate => candidate.columnUuid === data)!.displayValue, '{"hp":12}');
	});
});
