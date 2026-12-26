/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Inline Validation of Relation joins in the Registry Editor Tab (editor.registry-editor-relation-inline-validation)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (9. Registry Definition Creation / Relation, 6. Inline Validation)
 *  Boundary: App Editer.md (10. Validate, 10. Row Identity Join), Editor UI.md (19. UI Marker Regulation)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IDynamicResolveContext } from '../../common/dynamicResolve.js';
import { EnumRegistryIndex } from '../../common/enumRegistry.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { registryRejectReason, RegistryEditorModel, relationJoinViolationReason, ROW_IDENTITY_JOIN_CHOICE } from '../../common/registryEditor.js';
import { createRelationRegistryEntry, RelationJoinColumnRule, RelationRegistryError, resolvedRowIdentityColumn, resolveRelation, validateRelationJoinColumns } from '../../common/relationRegistry.js';
import { IResolverOperationRequest, ResolverOperation } from '../../common/resolver.js';
import { createTableRegistryEntry, ITableRegistryColumn, TableColumnKind } from '../../common/tableRegistry.js';

const CONFIG = '00000000-0000-4000-8000-0000000000a1';
const VERIFICATION = '00000000-0000-4000-8000-0000000000a2';
const TARGET = '00000000-0000-4000-8000-0000000000c1';
const COUNT = '00000000-0000-4000-8000-0000000000c2';
const TAGS = '00000000-0000-4000-8000-0000000000c3';
const CONFIG_KEY = '00000000-0000-4000-8000-0000000000c4';
const DATA = '00000000-0000-4000-8000-0000000000c5';
const RELATION = '00000000-0000-4000-8000-0000000000d1';
const UUIDS = [CONFIG, VERIFICATION, TARGET, COUNT, TAGS, CONFIG_KEY, DATA, RELATION];
const now = () => new Date('2026-12-09T00:00:00Z');

const col = (uuid: string, index: number, name: string, kind: TableColumnKind, extra: Partial<ITableRegistryColumn> = {}) => ({ uuid, index, name, kind, not_null: false, writable: true, searchable: false, ...extra });

function context(): IDynamicResolveContext {
	const tables = [
		createTableRegistryEntry({ uuid: CONFIG, index: 0, schema: LogicalNamespace.Items, name: 'stock_config', label: 'Stock Config', columns: [col(CONFIG_KEY, 0, 'key', TableColumnKind.Text), col(DATA, 1, 'data', TableColumnKind.Json)] }, undefined, now),
		createTableRegistryEntry({
			uuid: VERIFICATION, index: 1, schema: LogicalNamespace.Items, name: 'stocks_verification', columns: [
				col(TARGET, 0, 'target', TableColumnKind.Uuid, { label: 'Target' }),
				col(COUNT, 1, 'count', TableColumnKind.Int),
				col(TAGS, 2, 'tags', TableColumnKind.Array, { element_kind: TableColumnKind.Text }),
			],
		}, undefined, now),
	];
	return {
		tables, enums: new EnumRegistryIndex([]), enumEntries: [],
		relations: [createRelationRegistryEntry({ uuid: RELATION, index: 0, name: 'stock_target', main_table: VERIFICATION, relations: [] }, undefined, now)],
		functions: [], renderers: [], assets: [], functionBindings: [], rendererBindings: [],
	};
}

function model(reject?: Error) {
	const requests: IResolverOperationRequest[] = [];
	const record = (operation: ResolverOperation) => async (request: IResolverOperationRequest) => {
		requests.push(request);
		if (reject) {
			throw reject;
		}
		return { operation, kind: String(request.target.kind), result: {} };
	};
	const ctx = context();
	return { requests, ctx, model: new RegistryEditorModel({ select: record(ResolverOperation.Select), create: record(ResolverOperation.Create), alter: record(ResolverOperation.Alter), drop: record(ResolverOperation.Drop) }, ctx, async () => ctx) };
}

