/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Bottom Panel runtime output connection of the service (workbench.runtime-output)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (14. Bottom Panel Output), App Editer.md (39. Bottom Panel)
 *  Boundary: App Editer.md (39. Views State Consistency)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { VSBuffer } from '../../../../../base/common/buffer.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { joinPath } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IDialogService } from '../../../../../platform/dialogs/common/dialogs.js';
import { FileService } from '../../../../../platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '../../../../../platform/files/common/inMemoryFilesystemProvider.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import { IQuickInputService } from '../../../../../platform/quickinput/common/quickInput.js';
import { IUserDataProfilesService } from '../../../../../platform/userDataProfile/common/userDataProfile.js';
import { IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { IViewsService } from '../../../../services/views/common/viewsService.js';
import { PrimitiveAppEditorService } from '../../browser/primitiveAppEditorService.js';
import { BuildExportConfigurationModel } from '../../common/buildExportConfiguration.js';
import { EnumRegistryIndex } from '../../common/enumRegistry.js';
import { createFunctionPrimitiveExecutorCatalog } from '../../common/functionPrimitive.js';
import { FunctionDeclarationHistories, scanFunctions } from '../../common/functionProgramScan.js';
import { ProjectOpenState } from '../../common/projectOpenSession.js';
import { UnavailableProjectSqliteDatabaseFactory } from '../../common/projectSqliteService.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { IResolverServices } from '../../common/resolver.js';
import { createTableRegistryEntry } from '../../common/tableRegistry.js';
import { RuntimeLoop } from '../../common/runtimeLoop.js';
import { createRuntimeState } from '../../common/runtimeState.js';
import { IClipboardService } from '../../../../../platform/clipboard/common/clipboardService.js';
import { TestConfigurationService } from '../../../../../platform/configuration/test/common/testConfigurationService.js';
import { BottomPanelSeverity, BottomPanelView } from '../../common/workbenchViews.js';
import { BuildStatus, RuntimeStatus } from '../../common/runtimeBuildStatus.js';

const runtimeViews = [BottomPanelView.RuntimeState, BottomPanelView.FunctionOutput, BottomPanelView.EventLog];

suite('PrimitiveAppEditor service - Bottom Panel runtime output connection', () => {
	const disposables = new DisposableStore();

	teardown(() => disposables.clear());

	ensureNoDisposablesAreLeakedInTestSuite();

	function createService(): PrimitiveAppEditorService {
		const fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new InMemoryFileSystemProvider())));
		const profiles = { defaultProfile: { globalStorageHome: URI.file('/user/globalStorage') } } as unknown as IUserDataProfilesService;
		const groups = { groups: [] } as unknown as IEditorGroupsService;
		return new PrimitiveAppEditorService(
			fileService, profiles, {} as IDialogService, {} as IQuickInputService,
			new UnavailableProjectSqliteDatabaseFactory(), {} as IEditorService, {} as IViewsService, groups, new TestConfigurationService(), {} as IClipboardService,
		);
	}

	/** A Runtime Loop with an empty Execution Plan: every frame writes one line to each runtime view. */
	const createLoop = () => new RuntimeLoop(createRuntimeState(), []);
	const runtimeEntries = (service: PrimitiveAppEditorService) => runtimeViews.map(view => service.output.get(view).map(entry => entry.text));

	test('a connected loop writes to the Bottom Panel; Project switch, Close and dispose disconnect every producer of the previous Project', async () => {
		const service = createService();
		try {
			// Project A (the open ends; this Workbench has no project.sqlite adapter).
			await service.session.open(URI.file('/projects/a'));
			const a = service.connectRuntimeOutput(createLoop(), []);
			const loopA = createLoop();
			const a2 = service.connectRuntimeOutput(loopA, []);
			loopA.step({ time: 1, progress: 0 });
			assert.deepStrictEqual(runtimeEntries(service), [['Frame 1: time 1, progress 0, 0 target(s) written'], ['Frame 1: no function executed'], ['Frame 1: no input or event']]);

			// Project switch: the Opening state change of Project B disconnects A's producers and clears the Bottom Panel.
			const opening = service.session.open(URI.file('/projects/b'));
			assert.strictEqual(service.session.state.state, ProjectOpenState.Opening);
			assert.deepStrictEqual([a.connected, a2.connected], [false, false]);
			assert.deepStrictEqual(runtimeEntries(service), [[], [], []]);
			assert.deepStrictEqual(service.output.get(BottomPanelView.Console).map(entry => entry.text), ['Opening project: b']);
			loopA.step({ time: 2, progress: 0 });
			assert.deepStrictEqual(runtimeEntries(service), [[], [], []], 'the previous Project\'s loop never writes to the Bottom Panel');
			await opening;

			// Close: the None state change disconnects B's producer and clears the Bottom Panel.
			const loopB = createLoop();
			const b = service.connectRuntimeOutput(loopB, []);
			loopB.step({ time: 1, progress: 0 });
			assert.strictEqual(service.output.get(BottomPanelView.RuntimeState).length, 1);
			await service.session.close();
			assert.strictEqual(service.session.state.state, ProjectOpenState.None);
			assert.strictEqual(b.connected, false);
			assert.deepStrictEqual(runtimeEntries(service), [[], [], []]);
			loopB.step({ time: 2, progress: 0 });
			assert.deepStrictEqual(runtimeEntries(service), [[], [], []]);

			// A producer disposed by its caller leaves the service; the others stay connected.
			const loopC = createLoop();
			const c = service.connectRuntimeOutput(loopC, []);
			const d = service.connectRuntimeOutput(createLoop(), []);
			d.dispose();
			loopC.step({ time: 1, progress: 0 });
			assert.deepStrictEqual([c.connected, d.connected, service.output.get(BottomPanelView.RuntimeState).length], [true, false, 1]);

			// Service dispose disconnects the remaining producers.
			service.dispose();
			assert.strictEqual(c.connected, false);
			loopC.step({ time: 2, progress: 0 });
			assert.strictEqual(service.output.get(BottomPanelView.RuntimeState).length, 1);
		} finally {
			service.dispose();
		}
	});
	test('Build Log: a Build failure keeps its text and adds the display names from the Authoring Data; other lines and the thrown error are unchanged (editor.diagnostic-target-display)', async () => {
		const service = createService();
		try {
			await service.session.open(URI.file('/projects/a'));
			const ENEMY = 'a1000000-0000-4000-8000-000000000000';
			const table = createTableRegistryEntry({ uuid: ENEMY, index: 0, schema: LogicalNamespace.Items, name: 'enemy', label: 'Enemy', columns: [] });
			// The open Project's database without rows: only the Registry snapshot names anything.
			const database = { transaction: () => Promise.resolve([]) };
			Object.defineProperty(service.session, 'database', { get: () => database });
			const reject = `Schema Release Validate: table '${ENEMY}' is rejected`;
			service.getResolverServices = () => ({
				database, rawData: { select: () => Promise.resolve([]) }, registry: { recordSchemaRelease: () => Promise.reject(new Error(reject)) },
			}) as unknown as IResolverServices;
			service.loadResolveContext = () => Promise.resolve({
				tables: [table], enums: new EnumRegistryIndex([]), enumEntries: [], relations: [], functions: [], renderers: [], assets: [], functionBindings: [], rendererBindings: [],
			});
			const authoring = await service.loadBuildAuthoringData();
			const configuration = new BuildExportConfigurationModel(authoring, service.getDeployTemplateRegistry()).configuration();
			await assert.rejects(service.exportBuild([], configuration), new Error(reject));
			await service.exportBuild([{ path: `build/app/${ENEMY}.txt`, content: 'x', scaffold: false }]);
			const lines = service.output.get(BottomPanelView.BuildLog).map(entry => entry.text);
			assert.strictEqual(lines[0], `${reject} (a1000000: Enemy)`);
			assert.ok(lines.includes(`Output: build/app/${ENEMY}.txt`), lines.join('\n'));
		} finally {
			service.dispose();
		}
	});

	test('Build Log: a Declaration created empty is one Info entry, an invalid one a Warning (function.declaration-new-file-notice)', async () => {
		const service = createService();
		try {
			const fileService = disposables.add(new FileService(new NullLogService()));
			disposables.add(fileService.registerProvider('file', disposables.add(new InMemoryFileSystemProvider())));
			const functions = URI.file('/projects/a/functions');
			const write = (name: string, content: string) => fileService.writeFile(joinPath(functions, name), VSBuffer.fromString(content));
			// The session scans a Ready Project only (no project.sqlite adapter here): the scan itself is the real one.
			let histories: FunctionDeclarationHistories = new Map();
			service.session.rescanFunctions = async () => {
				const scan = await scanFunctions(fileService, functions, [], createFunctionPrimitiveExecutorCatalog(), undefined, histories);
				histories = scan.histories;
				return scan;
			};
			const internals = service as unknown as { generation: number; rescanFunctions(generation: number): Promise<void> };
			const rescan = () => internals.rescanFunctions(internals.generation);
			const entries = () => service.output.get(BottomPanelView.BuildLog).map(entry => [entry.severity, entry.text]);

			await write('speed.function.json', '');
			await rescan();
			await rescan();
			const notice = [BottomPanelSeverity.Info, 'Function Declaration is empty and not registered yet: functions/speed.function.json'];
			assert.deepStrictEqual(entries(), [notice]);

			await write('speed.function.json', '[]');
			await rescan();
			assert.deepStrictEqual(entries(), [notice, [BottomPanelSeverity.Warning, 'Function Declaration rejected: functions/speed.function.json: Declaration must be a JSON object']]);
		} finally {
			service.dispose();
		}
	});

	test('Status Bar Runtime / Build status follow the connected loop and the Build / Export result; a Project switch resets them (workbench.status-bar-runtime-build)', async () => {
		const service = createService();
		try {
			await service.session.open(URI.file('/projects/a'));
			assert.deepStrictEqual([service.runtimeStatus.status, service.buildStatus.status], [RuntimeStatus.Stopped, BuildStatus.NotBuilt]);

			// Preview step of the connected (Debug Viewer) loop: Stopped -> Running -> Paused.
			const loop = createLoop();
			const producer = service.connectRuntimeOutput(loop, []);
			const runtime: RuntimeStatus[] = [];
			const listener = service.runtimeStatus.onDidChange(status => runtime.push(status));
			loop.step({ time: 1, progress: 0 });
			assert.deepStrictEqual(runtime, [RuntimeStatus.Running, RuntimeStatus.Paused]);
			// The producer disconnect (a new Debug Viewer render generation) stops projecting the loop.
			producer.dispose();
			assert.strictEqual(service.runtimeStatus.status, RuntimeStatus.Stopped);
			listener.dispose();

			// Build / Export Action results.
			service.buildStatus.reportValidation(false);
			assert.strictEqual(service.buildStatus.status, BuildStatus.Invalid);
			service.buildStatus.reportValidation(true);
			await service.exportBuild([{ path: 'build/app/index.txt', content: 'x', scaffold: false }]);
			assert.strictEqual(service.buildStatus.status, BuildStatus.Exported);
			await assert.rejects(service.exportBuild([{ path: 'outside.txt', content: 'x', scaffold: false }]));
			assert.strictEqual(service.buildStatus.status, BuildStatus.Failed);
			assert.ok(service.buildStatus.detail?.includes('outside.txt'));

			// Project switch: both reset.
			const stepped = createLoop();
			service.connectRuntimeOutput(stepped, []);
			stepped.step({ time: 1, progress: 0 });
			assert.strictEqual(service.runtimeStatus.status, RuntimeStatus.Paused);
			await service.session.open(URI.file('/projects/b'));
			assert.deepStrictEqual([service.runtimeStatus.status, service.buildStatus.status], [RuntimeStatus.Stopped, BuildStatus.NotBuilt]);
			stepped.step({ time: 2, progress: 0 });
			assert.strictEqual(service.runtimeStatus.status, RuntimeStatus.Stopped, 'the previous Project\'s loop is not projected');
		} finally {
			service.dispose();
		}
	});
});
