/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Function Binding constructor editing in the Registry Driven Inspector (editor.function-binding-constructor)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (11 Binding Section Authoring, 6 Component Dispatch / Inline Validation)
 *  Boundary: App Editer.md (14 function_registry, 15 Registry Conformance, 16 Constructor, 17 Catalog Primitive Rules, 19, 22 Load)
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
import { createApplicationOutput } from '../../common/applicationOutput.js';
import { POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE, validateBuild } from '../../common/buildValidation.js';
import { DataEditorSelection, DataEditorTabs } from '../../common/dataEditor.js';
import { IDynamicResolveContext } from '../../common/dynamicResolve.js';
import { EditorDdlMigrator } from '../../common/editorDdl.js';
import { editorDdlResources } from '../../common/editorDdlResources.js';
import { EnumRegistryIndex, readEnumRegistry } from '../../common/enumRegistry.js';
import { FunctionBindingExecutionContext, FunctionBindingService, IFunctionBindingEntry, readFunctionBindings } from '../../common/functionBinding.js';
import { FunctionDependencyService } from '../../common/functionDependency.js';
import {
	compareDefinition, compareOperators, functionPrimitiveConstructorValuesOf, implementedFunctionPrimitives, linearDefinition, toFunctionRegistryEntryInput,
} from '../../common/functionPrimitive.js';
import { createFunctionExecutorCatalog, createFunctionRegistryEntry, getFunctionRegistryInsert, readFunctionRegistry } from '../../common/functionRegistry.js';
import {
	IInspectorConstructorElement, IInspectorFunctionBindingComponent, IInspectorViewContent, InspectorCommand, InspectorConstructorControl,
	InspectorConstructorState, isInspectorEmpty, RegistryDrivenInspector,
} from '../../common/inspector.js';
import { openProjectDirectory, ProjectOpenStatus } from '../../common/projectDirectory.js';
import { LogicalNamespace, ProjectSqliteStorage } from '../../common/projectSqlite.js';
import { RawDataService } from '../../common/rawData.js';
import { RegistryService } from '../../common/registryService.js';
import { readRelationRegistry } from '../../common/relationRegistry.js';
import { readRendererBindings, readRendererRegistry, RendererBindingService } from '../../common/rendererRegistry.js';
import { IResolverServices, Resolver } from '../../common/resolver.js';
import { readTableRegistry, TableColumnKind } from '../../common/tableRegistry.js';
import { ProjectSqliteDatabaseFactory } from '../../node/projectSqliteDatabase.js';

const PLAYER = '00000000-0000-4000-8000-0000000000a2';
const FATIGUE = '00000000-0000-4000-8000-0000000000c1';
const ALIVE = '00000000-0000-4000-8000-0000000000c2';
const ROW = '00000000-0000-4000-8000-0000000000b1';
const LINEAR = '00000000-0000-4000-8000-0000000000f1';
const COMPARE = '00000000-0000-4000-8000-0000000000f2';
const CUSTOM = '00000000-0000-4000-8000-0000000000f3';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** Code Primitives (with contracts) plus one executor name without a contract (a fixture whose constructor element has no default anywhere). */
const catalog = createFunctionExecutorCatalog([...implementedFunctionPrimitives, 'test.custom']);
const now = () => new Date('2026-12-09T00:00:00Z');

