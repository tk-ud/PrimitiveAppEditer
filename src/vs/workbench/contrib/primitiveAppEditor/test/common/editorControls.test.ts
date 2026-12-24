/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Registry-driven generic editor controls (editor.registry-ui)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (25. Editor UI, Kind Dispatch)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { createEditorControl, createEditorControls, createEditorUpdateRequest, createRelationSource, dispatchEditorControl, EditorControlError, EditorControlType, resolveRelationOptionLabel, resolveRelationTarget, resolveRowLabel, saveEditorValue, validateEditorValue } from '../../common/editorControls.js';
import { createEnumRegistryEntry, EnumRegistryIndex } from '../../common/enumRegistry.js';
import { createRelationRegistryEntry } from '../../common/relationRegistry.js';
import { IResolverOperationRequest, ResolverOperation } from '../../common/resolver.js';
import { createTableRegistryEntry, tableColumnKinds, TableColumnKind } from '../../common/tableRegistry.js';

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const ELEMENT = id(1);
const ENEMY = id(0xa1);
const PLAYER = id(0xa2);
const R1 = id(0xb1);
const P1 = id(0xb2);
/** The related row's join_column (pid) value: not its Row Identity (App Editer 25 Relation Value Resolve). */
const PK1 = id(0xe2);

const enums = new EnumRegistryIndex([createEnumRegistryEntry({ uuid: ELEMENT, index: 0, name: 'element', values: [{ value: 'fire', label: 'Fire' }, { value: 'water' }] })]);
const col = (n: number, index: number, name: string, kind: TableColumnKind, extra: object = {}) => ({ uuid: id(n), index, name, kind, not_null: false, writable: true, searchable: true, ...extra });
const player = createTableRegistryEntry({ uuid: PLAYER, index: 1, schema: 'items', name: 'player', label: 'Player', columns: [col(0xc6, 0, 'name', TableColumnKind.Text), col(0xc8, 1, 'pid', TableColumnKind.Uuid)] });
const enemy = createTableRegistryEntry({
	uuid: ENEMY, index: 0, schema: 'items', name: 'enemy', columns: [
		col(0xd9, 9, 'meta', TableColumnKind.Json),
		col(0xc1, 0, 'hp', TableColumnKind.Int, { not_null: true }),
		col(0xc2, 1, 'speed', TableColumnKind.Double),
		col(0xc3, 2, 'alive', TableColumnKind.Bool),
		col(0xc4, 3, 'born', TableColumnKind.Date),
		col(0xc5, 4, 'seen', TableColumnKind.Timestamp),
		col(0xc7, 5, 'name', TableColumnKind.Text, { label: 'Name' }),
		col(0xc9, 6, 'element', TableColumnKind.Enum, { enum: ELEMENT }),
		col(0xca, 7, 'owner', TableColumnKind.Uuid, { label: 'Owner' }),
		col(0xcb, 8, 'locked', TableColumnKind.Bool, { writable: false }),
	],
});
const relation = createRelationRegistryEntry({ index: 0, name: 'relation_1', main_table: ENEMY, relations: [{ join_table: PLAYER, main_column: { column_uuid: id(0xca) }, join_column: { column_uuid: id(0xc8) }, relation_type: 'left' }] });
const column = (n: number) => enemy.columns.find(candidate => candidate.uuid === id(n))!;

