/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - relation_registry and logical join resolution (registry.relation)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (10. relation_registry, 10. Human Identity,
 *  10. Row Identity Join, 10. Resolve, 10. Validate)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { BoundaryNode, BoundaryVerdict, checkBoundaryFlow } from '../../common/authority.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import {
	createRelationRegistryEntry,
	decodeRelationRegistryRow,
	encodeRelationRegistryRow,
	generateLogicalJoinQuery,
	getRelationRegistryDelete,
	getRelationRegistryInsert,
	IRelationRegistryEntry,
	IRelationRegistryEntryInput,
	projectRelationDefinitions,
	RelationRegistryError,
	RelationType,
	resolveRelation,
	validateRelationReferences,
} from '../../common/relationRegistry.js';
import { createTableRegistryEntry, ITableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';

const PLAYER = '00000000-0000-4000-8000-0000000000a1';
const GUILD = '00000000-0000-4000-8000-0000000000a2';
const MISSING = '00000000-0000-4000-8000-0000000000a9';
const PLAYER_GUILD = '00000000-0000-4000-8000-0000000000c1';
const PLAYER_NAME = '00000000-0000-4000-8000-0000000000c2';
const GUILD_ID = '00000000-0000-4000-8000-0000000000c3';
const GUILD_NAME = '00000000-0000-4000-8000-0000000000c4';
const RELATION = '00000000-0000-4000-8000-0000000000f1';

function table(uuid: string, name: string, columns: [string, string, TableColumnKind][]): ITableRegistryEntry {
	return createTableRegistryEntry({
		uuid, index: 0, schema: LogicalNamespace.Items, name, created_at: '2026-10-14T00:00:00.000Z',
		columns: columns.map(([columnUuid, columnName, kind], index) => ({ uuid: columnUuid, index, name: columnName, kind, not_null: false, writable: true, searchable: true })),
	});
}

const player = table(PLAYER, 'player', [[PLAYER_NAME, 'name', TableColumnKind.Text], [PLAYER_GUILD, 'guild', TableColumnKind.Uuid]]);
const guild = table(GUILD, 'guild', [[GUILD_ID, 'id', TableColumnKind.Uuid], [GUILD_NAME, 'name', TableColumnKind.Text]]);

const playerGuild: IRelationRegistryEntryInput = {
	uuid: RELATION, index: 0, name: 'player_guild', main_table: PLAYER, created_at: '2026-10-14T00:00:00.000Z',
	relations: [{ join_table: GUILD, main_column: { column_uuid: PLAYER_GUILD }, join_column: { column_uuid: GUILD_ID }, relation_type: RelationType.Left }],
};

suite('Primitive App Editor - relation_registry (10. relation_registry)', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('an entry keeps the specification shape; a missing UUID is generated and created_at stamped', () => {
		const entry = createRelationRegistryEntry(playerGuild);
		assert.deepStrictEqual(entry, {
			uuid: RELATION, index: 0, name: 'player_guild', main_table: PLAYER, created_at: '2026-10-14T00:00:00.000Z',
			relations: [{ join_table: GUILD, main_column: { column_uuid: PLAYER_GUILD }, join_column: { column_uuid: GUILD_ID }, relation_type: 'left' }],
		});
		const generated = createRelationRegistryEntry({ ...playerGuild, uuid: undefined, created_at: undefined, main_table: PLAYER.toUpperCase() }, () => '00000000-0000-4000-8000-0000000000f2', () => new Date('2026-10-15T00:00:00Z'));
		assert.strictEqual(generated.uuid, '00000000-0000-4000-8000-0000000000f2');
		assert.strictEqual(generated.created_at, '2026-10-15T00:00:00.000Z');
		assert.strictEqual(generated.main_table, PLAYER, 'references are stored normalized');
	});

	test('relation_type must be inner | left | right | full and references must be UUIDs', () => {
		for (const relationType of [RelationType.Inner, RelationType.Left, RelationType.Right, RelationType.Full]) {
			assert.strictEqual(createRelationRegistryEntry({ ...playerGuild, relations: [{ ...playerGuild.relations[0], relation_type: relationType }] }).relations[0].relation_type, relationType);
		}
		assert.throws(() => createRelationRegistryEntry({ ...playerGuild, relations: [{ ...playerGuild.relations[0], relation_type: 'cross' }] }), /relation_type must be inner \| left \| right \| full/);
		assert.throws(() => createRelationRegistryEntry({ ...playerGuild, main_table: 'player' }), /main_table must be a uuid/);
		assert.throws(() => createRelationRegistryEntry({ ...playerGuild, relations: [{ ...playerGuild.relations[0], join_table: 'guild' }] }), /join_table must be a uuid/);
		assert.throws(() => createRelationRegistryEntry({ ...playerGuild, relations: [{ ...playerGuild.relations[0], main_column: { column_uuid: 'guild' } }] }), /main_column\.column_uuid must be a uuid/);
		assert.throws(() => createRelationRegistryEntry({ ...playerGuild, index: 0.5 }), /index must be an int/);
		assert.throws(() => createRelationRegistryEntry({ ...playerGuild, created_at: 'yesterday' }), RelationRegistryError);
	});

	test('Validate: main_table / join_table / main_column / join_column exist and relation_type is valid (UUID Resolve -> Table / Column Resolve)', () => {
		const entry = createRelationRegistryEntry(playerGuild);
		const resolved = resolveRelation(entry, [guild, player]);
		assert.strictEqual(resolved.mainTable, player);
		assert.strictEqual(resolved.joins[0].joinTable, guild);
		assert.strictEqual(resolved.joins[0].mainColumn.name, 'guild');
		assert.strictEqual(resolved.joins[0].joinColumn.name, 'id');
		assert.strictEqual(resolved.joins[0].relationType, RelationType.Left);

		const join = playerGuild.relations[0];
		const invalid = (input: Partial<IRelationRegistryEntryInput>) => createRelationRegistryEntry({ ...playerGuild, ...input });
		assert.throws(() => resolveRelation(invalid({ main_table: MISSING }), [player, guild]), /main_table '.*' does not exist/);
		assert.throws(() => resolveRelation(invalid({ relations: [{ ...join, join_table: MISSING }] }), [player, guild]), /join_table '.*' does not exist/);
		// main_column belongs to main_table, join_column to join_table: columns are resolved in their own table only.
		assert.throws(() => resolveRelation(invalid({ relations: [{ ...join, main_column: { column_uuid: GUILD_ID } }] }), [player, guild]), /main_column '.*' does not exist in main_table 'player'/);
		assert.throws(() => resolveRelation(invalid({ relations: [{ ...join, join_column: { column_uuid: PLAYER_GUILD } }] }), [player, guild]), /join_column '.*' does not exist in join_table 'guild'/);
		const forged: IRelationRegistryEntry = { ...entry, relations: [{ ...entry.relations[0], relation_type: 'cross' as RelationType }] };
		assert.throws(() => resolveRelation(forged, [player, guild]), /relation_type 'cross' is not/);

		assert.throws(() => validateRelationReferences([entry, entry], [player, guild]), /duplicate relation uuid/);
		validateRelationReferences([entry], [player, guild]);
	});

	test('App Editor Query Resolver: a Logical JOIN by relation_type on the physical tables, never a physical FK', () => {
		assert.strictEqual(checkBoundaryFlow(BoundaryNode.Relation, BoundaryNode.LogicalJoin), BoundaryVerdict.Allowed);
		assert.strictEqual(checkBoundaryFlow(BoundaryNode.Relation, BoundaryNode.PhysicalForeignKey), BoundaryVerdict.Forbidden);

		const entry = createRelationRegistryEntry({
			...playerGuild, relations: [
				playerGuild.relations[0],
				{ join_table: GUILD, main_column: { column_uuid: PLAYER_NAME }, join_column: { column_uuid: GUILD_NAME }, relation_type: RelationType.Full },
			],
		});
		const query = generateLogicalJoinQuery(resolveRelation(entry, [player, guild]));
		assert.strictEqual(query.sql,
			'SELECT "t0"."uuid" AS "c0", "t0"."name" AS "c1", "t0"."guild" AS "c2", "t1"."uuid" AS "c3", "t1"."id" AS "c4", "t1"."name" AS "c5", "t2"."uuid" AS "c6", "t2"."id" AS "c7", "t2"."name" AS "c8" ' +
			'FROM "items__player" AS "t0" LEFT JOIN "items__guild" AS "t1" ON "t0"."guild" = "t1"."id" FULL JOIN "items__guild" AS "t2" ON "t0"."name" = "t2"."name"');
		assert.deepStrictEqual(query.tables, [PLAYER, GUILD, GUILD]);
		assert.deepStrictEqual(query.columns.slice(0, 4), [
			{ alias: 'c0', source: 0, column: undefined },
			{ alias: 'c1', source: 0, column: PLAYER_NAME },
			{ alias: 'c2', source: 0, column: PLAYER_GUILD },
			{ alias: 'c3', source: 1, column: undefined },
		]);
		const inner = generateLogicalJoinQuery(resolveRelation(createRelationRegistryEntry({ ...playerGuild, relations: [{ ...playerGuild.relations[0], relation_type: RelationType.Inner }] }), [player, guild]));
		assert.ok(/ INNER JOIN "items__guild" AS "t1" /.test(inner.sql));
		const right = generateLogicalJoinQuery(resolveRelation(createRelationRegistryEntry({ ...playerGuild, relations: [{ ...playerGuild.relations[0], relation_type: RelationType.Right }] }), [player, guild]));
		assert.ok(/ RIGHT JOIN "items__guild" AS "t1" /.test(right.sql));
	});

	test('storage round-trips the entry with relations as one JSON list', () => {
		const entry = createRelationRegistryEntry(playerGuild);
		const row = encodeRelationRegistryRow(entry);
		assert.deepStrictEqual(JSON.parse(String(row.relations)), [{ join_table: GUILD, main_column: { column_uuid: PLAYER_GUILD }, join_column: { column_uuid: GUILD_ID }, relation_type: 'left' }]);
		assert.deepStrictEqual(decodeRelationRegistryRow(row), entry);
		assert.throws(() => decodeRelationRegistryRow({ ...row, relations: '{' }), /relations is not JSON/);
		assert.throws(() => decodeRelationRegistryRow({ ...row, relations: '{}' }), /relations must be a JSON list/);
		assert.throws(() => decodeRelationRegistryRow({ ...row, uuid: null }), /stored entry has no uuid/);
		assert.ok(/^INSERT INTO "registry__relation_registry" \("uuid", "index", "name", "label", "main_table", "relations", "created_at"\)/.test(getRelationRegistryInsert(entry).sql));
		assert.deepStrictEqual(getRelationRegistryDelete(RELATION.toUpperCase()).params, [RELATION]);
	});

	test('Human Identity: name is the Human Identifier, an empty label is absent and stored as empty text', () => {
		const labelled = createRelationRegistryEntry({ ...playerGuild, label: 'Player Guild' });
		assert.strictEqual(labelled.name, 'player_guild');
		assert.strictEqual(labelled.label, 'Player Guild');
		assert.deepStrictEqual(decodeRelationRegistryRow(encodeRelationRegistryRow(labelled)), labelled);
		const unlabelled = createRelationRegistryEntry({ ...playerGuild, label: '' });
		assert.ok(!Object.keys(unlabelled).includes('label'));
		assert.strictEqual(encodeRelationRegistryRow(unlabelled).label, '');
		assert.deepStrictEqual(decodeRelationRegistryRow(encodeRelationRegistryRow(unlabelled)), unlabelled);
		assert.throws(() => createRelationRegistryEntry({ ...playerGuild, name: undefined }), /name \(Human Identifier\) is required/);
		assert.throws(() => createRelationRegistryEntry({ ...playerGuild, name: ' ' }), RelationRegistryError);
		assert.throws(() => createRelationRegistryEntry({ ...playerGuild, uuid: 'relation' }), /'relation' is not a UUID/);
	});

	suite('Row Identity Join (10. Row Identity Join / 10. Validate)', () => {
		const STOCK_CONFIG = '00000000-0000-4000-8000-0000000000b1';
		const VERIFICATION = '00000000-0000-4000-8000-0000000000b2';
		const STOCK_NAME = '00000000-0000-4000-8000-0000000000d1';
		const TARGET = '00000000-0000-4000-8000-0000000000d2';
		const COUNT = '00000000-0000-4000-8000-0000000000d3';
		const PAYLOAD = '00000000-0000-4000-8000-0000000000d4';
		const stockConfig = table(STOCK_CONFIG, 'stock_config', [[STOCK_NAME, 'name', TableColumnKind.Text]]);
		const verification = table(VERIFICATION, 'stocks_verification', [[TARGET, 'target', TableColumnKind.Uuid], [COUNT, 'count', TableColumnKind.Int], [PAYLOAD, 'payload', TableColumnKind.Json]]);
		const tables = [stockConfig, verification];
		const input = (main_column: unknown, join_column: unknown, main_table = VERIFICATION, join_table = STOCK_CONFIG): IRelationRegistryEntryInput => ({
			uuid: RELATION, index: 0, name: 'verification_target', main_table, created_at: '2026-10-14T00:00:00.000Z',
			relations: [{ join_table, main_column: main_column as IRelationRegistryEntryInput['relations'][0]['main_column'], join_column: join_column as IRelationRegistryEntryInput['relations'][0]['join_column'], relation_type: RelationType.Left }],
		});

		test('a column reference is exactly one of { column_uuid } or { row_identity: true }', () => {
			const entry = createRelationRegistryEntry(input({ column_uuid: TARGET }, { row_identity: true }));
			assert.deepStrictEqual(entry.relations[0].main_column, { column_uuid: TARGET });
			assert.deepStrictEqual(entry.relations[0].join_column, { row_identity: true });
			assert.deepStrictEqual(decodeRelationRegistryRow(encodeRelationRegistryRow(entry)), entry, 'stored in the specification shape');

			assert.throws(() => createRelationRegistryEntry(input({ column_uuid: TARGET }, { column_uuid: STOCK_NAME, row_identity: true })), /join_column must be exactly one of \{ column_uuid \} or \{ row_identity: true \}, not both/);
			assert.throws(() => createRelationRegistryEntry(input({ column_uuid: TARGET }, {})), /join_column must be exactly one of/);
			assert.throws(() => createRelationRegistryEntry(input({}, { row_identity: true })), /main_column must be exactly one of/);
			assert.throws(() => createRelationRegistryEntry(input({ column_uuid: TARGET }, { row_identity: false })), /join_column\.row_identity must be true/);
			assert.throws(() => createRelationRegistryEntry(input({ column_uuid: TARGET }, { row_identity: 'yes' })), /join_column\.row_identity must be true/);
			assert.throws(() => createRelationRegistryEntry(input({ column_uuid: TARGET }, null)), /join_column must be \{ column_uuid \} or \{ row_identity: true \}/);
			assert.throws(() => createRelationRegistryEntry(input({ row_identity: true }, { row_identity: true }, STOCK_CONFIG, VERIFICATION)), /must not both be the Row Identity/);
		});

		test('Validate: the column joined with a Row Identity is kind uuid; no json column; not both Row Identity', () => {
			// stocks_verification.target (uuid) = stock_config Row Identity, and the mirrored direction.
			const resolved = resolveRelation(createRelationRegistryEntry(input({ column_uuid: TARGET }, { row_identity: true })), tables);
			assert.strictEqual(resolved.name, 'verification_target');
			assert.deepStrictEqual([resolved.joins[0].mainColumn.name, resolved.joins[0].joinColumn.name], ['target', 'uuid']);
			const mirrored = resolveRelation(createRelationRegistryEntry(input({ row_identity: true }, { column_uuid: TARGET }, STOCK_CONFIG, VERIFICATION)), tables);
			assert.deepStrictEqual([mirrored.joins[0].mainColumn.name, mirrored.joins[0].joinColumn.name], ['uuid', 'target']);

			assert.throws(() => resolveRelation(createRelationRegistryEntry(input({ column_uuid: COUNT }, { row_identity: true })), tables), /main_column 'count' \(kind int\) is joined with the Row Identity and must be kind uuid/);
			assert.throws(() => resolveRelation(createRelationRegistryEntry(input({ row_identity: true }, { column_uuid: STOCK_NAME }, VERIFICATION, STOCK_CONFIG)), tables), /join_column 'name' \(kind text\) is joined with the Row Identity and must be kind uuid/);
			assert.throws(() => resolveRelation(createRelationRegistryEntry(input({ column_uuid: PAYLOAD }, { row_identity: true })), tables), /main_column 'payload' \(kind json\) is an array \/ json column/);
			assert.throws(() => resolveRelation(createRelationRegistryEntry(input({ column_uuid: TARGET }, { column_uuid: PAYLOAD }, VERIFICATION, VERIFICATION)), tables), /join_column 'payload' \(kind json\) is an array \/ json column/);
			assert.throws(() => resolveRelation(createRelationRegistryEntry(input({ column_uuid: MISSING }, { row_identity: true })), tables), /main_column '.*' does not exist in main_table 'stocks_verification'/);
			const forged: IRelationRegistryEntry = { ...createRelationRegistryEntry(input({ column_uuid: TARGET }, { row_identity: true })), relations: [{ join_table: STOCK_CONFIG, main_column: { row_identity: true }, join_column: { row_identity: true }, relation_type: RelationType.Left }] };
			assert.throws(() => resolveRelation(forged, tables), /must not both be the Row Identity/);
			// Registry Column joins keep their earlier rule (no kind constraint between two Registry Columns).
			resolveRelation(createRelationRegistryEntry(input({ column_uuid: COUNT }, { column_uuid: STOCK_NAME })), tables);
		});

		test('Logical JOIN and Build Projection resolve row_identity to the Physical uuid column (no FK)', () => {
			const entry = createRelationRegistryEntry(input({ column_uuid: TARGET }, { row_identity: true }));
			const query = generateLogicalJoinQuery(resolveRelation(entry, tables));
			assert.ok(query.sql.endsWith('FROM "items__stocks_verification" AS "t0" LEFT JOIN "items__stock_config" AS "t1" ON "t0"."target" = "t1"."uuid"'), query.sql);
			assert.ok(!/FOREIGN KEY|REFERENCES/.test(query.sql));
			const mirrored = generateLogicalJoinQuery(resolveRelation(createRelationRegistryEntry(input({ row_identity: true }, { column_uuid: TARGET }, STOCK_CONFIG, VERIFICATION)), tables));
			assert.ok(mirrored.sql.endsWith('ON "t0"."uuid" = "t1"."target"'), mirrored.sql);

			const [definition] = projectRelationDefinitions([entry], tables);
			assert.strictEqual(definition.name, 'verification_target');
			assert.deepStrictEqual(definition.relations[0].main_column, { column_uuid: TARGET, physical_column: 'target' });
			assert.deepStrictEqual(definition.relations[0].join_column, { row_identity: true, physical_column: 'uuid' });
			assert.throws(() => projectRelationDefinitions([createRelationRegistryEntry(input({ column_uuid: COUNT }, { row_identity: true }))], tables), /must be kind uuid/);
		});
	});
});
