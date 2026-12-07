/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Data Grid structural editing (editor.data-grid-structural)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (6. Data Grid Row Draft), App Editer.md (39. Data Editor Tab)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { appendDataGrid, DATA_GRID_ADD_ROW_MARKER, DATA_GRID_DELETE_ROW_MARKER, DATA_GRID_ROW_MARKER } from '../../browser/primitiveAppEditorDataGrid.js';
import { DataEditorSelection, DataGridModel } from '../../common/dataEditor.js';
import { EditorControlType } from '../../common/editorControls.js';
import { EnumRegistryIndex } from '../../common/enumRegistry.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { IResolverOperationRequest, ResolverOperation } from '../../common/resolver.js';
import { ITableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';

const PLAYER = '00000000-0000-4000-8000-0000000000a2';
const NAME = '00000000-0000-4000-8000-0000000000c0';
const HP = '00000000-0000-4000-8000-0000000000c3';
const ALICE = '00000000-0000-4000-8000-0000000000b1';
const BOB = '00000000-0000-4000-8000-0000000000b2';

const table: ITableRegistryEntry = {
	uuid: PLAYER, index: 0, schema: LogicalNamespace.Items, name: 'player', label: 'Player', created_at: '2026-11-29T00:00:00.000Z',
	columns: [
		{ uuid: NAME, index: 0, name: 'name', kind: TableColumnKind.Text, not_null: false, writable: true, searchable: false, unique: false, enum: null, element_kind: null },
		{ uuid: HP, index: 1, name: 'hp', kind: TableColumnKind.Int, not_null: true, writable: true, searchable: false, unique: false, enum: null, element_kind: null },
	],
};

suite('PrimitiveAppEditor Data Grid structural editing', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	async function createGrid(confirm: boolean) {
		const rows = new Map<string, Record<string, unknown>>([[ALICE, { [NAME]: 'Alice', [HP]: 50 }], [BOB, { [NAME]: 'Bob', [HP]: 30 }]]);
		const requests: { readonly operation: string; readonly request: IResolverOperationRequest }[] = [];
		const result = (operation: ResolverOperation, value: unknown) => ({ operation, kind: 'raw', result: value });
		const api = {
			select: async (request: IResolverOperationRequest) => { requests.push({ operation: 'select', request }); return result(ResolverOperation.Select, [...rows].map(([uuid, values]) => ({ uuid, values: { ...values } }))); },
			delete: async (request: IResolverOperationRequest) => { requests.push({ operation: 'delete', request }); rows.delete((request.address as { row_uuid: string }).row_uuid); return result(ResolverOperation.Delete, 1); },
		};
		const model = new DataGridModel(api, table, new EnumRegistryIndex([]));
		await model.load();
		const selection = new DataEditorSelection();
		const container = document.createElement('div');
		const confirmations: string[] = [];
		const changes: number[] = [];
		const reports: string[] = [];
		appendDataGrid(container, model, {
			selection,
			confirmDeleteRow: async label => { confirmations.push(label); return confirm; },
			changed: () => changes.push(1),
			report: message => reports.push(message),
		});
		const marker = (name: string, item?: string) => container.querySelector<HTMLElement>(`[data-pae-marker="${name}"]${item === undefined ? '' : `[data-pae-item="${item}"]`}`);
		const all = (name: string) => [...container.querySelectorAll<HTMLElement>(`[data-pae-marker="${name}"]`)];
		const settle = async () => { for (let i = 0; i < 5; i++) { await new Promise(resolve => setTimeout(resolve, 0)); } };
		return { rows, requests, model, selection, container, confirmations, changes, reports, marker, all, settle };
	}

	test('Add Row is an Icon Button that opens a Row Draft Selection without INSERT; the Grid is unchanged', async () => {
		const grid = await createGrid(true);
		const add = grid.marker(DATA_GRID_ADD_ROW_MARKER)!;
		assert.strictEqual(add.tagName, 'BUTTON');
		assert.strictEqual(add.getAttribute('aria-label'), 'Add Row');
		assert.strictEqual(add.title, 'Add Row');
		assert.strictEqual(add.textContent, '', 'Icon Button: the meaning is the Tooltip / Accessible Label');
		add.click();
		const draft = grid.selection.selection!;
		assert.strictEqual(draft.draft, true);
		assert.strictEqual(draft.table_uuid, PLAYER);
		assert.ok(![ALICE, BOB].includes(draft.uuid), 'a new Row identity');
		assert.ok(!grid.container.textContent!.includes(draft.uuid), 'the Row identity is never displayed');
		assert.strictEqual(grid.all(DATA_GRID_ROW_MARKER).length, 2);
		assert.deepStrictEqual(grid.requests.filter(entry => entry.operation !== 'select'), []);

		// a Row click replaces (discards) the Draft Selection
		grid.marker(DATA_GRID_ROW_MARKER, BOB)!.click();
		assert.deepStrictEqual(grid.selection.selection, { uuid: BOB, table_uuid: PLAYER });
	});

	test('cells are display only; each Row carries a destructive Delete Row Icon Button with its Item Identity', async () => {
		const grid = await createGrid(true);
		assert.strictEqual(grid.container.querySelectorAll('input, select, textarea').length, 0, 'no cell edit control');
		assert.deepStrictEqual(grid.all(DATA_GRID_ROW_MARKER).map(row => [...row.querySelectorAll('td')].slice(0, 2).map(cell => cell.textContent)), [['Alice', '50'], ['Bob', '30']]);
		const remove = grid.all(DATA_GRID_DELETE_ROW_MARKER);
		assert.deepStrictEqual(remove.map(button => button.getAttribute('data-pae-item')), [ALICE, BOB]);
		assert.ok(remove.every(button => button.classList.contains('pae-destructive') && button.tagName === 'BUTTON'));
		assert.deepStrictEqual(remove.map(button => button.getAttribute('aria-label')), ['Delete Row 1', 'Delete Row 2']);
		assert.ok(!remove.some(button => (button.title + button.getAttribute('aria-label')).includes(ALICE) || (button.title + button.getAttribute('aria-label')).includes(BOB)));
	});

	test('uuid cells resolve through the relation source by join_column value: label, Empty Value, or an unresolved indication without the UUID', async () => {
		const TEAM_COLUMN = '00000000-0000-4000-8000-0000000000c4';
		const RED_KEY = '00000000-0000-4000-8000-000000000120';
		const MISSING_KEY = '00000000-0000-4000-8000-000000000129';
		const CAROL = '00000000-0000-4000-8000-0000000000b3';
		const teamTable: ITableRegistryEntry = { ...table, columns: [table.columns[0], { uuid: TEAM_COLUMN, index: 1, name: 'team', kind: TableColumnKind.Uuid, not_null: false, writable: true, searchable: false, unique: false, enum: null, element_kind: null }] };
		const rows = [{ uuid: ALICE, values: { [NAME]: 'Alice', [TEAM_COLUMN]: RED_KEY.toUpperCase() } }, { uuid: BOB, values: { [NAME]: 'Bob', [TEAM_COLUMN]: null } }, { uuid: CAROL, values: { [NAME]: 'Carol', [TEAM_COLUMN]: MISSING_KEY } }];
		const api = {
			select: async () => ({ operation: ResolverOperation.Select, kind: 'raw', result: rows }),
			delete: async () => ({ operation: ResolverOperation.Delete, kind: 'raw', result: 0 }),
		};
		const model = new DataGridModel(api, teamTable, new EnumRegistryIndex([]), { related: () => true, options: async () => [{ value: RED_KEY, label: 'Red' }] });
		await model.load();
		const container = document.createElement('div');
		appendDataGrid(container, model, { selection: new DataEditorSelection(), confirmDeleteRow: async () => false, changed: () => { }, report: () => { } });
		assert.deepStrictEqual([...container.querySelectorAll<HTMLElement>(`[data-pae-marker="${DATA_GRID_ROW_MARKER}"]`)].map(row => [...row.querySelectorAll('td')].slice(0, 2).map(cell => cell.textContent)), [['Alice', 'Red'], ['Bob', ''], ['Carol', 'Unresolved value']]);
		assert.ok(![RED_KEY, MISSING_KEY].some(key => container.textContent!.toLowerCase().includes(key)), 'no relation UUID is displayed');
	});

	test('a uuid column without a Relation shows its UUID value (uuid_field), never an unresolved indication (editor.uuid-column-input)', async () => {
		const TARGET_COLUMN = '00000000-0000-4000-8000-0000000000c4';
		const TARGET = '00000000-0000-4000-8000-000000000130';
		const targetTable: ITableRegistryEntry = { ...table, columns: [table.columns[0], { uuid: TARGET_COLUMN, index: 1, name: 'target', kind: TableColumnKind.Uuid, not_null: false, writable: true, searchable: false, unique: false, enum: null, element_kind: null }] };
		const rows = [{ uuid: ALICE, values: { [NAME]: 'Alice', [TARGET_COLUMN]: TARGET } }, { uuid: BOB, values: { [NAME]: 'Bob', [TARGET_COLUMN]: null } }];
		const api = {
			select: async () => ({ operation: ResolverOperation.Select, kind: 'raw', result: rows }),
			delete: async () => ({ operation: ResolverOperation.Delete, kind: 'raw', result: 0 }),
		};
		const model = new DataGridModel(api, targetTable, new EnumRegistryIndex([]), { related: () => false, options: async () => undefined });
		await model.load();
		assert.deepStrictEqual(model.columns.map(column => column.control), [EditorControlType.TextField, EditorControlType.UuidField]);
		const container = document.createElement('div');
		appendDataGrid(container, model, { selection: new DataEditorSelection(), confirmDeleteRow: async () => false, changed: () => { }, report: () => { } });
		assert.deepStrictEqual([...container.querySelectorAll<HTMLElement>(`[data-pae-marker="${DATA_GRID_ROW_MARKER}"]`)].map(row => [...row.querySelectorAll('td')].slice(0, 2).map(cell => cell.textContent)), [['Alice', TARGET], ['Bob', '']]);
		assert.strictEqual(container.querySelectorAll('input, select, textarea').length, 0, 'cells stay display only');
	});

	test('Delete Row: confirmation -> DELETE by Item Identity; the Selected Row is cleared; cancel deletes nothing', async () => {
		const grid = await createGrid(true);
		grid.marker(DATA_GRID_ROW_MARKER, BOB)!.click();
		grid.marker(DATA_GRID_DELETE_ROW_MARKER, BOB)!.click();
		await grid.settle();
		assert.deepStrictEqual(grid.confirmations, ['Row 2']);
		assert.deepStrictEqual(grid.requests.filter(entry => entry.operation === 'delete').map(entry => entry.request), [{ target: { kind: 'raw', uuid: PLAYER }, address: { row_uuid: BOB } }]);
		assert.strictEqual(grid.selection.selection, undefined, 'the deleted Row is no longer selected (Inspector empty)');
		assert.deepStrictEqual(grid.model.rows.map(row => row.uuid), [ALICE]);
		assert.deepStrictEqual(grid.changes, [1]);

		// the Row's Delete does not select it
		grid.marker(DATA_GRID_DELETE_ROW_MARKER, ALICE)!.click();
		assert.strictEqual(grid.selection.selection, undefined);

		const cancelled = await createGrid(false);
		cancelled.marker(DATA_GRID_ROW_MARKER, ALICE)!.click();
		cancelled.marker(DATA_GRID_DELETE_ROW_MARKER, ALICE)!.click();
		await cancelled.settle();
		assert.deepStrictEqual(cancelled.confirmations, ['Row 1']);
		assert.deepStrictEqual(cancelled.requests.filter(entry => entry.operation === 'delete'), []);
		assert.deepStrictEqual(cancelled.selection.selection, { uuid: ALICE, table_uuid: PLAYER });
		assert.deepStrictEqual(cancelled.changes, []);
	});
});
