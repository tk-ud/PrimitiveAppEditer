/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Build Configuration persistence and selection lifecycle (build.export-configuration-selection-lifecycle)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Build Configuration Persistence), Editor UI.md (13),
 *  Deploy Configuration.md (3.2, 3.3)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import {
	BUILD_CONFIGURATION_FILE, BuildConfigurationFileError, BuildConfigurationItemKind, buildConfigurationInventory, BuildConfigurationState, BuildConfigurationStore,
	DEFAULT_BUILD_OUTPUT_PATH, IBuildConfigurationFileAccess, IBuildConfigurationInventory, initialBuildConfiguration, parseBuildConfiguration, serializeBuildConfiguration,
} from '../../common/buildConfigurationPersistence.js';
import { BuildExportConfigurationModel, BuildItemState, checklistSurfaceNodes, IBuildSurfaceNode, isBuildExportApplicationCodeFile } from '../../common/buildExportConfiguration.js';
import { IBuildAuthoringData } from '../../common/buildValidation.js';
import { BUILTIN_DEPLOY_TEMPLATE_ID, createDeployTemplateRegistry, DeployHost } from '../../common/deployProjection.js';
import { createFunctionBindingEntry } from '../../common/functionBinding.js';
import { createFunctionPrimitiveExecutorCatalog, linearDefinition, toFunctionRegistryEntryInput } from '../../common/functionPrimitive.js';
import { createFunctionRegistryEntry } from '../../common/functionRegistry.js';
import { POSTGRESQL_SEED_FILE } from '../../common/postgresqlProjection.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { createTableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';
import { BottomPanelSeverity, WorkbenchViewsModel } from '../../common/workbenchViews.js';

const PLAYER = '00000000-0000-4000-8000-0000000000a1';
const ENEMY = '00000000-0000-4000-8000-0000000000a2';
const ITEM = '00000000-0000-4000-8000-0000000000a3';
const FATIGUE = '00000000-0000-4000-8000-0000000000c1';
const POWER = '00000000-0000-4000-8000-0000000000c2';
const ROW1 = '00000000-0000-4000-8000-0000000000b1';
const ROW2 = '00000000-0000-4000-8000-0000000000b2';
const ASSET = '00000000-0000-4000-8000-0000000000e9';
const FN = '00000000-0000-4000-8000-0000000000f1';
const BIND = '00000000-0000-4000-8000-0000000000d1';
const NOW = '2026-12-09T00:00:00.000Z';

function inventory(overrides: Partial<Record<BuildConfigurationItemKind, readonly string[]>> = {}): IBuildConfigurationInventory {
	return {
		[BuildConfigurationItemKind.RawDataTable]: [PLAYER, ENEMY],
		[BuildConfigurationItemKind.Asset]: [ASSET],
		[BuildConfigurationItemKind.Function]: ['functions/linear.ts'],
		[BuildConfigurationItemKind.Script]: ['scripts/seed.ts'],
		[BuildConfigurationItemKind.Config]: ['config/app.json'],
		...overrides,
	};
}

/** Two tables with one Row each; the Function Binding addresses PLAYER / ROW1 only. */
function authoring(extra: { tables?: boolean } = {}): IBuildAuthoringData {
	const now = () => new Date(NOW);
	const player = createTableRegistryEntry({ uuid: PLAYER, index: 0, schema: LogicalNamespace.Items, name: 'player', columns: [{ uuid: FATIGUE, index: 0, name: 'fatigue', kind: TableColumnKind.Double, not_null: false, writable: true, searchable: true }], created_at: NOW });
	const enemy = createTableRegistryEntry({ uuid: ENEMY, index: 1, schema: LogicalNamespace.Items, name: 'enemy', columns: [{ uuid: POWER, index: 0, name: 'power', kind: TableColumnKind.Double, not_null: false, writable: true, searchable: true }], created_at: NOW });
	const item = createTableRegistryEntry({ uuid: ITEM, index: 2, schema: LogicalNamespace.Items, name: 'item', columns: [], created_at: NOW });
	const address = { table_uuid: PLAYER, row_uuid: ROW1, column_uuid: FATIGUE };
	return {
		enums: [],
		tables: extra.tables ? [player, enemy, item] : [player, enemy],
		relations: [],
		functions: [createFunctionRegistryEntry({ uuid: FN, ...toFunctionRegistryEntryInput(linearDefinition, 0) }, undefined, now)],
		bindings: [createFunctionBindingEntry({
			uuid: BIND, index: 0, function: { uuid: FN }, constructor: {}, execution: { kind: 'tick' },
			inputs: { x: { source: 'state', address } }, target: { address, merge: { kind: 'overwrite' } },
		}, undefined, now)],
		dependencies: [],
		renderers: [],
		rendererBindings: [],
		assets: [],
		rawData: [
			{ table_uuid: PLAYER, rows: [{ uuid: ROW1, values: { [FATIGUE]: 1 } }] },
			{ table_uuid: ENEMY, rows: [{ uuid: ROW2, values: { [POWER]: 7 } }] },
		],
		workingDirectoryPaths: ['functions/linear.ts'],
		executorCatalog: createFunctionPrimitiveExecutorCatalog(),
		resolveExecutorProgram: executor => executor === 'Linear' ? 'functions/linear.ts' : undefined,
	};
}