function assertNoUuid(text: string | undefined): void {
	assert.ok(text !== undefined && text.length > 0);
	for (const uuid of UUIDS) {
		assert.ok(!text.toLowerCase().includes(uuid), `no UUID in '${text}'`);
	}
	assert.doesNotMatch(text, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
}

suite('PrimitiveAppEditor Registry Editor Relation join Inline Validation (editor.registry-editor-relation-inline-validation)', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('the column pair rules are the Registry Service Relation Validate rules (shared with resolveRelation)', () => {
		const [config, verification] = context().tables;
		const [target, count, tags] = verification.columns;
		const [key, data] = config.columns;
		// kind mismatch with the Row Identity, in both directions
		assert.deepStrictEqual(validateRelationJoinColumns(count, resolvedRowIdentityColumn), { rule: RelationJoinColumnRule.RowIdentityCounterpartNotUuid, field: 'main_column', column: count });
		assert.deepStrictEqual(validateRelationJoinColumns(resolvedRowIdentityColumn, key), { rule: RelationJoinColumnRule.RowIdentityCounterpartNotUuid, field: 'join_column', column: key });
		assert.deepStrictEqual(validateRelationJoinColumns(resolvedRowIdentityColumn, resolvedRowIdentityColumn), { rule: RelationJoinColumnRule.BothRowIdentity });
		assert.deepStrictEqual(validateRelationJoinColumns(tags, undefined), { rule: RelationJoinColumnRule.NotJoinableKind, field: 'main_column', column: tags });
		assert.deepStrictEqual(validateRelationJoinColumns(undefined, data), { rule: RelationJoinColumnRule.NotJoinableKind, field: 'join_column', column: data });
		// valid: uuid column = Row Identity, Row Identity alone, two Registry Columns of any joinable kinds
		assert.strictEqual(validateRelationJoinColumns(target, resolvedRowIdentityColumn), undefined);
		assert.strictEqual(validateRelationJoinColumns(resolvedRowIdentityColumn, undefined), undefined);
		assert.strictEqual(validateRelationJoinColumns(count, key), undefined);

		// the Registry Service (resolveRelation) rejects exactly these pairs with its unchanged message
		const entry = (mainColumn: object, joinColumn: object) => createRelationRegistryEntry({ uuid: RELATION, index: 0, name: 'r', main_table: VERIFICATION, relations: [{ join_table: CONFIG, main_column: mainColumn as never, join_column: joinColumn as never, relation_type: 'left' }] }, undefined, now);
		const tables = context().tables;
		assert.throws(() => resolveRelation(entry({ column_uuid: COUNT }, { row_identity: true }), tables), RelationRegistryError);
		assert.throws(() => resolveRelation(entry({ column_uuid: COUNT }, { row_identity: true }), tables), /main_column 'count' \(kind int\) is joined with the Row Identity and must be kind uuid/);
		assert.throws(() => resolveRelation(entry({ row_identity: true }, { column_uuid: CONFIG_KEY }), tables), /join_column 'key' \(kind text\) is joined with the Row Identity and must be kind uuid/);
		assert.throws(() => resolveRelation(entry({ column_uuid: TAGS }, { column_uuid: CONFIG_KEY }), tables), /main_column 'tags' \(kind array\) is an array \/ json column and cannot be joined/);
		assert.ok(resolveRelation(entry({ column_uuid: TARGET }, { row_identity: true }), tables));
	});

	test('candidates show the reason of the violated rule before selection, without UUID', () => {
		const { model: editor } = model();
		const choices = editor.joinChoices(RELATION);
		// main_column candidates alone: the array column cannot be joined
		assert.deepStrictEqual(choices.mainColumns.map(column => [column.label, column.invalidReason]), [
			['Target', undefined],
			['count', undefined],
			['tags', 'tags is of kind array: array / json columns cannot be joined.'],
			['Row Identity', undefined],
		]);
		assert.deepStrictEqual(choices.tables.find(table => table.uuid === CONFIG)!.columns.map(column => [column.label, column.invalidReason !== undefined]), [['key', false], ['data', true], ['Row Identity', false]]);

		// join_column candidates evaluated as the pair once the main_column is chosen
		const withRowIdentity = editor.joinColumnChoices(RELATION, CONFIG, ROW_IDENTITY_JOIN_CHOICE);
		assert.deepStrictEqual(withRowIdentity.map(column => [column.label, column.invalidReason]), [
			['key', 'key is of kind text: Row Identity can only be joined with a uuid column.'],
			['data', 'data is of kind json: array / json columns cannot be joined.'],
			['Row Identity', 'Row Identity cannot be joined with Row Identity: one side must be a uuid column.'],
		]);
		const withCount = editor.joinColumnChoices(RELATION, CONFIG, COUNT);
		assert.deepStrictEqual(withCount.map(column => [column.label, column.invalidReason]), [
			['key', undefined],
			['data', 'data is of kind json: array / json columns cannot be joined.'],
			['Row Identity', 'count is of kind int: Row Identity can only be joined with a uuid column.'],
		]);
		const withTarget = editor.joinColumnChoices(RELATION, CONFIG, TARGET);
		assert.strictEqual(withTarget.find(column => column.value === ROW_IDENTITY_JOIN_CHOICE)!.invalidReason, undefined, 'uuid column = Row Identity is valid');
		for (const column of [...choices.mainColumns, ...withRowIdentity, ...withCount]) {
			if (column.invalidReason !== undefined) {
				assertNoUuid(column.invalidReason);
			}
		}
		for (const rule of [RelationJoinColumnRule.BothRowIdentity, RelationJoinColumnRule.NotJoinableKind, RelationJoinColumnRule.RowIdentityCounterpartNotUuid]) {
			assertNoUuid(relationJoinViolationReason({ rule, field: 'main_column', column: resolvedRowIdentityColumn }));
		}
	});

	test('a violating candidate selected anyway is not saved: nothing is dispatched and the reason is kept for the join list', async () => {
		const { model: editor, requests } = model();
		assert.strictEqual(editor.relationJoinMessage(RELATION), undefined);
		const candidate = editor.joinColumnChoices(RELATION, CONFIG, COUNT).find(column => column.value === ROW_IDENTITY_JOIN_CHOICE)!;
		assert.strictEqual(editor.selectRelationJoinCandidate(RELATION, candidate), false);
		assert.strictEqual(editor.relationJoinMessage(RELATION), 'count is of kind int: Row Identity can only be joined with a uuid column.');
		assert.strictEqual(editor.selectRelationJoinCandidate(RELATION, editor.joinColumnChoices(RELATION, CONFIG, COUNT)[0]), true);

		// the model rejects the same join before Save (no alter request), with the same reason
		await assert.rejects(editor.addRelationJoin(RELATION, { joinTable: CONFIG, mainColumn: COUNT, joinColumn: ROW_IDENTITY_JOIN_CHOICE, relationType: 'left' }), /Row Identity can only be joined with a uuid column/);
		await assert.rejects(editor.addRelationJoin(RELATION, { joinTable: CONFIG, mainColumn: ROW_IDENTITY_JOIN_CHOICE, joinColumn: ROW_IDENTITY_JOIN_CHOICE, relationType: 'left' }), /cannot be joined with Row Identity/);
		await assert.rejects(editor.addRelationJoin(RELATION, { joinTable: CONFIG, mainColumn: TARGET, joinColumn: ROW_IDENTITY_JOIN_CHOICE, relationType: 'cross' }), /relation type must be one of inner, left, right, full/);
		assert.deepStrictEqual(requests, []);
		assertNoUuid(editor.relationJoinMessage(RELATION));

		// a valid join is saved and clears the reason
		await editor.addRelationJoin(RELATION, { joinTable: CONFIG, mainColumn: TARGET, joinColumn: ROW_IDENTITY_JOIN_CHOICE, relationType: 'left' });
		assert.deepStrictEqual((requests as IResolverOperationRequest[]).map(request => (request.payload as { relations: unknown[] }).relations), [[{ join_table: CONFIG, main_column: { column_uuid: TARGET }, join_column: { row_identity: true }, relation_type: 'left' }]]);
		assert.strictEqual(editor.relationJoinMessage(RELATION), undefined);
	});

	test('a Save rejected by the Registry Service for a rule not checkable beforehand gives a user-facing reason without UUID', async () => {
		const reject = new RelationRegistryError(`relation '${RELATION}' relations[0]: join_table '${CONFIG}' does not exist in table_registry`);
		const { model: editor, requests } = model(reject);
		await assert.rejects(editor.addRelationJoin(RELATION, { joinTable: CONFIG, mainColumn: TARGET, joinColumn: ROW_IDENTITY_JOIN_CHOICE, relationType: 'left' }), RelationRegistryError);
		assert.strictEqual(requests.length, 1, 'the Save was dispatched and rejected');
		const message = editor.relationJoinMessage(RELATION);
		assert.strictEqual(message, `The join was not saved: relation 'stock_target' relations[0]: join_table 'Stock Config' does not exist in table_registry`);
		assertNoUuid(message);
		assert.strictEqual(registryRejectReason(context(), new Error('column \'00000000-0000-4000-8000-0000000000ff\' is gone')), 'column \'a missing definition\' is gone');
	});
});
