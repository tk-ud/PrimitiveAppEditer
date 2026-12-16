/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Asset Registry persistence (asset.registry-persistence)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (29. Asset Registry Persistence)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { createHash } from 'crypto';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { join } from '../../../../../base/common/path.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { FileService } from '../../../../../platform/files/common/fileService.js';
import { DiskFileSystemProvider } from '../../../../../platform/files/node/diskFileSystemProvider.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import { createAssetManifest, readBuildAssetFiles } from '../../common/assetManifest.js';
import { createApplicationOutput } from '../../common/applicationOutput.js';
import { AssetKind, IAsset, readAssetRegistry } from '../../common/assetRegistry.js';
import {
	BuildValidationError,
	BuildValidationStage,
	IBuildAuthoringData,
	POSTGRESQL_WEB_APPLICATION_OUTPUT,
	POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
	validateBuild,
} from '../../common/buildValidation.js';
import { IEditorDdlResource, readAppliedEditorDdlMigrations } from '../../common/editorDdl.js';
import { editorDdlResources } from '../../common/editorDdlResources.js';
import { createFunctionPrimitiveExecutorCatalog } from '../../common/functionPrimitive.js';
import { IProjectOpenSessionState, ProjectOpenSession, ProjectOpenState } from '../../common/projectOpenSession.js';
import { listPhysicalTables } from '../../common/projectSqlite.js';
import { RendererBindingService } from '../../common/rendererRegistry.js';
import { spriteRendererDefinition } from '../../common/rendererPrimitive.js';
import { RegistryService } from '../../common/registryService.js';
import { ProjectSqliteDatabaseFactory } from '../../node/projectSqliteDatabase.js';

