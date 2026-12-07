/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Build / Export Configuration surface model (build.deploy)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (13), Deploy Configuration.md (4)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IBuildAuthoringData, POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE } from '../../common/buildValidation.js';
import { createFunctionBindingEntry } from '../../common/functionBinding.js';
import { createFunctionPrimitiveExecutorCatalog, linearDefinition, toFunctionRegistryEntryInput } from '../../common/functionPrimitive.js';
import { createFunctionRegistryEntry } from '../../common/functionRegistry.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { createRendererBindingEntry, createRendererRegistryEntry } from '../../common/rendererRegistry.js';
import { createTableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';
import { BuildExportConfigurationModel, DeploySelectionHolder, BuildItemState, checklistSurfaceNodes, diagnosticSurfaceNodes, IBuildSurfaceNode, targetSurfaceNodes, createDeployTemplateInspectorView, createExecutorProgramResolver, IBuildExportGeneratedFile, IBuildExportPlanFile, isBuildExportApplicationCodeFile, listDeployTemplates } from '../../common/buildExportConfiguration.js';
import { BottomPanelOutput, BottomPanelSeverity, BottomPanelView, WorkbenchViewsModel } from '../../common/workbenchViews.js';
import { DeployTemplateConfirmationRequired, DeployTemplateService, InMemoryDeployTemplateStore, templateBody } from '../../common/deployTemplateService.js';
import { writeBuildExport, IBuildExportFileSystem } from '../../common/buildExportWriter.js';
import { BUILTIN_DEPLOY_TEMPLATE_DOCUMENT, BUILTIN_DEPLOY_TEMPLATE_ID, createDeployTemplateRegistry, DeployHost, DeployTemplateOrigin } from '../../common/deployProjection.js';

const PLAYER = '00000000-0000-4000-8000-0000000000a1';
const FATIGUE = '00000000-0000-4000-8000-0000000000c1';
const ROW1 = '00000000-0000-4000-8000-0000000000b1';
const FN = '00000000-0000-4000-8000-0000000000f1';
const BIND = '00000000-0000-4000-8000-0000000000d1';
const RENDERER = '00000000-0000-4000-8000-0000000000e1';
const RBIND = '00000000-0000-4000-8000-0000000000e2';
const NOW = '2026-10-18T00:00:00.000Z';

function authoring(tableName = 'player'): IBuildAuthoringData {
	const column = { uuid: FATIGUE, index: 0, name: 'fatigue', kind: TableColumnKind.Double, not_null: false, writable: true, searchable: true };
	const player = createTableRegistryEntry({ uuid: PLAYER, index: 0, schema: LogicalNamespace.Items, name: tableName, columns: [column], created_at: NOW });
	const address = { table_uuid: PLAYER, row_uuid: ROW1, column_uuid: FATIGUE };
	const now = () => new Date(NOW);
	return {
		enums: [],
		tables: [player],
		relations: [],
		functions: [createFunctionRegistryEntry({ uuid: FN, ...toFunctionRegistryEntryInput(linearDefinition, 0) }, undefined, now)],
		bindings: [createFunctionBindingEntry({
			uuid: BIND, index: 0, function: { uuid: FN }, constructor: {}, execution: { kind: 'tick' },
			inputs: { x: { source: 'state', address } }, target: { address, merge: { kind: 'overwrite' } },
		}, undefined, now)],
		dependencies: [],
		renderers: [createRendererRegistryEntry({ uuid: RENDERER, index: 0, name: 'gauge', executor: 'Gauge', inputs: [{ name: 'value', kind: 'double' }] }, undefined, now)],
		rendererBindings: [createRendererBindingEntry({ uuid: RBIND, renderer: { uuid: RENDERER }, bindings: { value: { address } } }, undefined, now)],
		assets: [],
		rawData: [{ table_uuid: PLAYER, rows: [{ uuid: ROW1, values: { [FATIGUE]: 1 } }] }],
		workingDirectoryPaths: ['functions/linear.ts'],
		executorCatalog: createFunctionPrimitiveExecutorCatalog(),
		resolveExecutorProgram: executor => executor === 'Linear' ? 'functions/linear.ts' : undefined,
	};
}

const DOC = BUILTIN_DEPLOY_TEMPLATE_DOCUMENT;

function model(userTemplates: { source: string; text: string }[] = []): BuildExportConfigurationModel {
	return new BuildExportConfigurationModel(authoring(), createDeployTemplateRegistry(userTemplates));
}

suite('Primitive App Editor - Build / Export Configuration surface model', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('defaults select everything the Authoring Data offers and expose Included / Excluded state', () => {
		const surface = model();
		const seed = surface.seed();
		assert.strictEqual(seed.include, true);
		assert.deepStrictEqual(seed.tables.map(table => [table.label, table.state, table.rows.map(row => row.state)]), [['player', BuildItemState.Included, [BuildItemState.Included]]]);
		assert.deepStrictEqual(surface.functionItems().map(item => [item.id, item.state]), [['functions/linear.ts', BuildItemState.Included]]);
		surface.setSeedTable(PLAYER, false);
		assert.strictEqual(surface.seed().tables[0].state, BuildItemState.Excluded);
		assert.strictEqual(surface.seed().tables[0].rows[0].state, BuildItemState.Excluded, 'rows of an unselected table are Excluded');
		surface.setSeedTable(PLAYER, true);
		surface.setRowExcluded(ROW1, true);
		assert.strictEqual(surface.seed().tables[0].rows[0].state, BuildItemState.Excluded);
		surface.setSeedInclude(false);
		assert.strictEqual(surface.seed().tables[0].state, BuildItemState.Excluded);
	});

	test('Raw Data Row labels are table-local ordinals without UUID while ids keep the Row uuid', () => {
		const ROW2 = '00000000-0000-4000-8000-0000000000b2';
		const data = authoring();
		const surface = new BuildExportConfigurationModel({ ...data, rawData: [{ table_uuid: PLAYER, rows: [{ uuid: ROW1, values: {} }, { uuid: ROW2, values: {} }] }] }, createDeployTemplateRegistry([]));
		const rows = surface.seed().tables[0].rows;
		assert.deepStrictEqual(rows.map(row => row.label), ['Row 1', 'Row 2']);
		assert.deepStrictEqual(rows.map(row => row.id), [ROW1, ROW2]);
		assert.ok(rows.every(row => !/[0-9a-f]{8}-[0-9a-f]{4}/i.test(row.label)));
		surface.setRowExcluded(ROW2, true);
		assert.deepStrictEqual(surface.seed().tables[0].rows.map(row => row.state), [BuildItemState.Included, BuildItemState.Excluded]);
	});

	test('the Surface lists only Valid compatible Templates and Registry listing marks Invalid entries', () => {
		const surface = model([{ source: 'broken.yaml', text: 'deploy_template: 1' }, { source: 'mac.yaml', text: DOC.replace('id: docker-compose-default', 'id: linux-only').replace('[linux, windows_wsl2, macos]', '[linux]') }]);
		assert.deepStrictEqual(surface.templateChoices().map(choice => [choice.id, choice.origin, choice.selected]), [
			[BUILTIN_DEPLOY_TEMPLATE_ID, DeployTemplateOrigin.Builtin, false],
			['linux-only', DeployTemplateOrigin.User, false],
		]);
		surface.selectHost(DeployHost.MacOs);
		assert.deepStrictEqual(surface.templateChoices().map(choice => choice.id), [BUILTIN_DEPLOY_TEMPLATE_ID]);
		const listing = listDeployTemplates(createDeployTemplateRegistry([{ source: 'broken.yaml', text: 'deploy_template: 1' }]));
		assert.deepStrictEqual(listing.map(entry => [entry.id, entry.valid, entry.diagnostic !== undefined]), [[BUILTIN_DEPLOY_TEMPLATE_ID, true, false], ['broken.yaml', false, true]]);
	});

	test('without a Template the preview is not valid and nothing is planned', () => {
		const preview = model().preview();
		assert.strictEqual(preview.valid, false);
		assert.strictEqual(preview.plan.length, 0);
		assert.strictEqual(preview.startCommand, undefined);
	});

	test('a valid Selection previews the adopted Scaffold names, the plan under output_path and the start command', () => {
		const surface = model();
		surface.selectTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
		assert.deepStrictEqual(surface.configuration().deploy, { template_id: BUILTIN_DEPLOY_TEMPLATE_ID, host: 'linux' });
		const preview = surface.preview();
		assert.strictEqual(preview.valid, true, preview.report.diagnostics.join('\n'));
		assert.deepStrictEqual(preview.scaffoldFiles.map(file => file.path), ['.env.example', 'api/Dockerfile', 'compose.yml', 'ui/Dockerfile']);
		assert.strictEqual(preview.startCommand, 'docker compose -f compose.yml up -d');
		assert.ok(preview.plan.every(file => file.path.startsWith('build/output/')));
		assert.ok(preview.plan.some(file => !file.scaffold && file.path === 'build/output/001_init_postgresql.sql'));
		assert.deepStrictEqual(preview.plan.filter(file => file.scaffold).map(file => file.path), ['build/output/.env.example', 'build/output/api/Dockerfile', 'build/output/compose.yml', 'build/output/ui/Dockerfile']);
	});

	test('existing files are never overwritten: the sequence name is adopted and shown', () => {
		const surface = model();
		surface.selectTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
		const preview = surface.preview(['compose.yml', 'compose-001.yaml']);
		assert.strictEqual(preview.valid, true);
		assert.ok(preview.scaffoldFiles.some(file => file.path === 'compose-002.yml' && file.requested === 'compose.yml'));
		assert.strictEqual(preview.startCommand, 'docker compose -f compose-002.yml up -d');
		assert.ok(!preview.plan.some(file => file.scaffold && file.path === 'build/output/compose.yml'));
	});

	test('Validation reports the failing stage and rejects unknown Templates and output outside build/', () => {
		const surface = model();
		surface.selectTemplate('missing');
		let preview = surface.preview();
		assert.strictEqual(preview.valid, false);
		assert.match(preview.report.diagnostics[0], /unresolved/);
		surface.selectTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
		surface.outputPath = 'elsewhere';
		preview = surface.preview();
		assert.strictEqual(preview.valid, false);
		assert.match(preview.report.stage ?? '', /Build Configuration/);
		surface.outputPath = 'build/output';
		surface.setFunction('functions/linear.ts', false);
		preview = surface.preview();
		assert.strictEqual(preview.valid, false, 'a Binding references an executor whose Program is no longer included');
		assert.ok(preview.report.diagnostics.length > 0);
	});

	test('executor Programs resolve by file name under functions/', () => {
		const resolve = createExecutorProgramResolver([{ path: 'ai/enemy.cs' }, { path: 'linear.ts' }, { path: 'README' }]);
		assert.strictEqual(resolve('Linear'), 'functions/linear.ts');
		assert.strictEqual(resolve('Enemy'), 'functions/ai/enemy.cs');
		assert.strictEqual(resolve('README'), 'functions/README');
		assert.strictEqual(resolve('Missing'), undefined);
	});

	test('Inspector supplementary information of the selected Template; Invalid shows the diagnostic; unknown id has none', () => {
		const registry = createDeployTemplateRegistry([{ source: 'broken.yaml', text: 'deploy_template: 1' }]);
		const view = createDeployTemplateInspectorView(registry, BUILTIN_DEPLOY_TEMPLATE_ID)!;
		assert.strictEqual(view.header, 'Docker Compose (default)');
		assert.strictEqual(view.valid, true);
		assert.deepStrictEqual(view.rows.map(row => row[0]), ['Template ID', 'Description', 'Provider', 'Supported hosts', 'Compatible build targets', 'API port', 'UI port', 'Database', 'Referenced by Selection']);
		assert.strictEqual(view.rows.at(-1)![1], 'No');
		assert.match(createDeployTemplateInspectorView(registry, BUILTIN_DEPLOY_TEMPLATE_ID, true)!.rows.at(-1)![1], /^Yes/);
		assert.ok(view.rows.some(row => row[0] === 'Database' && row[1].startsWith('postgres:16.4')));
		const invalid = createDeployTemplateInspectorView(registry, 'broken.yaml')!;
		assert.strictEqual(invalid.valid, false);
		assert.ok(invalid.diagnostic);
		assert.strictEqual(invalid.rows.length, 0);
		assert.strictEqual(createDeployTemplateInspectorView(registry, 'nope'), undefined);
	});

	test('Template selection and Registry Selection are exclusive in the Shared Selection Context', () => {
		const views = new WorkbenchViewsModel();
		const registry = createDeployTemplateRegistry();
		const [template] = listDeployTemplates(registry);
		views.activate({ id: `build-template:${template.id}`, label: template.label, deployTemplateId: template.id, children: [] });
		assert.strictEqual(views.deployTemplateSelection.selection, BUILTIN_DEPLOY_TEMPLATE_ID);
		assert.strictEqual(views.selection.selection, undefined);
		views.selection.select({ uuid: PLAYER });
		assert.strictEqual(views.deployTemplateSelection.selection, undefined, 'a Registry Selection from any surface replaces the Template');
		views.selectDeployTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
		assert.strictEqual(views.selection.selection, undefined);
		views.selectDeployTemplate(undefined);
		assert.strictEqual(views.deployTemplateSelection.selection, undefined);
	});
});

