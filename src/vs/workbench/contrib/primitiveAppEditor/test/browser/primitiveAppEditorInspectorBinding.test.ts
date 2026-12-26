/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Inspector shell, Binding Section and Function Binding component (editor.inspector-surface)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (4, 5, 7, 8, 11 Binding Section Authoring, 19 UI Marker)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { mainWindow } from '../../../../../base/browser/window.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import '../../browser/media/primitiveAppEditor.css';
import {
	INSPECTOR_ACTION_DELETE_MARKER, INSPECTOR_ACTION_SAVE_MARKER, INSPECTOR_BINDING_ADD_MARKER, INSPECTOR_BINDING_CANDIDATE_MARKER,
	INSPECTOR_BINDING_CONTEXT_MARKER, INSPECTOR_BINDING_CONTEXTS_MARKER, INSPECTOR_BINDING_DELETE_MARKER, INSPECTOR_BINDING_MARKER, INSPECTOR_BINDING_SAVE_MARKER, INSPECTOR_FUNCTION_BINDING_CONSTRUCTOR_MARKER,
	INSPECTOR_FUNCTION_BINDING_CONSTRUCTOR_RESET_MARKER, INSPECTOR_FUNCTION_BINDING_CONTEXT_MARKER, INSPECTOR_FUNCTION_BINDING_CONTEXTS_MARKER, INSPECTOR_FUNCTION_BINDING_EXECUTION_MARKER,
	INSPECTOR_FUNCTION_BINDING_KEY_MARKER, INSPECTOR_FUNCTION_BINDING_MERGE_MARKER, INSPECTOR_FUNCTION_BINDING_PARAMETER_MARKER, INSPECTOR_FUNCTION_BINDING_SOURCE_MARKER,
} from '../../browser/primitiveAppEditorInspectorBinding.js';
import { INSPECTOR_PROPERTY_CONTROL_MARKER } from '../../browser/primitiveAppEditorInspectorProperties.js';
import { renderInspectorView } from '../../browser/primitiveAppEditorInspectorSession.js';
import { INSPECTOR_EMPTY_MARKER } from '../../browser/primitiveAppEditorMarkers.js';
import { DataEditorSelection, DataEditorTabs } from '../../common/dataEditor.js';
import { IDynamicResolveContext } from '../../common/dynamicResolve.js';
import { EnumRegistryIndex } from '../../common/enumRegistry.js';
import { createFunctionBindingEntry, IFunctionBindingEntry } from '../../common/functionBinding.js';
import { compareDefinition, compareOperators, linearDefinition, saveDefinition, toFunctionRegistryEntryInput } from '../../common/functionPrimitive.js';
import { createFunctionRegistryEntry, IFunctionRegistryEntry } from '../../common/functionRegistry.js';
import { RegistryDrivenInspector } from '../../common/inspector.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { createRendererBindingEntry, createRendererRegistryEntry, IRendererBindingEntry } from '../../common/rendererRegistry.js';
import { IResolverOperationRequest, ResolverOperation } from '../../common/resolver.js';
import { ITableRegistryColumn, ITableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';

const PLAYER = '00000000-0000-4000-8000-0000000000a2';
const NAME = '00000000-0000-4000-8000-0000000000c0';
const FATIGUE = '00000000-0000-4000-8000-0000000000c1';
const HP = '00000000-0000-4000-8000-0000000000c3';
const ROW = '00000000-0000-4000-8000-0000000000b1';
const FN = '00000000-0000-4000-8000-0000000000f1';
const REND = '00000000-0000-4000-8000-0000000000e2';
const SAVE_FN = '00000000-0000-4000-8000-0000000000f2';
const PROFILE = '00000000-0000-4000-8000-0000000000c4';
const SAVED = '00000000-0000-4000-8000-0000000000c5';
const LINEAR_FN = '00000000-0000-4000-8000-0000000000f3';
const COMPARE_FN = '00000000-0000-4000-8000-0000000000f4';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const now = () => new Date('2026-11-29T00:00:00Z');

const table: ITableRegistryEntry = {
	uuid: PLAYER, index: 0, schema: LogicalNamespace.Items, name: 'player', label: 'Player', created_at: '2026-11-29T00:00:00.000Z',
	columns: [
		{ uuid: NAME, index: 0, name: 'name', kind: TableColumnKind.Text, not_null: false, writable: true, searchable: false, unique: false, enum: null, element_kind: null },
		{ uuid: FATIGUE, index: 1, name: 'fatigue', label: 'Fatigue', kind: TableColumnKind.Double, not_null: false, writable: true, searchable: false, unique: false, enum: null, element_kind: null },
		{ uuid: HP, index: 2, name: 'hp', kind: TableColumnKind.Int, not_null: true, writable: true, searchable: false, unique: false, enum: null, element_kind: null },
	],
};
const fn = createFunctionRegistryEntry({
	uuid: FN, index: 0, name: 'identity', label: 'Identity', executor: 'math.identity',
	input: [{ name: 'x', kind: 'double' }], constructor: [], parameters: [{ name: 'a', kind: 'double', default: 1 }], output: { kind: 'double' },
}, undefined, now);
const renderer = createRendererRegistryEntry({ uuid: REND, index: 0, name: 'sprite', label: 'Sprite', executor: 'canvas.sprite', inputs: [{ name: 'x', kind: 'double' }] }, undefined, now);

/** Authoring Data behind the generic Resolver Primitives; records every Mutation request. */
function createProject(extra: { readonly functions?: readonly IFunctionRegistryEntry[]; readonly columns?: readonly ITableRegistryColumn[] } = {}) {
	const tables = [{ ...table, columns: [...table.columns, ...(extra.columns ?? [])] }];
	const functions = [fn, ...(extra.functions ?? [])];
	const values: Record<string, unknown> = { [NAME]: 'Alice', [FATIGUE]: 1.5, [HP]: 30 };
	let functionBindings: IFunctionBindingEntry[] = [];
	let rendererBindings: IRendererBindingEntry[] = [];
	const requests: { readonly operation: string; readonly request: IResolverOperationRequest }[] = [];
	let next = 0;
	const uuid = () => `00000000-0000-4000-8000-${String(++next).padStart(12, '0')}`;
	const result = (operation: ResolverOperation, value: unknown) => ({ operation, kind: 'raw', result: value });
	const api = {
		select: async () => result(ResolverOperation.Select, [{ uuid: ROW, values: { ...values } }]),
		insert: async (request: IResolverOperationRequest) => {
			requests.push({ operation: 'insert', request });
			const payload = request.payload as Record<string, unknown>;
			if (request.target.kind === 'function_binding') {
				const entry = createFunctionBindingEntry({ ...(payload as unknown as Parameters<typeof createFunctionBindingEntry>[0]), uuid: uuid() }, undefined, now);
				functionBindings = [...functionBindings, entry];
				return result(ResolverOperation.Insert, { uuid: entry.uuid });
			}
			const entry = createRendererBindingEntry({ ...(payload as unknown as Parameters<typeof createRendererBindingEntry>[0]), uuid: uuid() }, undefined, now);
			rendererBindings = [...rendererBindings, entry];
			return result(ResolverOperation.Insert, { uuid: entry.uuid });
		},
		update: async (request: IResolverOperationRequest) => {
			requests.push({ operation: 'update', request });
			if (request.target.kind === 'function_binding') {
				// Like FunctionBindingService.update: the given execution members replace the stored ones, the others are kept.
				const payload = request.payload as { readonly execution?: object };
				functionBindings = functionBindings.map(entry => entry.uuid === request.target.uuid ? createFunctionBindingEntry({
					...entry, ...payload, execution: payload.execution ? { ...entry.execution, ...payload.execution } as IFunctionBindingEntry['execution'] : entry.execution,
				} as IFunctionBindingEntry) : entry);
			} else {
				Object.assign(values, request.payload);
			}
			return result(ResolverOperation.Update, 1);
		},
		delete: async (request: IResolverOperationRequest) => {
			requests.push({ operation: 'delete', request });
			functionBindings = functionBindings.filter(entry => entry.uuid !== request.target.uuid);
			rendererBindings = rendererBindings.filter(entry => entry.uuid !== request.target.uuid);
			return result(ResolverOperation.Delete, 1);
		},
	};
	const loadContext = async (): Promise<IDynamicResolveContext> => ({
		tables, enums: new EnumRegistryIndex([]), enumEntries: [], relations: [], functions, renderers: [renderer], assets: [],
		functionBindings, rendererBindings,
	});
	return { api, loadContext, requests, values, functionBindings: () => functionBindings, rendererBindings: () => rendererBindings };
}

suite('PrimitiveAppEditor Inspector shell and Binding Section', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	function createView(extra?: Parameters<typeof createProject>[0]) {
		const project = createProject(extra);
		const selection = new DataEditorSelection();
		const model = new RegistryDrivenInspector(project.api, project.loadContext, selection, new DataEditorTabs());
		const container = document.createElement('div');
		const changes: number[] = [];
		let pending: Promise<void> = Promise.resolve();
		const host = {
			refresh: () => { pending = model.refresh().then(view => renderInspectorView(container, view, model, host)); },
			open: () => { },
			clearSelection: () => selection.select(undefined),
			select: () => { },
			changed: () => changes.push(1),
		};
		const show = async (uuid: string | undefined, tableUuid?: string) => {
			selection.select(uuid === undefined ? undefined : { uuid, ...(tableUuid ? { table_uuid: tableUuid } : {}) });
			renderInspectorView(container, await model.refresh(), model, host);
		};
		/** Waits for the Inspector request of a Control and the re-render that follows it. */
		const settle = async () => {
			for (let i = 0; i < 5; i++) {
				await new Promise(resolve => setTimeout(resolve, 0));
				await pending;
			}
		};
		const marker = <T extends HTMLElement>(name: string, item?: string) => container.querySelector<T>(`[data-pae-marker="${name}"]${item === undefined ? '' : `[data-pae-item="${item}"]`}`);
		const all = (name: string) => [...container.querySelectorAll<HTMLElement>(`[data-pae-marker="${name}"]`)];
		const choose = (select: HTMLSelectElement, value: string) => {
			select.value = value;
			select.dispatchEvent(new Event('change'));
		};
		/** The Control a text-identified label (`item.text`) is associated with. */
		const labelled = <T extends HTMLElement>(name: string, text: string) => {
			const label = all(name).filter(element => element.textContent === text);
			assert.strictEqual(label.length, 1, `${name} '${text}' is unique`);
			return container.querySelector<T>(`#${label[0].getAttribute('for')}`)!;
		};
		return { project, selection, model, container, changes, show, settle, marker, all, choose, labelled };
	}

	test('Empty Selection: neutral state without Save / Delete; Row: Header Save Icon Button follows the property state', async () => {
		const view = createView();
		await view.show(undefined);
		assert.ok(view.marker(INSPECTOR_EMPTY_MARKER));
		assert.deepStrictEqual([view.marker(INSPECTOR_ACTION_SAVE_MARKER), view.marker(INSPECTOR_ACTION_DELETE_MARKER), view.marker(INSPECTOR_BINDING_ADD_MARKER)], [null, null, null]);

		await view.show(ROW, PLAYER);
		const save = view.marker<HTMLButtonElement>(INSPECTOR_ACTION_SAVE_MARKER)!;
		assert.ok(save.classList.contains('codicon-save'), 'Icon Button');
		assert.deepStrictEqual([save.title, save.getAttribute('aria-label'), save.textContent, save.disabled], ['Save', 'Save', '', true]);
		assert.strictEqual(view.marker(INSPECTOR_ACTION_DELETE_MARKER), null, 'a Row has no Header Delete');

		const edit = (columnUuid: string, value: string) => view.choose(view.marker<HTMLInputElement>(INSPECTOR_PROPERTY_CONTROL_MARKER, columnUuid)! as unknown as HTMLSelectElement, value);
		edit(FATIGUE, '2.5');
		assert.strictEqual(save.disabled, false);
		edit(HP, '');
		assert.deepStrictEqual([save.disabled, save.title], [true, 'Save (correct the invalid value first)'], 'Save is disabled while a property is invalid');
		edit(HP, '31');
		assert.strictEqual(save.disabled, false);
		save.click();
		await view.settle();
		assert.deepStrictEqual([view.project.values[FATIGUE], view.project.values[HP]], [2.5, 31]);
		assert.deepStrictEqual(view.changes, [1], 'the Mutation is reported so other surfaces re-read the Authoring Data');
		assert.strictEqual(view.marker<HTMLButtonElement>(INSPECTOR_ACTION_SAVE_MARKER)!.disabled, true);
		view.model.dispose();
	});

	test('writable=false: edited and saved as Raw Data, but never a write target candidate of a Function Binding (editor.raw-data-runtime-readonly-authoring)', async () => {
		const LOCKED = '00000000-0000-4000-8000-0000000000c6';
		const view = createView({ columns: [{ uuid: LOCKED, index: 3, name: 'locked', label: 'Locked', kind: TableColumnKind.Int, not_null: false, writable: false, searchable: false, unique: false, enum: null, element_kind: null }] });
		await view.show(ROW, PLAYER);
		const save = view.marker<HTMLButtonElement>(INSPECTOR_ACTION_SAVE_MARKER)!;
		const locked = view.marker<HTMLInputElement>(INSPECTOR_PROPERTY_CONTROL_MARKER, LOCKED)!;
		const edit = (value: string) => {
			locked.value = value;
			locked.dispatchEvent(new Event('input'));
			return save.disabled;
		};
		assert.deepStrictEqual([locked.disabled, save.disabled, edit('1.5'), edit('7')], [false, true, true, false], 'Save follows the validated Edit Value');
		save.click();
		await view.settle();
		assert.strictEqual(view.project.values[LOCKED], 7);

		view.marker<HTMLButtonElement>(INSPECTOR_BINDING_ADD_MARKER)!.click();
		view.choose(view.marker<HTMLSelectElement>(INSPECTOR_BINDING_CANDIDATE_MARKER)!, `function:${FN}`);
		const label = [...view.container.querySelectorAll('.pae-binding-definition label')].find(element => element.textContent === 'Target')!;
		const target = view.container.querySelector<HTMLSelectElement>(`#${label.getAttribute('for')}`)!;
		assert.deepStrictEqual([...target.options].map(option => option.textContent), ['name', 'Fatigue', 'hp']);
		view.model.dispose();
	});

	test('Binding Section: Add -> candidate -> Initial Binding Definition -> Save = INSERT (Function / Renderer), destructive Delete = DELETE', async () => {
		const view = createView();
		await view.show(ROW, PLAYER);
		const add = view.marker<HTMLButtonElement>(INSPECTOR_BINDING_ADD_MARKER)!;
		assert.deepStrictEqual([add.title, add.getAttribute('aria-label'), add.classList.contains('codicon-add'), add.getAttribute('aria-expanded')], ['Add Binding', 'Add Binding', true, 'false']);
		assert.deepStrictEqual(view.all(INSPECTOR_BINDING_MARKER), []);
		add.click();
		assert.strictEqual(add.getAttribute('aria-expanded'), 'true');

		const candidate = view.marker<HTMLSelectElement>(INSPECTOR_BINDING_CANDIDATE_MARKER)!;
		const options = [...candidate.querySelectorAll('option[data-pae-item]')].map(option => [option.getAttribute('data-pae-item'), option.textContent]);
		assert.deepStrictEqual(options, [[FN, 'Identity'], [REND, 'Sprite']], 'candidates carry the Registry UUID as Item Identity and show the name / label');
		assert.ok(!UUID.test(view.container.textContent ?? ''), 'no UUID is displayed');
		const save = view.marker<HTMLButtonElement>(INSPECTOR_BINDING_SAVE_MARKER)!;
		assert.deepStrictEqual([save.disabled, save.title], [true, 'Save Binding']);

		// Function candidate: target column of the Selected Row, execution, merge, input x (state -> column), parameter a (constant default)
		view.choose(candidate, `function:${FN}`);
		assert.strictEqual(save.disabled, false);
		save.click();
		await view.settle();
		assert.strictEqual(view.project.functionBindings().length, 1);
		const inserted = view.project.functionBindings()[0];
		assert.deepStrictEqual([inserted.function.uuid, inserted.execution.kind, inserted.target, inserted.inputs, inserted.parameters], [
			FN, 'tick', { address: { table_uuid: PLAYER, row_uuid: ROW, column_uuid: NAME }, merge: { kind: 'overwrite' } },
			{ x: { source: 'state', address: { table_uuid: PLAYER, row_uuid: ROW, column_uuid: NAME } } }, { a: { source: 'constant', value: 1 } },
		]);
		const items = view.all(INSPECTOR_BINDING_MARKER);
		assert.deepStrictEqual(items.map(item => [item.getAttribute('data-pae-item'), item.textContent]), [[inserted.uuid, 'Identity → Player > name']]);

		// Renderer candidate: a Renderer input bound to a column of the Selected Row
		view.marker<HTMLButtonElement>(INSPECTOR_BINDING_ADD_MARKER)!.click();
		view.choose(view.marker<HTMLSelectElement>(INSPECTOR_BINDING_CANDIDATE_MARKER)!, `renderer:${REND}`);
		const label = [...view.container.querySelectorAll('.pae-binding-definition label')].find(element => element.textContent === 'x')!;
		const input = view.container.querySelector<HTMLSelectElement>(`#${label.getAttribute('for')}`)!;
		assert.deepStrictEqual([...input.options].map(option => option.textContent), ['Not bound', 'Column: name', 'Column: Fatigue', 'Column: hp']);
		view.choose(input, `column:${FATIGUE}`);
		view.marker<HTMLButtonElement>(INSPECTOR_BINDING_SAVE_MARKER)!.click();
		await view.settle();
		assert.deepStrictEqual(view.project.rendererBindings().map(entry => entry.bindings), [{ x: { address: { table_uuid: PLAYER, row_uuid: ROW, column_uuid: FATIGUE } } }]);
		assert.deepStrictEqual(view.all(INSPECTOR_BINDING_MARKER).map(item => item.textContent), ['Identity → Player > name', 'Sprite']);

		// Delete: destructive Icon Button per item (Item Identity), DELETE of that binding only
		const remove = view.marker<HTMLButtonElement>(INSPECTOR_BINDING_DELETE_MARKER, inserted.uuid)!;
		assert.deepStrictEqual([remove.classList.contains('pae-destructive'), remove.classList.contains('codicon-trash'), remove.title], [true, true, 'Remove Identity → Player > name']);
		remove.click();
		await view.settle();
		assert.deepStrictEqual(view.project.functionBindings(), []);
		assert.deepStrictEqual(view.all(INSPECTOR_BINDING_MARKER).map(item => item.textContent), ['Sprite'], 'only the deleted binding leaves the Binding Section');
		assert.deepStrictEqual(view.project.requests.map(r => [r.operation, r.request.target.kind]), [['insert', 'function_binding'], ['insert', 'renderer_binding'], ['delete', 'function_binding']]);
		view.model.dispose();
	});

	test('Function Binding component: execution / input source / parameter / merge Edit Values -> Header Save = UPDATE; Header Delete clears the Selection', async () => {
		const view = createView();
		await view.show(ROW, PLAYER);
		const bindingUuid = await view.model.insertFunctionBinding({ functionUuid: FN, columnUuid: FATIGUE, inputs: { x: { source: 'time' } } });
		await view.show(bindingUuid);

		const execution = view.marker<HTMLSelectElement>(INSPECTOR_FUNCTION_BINDING_EXECUTION_MARKER)!;
		const merge = view.marker<HTMLSelectElement>(INSPECTOR_FUNCTION_BINDING_MERGE_MARKER)!;
		assert.deepStrictEqual([execution.tagName, execution.value, [...execution.options].map(o => o.value), merge.value], ['SELECT', 'tick', ['tick', 'event', 'input'], 'overwrite']);
		assert.strictEqual(view.labelled<HTMLSelectElement>(INSPECTOR_FUNCTION_BINDING_SOURCE_MARKER, 'x').value, 'time', 'the input source is identified by the input name (item.text)');
		assert.strictEqual(view.labelled<HTMLInputElement>(INSPECTOR_FUNCTION_BINDING_PARAMETER_MARKER, 'a').value, '1');
		assert.ok(!UUID.test(view.container.textContent ?? ''), 'no UUID is displayed');
		const save = () => view.marker<HTMLButtonElement>(INSPECTOR_ACTION_SAVE_MARKER)!;
		assert.strictEqual(save().disabled, true);

		view.choose(view.marker<HTMLSelectElement>(INSPECTOR_FUNCTION_BINDING_EXECUTION_MARKER)!, 'input');
		view.choose(view.labelled<HTMLSelectElement>(INSPECTOR_FUNCTION_BINDING_SOURCE_MARKER, 'x'), 'input');
		// source: input requires the Application-defined input name (key): invalid until it is set
		assert.strictEqual(save().disabled, true);
		assert.strictEqual(view.container.querySelector('.pae-function-binding')!.getAttribute('data-pae-state'), 'invalid');
		const key = () => view.labelled<HTMLInputElement>(INSPECTOR_FUNCTION_BINDING_KEY_MARKER, 'x');
		assert.strictEqual(key().value, '');
		key().value = 'jump';
		key().dispatchEvent(new Event('change'));
		assert.strictEqual(key().value, 'jump');
		const parameter = view.labelled<HTMLInputElement>(INSPECTOR_FUNCTION_BINDING_PARAMETER_MARKER, 'a');
		parameter.value = '0.25';
		parameter.dispatchEvent(new Event('change'));
		view.choose(view.marker<HTMLSelectElement>(INSPECTOR_FUNCTION_BINDING_MERGE_MARKER)!, 'overlay');
		assert.deepStrictEqual(view.project.requests.filter(r => r.operation === 'update'), [], 'Edit Values are not Mutations');
		assert.strictEqual(save().disabled, false);

		// Invalid: constant without a value -> Inline Message next to the component, Save disabled
		view.choose(view.labelled<HTMLSelectElement>(INSPECTOR_FUNCTION_BINDING_SOURCE_MARKER, 'x'), 'constant');
		const message = view.container.querySelector('.pae-function-binding [role="alert"]');
		assert.ok(message && !UUID.test(message.textContent ?? ''), 'Inline Message without UUID');
		assert.strictEqual(view.container.querySelector('.pae-function-binding')!.getAttribute('data-pae-state'), 'invalid');
		assert.strictEqual(save().disabled, true);
		view.choose(view.labelled<HTMLSelectElement>(INSPECTOR_FUNCTION_BINDING_SOURCE_MARKER, 'x'), 'input');
		assert.strictEqual(save().disabled, true, 'a source change back to input starts without the key of another source');
		// Key Normalization: a whitespace-only key is no key (Inline Message, Save disabled); UI input is trimmed like the model
		key().value = '   ';
		key().dispatchEvent(new Event('change'));
		assert.strictEqual(save().disabled, true, 'a whitespace-only key is invalid');
		assert.ok(view.container.querySelector('.pae-function-binding [role="alert"]'), 'Inline Message for a whitespace-only key');
		key().value = '  jump ';
		key().dispatchEvent(new Event('change'));
		assert.strictEqual(save().disabled, false);
		assert.strictEqual(key().value, 'jump', 'the normalized key is presented');

		save().click();
		await view.settle();
		const updated = view.project.functionBindings()[0];
		assert.deepStrictEqual([updated.execution.kind, updated.inputs, updated.parameters, updated.target.merge.kind], ['input', { x: { source: 'input', key: 'jump' } }, { a: { source: 'constant', value: 0.25 } }, 'overlay']);
		assert.strictEqual(save().disabled, true);
		assert.strictEqual(key().value, 'jump', 'the stored key is presented after Save');

		// Header Delete (destructive) = DELETE of the Selected Binding; the stale Selection is cleared -> neutral
		const remove = view.marker<HTMLButtonElement>(INSPECTOR_ACTION_DELETE_MARKER)!;
		assert.deepStrictEqual([remove.classList.contains('pae-destructive'), remove.getAttribute('aria-label')], [true, 'Delete Identity → Player > Fatigue']);
		remove.click();
		await view.settle();
		assert.deepStrictEqual(view.project.functionBindings(), []);
		assert.strictEqual(view.selection.selection, undefined);
		assert.ok(view.marker(INSPECTOR_EMPTY_MARKER));
		view.model.dispose();
	});
	test('Persistence Binding: Save primitive Binding (key slot1) -> Binding Section Save = INSERT; an empty key is an Inline Message without a request', async () => {
		const view = createView({
			functions: [createFunctionRegistryEntry({ uuid: SAVE_FN, ...toFunctionRegistryEntryInput(saveDefinition, 1) }, undefined, now)],
			columns: [
				{ uuid: PROFILE, index: 3, name: 'profile', kind: TableColumnKind.Json, not_null: false, writable: true, searchable: false, unique: false, enum: null, element_kind: null },
				{ uuid: SAVED, index: 4, name: 'saved', kind: TableColumnKind.Bool, not_null: false, writable: true, searchable: false, unique: false, enum: null, element_kind: null },
			],
		});
		await view.show(ROW, PLAYER);
		view.marker<HTMLButtonElement>(INSPECTOR_BINDING_ADD_MARKER)!.click();
		view.choose(view.marker<HTMLSelectElement>(INSPECTOR_BINDING_CANDIDATE_MARKER)!, `function:${SAVE_FN}`);
		const control = <T extends HTMLElement>(text: string) => {
			const label = [...view.container.querySelectorAll('.pae-binding-definition label')].find(element => element.textContent === text)!;
			return view.container.querySelector<T>(`#${label.getAttribute('for')}`)!;
		};
		// Save target = bool column; data = a json column of the Selected Row (source: state); key = constant text.
		view.choose(control<HTMLSelectElement>('Target'), SAVED);
		view.choose(control<HTMLSelectElement>('Execution'), 'event');
		view.choose(control<HTMLSelectElement>('data column'), PROFILE);
		const save = view.marker<HTMLButtonElement>(INSPECTOR_BINDING_SAVE_MARKER)!;
		const key = control<HTMLInputElement>('key value');
		key.value = '   ';
		save.click();
		await view.settle();
		const alert = view.container.querySelector('.pae-binding-form [role="alert"]');
		assert.ok(alert && /key/.test(alert.textContent ?? '') && !UUID.test(alert.textContent ?? ''), `Inline Message without UUID: ${alert?.textContent}`);
		assert.deepStrictEqual(view.project.requests, [], 'an invalid Initial Binding Definition sends no request');

		key.value = 'slot1';
		save.click();
		await view.settle();
		const [inserted] = view.project.functionBindings();
		assert.deepStrictEqual([inserted.function.uuid, inserted.execution.kind, inserted.inputs, inserted.parameters, inserted.target], [
			SAVE_FN, 'event', { data: { source: 'state', address: { table_uuid: PLAYER, row_uuid: ROW, column_uuid: PROFILE } } },
			{ key: { source: 'constant', value: 'slot1' } }, { address: { table_uuid: PLAYER, row_uuid: ROW, column_uuid: SAVED }, merge: { kind: 'overwrite' } },
		]);
		assert.deepStrictEqual(Object.keys(inserted).sort(), ['constructor', 'created_at', 'execution', 'function', 'index', 'inputs', 'parameters', 'target', 'uuid'], 'no trigger / operation / persistence field');
		assert.deepStrictEqual(view.all(INSPECTOR_BINDING_MARKER).map(item => item.textContent), ['save → Player > saved']);
		view.model.dispose();
	});

	test('Function Binding constructor: one Control per constructor element (kind dispatch, enumerated select), explicit / default state markers, Reset to Default per element -> Header Save = UPDATE constructor only (editor.function-binding-constructor)', async () => {
		const view = createView({
			functions: [
				// subtract_b without a Registry default: the Code Primitive default (false) is the effective value
				createFunctionRegistryEntry({ ...toFunctionRegistryEntryInput(linearDefinition, 1), uuid: LINEAR_FN, constructor: [{ name: 'subtract_b', kind: 'bool' }] }, undefined, now),
				createFunctionRegistryEntry({ ...toFunctionRegistryEntryInput(compareDefinition, 2), uuid: COMPARE_FN }, undefined, now),
			],
		});
		await view.show(ROW, PLAYER);
		const linear = await view.model.insertFunctionBinding({ functionUuid: LINEAR_FN, columnUuid: FATIGUE, inputs: { x: { source: 'time' } }, parameters: { a: { source: 'constant', value: 1 } } });
		const compare = await view.model.insertFunctionBinding({ functionUuid: COMPARE_FN, columnUuid: FATIGUE, inputs: { a: { source: 'time' } }, constructor_: { op: 'ge' } });
		const save = () => view.marker<HTMLButtonElement>(INSPECTOR_ACTION_SAVE_MARKER)!;
		const control = <T extends HTMLElement>(name: string) => view.marker<T>(INSPECTOR_FUNCTION_BINDING_CONSTRUCTOR_MARKER, name)!;
		const reset = (name: string) => view.marker<HTMLButtonElement>(INSPECTOR_FUNCTION_BINDING_CONSTRUCTOR_RESET_MARKER, name)!;

		// Absent key: the effective default is presented (state default), Reset disabled, nothing stored
		await view.show(linear);
		let subtract = control<HTMLInputElement>('subtract_b');
		assert.deepStrictEqual([subtract.tagName, subtract.type, subtract.checked, subtract.getAttribute('data-pae-state'), reset('subtract_b').disabled, save().disabled], ['INPUT', 'checkbox', false, 'default', true, true]);
		assert.deepStrictEqual([reset('subtract_b').getAttribute('aria-label'), reset('subtract_b').classList.contains('codicon-discard')], ['Reset subtract_b to Default', true]);
		assert.strictEqual(view.all(INSPECTOR_FUNCTION_BINDING_CONSTRUCTOR_MARKER).length, 1, 'one Control per constructor element');
		assert.ok(!UUID.test(view.container.textContent ?? ''), 'no UUID is displayed');

		// Check then uncheck: the value equal to the default is an explicit key (not normalised to absent)
		subtract.checked = true;
		subtract.dispatchEvent(new Event('change'));
		subtract = control<HTMLInputElement>('subtract_b');
		subtract.checked = false;
		subtract.dispatchEvent(new Event('change'));
		assert.deepStrictEqual([control('subtract_b').getAttribute('data-pae-state'), reset('subtract_b').disabled, save().disabled], ['explicit', false, false]);
		assert.deepStrictEqual(view.project.requests.filter(r => r.operation === 'update'), [], 'Edit Values are not Mutations');
		save().click();
		await view.settle();
		const updates = () => view.project.requests.filter(r => r.operation === 'update').map(r => r.request.payload);
		assert.deepStrictEqual(updates(), [{ constructor: { subtract_b: false } }], 'Save UPDATEs constructor only');
		assert.deepStrictEqual(view.project.functionBindings().find(b => b.uuid === linear)!.constructor, { subtract_b: false });
		assert.deepStrictEqual([control('subtract_b').getAttribute('data-pae-state'), save().disabled], ['explicit', true]);

		// Reset to Default -> Save: the key is deleted ({}), the default is presented again
		reset('subtract_b').click();
		assert.deepStrictEqual([control('subtract_b').getAttribute('data-pae-state'), reset('subtract_b').disabled, save().disabled], ['default', true, false]);
		save().click();
		await view.settle();
		assert.deepStrictEqual(updates()[1], { constructor: {} });
		assert.deepStrictEqual(view.project.functionBindings().find(b => b.uuid === linear)!.constructor, {});
		assert.deepStrictEqual([control('subtract_b').getAttribute('data-pae-state'), (control<HTMLInputElement>('subtract_b')).checked], ['default', false]);

		// Enumerated text: a select of exactly the Code Primitive values; Reset keeps only the other keys (none here -> {})
		await view.show(compare);
		const op = control<HTMLSelectElement>('op');
		assert.deepStrictEqual([op.tagName, [...op.options].map(o => o.value), op.value, op.getAttribute('data-pae-state')], ['SELECT', compareOperators, 'ge', 'explicit']);
		view.choose(op, 'eq');
		assert.deepStrictEqual([control('op').getAttribute('data-pae-state'), control<HTMLSelectElement>('op').value, save().disabled], ['explicit', 'eq', false], 'the default value chosen stays explicit');
		reset('op').click();
		assert.deepStrictEqual([control('op').getAttribute('data-pae-state'), control<HTMLSelectElement>('op').value], ['default', 'eq']);
		save().click();
		await view.settle();
		assert.deepStrictEqual(view.project.functionBindings().find(b => b.uuid === compare)!.constructor, {});
		view.model.dispose();
	});

	test('Function Binding constructor: a value invalid for the kind is an Inline Message next to the Control, Save disabled (editor.function-binding-constructor)', async () => {
		const view = createView({
			functions: [createFunctionRegistryEntry({
				uuid: LINEAR_FN, index: 1, name: 'scaled', label: 'Scaled', executor: 'math.identity',
				input: [{ name: 'x', kind: 'double' }], constructor: [{ name: 'scale', kind: 'double', default: 2 }], parameters: [], output: { kind: 'double' },
			}, undefined, now)],
		});
		await view.show(ROW, PLAYER);
		const binding = await view.model.insertFunctionBinding({ functionUuid: LINEAR_FN, columnUuid: FATIGUE, inputs: { x: { source: 'time' } } });
		await view.show(binding);
		const scale = () => view.marker<HTMLInputElement>(INSPECTOR_FUNCTION_BINDING_CONSTRUCTOR_MARKER, 'scale')!;
		const save = () => view.marker<HTMLButtonElement>(INSPECTOR_ACTION_SAVE_MARKER)!;
		assert.deepStrictEqual([scale().value, scale().getAttribute('data-pae-state')], ['2', 'default']);
		scale().value = 'abc';
		scale().dispatchEvent(new Event('change'));
		const message = scale().parentElement!.querySelector('[role="alert"]');
		assert.ok(message && /scale/.test(message.textContent ?? '') && !UUID.test(message.textContent ?? ''), `Inline Message next to the Control: ${message?.textContent}`);
		assert.deepStrictEqual([scale().value, scale().getAttribute('aria-invalid'), save().disabled], ['abc', 'true', true], 'the rejected draft stays presented, Save disabled');
		scale().value = '2.5';
		scale().dispatchEvent(new Event('change'));
		assert.deepStrictEqual([scale().getAttribute('data-pae-state'), save().disabled], ['explicit', false]);
		save().click();
		await view.settle();
		assert.deepStrictEqual(view.project.functionBindings()[0].constructor, { scale: 2.5 });
		view.model.dispose();
	});

	test('Function Binding execution.contexts: frontend / backend multi-select, unspecified notice, empty set Inline Message, Header Save = UPDATE execution.contexts only (binding.execution-context)', async () => {
		const view = createView();
		await view.show(ROW, PLAYER);
		const bindingUuid = await view.model.insertFunctionBinding({ functionUuid: FN, columnUuid: FATIGUE, inputs: { x: { source: 'time' } } });
		assert.ok(!Object.prototype.hasOwnProperty.call(view.project.functionBindings()[0].execution, 'contexts'), 'creation sets no contexts default');
		await view.show(bindingUuid);
		const group = () => view.marker<HTMLFieldSetElement>(INSPECTOR_FUNCTION_BINDING_CONTEXTS_MARKER)!;
		const box = (value: string) => view.marker<HTMLInputElement>(INSPECTOR_FUNCTION_BINDING_CONTEXT_MARKER, value)!;
		const toggle = (value: string, checked: boolean) => {
			box(value).checked = checked;
			box(value).dispatchEvent(new Event('change'));
		};
		const save = () => view.marker<HTMLButtonElement>(INSPECTOR_ACTION_SAVE_MARKER)!;

		// Unspecified: no option checked, the Build reject notice (status, not an error), Save disabled, nothing written
		assert.deepStrictEqual(view.all(INSPECTOR_FUNCTION_BINDING_CONTEXT_MARKER).map(element => [element.getAttribute('data-pae-item'), (element as HTMLInputElement).type, (element as HTMLInputElement).checked]), [['frontend', 'checkbox', false], ['backend', 'checkbox', false]]);
		assert.strictEqual(group().getAttribute('data-pae-state'), 'unspecified');
		const notice = group().querySelector('[role="status"]');
		assert.ok(notice && /Build rejects/.test(notice.textContent ?? ''), `notice: ${notice?.textContent}`);
		assert.deepStrictEqual([group().querySelector('[role="alert"]'), save().disabled], [null, true]);
		assert.ok(!UUID.test(view.container.textContent ?? ''), 'no UUID is displayed');

		// Select frontend and backend -> Save = UPDATE { execution: { contexts } } only
		toggle('frontend', true);
		toggle('backend', true);
		assert.deepStrictEqual([group().getAttribute('data-pae-state'), box('frontend').checked, box('backend').checked, group().querySelector('[role="status"]'), save().disabled], ['specified', true, true, null, false]);
		assert.deepStrictEqual(view.project.requests.filter(r => r.operation === 'update'), [], 'Edit Values are not Mutations');
		save().click();
		await view.settle();
		const updates = () => view.project.requests.filter(r => r.operation === 'update').map(r => r.request.payload);
		assert.deepStrictEqual(updates(), [{ execution: { contexts: ['frontend', 'backend'] } }]);
		assert.deepStrictEqual(view.project.functionBindings()[0].execution, { kind: 'tick', contexts: ['frontend', 'backend'] });
		assert.deepStrictEqual([group().getAttribute('data-pae-state'), box('frontend').checked, box('backend').checked, save().disabled], ['specified', true, true, true]);

		// Clearing every option: Inline Message next to the Control, Save disabled (no return to unspecified)
		toggle('frontend', false);
		toggle('backend', false);
		const message = group().querySelector('[role="alert"]');
		assert.ok(message && /at least one/.test(message.textContent ?? '') && !UUID.test(message.textContent ?? ''), `Inline Message: ${message?.textContent}`);
		assert.deepStrictEqual([group().getAttribute('aria-invalid'), group().getAttribute('data-pae-state'), save().disabled], ['true', 'specified', true]);
		toggle('backend', true);
		assert.deepStrictEqual([group().querySelector('[role="alert"]'), save().disabled], [null, false]);
		save().click();
		await view.settle();
		assert.deepStrictEqual(updates()[1], { execution: { contexts: ['backend'] } });
		assert.deepStrictEqual(view.project.functionBindings()[0].execution, { kind: 'tick', contexts: ['backend'] });
		// execution.kind edit keeps the contexts
		view.choose(view.marker<HTMLSelectElement>(INSPECTOR_FUNCTION_BINDING_EXECUTION_MARKER)!, 'event');
		save().click();
		await view.settle();
		assert.deepStrictEqual(updates()[2], { execution: { kind: 'event' } });
		assert.deepStrictEqual(view.project.functionBindings()[0].execution, { kind: 'event', contexts: ['backend'] });
		view.model.dispose();
	});

	test('Binding creation form: execution.contexts is initially unspecified with the Build notice, never blocks Save, and is stored by the same INSERT (editor.binding-create-execution-context)', async () => {
		const view = createView();
		await view.show(ROW, PLAYER);
		const open = (candidate: string) => {
			view.marker<HTMLButtonElement>(INSPECTOR_BINDING_ADD_MARKER)!.click();
			view.choose(view.marker<HTMLSelectElement>(INSPECTOR_BINDING_CANDIDATE_MARKER)!, candidate);
		};
		const group = () => view.marker<HTMLFieldSetElement>(INSPECTOR_BINDING_CONTEXTS_MARKER)!;
		const save = () => view.marker<HTMLButtonElement>(INSPECTOR_BINDING_SAVE_MARKER)!;
		const toggle = (value: string) => {
			const box = view.marker<HTMLInputElement>(INSPECTOR_BINDING_CONTEXT_MARKER, value)!;
			box.checked = !box.checked;
			box.dispatchEvent(new Event('change'));
		};
		/** [state, checked options, notices, Save disabled] */
		const state = () => [
			group().getAttribute('data-pae-state'),
			view.all(INSPECTOR_BINDING_CONTEXT_MARKER).filter(box => (box as HTMLInputElement).checked).map(box => box.getAttribute('data-pae-item')),
			[...group().querySelectorAll('[role="status"]')].map(notice => /Build rejects/.test(notice.textContent ?? '')),
			save().disabled,
		];
		const executions = () => view.project.functionBindings().map(entry => entry.execution);

		// Initially unspecified: both options unchecked, the notice before Save, Save enabled
		open(`function:${FN}`);
		assert.deepStrictEqual(view.all(INSPECTOR_BINDING_CONTEXT_MARKER).map(box => [box.getAttribute('data-pae-item'), (box as HTMLInputElement).type, view.container.querySelector(`label[for="${box.id}"]`)?.textContent]), [['frontend', 'checkbox', 'frontend'], ['backend', 'checkbox', 'backend']]);
		assert.deepStrictEqual(state(), ['unspecified', [], [true], false]);
		assert.ok(!UUID.test(view.container.textContent ?? ''), 'no UUID is displayed');

		// Not selected -> created unspecified: no default, no empty set
		save().click();
		await view.settle();
		assert.deepStrictEqual(executions(), [{ kind: 'tick' }]);

		// Selected -> the notice disappears; the same INSERT stores the selection
		open(`function:${FN}`);
		toggle('backend');
		assert.deepStrictEqual(state(), ['specified', ['backend'], [], false]);
		toggle('frontend');
		assert.deepStrictEqual(state(), ['specified', ['frontend', 'backend'], [], false]);
		save().click();
		await view.settle();
		assert.deepStrictEqual(executions()[1], { kind: 'tick', contexts: ['frontend', 'backend'] });

		// Every option deselected -> unspecified again (not an invalid empty set)
		open(`function:${FN}`);
		toggle('backend');
		toggle('backend');
		assert.deepStrictEqual(state(), ['unspecified', [], [true], false]);
		assert.strictEqual(group().querySelector('[role="alert"]'), null);
		save().click();
		await view.settle();
		assert.deepStrictEqual(executions()[2], { kind: 'tick' });
		assert.deepStrictEqual(view.project.requests.map(r => [r.operation, r.request.target.kind]), Array(3).fill(['insert', 'function_binding']), 'one INSERT per creation, no UPDATE');

		// A Renderer Binding has no Execution Context
		open(`renderer:${REND}`);
		assert.deepStrictEqual([group(), save().disabled], [null, false]);
		view.model.dispose();
	});

	test('Execution Context options are units in both forms: a narrow Inspector wraps whole options, label click / keyboard activation / Save are unchanged (editor.execution-context-option-layout)', async () => {
		const view = createView();
		view.container.classList.add('pae-inspector');
		document.body.appendChild(view.container);
		try {
			const checkLayout = (groupMarker: string, optionMarker: string) => {
				const group = view.marker(groupMarker)!;
				const boxes = view.all(optionMarker) as HTMLInputElement[];
				assert.deepStrictEqual(boxes.map(box => box.getAttribute('data-pae-item')), ['frontend', 'backend']);
				const labels = boxes.map(box => box.labels![0]);
				/** Per option: the lines of its checkbox and its label, as the vertical center. */
				const lines = (width: number) => {
					group.style.width = `${width}px`;
					return boxes.map((box, index) => [box, labels[index]].map(element => {
						const { top, height } = element.getBoundingClientRect();
						return top + height / 2;
					}));
				};
				const isUnit = (width: number) => {
					const measured = lines(width);
					for (const [index, [box, label]] of measured.entries()) {
						assert.ok(Math.abs(box - label) < 5, `${groupMarker} ${labels[index].textContent} at ${width}px: checkbox ${box}, label ${label}`);
						assert.strictEqual(labels[index].getClientRects().length, 1);
						assert.ok(boxes[index].getBoundingClientRect().right <= labels[index].getBoundingClientRect().left, 'the label follows its checkbox');
					}
					return measured[1][0] - measured[0][0] > 5; // backend is below frontend
				};

				// Wide: both options on one line
				const wide = 1000;
				assert.strictEqual(mainWindow.getComputedStyle(group).display, 'flex', 'the Editor stylesheet is loaded');
				assert.strictEqual(isUnit(wide), false);
				// The finding: the line has room for the backend checkbox, not for its label -> the whole option wraps
				const left = group.getBoundingClientRect().left;
				const backend = labels[1].getBoundingClientRect();
				const finding = Math.round((backend.left + backend.right) / 2 - left);
				const narrowest = Math.ceil(Math.max(...boxes.map((box, index) => labels[index].getBoundingClientRect().right - box.getBoundingClientRect().left)));
				assert.strictEqual(isUnit(finding), true);
				// Room for one option per line, and every width in between
				assert.strictEqual(isUnit(narrowest), true);
				for (let width = narrowest; width <= finding + 100; width++) {
					isUnit(width);
				}
				group.style.width = '';
			};
			/** A label click selects the option; the checkbox is a focusable native Control that toggles by activation (Space). */
			const checkOperation = (optionMarker: string) => {
				const box = (value: string) => view.marker<HTMLInputElement>(optionMarker, value)!;
				box('backend').labels![0].click();
				assert.deepStrictEqual([box('frontend').checked, box('backend').checked], [false, true]);
				box('frontend').focus();
				assert.deepStrictEqual([document.activeElement === box('frontend'), box('frontend').tabIndex, box('frontend').disabled], [true, 0, false]);
				box('frontend').click();
				assert.deepStrictEqual([box('frontend').checked, box('backend').checked], [true, true]);
			};

			// Creation form
			await view.show(ROW, PLAYER);
			view.marker<HTMLButtonElement>(INSPECTOR_BINDING_ADD_MARKER)!.click();
			view.choose(view.marker<HTMLSelectElement>(INSPECTOR_BINDING_CANDIDATE_MARKER)!, `function:${FN}`);
			checkLayout(INSPECTOR_BINDING_CONTEXTS_MARKER, INSPECTOR_BINDING_CONTEXT_MARKER);
			checkOperation(INSPECTOR_BINDING_CONTEXT_MARKER);
			view.marker<HTMLButtonElement>(INSPECTOR_BINDING_SAVE_MARKER)!.click();
			await view.settle();
			assert.deepStrictEqual(view.project.functionBindings().map(entry => entry.execution), [{ kind: 'tick', contexts: ['frontend', 'backend'] }]);

			// Component of an existing Function Binding (created unspecified)
			const bindingUuid = await view.model.insertFunctionBinding({ functionUuid: FN, columnUuid: FATIGUE, inputs: { x: { source: 'time' } } });
			await view.show(bindingUuid);
			checkLayout(INSPECTOR_FUNCTION_BINDING_CONTEXTS_MARKER, INSPECTOR_FUNCTION_BINDING_CONTEXT_MARKER);
			checkOperation(INSPECTOR_FUNCTION_BINDING_CONTEXT_MARKER);
			view.marker<HTMLButtonElement>(INSPECTOR_ACTION_SAVE_MARKER)!.click();
			await view.settle();
			assert.deepStrictEqual(view.project.requests.filter(r => r.operation === 'update').map(r => r.request.payload), [{ execution: { contexts: ['frontend', 'backend'] } }]);
		} finally {
			view.container.remove();
			view.model.dispose();
		}
	});
});
