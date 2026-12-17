/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Activity Bar, Side Bar, Editor Tabs and Bottom Panel (workbench.views)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (39. Structure / Editor Tabs / Side Bar / Bottom Panel)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { AssetKind, createAsset } from '../../common/assetRegistry.js';
import { DataEditorTarget } from '../../common/dataEditor.js';
import { debugViewerTabUuid } from '../../common/debugViewer.js';
import { buildExportTabUuid, createDeployTemplateInspectorView } from '../../common/buildExportConfiguration.js';
import { BUILTIN_DEPLOY_TEMPLATE_ID, createDeployTemplateRegistry, DeployTemplateOrigin } from '../../common/deployProjection.js';
import { deployTemplateTabUuid, NEW_DEPLOY_TEMPLATE_TAB } from '../../common/deployTemplateService.js';
import { createEnumRegistryEntry } from '../../common/enumRegistry.js';
import { GitHubActionsTemplateOrigin } from '../../common/githubActionsTemplate.js';
import { GITHUB_ACTIONS_SCAFFOLD_TAB, gitHubActionsTemplateTabUuid, NEW_GITHUB_ACTIONS_TEMPLATE_TAB } from '../../common/githubActionsTemplateUi.js';
import { createFunctionBindingEntry } from '../../common/functionBinding.js';
import { functionGraphTabUuid } from '../../common/functionGraph.js';
import { createFunctionRegistryEntry } from '../../common/functionRegistry.js';
import { IRegistrySnapshot } from '../../common/projectOpenSession.js';
import { createRendererRegistryEntry } from '../../common/rendererRegistry.js';
import { RegistryDefinitionKind } from '../../common/registryEditor.js';
import { createRelationRegistryEntry } from '../../common/relationRegistry.js';
import { createTableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import {
	activityBarContainerId, ActivityBarItem, activityBarItems, activityBarViewId, bottomPanelViews, BottomPanelOutput, BottomPanelSeverity,
	BottomPanelView, createSideBarTree, DeployTemplateAction, editorTabKindOf, editorTabKinds, EditorTabKind, GenerationGuard, InspectorRevealer, ISideBarContext, ISideBarNode,
	editorTabOpenTitle, findEditorTabLabel, IRetitlableEditorTab, resolveEditorTabLabel, retitleEditorTabs, subscribeInspectorRevealTriggers, WorkbenchViewsModel,
} from '../../common/workbenchViews.js';

const ENEMY = '00000000-0000-4000-8000-0000000000a1';
const PLAYER = '00000000-0000-4000-8000-0000000000a2';
const HP = '00000000-0000-4000-8000-0000000000c1';
const NAME = '00000000-0000-4000-8000-0000000000c2';
const FN = '00000000-0000-4000-8000-0000000000f1';
const SPRITE = '00000000-0000-4000-8000-0000000000b1';
const ELEMENT = '00000000-0000-4000-8000-0000000000e1';
const BINDING = '00000000-0000-4000-8000-0000000000d1';
const ROW = '00000000-0000-4000-8000-0000000000b2';
const IMG = '00000000-0000-4000-8000-0000000000a9';
const now = () => new Date('2026-10-15T00:00:00Z');
const col = (uuid: string, index: number, name: string, kind: TableColumnKind) => ({ uuid, index, name, kind, not_null: false, writable: true, searchable: true });

function context(ready = true): ISideBarContext {
	const registry: IRegistrySnapshot = {
		tables: [
			createTableRegistryEntry({ uuid: PLAYER, index: 1, schema: LogicalNamespace.Items, name: 'player', columns: [col(NAME, 0, 'name', TableColumnKind.Text)] }, undefined, now),
			createTableRegistryEntry({ uuid: ENEMY, index: 0, schema: LogicalNamespace.Items, name: 'enemy', label: 'Enemy', columns: [col(HP, 1, 'hp', TableColumnKind.Int), col(NAME, 0, 'name', TableColumnKind.Text)] }, undefined, now),
		],
		enums: [createEnumRegistryEntry({ uuid: ELEMENT, index: 0, name: 'element', values: [{ value: 'fire' }] }, undefined, now)],
		relations: [],
		functions: [createFunctionRegistryEntry({ uuid: FN, index: 0, name: 'damage', label: 'Damage', executor: 'math.damage', input: [], constructor: [], parameters: [], output: { kind: 'int' } }, undefined, now)],
		renderers: [createRendererRegistryEntry({ uuid: SPRITE, index: 0, name: 'sprite', label: 'Sprite', executor: 'renderer.sprite' }, undefined, now)],
		rendererBindings: [],
	};
	const binding = createFunctionBindingEntry({
		uuid: BINDING, index: 0, function: { uuid: FN }, constructor: {}, execution: { kind: 'tick' },
		target: { address: { table_uuid: ENEMY, row_uuid: ROW, column_uuid: HP }, merge: { kind: 'overlay' } },
	}, undefined, now);
	return {
		registry: ready ? registry : undefined,
		functionBindings: ready ? [binding] : [],
		assets: ready ? [createAsset({ uuid: IMG, index: 0, name: 'hero', kind: AssetKind.Image, source: 'assets/image/hero.png' }), createAsset({ index: 1, name: 'bgm', kind: AssetKind.Audio, source: 'assets/audio/bgm.ogg' })] : [],
		programs: ready ? [{ path: 'player.cs', resource: URI.file('/p/functions/player.cs') }, { path: 'ai/enemy.cs', resource: URI.file('/p/functions/ai/enemy.cs') }] : [],
		scripts: ready ? [{ path: 'build.sh', resource: URI.file('/p/scripts/build.sh') }] : [],
		rootName: 'game',
	};
}

function flatten(nodes: readonly ISideBarNode[]): ISideBarNode[] {
	return nodes.flatMap(entry => [entry, ...flatten(entry.children)]);
}

suite('Primitive App Editor - workbench views', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('Activity Bar, Editor Tabs and Bottom Panel match the specification structure', () => {
		assert.deepStrictEqual([...activityBarItems], ['explorer', 'registry', 'data', 'assets', 'functions', 'renderer', 'debug', 'build']);
		assert.deepStrictEqual([...editorTabKinds], ['code_editor', 'registry_editor', 'data_editor', 'function_graph', 'renderer_editor', 'asset_editor', 'debug_viewer', 'build_export', 'deploy_template_editor', 'github_actions_template_editor', 'github_actions_scaffold']);
		assert.deepStrictEqual([...bottomPanelViews], ['console', 'build_log', 'runtime_state', 'event_log', 'function_output', 'diagnostics']);
		const ids = activityBarItems.flatMap(item => [activityBarContainerId(item), activityBarViewId(item)]);
		assert.strictEqual(new Set(ids).size, ids.length, 'container / view ids are unique and locale independent');
	});

	test('every Editor Area Target maps to one Editor Tab and Code Editor / Debug Viewer stay separate tabs', () => {
		assert.strictEqual(editorTabKindOf(DataEditorTarget.DataGrid), EditorTabKind.DataEditor);
		assert.strictEqual(editorTabKindOf(DataEditorTarget.PhysicalTable), EditorTabKind.DataEditor);
		assert.strictEqual(editorTabKindOf(DataEditorTarget.RelationGraph), EditorTabKind.RegistryEditor);
		assert.strictEqual(editorTabKindOf(DataEditorTarget.RegistryEditor), EditorTabKind.RegistryEditor);
		assert.strictEqual(editorTabKindOf(DataEditorTarget.FunctionGraph), EditorTabKind.FunctionGraph);
		assert.strictEqual(editorTabKindOf(DataEditorTarget.RendererEditor), EditorTabKind.RendererEditor);
		assert.strictEqual(editorTabKindOf(DataEditorTarget.AssetEditor), EditorTabKind.AssetEditor);
		assert.strictEqual(editorTabKindOf(DataEditorTarget.DebugViewer), EditorTabKind.DebugViewer);
		assert.notStrictEqual(EditorTabKind.CodeEditor, EditorTabKind.DebugViewer);
		assert.ok(![DataEditorTarget.DataGrid, DataEditorTarget.PhysicalTable, DataEditorTarget.RelationGraph, DataEditorTarget.RegistryEditor, DataEditorTarget.FunctionGraph, DataEditorTarget.RendererEditor, DataEditorTarget.AssetEditor, DataEditorTarget.DebugViewer].some(target => editorTabKindOf(target) === EditorTabKind.CodeEditor), 'the Code Editor is the Workbench text editor of a file');
	});

	test('without a Ready Project every Side Bar tree is empty', () => {
		for (const item of activityBarItems) {
			assert.deepStrictEqual(createSideBarTree(item, context(false)), []);
		}
	});

	test('Explorer lists the Working Directory Programs which open the Code Editor on the file', () => {
		const tree = createSideBarTree(ActivityBarItem.Explorer, context());
		assert.strictEqual(tree[0].label, 'game');
		const files = flatten(tree).filter(entry => entry.open?.kind === 'file');
		assert.deepStrictEqual(files.map(entry => [entry.label, entry.open]), [['enemy.cs', { kind: 'file', path: 'functions/ai/enemy.cs' }], ['player.cs', { kind: 'file', path: 'functions/player.cs' }], ['build.sh', { kind: 'file', path: 'scripts/build.sh' }]]);
		assert.ok(files.every(entry => entry.selection === undefined && entry.uuid === undefined), 'a file is not a Registry Item');
	});

	test('Explorer shows functions/ and scripts/ under the Working Directory node with no create action (workbench.app-explorer-programs)', () => {
		const tree = createSideBarTree(ActivityBarItem.Explorer, context());
		assert.deepStrictEqual(tree[0].children.map(entry => [entry.id, entry.label]), [['explorer:functions', 'functions'], ['explorer:scripts', 'scripts']]);
		assert.deepStrictEqual(tree[0].children[1].children.map(entry => entry.label), ['build.sh']);
		assert.ok(flatten(tree).every(entry => entry.create === undefined && entry.deployTemplateActions === undefined), 'the App Explorer has no file creation action');
		const empty = createSideBarTree(ActivityBarItem.Explorer, { ...context(), programs: [], scripts: undefined });
		assert.deepStrictEqual(empty[0].children.map(entry => [entry.label, entry.children.length]), [['functions', 0], ['scripts', 0]]);
	});

	test('Registry lists Table / Column / Relation / Enum / Function / Renderer in Registry order with Item Identity', () => {
		const tree = createSideBarTree(ActivityBarItem.Registry, context());
		assert.deepStrictEqual(tree.map(entry => entry.label), ['Table', 'Column', 'Relation', 'Enum', 'Function', 'Renderer']);
		assert.deepStrictEqual(tree[0].children.map(entry => [entry.label, entry.uuid]), [['Enemy', ENEMY], ['player', PLAYER]]);
		const enemyColumns = tree[1].children[0].children;
		assert.deepStrictEqual(enemyColumns.map(entry => [entry.label, entry.description]), [['name', 'text'], ['hp', 'int']]);
		assert.ok(enemyColumns.every(entry => entry.selection?.uuid === ENEMY), 'a column selects its table (the Resolver has no column kind)');
		assert.ok(tree[0].children.every(entry => entry.open?.kind === 'tab' && entry.open.target === DataEditorTarget.RegistryEditor));
		assert.ok(flatten(tree).every(entry => !entry.label.match(/^[0-9a-f]{8}-/)), 'no label is a UUID');
	});

	test('Registry Groups carry the Context Action New for Table / Relation / Enum / Renderer, never for Column / Function (editor.registry-editor)', () => {
		const tree = createSideBarTree(ActivityBarItem.Registry, context());
		assert.deepStrictEqual(tree.map(entry => [entry.label, entry.create]), [
			['Table', RegistryDefinitionKind.Table], ['Column', undefined], ['Relation', RegistryDefinitionKind.Relation],
			['Enum', RegistryDefinitionKind.Enum], ['Function', undefined], ['Renderer', RegistryDefinitionKind.Renderer],
		]);
		assert.ok(flatten(tree).filter(entry => entry.uuid).every(entry => entry.create === undefined), 'only a group creates');
		// an empty group still offers New
		const empty = createSideBarTree(ActivityBarItem.Registry, { ...context(), registry: { ...context().registry!, tables: [], enums: [], renderers: [] } });
		assert.deepStrictEqual(empty.filter(entry => entry.create !== undefined).map(entry => [entry.label, entry.children.length]), [['Table', 0], ['Relation', 0], ['Enum', 0], ['Renderer', 0]]);

		// a Relation's joins are Registry structure: the Registry view opens its Registry Editor Tab
		// and shows the Relation's label (name fallback), never the main table name in its place (editor.relation-identity-ui)
		const relation = createRelationRegistryEntry({ uuid: BINDING.replace('d1', 'd9'), index: 0, name: 'relation_1', main_table: ENEMY, relations: [] }, undefined, now);
		const labelled = createRelationRegistryEntry({ uuid: BINDING.replace('d1', 'da'), index: 1, name: 'relation_2', label: 'Owner', main_table: ENEMY, relations: [] }, undefined, now);
		const withRelation = createSideBarTree(ActivityBarItem.Registry, { ...context(), registry: { ...context().registry!, relations: [relation, labelled] } });
		assert.deepStrictEqual(withRelation[2].children.map(entry => [entry.label, entry.uuid, entry.open]), [
			['relation_1', relation.uuid, { kind: 'tab', target: DataEditorTarget.RegistryEditor, uuid: relation.uuid }],
			['Owner', labelled.uuid, { kind: 'tab', target: DataEditorTarget.RegistryEditor, uuid: labelled.uuid }],
		]);
	});

	test('Data lists Physical Table and Raw Data which open the Data Editor', () => {
		const tree = createSideBarTree(ActivityBarItem.Data, context());
		assert.deepStrictEqual(tree.map(entry => entry.label), ['Physical Table', 'Raw Data']);
		assert.deepStrictEqual(tree[1].children.map(entry => entry.uuid), [ENEMY, PLAYER]);
		assert.ok(tree[1].children.every(entry => entry.open?.kind === 'tab' && editorTabKindOf(entry.open.target) === EditorTabKind.DataEditor));
	});

	test('Assets shows the Asset Tree and opens the Asset Editor', () => {
		const tree = createSideBarTree(ActivityBarItem.Assets, context());
		const assets = tree[0].children;
		assert.deepStrictEqual(assets.map(entry => entry.label), ['assets']);
		assert.deepStrictEqual(assets[0].children.map(entry => entry.label), ['audio', 'image']);
		const leaves = flatten(assets).filter(entry => entry.uuid);
		assert.deepStrictEqual(leaves.map(entry => [entry.label, entry.description]), [['bgm', 'audio'], ['hero', 'image']]);
		assert.strictEqual(leaves[1].uuid, IMG);
		assert.ok(leaves.every(entry => entry.open?.kind === 'tab' && entry.open.target === DataEditorTarget.AssetEditor));
	});

	test('Functions open the single Function Graph for Function Registry, Function Binding and Dependency Graph', () => {
		const tree = createSideBarTree(ActivityBarItem.Functions, context());
		assert.deepStrictEqual(tree.map(entry => entry.label), ['Function Registry', 'Function Binding', 'Input', 'Dependency Graph']);
		assert.deepStrictEqual(tree[1].children.map(entry => [entry.label, entry.uuid]), [['Damage', BINDING]]);
		for (const entry of [...tree[0].children, ...tree[1].children, tree[3]]) {
			assert.deepStrictEqual(entry.open, { kind: 'tab', target: DataEditorTarget.FunctionGraph, uuid: functionGraphTabUuid });
		}
		assert.strictEqual(tree[3].selection, undefined);
		assert.deepStrictEqual(tree[2].children, [], 'no binding references an input / event key');
	});

	test('Input Discovery lists the input / event keys the Function Bindings reference (read only)', () => {
		const base = context();
		const keyed = (uuid: string, index: number, inputs: Record<string, { source: string; key: string }>) => createFunctionBindingEntry({
			uuid, index, function: { uuid: FN }, constructor: {}, execution: { kind: 'input' }, inputs,
			target: { address: { table_uuid: ENEMY, row_uuid: ROW, column_uuid: HP }, merge: { kind: 'overlay' } },
		}, undefined, now);
		const second = '00000000-0000-4000-8000-0000000000d2';
		const third = '00000000-0000-4000-8000-0000000000d3';
		const tree = createSideBarTree(ActivityBarItem.Functions, {
			...base,
			functionBindings: [...base.functionBindings, keyed(second, 1, { x: { source: 'input', key: 'jump' } }), keyed(third, 2, { x: { source: 'input', key: 'jump' }, y: { source: 'event', key: 'save_requested' } })],
		});
		const input = tree[2];
		assert.strictEqual(input.selection, undefined, 'the Input group is not a Selection');
		assert.deepStrictEqual(input.children.map(entry => [entry.label, entry.description, entry.uuid, entry.selection, entry.open]), [
			['jump', 'input', undefined, undefined, undefined],
			['save_requested', 'event', undefined, undefined, undefined],
		], 'a key is no Item: it is neither selectable nor opened and has no Item Identity');
		// The referencing Function Bindings are the Items that author the key (Selection -> Inspector Binding component).
		assert.deepStrictEqual(input.children[0].children.map(entry => [entry.uuid, entry.selection]), [[second, { uuid: second }], [third, { uuid: third }]]);
		assert.deepStrictEqual(input.children[1].children.map(entry => entry.uuid), [third]);
		const ids = flatten(tree).map(entry => entry.id);
		assert.strictEqual(new Set(ids).size, ids.length, 'node ids are unique within the view');
	});

	test('Renderer, Debug and Build placements', () => {
		const renderer = createSideBarTree(ActivityBarItem.Renderer, context());
		assert.deepStrictEqual(renderer[0].children.map(entry => [entry.label, entry.open]), [['Sprite', { kind: 'tab', target: DataEditorTarget.RendererEditor, uuid: SPRITE }]]);
		assert.deepStrictEqual(createSideBarTree(ActivityBarItem.Debug, context())[0].open, { kind: 'tab', target: DataEditorTarget.DebugViewer, uuid: debugViewerTabUuid });
		const build = createSideBarTree(ActivityBarItem.Build, { ...context(), deployTemplates: [
			{ id: 'docker-compose-default', origin: DeployTemplateOrigin.Builtin, valid: true, label: 'Docker Compose (default)' },
			{ id: 'broken.yaml', origin: DeployTemplateOrigin.User, valid: false, label: 'broken.yaml', diagnostic: 'bad' },
		] });
		assert.deepStrictEqual(build[0].open, { kind: 'tab', target: DataEditorTarget.BuildExport, uuid: buildExportTabUuid });
		assert.deepStrictEqual(build[1].children.map(entry => [entry.label, entry.description, entry.open, entry.deployTemplateActions]), [
			['Docker Compose (default)', 'Built-in', { kind: 'tab', target: DataEditorTarget.DeployTemplateEditor, uuid: deployTemplateTabUuid(DeployTemplateOrigin.Builtin, 'docker-compose-default') }, [DeployTemplateAction.Duplicate]],
			['broken.yaml', 'Invalid', { kind: 'tab', target: DataEditorTarget.DeployTemplateEditor, uuid: deployTemplateTabUuid(DeployTemplateOrigin.User, 'broken.yaml') }, [DeployTemplateAction.Delete]],
			['New Deploy Template', undefined, { kind: 'tab', target: DataEditorTarget.DeployTemplateEditor, uuid: NEW_DEPLOY_TEMPLATE_TAB }, undefined],
		]);
		assert.deepStrictEqual(build[2].children.map(entry => [entry.label, entry.open]), [
			['New GitHub Actions Template', { kind: 'tab', target: DataEditorTarget.GitHubActionsTemplateEditor, uuid: NEW_GITHUB_ACTIONS_TEMPLATE_TAB }],
			['Scaffold Workflow', { kind: 'tab', target: DataEditorTarget.GitHubActionsScaffold, uuid: GITHUB_ACTIONS_SCAFFOLD_TAB }],
		], 'the GitHub Actions Templates group offers New and Scaffold Workflow even when empty');
		assert.deepStrictEqual(build[3].open, { kind: 'panel', view: BottomPanelView.BuildLog });
		assert.strictEqual(editorTabKindOf(DataEditorTarget.BuildExport), EditorTabKind.BuildExport);
		const model = new WorkbenchViewsModel();
		const first = model.activate(build[0]);
		assert.deepStrictEqual(model.activate(build[0]), { ...first, reused: true }, 'the Build / Export Configuration tab is reused, never duplicated');
		const editor = model.activate(build[1].children[0]);
		assert.deepStrictEqual(model.activate(build[1].children[0]), { ...editor, reused: true }, 'the Deploy Template Editor tab of a Template is reused');
		assert.strictEqual(editorTabKindOf(DataEditorTarget.DeployTemplateEditor), EditorTabKind.DeployTemplateEditor);
	});

	test('Build lists the GitHub Actions Templates (builtin / user / Invalid) with their actions, tabs and the Inspector Selection', () => {
		const build = createSideBarTree(ActivityBarItem.Build, { ...context(), githubActionsTemplates: [
			{ id: 'directory-tree-projection', origin: GitHubActionsTemplateOrigin.Builtin, valid: true, label: 'Directory Tree Projection' },
			{ id: 'mine', origin: GitHubActionsTemplateOrigin.User, valid: true, label: 'Mine' },
			{ id: 'broken', origin: GitHubActionsTemplateOrigin.User, valid: false, label: 'broken', diagnostic: 'bad' },
		] });
		const group = build[2];
		assert.strictEqual(group.label, 'GitHub Actions Templates');
		assert.deepStrictEqual(group.children.map(entry => [entry.label, entry.description, entry.githubActionsTemplateKey, entry.githubActionsTemplateActions, entry.open]), [
			['Directory Tree Projection', 'Built-in', 'builtin:directory-tree-projection', [DeployTemplateAction.Duplicate], { kind: 'tab', target: DataEditorTarget.GitHubActionsTemplateEditor, uuid: gitHubActionsTemplateTabUuid(GitHubActionsTemplateOrigin.Builtin, 'directory-tree-projection') }],
			['Mine', 'User', 'user:mine', [DeployTemplateAction.Duplicate, DeployTemplateAction.Delete], { kind: 'tab', target: DataEditorTarget.GitHubActionsTemplateEditor, uuid: gitHubActionsTemplateTabUuid(GitHubActionsTemplateOrigin.User, 'mine') }],
			['broken', 'Invalid', 'user:broken', [DeployTemplateAction.Delete], { kind: 'tab', target: DataEditorTarget.GitHubActionsTemplateEditor, uuid: gitHubActionsTemplateTabUuid(GitHubActionsTemplateOrigin.User, 'broken') }],
			['New GitHub Actions Template', undefined, undefined, undefined, { kind: 'tab', target: DataEditorTarget.GitHubActionsTemplateEditor, uuid: NEW_GITHUB_ACTIONS_TEMPLATE_TAB }],
			['Scaffold Workflow', undefined, undefined, undefined, { kind: 'tab', target: DataEditorTarget.GitHubActionsScaffold, uuid: GITHUB_ACTIONS_SCAFFOLD_TAB }],
		]);
		assert.deepStrictEqual(createSideBarTree(ActivityBarItem.Build, { ...context(), registry: undefined, githubActionsTemplates: [] }), [], 'without a Ready Project nothing (no Scaffold Workflow) is offered');
		assert.strictEqual(editorTabKindOf(DataEditorTarget.GitHubActionsTemplateEditor), EditorTabKind.GitHubActionsTemplateEditor);
		assert.strictEqual(editorTabKindOf(DataEditorTarget.GitHubActionsScaffold), EditorTabKind.GitHubActionsScaffold);

		const model = new WorkbenchViewsModel();
		const revealed: number[] = [];
		const off = subscribeInspectorRevealTriggers(model, () => revealed.push(1));
		const editor = model.activate(group.children[1]);
		assert.strictEqual(model.githubActionsTemplateSelection.selection, 'user:mine');
		assert.deepStrictEqual(model.activate(group.children[1]), { ...editor, reused: true }, 'the Template Editor tab is reused');
		const scaffold = model.activate(group.children[4]);
		assert.deepStrictEqual(model.activate(group.children[4]), { ...scaffold, reused: true }, 'the Scaffold tab is one per Project');
		assert.strictEqual(revealed.length, 2, 'selecting a GitHub Actions Template reveals the Inspector');
		// Exclusive with the Registry and Deploy Template Selections.
		model.selectDeployTemplate('docker-compose-default');
		assert.strictEqual(model.githubActionsTemplateSelection.selection, undefined);
		model.selectGitHubActionsTemplate('user:mine');
		assert.strictEqual(model.deployTemplateSelection.selection, undefined);
		model.selection.select({ uuid: ENEMY });
		assert.strictEqual(model.githubActionsTemplateSelection.selection, undefined);
		model.selectGitHubActionsTemplate('user:mine');
		assert.strictEqual(model.selection.selection, undefined);
		assert.strictEqual(model.applyProjectState(true, 'other'), true);
		assert.strictEqual(model.githubActionsTemplateSelection.selection, undefined, 'Project switch drops the Selection');
		off();
		// Retitle: a Template Editor tab is named after its Template label (matched by tab identity).
		assert.strictEqual(resolveEditorTabLabel({ ...context(), githubActionsTemplates: [{ id: 'mine', origin: GitHubActionsTemplateOrigin.User, valid: true, label: 'Renamed' }] }, DataEditorTarget.GitHubActionsTemplateEditor, gitHubActionsTemplateTabUuid(GitHubActionsTemplateOrigin.User, 'mine')), 'Renamed');
		assert.strictEqual(resolveEditorTabLabel(context(), DataEditorTarget.GitHubActionsScaffold, GITHUB_ACTIONS_SCAFFOLD_TAB), undefined, 'the Scaffold tab keeps its kind title');
	});

	test('Tree / List Select writes the Shared Selection Context and opens (or reuses) the Editor Area tab once', () => {
		const model = new WorkbenchViewsModel();
		const seen: (string | undefined)[] = [];
		const dispose = model.selection.onDidChange(selection => seen.push(selection?.uuid));
		const enemy = createSideBarTree(ActivityBarItem.Data, context())[1].children[0];

		const first = model.activate(enemy);
		const second = model.activate(enemy);
		assert.deepStrictEqual(seen, [ENEMY, ENEMY]);
		assert.deepStrictEqual(model.selection.selection, { uuid: ENEMY });
		assert.ok(first.kind === 'tab' && second.kind === 'tab');
		assert.strictEqual(first.reused, false);
		assert.strictEqual(second.reused, true);
		assert.strictEqual(first.tab, second.tab);
		assert.strictEqual(first.tabKind, EditorTabKind.DataEditor);
		assert.strictEqual(model.tabs.openTabs.length, 1);

		// Function Registry and Function Binding share the one Function Graph tab; the Debug Viewer is its own tab.
		const functions = createSideBarTree(ActivityBarItem.Functions, context());
		model.activate(functions[0].children[0]);
		model.activate(functions[1].children[0]);
		model.activate(createSideBarTree(ActivityBarItem.Debug, context())[0]);
		assert.deepStrictEqual(model.tabs.openTabs.map(tab => editorTabKindOf(tab.target)), [EditorTabKind.DataEditor, EditorTabKind.FunctionGraph, EditorTabKind.DebugViewer]);
		assert.deepStrictEqual(model.selection.selection, { uuid: BINDING });
		dispose();
	});

	test('a group node or a file node leaves the Selection unchanged and a selection-only entry opens nothing', () => {
		const model = new WorkbenchViewsModel();
		model.selection.select({ uuid: ENEMY });
		const registry = createSideBarTree(ActivityBarItem.Registry, context());
		assert.deepStrictEqual(model.activate(registry[0]), { kind: 'none' });
		const file = flatten(createSideBarTree(ActivityBarItem.Explorer, context())).find(entry => entry.open?.kind === 'file')!;
		assert.deepStrictEqual(model.activate(file), { kind: 'file', path: 'functions/ai/enemy.cs' });
		assert.deepStrictEqual(model.activate(createSideBarTree(ActivityBarItem.Build, context())[3]), { kind: 'panel', view: BottomPanelView.BuildLog });
		assert.deepStrictEqual(model.selection.selection, { uuid: ENEMY });
		assert.strictEqual(model.tabs.openTabs.length, 0);
	});

	test('Bottom Panel is transient, bounded, per-view read-only output', () => {
		const output = new BottomPanelOutput();
		const changed: BottomPanelView[] = [];
		const dispose = output.onDidChange(view => changed.push(view));
		output.append(BottomPanelView.Console, 'hello');
		output.append(BottomPanelView.Diagnostics, 'bad', BottomPanelSeverity.Error);
		assert.deepStrictEqual(output.get(BottomPanelView.Console).map(entry => [entry.text, entry.severity]), [['hello', 'info']]);
		assert.deepStrictEqual(output.get(BottomPanelView.BuildLog), []);
		assert.ok(Object.isFrozen(output.get(BottomPanelView.Console)[0]));

		for (let index = 0; index < BottomPanelOutput.maxEntries + 5; index++) {
			output.append(BottomPanelView.EventLog, `e${index}`);
		}
		const events = output.get(BottomPanelView.EventLog);
		assert.strictEqual(events.length, BottomPanelOutput.maxEntries);
		assert.strictEqual(events[0].text, 'e5');

		output.clear(BottomPanelView.Console);
		assert.deepStrictEqual(output.get(BottomPanelView.Console), []);
		assert.strictEqual(output.get(BottomPanelView.Diagnostics).length, 1);
		output.clear();
		assert.ok(bottomPanelViews.every(view => output.get(view).length === 0));
		assert.ok(changed.includes(BottomPanelView.Console));
		dispose();
	});

	test('generation guard discards a late result of an older Selection', async () => {
		const guard = new GenerationGuard();
		const shown: string[] = [];
		const render = async (selection: string, delay: number) => {
			const generation = guard.begin();
			await new Promise(resolve => setTimeout(resolve, delay));
			if (guard.isCurrent(generation)) {
				shown.push(selection);
			}
		};
		await Promise.all([render('old', 20), render('new', 0)]);
		assert.deepStrictEqual(shown, ['new']);
	});

	test('Project switch / Close resets Selection, Template selection and Editor tabs', () => {
		const model = new WorkbenchViewsModel();
		const seen: unknown[] = [];
		model.selection.onDidChange(selected => seen.push(selected));
		assert.strictEqual(model.applyProjectState(true, 'file:///a'), true);
		model.selection.select({ uuid: ENEMY });
		model.tabs.open(DataEditorTarget.RegistryEditor, ENEMY);
		// Same Project Ready again: nothing is dropped.
		assert.strictEqual(model.applyProjectState(true, 'file:///a'), false);
		assert.deepStrictEqual(model.selection.selection, { uuid: ENEMY });
		assert.strictEqual(model.tabs.openTabs.length, 1);
		// Switch: Opening resets, and the tab of the old Project is not reused.
		assert.strictEqual(model.applyProjectState(false, 'file:///b'), true);
		assert.strictEqual(model.selection.selection, undefined);
		assert.strictEqual(model.tabs.openTabs.length, 0);
		assert.strictEqual(model.tabs.open(DataEditorTarget.RegistryEditor, ENEMY).reused, false);
		// Ready for a different Project than the last Ready one also resets.
		model.applyProjectState(true, 'file:///b');
		model.selection.select({ uuid: PLAYER });
		model.selectDeployTemplate('t');
		assert.strictEqual(model.applyProjectState(true, 'file:///c'), true);
		assert.strictEqual(model.selection.selection, undefined);
		assert.strictEqual(model.deployTemplateSelection.selection, undefined);
		// Close
		model.selection.select({ uuid: PLAYER });
		assert.strictEqual(model.applyProjectState(false, undefined), true);
		assert.strictEqual(model.selection.selection, undefined);
		assert.ok(seen.includes(undefined));
	});

	suite('Editor Area Tab title follows the current name / label (workbench.views-tab-title)', () => {

		const ENUM_A = '00000000-0000-4000-8000-0000000000e2';
		const ENUM_B = '00000000-0000-4000-8000-0000000000e3';

		function withEnums(enums: readonly { readonly uuid: string; readonly index: number; readonly name: string; readonly label?: string }[]): ISideBarContext {
			const base = context();
			return { ...base, registry: { ...base.registry!, enums: enums.map(entry => createEnumRegistryEntry({ ...entry, values: [] }, undefined, now)) } };
		}

		test('two Enums created with default names and renamed in turn: each open tab follows its own Target', () => {
			const model = new WorkbenchViewsModel();
			// Created: the default names.
			let snapshot = withEnums([{ uuid: ENUM_A, index: 0, name: 'enum_1' }]);
			const tabA = model.open({ kind: 'tab', target: DataEditorTarget.RegistryEditor, uuid: ENUM_A });
			assert.strictEqual(resolveEditorTabLabel(snapshot, DataEditorTarget.RegistryEditor, ENUM_A), 'enum_1');
			snapshot = withEnums([{ uuid: ENUM_A, index: 0, name: 'enum_1' }, { uuid: ENUM_B, index: 1, name: 'enum_2' }]);
			const tabB = model.open({ kind: 'tab', target: DataEditorTarget.RegistryEditor, uuid: ENUM_B });
			assert.strictEqual(resolveEditorTabLabel(snapshot, DataEditorTarget.RegistryEditor, ENUM_B), 'enum_2');

			// First Enum renamed (name Save), then its label Save: only its tab is retitled, the default name is not kept.
			snapshot = withEnums([{ uuid: ENUM_A, index: 0, name: 'rarity' }, { uuid: ENUM_B, index: 1, name: 'enum_2' }]);
			assert.strictEqual(resolveEditorTabLabel(snapshot, DataEditorTarget.RegistryEditor, ENUM_A), 'rarity');
			assert.strictEqual(resolveEditorTabLabel(snapshot, DataEditorTarget.RegistryEditor, ENUM_B), 'enum_2');
			snapshot = withEnums([{ uuid: ENUM_A, index: 0, name: 'rarity', label: 'Rarity' }, { uuid: ENUM_B, index: 1, name: 'enum_2' }]);
			assert.strictEqual(resolveEditorTabLabel(snapshot, DataEditorTarget.RegistryEditor, ENUM_A), 'Rarity');

			// Second Enum renamed to the same name as the first: still resolved by its UUID, never by the name.
			snapshot = withEnums([{ uuid: ENUM_A, index: 0, name: 'rarity', label: 'Rarity' }, { uuid: ENUM_B, index: 1, name: 'rarity' }]);
			assert.strictEqual(resolveEditorTabLabel(snapshot, DataEditorTarget.RegistryEditor, ENUM_A), 'Rarity');
			assert.strictEqual(resolveEditorTabLabel(snapshot, DataEditorTarget.RegistryEditor, ENUM_B), 'rarity');

			// Tab identity (UUID) and same-Target reuse are unchanged by the renames.
			const againA = model.open({ kind: 'tab', target: DataEditorTarget.RegistryEditor, uuid: ENUM_A });
			const againB = model.open({ kind: 'tab', target: DataEditorTarget.RegistryEditor, uuid: ENUM_B });
			assert.ok(tabA.kind === 'tab' && tabB.kind === 'tab' && againA.kind === 'tab' && againB.kind === 'tab');
			assert.strictEqual(againA.reused, true);
			assert.strictEqual(againB.reused, true);
			assert.strictEqual(againA.tab, tabA.tab);
			assert.strictEqual(againB.tab, tabB.tab);
			assert.strictEqual(model.tabs.openTabs.length, 2);
		});

		test('a Column node that opens its Table tab never names it, even when it is visited before the Table node', () => {
			const registry = createSideBarTree(ActivityBarItem.Registry, context());
			const tableGroup = registry.find(node => node.id === 'registry:table')!;
			const columnGroup = registry.find(node => node.id === 'registry:column')!;
			// Precondition: Column nodes open the Table's Registry Editor tab with their own (Column) label.
			const columnOpeningEnemy = flatten([columnGroup]).filter(node => node.open?.kind === 'tab' && node.open.uuid === ENEMY);
			assert.deepStrictEqual(columnOpeningEnemy.map(node => node.label), ['name', 'hp']);
			// Column group first (and alone): the Columns are visited first, still no Column label names the Table tab.
			assert.strictEqual(findEditorTabLabel([columnGroup], DataEditorTarget.RegistryEditor, ENEMY), undefined);
			assert.strictEqual(findEditorTabLabel([columnGroup, tableGroup], DataEditorTarget.RegistryEditor, ENEMY), 'Enemy');
			assert.strictEqual(findEditorTabLabel([columnGroup, tableGroup], DataEditorTarget.RegistryEditor, PLAYER), 'player');
		});

		class FakeTab implements IRetitlableEditorTab {
			constructor(readonly target: DataEditorTarget, readonly uuid: string, public label: string | undefined) { }
			setLabel(label: string | undefined): boolean {
				if (!label || label === this.label) {
					return false;
				}
				this.label = label;
				return true;
			}
		}

		test('retitleEditorTabs: after each rename Save only the renamed Target\'s open tab is retitled; singleton and unlisted tabs keep their title', () => {
			const tabA = new FakeTab(DataEditorTarget.RegistryEditor, ENUM_A, 'enum_1');
			const tabB = new FakeTab(DataEditorTarget.RegistryEditor, ENUM_B, 'enum_2');
			const graph = new FakeTab(DataEditorTarget.FunctionGraph, functionGraphTabUuid, undefined);
			const gone = new FakeTab(DataEditorTarget.RegistryEditor, ENEMY.replace('a1', 'ff'), 'deleted');
			const tabs = [tabA, tabB, graph, gone];

			assert.deepStrictEqual(retitleEditorTabs(withEnums([{ uuid: ENUM_A, index: 0, name: 'enum_1' }, { uuid: ENUM_B, index: 1, name: 'enum_2' }]), tabs), []);
			assert.deepStrictEqual(retitleEditorTabs(withEnums([{ uuid: ENUM_A, index: 0, name: 'rarity' }, { uuid: ENUM_B, index: 1, name: 'enum_2' }]), tabs), [tabA]);
			assert.deepStrictEqual(retitleEditorTabs(withEnums([{ uuid: ENUM_A, index: 0, name: 'rarity' }, { uuid: ENUM_B, index: 1, name: 'element', label: 'Element' }]), tabs), [tabB]);
			assert.deepStrictEqual(tabs.map(tab => tab.label), ['rarity', 'Element', undefined, 'deleted']);
		});

		test('editorTabOpenTitle: a new or reused tab gets the current name / label, the caller label only for a Target not yet listed', () => {
			const snapshot = withEnums([{ uuid: ENUM_A, index: 0, name: 'rarity', label: 'Rarity' }]);
			// Reused tab still titled with the default name: the open retitles it.
			const reused = new FakeTab(DataEditorTarget.RegistryEditor, ENUM_A, 'enum_1');
			assert.strictEqual(reused.setLabel(editorTabOpenTitle(snapshot, DataEditorTarget.RegistryEditor, ENUM_A, 'enum_1')), true);
			assert.strictEqual(reused.label, 'Rarity');
			// A definition just created (snapshot not reloaded yet): the caller's label.
			assert.strictEqual(editorTabOpenTitle(snapshot, DataEditorTarget.RegistryEditor, ENUM_B, 'enum_2'), 'enum_2');
			assert.strictEqual(editorTabOpenTitle(snapshot, DataEditorTarget.FunctionGraph, functionGraphTabUuid, 'Damage'), undefined);
			assert.strictEqual(editorTabOpenTitle(snapshot, DataEditorTarget.BuildExport, buildExportTabUuid, 'x'), undefined);
		});

		test('one-per-project tabs keep their kind title, unknown Targets resolve nothing', () => {
			const snapshot = context();
			assert.strictEqual(resolveEditorTabLabel(snapshot, DataEditorTarget.RegistryEditor, ENEMY), 'Enemy');
			assert.strictEqual(resolveEditorTabLabel(snapshot, DataEditorTarget.RegistryEditor, ENEMY.toUpperCase()), 'Enemy');
			assert.strictEqual(resolveEditorTabLabel(snapshot, DataEditorTarget.PhysicalTable, PLAYER), 'player');
			assert.strictEqual(resolveEditorTabLabel(snapshot, DataEditorTarget.RendererEditor, SPRITE), 'Sprite');
			assert.strictEqual(resolveEditorTabLabel(snapshot, DataEditorTarget.AssetEditor, IMG), 'hero');
			assert.strictEqual(resolveEditorTabLabel(snapshot, DataEditorTarget.FunctionGraph, functionGraphTabUuid), undefined);
			assert.strictEqual(resolveEditorTabLabel(snapshot, DataEditorTarget.DebugViewer, debugViewerTabUuid), undefined);
			assert.strictEqual(resolveEditorTabLabel(snapshot, DataEditorTarget.BuildExport, buildExportTabUuid), undefined);
			assert.strictEqual(resolveEditorTabLabel(snapshot, DataEditorTarget.RegistryEditor, ENUM_A), undefined);
			assert.strictEqual(resolveEditorTabLabel(context(false), DataEditorTarget.RegistryEditor, ENEMY), undefined);
		});
	});

	suite('Inspector reveal on Registry Selection and Deploy Template Selection', () => {

		/** Stand-in for the lazy View Container registration and IViewsService.openViewContainer of the Inspector contribution. */
		function harness() {
			const model = new WorkbenchViewsModel();
			const log = { registered: 0, opened: 0, visible: false };
			const revealer = new InspectorRevealer(
				() => { log.registered++; },
				async () => { log.opened++; log.visible = true; },
			);
			const reveals: Promise<void>[] = [];
			const unsubscribe = subscribeInspectorRevealTriggers(model, () => { reveals.push(revealer.reveal()); });
			return { model, log, revealer, unsubscribe, settle: () => Promise.all(reveals) };
		}

		test('startup without a Selection does not register the Inspector View Container', async () => {
			const { log, revealer, unsubscribe, settle } = harness();
			await settle();
			assert.strictEqual(revealer.registered, false);
			assert.deepStrictEqual(log, { registered: 0, opened: 0, visible: false });
			unsubscribe();
		});

		test('a valid Deploy Template selection registers the Inspector and opens its View Container', async () => {
			const { model, log, revealer, unsubscribe, settle } = harness();
			model.selectDeployTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
			await settle();
			assert.strictEqual(revealer.registered, true);
			assert.deepStrictEqual(log, { registered: 1, opened: 1, visible: true });
			// The Build Side Bar Template node path reaches the same trigger through activate().
			model.activate({ id: 'template', label: 'Docker Compose (default)', children: [], deployTemplateId: BUILTIN_DEPLOY_TEMPLATE_ID });
			await settle();
			assert.deepStrictEqual(log, { registered: 1, opened: 2, visible: true });
			unsubscribe();
		});

		test('an undefined Template selection (clear, or the exclusive clear by a Registry Selection) does not reveal', async () => {
			const { model, log, unsubscribe, settle } = harness();
			model.selectDeployTemplate(undefined);
			model.deployTemplateSelection.select(undefined);
			await settle();
			assert.deepStrictEqual(log, { registered: 0, opened: 0, visible: false });
			model.selectDeployTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
			model.selection.select({ uuid: ENEMY });
			await settle();
			// One reveal for the Template, one for the Registry Selection; the exclusive Template clear adds none.
			assert.strictEqual(log.opened, 2);
			assert.strictEqual(model.deployTemplateSelection.selection, undefined);
			unsubscribe();
		});

		test('the Registry Selection path keeps revealing and an empty Selection does not', async () => {
			const { model, log, unsubscribe, settle } = harness();
			model.selection.select(undefined);
			await settle();
			assert.strictEqual(log.opened, 0);
			model.selection.select({ uuid: ENEMY });
			await settle();
			assert.deepStrictEqual(log, { registered: 1, opened: 1, visible: true });
			unsubscribe();
		});

		test('after the Secondary Side Bar is closed a later Template selection opens the Inspector again', async () => {
			const { model, log, unsubscribe, settle } = harness();
			model.selectDeployTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
			await settle();
			log.visible = false;
			model.selectDeployTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
			await settle();
			assert.deepStrictEqual(log, { registered: 1, opened: 2, visible: true });
			unsubscribe();
		});

		test('unsubscribing stops the reveal triggers', async () => {
			const { model, log, unsubscribe, settle } = harness();
			unsubscribe();
			model.selectDeployTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
			model.selection.select({ uuid: ENEMY });
			await settle();
			assert.strictEqual(log.opened, 0);
		});

		test('the revealed Inspector renders the supplementary information of the selected Template', async () => {
			const { model, unsubscribe, settle } = harness();
			model.selectDeployTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
			await settle();
			// The Inspector View renders these rows under the inspector.deploy-template marker for the current Template selection.
			const view = createDeployTemplateInspectorView(createDeployTemplateRegistry(), model.deployTemplateSelection.selection!);
			assert.ok(view);
			assert.strictEqual(view.valid, true);
			assert.ok(view.rows.some(row => row[0] === 'Template ID' && row[1] === BUILTIN_DEPLOY_TEMPLATE_ID));
			unsubscribe();
		});
	});
});