suite('Primitive App Editor - Registry-driven generic editor controls', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('Kind Dispatch maps every kind to one generic component', () => {
		assert.deepStrictEqual(tableColumnKinds.map(kind => dispatchEditorControl(kind)), [
			EditorControlType.UuidField, EditorControlType.TextField, EditorControlType.NumberField, EditorControlType.NumberField,
			EditorControlType.Checkbox, EditorControlType.DatePicker, EditorControlType.DateTimePicker, EditorControlType.Select, EditorControlType.JsonEditor,
			EditorControlType.ArrayEditor,
		]);
		assert.throws(() => dispatchEditorControl('blob' as TableColumnKind), EditorControlError);
		// uuid: relation/select only when the column is the main_column of a Relation; the flag does not affect other kinds
		assert.strictEqual(dispatchEditorControl(TableColumnKind.Uuid, true), EditorControlType.RelationSelect);
		assert.strictEqual(dispatchEditorControl(TableColumnKind.Text, true), EditorControlType.TextField);
	});

	test('components are derived from the Registry in column order, with human labels and no UUID', async () => {
		const controls = await createEditorControls(enemy, { [id(0xc1)]: 5, [id(0xc9)]: 'fire', [id(0xc3)]: true }, enums);
		assert.deepStrictEqual(controls.map(control => control.label), ['hp', 'speed', 'alive', 'born', 'seen', 'Name', 'element', 'Owner', 'locked', 'meta']);
		assert.deepStrictEqual(controls.map(control => control.control), [
			EditorControlType.NumberField, EditorControlType.NumberField, EditorControlType.Checkbox, EditorControlType.DatePicker, EditorControlType.DateTimePicker,
			EditorControlType.TextField, EditorControlType.Select, EditorControlType.UuidField, EditorControlType.Checkbox, EditorControlType.JsonEditor,
		]);
		assert.strictEqual(controls[0].integer, true);
		assert.strictEqual(controls[1].integer, false);
		assert.strictEqual(controls[2].integer, undefined);
		assert.strictEqual(controls[6].displayValue, 'Fire');
		assert.deepStrictEqual(controls[6].options, [{ value: 'fire', label: 'Fire' }, { value: 'water', label: 'water' }]);
		assert.ok(!JSON.stringify(controls.map(control => control.label)).includes('0000'));
	});

	test('every component carries a tooltip, details and an Inline Message only when invalid', async () => {
		const valid = await createEditorControl(column(0xc1), 5, enums);
		assert.strictEqual(valid.explanation.tooltip, 'hp: int (required)');
		assert.ok(valid.explanation.details.length >= 3);
		assert.strictEqual(valid.explanation.message, undefined);
		const missing = await createEditorControl(column(0xc1), undefined, enums);
		assert.strictEqual(missing.explanation.message, 'A value is required.');
		const invalid = await createEditorControl(column(0xc9), 'earth', enums);
		assert.strictEqual(invalid.explanation.message, 'Not a valid enum value.');
		assert.strictEqual((await createEditorControl(column(0xcb), true, enums)).explanation.tooltip, 'locked: bool (read-only at runtime)');
	});

	test('writable=false: the same Component model as writable=true for every kind; only the explanation says read-only at runtime (editor.raw-data-runtime-readonly-authoring)', async () => {
		const kinds: readonly [TableColumnKind, unknown, object][] = [
			[TableColumnKind.Int, 5, {}], [TableColumnKind.Double, 1.5, {}], [TableColumnKind.Bool, true, {}], [TableColumnKind.Date, '2026-12-25', {}],
			[TableColumnKind.Timestamp, '2026-12-25T01:00:00Z', {}], [TableColumnKind.Text, 'a', {}], [TableColumnKind.Enum, 'fire', { enum: ELEMENT }],
			[TableColumnKind.Uuid, PK1, {}], [TableColumnKind.Json, { a: 1 }, {}], [TableColumnKind.Array, [1, 2], { element_kind: TableColumnKind.Int }],
		];
		const update = { update: async () => ({ operation: ResolverOperation.Update, kind: 'raw', result: 'ok' }) };
		for (const [kind, value, extra] of kinds) {
			const [locked, open] = [false, true].map(writable => createTableRegistryEntry({ uuid: ENEMY, index: 0, schema: 'items', name: 'enemy', columns: [col(0xcc, 0, 'value', kind, { not_null: true, writable, ...extra })] }).columns[0]);
			const [lockedControl, openControl] = await Promise.all([createEditorControl(locked, value, enums), createEditorControl(open, value, enums)]);
			const { explanation, ...model } = lockedControl;
			const { explanation: openExplanation, ...openModel } = openControl;
			assert.deepStrictEqual(model, openModel, kind);
			assert.strictEqual(explanation.tooltip, openExplanation.tooltip.replace('(required)', '(required, read-only at runtime)'), kind);
			assert.deepStrictEqual(explanation.details.filter(detail => !openExplanation.details.includes(detail)), ['This column is read-only at runtime: the running application does not change it. Its initial value is edited here.'], kind);
			assert.ok(openExplanation.details.every(detail => explanation.details.includes(detail)) && !openExplanation.details.some(detail => /runtime/.test(detail)), kind);
			// the same Validation: a required value and the Semantic Type of the kind
			assert.strictEqual(validateEditorValue(locked, null, enums), 'A value is required.', kind);
			assert.strictEqual(validateEditorValue(locked, value, enums), undefined, kind);
			assert.strictEqual(await saveEditorValue(update, { tableUuid: ENEMY, rowUuid: R1 }, locked, value, enums), 'ok', kind);
		}
	});

	test('Empty Selection yields no component and no Mutation Target', async () => {
		assert.deepStrictEqual(await createEditorControls(enemy, undefined, enums), []);
	});

	test('validation matches the Registry (Kind Validate)', () => {
		assert.strictEqual(validateEditorValue(column(0xc1), 3, enums), undefined);
		assert.ok(validateEditorValue(column(0xc1), 3.5, enums));
		assert.ok(validateEditorValue(column(0xc4), '2026-02-30', enums));
		assert.strictEqual(validateEditorValue(column(0xc4), '2026-02-28', enums), undefined);
		assert.strictEqual(validateEditorValue(column(0xc9), 'water', enums), undefined);
		assert.strictEqual(validateEditorValue(column(0xc2), null, enums), undefined);
	});

	test('relation / select resolves the target table from relation_registry and labels rows without the UUID', async () => {
		assert.deepStrictEqual(resolveRelationTarget(column(0xca), enemy, [relation]), { tableUuid: PLAYER, columnUuid: id(0xc8) });
		// only a relation whose main_column is the column resolves it (the join_column side has no relation/select target)
		assert.strictEqual(resolveRelationTarget(player.columns[1], player, [relation]), undefined);
		assert.strictEqual(resolveRelationTarget(column(0xc1), enemy, [relation]), undefined);
		assert.strictEqual(resolveRowLabel(player, { [id(0xc6)]: 'Alice' }, 0), 'Alice');
		assert.strictEqual(resolveRowLabel(player, { [id(0xc6)]: '' }, 1), 'Player #2');

		const requests: IResolverOperationRequest[] = [];
		const api = { select: async (request: IResolverOperationRequest) => { requests.push(request); return { operation: ResolverOperation.Select, kind: 'raw', result: [{ uuid: P1, values: { [id(0xc6)]: 'Alice', [id(0xc8)]: PK1.toUpperCase() } }, { uuid: id(0xb3), values: { [id(0xc6)]: 'Nobody' } }] }; } };
		const source = createRelationSource(api, enemy, [enemy, player], [relation]);
		const control = await createEditorControl(column(0xca), PK1.toUpperCase(), enums, source);
		// option value = the related row's join_column value; a row without one is not selectable
		assert.deepStrictEqual(control.options, [{ value: PK1, label: 'Alice' }]);
		assert.strictEqual(control.displayValue, 'Alice');
		assert.deepStrictEqual(requests.map(request => request.target), [{ kind: 'raw', uuid: PLAYER }]);
		// the related row's Row Identity is not a relation value: unresolved, no label
		assert.strictEqual((await createEditorControl(column(0xca), P1, enums, source)).displayValue, undefined);
		assert.deepStrictEqual([PK1, P1, null, ''].map(value => resolveRelationOptionLabel(control.options!, value)), ['Alice', undefined, undefined, undefined]);
		assert.strictEqual((await createEditorControl(column(0xca), P1, enums)).options, undefined);
	});

	test('uuid Kind Dispatch follows the Relation definition state: relation/select with a Relation, uuid_field without (editor.uuid-column-input)', async () => {
		const api = { select: async () => ({ operation: ResolverOperation.Select, kind: 'raw', result: [{ uuid: P1, values: { [id(0xc6)]: 'Alice', [id(0xc8)]: PK1 } }] }) };
		const owner = column(0xca);

		// No Relation: uuid_field; the stored UUID is the value / display (App Editer 7 exception), no options, no human label
		const none = createRelationSource(api, enemy, [enemy, player], []);
		assert.strictEqual(none.related(owner), false);
		const field = await createEditorControl(owner, PK1, enums, none);
		assert.deepStrictEqual([field.control, field.value, field.options, field.displayValue, field.explanation.message], [EditorControlType.UuidField, PK1, undefined, undefined, undefined]);
		assert.strictEqual(field.explanation.tooltip, 'Owner: uuid (UUID text)');

		// Relation added (re-render with the new definition state): relation/select of related row labels
		const added = createRelationSource(api, enemy, [enemy, player], [relation]);
		assert.strictEqual(added.related(owner), true);
		const select = await createEditorControl(owner, PK1, enums, added);
		assert.deepStrictEqual([select.control, select.options, select.displayValue], [EditorControlType.RelationSelect, [{ value: PK1, label: 'Alice' }], 'Alice']);
		assert.strictEqual(select.explanation.tooltip, 'Owner: uuid (related row)');

		// A Relation whose related table no longer exists is not a resolvable Relation: uuid_field
		const orphan = createRelationSource(api, enemy, [enemy], [relation]);
		assert.deepStrictEqual([orphan.related(owner), (await createEditorControl(owner, PK1, enums, orphan)).control], [false, EditorControlType.UuidField]);

		// Relation removed again: back to uuid_field
		assert.strictEqual((await createEditorControl(owner, PK1, enums, createRelationSource(api, enemy, [enemy, player], []))).control, EditorControlType.UuidField);
	});

	test('uuid_field validates the UUID format (8-4-4-4-12 hex) with an Inline Message and follows not_null for Empty Value (editor.uuid-column-input)', async () => {
		const owner = column(0xca);
		assert.strictEqual(validateEditorValue(owner, PK1, enums), undefined);
		assert.strictEqual(validateEditorValue(owner, PK1.toUpperCase(), enums), undefined);
		assert.strictEqual(validateEditorValue(owner, 'not-a-uuid', enums), 'Not a valid UUID (8-4-4-4-12 hex).');
		assert.strictEqual(validateEditorValue(owner, '00000000-0000-4000-8000-00000000000', enums), 'Not a valid UUID (8-4-4-4-12 hex).');
		assert.strictEqual(validateEditorValue(owner, null, enums), undefined, 'nullable: empty is absent');
		const required = { ...owner, not_null: true };
		assert.strictEqual(validateEditorValue(required, null, enums), 'A value is required.');
		assert.strictEqual((await createEditorControl(owner, 'xyz', enums)).explanation.message, 'Not a valid UUID (8-4-4-4-12 hex).');
		assert.strictEqual((await createEditorControl(owner, null, enums)).explanation.message, undefined);
		assert.strictEqual((await createEditorControl(required, null, enums)).explanation.message, 'A value is required.');

		const requests: IResolverOperationRequest[] = [];
		const update = { update: async (request: IResolverOperationRequest) => { requests.push(request); return { operation: ResolverOperation.Update, kind: 'raw', result: 'ok' }; } };
		await assert.rejects(saveEditorValue(update, { tableUuid: ENEMY, rowUuid: R1 }, owner, 'xyz', enums), /Not a valid UUID/);
		assert.strictEqual(await saveEditorValue(update, { tableUuid: ENEMY, rowUuid: R1 }, owner, PK1, enums), 'ok');
		assert.deepStrictEqual(requests.map(request => request.payload), [{ [id(0xca)]: PK1 }]);
	});

	test('the row Row Identity has no input control: components are the Registry Columns only (editor.uuid-column-input)', async () => {
		const controls = await createEditorControls(enemy, { [id(0xc1)]: 5 }, enums, createRelationSource({ select: async () => ({ operation: ResolverOperation.Select, kind: 'raw', result: [] }) }, enemy, [enemy, player], []));
		assert.deepStrictEqual(controls.map(control => control.columnUuid).sort(), enemy.columns.map(candidate => candidate.uuid).sort());
		assert.ok(!controls.some(control => control.columnUuid === R1 || control.label === 'uuid'));
		assert.deepStrictEqual(controls.filter(control => control.kind === TableColumnKind.Uuid).map(control => control.control), [EditorControlType.UuidField]);
	});

	test('Save is one generic update request; an invalid value is not dispatched, a writable=false column is', async () => {
		const requests: IResolverOperationRequest[] = [];
		const api = { update: async (request: IResolverOperationRequest) => { requests.push(request); return { operation: ResolverOperation.Update, kind: 'raw', result: 'ok' }; } };
		const address = { tableUuid: ENEMY, rowUuid: R1 };
		assert.strictEqual(await saveEditorValue(api, address, column(0xc1), 9, enums), 'ok');
		assert.deepStrictEqual(requests, [{ target: { kind: 'raw', uuid: ENEMY }, address: { table_uuid: ENEMY, row_uuid: R1, column_uuid: id(0xc1) }, payload: { [id(0xc1)]: 9 } }]);
		assert.deepStrictEqual(createEditorUpdateRequest(address, column(0xc2), undefined).payload, { [id(0xc2)]: null });
		await assert.rejects(saveEditorValue(api, address, column(0xc1), 'x', enums), /Not a valid int value/);
		await assert.rejects(saveEditorValue(api, address, column(0xc1), null, enums), /A value is required/);
		await assert.rejects(saveEditorValue(api, address, column(0xcb), 'x', enums), /Not a valid bool value/);
		assert.strictEqual(requests.length, 1);
		assert.strictEqual(await saveEditorValue(api, address, column(0xcb), true, enums), 'ok');
		assert.deepStrictEqual(requests[1].payload, { [id(0xcb)]: true });
	});
});
