/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Debug Viewer Workbench Surface model on project.sqlite (editor.debug-viewer-surface)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (39. Debug Viewer, 27. Application Canvas Projection)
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
import { EditorDdlMigrator } from '../../common/editorDdl.js';
import { editorDdlResources } from '../../common/editorDdlResources.js';
import { FunctionBindingService, readFunctionBindings } from '../../common/functionBinding.js';
import { createFunctionPrimitiveExecutorCatalog, linearDefinition, toFunctionRegistryEntryInput } from '../../common/functionPrimitive.js';
import { createFunctionRegistryEntry, getFunctionRegistryInsert, readFunctionRegistry } from '../../common/functionRegistry.js';
import { openProjectDirectory, ProjectOpenStatus } from '../../common/projectDirectory.js';
import { LogicalNamespace, ProjectSqliteStorage } from '../../common/projectSqlite.js';
import { RawDataService } from '../../common/rawData.js';
import { RegistryService } from '../../common/registryService.js';
import { createRendererRegistryEntry, getRendererRegistryInsert, readRendererBindings, readRendererRegistry, RendererBindingService } from '../../common/rendererRegistry.js';
import { loadRendererRuntime } from '../../common/rendererRuntime.js';
import { createPrimitiveRendererExecutorCatalog, gaugeRendererDefinition, textRendererDefinition, toRendererRegistryEntryInput } from '../../common/rendererPrimitive.js';
import { RuntimeOutputProducer } from '../../common/runtimeOutput.js';
import { BottomPanelView } from '../../common/workbenchViews.js';
import { loadRuntimeExecutionPlan } from '../../common/runtimeExecutionPlan.js';
import { RuntimeLoop } from '../../common/runtimeLoop.js';
import { readTableRegistry, TableColumnKind } from '../../common/tableRegistry.js';
import { ProjectSqliteDatabaseFactory } from '../../node/projectSqliteDatabase.js';
import { cameraStateText, debugCanvasViewport, DebugViewer, layoutDebugCanvas, nextPreviewFrame, parseManipulationValue } from '../../common/debugViewer.js';
import { DataEditorSelection, DataEditorTabs } from '../../common/dataEditor.js';
import { IDynamicResolveContext } from '../../common/dynamicResolve.js';
import { isInspectorEmpty, IInspectorViewContent, RegistryDrivenInspector } from '../../common/inspector.js';
import { EnumRegistryIndex, readEnumRegistry } from '../../common/enumRegistry.js';
import { FunctionDependencyService } from '../../common/functionDependency.js';
import { readRelationRegistry } from '../../common/relationRegistry.js';
import { IResolverServices, Resolver } from '../../common/resolver.js';


const PLAYER = '00000000-0000-4000-8000-0000000000a2';
const X = '00000000-0000-4000-8000-0000000000c1';
const ROW = '00000000-0000-4000-8000-0000000000b1';
const FN = '00000000-0000-4000-8000-0000000000f1';
const FB = '00000000-0000-4000-8000-0000000000f2';
const NAME = '00000000-0000-4000-8000-0000000000c2';
const GAUGE = '00000000-0000-4000-8000-0000000000e1';
const RB = '00000000-0000-4000-8000-0000000000e2';
const TEXT = '00000000-0000-4000-8000-0000000000e3';
const RT = '00000000-0000-4000-8000-0000000000e4';
const MISSING = '00000000-0000-4000-8000-0000000000ff';

const now = () => new Date('2026-10-15T00:00:00Z');
const address = { table_uuid: PLAYER, row_uuid: ROW, column_uuid: X };
const functionCatalog = createFunctionPrimitiveExecutorCatalog();
const nameAddress = { table_uuid: PLAYER, row_uuid: ROW, column_uuid: NAME };

