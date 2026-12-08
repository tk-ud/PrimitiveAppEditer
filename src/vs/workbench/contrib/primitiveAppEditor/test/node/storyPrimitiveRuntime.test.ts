/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Story Primitives in Runtime frames (function.primitive-story)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Story Primitive); boundary: 17. Catalog Primitive Rules,
 *  19. Source, 21. Merge Dispatch, 22. Execute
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
import { FunctionBindingService, IFunctionBindingArgument } from '../../common/functionBinding.js';
import { FunctionDependencyService } from '../../common/functionDependency.js';
import { createFunctionPrimitiveExecutorCatalog } from '../../common/functionPrimitive.js';
import { IFunctionRegistryEntry, readFunctionRegistry } from '../../common/functionRegistry.js';
import { ProjectOpenSession, ProjectOpenState } from '../../common/projectOpenSession.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { RawDataService } from '../../common/rawData.js';
import { RegistryService } from '../../common/registryService.js';
import { loadRuntimeExecutionPlan } from '../../common/runtimeExecutionPlan.js';
import { RuntimeLoop } from '../../common/runtimeLoop.js';
import { TableColumnKind } from '../../common/tableRegistry.js';
import { ProjectSqliteDatabaseFactory } from '../../node/projectSqliteDatabase.js';

const STORY = '00000000-0000-4000-8000-0000000000a7';
const ROW = '00000000-0000-4000-8000-0000000000b7';
const LINES = '00000000-0000-4000-8000-0000000000f1';
const INDEX = '00000000-0000-4000-8000-0000000000f2';
const LINE = '00000000-0000-4000-8000-0000000000f3';
const OPTIONS = '00000000-0000-4000-8000-0000000000f4';
const SELECTION = '00000000-0000-4000-8000-0000000000f5';
const SELECTED = '00000000-0000-4000-8000-0000000000f6';
const FLAGS = '00000000-0000-4000-8000-0000000000f7';
const MET = '00000000-0000-4000-8000-0000000000f8';
const GREETING = '00000000-0000-4000-8000-0000000000f9';
const now = () => new Date('2026-12-08T00:00:00Z');
const at = (column: string) => ({ table_uuid: STORY, row_uuid: ROW, column_uuid: column });
const state = (column: string): IFunctionBindingArgument => ({ source: 'state', address: at(column) } as IFunctionBindingArgument);
const constant = (value: unknown): IFunctionBindingArgument => ({ source: 'constant', value } as IFunctionBindingArgument);
const output = (binding: string): IFunctionBindingArgument => ({ source: 'function_output', function_binding_uuid: binding } as IFunctionBindingArgument);
const bindingUuid = (index: number) => `00000000-0000-4000-8000-0000000004${String(index).padStart(2, '0')}`;

/** Function Definition Declarations (Registry name != executor, defaults omitted). */
const declarations = [
	{ name: 'say', executor: 'Dialogue', constructor: [], input: [{ name: 'lines', kind: 'json' }], parameters: [{ name: 'index', kind: 'double' }], output: { kind: 'text' } },
	{ name: 'pick', executor: 'Choice', constructor: [], input: [{ name: 'options', kind: 'json' }, { name: 'selection', kind: 'double' }], parameters: [], output: { kind: 'json' } },
	{ name: 'greet', executor: 'Branch', constructor: [], input: [{ name: 'condition', kind: 'bool' }], parameters: [{ name: 'when_true', kind: 'text' }, { name: 'when_false', kind: 'text' }], output: { kind: 'text' } },
	{ name: 'has_met', executor: 'Flag', constructor: [], input: [{ name: 'flags', kind: 'json' }], parameters: [{ name: 'name', kind: 'text' }], output: { kind: 'bool' } },
	{ name: 'advance', executor: 'Add', constructor: [], input: [{ name: 'value', kind: 'double' }], parameters: [{ name: 'amount', kind: 'double' }], output: { kind: 'double' } },
];

interface IBinding {
	readonly fn: string;
	readonly inputs: Record<string, IFunctionBindingArgument>;
	readonly parameters?: Record<string, IFunctionBindingArgument>;
	readonly target: string;
}

