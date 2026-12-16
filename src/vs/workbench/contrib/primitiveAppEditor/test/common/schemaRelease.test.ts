/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Schema Release and Migration Plan (build.schema-release)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. PostgreSQL Schema Migration)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { BuildValidationError, BuildValidationStage, buildValidationStages, IBuildAuthoringData, POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE, validateBuild } from '../../common/buildValidation.js';
import { createEnumRegistryEntry, IEnumRegistryEntry } from '../../common/enumRegistry.js';
import { createFunctionPrimitiveExecutorCatalog } from '../../common/functionPrimitive.js';
import { generatePostgresqlDdl, projectPostgresqlSchema } from '../../common/postgresqlProjection.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import {
	applySchemaDecisions,
	assessSchemaMigrationPlan,
	createSchemaSnapshot,
	generateSchemaMigrationSql,
	getSchemaSnapshotSha256,
	ISchemaSnapshot,
	parseSchemaSnapshot,
	planSchemaMigration,
	prepareSchemaRelease,
	recordBuildSchemaRelease,
	SchemaDecision,
	SchemaOperationClass,
	SchemaOperationKind,
	SchemaPlanWarningKind,
	SchemaReleaseError,
	SchemaReleaseRecordMode,
	serializeSchemaSnapshot,
	validateSchemaRelease,
} from '../../common/schemaRelease.js';
import { createTableRegistryEntry, ITableRegistryColumnInput, ITableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';

const NOW = '2026-12-15T00:00:00.000Z';
const PLAYER = '00000000-0000-4000-8000-0000000005a1';
const ITEM = '00000000-0000-4000-8000-0000000005a2';
const MOOD = '00000000-0000-4000-8000-0000000005e1';
const RELEASE = '00000000-0000-4000-8000-0000000005f1';
const col = (n: number) => `00000000-0000-4000-8000-0000000006${String(n).padStart(2, '0')}`;

function column(n: number, name: string, kind: TableColumnKind, extra: Partial<ITableRegistryColumnInput> = {}): ITableRegistryColumnInput {
	return { uuid: col(n), index: n, name, kind, not_null: false, writable: true, searchable: false, ...extra };
}

function table(uuid: string, name: string, columns: readonly ITableRegistryColumnInput[], schema = LogicalNamespace.Items, index = 0): ITableRegistryEntry {
	return createTableRegistryEntry({ uuid, index, schema, name, columns, created_at: NOW });
}

function mood(values: readonly string[]): IEnumRegistryEntry {
	return createEnumRegistryEntry({ uuid: MOOD, index: 0, name: 'mood', values: values.map(value => ({ value })), created_at: NOW });
}

const baseColumns = [
	column(1, 'hp', TableColumnKind.Int, { not_null: true }),
	column(2, 'note', TableColumnKind.Text),
	column(3, 'mood', TableColumnKind.Enum, { enum: MOOD }),
	column(4, 'tags', TableColumnKind.Array, { element_kind: TableColumnKind.Enum, enum: MOOD }),
	column(5, 'title', TableColumnKind.Text, { unique: true, searchable: true }),
];

function baseRegistry(): { tables: ITableRegistryEntry[]; enums: IEnumRegistryEntry[] } {
	return { tables: [table(PLAYER, 'player', baseColumns), table(ITEM, 'item', [column(9, 'name', TableColumnKind.Text)], LogicalNamespace.Items, 1)], enums: [mood(['calm', 'angry'])] };
}

function released(snapshot: ISchemaSnapshot, seq = 1) {
	return { seq, uuid: RELEASE, snapshot, snapshot_sha256: getSchemaSnapshotSha256(snapshot) };
}

/** Plan of base -> the Registry `change` makes, with its operations keyed by `op` (one per op in these tests). */
function diff(change: (registry: ReturnType<typeof baseRegistry>) => void, seeded: readonly string[] = []) {
	const base = baseRegistry();
	const before = createSchemaSnapshot(base.tables, base.enums);
	const next = baseRegistry();
	change(next);
	const after = createSchemaSnapshot(next.tables, next.enums);
	const plan = planSchemaMigration(released(before), after, seeded);
	return { before, after, plan };
}

function decideAll(plan: ReturnType<typeof diff>['plan']) {
	const decisions: Record<string, { decision: SchemaDecision.Accept } | { decision: SchemaDecision.Drop; confirm: string }> = {};
	for (const operation of plan.operations) {
		if (operation.classification === SchemaOperationClass.Conditional) {
			decisions[operation.id] = { decision: SchemaDecision.Accept };
		} else if (operation.classification === SchemaOperationClass.Destructive) {
			decisions[operation.id] = { decision: SchemaDecision.Drop, confirm: operation.target };
		}
	}
	return applySchemaDecisions(plan, decisions);
}

function withColumn(registry: ReturnType<typeof baseRegistry>, n: number, change: Partial<ITableRegistryColumnInput>): void {
	const player = registry.tables[0];
	registry.tables[0] = table(PLAYER, player.name, baseColumns.map(entry => entry.uuid === col(n) ? { ...entry, ...change } : entry), player.schema);
}

/** try / catch (not an assert.throws validator function, which the browser unit runner's assert treats as a constructor). */
function thrownBy(run: () => unknown): unknown {
	try {
		run();
	} catch (error) {
		return error;
	}
	return undefined;
}

suite('Primitive App Editor - Schema Release (31. PostgreSQL Schema Migration)', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('Schema Snapshot = UUID-keyed canonical JSON of the PostgreSQL Registry Projection; deterministic snapshot / sha256', () => {
		const { tables, enums } = baseRegistry();
		const unused = createEnumRegistryEntry({ uuid: '00000000-0000-4000-8000-0000000005e9', index: 1, name: 'unused', values: [{ value: 'x' }], created_at: NOW });
		const snapshot = createSchemaSnapshot(tables, [...enums, unused]);
		assert.deepStrictEqual(snapshot.tables.map(entry => [entry.uuid, entry.schema, entry.name]), [[PLAYER, 'items', 'player'], [ITEM, 'items', 'item']]);
		assert.deepStrictEqual(snapshot.tables[0].columns[0], { uuid: col(1), name: 'hp', kind: 'int', element_kind: null, type: 'BIGINT', not_null: true, unique: false, searchable: false, enum_uuid: null });
		assert.deepStrictEqual(snapshot.tables[0].columns[3], { uuid: col(4), name: 'tags', kind: 'array', element_kind: 'enum', type: 'TEXT[]', not_null: false, unique: false, searchable: false, enum_uuid: MOOD });
		assert.ok(!snapshot.tables[0].columns.some(entry => entry.name === 'uuid'), 'the fixed row identity column is not a Registry column');
		// Only referenced enums, value set sorted; the Required Runtime Schema of the current DDL Generate (Save Data Storage, 31. Persistence Host).
		assert.deepStrictEqual(snapshot.enums, [{ uuid: MOOD, values: ['angry', 'calm'] }]);
		assert.deepStrictEqual(snapshot.runtime, [{ id: 'core.savedata.current' }, { id: 'core.savedata.event' }]);

		const text = serializeSchemaSnapshot(snapshot);
		assert.ok(text.startsWith('{"enums":[{"uuid":'), 'keys are sorted, no whitespace');
		assert.ok(!/created_at|label|"index"|writable/.test(text), 'no Registry fields outside the Physical Schema projection');
		const again = createSchemaSnapshot(baseRegistry().tables, [unused, ...baseRegistry().enums]);
		assert.strictEqual(serializeSchemaSnapshot(again), text);
		assert.strictEqual(getSchemaSnapshotSha256(again), getSchemaSnapshotSha256(snapshot));
		assert.match(getSchemaSnapshotSha256(snapshot), /^[0-9a-f]{64}$/);
		assert.deepStrictEqual(parseSchemaSnapshot(text), snapshot);

		// A label / created_at / writable change is not a schema change.
		const relabeled = baseRegistry();
		relabeled.tables[0] = createTableRegistryEntry({ uuid: PLAYER, index: 0, schema: LogicalNamespace.Items, name: 'player', label: 'Hero', columns: baseColumns.map(entry => ({ ...entry, writable: false })), created_at: '2026-12-16T00:00:00.000Z' });
		assert.strictEqual(getSchemaSnapshotSha256(createSchemaSnapshot(relabeled.tables, relabeled.enums)), getSchemaSnapshotSha256(snapshot));
		// The same Registry with other enum value order -> the same set.
		assert.strictEqual(getSchemaSnapshotSha256(createSchemaSnapshot(tables, [mood(['angry', 'calm'])])), getSchemaSnapshotSha256(createSchemaSnapshot(tables, [mood(['calm', 'angry'])])));
	});

	test('rename of table / column / namespace is a Rename / SET SCHEMA (same uuid), never Remove + Add', () => {
		const { before, after, plan } = diff(registry => {
			registry.tables[0] = table(PLAYER, 'hero', baseColumns.map(entry => entry.uuid === col(2) ? { ...entry, name: 'memo' } : entry), LogicalNamespace.Logs);
		});
		assert.deepStrictEqual(plan.operations.map(operation => [operation.op, operation.classification, operation.target, operation.from, operation.to]), [
			[SchemaOperationKind.TableSetSchema, SchemaOperationClass.Safe, 'logs.hero', 'items', 'logs'],
			[SchemaOperationKind.TableRename, SchemaOperationClass.Safe, 'logs.hero', 'player', 'hero'],
			[SchemaOperationKind.ColumnRename, SchemaOperationClass.Safe, 'logs.hero.memo', 'note', 'memo'],
		]);
		assert.ok(assessSchemaMigrationPlan(plan).safeOnly);
		const sql = generateSchemaMigrationSql(before, after, plan);
		assert.ok(sql.includes('CREATE SCHEMA IF NOT EXISTS "logs";'));
		assert.ok(sql.includes('ALTER TABLE "items"."player" SET SCHEMA "logs";'));
		assert.ok(sql.includes('ALTER TABLE "logs"."player" RENAME TO "hero";'));
		assert.ok(sql.includes('ALTER TABLE "logs"."hero" RENAME COLUMN "note" TO "memo";'));
		assert.ok(!/DROP|CREATE TABLE|ADD COLUMN/.test(sql), sql);
	});

	test('a re-imported Registry with new uuids is Remove + Add (same-name warning) and needs drop with the exact name', () => {
		const NEW_PLAYER = '00000000-0000-4000-8000-0000000005b1';
		const { before, after, plan } = diff(registry => {
			registry.tables[0] = table(NEW_PLAYER, 'player', baseColumns.map((entry, index) => ({ ...entry, uuid: `00000000-0000-4000-8000-0000000007${String(index).padStart(2, '0')}` })));
		});
		assert.deepStrictEqual(plan.operations.map(operation => [operation.op, operation.classification, operation.target]), [
			[SchemaOperationKind.TableAdd, SchemaOperationClass.Safe, 'items.player'],
			[SchemaOperationKind.TableRemove, SchemaOperationClass.Destructive, 'items.player'],
		]);
		assert.deepStrictEqual(plan.warnings.map(warning => [warning.kind, warning.target]), [[SchemaPlanWarningKind.SameNameRemoveAdd, 'items.player']]);
		assert.deepStrictEqual(assessSchemaMigrationPlan(plan).undecided.map(operation => operation.op), [SchemaOperationKind.TableRemove]);
		assert.throws(() => generateSchemaMigrationSql(before, after, plan), SchemaReleaseError);

		const removal = plan.operations[1].id;
		assert.throws(() => applySchemaDecisions(plan, { [removal]: { decision: SchemaDecision.Drop, confirm: 'player' } }), /must confirm the name 'items\.player'/);
		assert.throws(() => applySchemaDecisions(plan, { [removal]: { decision: SchemaDecision.Accept } }), /does not apply to the destructive operation/);
		assert.throws(() => applySchemaDecisions(plan, { 'table.remove:nope': { decision: SchemaDecision.Accept } }), /does not name an operation/);
		const decided = applySchemaDecisions(plan, { [removal]: { decision: SchemaDecision.Drop, confirm: 'items.player' } });
		const sql = generateSchemaMigrationSql(before, after, decided);
		assert.ok(sql.indexOf('DROP TABLE "items"."player";') < sql.indexOf('CREATE TABLE "items"."player"'), 'the released table is dropped before the new one is created');
	});

	test('each classification row of the 31. table', () => {
		const one = (change: (registry: ReturnType<typeof baseRegistry>) => void) => {
			// One operation (an enum value change is one per referencing column: mood and tags).
			const result = diff(change);
			assert.ok(result.plan.operations.length >= 1 && result.plan.operations.every(entry => entry.op === result.plan.operations[0].op && entry.classification === result.plan.operations[0].classification), JSON.stringify(result.plan.operations));
			return { ...result, operation: result.plan.operations[0] };
		};
		const cases: [string, (registry: ReturnType<typeof baseRegistry>) => void, SchemaOperationKind, SchemaOperationClass, RegExp | undefined][] = [
			// Safe
			['Table Add', registry => registry.tables.push(table('00000000-0000-4000-8000-0000000005a3', 'quest', [column(20, 'goal', TableColumnKind.Text, { searchable: true })], LogicalNamespace.Logs, 2)), SchemaOperationKind.TableAdd, SchemaOperationClass.Safe, /CREATE SCHEMA IF NOT EXISTS "logs";[\s\S]*CREATE TABLE "logs"\."quest" \(\n\t"uuid" UUID NOT NULL,\n\t"goal" TEXT\n\);[\s\S]*PRIMARY KEY \("uuid"\);[\s\S]*CREATE INDEX "idx_/],
			['Column Add (not_null false)', registry => registry.tables[1] = table(ITEM, 'item', [column(9, 'name', TableColumnKind.Text), column(21, 'price', TableColumnKind.Double, { unique: true })], LogicalNamespace.Items, 1), SchemaOperationKind.ColumnAdd, SchemaOperationClass.Safe, /ALTER TABLE "items"\."item" ADD COLUMN "price" DOUBLE PRECISION;\n\nALTER TABLE "items"\."item" ADD CONSTRAINT "uq_[a-z2-7]+" UNIQUE \("price"\);/],
			['not_null true -> false', registry => withColumn(registry, 1, { not_null: false }), SchemaOperationKind.ColumnNotNull, SchemaOperationClass.Safe, /ALTER TABLE "items"\."player" ALTER COLUMN "hp" DROP NOT NULL;/],
			['unique true -> false', registry => withColumn(registry, 5, { unique: false }), SchemaOperationKind.ColumnUnique, SchemaOperationClass.Safe, /ALTER TABLE "items"\."player" DROP CONSTRAINT "uq_[a-z2-7]+";/],
			['searchable change', registry => withColumn(registry, 5, { searchable: false }), SchemaOperationKind.ColumnSearchable, SchemaOperationClass.Safe, /DROP INDEX "items"\."idx_[a-z2-7]+";/],
			['enum value added', registry => registry.enums[0] = mood(['calm', 'angry', 'happy']), SchemaOperationKind.ColumnEnumValues, SchemaOperationClass.Safe, undefined],
			['enum -> text', registry => withColumn(registry, 3, { kind: TableColumnKind.Text, enum: null }), SchemaOperationKind.ColumnKind, SchemaOperationClass.Safe, undefined],
			// Conditional
			['Column Add (not_null true)', registry => registry.tables[1] = table(ITEM, 'item', [column(9, 'name', TableColumnKind.Text), column(22, 'weight', TableColumnKind.Int, { not_null: true })], LogicalNamespace.Items, 1), SchemaOperationKind.ColumnAdd, SchemaOperationClass.Conditional, /ADD COLUMN "weight" BIGINT NOT NULL;/],
			['not_null false -> true', registry => withColumn(registry, 2, { not_null: true }), SchemaOperationKind.ColumnNotNull, SchemaOperationClass.Conditional, /ALTER COLUMN "note" SET NOT NULL;/],
			['unique false -> true', registry => withColumn(registry, 2, { unique: true }), SchemaOperationKind.ColumnUnique, SchemaOperationClass.Conditional, /ADD CONSTRAINT "uq_[a-z2-7]+" UNIQUE \("note"\);/],
			['text -> enum', registry => withColumn(registry, 2, { kind: TableColumnKind.Enum, enum: MOOD }), SchemaOperationKind.ColumnKind, SchemaOperationClass.Conditional, /WHERE "note" IS NOT NULL AND NOT \("note" = ANY \(ARRAY\['angry', 'calm'\]::TEXT\[\]\)\);/],
			['int -> double', registry => withColumn(registry, 1, { kind: TableColumnKind.Double }), SchemaOperationKind.ColumnKind, SchemaOperationClass.Conditional, /WHERE "hp" > 9007199254740992 OR "hp" < -9007199254740992;[\s\S]*ALTER TABLE "items"\."player" ALTER COLUMN "hp" TYPE DOUBLE PRECISION;/],
			// Destructive
			['Table Remove', registry => registry.tables.splice(1, 1), SchemaOperationKind.TableRemove, SchemaOperationClass.Destructive, /DROP TABLE "items"\."item";/],
			['Column Remove', registry => registry.tables[1] = table(ITEM, 'item', [], LogicalNamespace.Items, 1), SchemaOperationKind.ColumnRemove, SchemaOperationClass.Destructive, /ALTER TABLE "items"\."item" DROP COLUMN "name";/],
			// Rejected
			['int -> text', registry => withColumn(registry, 1, { kind: TableColumnKind.Text }), SchemaOperationKind.ColumnKind, SchemaOperationClass.Rejected, undefined],
			['double <- text is rejected too (text -> double)', registry => withColumn(registry, 2, { kind: TableColumnKind.Double }), SchemaOperationKind.ColumnKind, SchemaOperationClass.Rejected, undefined],
			['element_kind change', registry => withColumn(registry, 4, { element_kind: TableColumnKind.Int, enum: null }), SchemaOperationKind.ColumnKind, SchemaOperationClass.Rejected, undefined],
		];
		for (const [name, change, op, classification, sql] of cases) {
			const { before, after, plan, operation } = one(change);
			assert.deepStrictEqual([operation.op, operation.classification], [op, classification], name);
			if (classification === SchemaOperationClass.Rejected) {
				assert.throws(() => generateSchemaMigrationSql(before, after, decideAll(plan)), SchemaReleaseError, name);
				continue;
			}
			const generated = generateSchemaMigrationSql(before, after, decideAll(plan));
			if (sql) {
				assert.match(generated, sql, name);
			} else {
				assert.ok(!/ALTER|CREATE|DROP/.test(generated.replace(/^--.*$/gm, '')) || /DO \$pae_check\$/.test(generated), `${name}: DDL only where the physical type changes\n${generated}`);
			}
		}
	});

	test('Conditional enum checks: value removal verifies every array element before any change; the report has names and counts, not values', () => {
		const { before, after, plan } = diff(registry => { registry.enums[0] = mood(['calm']); });
		assert.deepStrictEqual(plan.operations.map(operation => [operation.op, operation.classification, operation.target]), [
			[SchemaOperationKind.ColumnEnumValues, SchemaOperationClass.Conditional, 'items.player.mood'],
			[SchemaOperationKind.ColumnEnumValues, SchemaOperationClass.Conditional, 'items.player.tags'],
		]);
		const sql = generateSchemaMigrationSql(before, after, decideAll(plan));
		assert.ok(sql.includes(`WHERE "mood" IS NOT NULL AND NOT ("mood" = ANY (ARRAY['calm']::TEXT[]));`), sql);
		assert.ok(sql.includes(`WHERE EXISTS (SELECT 1 FROM unnest("tags") AS element(value) WHERE element.value IS NOT NULL AND NOT (element.value = ANY (ARRAY['calm']::TEXT[])));`), sql);
		assert.ok(sql.includes(`RAISE EXCEPTION 'Schema Migration: %.% has % row(s) %', 'items.player', 'mood', violations, 'with a value outside the enum value set';`), sql);
		assert.ok(!/ALTER|DROP|CREATE/.test(sql.replace(/^--.*$/gm, '')), 'TEXT / TEXT[] stay: only verification');
	});

	test('cycle rename (A <-> B for tables and columns) goes through temporary names', () => {
		const { before, after, plan } = diff(registry => {
			registry.tables[0] = table(PLAYER, 'item', baseColumns.map(entry => entry.uuid === col(2) ? { ...entry, name: 'title' } : entry.uuid === col(5) ? { ...entry, name: 'note' } : entry));
			registry.tables[1] = table(ITEM, 'player', [column(9, 'name', TableColumnKind.Text)], LogicalNamespace.Items, 1);
		});
		assert.ok(assessSchemaMigrationPlan(plan).safeOnly);
		const sql = generateSchemaMigrationSql(before, after, plan);
		const tmp = (uuid: string) => `"pae_tmp_${uuid.replace(/-/g, '')}"`;
		const expected = [
			`ALTER TABLE "items"."player" RENAME TO ${tmp(PLAYER)};`,
			`ALTER TABLE "items"."item" RENAME TO ${tmp(ITEM)};`,
			`ALTER TABLE "items".${tmp(PLAYER)} RENAME TO "item";`,
			`ALTER TABLE "items".${tmp(ITEM)} RENAME TO "player";`,
			`ALTER TABLE "items"."item" RENAME COLUMN "note" TO ${tmp(col(2))};`,
			`ALTER TABLE "items"."item" RENAME COLUMN "title" TO ${tmp(col(5))};`,
			`ALTER TABLE "items"."item" RENAME COLUMN ${tmp(col(2))} TO "title";`,
			`ALTER TABLE "items"."item" RENAME COLUMN ${tmp(col(5))} TO "note";`,
		];
		let at = 0;
		for (const statement of expected) {
			const found = sql.indexOf(statement, at);
			assert.ok(found >= at, `${statement} in order\n${sql}`);
			at = found;
		}
		// A plain rename into a free name stays direct.
		const direct = diff(registry => { registry.tables[1] = table(ITEM, 'goods', [column(9, 'name', TableColumnKind.Text)], LogicalNamespace.Items, 1); });
		assert.ok(!generateSchemaMigrationSql(direct.before, direct.after, direct.plan).includes('pae_tmp_'));
	});

	test('column order change produces no operation and no DDL; Migration SQL is deterministic', () => {
		const reordered = diff(registry => { registry.tables[0] = table(PLAYER, 'player', baseColumns.map((entry, index) => ({ ...entry, index: baseColumns.length - index }))); });
		assert.notStrictEqual(reordered.plan.snapshot_sha256, getSchemaSnapshotSha256(reordered.before), 'the Projection order is part of the Snapshot');
		assert.deepStrictEqual(reordered.plan.operations, []);
		assert.ok(!/ALTER|CREATE|DROP/.test(generateSchemaMigrationSql(reordered.before, reordered.after, reordered.plan).replace(/^--.*$/gm, '')));

		const change = (registry: ReturnType<typeof baseRegistry>) => { withColumn(registry, 1, { kind: TableColumnKind.Double, name: 'health' }); registry.tables.splice(1, 1); };
		const first = diff(change);
		const second = diff(change);
		assert.strictEqual(generateSchemaMigrationSql(first.before, first.after, decideAll(first.plan)), generateSchemaMigrationSql(second.before, second.after, decideAll(second.plan)));
		const sql = generateSchemaMigrationSql(first.before, first.after, decideAll(first.plan));
		// Verification (released name) -> drop -> rename -> type change (current name).
		const order = ['DO $pae_check$', 'DROP TABLE "items"."item";', 'RENAME COLUMN "hp" TO "health";', 'ALTER COLUMN "health" TYPE DOUBLE PRECISION;'].map(fragment => sql.indexOf(fragment));
		assert.ok(order.every((position, index) => position >= 0 && (index === 0 || position > order[index - 1])), sql);
		assert.ok(sql.includes(`FROM "items"."player" WHERE "hp" > 9007199254740992`), 'the check reads the released name before the rename');
	});

	test('a Table Add selected for the Seed is warned (Seed is not applied on update); added tables match the initial DDL', () => {
		const QUEST = '00000000-0000-4000-8000-0000000005a4';
		const quest = table(QUEST, 'quest', [column(30, 'goal', TableColumnKind.Text, { not_null: true, unique: true, searchable: true })], LogicalNamespace.Logs, 2);
		const { before, after, plan } = diff(registry => registry.tables.push(quest), [QUEST]);
		assert.deepStrictEqual(plan.warnings.map(warning => [warning.kind, warning.target]), [[SchemaPlanWarningKind.SeedNotAppliedOnUpdate, 'logs.quest']]);
		const sql = generateSchemaMigrationSql(before, after, plan);
		const initial = generatePostgresqlDdl(projectPostgresqlSchema([quest]));
		assert.ok(sql.includes(initial.replace('CREATE SCHEMA IF NOT EXISTS "logs";\n\n', '').trim()), `${sql}\n---\n${initial}`);
	});

	test('prepareSchemaRelease: baseline, current, Safe-only, Build mode refuses Conditional / Destructive and Rejected', () => {
		const { tables, enums } = baseRegistry();
		const snapshot = createSchemaSnapshot(tables, enums);
		const identity = { uuid: RELEASE, createdAt: NOW };
		const baseline = prepareSchemaRelease(undefined, snapshot, { mode: SchemaReleaseRecordMode.Build }, identity);
		assert.deepStrictEqual([baseline.status, baseline.release.seq, baseline.release.plan, baseline.release.migration_sql], ['recorded', 1, undefined, '']);
		assert.strictEqual(baseline.release.migration_sha256, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
		assert.strictEqual(prepareSchemaRelease(baseline.release, snapshot, { mode: SchemaReleaseRecordMode.Build }, identity).status, 'current');

		const conditional = baseRegistry();
		withColumn(conditional, 2, { not_null: true });
		const next = createSchemaSnapshot(conditional.tables, conditional.enums);
		const buildRefused = thrownBy(() => prepareSchemaRelease(baseline.release, next, { mode: SchemaReleaseRecordMode.Build }, identity));
		assert.ok(buildRefused instanceof SchemaReleaseError, `expected a SchemaReleaseError, got ${String(buildRefused)}`);
		assert.match(buildRefused.message, /Decisions before Build/);
		assert.match(buildRefused.message, /column\.not_null items\.player\.note needs 'accept'/);
		const decided = prepareSchemaRelease(baseline.release, next, { mode: SchemaReleaseRecordMode.Decided, decisions: { [`column.not_null:${PLAYER}:${col(2)}`]: { decision: SchemaDecision.Accept } } }, identity);
		assert.deepStrictEqual([decided.status, decided.release.seq, decided.plan?.operations[0].decision], ['recorded', 2, SchemaDecision.Accept]);

		const rejected = baseRegistry();
		withColumn(rejected, 1, { kind: TableColumnKind.Text });
		for (const mode of [SchemaReleaseRecordMode.Build, SchemaReleaseRecordMode.Decided]) {
			assert.throws(() => prepareSchemaRelease(baseline.release, createSchemaSnapshot(rejected.tables, rejected.enums), { mode }, identity), /Rejected operations/);
		}
	});

	test('Schema Release Validate: stage order, baseline / Safe-only pass (recorded by the Build command), Conditional without Decision rejects', () => {
		assert.deepStrictEqual(buildValidationStages.slice(2, 5), [BuildValidationStage.PhysicalSchema, BuildValidationStage.SchemaRelease, BuildValidationStage.Relation]);
		const { tables, enums } = baseRegistry();
		const latest = released(createSchemaSnapshot(tables, enums));
		const authoring = (registry: ReturnType<typeof baseRegistry>, latestSchemaRelease = latest as IBuildAuthoringData['latestSchemaRelease']): IBuildAuthoringData => ({
			tables: registry.tables, enums: registry.enums, relations: [], functions: [], bindings: [], dependencies: [], renderers: [], rendererBindings: [], assets: [], rawData: [],
			workingDirectoryPaths: [], executorCatalog: createFunctionPrimitiveExecutorCatalog(), latestSchemaRelease,
		});
		const configuration = { build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT, runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE, seed_data: { include: false, raw_data: { tables: [], exclude_rows: [] } }, include: { assets: [], functions: [], scripts: [], config: [] }, output_path: 'build/out' };
		validateBuild(authoring(baseRegistry(), undefined), configuration);
		validateBuild(authoring(baseRegistry()), configuration);
		const safe = baseRegistry();
		withColumn(safe, 2, { name: 'memo' });
		validateBuild(authoring(safe), configuration);
		const conditional = baseRegistry();
		withColumn(conditional, 2, { not_null: true });
		const validateRefused = thrownBy(() => validateBuild(authoring(conditional), configuration));
		assert.ok(validateRefused instanceof BuildValidationError, `expected a BuildValidationError, got ${String(validateRefused)}`);
		assert.strictEqual(validateRefused.stage, BuildValidationStage.SchemaRelease);
		assert.match(validateRefused.message, /conditional: column\.not_null items\.player\.note/);
		assert.throws(() => validateSchemaRelease(conditional.tables, conditional.enums, latest), SchemaReleaseError);
		// Once the decided release is recorded, the Registry equals it.
		validateBuild(authoring(conditional, released(createSchemaSnapshot(conditional.tables, conditional.enums), 2)), configuration);
	});

	test('recordBuildSchemaRelease writes the Plan to the Build Log and rethrows a refused record', async () => {
		const logs: string[] = [];
		const log = (text: string, severity: string) => logs.push(`${severity}: ${text}`);
		const configuration = { build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT, seed_data: { include: true, raw_data: { tables: [ITEM] } } };
		const { before, plan } = diff(registry => withColumn(registry, 2, { name: 'memo' }));
		const result = { status: 'recorded' as const, plan, release: { seq: 2, uuid: RELEASE, created_at: NOW, snapshot: before, snapshot_sha256: plan.snapshot_sha256, plan, migration_sql: '', migration_sha256: 'm' } };
		const requests: unknown[] = [];
		await recordBuildSchemaRelease({ recordSchemaRelease: async request => { requests.push(request); return result; } }, configuration, log);
		assert.deepStrictEqual(requests, [{ mode: SchemaReleaseRecordMode.Build, seededTables: [ITEM] }]);
		assert.deepStrictEqual(logs, [`info: Schema Release 2 recorded (from release 1): snapshot ${plan.snapshot_sha256}, migration m.`, 'info:   safe: column.rename items.player.memo ("note" -> "memo")']);

		logs.length = 0;
		await assert.rejects(recordBuildSchemaRelease({ recordSchemaRelease: async () => { throw new SchemaReleaseError('refused'); } }, configuration, log), SchemaReleaseError);
		assert.deepStrictEqual(logs, ['error: Primitive App Editor Schema Release: refused']);
		assert.strictEqual(await recordBuildSchemaRelease({ recordSchemaRelease: async () => { throw new Error('not called'); } }, { ...configuration, build_target: 'Other' }, log), undefined);
	});
});
