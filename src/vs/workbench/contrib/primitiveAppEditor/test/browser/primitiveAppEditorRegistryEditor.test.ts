/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Registry Editor Tab (editor.registry-editor)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (39. Registry Editor Tab), Editor UI.md (6, 8, 9, 19)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { getComputedStyle } from '../../../../../base/browser/dom.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import '../../browser/media/primitiveAppEditor.css';
import { appendRegistryEditor, REGISTRY_EDITOR_MARKERS } from '../../browser/primitiveAppEditorRegistryEditor.js';
import { DataEditorSelection } from '../../common/dataEditor.js';
import { IDynamicResolveContext } from '../../common/dynamicResolve.js';
import { createEnumRegistryEntry, EnumRegistryIndex } from '../../common/enumRegistry.js';
import { createFunctionRegistryEntry } from '../../common/functionRegistry.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { RegistryMigrationRejectedError } from '../../common/registryService.js';
import { createRegistryEditorView, RegistryEditorModel, ROW_IDENTITY_JOIN_CHOICE } from '../../common/registryEditor.js';
import { createRelationRegistryEntry } from '../../common/relationRegistry.js';
import { IResolverOperationRequest, ResolverOperation } from '../../common/resolver.js';
import { createTableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';

const PLAYER = '00000000-0000-4000-8000-0000000000a2';
const TEAM = '00000000-0000-4000-8000-0000000000a3';
const NAME = '00000000-0000-4000-8000-0000000000c0';
const HP = '00000000-0000-4000-8000-0000000000c3';
const TEAM_ID = '00000000-0000-4000-8000-0000000000c4';
const ELEMENT = '00000000-0000-4000-8000-0000000000e1';
const RELATION = '00000000-0000-4000-8000-0000000000d1';
const FN = '00000000-0000-4000-8000-0000000000f1';
const now = () => new Date('2026-11-29T00:00:00Z');
const col = (uuid: string, index: number, name: string, kind: TableColumnKind, label?: string) => ({ uuid, index, name, ...(label ? { label } : {}), kind, not_null: false, writable: true, searchable: false });

function context(): IDynamicResolveContext {
	const enumEntries = [createEnumRegistryEntry({ uuid: ELEMENT, index: 0, name: 'element', values: [{ value: 'fire', label: 'Fire' }, { value: 'water' }] }, undefined, now)];
	return {
		tables: [
			createTableRegistryEntry({ uuid: PLAYER, index: 0, schema: LogicalNamespace.Items, name: 'player', label: 'Player', columns: [col(NAME, 0, 'name', TableColumnKind.Text, 'Name'), col(HP, 1, 'hp', TableColumnKind.Int)] }, undefined, now),
			createTableRegistryEntry({ uuid: TEAM, index: 1, schema: LogicalNamespace.Items, name: 'team', columns: [col(TEAM_ID, 0, 'id', TableColumnKind.Uuid)] }, undefined, now),
		],
		enums: new EnumRegistryIndex(enumEntries), enumEntries,
		relations: [createRelationRegistryEntry({ uuid: RELATION, index: 0, name: 'relation_1', main_table: PLAYER, relations: [{ join_table: TEAM, main_column: { column_uuid: NAME }, join_column: { column_uuid: TEAM_ID }, relation_type: 'left' }] }, undefined, now)],
		functions: [createFunctionRegistryEntry({ uuid: FN, index: 0, name: 'damage', executor: 'math.damage', input: [], constructor: [], parameters: [], output: { kind: 'int' } }, undefined, now)],
		renderers: [], assets: [], functionBindings: [], rendererBindings: [],
	};
}

suite('PrimitiveAppEditor Registry Editor Tab', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	function render(uuid: string, options: { readonly picks?: (string | undefined)[]; readonly confirm?: boolean; readonly reject?: () => Error | undefined; readonly select?: () => Promise<unknown>; readonly context?: IDynamicResolveContext } = {}) {
		const ctx = options.context ?? context();
		const requests: { readonly operation: string; readonly request: IResolverOperationRequest }[] = [];
		const record = (operation: ResolverOperation) => async (request: IResolverOperationRequest) => {
			requests.push({ operation, request });
			const rejection = options.reject?.();
			if (rejection) {
				throw rejection;
			}
			const created = request.target.kind === 'column' ? { entry: { ...ctx.tables[0], columns: [...ctx.tables[0].columns, { ...col('00000000-0000-4000-8000-0000000000c9', 2, 'column_3', TableColumnKind.Int) }] } } : { entry: { uuid: '00000000-0000-4000-8000-0000000000aa' } };
			return { operation, kind: String(request.target.kind), result: created };
		};
		const select = async () => ({ operation: ResolverOperation.Select, kind: 'raw', result: await options.select?.() ?? [] });
		const model = new RegistryEditorModel({ select, create: record(ResolverOperation.Create), alter: record(ResolverOperation.Alter), drop: record(ResolverOperation.Drop) }, ctx, async () => ctx);
		const selection = new DataEditorSelection();
		const container = document.createElement('div');
		const picks = [...(options.picks ?? [])];
		const pickTitles: string[] = [];
		const pickDescriptions: (string | undefined)[][] = [];
		const confirmations: string[] = [];
		const changes: number[] = [];
		const reports: string[] = [];
		appendRegistryEditor(container, ctx, createRegistryEditorView(ctx, uuid)!, model, {
			selection,
			pick: async (title, choices) => { pickTitles.push(`${title}: ${choices.map(choice => choice.label).join(', ')}`); pickDescriptions.push(choices.map(choice => choice.description)); return picks.shift(); },
			confirmDelete: async (kindLabel, label) => { confirmations.push(`${kindLabel} ${label}`); return options.confirm ?? true; },
			changed: () => changes.push(1),
			report: message => reports.push(message),
		});
		const all = (name: string, item?: string) => [...container.querySelectorAll<HTMLButtonElement>(`[data-pae-marker="${name}"]${item === undefined ? '' : `[data-pae-item="${item}"]`}`)];
		const settle = async () => { for (let i = 0; i < 10; i++) { await new Promise(resolve => setTimeout(resolve, 0)); } };
		return { requests, selection, container, pickTitles, pickDescriptions, confirmations, changes, reports, all, settle };
	}

	test('Table: columns with Item Identity, Icon Buttons for add / move / remove and the destructive Delete; UUIDs never displayed', async () => {
		const tab = render(PLAYER, { picks: ['int'] });
		const columns = tab.all(REGISTRY_EDITOR_MARKERS.column);
		assert.deepStrictEqual(columns.map(item => [item.getAttribute('data-pae-item'), item.querySelector('.pae-label')!.textContent]), [[NAME, 'Name'], [HP, 'hp']]);
		assert.strictEqual(tab.all(REGISTRY_EDITOR_MARKERS.columns).length, 1);
		for (const uuid of [PLAYER, NAME, HP]) {
			assert.ok(!tab.container.textContent!.includes(uuid), 'a UUID is never displayed');
		}
		for (const marker of [REGISTRY_EDITOR_MARKERS.addColumn, REGISTRY_EDITOR_MARKERS.moveColumn, REGISTRY_EDITOR_MARKERS.removeColumn, REGISTRY_EDITOR_MARKERS.delete]) {
			for (const button of tab.all(marker)) {
				assert.strictEqual(button.tagName, 'BUTTON');
				assert.strictEqual(button.textContent, '', 'Icon Button');
				assert.ok(button.title && button.getAttribute('aria-label') === button.title, 'Tooltip / Accessible Label');
			}
		}
		assert.deepStrictEqual(tab.all(REGISTRY_EDITOR_MARKERS.moveColumn, NAME).map(button => [button.title, button.disabled]), [['Move Name up', true], ['Move Name down', false]]);
		assert.ok(tab.all(REGISTRY_EDITOR_MARKERS.removeColumn, HP)[0].classList.contains('pae-destructive'));
		assert.ok(tab.all(REGISTRY_EDITOR_MARKERS.delete)[0].classList.contains('pae-destructive'));
		assert.strictEqual(tab.container.querySelector('input, select, textarea'), null, 'no property control in the Tab (Inspector edits properties)');

		// column click -> Shared Selection (the Inspector edits it)
		columns[1].click();
		assert.deepStrictEqual(tab.selection.selection, { uuid: HP });
		assert.strictEqual(columns[1].getAttribute('aria-selected'), 'true');

		// Add Column: kind chosen with the Quick Pick (no enum kind offered when no enum exists is covered by the enum list here)
		tab.all(REGISTRY_EDITOR_MARKERS.addColumn)[0].click();
		await tab.settle();
		assert.match(tab.pickTitles[0], /select the kind: uuid, text, int, double, bool, date, timestamp, enum, json/);
		assert.deepStrictEqual(tab.requests.map(entry => [entry.operation, entry.request.target.kind, (entry.request.payload as { kind: string }).kind, (entry.request.payload as { name: string }).name]), [['create', 'column', 'int', 'column_1']]);
		assert.deepStrictEqual(tab.selection.selection, { uuid: '00000000-0000-4000-8000-0000000000c9' }, 'the new column is selected for the Inspector');

		// Move / Remove
		tab.all(REGISTRY_EDITOR_MARKERS.moveColumn, HP)[0].click();
		await tab.settle();
		const moved = tab.requests[1];
		assert.deepStrictEqual([moved.operation, moved.request.target], ['alter', { kind: 'table', uuid: PLAYER }]);
		assert.deepStrictEqual((moved.request.payload as { columns: { uuid: string; index: number }[] }).columns.map(column => [column.uuid, column.index]), [[HP, 0], [NAME, 1]]);
		tab.all(REGISTRY_EDITOR_MARKERS.removeColumn, NAME)[0].click();
		await tab.settle();
		assert.deepStrictEqual([tab.requests[2].operation, tab.requests[2].request.target, tab.requests[2].request.address], ['drop', { kind: 'column', uuid: NAME }, { table_uuid: PLAYER }]);
		assert.strictEqual(tab.changes.length, 3);
	});

	test('Table column list shows the display name and the kind / attributes as separate elements, apart visually and when read as text (Editor UI 9 Column)', async () => {
		const base = context();
		const columns = [
			{ ...col(NAME, 0, 'name', TableColumnKind.Text, 'User'), not_null: true, unique: true, writable: false },
			col(HP, 1, 'level', TableColumnKind.Int, 'Level'),
			{ ...col(TEAM_ID, 2, 'element', TableColumnKind.Enum), enum: ELEMENT },
		];
		const tab = render(PLAYER, { context: { ...base, tables: [createTableRegistryEntry({ uuid: PLAYER, index: 0, schema: LogicalNamespace.Items, name: 'player', columns }, undefined, now)], relations: [] } });
		tab.container.classList.add('pae-editor');
		document.body.appendChild(tab.container);
		try {
			const items = tab.all(REGISTRY_EDITOR_MARKERS.column);
			// the order and the displayed kind / attributes; read as text, the name and the kind are separate words
			assert.deepStrictEqual(items.map(item => [item.getAttribute('data-pae-item'), item.textContent]), [
				[NAME, 'User text · not null · unique · read only'],
				[HP, 'Level int'],
				[TEAM_ID, 'element enum element'],
			]);
			for (const [index, uuid, label, kind] of [[0, NAME, 'User', 'text · not null · unique · read only'], [1, HP, 'Level', 'int'], [2, TEAM_ID, 'element', 'enum element']] as const) {
				const labels = tab.all('editor.registry.column.label', uuid);
				const kinds = tab.all('editor.registry.column.kind', uuid);
				assert.deepStrictEqual([labels.map(element => element.textContent), kinds.map(element => element.textContent)], [[label], [kind]]);
				assert.ok(labels[0].parentElement === items[index] && kinds[0].parentElement === items[index]);
				// visual separation, with the stylesheet of the Editor
				const gap = kinds[0].getBoundingClientRect().left - labels[0].getBoundingClientRect().right;
				assert.ok(gap >= 7, `the kind is apart from the display name (${gap}px)`);
				assert.ok(Number(getComputedStyle(kinds[0]).opacity) < Number(getComputedStyle(labels[0]).opacity), 'the kind is styled differently from the display name');
			}
			// a click on either element selects the column, exactly one at a time
			for (const [marker, uuid] of [['editor.registry.column.label', HP], ['editor.registry.column.kind', NAME]]) {
				tab.all(marker, uuid)[0].click();
				assert.deepStrictEqual(tab.selection.selection, { uuid });
				assert.deepStrictEqual(items.filter(item => item.getAttribute('aria-selected') === 'true').map(item => item.getAttribute('data-pae-item')), [uuid]);
			}
			// the actions keep their markers and act on their own column without changing the Selection
			tab.all(REGISTRY_EDITOR_MARKERS.moveColumn, HP)[1].click();
			await tab.settle();
			tab.all(REGISTRY_EDITOR_MARKERS.removeColumn, HP)[0].click();
			await tab.settle();
			assert.deepStrictEqual(tab.requests.map(entry => [entry.operation, entry.request.target]), [['alter', { kind: 'table', uuid: PLAYER }], ['drop', { kind: 'column', uuid: HP }]]);
			assert.deepStrictEqual(tab.selection.selection, { uuid: NAME });
		} finally {
			tab.container.remove();
		}
	});

	test('Delete asks for the destructive confirmation; cancel deletes nothing, confirm drops and clears an owned Selection', async () => {
		const cancelled = render(PLAYER, { confirm: false });
		cancelled.all(REGISTRY_EDITOR_MARKERS.delete)[0].click();
		await cancelled.settle();
		assert.deepStrictEqual(cancelled.confirmations, ['Table Player']);
		assert.deepStrictEqual(cancelled.requests, []);

		const confirmed = render(PLAYER);
		confirmed.selection.select({ uuid: HP });
		confirmed.all(REGISTRY_EDITOR_MARKERS.delete)[0].click();
		await confirmed.settle();
		assert.deepStrictEqual(confirmed.requests.map(entry => [entry.operation, entry.request.target]), [['drop', { kind: 'table', uuid: PLAYER }]]);
		assert.strictEqual(confirmed.selection.selection, undefined);
	});

	test('Enum value list shows label and value as separate, visually distinct elements; the value only when it differs from the label (Editor UI 9 Enum)', () => {
		const tab = render(ELEMENT);
		document.body.appendChild(tab.container);
		try {
			const items = tab.all(REGISTRY_EDITOR_MARKERS.enumValue);
			assert.strictEqual(items.length, 2);
			// 'Fire' / 'fire': two elements with their own markers and the enum value as item, not one word 'Firefire'
			const label = tab.all(REGISTRY_EDITOR_MARKERS.enumValueLabel, 'fire');
			const value = tab.all(REGISTRY_EDITOR_MARKERS.enumValueValue, 'fire');
			assert.deepStrictEqual([label.length, value.length], [1, 1]);
			assert.strictEqual(label[0].textContent, 'Fire');
			assert.strictEqual(value[0].textContent, 'fire');
			assert.notStrictEqual(label[0], value[0]);
			assert.ok(items[0].contains(label[0]) && items[0].contains(value[0]));
			assert.ok(![...items[0].querySelectorAll('*')].some(element => element.textContent === 'Firefire'), 'no element renders the concatenated word');
			// visual separator: the value is a distinct monospace element in a flex row with a gap
			assert.strictEqual(value[0].tagName, 'CODE');
			assert.ok(items[0].classList.contains('pae-enum-value') && value[0].classList.contains('pae-enum-value-value'));
			assert.notStrictEqual(getComputedStyle(value[0]).fontFamily, getComputedStyle(label[0]).fontFamily, 'value is styled differently from the label');
			// 'water' has no label: label shown, value omitted (equal to the label)
			assert.deepStrictEqual(tab.all(REGISTRY_EDITOR_MARKERS.enumValueLabel, 'water').map(element => element.textContent), ['water']);
			assert.strictEqual(tab.all(REGISTRY_EDITOR_MARKERS.enumValueValue, 'water').length, 0);
			assert.strictEqual(items[1].querySelector('code'), null);
			// markers are fixed strings (no Raw Data value); the item carries the enum value
			for (const element of [...tab.all(REGISTRY_EDITOR_MARKERS.enumValueLabel), ...tab.all(REGISTRY_EDITOR_MARKERS.enumValueValue)]) {
				assert.ok(['editor.registry.enum-value.label', 'editor.registry.enum-value.value'].includes(element.getAttribute('data-pae-marker')!));
			}
		} finally {
			tab.container.remove();
		}
	});

	test('Enum values and Relation joins are listed by display text with add / move / remove; Function is read only', async () => {
		const enumTab = render(ELEMENT);
		assert.strictEqual(enumTab.all(REGISTRY_EDITOR_MARKERS.enumValues).length, 1);
		assert.deepStrictEqual(enumTab.all(REGISTRY_EDITOR_MARKERS.enumValue).map(item => item.querySelector('.pae-label')!.textContent), ['Fire', 'water']);
		assert.ok(enumTab.all(REGISTRY_EDITOR_MARKERS.enumValue).every(item => !item.hasAttribute('data-pae-item')), 'an enum value has no UUID');
		enumTab.all(REGISTRY_EDITOR_MARKERS.addEnumValue)[0].click();
		await enumTab.settle();
		assert.deepStrictEqual((enumTab.requests[0].request.payload as { values: unknown[] }).values, [{ value: 'fire', label: 'Fire' }, { value: 'water' }, { value: 'value_1' }]);
		enumTab.all(REGISTRY_EDITOR_MARKERS.moveEnumValue)[2].click();
		await enumTab.settle();
		assert.deepStrictEqual((enumTab.requests[1].request.payload as { values: { value: string }[] }).values.map(value => value.value), ['water', 'fire']);

		const relationTab = render(RELATION, { picks: [TEAM, HP, TEAM_ID, 'inner'] });
		assert.deepStrictEqual(relationTab.all(REGISTRY_EDITOR_MARKERS.relationJoin).map(item => item.textContent), ['Player > Name = team > id (left)']);
		assert.strictEqual(relationTab.all(REGISTRY_EDITOR_MARKERS.relationJoins).length, 1);
		relationTab.all(REGISTRY_EDITOR_MARKERS.addRelationJoin)[0].click();
		await relationTab.settle();
		assert.deepStrictEqual((relationTab.requests[0].request.payload as { relations: unknown[] }).relations[1], { join_table: TEAM, main_column: { column_uuid: HP }, join_column: { column_uuid: TEAM_ID }, relation_type: 'inner' });
		relationTab.all(REGISTRY_EDITOR_MARKERS.removeRelationJoin)[0].click();
		await relationTab.settle();
		assert.deepStrictEqual((relationTab.requests[1].request.payload as { relations: unknown[] }).relations, []);

		const fnTab = render(FN);
		assert.strictEqual(fnTab.all(REGISTRY_EDITOR_MARKERS.delete).length, 0, 'a Function is never deleted from the Editor');
		assert.strictEqual(fnTab.container.querySelectorAll('button').length, 0);
	});

	test('Relation Tab shows the Relation name / label, and Add Join offers Row Identity next to the Registry Columns (editor.relation-identity-ui)', async () => {
		const tab = render(RELATION, { picks: [TEAM, ROW_IDENTITY_JOIN_CHOICE, TEAM_ID, 'left'] });
		assert.strictEqual(tab.container.querySelector('h2')!.textContent, 'relation_1', 'the Relation name, not the main table name');
		assert.strictEqual(tab.confirmations.length, 0);
		tab.all(REGISTRY_EDITOR_MARKERS.addRelationJoin)[0].click();
		await tab.settle();
		assert.deepStrictEqual(tab.pickTitles.slice(1, 3), [
			'Add Join: select the main table column: Name, hp, Row Identity',
			'Add Join: select the column of team: id, Row Identity',
		]);
		assert.deepStrictEqual((tab.requests[0].request.payload as { relations: unknown[] }).relations[1], { join_table: TEAM, main_column: { row_identity: true }, join_column: { column_uuid: TEAM_ID }, relation_type: 'left' });
		assert.ok(!tab.container.textContent!.includes(RELATION), 'a UUID is never displayed');
	});

	test('Add Join Inline Validation: a violating candidate shows its reason in the Quick Pick and, selected anyway, is not saved; the reason is shown next to the join list (editor.registry-editor-relation-inline-validation)', async () => {
		const tab = render(RELATION, { picks: [TEAM, HP, ROW_IDENTITY_JOIN_CHOICE, 'left'] });
		const message = tab.all(REGISTRY_EDITOR_MARKERS.relationJoinsMessage)[0];
		assert.ok(message && message.hidden, 'no reason before a join edit');
		assert.strictEqual(message.getAttribute('data-pae-state'), 'valid');
		assert.strictEqual(message.previousElementSibling?.getAttribute('data-pae-marker'), REGISTRY_EDITOR_MARKERS.relationJoins, 'next to the join list');
		tab.all(REGISTRY_EDITOR_MARKERS.addRelationJoin)[0].click();
		await tab.settle();
		// the join_column candidates evaluated against the chosen main column (hp, kind int)
		assert.deepStrictEqual(tab.pickTitles[2], 'Add Join: select the column of team: id, Row Identity');
		assert.deepStrictEqual(tab.pickDescriptions[2], [undefined, 'hp is of kind int: Row Identity can only be joined with a uuid column.']);
		// selected anyway: no relation alter, no relation type pick, the join list unchanged, the reason next to it
		assert.deepStrictEqual(tab.requests, []);
		assert.strictEqual(tab.pickTitles.length, 3);
		assert.deepStrictEqual(tab.all(REGISTRY_EDITOR_MARKERS.relationJoin).map(item => item.textContent), ['Player > Name = team > id (left)']);
		assert.ok(!message.hidden);
		assert.strictEqual(message.textContent, 'hp is of kind int: Row Identity can only be joined with a uuid column.');
		assert.strictEqual(message.getAttribute('data-pae-state'), 'invalid');
		assert.strictEqual(tab.all(REGISTRY_EDITOR_MARKERS.relationJoins)[0].getAttribute('aria-invalid'), 'true');
		for (const uuid of [PLAYER, TEAM, NAME, HP, TEAM_ID, RELATION]) {
			assert.ok(!tab.container.textContent!.includes(uuid), 'a UUID is never displayed');
		}
		assert.strictEqual(tab.changes.length, 0);
	});

	test('Add Join rejected by the Registry Service on Save: the reason is shown next to the join list without UUID; Diagnostics also get it', async () => {
		const tab = render(RELATION, { picks: [TEAM, ROW_IDENTITY_JOIN_CHOICE, TEAM_ID, 'left'], reject: () => new Error(`Primitive App Editor relation_registry: relation '${RELATION}' relations[1]: join_table '${TEAM}' does not exist in table_registry`) });
		tab.all(REGISTRY_EDITOR_MARKERS.addRelationJoin)[0].click();
		await tab.settle();
		assert.strictEqual(tab.requests.length, 1);
		const message = tab.all(REGISTRY_EDITOR_MARKERS.relationJoinsMessage)[0];
		assert.strictEqual(message.textContent, `The join was not saved: relation 'relation_1' relations[1]: join_table 'team' does not exist in table_registry`);
		assert.strictEqual(message.getAttribute('data-pae-state'), 'invalid');
		assert.strictEqual(tab.reports.length, 1, 'Diagnostics output remains');
		assert.strictEqual(tab.changes.length, 0);
		assert.ok(!tab.all(REGISTRY_EDITOR_MARKERS.addRelationJoin)[0].disabled, 'the Add Join button is enabled again');
	});

	test('Enum value edit rejected by existing Raw Data: the Inline Message next to the value list is shown while the names are read, then names Table / Row / Column; Diagnostics gets the same wording; a success clears it (editor.registry-editor-enum-value-rejection)', async () => {
		const ROW = '00000000-0000-4000-8000-0000000000b1';
		const base = context();
		const elementColumn = { ...col(HP, 1, 'element', TableColumnKind.Enum, 'Element'), enum: ELEMENT };
		const player = createTableRegistryEntry({ uuid: PLAYER, index: 0, schema: LogicalNamespace.Items, name: 'player', label: 'Player', columns: [col(NAME, 0, 'name', TableColumnKind.Text, 'Name'), elementColumn] }, undefined, now);
		const to = player.columns[1];
		let reject = true;
		let release!: (rows: unknown) => void;
		const rows = new Promise<unknown>(resolve => { release = resolve; });
		const tab = render(ELEMENT, {
			context: { ...base, tables: [player], relations: [] },
			reject: () => reject ? new RegistryMigrationRejectedError(`table 'items__player' row '${ROW}' column 'element': "fire" (enum) is not a value of kind 'enum' (enum_registry '${ELEMENT}')`,
				{ kind: 'value', table_uuid: PLAYER, row_uuid: ROW, column_uuid: HP, value: 'fire', from: to, to }) : undefined,
			select: () => rows,
		});
		const list = tab.all(REGISTRY_EDITOR_MARKERS.enumValues)[0];
		const message = tab.all('editor.registry.enum-values.message')[0];
		assert.strictEqual(list.nextElementSibling, message, 'next to the value list');
		assert.deepStrictEqual([message.hidden, message.getAttribute('data-pae-state'), message.getAttribute('role')], [true, 'valid', 'alert']);

		const remove = tab.all(REGISTRY_EDITOR_MARKERS.removeEnumValue)[0];
		remove.click();
		await tab.settle();
		assert.deepStrictEqual([message.hidden, message.getAttribute('data-pae-state'), list.getAttribute('aria-invalid'), remove.disabled], [false, 'invalid', 'true', false]);
		assert.match(message.textContent!, /^The change was not saved: .*"fire" \(enum\) is not a value of the referenced enum\.$/);

		release([{ uuid: ROW, values: { [NAME]: 'Aoi', [HP]: 'fire' } }]);
		await tab.settle();
		const named = `The change was not saved: Player · Aoi · Element: "fire" (enum) is not a value of enum 'element'.`;
		assert.strictEqual(message.textContent, named);
		assert.deepStrictEqual(tab.reports, [named]);
		assert.deepStrictEqual(tab.all(REGISTRY_EDITOR_MARKERS.enumValueLabel).map(element => element.textContent), ['Fire', 'water'], 'the stored values stay');
		assert.strictEqual(tab.changes.length, 0);

		reject = false;
		tab.all(REGISTRY_EDITOR_MARKERS.addEnumValue)[0].click();
		await tab.settle();
		assert.deepStrictEqual([message.hidden, message.textContent, message.getAttribute('data-pae-state'), list.hasAttribute('aria-invalid')], [true, '', 'valid', false]);
		assert.deepStrictEqual([tab.changes.length, tab.reports.length], [1, 1]);
	});
});
