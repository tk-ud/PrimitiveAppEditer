/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - display names of the Raw Data that rejected a Registry definition Save (editor.registry-save-rejection-target)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (6. Registry Save Rejection Target)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { createEnumRegistryEntry } from '../../common/enumRegistry.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { formatRegistryDefinitionSaveRejection } from '../../common/registryDefinitionProperty.js';
import { describeRegistrySaveRejection, registrySaveRejectionOf, unnamedRegistrySaveRejection } from '../../common/registrySaveRejection.js';
import { RegistryMigrationRejectedError, RegistryMigrationRejection, RegistryServiceError } from '../../common/registryService.js';
import { createRelationRegistryEntry, RelationType } from '../../common/relationRegistry.js';
import { IResolverOperationRequest, ResolverOperation } from '../../common/resolver.js';
import { createTableRegistryEntry, ITableRegistryColumn, TableColumnKind } from '../../common/tableRegistry.js';

const id = (prefix: string) => `${prefix}-0000-4000-8000-000000000000`;
const EMPLOYEE = id('a1000000');
const STOCK = id('a2000000');
const NAME = id('c1000000');
const KANA = id('c2000000');
const RANK = id('c3000000');
const BOSS = id('c4000000');
const TOKEN = id('c5000000');
const COUNT = id('c6000000');
const AOI = id('b1000000');
const SATO_1 = id('b2000000');
const SATO_2 = id('b3000000');
const NAMELESS = id('b4000000');
const STOCK_ROW = id('b5000000');
const ENUM = id('e1000000');
const RELATION = id('e2000000');
const UNKNOWN = id('99000000');
const uuidPattern = /[0-9a-f]{8}-[0-9a-f]{4}-/i;

const now = () => new Date('2026-12-26T00:00:00Z');
const column = (uuid: string, index: number, name: string, kind: TableColumnKind, label?: string, more: object = {}) => ({ uuid, index, name, ...(label ? { label } : {}), kind, not_null: false, writable: true, searchable: true, ...more });
const employee = createTableRegistryEntry({
	uuid: EMPLOYEE, index: 0, schema: LogicalNamespace.Items, name: 'employee', label: 'Employees', columns: [
		column(NAME, 0, 'name', TableColumnKind.Text, 'Name'), column(KANA, 1, 'kana', TableColumnKind.Text, 'Kana'),
		column(RANK, 2, 'rank', TableColumnKind.Enum, undefined, { enum: ENUM }), column(BOSS, 3, 'boss', TableColumnKind.Uuid, 'Boss'), column(TOKEN, 4, 'token', TableColumnKind.Uuid),
	],
}, undefined, now);
const stock = createTableRegistryEntry({ uuid: STOCK, index: 1, schema: LogicalNamespace.Items, name: 'stock', columns: [column(COUNT, 0, 'count', TableColumnKind.Int)] }, undefined, now);
const context = {
	tables: [employee, stock],
	enumEntries: [createEnumRegistryEntry({ uuid: ENUM, index: 0, name: 'rank', label: 'Rank', values: [{ value: 'junior' }] }, undefined, now)],
	relations: [createRelationRegistryEntry({ uuid: RELATION, index: 0, name: 'boss', main_table: EMPLOYEE, relations: [{ join_table: EMPLOYEE, main_column: { column_uuid: BOSS }, join_column: { row_identity: true }, relation_type: RelationType.Left }] }, undefined, now)],
};
const rows: Record<string, { uuid: string; values: Record<string, unknown> }[]> = {
	[EMPLOYEE]: [
		{ uuid: AOI, values: { [NAME]: 'Aoi', [KANA]: null } }, { uuid: SATO_1, values: { [NAME]: 'Sato' } },
		{ uuid: SATO_2, values: { [NAME]: 'Sato' } }, { uuid: NAMELESS, values: { [NAME]: '', [KANA]: null } },
	],
	[STOCK]: [{ uuid: STOCK_ROW, values: { [COUNT]: 3 } }],
};
const api = { select: async (request: IResolverOperationRequest) => ({ operation: ResolverOperation.Select, kind: 'raw', result: rows[request.target.uuid!] }) };
const failing = { select: async () => { throw new Error('closed'); } };
const columnOf = (uuid: string) => context.tables.flatMap(table => table.columns).find(candidate => candidate.uuid === uuid)!;

function rejected(row: string, target: string, value: unknown, to: Partial<ITableRegistryColumn> = {}, more: { table_uuid?: string; column_uuid?: string } = {}): RegistryMigrationRejection {
	const from = columnOf(target);
	return { kind: 'value', table_uuid: target === COUNT ? STOCK : EMPLOYEE, row_uuid: row, column_uuid: target, value, from, to: { ...from, ...to }, ...more };
}
const duplicate = (target: string, value: unknown): RegistryMigrationRejection => ({ kind: 'unique', table_uuid: EMPLOYEE, column_uuid: target, value, count: 2 });
const describe = (rejection: RegistryMigrationRejection, source: { select: typeof api.select } = api) => describeRegistrySaveRejection(rejection, source, async () => context);

