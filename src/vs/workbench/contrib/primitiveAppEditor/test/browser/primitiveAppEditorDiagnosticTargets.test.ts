/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Diagnostic Target Display on the Debug Viewer, the Bottom Panel and the Build Surface (editor.diagnostic-target-display)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (14. Diagnostic Target Display)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { timeout } from '../../../../../base/common/async.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { PrimitiveAppEditorInput } from '../../browser/primitiveAppEditorEditorInput.js';
import { DebugViewerDatabase, IDebugViewerLoad, renderDebugViewer, renderEditorSurface } from '../../browser/primitiveAppEditorSurfaces.js';
import { BuildConfigurationStore, buildConfigurationInventory } from '../../common/buildConfigurationPersistence.js';
import { IBuildAuthoringData } from '../../common/buildValidation.js';
import { DataEditorSelection, DataEditorTarget } from '../../common/dataEditor.js';
import { DEBUG_VIEWER_MARKERS, DebugViewerOutputOwnership } from '../../common/debugViewer.js';
import { BUILTIN_DEPLOY_TEMPLATE_ID, createDeployTemplateRegistry, DeployHost } from '../../common/deployProjection.js';
import { EnumRegistryIndex } from '../../common/enumRegistry.js';
import { createFunctionBindingEntry } from '../../common/functionBinding.js';
import { createFunctionPrimitiveExecutorCatalog, linearDefinition, toFunctionRegistryEntryInput } from '../../common/functionPrimitive.js';
import { createFunctionRegistryEntry } from '../../common/functionRegistry.js';
import { IPrimitiveAppEditorService } from '../../common/primitiveAppEditorService.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { RendererRuntime } from '../../common/rendererRuntime.js';
import { BuildStatusProjection } from '../../common/runtimeBuildStatus.js';
import { IRuntimeFrameInput, RuntimeLoop } from '../../common/runtimeLoop.js';
import { RuntimeOutputProducer } from '../../common/runtimeOutput.js';
import { createRuntimeState, setRuntimeEntity } from '../../common/runtimeState.js';
import { SchemaReleaseDecisionDraft } from '../../common/schemaReleaseSurface.js';
import { createTableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';
import { BottomPanelOutput, BottomPanelSeverity, BottomPanelView, WorkbenchViewsModel } from '../../common/workbenchViews.js';

const ENEMY = 'a1000000-0000-4000-8000-000000000000';
const ROW = 'b1000000-0000-4000-8000-000000000000';
const NAME = 'c1000000-0000-4000-8000-000000000000';
const HP = 'c2000000-0000-4000-8000-000000000000';
const FN = 'f1000000-0000-4000-8000-000000000000';
const BINDING = '91000000-0000-4000-8000-000000000000';
const MISSING = '99000000-0000-4000-8000-000000000000';
const now = () => new Date('2026-12-25T00:00:00Z');

const address = { table_uuid: ENEMY, row_uuid: ROW, column_uuid: HP };
const tables = [createTableRegistryEntry({
	uuid: ENEMY, index: 0, schema: LogicalNamespace.Items, name: 'enemy', label: 'Enemy',
	columns: [
		{ uuid: NAME, index: 0, name: 'name', label: 'Name', kind: TableColumnKind.Text, not_null: false, writable: true, searchable: true },
		{ uuid: HP, index: 1, name: 'hp', label: 'HP', kind: TableColumnKind.Double, not_null: false, writable: true, searchable: true },
	],
}, undefined, now)];
const functions = [createFunctionRegistryEntry({ uuid: FN, ...toFunctionRegistryEntryInput(linearDefinition, 0), label: 'Damage' }, undefined, now)];
const bindings = [createFunctionBindingEntry({
	uuid: BINDING, index: 0, function: { uuid: FN }, constructor: {}, execution: { kind: 'tick', contexts: ['backend'] },
	inputs: { x: { source: 'state', address } }, target: { address, merge: { kind: 'overwrite' } },
}, undefined, now)];

suite('PrimitiveAppEditor Diagnostic Target Display', () => {
	const disposables = ensureNoDisposablesAreLeakedInTestSuite();

	async function debugViewer(load: Partial<IDebugViewerLoad>, stepError?: string) {
		const state = createRuntimeState();
		setRuntimeEntity(state, ENEMY, ROW, { [NAME]: 'Goblin', [HP]: 5 });
		const output = new BottomPanelOutput();
		const loop = new RuntimeLoop(state, []);
		if (stepError !== undefined) {
			// The reject itself is the Runtime's; here only its text matters. An unknown Persistence Result rejects the frame.
			const step = loop.step.bind(loop);
			loop.step = (frame: IRuntimeFrameInput) => step({ ...frame, persistence: [{ binding_uuid: stepError, operation: 'save', key: 'slot', status: 'ok' }] } as IRuntimeFrameInput);
		}
		const appEditor = {
			session: { database: {} as DebugViewerDatabase }, views: { selection: new DataEditorSelection() }, output,
			connectRuntimeOutput: (...[runtime, registry, describe]: Parameters<IPrimitiveAppEditorService['connectRuntimeOutput']>) =>
				new RuntimeOutputProducer(runtime, registry, output, undefined, describe),
		} as unknown as IPrimitiveAppEditorService;
		const parent = document.createElement('div');
		const context = { tables, enums: new EnumRegistryIndex([]), enumEntries: [], relations: [], functions, renderers: [], assets: [], functionBindings: bindings, rendererBindings: [] };
		await renderDebugViewer(parent, appEditor, () => Promise.resolve(context), new DebugViewerOutputOwnership<RuntimeOutputProducer>(),
			() => Promise.resolve({ state, loop, rendering: undefined, diagnostics: [], ...load }));
		return { parent, output, errors: () => [...parent.querySelectorAll('.pae-error')].map(element => element.textContent).filter(text => text) };
	}

	test('Debug Viewer: Load and Renderer errors keep their text and show the display names', async () => {
		const plan = `Runtime Load rejected: binding '${BINDING}': input 'x' has no function_dependency`;
		const unresolved = `Renderer Load rejected: asset_registry has no asset '${MISSING}'`;
		const canvas = `target ${ENEMY}/${ROW}/${HP}: not a number`;
		const { errors } = await debugViewer({
			loop: undefined, diagnostics: [plan, unresolved],
			rendering: { bindings: [], project: () => { throw new Error(canvas); } } as unknown as RendererRuntime,
		});
		assert.deepStrictEqual(errors(), [
			`${plan} (91000000: Damage)`,
			unresolved,
			`${canvas} (a1000000/b1000000/c2000000: Enemy · Goblin · HP)`,
		]);
	});

	test('a frame reject shows the same text on the Debug Viewer and in the Bottom Panel Diagnostics; the state is unchanged', async () => {
		const { parent, output, errors } = await debugViewer({}, BINDING);
		parent.querySelector<HTMLElement>(`[data-pae-marker="${DEBUG_VIEWER_MARKERS.previewStep}"]`)!.click();
		const diagnostics = output.get(BottomPanelView.Diagnostics);
		assert.deepStrictEqual(diagnostics.map(entry => entry.severity), [BottomPanelSeverity.Error]);
		assert.ok(diagnostics[0].text.includes(`persistence result for '${BINDING}' does not name`), diagnostics[0].text);
		assert.ok(diagnostics[0].text.endsWith(' (91000000: Damage)'), diagnostics[0].text);
		assert.deepStrictEqual(errors(), [diagnostics[0].text]);
		assert.deepStrictEqual(output.get(BottomPanelView.RuntimeState).map(entry => entry.text), ['Frame 1 rejected; Runtime State unchanged']);
	});

	test('Build / Export Surface: a Build Validation failure keeps its text and shows the display names', async () => {
		const authoring: IBuildAuthoringData = {
			tables, enums: [], relations: [], functions, bindings, dependencies: [], renderers: [], rendererBindings: [], assets: [],
			rawData: [{ table_uuid: ENEMY, rows: [{ uuid: ROW, values: { [NAME]: 'Goblin', [HP]: 5 } }] }],
			workingDirectoryPaths: ['functions/linear.ts'], executorCatalog: createFunctionPrimitiveExecutorCatalog(),
		};
		const store = disposables.add(new BuildConfigurationStore());
		store.reset({ path: 'build.configuration.json', read: () => Promise.resolve(undefined), write: () => Promise.resolve() });
		await store.sync(buildConfigurationInventory(authoring));
		await store.change({ kind: 'deploy', deploy: { template_id: BUILTIN_DEPLOY_TEMPLATE_ID, host: DeployHost.Linux } });
		await store.change({ kind: 'row', ref: ROW, excluded: true });
		const appEditor = {
			session: { database: {} }, views: new WorkbenchViewsModel(), output: new BottomPanelOutput(),
			buildStatus: disposables.add(new BuildStatusProjection()), schemaReleaseDecisions: new SchemaReleaseDecisionDraft(),
			getResolverServices: () => ({}), loadResolveContext: () => Promise.resolve({}), loadBuildAuthoringData: () => Promise.resolve(authoring),
			loadBuildConfiguration: () => Promise.resolve(store), getDeployTemplateRegistry: () => createDeployTemplateRegistry([]),
			listOutputFiles: () => Promise.resolve([]), onDidChangeDeployTemplates: () => ({ dispose: () => { } }),
		} as unknown as IPrimitiveAppEditorService;
		const parent = document.createElement('div');
		await renderEditorSurface(parent, { target: DataEditorTarget.BuildExport } as PrimitiveAppEditorInput, appEditor);
		await timeout(0);
		const texts = [...parent.querySelectorAll('[data-pae-marker="build.export.diagnostic"]')].map(element => element.textContent);
		assert.strictEqual(texts.length, 1);
		assert.ok(texts[0]?.includes(`row '${ROW}' of table '${ENEMY}' is excluded by the Build Target Filter`), JSON.stringify(texts));
		assert.ok(texts[0]?.endsWith(' (91000000: Damage; b1000000: Enemy · Goblin; a1000000: Enemy)'), JSON.stringify(texts));
	});
});
