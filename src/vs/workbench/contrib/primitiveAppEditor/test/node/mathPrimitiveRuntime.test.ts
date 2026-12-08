/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Math Primitives in a Runtime frame (function.primitive-math)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Math Primitive); boundary: 17. Catalog Primitive Rules,
 *  15. Registry Conformance, 18. Executor Dispatch, 22. Execute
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
import { createFunctionPrimitiveExecutorCatalog, evaluateNoise, expDefinition, IFunctionPrimitiveDefinition, logisticDefinition, noiseDefinition, sinDefinition } from '../../common/functionPrimitive.js';
import { readFunctionRegistry } from '../../common/functionRegistry.js';
import { ProjectOpenSession, ProjectOpenState } from '../../common/projectOpenSession.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { RawDataService } from '../../common/rawData.js';
import { RegistryService } from '../../common/registryService.js';
import { loadRuntimeExecutionPlan } from '../../common/runtimeExecutionPlan.js';
import { RuntimeLoop } from '../../common/runtimeLoop.js';
import { TableColumnKind } from '../../common/tableRegistry.js';
import { ProjectSqliteDatabaseFactory } from '../../node/projectSqliteDatabase.js';

const PLAYER = '00000000-0000-4000-8000-0000000000a3';
const VALUE = '00000000-0000-4000-8000-0000000000c3';
const ROW = '00000000-0000-4000-8000-0000000000b3';
const BIND = '00000000-0000-4000-8000-0000000000d3';
const now = () => new Date('2026-12-08T00:00:00Z');
const address = { table_uuid: PLAYER, row_uuid: ROW, column_uuid: VALUE };

/** A Declaration of `definition` under a Registry name (Human Identifier) that differs from its executor, defaults omitted. */
function declaration(definition: IFunctionPrimitiveDefinition, name: string): unknown {
	const strip = (items: readonly { name: string; kind: string }[]) => items.map(item => ({ name: item.name, kind: item.kind }));
	return { name, executor: definition.executor, input: strip(definition.input), constructor: strip(definition.constructor), parameters: strip(definition.parameters), output: definition.output };
}