suite('Primitive App Editor - Asset Registry persistence (29. Asset Registry Persistence)', () => {
	const disposables = new DisposableStore();
	const catalog = createFunctionPrimitiveExecutorCatalog();
	let fileService: FileService;
	let tempRoot: string;
	let root: URI;
	let sessions: ProjectOpenSession[];

	setup(async () => {
		fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-asset-'));
		root = URI.file(join(tempRoot, 'game'));
		sessions = [];
	});

	teardown(async () => {
		for (const session of sessions) {
			await session.close();
		}
		disposables.clear();
		await fs.rm(tempRoot, { recursive: true, force: true });
	});

	ensureNoDisposablesAreLeakedInTestSuite();

	function newSession(resources: readonly IEditorDdlResource[] = editorDdlResources): ProjectOpenSession {
		const session = new ProjectOpenSession(fileService, new ProjectSqliteDatabaseFactory(), resources, catalog);
		sessions.push(session);
		return session;
	}

	async function open(resources?: readonly IEditorDdlResource[]): Promise<{ session: ProjectOpenSession; state: IProjectOpenSessionState }> {
		const session = newSession(resources);
		const state = await session.open(root);
		assert.strictEqual(state.state, ProjectOpenState.Ready, state.error?.message);
		return { session, state };
	}

	async function writeAsset(path: string, content = 'x'): Promise<void> {
		const file = join(root.fsPath, ...path.split('/'));
		await fs.mkdir(join(file, '..'), { recursive: true });
		await fs.writeFile(file, content);
	}

	function bySource(assets: readonly IAsset[] | undefined): Record<string, string> {
		return Object.fromEntries((assets ?? []).map(asset => [asset.source, asset.uuid]));
	}

	/** Every file of the Working Directory except project.sqlite (and its journal), with contents. */
	async function workingDirectoryFiles(): Promise<Record<string, string>> {
		const files: Record<string, string> = {};
		const visit = async (directory: string, prefix: string) => {
			for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
				const path = prefix ? `${prefix}/${entry.name}` : entry.name;
				if (entry.isDirectory()) {
					await visit(join(directory, entry.name), path);
				} else if (!path.startsWith('project.sqlite')) {
					files[path] = await fs.readFile(join(directory, entry.name), 'utf8');
				}
			}
		};
		await visit(root.fsPath, '');
		return files;
	}

	/**
	 * Build Authoring Data of the open Project: the listed Assets, the stored Missing entries and each listed source read
	 * once through IFileService (31. Asset Resource Validate input, as the Workbench service supplies it).
	 */
	async function authoringOf(session: ProjectOpenSession): Promise<IBuildAuthoringData> {
		const state = session.state;
		const registry = state.registry!;
		const present = new Set(state.assets!.map(asset => asset.uuid));
		return {
			tables: registry.tables, enums: registry.enums, relations: registry.relations, functions: registry.functions,
			bindings: [], dependencies: [], renderers: registry.renderers, rendererBindings: registry.rendererBindings,
			assets: state.assets!, rawData: [], workingDirectoryPaths: state.assets!.map(asset => asset.source), executorCatalog: catalog,
			missingAssets: (await readAssetRegistry(session.database!)).filter(asset => !present.has(asset.uuid)),
			assetFiles: await readBuildAssetFiles(fileService, root, state.assets!),
		};
	}

	function configuration(assets: readonly string[]): Record<string, unknown> {
		return {
			build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT,
			runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
			seed_data: { include: false, raw_data: { tables: [], exclude_rows: [] } },
			include: { assets, functions: [], scripts: [], config: [] },
			output_path: 'build/out',
		};
	}

	function rejectsBuild(stage: BuildValidationStage, run: () => unknown, message: RegExp): void {
		assert.throws(run, (error: unknown) => error instanceof BuildValidationError && error.stage === stage && message.test(error.message));
	}

	/** A Sprite renderer with a renderer_binding of `asset` to `assetUuid` (through the Registry / Binding Services). */
	async function bindSprite(session: ProjectOpenSession, assetUuid: string): Promise<void> {
		const database = session.database!;
		const { entry } = await new RegistryService(database).createRenderer({ index: 0, name: 'hero_sprite', executor: spriteRendererDefinition.executor, inputs: spriteRendererDefinition.inputs });
		await new RendererBindingService(database).insert({ renderer: { uuid: entry!.uuid }, bindings: { asset: { asset_uuid: assetUuid } } });
		await session.reloadRegistry();
	}

	test('013 Built-in DDL creates asset_registry (uuid PK / source UNIQUE / kind / metadata json object) after the applied resources, which are unchanged', async () => {
		const names = editorDdlResources.map(resource => resource.name);
		const at = names.indexOf('013_asset_registry.sql');
		assert.strictEqual(at, 12);
		assert.strictEqual(names.indexOf('012_function_binding_execution_contexts.sql'), at - 1);
		const migration = editorDdlResources[at];
		assert.ok(/^CREATE TABLE "registry__asset_registry" \(/.test(migration.sql) && !/ALTER|UPDATE|DROP|INSERT/.test(migration.sql), migration.sql);

		const { session } = await open();
		const database = session.database!;
		assert.ok((await listPhysicalTables(database)).includes('registry__asset_registry'));
		const columns = await database.all('PRAGMA table_info("registry__asset_registry")');
		assert.deepStrictEqual(columns.map(column => [column.name, column.type, column.notnull, column.pk]), [
			['uuid', 'TEXT', 1, 1], ['index', 'INTEGER', 1, 0], ['name', 'TEXT', 1, 0], ['label', 'TEXT', 1, 0],
			['kind', 'TEXT', 1, 0], ['source', 'TEXT', 1, 0], ['metadata', 'TEXT', 1, 0],
		]);
		const insert = 'INSERT INTO "registry__asset_registry" ("uuid", "index", "name", "label", "kind", "source", "metadata") VALUES (?, 0, \'a\', \'\', ?, ?, ?)';
		await database.run(insert, ['00000000-0000-4000-8000-000000000001', 'image', 'assets/image/a.png', '{}']);
		await assert.rejects(database.run(insert, ['00000000-0000-4000-8000-000000000002', 'image', 'assets/image/a.png', '{}']), /UNIQUE constraint failed/);
		await assert.rejects(database.run(insert, ['00000000-0000-4000-8000-000000000003', 'video', 'assets/image/b.png', '{}']), /CHECK constraint failed/);
		await assert.rejects(database.run(insert, ['00000000-0000-4000-8000-000000000004', 'image', 'assets/image/c.png', '[]']), /CHECK constraint failed/);
	});

	test('close and reopen keeps every asset UUID; renderer_binding asset_uuid and include.assets stay valid for Build Validation; Asset Scan writes no Working Directory file', async () => {
		await writeAsset('assets/image/hero.png', 'png');
		await writeAsset('assets/audio/theme.ogg', 'ogg');
		await writeAsset('assets/shader/glow.frag', 'void main() {}');
		const first = await open();
		const uuids = bySource(first.state.assets);
		assert.deepStrictEqual(Object.keys(uuids), ['assets/audio/theme.ogg', 'assets/image/hero.png', 'assets/shader/glow.frag']);
		assert.deepStrictEqual(bySource(await readAssetRegistry(first.session.database!)), uuids, 'the discovered Assets are saved in asset_registry');
		const hero = uuids['assets/image/hero.png'];
		await bindSprite(first.session, hero);
		validateBuild(await authoringOf(first.session), configuration([hero]));
		const files = await workingDirectoryFiles();
		await first.session.close();

		const second = await open();
		assert.deepStrictEqual(bySource(second.state.assets), uuids, 'every UUID survives Project Open');
		assert.deepStrictEqual(second.state.registry!.rendererBindings[0].bindings.asset, { asset_uuid: hero });
		const { configuration: reopened, view } = validateBuild(await authoringOf(second.session), configuration([hero]));
		// 31. Asset Resource Integration: after reopen the selected Asset projects into a Manifest whose sha256 / size are
		// those of the Working Directory source, keyed by the persisted UUID.
		const layout = new Map([['frontend', { resource: (name: string) => `assets/${name}`, output: (name: string) => `ui/public/assets/${name}` }]]);
		const [entry] = createAssetManifest(createApplicationOutput(view, reopened).program, layout).manifests.get('frontend')!;
		const source = await fs.readFile(join(root.fsPath, 'assets', 'image', 'hero.png'));
		assert.deepStrictEqual([entry.uuid, entry.size, entry.sha256, entry.resource], [hero, source.byteLength, createHash('sha256').update(source).digest('hex'), `assets/${hero}.png`]);
		assert.deepStrictEqual(await workingDirectoryFiles(), files, 'no UUID or other content is written back to the Working Directory');
	});

	test('a removed then restored file keeps its UUID; while removed it is Missing: stored, not listed, rejected by Build Validation', async () => {
		await writeAsset('assets/image/hero.png');
		await writeAsset('assets/image/villain.png');
		const first = await open();
		const uuids = bySource(first.state.assets);
		const villain = uuids['assets/image/villain.png'];
		await bindSprite(first.session, villain);
		await first.session.close();

		await fs.rm(join(root.fsPath, 'assets', 'image', 'villain.png'));
		const removed = await open();
		assert.deepStrictEqual(bySource(removed.state.assets), { 'assets/image/hero.png': uuids['assets/image/hero.png'] }, 'Missing is not listed (no Build candidate)');
		assert.deepStrictEqual(bySource(await readAssetRegistry(removed.session.database!)), uuids, 'Missing stays stored');
		const whileRemoved = await authoringOf(removed.session);
		// 31. Asset Resource Validate: the stored Missing entry is rejected by Asset Validate with its uuid and source.
		rejectsBuild(BuildValidationStage.Asset, () => validateBuild(whileRemoved, configuration([villain])), new RegExp(`include\\.assets: asset '${villain}' is Missing: no file at source 'assets/image/villain\\.png'`));
		rejectsBuild(BuildValidationStage.Asset, () => validateBuild(whileRemoved, configuration([])), /bindings 'asset': asset '.*' is not in the Asset Registry/);
		await removed.session.close();

		await writeAsset('assets/image/villain.png');
		const restored = await open();
		assert.deepStrictEqual(bySource(restored.state.assets), uuids, 'the returning source gets the same UUID');
		validateBuild(await authoringOf(restored.session), configuration([villain]));
	});

	test('a moved / renamed file gets a new UUID (no hash or name inference) and the old reference is rejected as Missing', async () => {
		await writeAsset('assets/image/hero.png', 'same-bytes');
		const first = await open();
		const hero = bySource(first.state.assets)['assets/image/hero.png'];
		await bindSprite(first.session, hero);
		await first.session.close();

		await fs.mkdir(join(root.fsPath, 'assets', 'image', 'characters'));
		await fs.rename(join(root.fsPath, 'assets', 'image', 'hero.png'), join(root.fsPath, 'assets', 'image', 'characters', 'hero.png'));
		const moved = await open();
		const movedUuid = bySource(moved.state.assets)['assets/image/characters/hero.png'];
		assert.ok(movedUuid && movedUuid !== hero, 'a moved file with the same content and name is a new Asset');
		assert.deepStrictEqual(Object.keys(bySource(moved.state.assets)), ['assets/image/characters/hero.png']);
		assert.deepStrictEqual(moved.state.registry!.rendererBindings[0].bindings.asset, { asset_uuid: hero }, 'the stale reference is not re-targeted');
		const afterMove = await authoringOf(moved.session);
		rejectsBuild(BuildValidationStage.Asset, () => validateBuild(afterMove, configuration([hero])), new RegExp(`asset '${hero}' is Missing: no file at source 'assets/image/hero\\.png'`));
		rejectsBuild(BuildValidationStage.Asset, () => validateBuild(afterMove, configuration([movedUuid])), /asset '.*' is not in the Asset Registry/);
		await moved.session.close();

		await fs.rename(join(root.fsPath, 'assets', 'image', 'characters', 'hero.png'), join(root.fsPath, 'assets', 'image', 'player.png'));
		const renamed = await open();
		const renamedUuid = bySource(renamed.state.assets)['assets/image/player.png'];
		assert.ok(renamedUuid && renamedUuid !== hero && renamedUuid !== movedUuid, 'a renamed file is a new Asset');
	});

	test('name / label / kind sprite are saved through the Registry Service and survive reopen; uuid / source / index are kept; other kind changes are rejected', async () => {
		await writeAsset('assets/image/hero.png');
		await writeAsset('assets/audio/theme.ogg');
		const first = await open();
		const uuids = bySource(first.state.assets);
		const hero = uuids['assets/image/hero.png'];
		const before = first.state.assets!.find(asset => asset.uuid === hero)!;
		const altered = await first.session.alterAsset({ uuid: hero.toUpperCase(), name: 'hero', label: 'Hero', kind: AssetKind.Sprite });
		assert.deepStrictEqual(altered, { ...before, name: 'hero', label: 'Hero', kind: AssetKind.Sprite });
		assert.strictEqual(first.session.state.assets!.find(asset => asset.uuid === hero)!.kind, AssetKind.Sprite, 'the listed Asset follows');
		await assert.rejects(first.session.alterAsset({ uuid: uuids['assets/audio/theme.ogg'], kind: AssetKind.Image }), /only change between image and sprite/);
		await assert.rejects(first.session.alterAsset({ uuid: '00000000-0000-4000-8000-0000000000ff', name: 'x' }), /asset_registry has no entry/);
		await first.session.close();

		const second = await open();
		const reopened = second.state.assets!.find(asset => asset.uuid === hero)!;
		assert.deepStrictEqual([reopened.name, reopened.label, reopened.kind, reopened.source, reopened.index], ['hero', 'Hero', AssetKind.Sprite, 'assets/image/hero.png', before.index], 'sprite kind survives reopen');
		assert.deepStrictEqual(bySource(second.state.assets), uuids);
	});

	test('migration: a Project from before asset_registry gets UUIDs generated and saved on the first Open; a stale include.assets is not re-targeted', async () => {
		await writeAsset('assets/image/hero.png');
		// A project.sqlite of an Editor before 013: the Asset UUID of that Open lived only in memory and a
		// renderer_binding referenced it. (Built with the current Editor, then 013 is removed: no asset_registry
		// table, schema version 12; 014 schema_release is removed with it to keep the versions contiguous.)
		const old = await open();
		const oldUuid = bySource(old.state.assets)['assets/image/hero.png'];
		await bindSprite(old.session, oldUuid);
		await old.session.database!.exec('DROP TABLE "registry__asset_registry"; DROP TABLE "registry__schema_release"; DELETE FROM "editor__schema_version" WHERE "version" IN (13, 14);');
		await old.session.close();

		const first = await open();
		assert.deepStrictEqual((await readAppliedEditorDdlMigrations(first.session.database!)).map(migration => migration.version).slice(-3), [12, 13, 14], 'only 013 (and 014) are applied on the first Open');
		const migrated = bySource(first.state.assets)['assets/image/hero.png'];
		assert.ok(migrated && migrated !== oldUuid, 'the first Open generates a UUID (the old one was never stored)');
		assert.deepStrictEqual(bySource(await readAssetRegistry(first.session.database!)), { 'assets/image/hero.png': migrated });
		assert.deepStrictEqual(first.state.registry!.rendererBindings[0].bindings.asset, { asset_uuid: oldUuid }, 'not re-targeted');
		const migratedAuthoring = await authoringOf(first.session);
		rejectsBuild(BuildValidationStage.BuildConfiguration, () => validateBuild(migratedAuthoring, configuration([oldUuid])), /not in the Asset Registry/);
		rejectsBuild(BuildValidationStage.Asset, () => validateBuild(migratedAuthoring, configuration([migrated])), /not in the Asset Registry/);
		await first.session.close();

		const second = await open();
		assert.deepStrictEqual(bySource(second.state.assets), { 'assets/image/hero.png': migrated }, 'from now on the UUID is kept');
	});

	test('rescanAssets after a change below assets/ registers new files and keeps removed ones as Missing without a Project Open state change', async () => {
		const { session } = await open();
		assert.strictEqual(await newSession().rescanAssets(), undefined, 'no Ready Project: nothing is scanned');
		const seen: ProjectOpenState[] = [];
		session.onDidChangeState(state => seen.push(state.state));
		await writeAsset('assets/font/main.ttf');
		const added = await session.rescanAssets();
		const font = bySource(added)['assets/font/main.ttf'];
		assert.ok(font);
		assert.strictEqual(session.state.assets, added);
		await fs.rm(join(root.fsPath, 'assets', 'font', 'main.ttf'));
		assert.deepStrictEqual(await session.rescanAssets(), []);
		assert.deepStrictEqual(bySource(await readAssetRegistry(session.database!)), { 'assets/font/main.ttf': font });
		await writeAsset('assets/font/main.ttf');
		assert.deepStrictEqual(bySource(await session.rescanAssets()), { 'assets/font/main.ttf': font });
		assert.deepStrictEqual(seen, []);
	});
});
