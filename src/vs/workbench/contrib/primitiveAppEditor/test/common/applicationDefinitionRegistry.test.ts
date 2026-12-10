/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Application Definition Registry Projection (build.application-definition-registry-projection)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Application Definition Registry Projection)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { projectApplicationDefinitionRegistry } from '../../common/applicationDefinitionRegistry.js';
import { createEnumRegistryEntry } from '../../common/enumRegistry.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { createRelationRegistryEntry, RelationType } from '../../common/relationRegistry.js';
import { createTableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';

const NOW = '2026-12-10T00:00:00.000Z';
const now = () => new Date(NOW);
const T1 = '00000000-0000-4000-8000-0000000001a1';
const T2 = '00000000-0000-4000-8000-0000000001a2';
const T3 = '00000000-0000-4000-8000-0000000001a3';
const C1 = '00000000-0000-4000-8000-0000000001c1';
const C2 = '00000000-0000-4000-8000-0000000001c2';
const C3 = '00000000-0000-4000-8000-0000000001c3';
const E1 = '00000000-0000-4000-8000-0000000001e1';
const E2 = '00000000-0000-4000-8000-0000000001e2';
const R1 = '00000000-0000-4000-8000-0000000001f1';
const R2 = '00000000-0000-4000-8000-0000000001f2';

const column = (uuid: string, index: number, name: string, extra: object = {}) => ({ uuid, index, name, kind: TableColumnKind.Text, not_null: false, writable: true, searchable: false, ...extra });

suite('Primitive App Editor - Application Definition Registry Projection', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('projects every field of each registry with the stored values, keys in the documented order and empty labels kept empty', () => {
		const status = createEnumRegistryEntry({ uuid: E1, index: 0, name: 'status', label: 'Status', values: [{ value: 'b', label: 'B' }, { value: 'a' }], group_tags: ['z', 'a'], created_at: NOW });
		const table = createTableRegistryEntry({
			uuid: T1, index: 0, schema: LogicalNamespace.Logs, name: 'item', created_at: NOW, columns: [
				// stored order (index 2 before index 0) is kept
				column(C2, 2, 'tags', { kind: TableColumnKind.Array, element_kind: TableColumnKind.Enum, enum: E1, label: 'Tags', searchable: true }),
				column(C1, 0, 'state', { kind: TableColumnKind.Enum, enum: E1, not_null: true }),
				column(C3, 1, 'code', { unique: true, writable: false }),
			],
		});
		const target = createTableRegistryEntry({ uuid: T2, index: 1, schema: LogicalNamespace.Items, name: 'target', label: 'Target', columns: [], created_at: NOW });
		const relation = createRelationRegistryEntry({
			uuid: R1, index: 0, name: 'item_target', main_table: T1, relations: [
				{ join_table: T2, main_column: { column_uuid: C3 }, join_column: { row_identity: true }, relation_type: RelationType.Full },
				{ join_table: T2, main_column: { row_identity: true }, join_column: { column_uuid: C3 }, relation_type: RelationType.Inner },
			],
		}, undefined, now);
		const projected = projectApplicationDefinitionRegistry({ tables: [table, target], enums: [status], relations: [relation] });
		assert.strictEqual(JSON.stringify(projected), JSON.stringify({
			tables: [
				{
					uuid: T1, index: 0, schema: 'logs', name: 'item', label: '', created_at: NOW, columns: [
						{ uuid: C2, index: 2, name: 'tags', label: 'Tags', kind: 'array', not_null: false, unique: false, writable: true, searchable: true, enum: E1, element_kind: 'enum' },
						{ uuid: C1, index: 0, name: 'state', label: '', kind: 'enum', not_null: true, unique: false, writable: true, searchable: false, enum: E1, element_kind: null },
						{ uuid: C3, index: 1, name: 'code', label: '', kind: 'text', not_null: false, unique: true, writable: false, searchable: false, enum: null, element_kind: null },
					],
				},
				{ uuid: T2, index: 1, schema: 'items', name: 'target', label: 'Target', created_at: NOW, columns: [] },
			],
			enums: [{ uuid: E1, index: 0, name: 'status', label: 'Status', values: [{ value: 'b', label: 'B' }, { value: 'a', label: '' }], group_tags: ['z', 'a'], created_at: NOW }],
			relations: [{
				uuid: R1, index: 0, name: 'item_target', label: '', main_table: T1, relations: [
					{ join_table: T2, main_column: { column_uuid: C3 }, join_column: { row_identity: true }, relation_type: 'full' },
					{ join_table: T2, main_column: { row_identity: true }, join_column: { column_uuid: C3 }, relation_type: 'inner' },
				], created_at: NOW,
			}],
		}));
	});

	test('orders entries by index, then by uuid ordinal; deterministic and the Registry is not modified', () => {
		const tables = [
			createTableRegistryEntry({ uuid: T3, index: 0, schema: LogicalNamespace.Items, name: 'c', columns: [], created_at: NOW }),
			createTableRegistryEntry({ uuid: T2, index: 5, schema: LogicalNamespace.Items, name: 'b', columns: [], created_at: NOW }),
			createTableRegistryEntry({ uuid: T1, index: 0, schema: LogicalNamespace.Items, name: 'a', columns: [], created_at: NOW }),
		];
		const enums = [
			createEnumRegistryEntry({ uuid: E2, index: 1, name: 'y', values: [], created_at: NOW }),
			createEnumRegistryEntry({ uuid: E1, index: 1, name: 'x', values: [], created_at: NOW }),
		];
		const relations = [
			createRelationRegistryEntry({ uuid: R2, index: 0, name: 'r2', main_table: T1, relations: [] }, undefined, now),
			createRelationRegistryEntry({ uuid: R1, index: 3, name: 'r1', main_table: T1, relations: [] }, undefined, now),
		];
		const registry = { tables, enums, relations };
		const snapshot = JSON.stringify(registry);
		const projected = projectApplicationDefinitionRegistry(registry);
		assert.deepStrictEqual({
			tables: projected.tables.map(t => t.uuid),
			enums: projected.enums.map(e => e.uuid),
			relations: projected.relations.map(r => r.uuid),
		}, { tables: [T1, T3, T2], enums: [E1, E2], relations: [R2, R1] });
		const reversed = projectApplicationDefinitionRegistry({ tables: [...tables].reverse(), enums: [...enums].reverse(), relations: [...relations].reverse() });
		assert.strictEqual(JSON.stringify(reversed), JSON.stringify(projected), 'same Registry, same bytes, whatever the input order');
		assert.strictEqual(JSON.stringify(registry), snapshot);
	});
});
