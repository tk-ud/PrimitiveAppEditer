/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Registry JSON Import format / UUID / reference rules (editor.registry-json-import)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (6. Registry JSON Import), Editor UI.md (9, 19)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import {
	createRegistryJsonImportPlan,
	decodeRegistryJsonImport,
	importRegistryJson,
	IRegistryJsonImportReason,
	readRegistryJsonImportFile,
	redactRegistryUuids,
	REGISTRY_JSON_IMPORT_MAX_REASONS,
	registryJsonImportFailureText,
	RegistryJsonImportError,
	registryJsonImportSuccessText,
	resolveRegistryJsonImportTarget,
} from '../../common/registryJsonImport.js';
import { IRegistryImportPlan, IRegistryImportSnapshot } from '../../common/registryService.js';
import { ITableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';
import { IEnumRegistryEntry } from '../../common/enumRegistry.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';

const E1 = '00000000-0000-4000-8000-0000000000e1';
const T1 = '00000000-0000-4000-8000-0000000000a1';
const C1 = '00000000-0000-4000-8000-0000000000c1';
const R1 = '00000000-0000-4000-8000-0000000000f1';
const EXISTING_TABLE = '00000000-0000-4000-8000-0000000000b1';
const EXISTING_COLUMN = '00000000-0000-4000-8000-0000000000b2';
const EXISTING_ENUM = '00000000-0000-4000-8000-0000000000b3';
const uuidPattern = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const existingTable: ITableRegistryEntry = Object.freeze({
	uuid: EXISTING_TABLE, index: 4, schema: LogicalNamespace.Items, name: 'customer', created_at: '2026-01-01T00:00:00.000Z',
	columns: [{ uuid: EXISTING_COLUMN, index: 0, name: 'code', kind: TableColumnKind.Text, not_null: false, writable: true, searchable: false, unique: false, enum: null, element_kind: null }],
});
const existingEnum: IEnumRegistryEntry = Object.freeze({ uuid: EXISTING_ENUM, index: 2, name: 'rank', values: [{ value: 'a' }], group_tags: [], created_at: '2026-01-01T00:00:00.000Z' });
const emptyRegistry: IRegistryImportSnapshot = { tables: [], enums: [], relations: [] };
const existingRegistry: IRegistryImportSnapshot = { tables: [existingTable], enums: [existingEnum], relations: [] };

function document(body: Record<string, unknown>): string {
	return JSON.stringify({ format: 'primitive-app-editor.registry', version: 1, ...body });
}

function column(name: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
	return { name, kind: 'text', not_null: false, writable: true, searchable: false, ...extra };
}

function reasonsOf(run: () => unknown): readonly IRegistryJsonImportReason[] {
	try {
		run();
	} catch (error) {
		assert.ok(error instanceof RegistryJsonImportError, String(error));
		return error.reasons;
	}
	assert.fail('expected a RegistryJsonImportError');
}

async function reasonsOfAsync(run: () => Promise<unknown>): Promise<readonly IRegistryJsonImportReason[]> {
	try {
		await run();
	} catch (error) {
		assert.ok(error instanceof RegistryJsonImportError, String(error));
		return error.reasons;
	}
	assert.fail('expected a RegistryJsonImportError');
}

/** A Registry Service stand-in: runs `prepare` against `snapshot` and records the plan (no Registry rule here). */
function fakeRegistry(snapshot: IRegistryImportSnapshot) {
	const plans: IRegistryImportPlan[] = [];
	return {
		plans,
		importRegistry: async (prepare: (existing: IRegistryImportSnapshot) => IRegistryImportPlan) => {
			plans.push(prepare(snapshot));
			return { enums: [], tables: [], relations: [] };
		},
	};
}

suite('Primitive App Editor - Registry JSON Import format', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('format / version are required and fixed; the three lists are optional but not all empty', () => {
		assert.deepStrictEqual(reasonsOf(() => readRegistryJsonImportFile('{}')).map(r => r.position), ['format', 'version']);
		assert.deepStrictEqual(reasonsOf(() => readRegistryJsonImportFile(JSON.stringify({ format: 'other', version: 2, table_registry: [{}] }))).map(r => `${r.position}: ${r.message}`),
			[`format: must be 'primitive-app-editor.registry'`, 'version: must be 1']);
		assert.deepStrictEqual(reasonsOf(() => readRegistryJsonImportFile(document({}))), [{ position: '(file)', message: 'nothing to register: enum_registry, table_registry and relation_registry are all empty' }]);
		assert.deepStrictEqual(reasonsOf(() => readRegistryJsonImportFile(document({ enum_registry: [], table_registry: [], relation_registry: [] }))).length, 1);
		const file = readRegistryJsonImportFile(document({ table_registry: [{ schema: 'items', name: 'item', columns: [] }] }));
		assert.deepStrictEqual([file.enums.length, file.tables.length, file.relations.length], [0, 1, 0]);
	});

	test('invalid JSON, a non-object root, non-UTF-8 bytes and duplicate JSON keys are rejected', () => {
		assert.match(reasonsOf(() => readRegistryJsonImportFile('{ "format": '))[0].message, /^invalid JSON at line 1, column \d+/);
		assert.deepStrictEqual(reasonsOf(() => readRegistryJsonImportFile('[]')), [{ position: '(file)', message: 'must be an object' }]);
		assert.deepStrictEqual(reasonsOf(() => decodeRegistryJsonImport(new Uint8Array([0x7b, 0xff, 0x7d]))), [{ position: '(file)', message: 'the file is not UTF-8 text' }]);
		const text = `{"format":"primitive-app-editor.registry","version":1,"table_registry":[{"schema":"items","name":"a","name":"b","columns":[{"name":"x","kind":"text","kind":"int","not_null":false,"writable":true,"searchable":false}]}]}`;
		assert.deepStrictEqual(reasonsOf(() => readRegistryJsonImportFile(text)).map(r => `${r.position}: ${r.message}`), [
			`table_registry[0].name: duplicate JSON key 'name'`,
			`table_registry[0].columns[0].kind: duplicate JSON key 'kind'`,
		]);
		// A UTF-8 BOM is accepted.
		assert.strictEqual(readRegistryJsonImportFile('\ufeff' + document({ enum_registry: [{ name: 'e', values: [] }] })).enums.length, 1);
	});

	test('unknown keys, wrong JSON types, index / created_at and other registries / Binding / Raw Data are rejected with their position', () => {
		const reasons = reasonsOf(() => readRegistryJsonImportFile(document({
			function_registry: [],
			renderer_registry: [],
			raw_data: {},
			extra: 1,
			enum_registry: [{ name: 'e', values: [{ value: 'a', label: 3 }], group_tags: ['ok', 2], index: 0 }],
			table_registry: [{ schema: 'items', name: 'item', created_at: '2026-01-01T00:00:00Z', columns: [column('a', { not_null: 'no', color: 'red', index: 1 }), 'oops'] }],
			relation_registry: [{ main_table: 1, relations: [{ join_table: T1, main_column: { column_uuid: C1, other: true }, join_column: 'row', relation_type: 'inner' }] }],
		}))).map(r => `${r.position}: ${r.message}`);
		assert.deepStrictEqual(reasons, [
			`function_registry: 'function_registry' is not imported (Registry JSON Import registers enum_registry / table_registry / relation_registry only)`,
			`renderer_registry: 'renderer_registry' is not imported (Registry JSON Import registers enum_registry / table_registry / relation_registry only)`,
			`raw_data: 'raw_data' is not imported (Registry JSON Import registers enum_registry / table_registry / relation_registry only)`,
			`extra: unknown key 'extra'`,
			`enum_registry[0].index: index is assigned at registration and must not be specified`,
			`enum_registry[0].values[0].label: must be text`,
			`enum_registry[0].group_tags[1]: must be text`,
			`table_registry[0].created_at: created_at is assigned at registration and must not be specified`,
			`table_registry[0].columns[0].not_null: must be a bool (true / false)`,
			`table_registry[0].columns[0].color: unknown key 'color'`,
			`table_registry[0].columns[0].index: index is assigned at registration and must not be specified`,
			`table_registry[0].columns[1]: must be an object`,
			`relation_registry[0].main_table: must be text`,
			`relation_registry[0].relations[0].join_column: must be an object`,
			`relation_registry[0].relations[0].main_column.other: unknown key 'other'`,
		]);
	});

	test('a missing uuid is left to the Registry Service Generate and a present one kept; index continues after the existing entries in file order', async () => {
		const registry = fakeRegistry(existingRegistry);
		await importRegistryJson(registry, document({
			enum_registry: [{ uuid: E1, name: 'e1', values: [] }, { name: 'e2', values: [] }],
			table_registry: [{ uuid: T1, schema: 'items', name: 'item', columns: [column('a', { uuid: C1 }), column('b')] }, { schema: 'logs', name: 'event', columns: [] }],
			relation_registry: [{ uuid: R1, name: 'r', main_table: T1, relations: [{ join_table: EXISTING_TABLE, main_column: { column_uuid: C1 }, join_column: { column_uuid: EXISTING_COLUMN }, relation_type: 'inner' }] }],
		}));
		const [plan] = registry.plans;
		assert.deepStrictEqual(plan.enums.map(item => [item.position, item.entry.uuid, item.entry.index]), [['enum_registry[0]', E1, 3], ['enum_registry[1]', undefined, 4]]);
		assert.deepStrictEqual(plan.tables.map(item => [item.position, item.entry.uuid, item.entry.index, item.entry.columns.map(c => [c.uuid, c.index])]), [
			['table_registry[0]', T1, 5, [[C1, 0], [undefined, 1]]],
			['table_registry[1]', undefined, 6, []],
		]);
		assert.deepStrictEqual(plan.relations.map(item => [item.position, item.entry.uuid, item.entry.index]), [['relation_registry[0]', R1, 0]]);
		assert.ok(plan.tables.every(item => item.entry.created_at === undefined), 'created_at is the registration time of the Registry Service');
		// An empty Registry starts at index 0.
		assert.deepStrictEqual(createRegistryJsonImportPlan(readRegistryJsonImportFile(document({ table_registry: [{ schema: 'items', name: 'x', columns: [] }] })), emptyRegistry).tables[0].entry.index, 0);
	});

	test('references resolve to the file or the existing Registry; unresolved ones are rejected at their position without the uuid', async () => {
		const ok = fakeRegistry(existingRegistry);
		await importRegistryJson(ok, document({
			enum_registry: [{ uuid: E1, name: 'e1', values: [{ value: 'x' }] }],
			table_registry: [{ uuid: T1, schema: 'items', name: 'item', columns: [column('a', { uuid: C1, kind: 'enum', enum: E1 }), column('b', { kind: 'enum', enum: EXISTING_ENUM })] }],
			relation_registry: [{ main_table: EXISTING_TABLE, relations: [{ join_table: T1, main_column: { column_uuid: EXISTING_COLUMN }, join_column: { column_uuid: C1 }, relation_type: 'inner' }] }],
		}));
		assert.strictEqual(ok.plans.length, 1);

		const missing = '00000000-0000-4000-8000-0000000000ff';
		const reasons = await reasonsOfAsync(() => importRegistryJson(fakeRegistry(existingRegistry), document({
			table_registry: [{ uuid: T1, schema: 'items', name: 'item', columns: [column('a', { uuid: C1, kind: 'enum', enum: missing })] }],
			relation_registry: [
				{ main_table: missing, relations: [{ join_table: T1, main_column: { row_identity: true }, join_column: { column_uuid: missing }, relation_type: 'inner' }] },
				{ main_table: T1, relations: [{ join_table: EXISTING_TABLE, main_column: { column_uuid: EXISTING_COLUMN }, join_column: { column_uuid: C1 }, relation_type: 'inner' }] },
			],
		})));
		assert.deepStrictEqual(reasons.map(r => `${r.position}: ${r.message}`), [
			'table_registry[0].columns[0].enum: does not resolve to an enum_registry entry of the file or the Registry',
			'relation_registry[0].main_table: does not resolve to a table_registry entry of the file or the Registry',
			'relation_registry[0].relations[0].join_column.column_uuid: does not resolve to a column of the join_table',
			'relation_registry[1].relations[0].main_column.column_uuid: does not resolve to a column of the main_table',
			'relation_registry[1].relations[0].join_column.column_uuid: does not resolve to a column of the join_table',
		]);
		assert.ok(reasons.every(r => !uuidPattern.test(`${r.position} ${r.message}`)), 'no UUID in a reason');
	});

	test('a uuid duplicated in the file or equal to an existing Registry uuid is rejected (Import only adds)', async () => {
		const reasons = await reasonsOfAsync(() => importRegistryJson(fakeRegistry(existingRegistry), document({
			enum_registry: [{ uuid: E1, name: 'e1', values: [] }, { uuid: EXISTING_ENUM, name: 'again', values: [] }],
			table_registry: [
				{ uuid: E1, schema: 'items', name: 'item', columns: [column('a', { uuid: C1 }), column('b', { uuid: C1.toUpperCase() })] },
				{ schema: 'items', name: 'other', columns: [column('c', { uuid: EXISTING_COLUMN })] },
			],
		})));
		assert.deepStrictEqual(reasons.map(r => `${r.position}: ${r.message}`), [
			`enum_registry[1].uuid: the uuid is already used by enum 'rank' of the Registry (Import only adds definitions, it never updates or replaces one)`,
			'table_registry[0].uuid: the uuid is already used at enum_registry[0].uuid',
			'table_registry[0].columns[1].uuid: the uuid is already used at table_registry[0].columns[0].uuid',
			`table_registry[1].columns[0].uuid: the uuid is already used by table 'customer' column 'code' of the Registry (Import only adds definitions, it never updates or replaces one)`,
		]);
	});

	test('notification texts carry counts / names / positions, at most 10 reasons and never a UUID', () => {
		const success = registryJsonImportSuccessText('registry/items.json', {
			enums: [{ ...existingEnum, name: 'rank' }],
			tables: [existingTable, { ...existingTable, uuid: T1, name: 'order' }],
			relations: [],
		});
		assert.strictEqual(success, 'Imported registry/items.json into the Registry: 2 Tables (customer, order), 1 Enum (rank), 0 Relations.');
		const reasons = Array.from({ length: 12 }, (_, i) => ({ position: `table_registry[${i}].kind`, message: `bad ${T1}` }));
		const failure = registryJsonImportFailureText('registry/items.json', reasons);
		assert.ok(failure.includes('table_registry[9].kind') && !failure.includes('table_registry[10].kind'), failure);
		assert.ok(failure.endsWith('(+2 more)'), failure);
		assert.ok(!uuidPattern.test(failure) && !uuidPattern.test(success));
		assert.strictEqual(REGISTRY_JSON_IMPORT_MAX_REASONS, 10);
		assert.strictEqual(redactRegistryUuids(`relation '${R1}'`, new Map([[R1, 'r']])), `relation 'r'`);
	});

	test('the Command Palette target is the Explorer .json selection, else the Active Editor .json file', () => {
		const a = URI.file('/p/a.json');
		const b = URI.file('/p/b.JSON');
		const txt = URI.file('/p/c.txt');
		assert.strictEqual(resolveRegistryJsonImportTarget([txt, a], b)?.toString(), a.toString());
		assert.strictEqual(resolveRegistryJsonImportTarget([txt], b)?.toString(), b.toString());
		assert.strictEqual(resolveRegistryJsonImportTarget([], txt), undefined);
		assert.strictEqual(resolveRegistryJsonImportTarget([], undefined), undefined);
	});
});
