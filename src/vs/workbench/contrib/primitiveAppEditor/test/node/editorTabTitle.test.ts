/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Editor Area Tab title follows the Target's current name / label on project.sqlite
 *  (workbench.views-tab-title)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (39. Views State Consistency)
 *  Boundary: Editor UI.md (10. Editor Area Regulation, 19. Item Identity)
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
import { createFunctionExecutorCatalog, readFunctionRegistry } from '../../common/functionRegistry.js';
import { RegistryDrivenInspector } from '../../common/inspector.js';
import { openProjectDirectory, ProjectOpenStatus } from '../../common/projectDirectory.js';
import { loadRegistrySnapshot } from '../../common/projectOpenSession.js';
import { ProjectSqliteStorage } from '../../common/projectSqlite.js';
import { RawDataService } from '../../common/rawData.js';
import { RegistryDefinitionKind, RegistryEditorModel } from '../../common/registryEditor.js';
import { RegistryService } from '../../common/registryService.js';
import { readRelationRegistry } from '../../common/relationRegistry.js';
import { readRendererBindings, readRendererRegistry, RendererBindingService } from '../../common/rendererRegistry.js';
import { IResolverServices, Resolver } from '../../common/resolver.js';
import { readTableRegistry } from '../../common/tableRegistry.js';
import { editorTabOpenTitle, IRetitlableEditorTab, ISideBarContext, retitleEditorTabs, WorkbenchViewsModel } from '../../common/workbenchViews.js';
import { ProjectSqliteDatabaseFactory } from '../../node/projectSqliteDatabase.js';

const catalog = createFunctionExecutorCatalog([]);
const now = () => new Date('2026-12-07T00:00:00Z');

/** Stands in for the Workbench tab input: same retitle contract as PrimitiveAppEditorInput.setLabel. */
class Tab implements IRetitlableEditorTab {
	constructor(readonly target: DataEditorTarget, readonly uuid: string, public label: string | undefined) { }
	setLabel(label: string | undefined): boolean {
		if (!label || label === this.label) {
			return false;
		}
		this.label = label;
		return true;
	}
}

suite('Primitive App Editor - Editor Area Tab title on project.sqlite (workbench.views-tab-title)', () => {
	const disposables = new DisposableStore();
	const factory = new ProjectSqliteDatabaseFactory();
	const storages: ProjectSqliteStorage[] = [];
	let fileService: FileService;
	let tempRoot: string;
	let root: URI;

	setup(async () => {
		fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-tab-title-'));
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
		/** The Side Bar snapshot after a Registry reload (what the service retitles from). */
		const sideBar = async (): Promise<ISideBarContext> => ({
			registry: await loadRegistrySnapshot(storage, catalog), functionBindings: [], assets: [], programs: [], rootName: 'game',
		});
		return { editor, selection, inspector, sideBar };
	}

	test('two Enums created with default names and renamed in turn in the Inspector: each open tab follows its own Target', async () => {
		const { editor, selection, inspector, sideBar } = await open();
		const views = new WorkbenchViewsModel();

		// Create two Enums; each tab opens with the default name (the snapshot is not reloaded yet: caller label).
		const enumA = await (await editor()).create(RegistryDefinitionKind.Enum);
		const enumB = await (await editor()).create(RegistryDefinitionKind.Enum);
		const before = await sideBar();
		const tabA = new Tab(DataEditorTarget.RegistryEditor, enumA, editorTabOpenTitle(before, DataEditorTarget.RegistryEditor, enumA, 'Enum'));
		const tabB = new Tab(DataEditorTarget.RegistryEditor, enumB, editorTabOpenTitle(before, DataEditorTarget.RegistryEditor, enumB, 'Enum'));
		const openedA = views.open({ kind: 'tab', target: DataEditorTarget.RegistryEditor, uuid: enumA });
		const openedB = views.open({ kind: 'tab', target: DataEditorTarget.RegistryEditor, uuid: enumB });
		assert.deepStrictEqual([tabA.label, tabB.label], ['enum_1', 'enum_2']);

		const saveInInspector = async (uuid: string, property: 'name' | 'label', value: string) => {
			selection.select({ uuid });
			await inspector.refresh();
			inspector.editProperty(property, value);
			await inspector.save();
		};

		// 1. Enum A name Save: only A's tab is retitled (no default name kept).
		await saveInInspector(enumA, 'name', 'rarity');
		assert.deepStrictEqual(retitleEditorTabs(await sideBar(), [tabA, tabB]), [tabA]);
		assert.deepStrictEqual([tabA.label, tabB.label], ['rarity', 'enum_2']);

		// 2. Enum B name Save, then A label Save: each retitles its own tab only.
		await saveInInspector(enumB, 'name', 'element');
		assert.deepStrictEqual(retitleEditorTabs(await sideBar(), [tabA, tabB]), [tabB]);
		await saveInInspector(enumA, 'label', 'Rarity');
		assert.deepStrictEqual(retitleEditorTabs(await sideBar(), [tabA, tabB]), [tabA]);
		assert.deepStrictEqual([tabA.label, tabB.label], ['Rarity', 'element']);

		// 3. B renamed to the same name as A: still resolved by UUID, A keeps its own label.
		await saveInInspector(enumB, 'name', 'rarity');
		retitleEditorTabs(await sideBar(), [tabA, tabB]);
		assert.deepStrictEqual([tabA.label, tabB.label], ['Rarity', 'rarity']);

		// Reopening a renamed Target reuses its tab (identity = Target UUID) and titles it with the current name / label.
		const reopenedA = views.open({ kind: 'tab', target: DataEditorTarget.RegistryEditor, uuid: enumA });
		assert.ok(openedA.kind === 'tab' && openedB.kind === 'tab' && reopenedA.kind === 'tab');
		assert.strictEqual(reopenedA.reused, true);
		assert.strictEqual(reopenedA.tab, openedA.tab);
		assert.strictEqual(views.tabs.openTabs.length, 2);
		assert.strictEqual(editorTabOpenTitle(await sideBar(), DataEditorTarget.RegistryEditor, enumA, 'enum_1'), 'Rarity');
		assert.ok(![tabA.label, tabB.label].some(label => label?.includes(enumA) || label?.includes(enumB)));
	});
});
