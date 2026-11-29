/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Inspector view wiring and Empty Value (editor.inspector-property-empty-value)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (4. Registry Driven Inspector, 6. Empty Value)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { InspectorViewSession, renderInspectorView } from '../../browser/primitiveAppEditorInspectorSession.js';
import { INSPECTOR_PROPERTY_CONTROL_MARKER, INSPECTOR_PROPERTY_MESSAGE_MARKER } from '../../browser/primitiveAppEditorInspectorProperties.js';
import { DataEditorTabs } from '../../common/dataEditor.js';
import { IDynamicResolveContext } from '../../common/dynamicResolve.js';
import { EnumRegistryIndex } from '../../common/enumRegistry.js';
import { IInspectorView, IInspectorViewContent, isInspectorEmpty, RegistryDrivenInspector } from '../../common/inspector.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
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
	return { uuid, index, name, kind, not_null: notNull, writable: true, searchable: false, enum: null };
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
		insert: async () => { throw new Error('unexpected insert'); },
		delete: async () => { throw new Error('unexpected delete'); },
	};
	return { rows, updates, api };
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
		const render = async (rowUuid: string) => {
			const resolved = await session.resolve(services, { uuid: rowUuid, table_uuid: PLAYER });
			model = resolved.model;
			renderInspectorView(container, resolved.view, resolved.model, { refresh: () => refreshes.push(1), open: () => { }, clearSelection: () => { }, changed: () => { } });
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
			raw, session, container, refreshes, apis, render, control, change, state,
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
});