/** In-memory `build.configuration.json`: records every write; `fail` makes the next write throw. */
class FakeFile implements IBuildConfigurationFileAccess {
	readonly path = BUILD_CONFIGURATION_FILE;
	content: string | undefined;
	readonly writes: string[] = [];
	fail = false;
	constructor(content?: string) { this.content = content; }
	async read(): Promise<string | undefined> { return this.content; }
	async write(content: string): Promise<void> {
		if (this.fail) {
			throw new Error('disk full');
		}
		this.content = content;
		this.writes.push(content);
	}
}

interface ILogEntry { readonly text: string; readonly severity: BottomPanelSeverity }

interface IWrittenConfiguration {
	readonly seed_data: { readonly raw_data: { readonly tables: readonly string[]; readonly excluded_tables: readonly string[] } };
	readonly include: Readonly<Record<string, readonly string[]>>;
	readonly exclude: Readonly<Record<string, readonly string[]>>;
	readonly default_items: readonly { readonly kind: string; readonly ref: string }[];
	readonly deploy?: { readonly template_id: string; readonly host: string };
}

function parsed(file: FakeFile): IWrittenConfiguration {
	return JSON.parse(file.content!).build_configuration;
}

suite('Primitive App Editor - Build Configuration persistence', () => {
	const disposables = ensureNoDisposablesAreLeakedInTestSuite();

	function store(file: FakeFile | undefined, log: ILogEntry[] = []): BuildConfigurationStore {
		const result = disposables.add(new BuildConfigurationStore((text, severity) => log.push({ text, severity })));
		result.reset(file);
		return result;
	}

	test('serialization is deterministic: fixed key order, sorted arrays, same selection -> same bytes, round trip', () => {
		const a = initialBuildConfiguration(inventory());
		const b = initialBuildConfiguration(inventory({ [BuildConfigurationItemKind.RawDataTable]: [ENEMY, PLAYER, PLAYER.toUpperCase().toLowerCase()] }));
		assert.strictEqual(serializeBuildConfiguration(a), serializeBuildConfiguration(b));
		const text = serializeBuildConfiguration(a);
		assert.ok(text.endsWith('\n'));
		const document = JSON.parse(text);
		assert.deepStrictEqual(Object.keys(document), ['build_configuration']);
		assert.deepStrictEqual(Object.keys(document.build_configuration), ['build_target', 'runtime_storage_target', 'seed_data', 'include', 'exclude', 'output_path', 'default_items']);
		assert.deepStrictEqual(Object.keys(document.build_configuration.seed_data.raw_data), ['tables', 'excluded_tables', 'exclude_rows']);
		assert.deepStrictEqual(document.build_configuration.seed_data.raw_data.tables, [PLAYER, ENEMY].sort());
		assert.strictEqual(serializeBuildConfiguration(parseBuildConfiguration(text)), text);
	});

	test('the initial Build Configuration includes everything, Seed Data on, default output, no Deploy and no default items', () => {
		const value = initialBuildConfiguration(inventory());
		assert.strictEqual(value.seed_include, true);
		assert.strictEqual(value.output_path, DEFAULT_BUILD_OUTPUT_PATH);
		assert.strictEqual(value.deploy, undefined);
		assert.deepStrictEqual(value.default_items, []);
		assert.deepStrictEqual(value.exclude_rows, []);
		for (const kind of Object.keys(value.items) as BuildConfigurationItemKind[]) {
			assert.ok([...value.items[kind].values()].every(included => included), `${kind} all Included`);
		}
	});

	test('unsaved: an Authoring Data change recomputes without writing; a new Raw Data table is Included with no default item', async () => {
		const file = new FakeFile();
		const s = store(file);
		await s.sync(inventory());
		assert.strictEqual(s.state, BuildConfigurationState.Unsaved);
		await s.sync(inventory({ [BuildConfigurationItemKind.RawDataTable]: [PLAYER, ENEMY, ITEM] }));
		assert.strictEqual(s.state, BuildConfigurationState.Unsaved);
		assert.strictEqual(s.value.items[BuildConfigurationItemKind.RawDataTable].get(ITEM), true);
		assert.deepStrictEqual(s.value.default_items, []);
		assert.strictEqual(file.writes.length, 0, 'no file write (no Reconcile write) while unsaved');
		assert.strictEqual(file.content, undefined);
	});

	test('the first user change writes the whole configuration: every item as include or exclude, default_items empty', async () => {
		const file = new FakeFile();
		const s = store(file);
		await s.sync(inventory());
		assert.strictEqual(await s.change({ kind: 'item', item: BuildConfigurationItemKind.Function, ref: 'functions/linear.ts', included: false }), true);
		assert.strictEqual(s.state, BuildConfigurationState.Saved);
		assert.strictEqual(file.writes.length, 1);
		const bc = parsed(file);
		assert.deepStrictEqual(bc.seed_data.raw_data.tables, [PLAYER, ENEMY].sort());
		assert.deepStrictEqual(bc.seed_data.raw_data.excluded_tables, []);
		assert.deepStrictEqual(bc.include, { assets: [ASSET], functions: [], scripts: ['scripts/seed.ts'], config: ['config/app.json'] });
		assert.deepStrictEqual(bc.exclude, { assets: [], functions: ['functions/linear.ts'], scripts: [], config: [] });
		assert.deepStrictEqual(bc.default_items, []);
	});

	test('saved: Reconcile keeps recorded items, defaults new ones per kind into default_items and removes vanished ones with a Build Log entry', async () => {
		const file = new FakeFile();
		const log: ILogEntry[] = [];
		const s = store(file, log);
		await s.sync(inventory());
		await s.change({ kind: 'item', item: BuildConfigurationItemKind.RawDataTable, ref: ENEMY, included: false });
		await s.sync(inventory({
			[BuildConfigurationItemKind.RawDataTable]: [PLAYER, ENEMY, ITEM],
			[BuildConfigurationItemKind.Asset]: [],
			[BuildConfigurationItemKind.Function]: ['functions/linear.ts', 'functions/new.ts'],
			[BuildConfigurationItemKind.Script]: ['scripts/seed.ts', 'scripts/new.ts'],
			[BuildConfigurationItemKind.Config]: ['config/app.json', 'config/new.json'],
		}));
		const items = s.value.items;
		assert.strictEqual(items[BuildConfigurationItemKind.RawDataTable].get(ENEMY), false, 'explicit exclusion kept');
		assert.strictEqual(items[BuildConfigurationItemKind.RawDataTable].get(PLAYER), true);
		assert.strictEqual(items[BuildConfigurationItemKind.RawDataTable].get(ITEM), false, 'new Raw Data table Excluded (C-1)');
		assert.strictEqual(items[BuildConfigurationItemKind.Function].get('functions/new.ts'), true);
		assert.strictEqual(items[BuildConfigurationItemKind.Script].get('scripts/new.ts'), true);
		assert.strictEqual(items[BuildConfigurationItemKind.Config].get('config/new.json'), true);
		assert.strictEqual(items[BuildConfigurationItemKind.Asset].has(ASSET), false, 'vanished Asset removed');
		assert.deepStrictEqual(parsed(file).default_items, [
			{ kind: 'config', ref: 'config/new.json' },
			{ kind: 'function', ref: 'functions/new.ts' },
			{ kind: 'raw_data_table', ref: ITEM },
			{ kind: 'script', ref: 'scripts/new.ts' },
		]);
		assert.ok(!JSON.stringify(parsed(file)).includes(ASSET));
		assert.ok(log.some(entry => entry.text.includes(ASSET) && entry.severity === BottomPanelSeverity.Info));
		const newAsset = '00000000-0000-4000-8000-0000000000ea';
		await s.sync(inventory({ [BuildConfigurationItemKind.RawDataTable]: [PLAYER, ENEMY, ITEM], [BuildConfigurationItemKind.Asset]: [newAsset], [BuildConfigurationItemKind.Function]: ['functions/linear.ts', 'functions/new.ts'], [BuildConfigurationItemKind.Script]: ['scripts/seed.ts', 'scripts/new.ts'], [BuildConfigurationItemKind.Config]: ['config/app.json', 'config/new.json'] }));
		assert.strictEqual(s.value.items[BuildConfigurationItemKind.Asset].get(newAsset), true, 'new Asset Included');
		assert.ok(s.isDefault(BuildConfigurationItemKind.Asset, newAsset));
	});

	test('a Reconcile without content change writes nothing', async () => {
		const file = new FakeFile();
		const s = store(file);
		await s.sync(inventory());
		await s.change({ kind: 'seed', include: false });
		const writes = file.writes.length;
		await s.sync(inventory());
		await s.sync(inventory());
		assert.strictEqual(file.writes.length, writes);
	});

	test('default_items persist across reload / reopen / Reconcile and leave on a user change (even back to the default), on vanishing and on file deletion', async () => {
		const file = new FakeFile();
		const s = store(file);
		await s.sync(inventory());
		await s.change({ kind: 'seed', include: true });
		const grown = inventory({ [BuildConfigurationItemKind.RawDataTable]: [PLAYER, ENEMY, ITEM], [BuildConfigurationItemKind.Function]: ['functions/linear.ts', 'functions/new.ts'] });
		await s.sync(grown);
		assert.ok(s.isDefault(BuildConfigurationItemKind.RawDataTable, ITEM));
		// Reload (external change notification with another content) and Reconcile keep it.
		file.content = file.content!.replace('"output_path": "build/output"', '"output_path": "build/app"');
		await s.fileChanged();
		await s.sync(grown);
		assert.strictEqual(s.value.output_path, 'build/app');
		assert.ok(s.isDefault(BuildConfigurationItemKind.RawDataTable, ITEM));
		// Reopen (Project switch and back): restored from the file.
		const reopened = store(file);
		await reopened.sync(grown);
		assert.ok(reopened.isDefault(BuildConfigurationItemKind.RawDataTable, ITEM));
		assert.ok(reopened.isDefault(BuildConfigurationItemKind.Function, 'functions/new.ts'));
		// A user change makes it explicit, even when set back to the default value (Excluded).
		await reopened.change({ kind: 'item', item: BuildConfigurationItemKind.RawDataTable, ref: ITEM, included: true });
		await reopened.change({ kind: 'item', item: BuildConfigurationItemKind.RawDataTable, ref: ITEM, included: false });
		assert.ok(!reopened.isDefault(BuildConfigurationItemKind.RawDataTable, ITEM));
		assert.strictEqual(reopened.value.items[BuildConfigurationItemKind.RawDataTable].get(ITEM), false);
		// Vanishing removes it.
		await reopened.sync(inventory({ [BuildConfigurationItemKind.RawDataTable]: [PLAYER, ENEMY, ITEM] }));
		assert.ok(!reopened.isDefault(BuildConfigurationItemKind.Function, 'functions/new.ts'));
		assert.deepStrictEqual(parsed(file).default_items, []);
		// File deletion returns to unsaved: no default item.
		await reopened.sync(grown);
		assert.ok(reopened.value.default_items.length > 0);
		file.content = undefined;
		await reopened.fileChanged();
		assert.strictEqual(reopened.state, BuildConfigurationState.Unsaved);
		assert.deepStrictEqual(reopened.value.default_items, []);
		assert.strictEqual(reopened.value.items[BuildConfigurationItemKind.RawDataTable].get(ITEM), true, 'initial configuration again');
	});

	test('a change notification of the Service\'s own write with identical content is a no-op', async () => {
		const file = new FakeFile();
		const s = store(file);
		await s.sync(inventory());
		await s.change({ kind: 'item', item: BuildConfigurationItemKind.Asset, ref: ASSET, included: false });
		let events = 0;
		disposables.add(s.onDidChange(() => events++));
		const writes = file.writes.length;
		await s.fileChanged();
		assert.strictEqual(events, 0);
		assert.strictEqual(file.writes.length, writes);
	});

	test('default_items schema violations reject the file', () => {
		const valid = JSON.parse(serializeBuildConfiguration(initialBuildConfiguration(inventory())));
		const reject = (defaults: unknown, pattern: RegExp) => {
			const document = structuredClone(valid);
			document.build_configuration.default_items = defaults;
			let rejection: unknown;
			try {
				parseBuildConfiguration(JSON.stringify(document));
			} catch (error) {
				rejection = error;
			}
			assert.ok(rejection instanceof BuildConfigurationFileError, `rejects ${JSON.stringify(defaults)}`);
			assert.match(rejection.message, pattern);
			assert.strictEqual(rejection.file, BUILD_CONFIGURATION_FILE);
		};
		reject([{ kind: 'raw_data_table', ref: ITEM }], /default_items\[0\]\.ref: .* is not recorded/);
		reject([{ kind: 'function', ref: PLAYER }], /default_items\[0\]\.ref: .* is not recorded as a function/);
		reject([{ kind: 'asset', ref: ASSET }, { kind: 'asset', ref: ASSET }], /default_items\[1\]: .* more than once/);
		reject([{ kind: 'row', ref: ROW1 }], /default_items\[0\]\.kind: must be one of/);
		reject([{ kind: 'asset', ref: ASSET, extra: 1 }], /default_items\[0\]\.extra: unknown key/);
		reject('x', /default_items: must be a list/);
	});

	test('an invalid file is a Build Configuration Validate reject: never overwritten, no Reconcile / first write, Controls disabled; a fix reloads it', async () => {
		for (const [text, pattern] of [
			['{ not json', /invalid JSON/],
			['{"build_configuration": {}, "x": 1}', /^build\.configuration\.json: x: unknown key/],
			[serializeBuildConfiguration(initialBuildConfiguration(inventory())).replace('"include": true', '"include": "yes"'), /seed_data\.include: must be bool/],
			[serializeBuildConfiguration(initialBuildConfiguration(inventory())).replace('"output_path"', '"unknown": 1, "output_path"'), /build_configuration\.unknown: unknown key/],
		] as const) {
			const file = new FakeFile(text);
			const log: ILogEntry[] = [];
			const s = store(file, log);
			await s.sync(inventory({ [BuildConfigurationItemKind.RawDataTable]: [PLAYER, ENEMY, ITEM] }));
			assert.strictEqual(s.state, BuildConfigurationState.Invalid);
			assert.match(s.error!.message, pattern);
			assert.ok(log.some(entry => entry.severity === BottomPanelSeverity.Error && entry.text.includes(BUILD_CONFIGURATION_FILE)));
			assert.strictEqual(await s.change({ kind: 'seed', include: false }), false);
			await s.sync(inventory());
			assert.strictEqual(file.writes.length, 0);
			assert.strictEqual(file.content, text, 'never overwritten');
			const model = new BuildExportConfigurationModel(authoring(), createDeployTemplateRegistry([]), undefined, undefined, s);
			assert.strictEqual(model.readOnly, true);
			const preview = model.preview();
			assert.strictEqual(preview.valid, false);
			assert.strictEqual(preview.report.stage, 'Build Configuration Validate');
			const toggles = flatten(checklistSurfaceNodes(model.checklistSections()[0], model.readOnly)).filter(node => node.action?.kind === 'toggle');
			assert.ok(toggles.length > 0 && toggles.every(node => node.attrs?.disabled === true));
			// The user fixes the file: the external change reloads and Reconciles it.
			file.content = serializeBuildConfiguration(initialBuildConfiguration(inventory()));
			await s.fileChanged();
			assert.strictEqual(s.state, BuildConfigurationState.Saved);
			assert.strictEqual(s.error, undefined);
		}
	});

	test('a write failure keeps the previous state (unsaved stays unsaved) and reports to the Build Log', async () => {
		const file = new FakeFile();
		file.fail = true;
		const log: ILogEntry[] = [];
		const s = store(file, log);
		await s.sync(inventory());
		assert.strictEqual(await s.change({ kind: 'item', item: BuildConfigurationItemKind.RawDataTable, ref: PLAYER, included: false }), false);
		assert.strictEqual(s.state, BuildConfigurationState.Unsaved);
		assert.strictEqual(s.value.items[BuildConfigurationItemKind.RawDataTable].get(PLAYER), true);
		assert.ok(log.some(entry => entry.severity === BottomPanelSeverity.Error && entry.text.includes('disk full')));
	});

	test('Project switch / Close drop the held configuration; a re-Ready of the same Project keeps it', async () => {
		const views = new WorkbenchViewsModel();
		const a = new FakeFile();
		const b = new FakeFile();
		const s = store(undefined);
		assert.strictEqual(s.applyProjectState(views, true, 'file:///a', a), true);
		await s.sync(inventory());
		await s.change({ kind: 'deploy', deploy: { template_id: BUILTIN_DEPLOY_TEMPLATE_ID, host: DeployHost.MacOs } });
		assert.strictEqual(s.applyProjectState(views, true, 'file:///a', a), false, 're-Ready keeps');
		assert.strictEqual(s.deploySelection.templateId, BUILTIN_DEPLOY_TEMPLATE_ID);
		assert.strictEqual(s.applyProjectState(views, true, 'file:///b', b), true, 'switch resets');
		assert.strictEqual(s.state, BuildConfigurationState.Unloaded);
		assert.strictEqual(s.deploySelection.templateId, undefined);
		assert.strictEqual(s.applyProjectState(views, false, undefined, undefined), true, 'Close resets');
		assert.strictEqual(await s.change({ kind: 'seed', include: false }), false, 'no Project, no write');
		assert.ok(a.content !== undefined, 'the file stays');
	});

	test('the Deploy Selection is restored from the file on Project Open; no file or no deploy key is unselected', async () => {
		const file = new FakeFile();
		const first = store(file);
		await first.sync(inventory());
		await first.change({ kind: 'deploy', deploy: { template_id: BUILTIN_DEPLOY_TEMPLATE_ID, host: DeployHost.WindowsWsl2 } }, DeployHost.WindowsWsl2);
		assert.deepStrictEqual(parsed(file).deploy, { template_id: BUILTIN_DEPLOY_TEMPLATE_ID, host: 'windows_wsl2' });
		const reopened = store(file);
		await reopened.sync(inventory());
		assert.deepStrictEqual(reopened.deploySelection, { templateId: BUILTIN_DEPLOY_TEMPLATE_ID, host: DeployHost.WindowsWsl2 });
		assert.ok(reopened.isReferenced(BUILTIN_DEPLOY_TEMPLATE_ID));
		const none = store(new FakeFile());
		await none.sync(inventory());
		assert.strictEqual(none.deploySelection.templateId, undefined);
		const withoutDeploy = store(new FakeFile(serializeBuildConfiguration(initialBuildConfiguration(inventory()))));
		await withoutDeploy.sync(inventory());
		assert.strictEqual(withoutDeploy.state, BuildConfigurationState.Saved);
		assert.strictEqual(withoutDeploy.deploySelection.templateId, undefined);
		// A host change without a Template is held in memory only (nothing to persist while unselected).
		await none.change({ kind: 'deploy', deploy: undefined }, DeployHost.MacOs);
		assert.strictEqual(none.host, DeployHost.MacOs);
		assert.strictEqual(none.state, BuildConfigurationState.Unsaved);
	});
});

