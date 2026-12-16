/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Renderer Catalog on project.sqlite (renderer.primitive-catalog)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (27. Primitive Renderer Catalog)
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
import { AssetKind, createAsset } from '../../common/assetRegistry.js';
import { DataEditorSelection } from '../../common/dataEditor.js';
import { DebugViewer, layoutDebugCanvas } from '../../common/debugViewer.js';
import { EditorDdlMigrator } from '../../common/editorDdl.js';
import { editorDdlResources } from '../../common/editorDdlResources.js';
import { EnumRegistryIndex } from '../../common/enumRegistry.js';
import { FunctionBindingService } from '../../common/functionBinding.js';
import { createFunctionPrimitiveExecutorCatalog, linearDefinition, toFunctionRegistryEntryInput } from '../../common/functionPrimitive.js';
import { createFunctionRegistryEntry, getFunctionRegistryInsert } from '../../common/functionRegistry.js';
import { openProjectDirectory, ProjectOpenStatus } from '../../common/projectDirectory.js';
import { LogicalNamespace, ProjectSqliteStorage } from '../../common/projectSqlite.js';
import { RawDataService } from '../../common/rawData.js';
import { RegistryService } from '../../common/registryService.js';
import {
	createPrimitiveRendererExecutorCatalog,
	gaugeRendererDefinition,
	spriteRendererDefinition,
	textRendererDefinition,
	toRendererRegistryEntryInput,
} from '../../common/rendererPrimitive.js';
import { createRendererRegistryEntry, getRendererRegistryInsert, RendererBindingService } from '../../common/rendererRegistry.js';
import { loadRendererRuntime, RendererRuntimeError } from '../../common/rendererRuntime.js';
import { loadRuntimeExecutionPlan } from '../../common/runtimeExecutionPlan.js';
import { RuntimeLoop } from '../../common/runtimeLoop.js';
import { readTableRegistry, TableColumnKind } from '../../common/tableRegistry.js';
import { ProjectSqliteDatabaseFactory } from '../../node/projectSqliteDatabase.js';

const PLAYER = '00000000-0000-4000-8000-0000000000a2';
const FATIGUE = '00000000-0000-4000-8000-0000000000c1';
const VISIBLE = '00000000-0000-4000-8000-0000000000c2';
const NAME = '00000000-0000-4000-8000-0000000000c3';
const ROW = '00000000-0000-4000-8000-0000000000b1';
const FN = '00000000-0000-4000-8000-0000000000f1';
const FB = '00000000-0000-4000-8000-0000000000f2';
const GAUGE = '00000000-0000-4000-8000-0000000000e1';
const SPRITE = '00000000-0000-4000-8000-0000000000e2';
const TEXT = '00000000-0000-4000-8000-0000000000e3';
const UNKNOWN = '00000000-0000-4000-8000-0000000000e4';
const RB_GAUGE = '00000000-0000-4000-8000-0000000000d1';
const RB_SPRITE = '00000000-0000-4000-8000-0000000000d2';
const RB_TEXT = '00000000-0000-4000-8000-0000000000d3';
const ASSET = '00000000-0000-4000-8000-0000000000a5';

const now = () => new Date('2026-11-28T00:00:00Z');
const at = (column: string) => ({ address: { table_uuid: PLAYER, row_uuid: ROW, column_uuid: column } });
const functionCatalog = createFunctionPrimitiveExecutorCatalog();
const HERO_URI = 'data:image/png;base64,iVBORw0KGgo=';
const asset = createAsset({ uuid: ASSET, index: 0, name: 'hero', kind: AssetKind.Sprite, source: 'assets/sprite/hero.png' });