suite('Primitive App Editor - Registry Save Rejection Target (editor.registry-save-rejection-target)', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('Table · Row · Column by name / label, the value and the violated condition; the position only when the row text does not tell it apart', async () => {
		const notNull = { not_null: true };
		assert.deepStrictEqual(await Promise.all([
			describe(rejected(AOI, KANA, null, notNull)),
			describe(rejected(SATO_2, KANA, null, notNull)),
			describe(rejected(NAMELESS, KANA, null, notNull)),
			describe(rejected(STOCK_ROW, COUNT, null, notNull)),
			describe(rejected(AOI, NAME, 'Aoi', { kind: TableColumnKind.Int })),
			describe(rejected(AOI, NAME, 'Aoi', { kind: TableColumnKind.Array, element_kind: TableColumnKind.Int })),
			describe(rejected(AOI, RANK, 'senior', { not_null: true })),
		]), [
			`Employees · Aoi · Kana: null does not satisfy 'Not null'`,
			`Employees · Sato (row 3) · Kana: null does not satisfy 'Not null'`,
			`Employees · Employees (row 4) · Kana: null does not satisfy 'Not null'`,
			`stock · stock (row 1) · count: null does not satisfy 'Not null'`,
			`Employees · Aoi · Name: "Aoi" (text) is not a value of kind 'int'`,
			`Employees · Aoi · Name: "Aoi" (text) is not a value of kind 'array<int>'`,
			`Employees · Aoi · rank: "senior" (enum) is not a value of enum 'Rank'`,
		]);
	});

	test('unique: Table, Column, value and count, never a guessed row', async () => {
		let reads = 0;
		const counting = { select: async (request: IResolverOperationRequest) => { reads++; return api.select(request); } };
		assert.strictEqual(await describe(duplicate(NAME, 'Sato'), counting), `Employees · Name cannot be unique: "Sato" is held by 2 rows`);
		assert.strictEqual(reads, 0);
		// a value of a Relation column is the identity of another row: shown by its label; Application Data is shown as it is
		assert.strictEqual(await describe(duplicate(BOSS, AOI)), 'Employees · Boss cannot be unique: the related row "Aoi" is held by 2 rows');
		assert.strictEqual(await describe(duplicate(BOSS, UNKNOWN)), 'Employees · Boss cannot be unique: an unresolved item is held by 2 rows');
		assert.strictEqual(await describe(duplicate(BOSS, AOI), failing), 'Employees · Boss cannot be unique: a related row whose name could not be read is held by 2 rows');
		assert.strictEqual(await describe(duplicate(TOKEN, UNKNOWN)), `Employees · token cannot be unique: "${UNKNOWN}" is held by 2 rows`);
	});

	test('only an object that does not exist is unresolved, without a substitute and without its UUID', async () => {
		const to = { not_null: true };
		const messages = await Promise.all([
			describe(rejected(UNKNOWN, KANA, null, to)),
			describe(rejected(AOI, KANA, null, to, { column_uuid: UNKNOWN })),
			describe(rejected(AOI, KANA, null, to, { table_uuid: UNKNOWN })),
			describe(rejected(AOI, RANK, 'senior', { enum: UNKNOWN })),
		]);
		assert.deepStrictEqual(messages, [
			`Employees · an unresolved item · Kana: null does not satisfy 'Not null'`,
			`Employees · Aoi · an unresolved item: null does not satisfy 'Not null'`,
			`an unresolved item · an unresolved item · an unresolved item: null does not satisfy 'Not null'`,
			`Employees · Aoi · rank: "senior" (enum) is not a value of enum 'an unresolved item'`,
		]);
		assert.ok(messages.every(message => !uuidPattern.test(message)));
	});

	test('a failed lookup keeps the value and the condition and calls nothing unresolved', async () => {
		const rejection = rejected(AOI, KANA, null, { not_null: true });
		assert.strictEqual(await describe(rejection, failing), `Employees · a row whose name could not be read · Kana: null does not satisfy 'Not null'`);
		const unnamed = await describeRegistrySaveRejection(rejection, api, async () => { throw new Error('closed'); });
		assert.strictEqual(unnamed, unnamedRegistrySaveRejection(rejection));
		assert.strictEqual(unnamed, `The stored Raw Data does not allow this change (the names of its table and column could not be read): null does not satisfy 'Not null'`);
		assert.ok(!/unresolved/.test(unnamedRegistrySaveRejection(rejected(AOI, RANK, 'senior'))));
	});

	test('identities come from the error, never from its wording; other rejections keep their message', () => {
		const rejection = duplicate(NAME, 'Sato');
		assert.strictEqual(registrySaveRejectionOf(new RegistryMigrationRejectedError('x', rejection)), rejection);
		assert.strictEqual(registrySaveRejectionOf(new RegistryMigrationRejectedError(`table 'items__employee' row '${AOI}'`)), undefined);
		assert.strictEqual(registrySaveRejectionOf(new RegistryServiceError('x')), undefined);
		assert.strictEqual(formatRegistryDefinitionSaveRejection(new RegistryMigrationRejectedError(`table 'a' cannot be renamed: the physical table 'items__b' already exists (table 'b')`), undefined),
			`Not saved: Table 'b' already uses this name in this schema. Choose another name or schema. The edited value is kept as an unsaved draft.`);
	});
});