suite('Primitive App Editor - Story Primitives through Declaration Scan -> Function Binding -> Runtime frames', () => {
	const disposables = new DisposableStore();
	const catalog = createFunctionPrimitiveExecutorCatalog();
	let tempRoot: string;
	let session: ProjectOpenSession;
	let functions: Map<string, IFunctionRegistryEntry>;

	setup(async () => {
		const fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-fstory-'));
		session = new ProjectOpenSession(fileService, new ProjectSqliteDatabaseFactory(), editorDdlResources, catalog);
		await fs.mkdir(join(tempRoot, 'game', 'functions'), { recursive: true });
		for (const declaration of declarations) {
			await fs.writeFile(join(tempRoot, 'game', 'functions', `${declaration.name}.function.json`), JSON.stringify(declaration, undefined, '\t'));
		}
		const opened = await session.open(URI.file(join(tempRoot, 'game')));
		assert.strictEqual(opened.state, ProjectOpenState.Ready);
		assert.deepStrictEqual(opened.functionScan?.diagnostics, [], 'every Declaration conforms to its Code Primitive');
		functions = new Map((await readFunctionRegistry(session.database!, catalog)).map(entry => [entry.name, entry]));
		assert.strictEqual(functions.size, declarations.length);
		const column = (uuid: string, index: number, name: string, kind: TableColumnKind) => ({ uuid, index, name, label: name, kind, not_null: false, writable: true, searchable: true });
		await new RegistryService(session.database!).create({
			uuid: STORY, index: 0, schema: LogicalNamespace.Items, name: 'story', label: 'Story',
			columns: [
				column(LINES, 0, 'lines', TableColumnKind.Json), column(INDEX, 1, 'index', TableColumnKind.Double), column(LINE, 2, 'line', TableColumnKind.Text),
				column(OPTIONS, 3, 'options', TableColumnKind.Json), column(SELECTION, 4, 'selection', TableColumnKind.Double), column(SELECTED, 5, 'selected', TableColumnKind.Json),
				column(FLAGS, 6, 'flags', TableColumnKind.Json), column(MET, 7, 'met', TableColumnKind.Bool), column(GREETING, 8, 'greeting', TableColumnKind.Text),
			],
		});
	});

	teardown(async () => {
		await session.close();
		disposables.clear();
		await fs.rm(tempRoot, { recursive: true, force: true });
	});

	ensureNoDisposablesAreLeakedInTestSuite();

	async function load(initial: Record<string, unknown>, bindings: readonly IBinding[]) {
		await new RawDataService(session.database!).insert(STORY, { uuid: ROW, ...initial });
		const service = new FunctionBindingService(session.database!, catalog, { now });
		const uuids: string[] = [];
		for (const [index, binding] of bindings.entries()) {
			const uuid = bindingUuid(index);
			uuids.push(uuid);
			await service.insert({
				uuid, index, function: { uuid: functions.get(binding.fn)!.uuid }, constructor: {}, execution: { kind: 'tick' },
				inputs: binding.inputs, parameters: binding.parameters ?? {}, target: { address: at(binding.target), merge: { kind: 'overwrite' } },
			});
		}
		// function_output inputs are Edges of function_dependency (producer -> consumer input).
		const dependencies = new FunctionDependencyService(session.database!, { now });
		for (const [index, binding] of bindings.entries()) {
			for (const [name, argument] of Object.entries(binding.inputs)) {
				if (argument.source === 'function_output') {
					await dependencies.insert({ source_binding: { uuid: argument.function_binding_uuid! }, target_binding: { uuid: uuids[index] }, target_input: { name } });
				}
			}
		}
		const loaded = await loadRuntimeExecutionPlan(session.database!, catalog);
		const entity = () => loaded.state.entities.get(ROW)!.properties;
		return { ...loaded, uuids, loop: new RuntimeLoop(loaded.state, loaded.plan), get: (column: string) => entity().get(column) };
	}

	test('Dialogue selects the line at the progression index held in a Target and writes "" past the end (text target)', async () => {
		const script = ['Hello.', 'Who are you?', 'Farewell.'];
		const { loop, get, plan } = await load({ lines: script, index: 0, line: 'stale' }, [
			{ fn: 'say', inputs: { lines: state(LINES) }, parameters: { index: state(INDEX) }, target: LINE },
			// Story progression is an Application rule: here the Application advances the index Target by 1 per frame.
			{ fn: 'advance', inputs: { value: state(INDEX) }, parameters: { amount: constant(1) }, target: INDEX },
		]);
		assert.deepStrictEqual(plan.find(step => step.binding.uuid === bindingUuid(0))!.instance.parameter_defaults, { index: 0 }, 'absent default -> Code Primitive default');
		const lines: string[] = [];
		for (let frame = 1; frame <= 5; frame++) {
			loop.step({ time: frame, progress: 0 });
			lines.push(get(LINE) as string);
		}
		assert.deepStrictEqual(lines, ['Hello.', 'Who are you?', 'Farewell.', '', ''], 'index = length -> end of dialogue');
		assert.strictEqual(get(INDEX), 5);
		assert.deepStrictEqual(get(LINES), script, 'the Story Data Target is not changed');
	});

	test('Dialogue with the Code Primitive default index 0', async () => {
		const { loop, get } = await load({ lines: ['Only line.'], line: '' }, [
			{ fn: 'say', inputs: { lines: state(LINES) }, target: LINE },
		]);
		loop.step({ time: 1, progress: 0 });
		assert.strictEqual(get(LINE), 'Only line.');
	});

	test('Choice writes the selected option (json target, detached) and null when not selected', async () => {
		const options = [{ label: 'Fight', next: 3 }, { label: 'Run', next: 7 }];
		const { loop, get, state: runtime, uuids } = await load({ options, selection: 1, selected: { label: 'stale' } }, [
			{ fn: 'pick', inputs: { options: state(OPTIONS), selection: state(SELECTION) }, target: SELECTED },
		]);
		loop.step({ time: 1, progress: 0 });
		assert.deepStrictEqual(get(SELECTED), { label: 'Run', next: 7 });
		const produced = runtime.functions.get(uuids[0])!.output;
		assert.ok(Object.isFrozen(produced));
		assert.notStrictEqual(produced, get(SELECTED), 'the function output does not alias the Target');
		assert.notStrictEqual(get(SELECTED), (get(OPTIONS) as unknown[])[1], 'the selected Target does not alias the options Target');
		assert.deepStrictEqual(get(OPTIONS), options);
	});

	test('Choice out of range overwrites the json Target with null (not selected)', async () => {
		const { loop, get } = await load({ options: ['a', 'b'], selection: 2, selected: 'a' }, [
			{ fn: 'pick', inputs: { options: state(OPTIONS), selection: state(SELECTION) }, target: SELECTED },
		]);
		loop.step({ time: 1, progress: 0 });
		assert.strictEqual(get(SELECTED), null);
	});

	test('Flag reads the flags Target and Branch selects the greeting text through function_output', async () => {
		const { loop, get } = await load({ flags: { met_king: true, door_open: false }, met: false, greeting: '' }, [
			{ fn: 'has_met', inputs: { flags: state(FLAGS) }, parameters: { name: constant(' met_king ') }, target: MET },
			{ fn: 'greet', inputs: { condition: output(bindingUuid(0)) }, parameters: { when_true: constant('Welcome back.'), when_false: constant('Who goes there?') }, target: GREETING },
		]);
		loop.step({ time: 1, progress: 0 });
		assert.strictEqual(get(MET), true);
		assert.strictEqual(get(GREETING), 'Welcome back.');
	});

	test('Flag false (absent key) and Branch with the Code Primitive default when_false ""', async () => {
		const { loop, get, plan } = await load({ flags: { door_open: true }, met: true, greeting: 'stale' }, [
			{ fn: 'has_met', inputs: { flags: state(FLAGS) }, parameters: { name: constant('met_king') }, target: MET },
			{ fn: 'greet', inputs: { condition: output(bindingUuid(0)) }, parameters: { when_true: constant('Welcome back.') }, target: GREETING },
		]);
		assert.deepStrictEqual(plan.find(step => step.binding.uuid === bindingUuid(1))!.instance.parameter_defaults, { when_true: '', when_false: '' });
		loop.step({ time: 1, progress: 0 });
		assert.strictEqual(get(MET), false);
		assert.strictEqual(get(GREETING), '');
	});

	const rejections: readonly (readonly [string, Record<string, unknown>, IBinding, RegExp])[] = [
		['Dialogue non-integer index', { lines: ['a'], index: 0.5 },
			{ fn: 'say', inputs: { lines: state(LINES) }, parameters: { index: state(INDEX) }, target: LINE }, /dialogue: index 0.5 must be an integer/],
		['Dialogue non-text line', { lines: ['a', 2], index: 0 },
			{ fn: 'say', inputs: { lines: state(LINES) }, parameters: { index: state(INDEX) }, target: LINE }, /dialogue: lines must be an array of text/],
		['Choice non-array options', { options: { a: 1 }, selection: 0 },
			{ fn: 'pick', inputs: { options: state(OPTIONS), selection: state(SELECTION) }, target: SELECTED }, /choice: options must be an array/],
		['Choice non-integer selection', { options: ['a'], selection: 1.25 },
			{ fn: 'pick', inputs: { options: state(OPTIONS), selection: state(SELECTION) }, target: SELECTED }, /choice: selection 1.25 must be an integer/],
		['Flag non-object flags', { flags: [true] },
			{ fn: 'has_met', inputs: { flags: state(FLAGS) }, parameters: { name: constant('met_king') }, target: MET }, /flag: flags must be a JSON object/],
		['Flag empty name', { flags: { met_king: true } },
			{ fn: 'has_met', inputs: { flags: state(FLAGS) }, parameters: { name: constant('  ') }, target: MET }, /flag: name must not be empty/],
	];
	for (const [label, initial, binding, error] of rejections) {
		test(`${label} rejects the frame atomically (Runtime State unchanged)`, async () => {
			const { loop, get, state: runtime, uuids } = await load({ line: 'kept', selected: 'kept', met: false, greeting: 'kept', ...initial }, [
				{ fn: 'greet', inputs: { condition: constant(true) }, parameters: { when_true: constant('changed') }, target: GREETING },
				binding,
			]);
			assert.throws(() => loop.step({ time: 1, progress: 0 }), error);
			assert.strictEqual(get(GREETING), 'kept');
			assert.strictEqual(get(LINE), 'kept');
			assert.strictEqual(get(SELECTED), 'kept');
			assert.strictEqual(get(MET), false);
			assert.strictEqual(runtime.functions.get(uuids[0])!.output, undefined, 'outputs of the rejected frame are not committed');
			assert.strictEqual(loop.frames, 0);
		});
	}
});