suite('Primitive App Editor - Function Binding constructor editing (editor.function-binding-constructor)', () => {
	const disposables = new DisposableStore();
	const factory = new ProjectSqliteDatabaseFactory();
	const storages: ProjectSqliteStorage[] = [];
	let fileService: FileService;
	let tempRoot: string;
	let root: URI;

	setup(async () => {
		fileService = disposables.add(new FileService(new NullLogService()));
		disposables.add(fileService.registerProvider('file', disposables.add(new DiskFileSystemProvider(new NullLogService()))));
		tempRoot = await fs.mkdtemp(join(tmpdir(), 'pae-inspector-constructor-'));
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
		await resolver.create({
			target: { kind: 'table' }, payload: {
				uuid: PLAYER, index: 0, schema: LogicalNamespace.Items, name: 'player', label: 'Player',
				columns: [
					{ uuid: FATIGUE, index: 0, name: 'fatigue', label: 'Fatigue', kind: TableColumnKind.Double, not_null: false, writable: true, searchable: true },
					{ uuid: ALIVE, index: 1, name: 'alive', label: 'Alive', kind: TableColumnKind.Bool, not_null: false, writable: true, searchable: true },
				],
			},
		});
		await resolver.insert({ target: { kind: 'raw', uuid: PLAYER }, address: { row_uuid: ROW }, payload: { fatigue: 1.5, alive: true } });
		// Linear: subtract_b without a Registry default -> the Code Primitive default (false) is the effective value.
		const linear = toFunctionRegistryEntryInput(linearDefinition, 0);
		// Compare: op with a Registry default ('lt' overrides the Code Primitive default 'eq').
		const compare = toFunctionRegistryEntryInput(compareDefinition, 1);
		for (const entry of [
			createFunctionRegistryEntry({ ...linear, uuid: LINEAR, constructor: [{ name: 'subtract_b', kind: 'bool' }] }, undefined, now),
			createFunctionRegistryEntry({ ...compare, uuid: COMPARE, constructor: [{ name: 'op', kind: 'text', default: 'lt' }] }, undefined, now),
			createFunctionRegistryEntry({
				uuid: CUSTOM, index: 2, name: 'custom', label: 'Custom', executor: 'test.custom',
				input: [{ name: 'x', kind: 'double' }],
				constructor: [{ name: 'mode', kind: 'text' }, { name: 'scale', kind: 'double', default: 2 }, { name: 'shape', kind: 'vector', default: [1, 0] }],
				parameters: [], output: { kind: 'double' },
			}, undefined, now),
		]) {
			const insert = getFunctionRegistryInsert(entry, catalog);
			await storage.database.run(insert.sql, insert.params);
		}
		const loadContext = async (): Promise<IDynamicResolveContext> => {
			const enumEntries = await readEnumRegistry(storage.database);
			return {
				tables: await readTableRegistry(storage.database), enums: new EnumRegistryIndex(enumEntries), enumEntries,
				relations: await readRelationRegistry(storage.database), functions: await readFunctionRegistry(storage.database, catalog),
				renderers: await readRendererRegistry(storage.database), assets: [],
				functionBindings: await readFunctionBindings(storage.database), rendererBindings: await readRendererBindings(storage.database),
			};
		};
		const selection = new DataEditorSelection();
		const inspector = new RegistryDrivenInspector(resolver, loadContext, selection, new DataEditorTabs());
		const stored = async (uuid: string): Promise<IFunctionBindingEntry> => (await readFunctionBindings(storage.database)).find(binding => binding.uuid === uuid)!;
		return { storage, inspector, selection, loadContext, stored };
	}

	const component = (view: unknown): IInspectorFunctionBindingComponent => {
		assert.ok(!isInspectorEmpty(view as never));
		return (view as IInspectorViewContent).properties!.functionBinding!;
	};
	const element = (fb: IInspectorFunctionBindingComponent, name: string): IInspectorConstructorElement => {
		const found = fb.constructorElements.find(candidate => candidate.name === name);
		assert.ok(found, `constructor element '${name}'`);
		return found;
	};
	const headerSave = (view: unknown) => (view as IInspectorViewContent).header.actions.find(action => action.command === InspectorCommand.Save)!;
	const target = (column: string) => ({ table_uuid: PLAYER, row_uuid: ROW, column_uuid: column });
	const xInput = { x: { source: 'state', address: target(FATIGUE) } };

	test('Code Primitive enumeration of a text constructor element: exactly the values the Primitive validates; other elements are not enumerated', () => {
		assert.deepStrictEqual(functionPrimitiveConstructorValuesOf('Compare', 'op'), compareOperators);
		assert.deepStrictEqual(functionPrimitiveConstructorValuesOf('Filter', 'op'), compareOperators);
		assert.deepStrictEqual(functionPrimitiveConstructorValuesOf('Action', 'phase'), ['pressed', 'released', 'held']);
		assert.deepStrictEqual(functionPrimitiveConstructorValuesOf('Aggregate', 'op'), ['count', 'sum', 'min', 'max', 'average']);
		assert.strictEqual(functionPrimitiveConstructorValuesOf('Linear', 'subtract_b'), undefined);
		assert.strictEqual(functionPrimitiveConstructorValuesOf('test.custom', 'mode'), undefined);
	});

	test('constructor Components: kind dispatch, explicit / default state, default display not stored, explicit value equal to the default stored, Reset deletes only that key ({} for the last key), absent vs explicit false', async () => {
		const { inspector, selection, stored } = await open();
		selection.select({ uuid: ROW, table_uuid: PLAYER });
		await inspector.refresh();
		const linear = await inspector.insertFunctionBinding({ functionUuid: LINEAR, columnUuid: FATIGUE, inputs: xInput, parameters: { a: { source: 'constant', value: 1 } } });
		const compare = await inspector.insertFunctionBinding({ functionUuid: COMPARE, columnUuid: ALIVE, inputs: { a: { source: 'state', address: target(FATIGUE) } } });
		const custom = await inspector.insertFunctionBinding({ functionUuid: CUSTOM, columnUuid: FATIGUE, inputs: xInput, constructor_: { mode: 'fast', scale: 3 } });

		// Linear: absent subtract_b presents the Code Primitive default (false) as state default; nothing is stored
		selection.select({ uuid: linear });
		let fb = component(await inspector.refresh());
		let subtract = element(fb, 'subtract_b');
		assert.deepStrictEqual([subtract.kind, subtract.control, subtract.state, subtract.value, subtract.hasDefault, subtract.reset.disabled, subtract.reset.command, subtract.reset.icon],
			['bool', InspectorConstructorControl.Checkbox, InspectorConstructorState.Default, false, true, true, InspectorCommand.Reset, 'discard']);
		assert.deepStrictEqual([fb.dirty, fb.save.disabled], [false, true], 'presenting the default is not an edit');
		assert.deepStrictEqual((await stored(linear)).constructor, {}, 'the effective default is not stored');

		// Editing to the default value stores an explicit key (explicit false is not normalised to absent)
		fb = component(inspector.editFunctionBinding({ constructor_: { subtract_b: { value: false } } }));
		subtract = element(fb, 'subtract_b');
		assert.deepStrictEqual([subtract.state, subtract.value, subtract.reset.disabled, fb.dirty, fb.invalid, headerSave(inspector.view).disabled], [InspectorConstructorState.Explicit, false, undefined, true, false, undefined]);
		await inspector.save();
		assert.deepStrictEqual((await stored(linear)).constructor, { subtract_b: false }, 'explicit false is stored as a key');
		fb = component(inspector.view);
		subtract = element(fb, 'subtract_b');
		assert.deepStrictEqual([subtract.state, subtract.value, fb.dirty], [InspectorConstructorState.Explicit, false, false], 'explicit false and absent are distinct states with the same effective value');

		// Reset to Default deletes only that key; the last key leaves {}
		fb = component(inspector.editFunctionBinding({ constructor_: { subtract_b: { reset: true } } }));
		subtract = element(fb, 'subtract_b');
		assert.deepStrictEqual([subtract.state, subtract.value, subtract.reset.disabled, fb.dirty], [InspectorConstructorState.Default, false, true, true]);
		await inspector.save();
		assert.deepStrictEqual((await stored(linear)).constructor, {});
		assert.deepStrictEqual(element(component(inspector.view), 'subtract_b').state, InspectorConstructorState.Default);
		// An edit followed by Reset in the same draft is no change
		inspector.editFunctionBinding({ constructor_: { subtract_b: { value: true } } });
		fb = component(inspector.editFunctionBinding({ constructor_: { subtract_b: { reset: true } } }));
		assert.deepStrictEqual([fb.dirty, fb.save.disabled], [false, true]);

		// Kind validation: a non-bool value is an Inline Message (no UUID) on the element; Save disabled and rejected
		fb = component(inspector.editFunctionBinding({ constructor_: { subtract_b: { value: 'yes' } } }));
		subtract = element(fb, 'subtract_b');
		assert.deepStrictEqual([fb.invalid, fb.save.disabled, headerSave(inspector.view).disabled], [true, true, true]);
		assert.ok(subtract.message && /must be a bool/.test(subtract.message) && !UUID.test(subtract.message), `element message: ${subtract.message}`);
		assert.deepStrictEqual([subtract.state, subtract.value], [InspectorConstructorState.Explicit, 'yes'], 'the rejected draft stays presented (not saved)');
		await assert.rejects(inspector.save(), /invalid/);
		await assert.rejects(inspector.saveFunctionBinding({ constructor_: { subtract_b: { value: 'yes' } } }), /must be a bool/);
		// Unknown constructor name: Inline Message, Save disabled (no element Control for it)
		inspector.editFunctionBinding({ constructor_: { subtract_b: { reset: true } } });
		fb = component(inspector.editFunctionBinding({ constructor_: { subtract: { value: true } } }));
		assert.deepStrictEqual([fb.invalid, fb.save.disabled, fb.constructorElements.map(e => e.name)], [true, true, ['subtract_b']]);
		assert.ok(fb.message && /no constructor 'subtract'/.test(fb.message) && !UUID.test(fb.message), `component message: ${fb.message}`);
		await assert.rejects(inspector.saveFunctionBinding({ constructor_: { subtract: { value: true } } }), /no constructor 'subtract'/);
		assert.deepStrictEqual((await stored(linear)).constructor, {}, 'a rejected edit is not a Mutation');

		// Compare: enumerated text -> select of exactly the Code Primitive values; absent op presents the Registry default 'lt'
		selection.select({ uuid: compare });
		fb = component(await inspector.refresh());
		let op = element(fb, 'op');
		assert.deepStrictEqual([op.control, op.options, op.state, op.value], [InspectorConstructorControl.Select, compareOperators, InspectorConstructorState.Default, 'lt']);
		fb = component(inspector.editFunctionBinding({ constructor_: { op: { value: 'between' } } }));
		op = element(fb, 'op');
		assert.ok(fb.invalid && op.message && /must be one of eq \| ne \| lt \| le \| gt \| ge/.test(op.message), `enumeration message: ${op.message}`);
		fb = component(inspector.editFunctionBinding({ constructor_: { op: { value: 'lt' } } }));
		assert.deepStrictEqual([fb.invalid, fb.dirty, element(fb, 'op').state], [false, true, InspectorConstructorState.Explicit], 'the default value chosen is an explicit value');
		await inspector.save();
		assert.deepStrictEqual((await stored(compare)).constructor, { op: 'lt' });

		// Custom: an element without any effective default has Reset disabled even when explicit; other kinds dispatch
		selection.select({ uuid: custom });
		fb = component(await inspector.refresh());
		const mode = element(fb, 'mode');
		const scale = element(fb, 'scale');
		const shape = element(fb, 'shape');
		assert.deepStrictEqual([mode.control, mode.state, mode.value, mode.hasDefault, mode.reset.disabled], [InspectorConstructorControl.Text, InspectorConstructorState.Explicit, 'fast', false, true]);
		assert.deepStrictEqual([scale.control, scale.state, scale.value, scale.reset.disabled], [InspectorConstructorControl.Number, InspectorConstructorState.Explicit, 3, undefined]);
		assert.deepStrictEqual([shape.control, shape.state, shape.value, shape.reset.disabled], [InspectorConstructorControl.Json, InspectorConstructorState.Default, [1, 0], true]);
		for (const [name, value, pattern] of [['scale', 'abc', /must be a finite number|must be a double|finite/], ['shape', [], /vector/], ['mode', 1, /must be text/]] as const) {
			fb = component(inspector.editFunctionBinding({ constructor_: { [name]: { value } } }));
			assert.ok(fb.invalid && element(fb, name).message && pattern.test(element(fb, name).message!), `${name}: ${element(fb, name).message}`);
			inspector.editFunctionBinding({ constructor_: { [name]: name === 'shape' ? { reset: true } : { value: name === 'mode' ? 'fast' : 3 } } });
		}
		// Reset of one key keeps the other keys; Save UPDATEs constructor only
		const before = await stored(custom);
		fb = component(inspector.editFunctionBinding({ constructor_: { scale: { reset: true }, shape: { value: [0, 1] } } }));
		assert.deepStrictEqual([fb.invalid, fb.dirty, element(fb, 'scale').state, element(fb, 'scale').value, element(fb, 'shape').state], [false, true, InspectorConstructorState.Default, 2, InspectorConstructorState.Explicit]);
		await inspector.save();
		const after = await stored(custom);
		assert.deepStrictEqual(after.constructor, { mode: 'fast', shape: [0, 1] });
		assert.deepStrictEqual([after.execution, after.inputs, after.parameters, after.target], [before.execution, before.inputs, before.parameters, before.target], 'only constructor changes');
		// Absent mode would have no effective value: Reset disabled (and the model rejects an absent mode)
		await assert.rejects(inspector.saveFunctionBinding({ constructor_: { mode: { reset: true } } }), /no default and is not bound/);
		inspector.dispose();
	});

	test('constructor edits merge with the other component edits in one draft; Save -> UPDATE -> reload keeps the explicit value; Reset -> Save -> reload is absent; Build Application Definition carries the stored constructor', async () => {
		const { inspector, selection, stored, loadContext } = await open();
		selection.select({ uuid: ROW, table_uuid: PLAYER });
		await inspector.refresh();
		const linear = await inspector.insertFunctionBinding({ functionUuid: LINEAR, columnUuid: FATIGUE, inputs: xInput, parameters: { a: { source: 'constant', value: 1 } } });
		const compare = await inspector.insertFunctionBinding({ functionUuid: COMPARE, columnUuid: ALIVE, inputs: { a: { source: 'state', address: target(FATIGUE) } } });

		// Patch merge: execution / parameter / merge and constructor in one draft, one UPDATE
		selection.select({ uuid: linear });
		await inspector.refresh();
		inspector.editFunctionBinding({ execution: 'event' });
		inspector.editFunctionBinding({ constructor_: { subtract_b: { value: true } } });
		let fb = component(inspector.editFunctionBinding({ parameters: { a: { source: 'constant', value: 0.5 } }, merge: 'overlay' }));
		assert.deepStrictEqual([fb.execution.kind, fb.merge.kind, element(fb, 'subtract_b').value, fb.dirty, fb.invalid], ['event', 'overlay', true, true, false]);
		await inspector.save();
		let saved = await stored(linear);
		assert.deepStrictEqual([saved.constructor, saved.execution.kind, saved.parameters.a, saved.target.merge.kind], [{ subtract_b: true }, 'event', { source: 'constant', value: 0.5 }, 'overlay']);

		// Reload (a new Selection resolve from project.sqlite) keeps the explicit value
		selection.select({ uuid: compare });
		await inspector.refresh();
		selection.select({ uuid: linear });
		fb = component(await inspector.refresh());
		assert.deepStrictEqual([element(fb, 'subtract_b').state, element(fb, 'subtract_b').value], [InspectorConstructorState.Explicit, true]);

		// Explicit false (equal to the default) on Linear vs an absent op on Compare
		inspector.editFunctionBinding({ constructor_: { subtract_b: { value: false } } });
		await inspector.save();
		const build = async () => {
			const context = await loadContext();
			const { configuration, view } = validateBuild({
				// The Build requires explicit execution.contexts (App Editer 31. Primitive Library Integration); this test is about constructor.
				tables: context.tables, enums: [], relations: [], functions: context.functions, dependencies: [],
				bindings: context.functionBindings.map(binding => ({ ...binding, execution: { ...binding.execution, contexts: [FunctionBindingExecutionContext.Backend] } })),
				renderers: [], rendererBindings: [], assets: [], rawData: [], workingDirectoryPaths: ['functions/linear.ts', 'functions/compare.ts'],
				executorCatalog: catalog,
			}, {
				build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT, runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
				seed_data: { include: false, raw_data: { tables: [], exclude_rows: [] } },
				include: { assets: [], functions: ['functions/linear.ts', 'functions/compare.ts'], scripts: [], config: [] }, output_path: 'build/out',
			});
			const output = createApplicationOutput(view, configuration);
			return Object.fromEntries(output.definition.binding.functions.map(binding => [binding.uuid, binding.constructor]));
		};
		assert.deepStrictEqual(await build(), { [linear]: { subtract_b: false }, [compare]: {} }, 'explicit false and absent are carried as stored');

		// Reset -> Save -> reload: the key is absent and the effective default is presented
		inspector.editFunctionBinding({ constructor_: { subtract_b: { reset: true } } });
		await inspector.save();
		selection.select({ uuid: compare });
		await inspector.refresh();
		selection.select({ uuid: linear });
		fb = component(await inspector.refresh());
		assert.deepStrictEqual([element(fb, 'subtract_b').state, element(fb, 'subtract_b').value, element(fb, 'subtract_b').reset.disabled], [InspectorConstructorState.Default, false, true]);
		saved = await stored(linear);
		assert.deepStrictEqual(saved.constructor, {});
		assert.ok(!Object.prototype.hasOwnProperty.call(saved.constructor, 'subtract_b'));

		// Compare explicit op -> Build carries it
		selection.select({ uuid: compare });
		await inspector.refresh();
		inspector.editFunctionBinding({ constructor_: { op: { value: 'ge' } } });
		await inspector.save();
		assert.deepStrictEqual(await build(), { [linear]: {}, [compare]: { op: 'ge' } });
		inspector.dispose();
	});
});