suite('Primitive App Editor - Debug Viewer Workbench Surface model on project.sqlite', () => {
	const disposables = new DisposableStore();
	const factory = new ProjectSqliteDatabaseFactory();
	const storages: ProjectSqliteStorage[] = [];
	let fileService: FileService;
	let tempRoot: string;
	let root: URI;

	setup(async () => {
		fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-debug-viewer-surface-'));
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
		await new RegistryService(storage.database).create({
			uuid: PLAYER, index: 0, schema: LogicalNamespace.Items, name: 'player', label: 'Player',
			columns: [
				{ uuid: X, index: 0, name: 'x', label: 'X', kind: TableColumnKind.Double, not_null: false, writable: true, searchable: true },
				{ uuid: NAME, index: 1, name: 'name', label: 'Name', kind: TableColumnKind.Text, not_null: false, writable: false, searchable: true },
			],
		});
		const fn = createFunctionRegistryEntry({ uuid: FN, ...toFunctionRegistryEntryInput(linearDefinition, 0) }, undefined, now);
		const insert = getFunctionRegistryInsert(fn, functionCatalog);
		await storage.database.run(insert.sql, insert.params);
		await new RawDataService(storage.database).insert(PLAYER, { uuid: ROW, x: 0.25, name: 'Hero' });
		await new FunctionBindingService(storage.database, functionCatalog, { now }).insert({
			uuid: FB, index: 0, function: { uuid: FN }, constructor: {}, execution: { kind: 'tick' },
			inputs: { x: { source: 'state', address } } as never,
			parameters: { a: { source: 'constant', value: 1 }, b: { source: 'constant', value: 1 } } as never,
			target: { address, merge: { kind: 'overwrite' } },
		});
		for (const [uuid, definition, index] of [[GAUGE, gaugeRendererDefinition, 0], [TEXT, textRendererDefinition, 1]] as const) {
			const insertRenderer = getRendererRegistryInsert(createRendererRegistryEntry({ uuid, ...toRendererRegistryEntryInput(definition, index) }, undefined, now));
			await storage.database.run(insertRenderer.sql, insertRenderer.params);
		}
		const bindings = new RendererBindingService(storage.database, { now });
		await bindings.insert({ uuid: RB, renderer: { uuid: GAUGE }, bindings: { value: { address } } });
		await bindings.insert({ uuid: RT, renderer: { uuid: TEXT }, bindings: { value: { address: nameAddress } } });
		return { storage };
	}

	test('Canvas items from the Primitive Renderer Catalog select their Renderer Binding into the Inspector; Camera / Direct Manipulation / Preview step stay in Runtime Memory', async () => {
		const { storage } = await open();
		const { state, plan } = await loadRuntimeExecutionPlan(storage.database, functionCatalog);
		const loop = new RuntimeLoop(state, plan);
		const rendering = await loadRendererRuntime(storage.database, state, [], createPrimitiveRendererExecutorCatalog());
		const tables = await readTableRegistry(storage.database);
		const enumEntries = await readEnumRegistry(storage.database);
		const enums = new EnumRegistryIndex(enumEntries);
		const selection = new DataEditorSelection();
		const resolver = new Resolver({
			database: storage.database,
			registry: new RegistryService(storage.database),
			rawData: new RawDataService(storage.database),
			functionBinding: new FunctionBindingService(storage.database, functionCatalog, { now }),
			functionDependency: new FunctionDependencyService(storage.database, { now }),
			rendererBinding: new RendererBindingService(storage.database, { now }),
		} as IResolverServices);
		const loadContext = async (): Promise<IDynamicResolveContext> => ({
			tables: await readTableRegistry(storage.database), enums, enumEntries,
			relations: await readRelationRegistry(storage.database), functions: await readFunctionRegistry(storage.database, functionCatalog),
			renderers: await readRendererRegistry(storage.database), assets: [],
			functionBindings: await readFunctionBindings(storage.database), rendererBindings: await readRendererBindings(storage.database),
		});
		const inspector = new RegistryDrivenInspector(resolver, loadContext, selection, new DataEditorTabs());
		const lines: [string, string][] = [];
		const output = new RuntimeOutputProducer(loop, tables, { append: (view, text) => { lines.push([view, text]); } });
		const viewer = new DebugViewer({ state, tables, enums, loop, rendering, output }, selection);

		// Application Canvas: one DOM item per Renderer Binding, placed by the Camera (Gauge / Text stacked from the origin)
		const center = { x: debugCanvasViewport.width / 2, y: debugCanvasViewport.height / 2 };
		assert.deepStrictEqual(layoutDebugCanvas(viewer.canvas()).map(i => [i.binding_uuid, i.kind, i.left, i.top, i.scale, i.visible, i.gauge, i.text]), [
			[RB, 'gauge', center.x, center.y, 1, true, 0.25, '0.25'],
			[RT, 'text', center.x, center.y + 32, 1, true, undefined, 'Hero'],
		]);

		// Canvas item click -> Shared Selection Context -> Inspector shows the renderer_binding
		assert.ok(isInspectorEmpty(inspector.view));
		viewer.selectRendererBinding(RB);
		assert.deepStrictEqual(selection.selection, { uuid: RB });
		const selected = await inspector.refresh();
		assert.ok(!isInspectorEmpty(selected));
		assert.deepStrictEqual([(selected as IInspectorViewContent).inspector.kind, (selected as IInspectorViewContent).header.label], ['renderer_binding', 'gauge']);
		assert.throws(() => viewer.selectRendererBinding(MISSING), /no renderer binding/);
		assert.throws(() => new DebugViewer({ state, tables, enums }, selection).selectRendererBinding(RB), /no renderer binding/);

		// Camera pan / zoom / reset move the DOM placement only; data-pae-state reflects the view transform
		assert.strictEqual(cameraStateText(viewer.camera.state), 'x=0 y=0 zoom=1');
		viewer.camera.pan(40, 0);
		viewer.camera.zoomBy(2);
		assert.strictEqual(cameraStateText(viewer.camera.state), 'x=40 y=0 zoom=2');
		assert.deepStrictEqual(layoutDebugCanvas(viewer.canvas()).map(i => [i.left, i.top, i.scale]), [[center.x - 80, center.y, 2], [center.x - 80, center.y + 64, 2]]);
		viewer.camera.reset();
		assert.strictEqual(cameraStateText(viewer.camera.state), 'x=0 y=0 zoom=1');

		// Direct Manipulation of a writable value: Runtime State + Runtime State panel line; read only column rejected
		viewer.manipulate(address, parseManipulationValue(TableColumnKind.Double, '0.5'));
		assert.strictEqual(layoutDebugCanvas(viewer.canvas())[0].gauge, 0.5);
		assert.deepStrictEqual(lines.at(-1), [BottomPanelView.RuntimeState, 'Direct Manipulation: Player · Hero · X = 0.5']);
		assert.throws(() => viewer.manipulate(nameAddress, 'Villain'), /not writable/);
		assert.throws(() => viewer.manipulate(address, parseManipulationValue(TableColumnKind.Double, 'abc')), /double/i);

		// Preview step: one frame (time +1, no input), the frame display and the Bottom Panel follow it (linear x+1)
		assert.deepStrictEqual(viewer.frame(), { frame: 0, time: 0, progress: 0, previewable: true });
		assert.deepStrictEqual(nextPreviewFrame(state), { time: 1, progress: 0, input: {}, events: [] });
		viewer.previewStep();
		assert.deepStrictEqual(viewer.frame(), { frame: 1, time: 1, progress: 0, previewable: true });
		assert.strictEqual(layoutDebugCanvas(viewer.canvas())[0].gauge, 1, 'Gauge ratio clamps 1.5 to 1');
		assert.strictEqual(layoutDebugCanvas(viewer.canvas())[0].text, '1.5');
		const views = new Set(lines.map(([view]) => view));
		assert.ok(views.has(BottomPanelView.RuntimeState) && views.has(BottomPanelView.FunctionOutput) && views.has(BottomPanelView.EventLog));
		assert.ok(lines.every(([, text]) => !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(text)), 'no UUID in the Bottom Panel');
		assert.deepStrictEqual(new DebugViewer({ state, tables, enums }, selection).frame(), { frame: 0, time: 1, progress: 0, previewable: false });

		// Raw Data is unchanged (Frame State != Persistent Data)
		const rows = await new RawDataService(storage.database).select(PLAYER);
		assert.deepStrictEqual([rows.find(r => r.uuid === ROW)!.values[X], rows.find(r => r.uuid === ROW)!.values[NAME]], [0.25, 'Hero']);
		output.dispose();
		inspector.dispose();
	});

	test('Direct Manipulation value parsing per Kind', () => {
		assert.strictEqual(parseManipulationValue(TableColumnKind.Int, ' 3 '), 3);
		assert.strictEqual(parseManipulationValue(TableColumnKind.Double, ''), '');
		assert.strictEqual(parseManipulationValue(TableColumnKind.Bool, true), true);
		assert.strictEqual(parseManipulationValue(TableColumnKind.Bool, 'false'), false);
		assert.strictEqual(parseManipulationValue(TableColumnKind.Text, 'a'), 'a');
	});
});
