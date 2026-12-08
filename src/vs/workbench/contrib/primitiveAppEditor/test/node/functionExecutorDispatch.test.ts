/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Executor Dispatch and Registry Conformance (function.executor-dispatch-conformance)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (18. Executor Dispatch, 15. Registry Conformance,
 *  30. Function Definition Declaration); boundary: 22. Load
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
import { editorDdlResources } from '../../common/editorDdlResources.js';
import { FunctionBindingService } from '../../common/functionBinding.js';
import { createFunctionPrimitiveExecutorCatalog } from '../../common/functionPrimitive.js';
import { FunctionDeclarationRejectReason } from '../../common/functionProgramScan.js';
import { createFunctionRegistryEntry, getFunctionRegistryInsert, readFunctionRegistry } from '../../common/functionRegistry.js';
import { ProjectOpenSession, ProjectOpenState } from '../../common/projectOpenSession.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { RawDataService } from '../../common/rawData.js';
import { RegistryService } from '../../common/registryService.js';
import { loadRuntimeExecutionPlan } from '../../common/runtimeExecutionPlan.js';
import { RuntimeLoop } from '../../common/runtimeLoop.js';
import { TableColumnKind } from '../../common/tableRegistry.js';
import { ProjectSqliteDatabaseFactory } from '../../node/projectSqliteDatabase.js';

const PLAYER = '00000000-0000-4000-8000-0000000000a2';
const SPEED = '00000000-0000-4000-8000-0000000000c1';
const ROW = '00000000-0000-4000-8000-0000000000b1';
const BIND = '00000000-0000-4000-8000-0000000000d1';
const LEGACY = '00000000-0000-4000-8000-0000000000f9';
const now = () => new Date('2026-12-07T00:00:00Z');
const address = { table_uuid: PLAYER, row_uuid: ROW, column_uuid: SPEED };

/** A conforming Linear Declaration whose Registry name (Human Identifier) differs from its executor. */
const playerSpeed = {
	name: 'player_speed',
	label: 'Player Speed',
	executor: 'Linear',
	input: [{ name: 'x', kind: 'double' }],
	constructor: [{ name: 'subtract_b', kind: 'bool' }],
	parameters: [{ name: 'b', kind: 'double', default: 1 }, { name: 'a', kind: 'double', default: 3 }],
	output: { kind: 'double' },
};

