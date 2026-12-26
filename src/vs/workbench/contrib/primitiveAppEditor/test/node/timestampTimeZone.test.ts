/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Editor timestamp time zone conversion on project.sqlite (editor.timestamp-timezone)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (6. Date / Timestamp Input)
 *  Boundary: App Editer.md (8. Date / Timestamp, 25. Kind Dispatch), Editor UI.md (6. Component Dispatch, 6. Structural / Property Responsibility)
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
import { EditorControlType } from '../../common/editorControls.js';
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

suite('Primitive App Editor - timestamp time zone conversion on project.sqlite (editor.timestamp-timezone)', () => {
	const disposables = new DisposableStore();
	const factory = new ProjectSqliteDatabaseFactory();
	const storages: ProjectSqliteStorage[] = [];
	let fileService: FileService;
	let tempRoot: string;
	let root: URI;

	setup(async () => {
		fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-timestamp-timezone-'));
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
	type Row = { readonly uuid: string; readonly values: Record<string, unknown> };

	test('the Inspector reads a datetime in the display time zone and saves UTC; Raw Data holds ISO 8601 UTC; the Data Grid shows the zone; date is never converted', async () => {
		const { resolver, editor, inspector, selection, loadContext } = await open();
		const table = await (await editor()).create(RegistryDefinitionKind.Table);
		const at = await (await editor()).addColumn(table, { kind: TableColumnKind.Timestamp });
		const day = await (await editor()).addColumn(table, { kind: TableColumnKind.Date });
		const times = await (await editor()).addColumn(table, { kind: TableColumnKind.Array, element_kind: TableColumnKind.Timestamp });
		const row = ((await resolver.insert({ target: { kind: 'raw', uuid: table }, payload: {} })).result as { readonly uuid: string }).uuid;

		// Display time zone Asia/Tokyo: input 2026-12-01 10:00 (JST) -> stored 2026-12-01T01:00:00Z (App Editer 8 example).
		inspector.timeZone = 'Asia/Tokyo';
		selection.select({ uuid: row, table_uuid: table });
		let view = content(await inspector.refresh());
		assert.strictEqual(component(view, at).control.control, EditorControlType.DateTimePicker);
		assert.strictEqual(component(view, day).control.control, EditorControlType.DatePicker);
		view = content(inspector.editProperty(at, '2026-12-01T10:00'));
		assert.strictEqual(component(view, at).state.value, '2026-12-01T01:00:00Z');
		assert.strictEqual(component(view, at).state.message, undefined);
		inspector.editProperty(day, '2026-12-01');
		inspector.editProperty(times, ['2026-07-01T09:30', '2026-12-01T10:00']);
		await inspector.save();

		const stored = ((await resolver.select({ target: { kind: 'raw', uuid: table }, payload: {} })).result as readonly Row[]).find(candidate => candidate.uuid === row)!.values;
		assert.deepStrictEqual(stored, { [at]: '2026-12-01T01:00:00Z', [day]: '2026-12-01', [times]: ['2026-07-01T00:30:00Z', '2026-12-01T01:00:00Z'] });

		// An invalid datetime is an Inline Message (Save disabled), never a guessed instant.
		view = content(inspector.editProperty(at, '2026-02-30T10:00'));
		assert.strictEqual(component(view, at).state.message, 'Not a valid timestamp value.');
		inspector.discardPropertyEdits();

		// Data Grid: the stored UTC values in the display time zone, with the zone; date as stored.
		const tableEntry = (await loadContext()).tables.find(candidate => candidate.uuid === table)!;
		const cells = async (timeZone: string) => {
			const grid = new DataGridModel(resolver, tableEntry, (await loadContext()).enums, undefined, timeZone);
			const loaded = await grid.load();
			const cell = (column: string) => loaded.find(candidate => candidate.uuid === row)!.cells.find(candidate => candidate.columnUuid === column)!;
			return { at: cell(at), day: cell(day), times: cell(times) };
		};
		const tokyo = await cells('Asia/Tokyo');
		assert.strictEqual(tokyo.at.value, '2026-12-01T01:00:00Z', 'the cell value stays the stored UTC instant');
		assert.strictEqual(tokyo.at.displayValue, '2026-12-01 10:00:00 (Asia/Tokyo UTC+09:00)');
		assert.strictEqual(tokyo.day.displayValue, undefined);
		assert.strictEqual(tokyo.day.value, '2026-12-01');
		assert.strictEqual(tokyo.times.displayValue, '[2026-07-01 09:30:00 (Asia/Tokyo UTC+09:00), 2026-12-01 10:00:00 (Asia/Tokyo UTC+09:00)]');
		// DST zone: the same instants in New York (EST in December, EDT in June/July).
		const newYork = await cells('America/New_York');
		assert.strictEqual(newYork.at.displayValue, '2026-11-30 20:00:00 (America/New_York UTC-05:00)');
		assert.strictEqual(newYork.times.displayValue, '[2026-06-30 20:30:00 (America/New_York UTC-04:00), 2026-11-30 20:00:00 (America/New_York UTC-05:00)]');
		assert.strictEqual(newYork.day.value, '2026-12-01', 'date: no conversion');

		// Another display time zone reads the input in that zone: 2026-07-01 10:00 EDT -> 14:00Z.
		inspector.timeZone = 'America/New_York';
		view = content(await inspector.refresh());
		view = content(inspector.editProperty(at, '2026-07-01T10:00'));
		assert.strictEqual(component(view, at).state.value, '2026-07-01T14:00:00Z');
		await inspector.save();
		const saved = ((await resolver.select({ target: { kind: 'raw', uuid: table }, payload: {} })).result as readonly Row[]).find(candidate => candidate.uuid === row)!.values;
		assert.strictEqual(saved[at], '2026-07-01T14:00:00Z');
		assert.strictEqual(saved[day], '2026-12-01');
	});
});
