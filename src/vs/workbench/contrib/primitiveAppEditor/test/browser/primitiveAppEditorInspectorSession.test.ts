/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Inspector view wiring and Empty Value (editor.inspector-property-empty-value)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (4. Registry Driven Inspector, 6. Empty Value)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { INSPECTOR_ACTION_DELETE_MARKER, INSPECTOR_ACTION_SAVE_MARKER, INSPECTOR_DRAFT_MARKER } from '../../browser/primitiveAppEditorInspectorBinding.js';
import { InspectorViewSession, renderInspectorView } from '../../browser/primitiveAppEditorInspectorSession.js';
import { INSPECTOR_PROPERTY_BOOL_SET_FALSE_MARKER, INSPECTOR_PROPERTY_BOOL_UNSET_MARKER, INSPECTOR_PROPERTY_CONTROL_MARKER, INSPECTOR_PROPERTY_MARKER, INSPECTOR_PROPERTY_MESSAGE_MARKER } from '../../browser/primitiveAppEditorInspectorProperties.js';
import { DataEditorTabs } from '../../common/dataEditor.js';
import { IDynamicResolveContext, IDynamicSelection } from '../../common/dynamicResolve.js';
import { EnumRegistryIndex } from '../../common/enumRegistry.js';
import { IInspectorView, IInspectorViewContent, isInspectorEmpty, RegistryDrivenInspector } from '../../common/inspector.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { RegistryMigrationRejectedError } from '../../common/registryService.js';
import { IResolverOperationRequest, IResolverServices, ResolverOperation } from '../../common/resolver.js';
import { ITableRegistryColumn, ITableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';

const PLAYER = '00000000-0000-4000-8000-0000000000a2';
const NAME = '00000000-0000-4000-8000-0000000000c0';
const NOTE = '00000000-0000-4000-8000-0000000000c1';
const TITLE = '00000000-0000-4000-8000-0000000000c2';
const HP = '00000000-0000-4000-8000-0000000000c3';
const ALICE = '00000000-0000-4000-8000-0000000000b1';
const BOB = '00000000-0000-4000-8000-0000000000b2';

function column(uuid: string, index: number, name: string, kind: TableColumnKind, notNull: boolean): ITableRegistryColumn {
	return { uuid, index, name, kind, not_null: notNull, writable: true, searchable: false, unique: false, enum: null, element_kind: null };
}

const table: ITableRegistryEntry = {
	uuid: PLAYER, index: 0, schema: LogicalNamespace.Items, name: 'player', label: 'Player', created_at: '2026-11-29T00:00:00.000Z',
	columns: [
		column(NAME, 0, 'name', TableColumnKind.Text, false),
		column(NOTE, 1, 'note', TableColumnKind.Text, false),
		column(TITLE, 2, 'title', TableColumnKind.Text, true),
		column(HP, 3, 'hp', TableColumnKind.Int, true),
	],
};

const context: IDynamicResolveContext = {
	tables: [table], enums: new EnumRegistryIndex([]), enumEntries: [], relations: [], functions: [], renderers: [], assets: [], functionBindings: [], rendererBindings: [],
};

/** Raw Data of one table behind the generic `select` / `update` Primitives; records every `update` request. */
function createRawData() {
	const rows = new Map<string, Record<string, unknown>>([
		[ALICE, { [NAME]: 'Alice', [NOTE]: null, [TITLE]: 'Knight', [HP]: 50 }],
		[BOB, { [NAME]: 'Bob', [NOTE]: '', [TITLE]: '', [HP]: 30 }],
	]);
	const updates: Record<string, unknown>[] = [];
	const inserts: { readonly table: string | undefined; readonly rowUuid: string; readonly payload: Record<string, unknown> }[] = [];
	const result = (operation: ResolverOperation, value: unknown) => ({ operation, kind: 'raw', result: value });
	const api = {
		select: async (request: IResolverOperationRequest) => {
			const rowUuid = (request.address as { row_uuid?: string } | undefined)?.row_uuid;
			return result(ResolverOperation.Select, [...rows].filter(([uuid]) => rowUuid === undefined || uuid === rowUuid).map(([uuid, values]) => ({ uuid, values: { ...values } })));
		},
		update: async (request: IResolverOperationRequest) => {
			const address = request.address as { row_uuid: string };
			const payload = request.payload as Record<string, unknown>;
			updates.push(payload);
			Object.assign(rows.get(address.row_uuid)!, payload);
			return result(ResolverOperation.Update, 1);
		},
		insert: async (request: IResolverOperationRequest) => {
			const rowUuid = (request.address as { row_uuid: string }).row_uuid;
			inserts.push({ table: request.target.uuid ?? undefined, rowUuid, payload: request.payload as Record<string, unknown> });
			rows.set(rowUuid, { [NAME]: null, [NOTE]: null, [TITLE]: null, [HP]: null, ...(request.payload as Record<string, unknown>) });
			return result(ResolverOperation.Insert, { uuid: rowUuid });
		},
		delete: async () => { throw new Error('unexpected delete'); },
	};
	return { rows, updates, inserts, api };
}

suite('PrimitiveAppEditor Inspector view wiring and Empty Value', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	function createView() {
		const raw = createRawData();
		const apis: IResolverServices['database'][] = [];
		const session = new InspectorViewSession({ loadResolveContext: async () => context, tabs: new DataEditorTabs() }, services => { apis.push(services.database); return raw.api; });
		const container = document.createElement('div');
		const refreshes: number[] = [];
		const database = { transaction: async () => { throw new Error('unused'); } } as unknown as IResolverServices['database'];
		let services = { database } as IResolverServices;
		let model: RegistryDrivenInspector | undefined;
		/** One render of the Inspector view: resolve the Shared Selection with the held Inspector and render it. */
		const selected: (IDynamicSelection | undefined)[] = [];
		const render = async (rowUuid: string, draft = false) => {
			const resolved = await session.resolve(services, { uuid: rowUuid, table_uuid: PLAYER, ...(draft ? { draft: true as const } : {}) });
			model = resolved.model;
			renderInspectorView(container, resolved.view, resolved.model, { refresh: () => refreshes.push(1), open: () => { }, clearSelection: () => { }, changed: () => { }, select: selection => selected.push(selection) });
			return resolved;
		};
		const control = (columnUuid: string) => container.querySelector<HTMLInputElement>(`[data-pae-marker="${INSPECTOR_PROPERTY_CONTROL_MARKER}"][data-pae-item="${columnUuid}"]`)!;
		const change = (columnUuid: string, value: string) => {
			const element = control(columnUuid);
			element.value = value;
			element.dispatchEvent(new Event('change'));
		};
		const state = (columnUuid: string) => {
			const view = model!.view;
			assert.ok(!isInspectorEmpty(view));
			return (view as IInspectorViewContent).properties!.components.find(component => component.control.columnUuid === columnUuid)!.state;
		};
		return {
			raw, session, container, refreshes, apis, render, control, change, state, selected,
			model: () => model!,
			reopen: () => { services = { database: { transaction: async () => { throw new Error('unused'); } } } as unknown as IResolverServices; },
		};
	}

	test('one RegistryDrivenInspector per open project database; Control change -> Edit Value; draft survives a re-render', async () => {
		const view = createView();
		const first = (await view.render(ALICE)).model;
		assert.strictEqual(view.control(NAME).value, 'Alice');

		view.change(NAME, 'Alicia');
		assert.deepStrictEqual([view.state(NAME).value, view.state(NAME).dirty], ['Alicia', true], 'Control change is the Edit Value of the held Inspector');
		assert.deepStrictEqual(view.raw.updates, [], 'Edit Value is not a Mutation');

		const again = (await view.render(ALICE)).model;
		assert.strictEqual(again, first, 'the Inspector is kept across renders of the same project database');
		assert.strictEqual(view.control(NAME).value, 'Alicia', 'the draft is presented after the re-render');
		assert.strictEqual(view.state(NAME).dirty, true);

		view.reopen();
		const reopened = (await view.render(ALICE)).model;
		assert.notStrictEqual(reopened, first, 'a new open project database gets a new Inspector');
		assert.strictEqual(view.apis.length, 2);
		assert.deepStrictEqual([view.control(NAME).value, view.state(NAME).dirty], ['Alice', false], 'a new project never inherits a draft');
		view.session.dispose();
	});

	test('Selection change discards the drafts and the view is rendered again from the stored Raw Data', async () => {
		const view = createView();
		await view.render(ALICE);
		view.change(NAME, 'Alicia');
		await view.render(BOB);
		assert.deepStrictEqual([view.control(NAME).value, view.state(NAME).dirty], ['Bob', false]);
		await view.render(ALICE);
		assert.deepStrictEqual([view.control(NAME).value, view.state(NAME).dirty], ['Alice', false], 'the previous Selection draft is not restored');
		assert.deepStrictEqual(view.raw.updates, []);
		assert.deepStrictEqual(view.refreshes, [], 'no Edit Value hit a stale view');
		view.session.dispose();
	});

	test('Empty Value: nullable text is cleared to absent (never \'\'), dirty compares the normalized value', async () => {
		const view = createView();
		await view.render(ALICE);

		// nullable text stored as null: edited and cleared again is not dirty and is not saved
		assert.strictEqual(view.control(NOTE).value, '');
		view.change(NOTE, 'temporary');
		assert.strictEqual(view.state(NOTE).dirty, true);
		view.change(NOTE, '');
		assert.deepStrictEqual([view.state(NOTE).value, view.state(NOTE).dirty, view.state(NOTE).invalid], [null, false, false]);
		assert.deepStrictEqual((view.model().view as IInspectorViewContent).properties!.save, { dirty: false, invalid: false, enabled: false });
		await assert.rejects(view.model().saveProperties(), /nothing to save/);
		assert.deepStrictEqual(view.raw.updates, []);

		// clearing a nullable text value removes it (absent): the update writes null, not ''
		view.change(NAME, '');
		assert.deepStrictEqual([view.state(NAME).value, view.state(NAME).dirty], [null, true]);
		await view.model().saveProperties();
		assert.deepStrictEqual(view.raw.updates, [{ [NAME]: null }]);
		assert.strictEqual(view.raw.rows.get(ALICE)![NAME], null);
		view.session.dispose();
	});

	test('Empty Value: not_null text keeps \'\' as a value, other not_null empty input is absent and required; stored \'\' stays valid', async () => {
		const view = createView();
		await view.render(ALICE);

		view.change(TITLE, '');
		assert.deepStrictEqual([view.state(TITLE).value, view.state(TITLE).dirty, view.state(TITLE).invalid], ['', true, false]);

		view.change(HP, '');
		assert.deepStrictEqual([view.state(HP).value, view.state(HP).invalid, view.state(HP).message], [null, true, 'A value is required.']);
		assert.strictEqual(view.container.querySelector(`[data-pae-marker="${INSPECTOR_PROPERTY_MESSAGE_MARKER}"][data-pae-item="${HP}"]`)?.textContent, 'A value is required.');
		await assert.rejects(view.model().saveProperties(), /invalid/);
		view.change(HP, '50');
		await view.model().saveProperties();
		assert.deepStrictEqual(view.raw.updates, [{ [TITLE]: '' }]);

		// stored '' is a valid Raw Data value and is not changed by presenting it
		await view.render(BOB);
		const presented: IInspectorView = view.model().view;
		assert.ok(!isInspectorEmpty(presented));
		assert.deepStrictEqual([NOTE, TITLE].map(uuid => [view.control(uuid).value, view.state(uuid).dirty, view.state(uuid).invalid]), [['', false, false], ['', false, false]]);
		assert.deepStrictEqual(view.raw.updates, [{ [TITLE]: '' }]);
		view.session.dispose();
	});

	test('Row Draft: Add Row presents an unsaved Row (inspector.draft), Save INSERTs it and the Shared Selection follows the INSERTed Row', async () => {
		const view = createView();
		const DRAFT = '00000000-0000-4000-8000-0000000000d1';
		await view.render(DRAFT, true);
		const marker = (name: string) => view.container.querySelector<HTMLElement>(`[data-pae-marker="${name}"]`);
		assert.ok(marker(INSPECTOR_DRAFT_MARKER), 'the Row Draft state is marked');
		assert.ok(!marker(INSPECTOR_DRAFT_MARKER)!.textContent!.includes(DRAFT), 'the Row identity is never displayed');
		assert.strictEqual(marker('inspector.header')!.textContent, 'New Player row');
		const save = marker(INSPECTOR_ACTION_SAVE_MARKER) as HTMLButtonElement;
		assert.strictEqual(save.disabled, true, 'empty not_null columns keep Save disabled (no default is filled in)');
		assert.strictEqual(marker(INSPECTOR_ACTION_DELETE_MARKER), null);
		assert.deepStrictEqual([NAME, NOTE, TITLE, HP].map(uuid => view.control(uuid).value), ['', '', '', '']);

		view.change(TITLE, 'Mage');
		view.change(HP, '12');
		assert.strictEqual(save.disabled, false, 'Save follows the validated Edit Values');
		assert.deepStrictEqual(view.raw.inserts, [], 'Edit Value is not a Mutation');
		// a re-render of the same Draft keeps its Edit Values
		await view.render(DRAFT, true);
		assert.deepStrictEqual([view.control(TITLE).value, view.control(HP).value], ['Mage', '12']);

		(view.container.querySelector(`[data-pae-marker="${INSPECTOR_ACTION_SAVE_MARKER}"]`) as HTMLButtonElement).click();
		for (let i = 0; i < 5; i++) {
			await new Promise(resolve => setTimeout(resolve, 0));
		}
		assert.deepStrictEqual(view.raw.inserts, [{ table: PLAYER, rowUuid: DRAFT, payload: { [TITLE]: 'Mage', [HP]: 12 } }]);
		assert.deepStrictEqual(view.selected, [{ uuid: DRAFT, table_uuid: PLAYER }], 'the Shared Selection becomes the INSERTed Row');
		// the Shared Selection now names the saved Row: it resolves the Raw Data Row, not a new Draft
		await view.render(DRAFT);
		assert.strictEqual(marker(INSPECTOR_DRAFT_MARKER), null);
		assert.deepStrictEqual([view.control(TITLE).value, view.state(TITLE).dirty], ['Mage', false]);
		view.session.dispose();
	});

	test('Row Draft is discarded by a Selection change before Save', async () => {
		const view = createView();
		const DRAFT = '00000000-0000-4000-8000-0000000000d2';
		await view.render(DRAFT, true);
		view.change(TITLE, 'Mage');
		await view.render(ALICE);
		assert.strictEqual(view.container.querySelector(`[data-pae-marker="${INSPECTOR_DRAFT_MARKER}"]`), null);
		await view.render(DRAFT, true);
		assert.strictEqual(view.control(TITLE).value, '', 'the discarded Draft is not restored');
		assert.deepStrictEqual(view.raw.inserts, []);
		view.session.dispose();
	});

	test('Inline Validation of a Registry definition (editor.inspector-inline-validation): Table name uppercase / duplicate physical name next to the Control with Save disabled; a Save rejected by the Registry Service is shown next to the Control and the value stays an unsaved draft', async () => {
		const ENEMY = '00000000-0000-4000-8000-0000000000a3';
		const enemy: ITableRegistryEntry = { uuid: ENEMY, index: 1, schema: LogicalNamespace.Items, name: 'enemy', created_at: '2026-11-29T00:00:00.000Z', columns: [] };
		const definitions: IDynamicResolveContext = { ...context, tables: [table, enemy] };
		const alters: IResolverOperationRequest[] = [];
		const api = {
			...createRawData().api,
			alter: async (request: IResolverOperationRequest) => {
				alters.push(request);
				throw new Error(`Primitive App Editor Registry Service: migration rejected: table 'hero' cannot be renamed: the physical table 'items__hero' already exists`);
			},
		};
		const session = new InspectorViewSession({ loadResolveContext: async () => definitions, tabs: new DataEditorTabs() }, () => api);
		const services = { database: { transaction: async () => { throw new Error('unused'); } } } as unknown as IResolverServices;
		const container = document.createElement('div');
		const host = { refresh: () => { }, open: () => { }, clearSelection: () => { }, changed: () => { }, select: () => { } };
		const resolved = await session.resolve(services, { uuid: PLAYER });
		renderInspectorView(container, resolved.view, resolved.model, host);
		const control = () => container.querySelector<HTMLInputElement>(`[data-pae-marker="${INSPECTOR_PROPERTY_CONTROL_MARKER}"][data-pae-item="name"]`)!;
		const message = () => control().parentElement!.querySelector(`[data-pae-marker="${INSPECTOR_PROPERTY_MESSAGE_MARKER}"][data-pae-item="name"]`)?.textContent ?? undefined;
		const save = () => container.querySelector<HTMLButtonElement>(`[data-pae-marker="${INSPECTOR_ACTION_SAVE_MARKER}"]`)!;
		const change = (value: string) => {
			control().value = value;
			control().dispatchEvent(new Event('change'));
		};
		assert.strictEqual(control().value, 'player');

		// uppercase: the physical name rule, before Save
		change('Player');
		assert.strictEqual(message(), `Use only lowercase letters (a-z), digits and single underscores, starting with a letter (for example 'player_stats').`);
		assert.strictEqual(control().getAttribute('aria-invalid'), 'true');
		assert.strictEqual(control().parentElement!.getAttribute('data-pae-state'), 'invalid');
		assert.strictEqual(save().disabled, true);

		// duplicate physical name with another Registry table
		change('enemy');
		assert.strictEqual(message(), `Table 'enemy' already uses this name in this schema. Choose another name or schema.`);
		assert.strictEqual(save().disabled, true);
		assert.ok(!container.textContent!.includes(ENEMY), 'no Machine UUID is presented');

		// valid before Save; the Registry Service rejects it on Save (a physical table outside the Registry)
		change('hero');
		assert.strictEqual(message(), undefined);
		assert.strictEqual(save().disabled, false);
		save().click();
		for (let i = 0; i < 10 && !message(); i++) {
			await new Promise(resolve => setTimeout(resolve, 0));
		}
		assert.strictEqual(alters.length, 1);
		assert.strictEqual(message(), `Not saved: The project already has a table 'items__hero'. Choose another name or schema. The edited value is kept as an unsaved draft.`);
		assert.strictEqual(control().value, 'hero', 'the rejected value is presented as the draft');
		assert.strictEqual(control().parentElement!.getAttribute('data-pae-draft'), 'rejected', 'the rejected value is not presented as stored');
		assert.strictEqual(save().disabled, true);
		assert.strictEqual(container.querySelector('.pae-inline-message'), null, 'the reason is next to the Control, not a detached Header message');

		// editing it again re-validates and clears the rejection
		change('hero_2');
		assert.strictEqual(message(), undefined);
		assert.strictEqual(control().parentElement!.getAttribute('data-pae-draft'), 'unsaved');
		assert.strictEqual(save().disabled, false);
		session.dispose();
	});

	test('Registry Save Rejection Target (editor.registry-save-rejection-target): the Inline Message names the Table, Row and Column; a value edited while the names are read is not overwritten', async () => {
		const raw = createRawData();
		const lookup: { pending?: Promise<void> } = {};
		const api = {
			...raw.api,
			select: async (request: IResolverOperationRequest) => { await lookup.pending; return raw.api.select(request); },
			alter: async () => {
				const target = table.columns[1];
				throw new RegistryMigrationRejectedError(`table 'items__player' row '${ALICE}' column 'note': null (text) is not a value of kind 'text' not_null`,
					{ kind: 'value', table_uuid: PLAYER, row_uuid: ALICE, column_uuid: NOTE, value: null, from: target, to: { ...target, not_null: true } });
			},
		};
		const session = new InspectorViewSession({ loadResolveContext: async () => context, tabs: new DataEditorTabs() }, () => api);
		const services = { database: { transaction: async () => { throw new Error('unused'); } } } as unknown as IResolverServices;
		const container = document.body.appendChild(document.createElement('div'));
		const resolved = await session.resolve(services, { uuid: NOTE });
		renderInspectorView(container, resolved.view, resolved.model, { refresh: () => { }, open: () => { }, clearSelection: () => { }, changed: () => { }, select: () => { } });
		const control = () => container.querySelector<HTMLInputElement>(`[data-pae-marker="${INSPECTOR_PROPERTY_CONTROL_MARKER}"][data-pae-item="not_null"]`)!;
		const row = () => control().closest(`[data-pae-marker="${INSPECTOR_PROPERTY_MARKER}"]`)!;
		const message = () => row().querySelector(`[data-pae-marker="${INSPECTOR_PROPERTY_MESSAGE_MARKER}"]`)?.textContent ?? undefined;

		control().click();
		container.querySelector<HTMLButtonElement>(`[data-pae-marker="${INSPECTOR_ACTION_SAVE_MARKER}"]`)!.click();
		for (let i = 0; i < 20 && !message(); i++) {
			await new Promise(resolve => setTimeout(resolve, 0));
		}
		assert.strictEqual(message(), `Not saved: Player · Alice · note: null does not satisfy 'Not null'. The edited value is kept as an unsaved draft.`);
		assert.strictEqual(control().checked, true, 'the rejected value is presented as the draft');
		assert.strictEqual(row().getAttribute('data-pae-draft'), 'rejected');
		assert.ok(!container.textContent!.includes(ALICE) && !container.textContent!.includes('items__'));

		// while the names are read the draft is already kept; a value edited meanwhile keeps its own state
		resolved.model.discardPropertyEdits();
		let release = () => { };
		lookup.pending = new Promise(resolve => release = resolve);
		const state = () => (resolved.model.view as IInspectorViewContent).properties!.components.find(component => component.control.columnUuid === 'not_null')!.state;
		resolved.model.editProperty('not_null', true);
		const saving = resolved.model.save().then(() => undefined, (error: Error) => error);
		for (let i = 0; i < 20 && !state().rejected; i++) {
			await new Promise(resolve => setTimeout(resolve, 0));
		}
		assert.deepStrictEqual([state().value, state().rejected], [true, true]);
		resolved.model.editProperty('not_null', false);
		release();
		assert.match((await saving)!.message, /Player · Alice · note/);
		assert.deepStrictEqual([state().value, state().rejected, state().message], [false, undefined, undefined]);
		session.dispose();
		container.remove();
	});

	suite('Unset Bool (Editor UI 6, editor.bool-unset-state)', () => {
		const TASK = '00000000-0000-4000-8000-0000000000a4';
		const DONE = '00000000-0000-4000-8000-0000000000c4';
		const ACTIVE = '00000000-0000-4000-8000-0000000000c5';
		const EMPTY = '00000000-0000-4000-8000-0000000000b3';
		const STORED = '00000000-0000-4000-8000-0000000000b4';
		const DRAFT = '00000000-0000-4000-8000-0000000000d3';
		const task: ITableRegistryEntry = {
			uuid: TASK, index: 0, schema: LogicalNamespace.Items, name: 'task', label: 'Task', created_at: '2026-11-29T00:00:00.000Z',
			columns: [column(DONE, 0, 'done', TableColumnKind.Bool, true), column(ACTIVE, 1, 'active', TableColumnKind.Bool, false)],
		};

		let container: HTMLElement;
		setup(() => { container = document.body.appendChild(document.createElement('div')); });
		teardown(() => container.remove());

		function createTaskView() {
			const raw = createRawData();
			raw.rows.clear();
			raw.rows.set(EMPTY, { [DONE]: true, [ACTIVE]: null });
			raw.rows.set(STORED, { [DONE]: false, [ACTIVE]: false });
			const session = new InspectorViewSession({ loadResolveContext: async () => ({ ...context, tables: [task] }), tabs: new DataEditorTabs() }, () => raw.api);
			const services = { database: { transaction: async () => { throw new Error('unused'); } } } as unknown as IResolverServices;
			const render = async (uuid: string, draft = false) => {
				const { view, model } = await session.resolve(services, { uuid, table_uuid: TASK, ...(draft ? { draft: true as const } : {}) });
				renderInspectorView(container, view, model, { refresh: () => { }, open: () => { }, clearSelection: () => { }, changed: () => { }, select: () => { } });
			};
			const marked = <T extends HTMLElement>(marker: string, item: string) => container.querySelector<T>(`[data-pae-marker="${marker}"][data-pae-item="${item}"]`);
			const box = (item: string) => marked<HTMLInputElement>(INSPECTOR_PROPERTY_CONTROL_MARKER, item)!;
			const setFalse = (item: string) => marked<HTMLButtonElement>(INSPECTOR_PROPERTY_BOOL_SET_FALSE_MARKER, item);
			const save = () => container.querySelector<HTMLButtonElement>(`[data-pae-marker="${INSPECTOR_ACTION_SAVE_MARKER}"]`)!;
			return {
				raw, session, render, box, setFalse, save,
				presented: (item: string) => ({
					state: box(item).getAttribute('data-pae-state'), indeterminate: box(item).indeterminate, checked: box(item).checked,
					text: marked(INSPECTOR_PROPERTY_BOOL_UNSET_MARKER, item)?.textContent, setFalse: setFalse(item) !== null,
					valid: marked(INSPECTOR_PROPERTY_MARKER, item)!.getAttribute('data-pae-state'), message: marked(INSPECTOR_PROPERTY_MESSAGE_MARKER, item)?.textContent,
				}),
				saveNow: async () => {
					save().click();
					for (let i = 0; i < 5; i++) {
						await new Promise(resolve => setTimeout(resolve, 0));
					}
				},
			};
		}
		const unset = { state: 'unset', indeterminate: true, checked: false, text: 'Not set', setFalse: true, valid: 'valid', message: undefined };
		const isFalse = { state: 'false', indeterminate: false, checked: false, text: undefined, setFalse: false, valid: 'valid', message: undefined };
		const isTrue = { ...isFalse, state: 'true', checked: true };

		test('Row Draft: a not_null bool is unset and required; one operation sets false, focus moves to the checkbox and Save INSERTs only the set value', async () => {
			const view = createTaskView();
			await view.render(DRAFT, true);
			assert.deepStrictEqual([view.presented(DONE), view.presented(ACTIVE), view.save().disabled], [{ ...unset, valid: 'invalid', message: 'A value is required.' }, unset, true]);

			const checkbox = view.box(DONE);
			const button = view.setFalse(DONE)!;
			assert.deepStrictEqual([button.title, button.getAttribute('aria-label')], ['Set done to false', 'Set done to false']);
			button.focus();
			button.click();
			assert.deepStrictEqual({ done: view.presented(DONE), active: view.presented(ACTIVE), save: view.save().disabled, same: view.box(DONE) === checkbox, focused: document.activeElement === checkbox, inserts: view.raw.inserts },
				{ done: isFalse, active: unset, save: false, same: true, focused: true, inserts: [] });

			// the Edit Value survives a re-render as an explicit false; the untouched nullable bool is not completed
			await view.render(DRAFT, true);
			assert.deepStrictEqual([view.presented(DONE), view.presented(ACTIVE)], [isFalse, unset]);
			await view.saveNow();
			assert.deepStrictEqual(view.raw.inserts, [{ table: TASK, rowUuid: DRAFT, payload: { [DONE]: false } }]);
			await view.render(DRAFT);
			assert.deepStrictEqual([view.presented(DONE), view.presented(ACTIVE)], [isFalse, unset]);
			view.session.dispose();
		});

		test('operating the unset checkbox commits true; a further operation commits false', async () => {
			const view = createTaskView();
			await view.render(DRAFT, true);
			view.box(DONE).focus();
			view.box(DONE).click();
			assert.deepStrictEqual([view.presented(DONE), view.save().disabled, document.activeElement === view.box(DONE)], [isTrue, false, true]);
			view.box(DONE).click();
			assert.deepStrictEqual([view.presented(DONE), view.save().disabled], [isFalse, false]);
			view.session.dispose();
		});

		test('stored null and stored false are presented differently; presenting saves nothing and null -> false is a change', async () => {
			const view = createTaskView();
			await view.render(STORED);
			assert.deepStrictEqual([view.presented(DONE), view.presented(ACTIVE), view.save().disabled], [isFalse, isFalse, true]);
			await view.render(EMPTY);
			assert.deepStrictEqual([view.presented(DONE), view.presented(ACTIVE), view.save().disabled, view.raw.updates], [isTrue, unset, true, []]);
			view.setFalse(ACTIVE)!.click();
			assert.deepStrictEqual([view.presented(ACTIVE), view.save().disabled], [isFalse, false]);
			await view.saveNow();
			assert.deepStrictEqual(view.raw.updates, [{ [ACTIVE]: false }]);
			view.session.dispose();
		});
	});

	test('Edit Value Commit (editor.inspector-input-commit): input while the Control keeps focus enables Save, one click on Save saves the typed value, an invalid intermediate value is an Inline Message with Save disabled', async () => {
		const view = createView();
		await view.render(ALICE);
		document.body.appendChild(view.container);
		const save = () => view.container.querySelector<HTMLButtonElement>(`[data-pae-marker="${INSPECTOR_ACTION_SAVE_MARKER}"]`)!;
		const message = () => view.container.querySelector(`[data-pae-marker="${INSPECTOR_PROPERTY_MESSAGE_MARKER}"][data-pae-item="${HP}"]`);
		const hp = view.control(HP);
		hp.focus();
		const type = (value: string) => {
			hp.value = value;
			hp.dispatchEvent(new Event('input'));
		};
		assert.strictEqual(save().disabled, true, 'nothing to save before the input');

		// an intermediate empty / invalid value is validated by the existing rules (not_null int)
		type('');
		assert.deepStrictEqual([view.state(HP).invalid, message()?.textContent, save().disabled], [true, 'A value is required.', true]);

		// no change / blur event: the input alone is the Edit Value and Save is enabled at once
		type('42');
		assert.deepStrictEqual({
			state: [view.state(HP).value, view.state(HP).dirty, view.state(HP).invalid],
			message: message(),
			save: save().disabled,
			sameControl: view.control(HP) === hp,
			focused: document.activeElement === hp,
			draft: hp.parentElement!.getAttribute('data-pae-draft'),
			updates: view.raw.updates,
		}, { state: [42, true, false], message: null, save: false, sameControl: true, focused: true, draft: 'unsaved', updates: [] });

		// the change that follows the input with the same value is not a second Edit Value
		hp.dispatchEvent(new Event('change'));
		assert.deepStrictEqual([view.state(HP).value, view.state(HP).dirty], [42, true]);

		// one pointer click on Save while the Control still has focus saves the typed value
		save().click();
		for (let i = 0; i < 5; i++) {
			await new Promise(resolve => setTimeout(resolve, 0));
		}
		assert.deepStrictEqual([view.raw.updates, view.raw.rows.get(ALICE)![HP]], [[{ [HP]: 42 }], 42]);
		view.container.remove();
		view.session.dispose();
	});
});