suite('Primitive App Editor - Executor Dispatch through Declaration Scan -> Execution Plan -> Runtime frame', () => {
	const disposables = new DisposableStore();
	const catalog = createFunctionPrimitiveExecutorCatalog();
	let fileService: FileService;
	let tempRoot: string;
	let root: URI;
	let session: ProjectOpenSession;

	setup(async () => {
		fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-fdispatch-'));
		root = URI.file(join(tempRoot, 'game'));
		session = new ProjectOpenSession(fileService, new ProjectSqliteDatabaseFactory(), editorDdlResources, catalog);
	});

	teardown(async () => {
		await session.close();
		disposables.clear();
		await fs.rm(tempRoot, { recursive: true, force: true });
	});

	ensureNoDisposablesAreLeakedInTestSuite();

	async function writeDeclaration(path: string, content: unknown): Promise<void> {
		const file = join(tempRoot, 'game', 'functions', ...path.split('/'));
		await fs.mkdir(join(file, '..'), { recursive: true });
		await fs.writeFile(file, JSON.stringify(content, undefined, '\t'));
	}

	async function seedPlayer(): Promise<void> {
		await new RegistryService(session.database!).create({
			uuid: PLAYER, index: 0, schema: LogicalNamespace.Items, name: 'player', label: 'Player',
			columns: [{ uuid: SPEED, index: 0, name: 'speed', label: 'Speed', kind: TableColumnKind.Double, not_null: false, writable: true, searchable: true }],
		});
		await new RawDataService(session.database!).insert(PLAYER, { uuid: ROW, speed: 2 });
	}

	async function bind(functionUuid: string): Promise<void> {
		await new FunctionBindingService(session.database!, catalog, { now }).insert({
			uuid: BIND, index: 0, function: { uuid: functionUuid }, constructor: {}, execution: { kind: 'tick' },
			inputs: { x: { source: 'state', address } }, target: { address, merge: { kind: 'overwrite' } },
		});
	}

	async function storeLegacy(name: string, overrides: Record<string, unknown>): Promise<void> {
		const entry = createFunctionRegistryEntry({ ...playerSpeed, uuid: LEGACY, index: 9, name, label: undefined, ...overrides } as never, undefined, now);
		const insert = getFunctionRegistryInsert(entry, catalog);
		await session.database!.run(insert.sql, insert.params);
	}

	test('name: player_speed, executor: Linear executes Linear in a Runtime frame', async () => {
		await writeDeclaration('player_speed.function.json', playerSpeed);
		const state = await session.open(root);
		assert.strictEqual(state.state, ProjectOpenState.Ready);
		assert.deepStrictEqual(state.functionScan?.diagnostics, []);
		const [entry] = await readFunctionRegistry(session.database!, catalog);
		assert.deepStrictEqual([entry.name, entry.executor, entry.source], ['player_speed', 'Linear', 'functions/player_speed.function.json']);

		await seedPlayer();
		await bind(entry.uuid);
		const { state: runtime, plan } = await loadRuntimeExecutionPlan(session.database!, catalog);
		assert.deepStrictEqual(plan.map(step => [step.instance.name, step.instance.executor]), [['player_speed', 'Linear']]);
		// subtract_b has no Registry default: the Code Primitive default (false) is used.
		assert.deepStrictEqual(plan[0].instance.constructor_values, { subtract_b: false });
		assert.deepStrictEqual(plan[0].instance.parameter_defaults, { b: 1, a: 3 });

		// Linear with the Registry defaults: a = 3, b = 1 -> 3 * 2 + 1 = 7, then 3 * 7 + 1 = 22.
		const loop = new RuntimeLoop(runtime, plan);
		loop.step({ time: 1, progress: 0 });
		assert.strictEqual(runtime.entities.get(ROW)!.properties.get(SPEED), 7);
		assert.strictEqual(runtime.functions.get(BIND)!.output, 7);
		loop.step({ time: 2, progress: 0 });
		assert.strictEqual(runtime.entities.get(ROW)!.properties.get(SPEED), 22);
	});

	test('Function Scan rejects a non-conforming Declaration as contract mismatch without failing Project Open', async () => {
		await writeDeclaration('player_speed.function.json', playerSpeed);
		await writeDeclaration('broken_speed.function.json', { ...playerSpeed, name: 'broken_speed', output: { kind: 'int' } });
		await writeDeclaration('loose_save.function.json', { name: 'loose_save', executor: 'Save', input: [{ name: 'data', kind: 'json' }], parameters: [], output: { kind: 'bool' } });
		const state = await session.open(root);
		assert.strictEqual(state.state, ProjectOpenState.Ready, 'a contract mismatch never fails Project Open');
		assert.deepStrictEqual(state.functionScan?.diagnostics.map(diagnostic => [diagnostic.name, diagnostic.reason]), [
			['broken_speed', FunctionDeclarationRejectReason.ContractMismatch],
			['loose_save', FunctionDeclarationRejectReason.ContractMismatch],
		]);
		assert.match(state.functionScan!.diagnostics[0].message, /output: kind 'int' does not match the Code Primitive kind 'double'/);
		assert.match(state.functionScan!.diagnostics[1].message, /parameters 'key' of the Code Primitive is missing/);
		assert.deepStrictEqual((await readFunctionRegistry(session.database!, catalog)).map(entry => entry.name), ['player_speed'], 'a rejected Declaration is not registered');
	});

	test('a stored non-conforming entry rejects Runtime Load only when a Function Binding references it', async () => {
		await session.open(root);
		await seedPlayer();
		await storeLegacy('legacy_speed', { parameters: [{ name: 'a', kind: 'double', default: 'fast' }, { name: 'b', kind: 'double' }] });
		await session.close();

		// Unreferenced: Project Open and Runtime Load are not failed.
		const reopened = await session.open(root);
		assert.strictEqual(reopened.state, ProjectOpenState.Ready);
		assert.deepStrictEqual(reopened.registry?.functions.map(entry => entry.name), ['legacy_speed']);
		assert.deepStrictEqual((await loadRuntimeExecutionPlan(session.database!, catalog)).plan, []);

		// Referenced by a Function Binding: Runtime Load (Execution Plan) rejects.
		await bind(LEGACY);
		await assert.rejects(loadRuntimeExecutionPlan(session.database!, catalog), /function 'legacy_speed': contract mismatch with Code Primitive 'Linear' \(parameters 'a': default "fast" is not a double value\)/);
	});
});