suite('Primitive App Editor - Math Primitives through Declaration Scan -> Function Binding -> Runtime frame', () => {
	const disposables = new DisposableStore();
	const catalog = createFunctionPrimitiveExecutorCatalog();
	let tempRoot: string;
	let root: URI;
	let session: ProjectOpenSession;

	setup(async () => {
		const fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-fmath-'));
		root = URI.file(join(tempRoot, 'game'));
		session = new ProjectOpenSession(fileService, new ProjectSqliteDatabaseFactory(), editorDdlResources, catalog);
	});

	teardown(async () => {
		await session.close();
		disposables.clear();
		await fs.rm(tempRoot, { recursive: true, force: true });
	});

	ensureNoDisposablesAreLeakedInTestSuite();

	/** Opens a project declaring `definition` as `name`, seeds value = `initial` and binds it (x = state value, tick, overwrite). */
	async function load(definition: IFunctionPrimitiveDefinition, name: string, initial: number, binding: { constructorValues?: Record<string, unknown>; parameters?: Record<string, unknown> } = {}) {
		const file = join(tempRoot, 'game', 'functions', `${name}.function.json`);
		await fs.mkdir(join(file, '..'), { recursive: true });
		await fs.writeFile(file, JSON.stringify(declaration(definition, name), undefined, '\t'));
		const opened = await session.open(root);
		assert.strictEqual(opened.state, ProjectOpenState.Ready);
		assert.deepStrictEqual(opened.functionScan?.diagnostics, [], 'the Declaration conforms to the Code Primitive');
		const [entry] = await readFunctionRegistry(session.database!, catalog);
		assert.deepStrictEqual([entry.name, entry.executor], [name, definition.executor]);

		await new RegistryService(session.database!).create({
			uuid: PLAYER, index: 0, schema: LogicalNamespace.Items, name: 'player', label: 'Player',
			columns: [{ uuid: VALUE, index: 0, name: 'value', label: 'Value', kind: TableColumnKind.Double, not_null: false, writable: true, searchable: true }],
		});
		await new RawDataService(session.database!).insert(PLAYER, { uuid: ROW, value: initial });
		const constants = Object.fromEntries(Object.entries(binding.parameters ?? {}).map(([key, value]) => [key, { source: 'constant', value }]));
		await new FunctionBindingService(session.database!, catalog, { now }).insert({
			uuid: BIND, index: 0, function: { uuid: entry.uuid }, constructor: binding.constructorValues ?? {}, execution: { kind: 'tick' },
			inputs: { x: { source: 'state', address } }, parameters: constants, target: { address, merge: { kind: 'overwrite' } },
		});
		const { state, plan } = await loadRuntimeExecutionPlan(session.database!, catalog);
		assert.deepStrictEqual(plan.map(step => [step.instance.name, step.instance.executor]), [[name, definition.executor]]);
		return { state, plan, loop: new RuntimeLoop(state, plan), value: () => state.entities.get(ROW)!.properties.get(VALUE) };
	}

	test('Sin with the Code Primitive defaults and constant parameters', async () => {
		const { plan, loop, value, state } = await load(sinDefinition, 'wave', Math.PI / 2, { parameters: { amplitude: 2, offset: 1 } });
		assert.deepStrictEqual(plan[0].instance.parameter_defaults, { amplitude: 1, frequency: 1, phase: 0, offset: 0 });
		loop.step({ time: 1, progress: 0 });
		assert.strictEqual(value(), 3);
		assert.strictEqual(state.functions.get(BIND)!.output, 3);
		loop.step({ time: 2, progress: 0 });
		assert.strictEqual(value(), 2 * Math.sin(3) + 1);
	});

	test('Logistic in a Runtime frame', async () => {
		const { loop, value } = await load(logisticDefinition, 'growth', 3, { parameters: { limit: 10, midpoint: 3 } });
		loop.step({ time: 1, progress: 0 });
		assert.strictEqual(value(), 5);
	});

	test('Exp: a finite frame commits, an overflowing frame is rejected and the Runtime State is unchanged', async () => {
		const { loop, value, state } = await load(expDefinition, 'boost', 700, { parameters: { k: 1 } });
		const errors: unknown[] = [];
		const unsubscribe = loop.onDidStep(event => { if (event.error) { errors.push(event.error); } });
		loop.step({ time: 1, progress: 0 });
		assert.strictEqual(value(), Math.exp(700));
		const output = state.functions.get(BIND)!.output;
		// e^(e^700) overflows: Evaluate fails -> the frame is rejected (atomic) without implicit completion.
		assert.throws(() => loop.step({ time: 2, progress: 0 }), /exp: result Infinity is not a finite double/);
		assert.strictEqual(value(), Math.exp(700));
		assert.strictEqual(state.functions.get(BIND)!.output, output);
		assert.strictEqual(loop.frames, 1);
		assert.strictEqual(errors.length, 1);
		unsubscribe();
	});

	test('Noise: the binding constructor seed is fixed by Constructor Bind and the output is deterministic', async () => {
		const { plan, loop, value } = await load(noiseDefinition, 'terrain', 0.5, { constructorValues: { seed: 42 }, parameters: { amplitude: 3 } });
		assert.deepStrictEqual(plan[0].instance.constructor_values, { seed: 42 });
		loop.step({ time: 1, progress: 0 });
		const first = evaluateNoise({ x: 0.5, seed: 42, amplitude: 3 });
		assert.strictEqual(value(), first);
		loop.step({ time: 2, progress: 0 });
		assert.strictEqual(value(), evaluateNoise({ x: first, seed: 42, amplitude: 3 }));
	});

	test('Noise: an out-of-range seed rejects the frame with the Runtime State unchanged', async () => {
		const { plan, loop, value } = await load(noiseDefinition, 'terrain', 0.5, { constructorValues: { seed: 2147483648 } });
		assert.deepStrictEqual(plan[0].instance.constructor_values, { seed: 2147483648 });
		assert.throws(() => loop.step({ time: 1, progress: 0 }), /noise: seed 2147483648 must be an integer/);
		assert.strictEqual(value(), 0.5);
		assert.strictEqual(loop.frames, 0);
	});
});