function flatten(nodes: readonly IBuildSurfaceNode[]): IBuildSurfaceNode[] {
	return nodes.flatMap(node => [node, ...flatten(node.children ?? [])]);
}

suite('Primitive App Editor - Build Configuration persistence (integration with the Build / Export Surface)', () => {
	const disposables = ensureNoDisposablesAreLeakedInTestSuite();

	function store(file: FakeFile): BuildConfigurationStore {
		const result = disposables.add(new BuildConfigurationStore());
		result.reset(file);
		return result;
	}

	test('a Working Directory change and a Surface re-render keep an explicit table exclusion; Export has no Row of it in the seed file', async () => {
		const file = new FakeFile();
		const s = store(file);
		let data = authoring();
		await s.sync(buildConfigurationInventory(data));
		const surface = new BuildExportConfigurationModel(data, createDeployTemplateRegistry([]), undefined, undefined, s);
		await surface.setSeedTable(ENEMY, false);
		await surface.selectTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
		// Working Directory change (a new Program) and Authoring Data change (a new table), then the Surface re-renders.
		data = { ...authoring({ tables: true }), workingDirectoryPaths: ['functions/linear.ts', 'functions/extra.ts'] };
		await s.sync(buildConfigurationInventory(data));
		const rerendered = new BuildExportConfigurationModel(data, createDeployTemplateRegistry([]), undefined, undefined, s);
		const tables = rerendered.seed().tables;
		assert.deepStrictEqual(tables.map(table => [table.id, table.state, table.default === true]), [
			[PLAYER, BuildItemState.Included, false],
			[ENEMY, BuildItemState.Excluded, false],
			[ITEM, BuildItemState.Excluded, true],
		]);
		assert.deepStrictEqual(rerendered.functionItems().map(item => [item.id, item.state, item.default === true]), [['functions/extra.ts', BuildItemState.Included, true], ['functions/linear.ts', BuildItemState.Included, false]]);
		// The default-valued items carry data-pae-default on their state Marker; no other item does.
		const nodes = flatten(rerendered.checklistSections().flatMap(section => checklistSurfaceNodes(section)));
		const defaults = nodes.filter(node => node.attrs?.['data-pae-default'] === 'true');
		assert.deepStrictEqual(defaults.map(node => [node.attrs!['data-pae-marker'], node.attrs!['data-pae-item']]), [['build.export.raw-data.state', ITEM], ['build.export.functions.state', 'functions/extra.ts']]);
		assert.ok(defaults.every(node => String(node.attrs!.title).length > 0));
		// Export: the seed file has the included table only.
		const preview = rerendered.preview();
		assert.strictEqual(preview.valid, true, preview.report.diagnostics.join('\n'));
		const seed = preview.plan.find(planned => planned.path.endsWith(POSTGRESQL_SEED_FILE));
		assert.ok(seed && !isBuildExportApplicationCodeFile(seed));
		assert.match(seed.content, /INSERT INTO [^\n]*"player"/);
		assert.ok(!/INSERT INTO [^\n]*"enemy"/.test(seed.content), 'no Row of the excluded table');
		assert.ok(!seed.content.includes(ROW2));
	});

	test('reopening the Project restores the selection from build.configuration.json', async () => {
		const file = new FakeFile();
		const first = store(file);
		await first.sync(buildConfigurationInventory(authoring()));
		const surface = new BuildExportConfigurationModel(authoring(), createDeployTemplateRegistry([]), undefined, undefined, first);
		await surface.setSeedTable(ENEMY, false);
		await surface.setRowExcluded(ROW1, true);
		surface.outputPath = 'build/app';
		await first.change({ kind: 'output-path', path: 'build/app' });
		const reopened = store(file);
		await reopened.sync(buildConfigurationInventory(authoring()));
		const restored = new BuildExportConfigurationModel(authoring(), createDeployTemplateRegistry([]), undefined, undefined, reopened);
		assert.deepStrictEqual(restored.configuration(), surface.configuration());
		assert.strictEqual(restored.seed().tables.find(table => table.id === ENEMY)!.state, BuildItemState.Excluded);
		assert.strictEqual(restored.outputPath, 'build/app');
	});

	test('contract: Build Configuration writes only build.configuration.json and never the Registry / Raw Data / Binding', async () => {
		const data = authoring({ tables: true });
		const snapshot = structuredClone({ tables: data.tables, rawData: data.rawData, bindings: data.bindings, functions: data.functions });
		const file = new FakeFile();
		const s = store(file);
		await s.sync(buildConfigurationInventory(data));
		const surface = new BuildExportConfigurationModel(data, createDeployTemplateRegistry([]), undefined, undefined, s);
		await surface.setSeedTable(ITEM, false);
		await surface.setRowExcluded(ROW2, true);
		await s.sync(buildConfigurationInventory({ ...data, tables: data.tables.slice(0, 2) }));
		assert.deepStrictEqual({ tables: data.tables, rawData: data.rawData, bindings: data.bindings, functions: data.functions }, snapshot);
		assert.ok(file.writes.length > 0);
		// The only write capability the Build Configuration has is its file (no database / Registry Service is reachable).
		assert.deepStrictEqual(Object.keys(file).sort(), ['content', 'fail', 'path', 'writes']);
	});
});