class FakeFileSystem implements IBuildExportFileSystem {
	readonly files = new Map<string, string>();
	readonly writes: string[] = [];
	constructor(existing: Record<string, string> = {}) {
		for (const [path, content] of Object.entries(existing)) {
			this.files.set(path, content);
		}
	}
	async exists(path: string): Promise<boolean> { return this.files.has(path); }
	async write(path: string, content: string): Promise<void> { this.files.set(path, content); this.writes.push(path); }
	async copy(source: string, target: string): Promise<void> {
		const content = this.files.get(source);
		if (content === undefined) {
			throw new Error(`no such file: ${source}`);
		}
		this.files.set(target, content);
		this.writes.push(target);
	}
}

suite('Primitive App Editor - Deploy Selection lifecycle', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	const registry = () => createDeployTemplateRegistry([]);

	test('a Model created after the Build tab is reopened restores the Service Selection', () => {
		const holder = new DeploySelectionHolder();
		const first = new BuildExportConfigurationModel(authoring(), registry(), undefined, holder.get());
		first.selectTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
		first.selectHost(DeployHost.Linux);
		holder.set({ templateId: first.templateId, host: first.host });
		const reopened = new BuildExportConfigurationModel(authoring(), registry(), undefined, holder.get());
		assert.strictEqual(reopened.templateId, holder.get().templateId);
		assert.strictEqual(reopened.host, holder.get().host);
	});

	test('applyProjectState clears the Selection on Project switch / Close and keeps it across a re-Ready of the same Project', () => {
		const holder = new DeploySelectionHolder();
		const views = new WorkbenchViewsModel();
		assert.strictEqual(holder.applyProjectState(views, true, 'file:///a'), true);
		holder.set({ templateId: BUILTIN_DEPLOY_TEMPLATE_ID, host: DeployHost.MacOs });
		// re-Ready of the same Project: kept
		assert.strictEqual(holder.applyProjectState(views, true, 'file:///a'), false);
		assert.strictEqual(holder.get().templateId, BUILTIN_DEPLOY_TEMPLATE_ID);
		assert.strictEqual(holder.get().host, DeployHost.MacOs);
		assert.strictEqual(new BuildExportConfigurationModel(authoring(), registry(), undefined, holder.get()).templateId, BUILTIN_DEPLOY_TEMPLATE_ID);
		// Project switch: reset
		assert.strictEqual(holder.applyProjectState(views, true, 'file:///b'), true);
		assert.strictEqual(holder.get().templateId, undefined);
		// Close: reset
		holder.set({ templateId: BUILTIN_DEPLOY_TEMPLATE_ID, host: DeployHost.Linux });
		assert.strictEqual(holder.applyProjectState(views, false, undefined), true);
		assert.strictEqual(holder.get().templateId, undefined);
		assert.strictEqual(new BuildExportConfigurationModel(authoring(), registry(), undefined, holder.get()).templateId, undefined);
	});

	test('Inspector "Referenced by Selection" is Yes only when the Service Selection equals the Template id', () => {
		const holder = new DeploySelectionHolder();
		const reg = registry();
		const referenced = (id: string) => createDeployTemplateInspectorView(reg, id, holder.isReferenced(id))!.rows.at(-1)!;
		assert.deepStrictEqual(referenced(BUILTIN_DEPLOY_TEMPLATE_ID), ['Referenced by Selection', 'No']);
		holder.set({ templateId: BUILTIN_DEPLOY_TEMPLATE_ID, host: DeployHost.Linux });
		assert.strictEqual(referenced(BUILTIN_DEPLOY_TEMPLATE_ID)[1], 'Yes (Build / Export Configuration)');
		holder.set({ templateId: 'other-template', host: DeployHost.Linux });
		assert.strictEqual(referenced(BUILTIN_DEPLOY_TEMPLATE_ID)[1], 'No');
	});

	test('delete confirmation is required only for the Template the Service Selection references', async () => {
		const holder = new DeploySelectionHolder();
		const service = new DeployTemplateService(new InMemoryDeployTemplateStore(), id => holder.isReferenced(id));
		const base = templateBody(service.registry.resolve(BUILTIN_DEPLOY_TEMPLATE_ID)!.template!);
		await service.create({ ...base, id: 'mine', label: 'Mine' });
		await service.create({ ...base, id: 'free', label: 'Free' });
		holder.set({ templateId: 'mine', host: DeployHost.Linux });
		await assert.rejects(() => service.delete('mine'), DeployTemplateConfirmationRequired);
		await service.delete('free');
		holder.reset();
		await service.delete('mine');
		assert.deepStrictEqual(service.registry.entries.map(entry => entry.id), [BUILTIN_DEPLOY_TEMPLATE_ID]);
	});
});