suite('Primitive App Editor - Primitive Renderer Catalog on project.sqlite', () => {
	const disposables = new DisposableStore();
	const factory = new ProjectSqliteDatabaseFactory();
	const storages: ProjectSqliteStorage[] = [];
	let fileService: FileService;
	let tempRoot: string;
	let root: URI;

	setup(async () => {
		fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-renderer-primitive-'));
		root = URI.file(join(tempRoot, 'game'));
	});

	teardown(async () => {
		await Promise.all(storages.splice(0).map(storage => storage.close()));
		disposables.clear();
		await fs.rm(tempRoot, { recursive: true, force: true });
	});

	ensureNoDisposablesAreLeakedInTestSuite();

	async function insertRenderer(storage: ProjectSqliteStorage, uuid: string, input: ReturnType<typeof toRendererRegistryEntryInput>) {
		const insert = getRendererRegistryInsert(createRendererRegistryEntry({ uuid, ...input }, undefined, now));
		await storage.database.run(insert.sql, insert.params);
	}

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
				{ uuid: FATIGUE, index: 0, name: 'fatigue', label: 'Fatigue', kind: TableColumnKind.Double, not_null: false, writable: true, searchable: true },
				{ uuid: VISIBLE, index: 1, name: 'visible', label: 'Visible', kind: TableColumnKind.Bool, not_null: false, writable: true, searchable: true },
				{ uuid: NAME, index: 2, name: 'name', label: 'Name', kind: TableColumnKind.Text, not_null: false, writable: true, searchable: true },
			],
		});
		const fn = createFunctionRegistryEntry({ uuid: FN, ...toFunctionRegistryEntryInput(linearDefinition, 0) }, undefined, now);
		const fnInsert = getFunctionRegistryInsert(fn, functionCatalog);
		await storage.database.run(fnInsert.sql, fnInsert.params);
		await new RawDataService(storage.database).insert(PLAYER, { uuid: ROW, fatigue: 1, visible: true, name: 'Hero' });
		// fatigue <- fatigue + 1 every tick
		await new FunctionBindingService(storage.database, functionCatalog, { now }).insert({
			uuid: FB, index: 0, function: { uuid: FN }, constructor: {}, execution: { kind: 'tick' },
			inputs: { x: { source: 'state', ...at(FATIGUE) } } as never,
			parameters: { a: { source: 'constant', value: 1 }, b: { source: 'constant', value: 1 } } as never,
			target: { ...at(FATIGUE), merge: { kind: 'overwrite' } },
		});
		await insertRenderer(storage, GAUGE, toRendererRegistryEntryInput(gaugeRendererDefinition, 0));
		await insertRenderer(storage, SPRITE, toRendererRegistryEntryInput(spriteRendererDefinition, 1));
		await insertRenderer(storage, TEXT, toRendererRegistryEntryInput(textRendererDefinition, 2));
		const bindings = new RendererBindingService(storage.database, { now });
		await bindings.insert({ uuid: RB_GAUGE, renderer: { uuid: GAUGE }, bindings: { value: at(FATIGUE) } });
		await bindings.insert({ uuid: RB_SPRITE, renderer: { uuid: SPRITE }, bindings: { position_x: at(FATIGUE), visible: at(VISIBLE), asset: { asset_uuid: ASSET } } });
		await bindings.insert({ uuid: RB_TEXT, renderer: { uuid: TEXT }, bindings: { value: at(NAME) } });
		return { storage, bindings };
	}

	test('Registry executors resolve to the Catalog and project the Runtime Loop Next State', async () => {
		const { storage } = await open();
		const { state, plan } = await loadRuntimeExecutionPlan(storage.database, functionCatalog);
		const loop = new RuntimeLoop(state, plan);
		const resolved = await loadRendererRuntime(storage.database, state, [asset], createPrimitiveRendererExecutorCatalog());
		assert.deepStrictEqual(resolved.boundAssets().map(bound => bound.uuid), [ASSET]);
		// Without the Host resolved image Resource the Sprite Asset is unresolved (no source-text substitute).
		assert.throws(() => resolved.project(), /Asset '.*' cannot be resolved/);
		const rendering = resolved.withAssetResources(new Map([[ASSET, HERO_URI]]));
		const spriteAsset = { uuid: ASSET, kind: 'sprite', source: 'assets/sprite/hero.png', resource: HERO_URI };

		assert.deepStrictEqual(rendering.project().map(p => [p.executor, p.output]), [
			['Gauge', { kind: 'gauge', value: 1 }],
			['Sprite', { kind: 'sprite', position_x: 1, position_y: 0, scale: 1, visible: true, asset: spriteAsset }],
			['Text', { kind: 'text', value: 'Hero' }],
		]);

		loop.step({ time: 1, progress: 0 });
		loop.step({ time: 2, progress: 0 });
		const projections = rendering.project();
		assert.deepStrictEqual(projections.map(p => [p.binding_uuid, p.renderer_uuid]), [[RB_GAUGE, GAUGE], [RB_SPRITE, SPRITE], [RB_TEXT, TEXT]]);
		assert.deepStrictEqual(projections[0].output, { kind: 'gauge', value: 3 });
		assert.deepStrictEqual((projections[1].output as { position_x: number }).position_x, 3);

		// Renderer -> Projection is read-only: nothing written to SQLite
		const rows = await new RawDataService(storage.database).select(PLAYER);
		assert.strictEqual(rows.find(row => row.uuid === ROW)!.values[FATIGUE], 1);
	});

	test('Debug Viewer Application Canvas consumes the Catalog projections', async () => {
		const { storage } = await open();
		const { state, plan } = await loadRuntimeExecutionPlan(storage.database, functionCatalog);
		const rendering = (await loadRendererRuntime(storage.database, state, [asset], createPrimitiveRendererExecutorCatalog())).withAssetResources(new Map([[ASSET, HERO_URI]]));
		const tables = await storage.database.transaction(statements => readTableRegistry(statements));
		const viewer = new DebugViewer({ state, tables, enums: new EnumRegistryIndex([]), loop: new RuntimeLoop(state, plan), rendering }, new DataEditorSelection());
		const canvas = viewer.canvas();
		assert.deepStrictEqual(canvas.items.map(item => (item.output as { kind: string }).kind), ['gauge', 'sprite', 'text']);
		// The Sprite is drawn with its Asset image (the image preview Resource URI), never the Asset source text.
		const sprite = layoutDebugCanvas(canvas)[1];
		assert.strictEqual(sprite.image, HERO_URI);
		assert.strictEqual(sprite.text, '');
	});

	test('Missing executor -> Runtime Load reject; the Catalog is not completed from the Registry', async () => {
		const { storage, bindings } = await open();
		const { state } = await loadRuntimeExecutionPlan(storage.database, functionCatalog);
		await insertRenderer(storage, UNKNOWN, { index: 3, name: 'particle', executor: 'Particle', inputs: [{ name: 'value', kind: 'double' }] });
		await bindings.insert({ renderer: { uuid: UNKNOWN }, bindings: { value: at(FATIGUE) } });
		await assert.rejects(
			loadRendererRuntime(storage.database, state, [asset], createPrimitiveRendererExecutorCatalog()),
			(error: unknown) => error instanceof RendererRuntimeError && /executor 'Particle' does not exist in Code/.test(error.message),
		);
		assert.strictEqual(createPrimitiveRendererExecutorCatalog().get('Particle'), undefined);
	});
});