suite('Primitive App Editor - Build / Export writer', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	function plan(): IBuildExportPlanFile[] {
		const surface = model();
		surface.selectTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
		return [...surface.preview().plan];
	}

	test('writes the whole plan under build/ and logs to the Build Log; no execution capability is used', async () => {
		const fileSystem = new FakeFileSystem({ 'functions/linear.ts': 'program' });
		const output = new BottomPanelOutput();
		const files = plan();
		await writeBuildExport(files, fileSystem, (text, severity) => output.append(BottomPanelView.BuildLog, text, severity));
		assert.deepStrictEqual(fileSystem.writes, files.map(file => file.path));
		assert.ok(fileSystem.writes.every(path => path.startsWith('build/')));
		const log = output.get(BottomPanelView.BuildLog).map(entry => entry.text);
		assert.strictEqual(log.length, files.length + 2);
		assert.ok(log.some(text => text.includes('compose.yml')));
		assert.ok(log[log.length - 1].includes('does not run'));
		assert.strictEqual(fileSystem.files.get('build/output/application/functions/linear.ts'), 'program', 'included Application code is copied from the Working Directory');
		assert.deepStrictEqual(Object.keys(fileSystem).sort(), ['files', 'writes'], 'the file system seam offers exists / write / copy only');
	});

	test('a path outside build/ rejects the plan and writes nothing', async () => {
		const fileSystem = new FakeFileSystem();
		const output = new BottomPanelOutput();
		const files = [...plan(), { path: 'functions/evil.ts', content: 'x', scaffold: false }, { path: 'build/../escape.txt', content: 'x', scaffold: false }];
		await assert.rejects(() => writeBuildExport(files, fileSystem, (text, severity) => output.append(BottomPanelView.BuildLog, text, severity)), /outside the build directory/);
		assert.strictEqual(fileSystem.writes.length, 0);
		assert.strictEqual(output.get(BottomPanelView.BuildLog)[0].severity, BottomPanelSeverity.Error);
	});

	test('an existing Scaffold file rejects the plan before any write; Derived Output files are regenerated', async () => {
		const files = plan();
		const scaffold = files.find(file => file.scaffold)!;
		const derived = files.find((file): file is IBuildExportGeneratedFile => !file.scaffold && !isBuildExportApplicationCodeFile(file))!;
		const rejected = new FakeFileSystem({ [scaffold.path]: 'user edited' });
		await assert.rejects(() => writeBuildExport(files, rejected, () => { }), /already exists/);
		assert.strictEqual(rejected.writes.length, 0);
		assert.strictEqual(rejected.files.get(scaffold.path), 'user edited');
		const regenerated = new FakeFileSystem({ [derived.path]: 'old', 'functions/linear.ts': 'program' });
		await writeBuildExport(files, regenerated, () => { });
		assert.strictEqual(regenerated.files.get(derived.path), derived.content);
	});

	test('Raw Data row checklists share one kind-fixed Marker; table identity is the item, and no Marker repeats', () => {
		const surface = new BuildExportConfigurationModel(authoring(), createDeployTemplateRegistry([]));
		const sections = surface.checklistSections();
		const markers = sections.map(section => section.marker);
		assert.strictEqual(new Set(markers).size, markers.length, 'one Marker per checklist within the Surface');
		assert.ok(markers.every(marker => !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(marker)), 'Markers never contain a UUID');
		const rows = sections.find(section => section.marker === 'build.export.rows')!;
		assert.deepStrictEqual(rows.groups!.map(group => [group.id, group.items.map(item => item.id)]), [[PLAYER, [ROW1]]]);

		const twoTables = authoring();
		const second = '00000000-0000-4000-8000-0000000000a2';
		const copy = { ...twoTables, tables: [...twoTables.tables, createTableRegistryEntry({ uuid: second, index: 1, schema: LogicalNamespace.Items, name: 'enemy', columns: [], created_at: NOW })], rawData: [...twoTables.rawData, { table_uuid: second, rows: [] }] };
		const multi = new BuildExportConfigurationModel(copy, createDeployTemplateRegistry([])).checklistSections();
		assert.deepStrictEqual(multi.map(section => section.marker), markers, 'more tables do not add Markers');
		assert.deepStrictEqual(multi.find(section => section.marker === 'build.export.rows')!.groups!.map(group => group.id), [PLAYER, second]);
	});

	test('a single resolvable Target is shown read-only; two or more are selectable and reflected in the configuration', () => {
		const single = model();
		assert.deepStrictEqual(single.buildTargetDisplay(), { value: POSTGRESQL_WEB_APPLICATION_OUTPUT, choices: [POSTGRESQL_WEB_APPLICATION_OUTPUT], selectable: false });
		assert.strictEqual(single.runtimeStorageTargetDisplay().selectable, false);
		assert.strictEqual(single.runtimeStorageTargetDisplay().value, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE);

		const targets = new Map<string, readonly string[]>([[POSTGRESQL_WEB_APPLICATION_OUTPUT, [POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE, 'alt runtime']], ['Other Output', ['other runtime']]]);
		const multi = new BuildExportConfigurationModel(authoring(), createDeployTemplateRegistry([]), targets);
		assert.strictEqual(multi.buildTargetDisplay().selectable, true);
		assert.deepStrictEqual(multi.runtimeStorageTargetDisplay().choices, [POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE, 'alt runtime']);
		multi.selectRuntimeStorageTarget('alt runtime');
		assert.strictEqual(multi.configuration().runtime_storage_target, 'alt runtime');
		multi.selectBuildTarget('Other Output');
		assert.strictEqual(multi.configuration().build_target, 'Other Output');
		assert.strictEqual(multi.configuration().runtime_storage_target, 'other runtime');
		assert.throws(() => multi.selectBuildTarget('Unknown'));
		assert.throws(() => multi.selectRuntimeStorageTarget(POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE));
	});

	function walk(nodes: readonly IBuildSurfaceNode[], visit: (node: IBuildSurfaceNode) => void): void {
		for (const node of nodes) {
			visit(node);
			walk(node.children ?? [], visit);
		}
	}

	function surfaceNodes(surface: BuildExportConfigurationModel): IBuildSurfaceNode[] {
		return [
			...targetSurfaceNodes('build.export.build-target', 'Build Target', surface.buildTargetDisplay()),
			...targetSurfaceNodes('build.export.runtime-storage-target', 'Runtime / Storage Target', surface.runtimeStorageTargetDisplay()),
			...surface.checklistSections().flatMap(section => checklistSurfaceNodes(section)),
		];
	}

	test('the structure the Surface mounts has unique container Markers, table uuid as data-pae-item, and no UUID in Markers or text', () => {
		const second = '00000000-0000-4000-8000-0000000000a2';
		const base = authoring();
		const copy = { ...base, tables: [...base.tables, createTableRegistryEntry({ uuid: second, index: 1, schema: LogicalNamespace.Items, name: 'enemy', columns: [], created_at: NOW })], rawData: [...base.rawData, { table_uuid: second, rows: [{ uuid: '00000000-0000-4000-8000-0000000000b2', values: {} }] }] };
		const nodes = surfaceNodes(new BuildExportConfigurationModel(copy, createDeployTemplateRegistry([])));
		const containers: string[] = [];
		const items: string[] = [];
		let rowGroups: string[] = [];
		walk(nodes, node => {
			const marker = node.attrs?.['data-pae-marker'] as string | undefined;
			if (marker !== undefined) {
				assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-/.test(marker), 'Marker without UUID');
				(/\.(item|toggle|state)$/.test(marker) ? items : containers).push(marker);
			}
			if (node.text !== undefined) {
				assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-/.test(node.text) || node.tag === 'span', 'UUID is not shown as heading / text');
			}
		});
		assert.strictEqual(new Set(containers).size, containers.length, 'no container Marker repeats in the Surface');
		assert.strictEqual(containers.filter(marker => marker === 'build.export.rows').length, 1, 'one rows Marker for several tables');
		const rows = nodes.flatMap(node => [node, ...(node.children ?? [])]).find(node => node.attrs?.['data-pae-marker'] === 'build.export.rows')!;
		rowGroups = rows.children!.map(group => group.attrs!['data-pae-item'] as string);
		assert.deepStrictEqual(rowGroups, [PLAYER, second], 'each table is identified by data-pae-item, not by a Marker');
		assert.ok(rows.children!.every(group => group.attrs!['data-pae-marker'] === undefined));
		assert.ok(items.every(marker => marker.startsWith('build.export.') && /\.(item|toggle|state)$/.test(marker)));
	});

	test('each checklist item Control carries the kind Marker and the item Identity; state is reflected as data-pae-state', () => {
		const surface = new BuildExportConfigurationModel(authoring(), createDeployTemplateRegistry([]));
		surface.setRowExcluded(ROW1, true);
		const nodes = surfaceNodes(surface);
		const items: IBuildSurfaceNode[] = [];
		walk(nodes, node => {
			if ((node.attrs?.['data-pae-marker'] as string | undefined)?.endsWith('.item')) {
				items.push(node);
			}
		});
		assert.ok(items.length > 0);
		for (const item of items) {
			const marker = item.attrs!['data-pae-marker'] as string;
			const section = marker.slice(0, -'.item'.length);
			const id = item.attrs!['data-pae-item'];
			const controls: IBuildSurfaceNode[] = [];
			walk(item.children ?? [], node => { if (node.attrs?.['data-pae-marker'] !== undefined) { controls.push(node); } });
			const toggle = controls.find(node => node.attrs!['data-pae-marker'] === `${section}.toggle`)!;
			const state = controls.find(node => node.attrs!['data-pae-marker'] === `${section}.state`)!;
			assert.deepStrictEqual([toggle.tag, toggle.attrs!.type, toggle.attrs!['data-pae-item']], ['input', 'checkbox', id], `${section} toggle has the item identity`);
			assert.deepStrictEqual(toggle.action, { kind: 'toggle', marker: section, id }, 'the toggle action is unchanged');
			assert.strictEqual(state.attrs!['data-pae-item'], id);
			assert.strictEqual(state.attrs!['data-pae-state'], state.text, 'data-pae-state reflects the displayed state');
			assert.strictEqual(toggle.attrs!.checked, state.text === BuildItemState.Included);
		}
		const rowState: IBuildSurfaceNode[] = [];
		walk(nodes, node => { if (node.attrs?.['data-pae-marker'] === 'build.export.rows.state' && node.attrs['data-pae-item'] === ROW1) { rowState.push(node); } });
		assert.strictEqual(rowState.length, 1);
		assert.strictEqual(rowState[0].attrs!['data-pae-state'], BuildItemState.Excluded);
		assert.ok(String(rowState[0].attrs!.title).length > 0, 'Excluded keeps its explanation title');
		assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-/.test(String(rowState[0].attrs!.title)) && !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(rowState[0].text!), 'no UUID in the displayed state / title');
	});

	test('Build Validation diagnostics are mounted one per entry with the kind-fixed build.export.diagnostic Marker', () => {
		const surface = model();
		surface.selectTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
		surface.outputPath = '';
		const preview = surface.preview([]);
		assert.strictEqual(preview.valid, false);
		const nodes = diagnosticSurfaceNodes(preview.report.diagnostics);
		assert.ok(nodes.length > 0);
		assert.deepStrictEqual(nodes.map(node => node.text), [...preview.report.diagnostics]);
		assert.ok(nodes.every(node => node.attrs!['data-pae-marker'] === 'build.export.diagnostic' && node.attrs!.class === 'pae-error' && node.attrs!['data-pae-item'] === undefined));
		assert.deepStrictEqual(diagnosticSurfaceNodes([]), []);
	});

	test('the Target node is a read-only value for one Target and a select with the candidates for two or more, whose action updates the configuration', () => {
		const single = surfaceNodes(model());
		const readOnly = single.find(node => node.attrs?.['data-pae-marker'] === 'build.export.build-target')!;
		assert.deepStrictEqual([readOnly.tag, readOnly.text, readOnly.action], ['p', POSTGRESQL_WEB_APPLICATION_OUTPUT, undefined]);
		assert.ok(!single.some(node => node.tag === 'select'));

		const targets = new Map<string, readonly string[]>([[POSTGRESQL_WEB_APPLICATION_OUTPUT, [POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE, 'alt runtime']]]);
		const multi = new BuildExportConfigurationModel(authoring(), createDeployTemplateRegistry([]), targets);
		const select = surfaceNodes(multi).find(node => node.tag === 'select')!;
		assert.deepStrictEqual(select.action, { kind: 'select-target', marker: 'build.export.runtime-storage-target' });
		assert.deepStrictEqual(select.children!.map(option => [option.attrs!.value, option.attrs!.selected]), [[POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE, true], ['alt runtime', false]]);
		multi.selectRuntimeStorageTarget('alt runtime');
		assert.strictEqual(multi.configuration().runtime_storage_target, 'alt runtime');
		const after = surfaceNodes(multi).find(node => node.tag === 'select')!;
		assert.deepStrictEqual(after.children!.map(option => option.attrs!.selected), [false, true]);
	});
});
