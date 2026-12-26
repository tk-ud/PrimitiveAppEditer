/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - App Editor Registry Service mutation pipeline (registry.service)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (5. Registry DDL, 6. Registry Service, 8. Array, 8. Unique)
 *--------------------------------------------------------------------------------------------*/

import { generateUuid as generateRandomUuid } from '../../../../base/common/uuid.js';
import { assertBoundaryFlow, BoundaryNode } from './authority.js';
import { createSchemaSnapshot, insertSchemaRelease, ISchemaReleaseRecordRequest, ISchemaReleaseRecordResult, prepareSchemaRelease, readLatestSchemaRelease, SchemaReleaseError } from './schemaRelease.js';
import { PostgresqlProjectionError } from './postgresqlProjection.js';
import { applyAssetChange, AssetRegistryError, getAssetRegistryUpsert, IAsset, IAssetChange, IAssetRegistrationPlan, normalizeAssetUuid, planAssetRegistration, readAssetRegistry } from './assetRegistry.js';
import {
	createEnumRegistryEntry,
	EnumRegistryError,
	EnumRegistryIndex,
	getEnumRegistryDelete,
	getEnumRegistryInsert,
	getEnumRegistryUpdate,
	IEnumRegistryEntry,
	IEnumRegistryEntryInput,
	isEnumValue,
	readEnumRegistry,
	validateTableEnumReferences,
} from './enumRegistry.js';
import {
	assertProjectSqliteAccess,
	IProjectSqliteDatabase,
	IProjectSqliteStatements,
	ProjectSqliteAccessor,
	ProjectSqliteValue,
	quoteIdentifier,
} from './projectSqlite.js';
import { diffRegistryIdentities, nextRegistryName, RegistryIdentityChangeKind } from './registryIdentity.js';
import {
	createFunctionRegistryEntry,
	encodeFunctionRegistryRow,
	FunctionRegistryError,
	getFunctionRegistryInsert,
	getFunctionRegistryUpdate,
	IFunctionExecutorCatalog,
	IFunctionRegistryEntry,
	readFunctionRegistry,
	validateFunctionRegistry,
} from './functionRegistry.js';
import { FunctionDeclarationRejectReason, IFunctionDeclaration, IFunctionDeclarationDiagnostic, IFunctionDeclarationRegistration } from './functionProgramScan.js';
import {
	createRendererRegistryEntry,
	getRendererRegistryDelete,
	getRendererRegistryInsert,
	getRendererRegistryUpdate,
	IRendererRegistryEntry,
	IRendererRegistryEntryInput,
	readRendererBindings,
	readRendererRegistry,
	RendererRegistryError,
	validateRendererRegistry,
} from './rendererRegistry.js';
import {
	cleanupRelationRegistryForDroppedTable,
	createRelationRegistryEntry,
	getRelationRegistryDelete,
	getRelationRegistryInsert,
	getRelationRegistryUpdate,
	IRelationRegistryEntry,
	IRelationRegistryEntryInput,
	RELATION_DEFAULT_NAME_PREFIX,
	readRelationRegistry,
	RelationRegistryError,
	validateRelationReferences,
} from './relationRegistry.js';
import {
	expandRegistryPhysicalSchema,
	generateRegistryColumnDefinition,
	generateRegistryCreateTable,
	generateRegistryUniqueIndex,
	IRegistryPhysicalSchema,
	IRegistryPhysicalTable,
	projectRegistryPhysicalTable,
	resolveRegistryPhysicalTable,
	resolveRegistryUniqueIndexName,
	ROW_IDENTITY_COLUMN,
	RegistryServiceError,
} from './registryPhysicalExpansion.js';
import {
	compareTableRegistryOrder,
	createTableRegistryEntry,
	getTableRegistryDelete,
	getTableRegistryInsert,
	getTableRegistryUpdate,
	isEnumRegistryColumn,
	isTableColumnValue,
	ITableRegistryColumn,
	ITableRegistryEntry,
	ITableRegistryEntryInput,
	readTableRegistry,
	TableColumnElementKind,
	TableColumnKind,
	TableColumnValueType,
	TableRegistryError,
} from './tableRegistry.js';

export { getRegistryPhysicalColumnType, resolveRegistryPhysicalTable, resolveRegistryUniqueIndexName, ROW_IDENTITY_COLUMN, RegistryServiceError } from './registryPhysicalExpansion.js';

/**
 * App Editor Registry Service = the Mutation Executor of the Registry (Authority). Every Registry
 * mutation runs one pipeline in one SQLite transaction:
 *
 * ```text
 * BEGIN -> UUID Complete -> OLD / NEW Diff -> Registry Validate -> Registry Mutation
 *       -> DDL Generate / DDL Migration -> Physical Schema Validate -> COMMIT
 * Failure -> ROLLBACK
 * ```
 *
 * The SQLite Physical Schema is a Registry Projection: it is generated from the Registry, compared
 * against it, and never reverse-generated into it. No DB trigger is generated or tolerated.
 *
 * Physical naming (4. Logical Namespace: the Registry Service resolves physical table names): a table is
 * `<schema>__<name>` and a column is its `name`, so a Registry rename is a physical rename while
 * Registry pairing stays by UUID (7. Rename). Every physical table carries the Raw Data row identity
 * column `uuid`. Naming, Kind Dispatch and CREATE TABLE DDL are the Physical Table Expansion
 * (registryPhysicalExpansion.ts); `expand` projects the whole Registry onto project.sqlite.
 */

// #region Errors

/**
 * Identities of the existing data that rejected a migration, attached to the error next to its unchanged wording
 * (Editor UI 6 Registry Save Rejection Target): the display names are resolved from these UUIDs, never from the text.
 * `value` is the semantic value (the stored one when it is not a value of its own kind).
 */
export type RegistryMigrationRejection =
	| {
		readonly kind: 'value';
		readonly table_uuid: string;
		readonly row_uuid: string;
		readonly column_uuid: string;
		readonly value: unknown;
		/** The column the value is stored as; `undefined` for a column added by the mutation. */
		readonly from: ITableRegistryColumn | undefined;
		/** The column whose kind / not_null / enum the value does not satisfy. */
		readonly to: ITableRegistryColumn;
	}
	| {
		/** A duplicate of a unique column: the rejection identifies no row. */
		readonly kind: 'unique';
		readonly table_uuid: string;
		readonly column_uuid: string;
		readonly value: unknown;
		readonly count: number;
	};

/** `Invalid existing data -> migration reject`. */
export class RegistryMigrationRejectedError extends RegistryServiceError {
	constructor(message: string, readonly rejection?: RegistryMigrationRejection) {
		super(`migration rejected: ${message}`);
		this.name = 'RegistryMigrationRejectedError';
	}
}

// #endregion

// #region Mutation

export const enum RegistryMutationKind {
	Insert = 'insert',
	Update = 'update',
	Delete = 'delete',
}

/** A `table_registry` mutation. `Update` carries the complete NEW entry, paired with OLD by UUID. */
export type TableRegistryMutation =
	| { readonly kind: RegistryMutationKind.Insert; readonly entry: ITableRegistryEntryInput }
	| { readonly kind: RegistryMutationKind.Update; readonly entry: ITableRegistryEntryInput & { readonly uuid: string } }
	| { readonly kind: RegistryMutationKind.Delete; readonly uuid: string };

// #endregion

// #region Physical naming

function createTableSql(physicalTable: string, entry: ITableRegistryEntry): string {
	return generateRegistryCreateTable(projectRegistryPhysicalTable(entry), physicalTable);
}

// #endregion

// #region Physical value (Type migration)

/** Physical (SQLite) value of a semantic value of `kind`: `bool` as 0 / 1, `json` and `array` (the validated List) as JSON text. */
export function encodeRegistryPhysicalValue(kind: TableColumnKind, value: unknown): ProjectSqliteValue {
	if (value === null || value === undefined) {
		return null;
	}
	switch (kind) {
		case TableColumnKind.Bool: return value ? 1 : 0;
		case TableColumnKind.Json:
		case TableColumnKind.Array: return JSON.stringify(value);
		default: return value as string | number;
	}
}

/** Result of a value that is not migratable (`Invalid existing data -> migration reject`). */
export const invalidRegistryPhysicalValue: unique symbol = Symbol('invalidRegistryPhysicalValue');

/**
 * Semantic value of a stored physical value of `kind`, or `invalidRegistryPhysicalValue` when it is not one.
 * An `array` value must be a JSON List whose every element is a value of `elementKind` (8. Array).
 */
export function decodeRegistryPhysicalValue(kind: TableColumnKind, value: ProjectSqliteValue, elementKind: TableColumnElementKind | null = null): unknown {
	if (value === null) {
		return null;
	}
	let decoded: unknown = value;
	if (kind === TableColumnKind.Bool) {
		decoded = value === 1 ? true : value === 0 ? false : invalidRegistryPhysicalValue;
	} else if (kind === TableColumnKind.Json || kind === TableColumnKind.Array) {
		try {
			decoded = typeof value === 'string' ? JSON.parse(value) : invalidRegistryPhysicalValue;
		} catch {
			decoded = invalidRegistryPhysicalValue;
		}
	}
	return decoded !== invalidRegistryPhysicalValue && isTableColumnValue({ kind, element_kind: elementKind, not_null: false }, decoded) ? decoded : invalidRegistryPhysicalValue;
}

/** Whether a present value of an enum-referencing column (`enum`, or an array of `enum`) is in the referenced entry. */
function isEnumRegistryValue(column: TableColumnValueType, entry: Pick<IEnumRegistryEntry, 'values'>, value: unknown): boolean {
	if (column.kind === TableColumnKind.Array) {
		return Array.isArray(value) && value.every(element => isEnumValue(entry, element));
	}
	return isEnumValue(entry, value);
}

/**
 * Type / Constraint migration of one stored value from column `from` to column `to`. The stored
 * value must be a value of `from`; it is kept when it is a value of `to`, a number becomes text
 * for a `text` / `enum` target (for an `array` target: each number element for a `text` / `enum`
 * element kind), and anything else (or `NULL` for a `not_null` target) rejects the migration. For an
 * enum-referencing target (`enum`, array of `enum`) the `enum_registry` entry `to` references is
 * required and a present value (every element) must be one of its values (11. Input Validation).
 */
export function migrateRegistryPhysicalValue(
	from: TableColumnValueType | undefined,
	to: TableColumnValueType & Pick<ITableRegistryColumn, 'not_null'>,
	value: ProjectSqliteValue,
	toEnum?: Pick<IEnumRegistryEntry, 'values'>,
): ProjectSqliteValue | typeof invalidRegistryPhysicalValue {
	if (isEnumRegistryColumn(to) && !toEnum) {
		throw new RegistryServiceError(`migration to ${to.kind === TableColumnKind.Enum ? `kind 'enum'` : `an array of enum`} requires the referenced enum_registry entry`);
	}
	const decoded = from ? decodeRegistryPhysicalValue(from.kind, value, from.element_kind ?? null) : value;
	if (decoded === invalidRegistryPhysicalValue) {
		return invalidRegistryPhysicalValue;
	}
	const toText = (kind: TableColumnKind | null | undefined, item: unknown) => typeof item === 'number' && (kind === TableColumnKind.Text || kind === TableColumnKind.Enum) ? String(item) : item;
	const migrated = to.kind === TableColumnKind.Array && Array.isArray(decoded) ? decoded.map(element => toText(to.element_kind, element)) : toText(to.kind, decoded);
	if (!isTableColumnValue(to, migrated)) {
		return invalidRegistryPhysicalValue;
	}
	if (isEnumRegistryColumn(to) && migrated !== null && migrated !== undefined && !isEnumRegistryValue(to, toEnum!, migrated)) {
		return invalidRegistryPhysicalValue;
	}
	return encodeRegistryPhysicalValue(to.kind, migrated);
}

/** The semantic value of a stored value for display; the stored value itself when it is not a value of `column`. */
function rejectedValue(column: ITableRegistryColumn | undefined, value: ProjectSqliteValue): unknown {
	const decoded = column ? decodeRegistryPhysicalValue(column.kind, value, column.element_kind) : value;
	return decoded === invalidRegistryPhysicalValue ? value : decoded;
}

function rejectMigratedValue(table: ITableRegistryEntry, row: ProjectSqliteValue, value: ProjectSqliteValue, from: ITableRegistryColumn | undefined, to: ITableRegistryColumn): never {
	const kindText = (c: ITableRegistryColumn) => c.kind === TableColumnKind.Array ? `array<${c.element_kind}>` : c.kind;
	const source = from ? `${kindText(from)}${from.not_null ? ' not_null' : ''}` : 'added';
	const target = isEnumRegistryColumn(to) ? `kind '${kindText(to)}' (enum_registry '${to.enum}')` : `kind '${kindText(to)}'`;
	throw new RegistryMigrationRejectedError(`table '${resolveRegistryPhysicalTable(table)}' row '${String(row)}' column '${to.name}': ${JSON.stringify(value)} (${source}) is not a value of ${target}${to.not_null ? ' not_null' : ''}`,
		Object.freeze({ kind: 'value', table_uuid: table.uuid, row_uuid: String(row), column_uuid: to.uuid, value: rejectedValue(from, value), from, to }));
}

/**
 * `Invalid existing data -> migration reject` for a change that keeps the physical column but
 * changes the values it accepts: every stored value of `column` of `table` must be a value
 * of the NEW column (for `enum`, one of the values of the referenced `enum_registry` entry).
 */
export async function validateRegistryColumnValues(statements: IProjectSqliteStatements, table: ITableRegistryEntry, column: ITableRegistryColumn, enums: EnumRegistryIndex): Promise<void> {
	const toEnum = isEnumRegistryColumn(column) ? enums.resolveColumn(column) : undefined;
	const rows = await statements.all(`SELECT ${quoteIdentifier(ROW_IDENTITY_COLUMN)}, ${quoteIdentifier(column.name)} FROM ${quoteIdentifier(resolveRegistryPhysicalTable(table))}`);
	for (const row of rows) {
		const value = row[column.name] ?? null;
		if (migrateRegistryPhysicalValue(column, column, value, toEnum) === invalidRegistryPhysicalValue) {
			rejectMigratedValue(table, row[ROW_IDENTITY_COLUMN], value, column, column);
		}
	}
}

// #endregion

// #region OLD / NEW Diff

export const enum TableRegistryChangeKind {
	Create = 'create',
	Alter = 'alter',
	Drop = 'drop',
}

export const enum ColumnRegistryChangeKind {
	Add = 'add',
	Rename = 'rename',
	Delete = 'delete',
	KindChange = 'kindChange',
	NotNullChange = 'notNullChange',
	/** `unique` changed: Unique Index migration (8. Unique, 6. Column UNIQUE CHANGE). */
	UniqueChange = 'uniqueChange',
	/** label / index / writable / searchable / enum only: Registry mutation without DDL. */
	Metadata = 'metadata',
}

export interface IColumnRegistryChange {
	readonly uuid: string;
	readonly changes: readonly ColumnRegistryChangeKind[];
	readonly before?: ITableRegistryColumn;
	readonly after?: ITableRegistryColumn;
}

export type TableRegistryDiff =
	| { readonly kind: TableRegistryChangeKind.Create; readonly after: ITableRegistryEntry }
	| { readonly kind: TableRegistryChangeKind.Alter; readonly before: ITableRegistryEntry; readonly after: ITableRegistryEntry; readonly columns: readonly IColumnRegistryChange[] }
	| { readonly kind: TableRegistryChangeKind.Drop; readonly before: ITableRegistryEntry };

function sameColumnMetadata(a: ITableRegistryColumn, b: ITableRegistryColumn): boolean {
	return a.index === b.index && (a.label ?? '') === (b.label ?? '') && a.writable === b.writable && a.searchable === b.searchable && a.enum === b.enum;
}

/** OLD / NEW diff of one `table_registry` entry; entries and columns are paired by UUID only. */
export function diffTableRegistryEntry(before: ITableRegistryEntry | undefined, after: ITableRegistryEntry | undefined): TableRegistryDiff {
	if (!before && !after) {
		throw new RegistryServiceError('diff requires an OLD or a NEW entry');
	}
	if (!before) {
		return Object.freeze({ kind: TableRegistryChangeKind.Create, after: after! });
	}
	if (!after) {
		return Object.freeze({ kind: TableRegistryChangeKind.Drop, before });
	}
	if (before.uuid !== after.uuid) {
		throw new RegistryServiceError(`diff pairs entries by uuid: '${before.uuid}' != '${after.uuid}'`);
	}
	const beforeColumns = new Map(before.columns.map(column => [column.uuid, column]));
	const afterColumns = new Map(after.columns.map(column => [column.uuid, column]));
	const columns: IColumnRegistryChange[] = [];
	for (const change of diffRegistryIdentities(before.columns, after.columns)) {
		const old = beforeColumns.get(change.uuid);
		const next = afterColumns.get(change.uuid);
		if (change.kind === RegistryIdentityChangeKind.Add) {
			columns.push(Object.freeze({ uuid: change.uuid, changes: Object.freeze([ColumnRegistryChangeKind.Add]), after: next }));
			continue;
		}
		if (change.kind === RegistryIdentityChangeKind.Delete) {
			columns.push(Object.freeze({ uuid: change.uuid, changes: Object.freeze([ColumnRegistryChangeKind.Delete]), before: old }));
			continue;
		}
		const changes: ColumnRegistryChangeKind[] = [];
		if (old!.name !== next!.name) {
			changes.push(ColumnRegistryChangeKind.Rename);
		}
		// An array column whose element_kind changes is a Type migration as well (8. Array).
		if (old!.kind !== next!.kind || old!.element_kind !== next!.element_kind) {
			changes.push(ColumnRegistryChangeKind.KindChange);
		}
		if (old!.not_null !== next!.not_null) {
			changes.push(ColumnRegistryChangeKind.NotNullChange);
		}
		if (old!.unique !== next!.unique) {
			changes.push(ColumnRegistryChangeKind.UniqueChange);
		}
		if (!sameColumnMetadata(old!, next!)) {
			changes.push(ColumnRegistryChangeKind.Metadata);
		}
		if (changes.length) {
			columns.push(Object.freeze({ uuid: change.uuid, changes: Object.freeze(changes), before: old, after: next }));
		}
	}
	return Object.freeze({ kind: TableRegistryChangeKind.Alter, before, after, columns: Object.freeze(columns) });
}

// #endregion

// #region DDL Generate

export const enum RegistryDdlStepKind {
	Statement = 'statement',
	/** Type / Constraint migration: rebuild the table with the NEW definition and migrate every row. */
	Rebuild = 'rebuild',
	/**
	 * Unique Index migration (8. Unique): existing Raw Data with a duplicated non-null value rejects the
	 * migration, otherwise the UNIQUE INDEX is created.
	 */
	UniqueIndex = 'uniqueIndex',
}

export interface IRegistryRebuildColumn {
	readonly name: string;
	/** OLD column whose stored value is migrated; `undefined` for a column added by this mutation. */
	readonly from: ITableRegistryColumn | undefined;
	readonly to: ITableRegistryColumn;
}

export type RegistryDdlStep =
	| { readonly kind: RegistryDdlStepKind.Statement; readonly sql: string }
	| { readonly kind: RegistryDdlStepKind.Rebuild; readonly physicalTable: string; readonly createSql: string; readonly columns: readonly IRegistryRebuildColumn[] }
	| { readonly kind: RegistryDdlStepKind.UniqueIndex; readonly physicalTable: string; readonly column: string; readonly sql: string };

function statement(sql: string): RegistryDdlStep {
	return Object.freeze({ kind: RegistryDdlStepKind.Statement, sql });
}

function uniqueIndex(physicalTable: string, table: ITableRegistryEntry, column: ITableRegistryColumn): RegistryDdlStep {
	return Object.freeze({ kind: RegistryDdlStepKind.UniqueIndex, physicalTable, column: column.name, sql: generateRegistryUniqueIndex(physicalTable, table, column) });
}

function uniqueIndexes(physicalTable: string, table: ITableRegistryEntry): RegistryDdlStep[] {
	return [...table.columns].sort(compareTableRegistryOrder).filter(column => column.unique).map(column => uniqueIndex(physicalTable, table, column));
}

/** Temporary names cannot collide with Registry names: those never contain `__`. */
const temporarySuffix = '__pae_migration';

/**
 * DDL Generate: the DDL migration that projects `diff` onto the Physical Schema.
 *
 * ```text
 * Table  INSERT -> CREATE TABLE | UPDATE -> ALTER / Migration | DELETE -> DROP TABLE
 * Column ADD -> ADD COLUMN | RENAME -> RENAME COLUMN | DELETE -> DROP COLUMN
 *        KIND CHANGE -> Type migration | NOT NULL CHANGE -> Constraint migration
 *        UNIQUE CHANGE -> Unique Index migration (CREATE UNIQUE INDEX / DROP INDEX)
 * ```
 *
 * A NOT NULL column added to a table goes through the Constraint migration so existing rows are
 * checked. The UNIQUE INDEX of a column that is deleted or stops being unique is dropped first (SQLite
 * cannot drop an indexed column); a rebuild drops the old table with its indexes, so every unique
 * column's index is created again after it. Only DDL is generated: never a trigger, never a physical
 * foreign key.
 */
export function generateRegistryDdl(diff: TableRegistryDiff): readonly RegistryDdlStep[] {
	assertBoundaryFlow(BoundaryNode.AppEditorRegistryService, BoundaryNode.SQLiteDdl);
	switch (diff.kind) {
		case TableRegistryChangeKind.Create: {
			const table = resolveRegistryPhysicalTable(diff.after);
			return Object.freeze([statement(createTableSql(table, diff.after)), ...uniqueIndexes(table, diff.after)]);
		}
		case TableRegistryChangeKind.Drop:
			return Object.freeze([statement(`DROP TABLE ${quoteIdentifier(resolveRegistryPhysicalTable(diff.before))}`)]);
	}

	const steps: RegistryDdlStep[] = [];
	const oldTable = resolveRegistryPhysicalTable(diff.before);
	const table = resolveRegistryPhysicalTable(diff.after);
	if (oldTable !== table) {
		steps.push(statement(`ALTER TABLE ${quoteIdentifier(oldTable)} RENAME TO ${quoteIdentifier(table)}`));
	}
	const quotedTable = quoteIdentifier(table);
	const has = (change: IColumnRegistryChange, kind: ColumnRegistryChangeKind) => change.changes.includes(kind);

	for (const change of diff.columns.filter(change => (has(change, ColumnRegistryChangeKind.Delete) && change.before!.unique) || (has(change, ColumnRegistryChangeKind.UniqueChange) && !change.after!.unique))) {
		steps.push(statement(`DROP INDEX ${quoteIdentifier(resolveRegistryUniqueIndexName(diff.before, change.before!))}`));
	}
	for (const change of diff.columns.filter(change => has(change, ColumnRegistryChangeKind.Delete))) {
		steps.push(statement(`ALTER TABLE ${quotedTable} DROP COLUMN ${quoteIdentifier(change.before!.name)}`));
	}
	// Two phases so swapped / chained names (a -> b, b -> a) never collide.
	const renamed = diff.columns.filter(change => has(change, ColumnRegistryChangeKind.Rename));
	for (const change of renamed) {
		steps.push(statement(`ALTER TABLE ${quotedTable} RENAME COLUMN ${quoteIdentifier(change.before!.name)} TO ${quoteIdentifier(change.before!.name + temporarySuffix)}`));
	}
	for (const change of renamed) {
		steps.push(statement(`ALTER TABLE ${quotedTable} RENAME COLUMN ${quoteIdentifier(change.before!.name + temporarySuffix)} TO ${quoteIdentifier(change.after!.name)}`));
	}
	const added = diff.columns.filter(change => has(change, ColumnRegistryChangeKind.Add));
	for (const change of added) {
		steps.push(statement(`ALTER TABLE ${quotedTable} ADD COLUMN ${generateRegistryColumnDefinition(change.after!, false)}`));
	}

	const migrated = diff.columns.filter(change =>
		has(change, ColumnRegistryChangeKind.KindChange) || has(change, ColumnRegistryChangeKind.NotNullChange) || (has(change, ColumnRegistryChangeKind.Add) && change.after!.not_null));
	if (migrated.length) {
		const before = new Map(diff.columns.map(change => [change.uuid, change.before]));
		const old = new Map(diff.before.columns.map(column => [column.uuid, column]));
		steps.push(Object.freeze({
			kind: RegistryDdlStepKind.Rebuild,
			physicalTable: table,
			createSql: createTableSql(table + temporarySuffix, diff.after),
			columns: Object.freeze([...diff.after.columns].sort(compareTableRegistryOrder).map(column => Object.freeze({
				name: column.name,
				from: before.has(column.uuid) ? before.get(column.uuid) : old.get(column.uuid),
				to: column,
			}))),
		}));
		steps.push(...uniqueIndexes(table, diff.after));
	} else {
		for (const change of diff.columns.filter(change => change.after?.unique && (has(change, ColumnRegistryChangeKind.Add) || has(change, ColumnRegistryChangeKind.UniqueChange)))) {
			steps.push(uniqueIndex(table, diff.after, change.after!));
		}
	}
	return Object.freeze(steps);
}

/**
 * Unique Index migration: `Invalid existing data -> migration reject` when two rows of the physical table
 * hold the same non-null value of `column` (null / absent is never a duplicate), otherwise CREATE UNIQUE INDEX.
 */
async function executeUniqueIndex(statements: IProjectSqliteStatements, step: Extract<RegistryDdlStep, { kind: RegistryDdlStepKind.UniqueIndex }>, table: ITableRegistryEntry): Promise<void> {
	const column = quoteIdentifier(step.column);
	const duplicate = await statements.get(`SELECT ${column} AS "value", COUNT(*) AS "count" FROM ${quoteIdentifier(step.physicalTable)} WHERE ${column} IS NOT NULL GROUP BY ${column} HAVING COUNT(*) > 1 LIMIT 1`);
	if (duplicate) {
		const target = table.columns.find(candidate => candidate.name === step.column);
		throw new RegistryMigrationRejectedError(`table '${step.physicalTable}' column '${step.column}' cannot be unique: ${JSON.stringify(duplicate.value)} is held by ${String(duplicate.count)} rows`,
			target && Object.freeze({ kind: 'unique', table_uuid: table.uuid, column_uuid: target.uuid, value: rejectedValue(target, duplicate.value), count: Number(duplicate.count) }));
	}
	await statements.exec(step.sql);
}

async function executeRebuild(statements: IProjectSqliteStatements, step: Extract<RegistryDdlStep, { kind: RegistryDdlStepKind.Rebuild }>, enums: EnumRegistryIndex, table: ITableRegistryEntry): Promise<void> {
	const names = [ROW_IDENTITY_COLUMN, ...step.columns.map(column => column.name)];
	const quotedNames = names.map(quoteIdentifier).join(', ');
	const targetEnums = step.columns.map(column => isEnumRegistryColumn(column.to) ? enums.resolveColumn(column.to) : undefined);
	const rows = await statements.all(`SELECT ${quotedNames} FROM ${quoteIdentifier(step.physicalTable)}`);
	const migratedRows = rows.map(row => [row[ROW_IDENTITY_COLUMN], ...step.columns.map((column, i) => {
		const stored = row[column.name] ?? null;
		const value = migrateRegistryPhysicalValue(column.from, column.to, stored, targetEnums[i]);
		if (value === invalidRegistryPhysicalValue) {
			rejectMigratedValue(table, row[ROW_IDENTITY_COLUMN], stored, column.from, column.to);
		}
		return value;
	})]);
	const temporary = quoteIdentifier(step.physicalTable + temporarySuffix);
	await statements.exec(step.createSql);
	for (const values of migratedRows) {
		await statements.run(`INSERT INTO ${temporary} (${quotedNames}) VALUES (${names.map(() => '?').join(', ')})`, values);
	}
	await statements.exec(`DROP TABLE ${quoteIdentifier(step.physicalTable)}`);
	await statements.exec(`ALTER TABLE ${temporary} RENAME TO ${quoteIdentifier(step.physicalTable)}`);
}

/**
 * DDL Migration: applies the generated steps inside the caller's transaction. `enums` is the
 * `enum_registry` the migrated `enum` columns are validated against, `table` the entry the steps project.
 */
export async function applyRegistryDdl(statements: IProjectSqliteStatements, steps: readonly RegistryDdlStep[], enums: EnumRegistryIndex, table: ITableRegistryEntry): Promise<void> {
	for (const step of steps) {
		if (step.kind === RegistryDdlStepKind.Statement) {
			await statements.exec(step.sql);
		} else if (step.kind === RegistryDdlStepKind.UniqueIndex) {
			await executeUniqueIndex(statements, step, table);
		} else {
			await executeRebuild(statements, step, enums, table);
		}
	}
}

// #endregion

// #region Physical Schema Validate

/** SQL tokens of a stored table definition: comments and whitespace dropped, identifiers unquoted. */
function tokenizeTableSql(sql: string): { readonly kind: 'word' | 'identifier' | 'literal' | 'symbol'; readonly text: string }[] {
	const tokens: { kind: 'word' | 'identifier' | 'literal' | 'symbol'; text: string }[] = [];
	let i = 0;
	const until = (end: string, from: number) => {
		const index = sql.indexOf(end, from);
		return index < 0 ? sql.length : index;
	};
	while (i < sql.length) {
		const char = sql[i];
		if (/\s/.test(char)) {
			i++;
		} else if (sql.startsWith('--', i)) {
			i = until('\n', i);
		} else if (sql.startsWith('/*', i)) {
			i = until('*/', i + 2) + 2;
		} else if (char === '"' || char === '`' || char === '\'') {
			let text = '';
			let j = i + 1;
			while (j < sql.length) {
				if (sql[j] === char) {
					if (sql[j + 1] === char) {
						text += char;
						j += 2;
						continue;
					}
					break;
				}
				text += sql[j++];
			}
			tokens.push({ kind: char === '\'' ? 'literal' : 'identifier', text });
			i = j + 1;
		} else if (char === '[') {
			const end = until(']', i);
			tokens.push({ kind: 'identifier', text: sql.slice(i + 1, end) });
			i = end + 1;
		} else if (/[A-Za-z0-9_]/.test(char)) {
			let j = i;
			while (j < sql.length && /[A-Za-z0-9_$]/.test(sql[j])) {
				j++;
			}
			tokens.push({ kind: 'word', text: sql.slice(i, j) });
			i = j;
		} else {
			tokens.push({ kind: 'symbol', text: char });
			i++;
		}
	}
	return tokens;
}

/**
 * The stored definition of a projected physical table may only contain what the projection
 * generates (`CREATE TABLE <name> (<column> <TYPE> [PRIMARY KEY] [NOT NULL], ...)`), which is also
 * all that the Registry Service DDL Migration (ADD / RENAME / DROP COLUMN, RENAME TO, rebuild)
 * leaves in `sqlite_master.sql`. Anything else (GENERATED, CHECK, DEFAULT, COLLATE, UNIQUE,
 * REFERENCES, a table constraint, WITHOUT ROWID / STRICT, a virtual table) or an index other than
 * the row identity PRIMARY KEY index and the UNIQUE INDEX of each `unique: true` column (a plain,
 * non-partial, ascending BINARY index over exactly that column, named by
 * `resolveRegistryUniqueIndexName`) is structure the Registry does not project, so it is rejected; a
 * missing UNIQUE INDEX of a `unique: true` column is rejected as well.
 */
async function validateRegistryPhysicalTableStructure(statements: IProjectSqliteStatements, projected: IRegistryPhysicalTable): Promise<void> {
	const table = projected.name;
	const reject = (detail: string) => new RegistryServiceError(`physical table '${table}' ${detail}, which the Registry does not project`);
	const stored = await statements.get(`SELECT "sql" FROM sqlite_master WHERE "type" = 'table' AND "name" = ?`, [table]);
	const tokens = tokenizeTableSql(typeof stored?.sql === 'string' ? stored.sql : '');
	const word = (index: number, text: string) => tokens[index]?.kind === 'word' && tokens[index].text.toUpperCase() === text;
	const name = tokens[2];
	if (!word(0, 'CREATE') || !word(1, 'TABLE') || !name || (name.kind !== 'identifier' && name.kind !== 'word') || name.text.toLowerCase() !== table.toLowerCase() || tokens[3]?.text !== '(' || tokens[tokens.length - 1]?.text !== ')') {
		throw reject('is not defined by a plain CREATE TABLE (e.g. a virtual table, WITHOUT ROWID or STRICT)');
	}
	const expected = new Map(projected.columns.map(column => [column.name, column]));
	const body = tokens.slice(4, -1);
	const definitions: (typeof body)[] = [[]];
	for (const token of body) {
		if (token.kind === 'symbol' && token.text === ',') {
			definitions.push([]);
		} else {
			definitions[definitions.length - 1].push(token);
		}
	}
	for (const definition of definitions) {
		const [column, type, ...constraints] = definition;
		const label = column?.text ?? '';
		const columnSpec = column && (column.kind === 'identifier' || column.kind === 'word') ? expected.get(column.text) : undefined;
		if (!columnSpec) {
			throw reject(`has the definition '${definition.map(token => token.text).join(' ')}'`);
		}
		const clauses = constraints.map(token => token.kind === 'word' ? token.text.toUpperCase() : `\u0000${token.text}`).join(' ');
		const allowed = [columnSpec.primaryKey ? 'PRIMARY KEY' : undefined, columnSpec.notNull ? 'NOT NULL' : undefined].filter(clause => clause !== undefined);
		const orders = allowed.length === 2 ? [allowed.join(' '), [...allowed].reverse().join(' ')] : [allowed.join(' ')];
		if (type?.kind !== 'word' || type.text.toUpperCase() !== columnSpec.type || !orders.includes(clauses)) {
			throw reject(`column '${label}' has the definition '${definition.map(token => token.text).join(' ')}'`);
		}
	}
	const uniques = new Map(projected.columns.filter(column => column.unique).map(column => [resolveRegistryUniqueIndexName({ uuid: projected.registryUuid }, { uuid: column.registryUuid! }), column.name]));
	const indexes = await statements.all(`SELECT "name", "unique", "origin", "partial" FROM pragma_index_list(?)`, [table]);
	for (const index of indexes.filter(row => row.origin !== 'pk')) {
		const name = String(index.name);
		const column = uniques.get(name);
		if (column === undefined || Number(index.unique) !== 1 || index.origin !== 'c' || Number(index.partial) !== 0) {
			throw reject(`has the index '${name}'`);
		}
		const keys = (await statements.all(`SELECT "name", "desc", "coll", "key" FROM pragma_index_xinfo(?)`, [name])).filter(row => Number(row.key) === 1);
		if (keys.length !== 1 || keys[0].name !== column || Number(keys[0].desc) !== 0 || String(keys[0].coll).toUpperCase() !== 'BINARY') {
			throw reject(`has the index '${name}' that is not the UNIQUE INDEX of column '${column}'`);
		}
		uniques.delete(name);
	}
	const [missing] = uniques;
	if (missing) {
		throw new RegistryServiceError(`physical table '${table}' column '${missing[1]}' is unique in the Registry but has no UNIQUE INDEX '${missing[0]}'`);
	}
}


/**
 * Physical Schema Validate: the physical table of every entry has exactly the row identity column
 * and the Registry columns with their declared type and NOT NULL and no structure / constraint the
 * projection does not generate (see {@link validateRegistryPhysicalTableStructure}), no trigger is
 * defined on a Registry-projected table, and no migration table is left. The Physical Schema is only
 * compared, never read back into the Registry.
 */
export async function validateRegistryPhysicalSchema(statements: IProjectSqliteStatements, entries: readonly ITableRegistryEntry[], dropped: readonly ITableRegistryEntry[] = []): Promise<void> {
	for (const entry of entries) {
		const projected = projectRegistryPhysicalTable(entry);
		const table = projected.name;
		// table_xinfo also lists hidden (GENERATED) columns that table_info omits.
		const actual = await statements.all(`SELECT "name", "type", "notnull", "pk", "hidden" FROM pragma_table_xinfo(?) ORDER BY "cid"`, [table]);
		if (!actual.length) {
			throw new RegistryServiceError(`physical table '${table}' of '${entry.name}' does not exist`);
		}
		const hidden = actual.find(row => Number(row.hidden) !== 0);
		if (hidden) {
			throw new RegistryServiceError(`physical table '${table}' column '${String(hidden.name)}' is a generated / hidden column, which the Registry does not project`);
		}
		const expected = new Map(projected.columns.map(column => [column.name, `${column.type} ${column.notNull ? 1 : 0} ${column.primaryKey ? 1 : 0}`]));
		const found = new Map(actual.map(row => [String(row.name), `${String(row.type).toUpperCase()} ${row.notnull} ${Number(row.pk) > 0 ? 1 : 0}`]));
		for (const [name, definition] of expected) {
			if (found.get(name) !== definition) {
				throw new RegistryServiceError(`physical table '${table}' column '${name}' is ${found.get(name) ?? 'missing'}, expected ${definition} (type notnull pk)`);
			}
		}
		for (const name of found.keys()) {
			if (!expected.has(name)) {
				throw new RegistryServiceError(`physical table '${table}' has column '${name}' that is not in the Registry`);
			}
		}
		await validateRegistryPhysicalTableStructure(statements, projected);
	}
	for (const entry of dropped) {
		const table = resolveRegistryPhysicalTable(entry);
		if (await statements.get(`SELECT "name" FROM sqlite_master WHERE "name" = ?`, [table])) {
			throw new RegistryServiceError(`physical table '${table}' of dropped '${entry.name}' still exists`);
		}
	}
	const tables = [...entries, ...dropped].map(resolveRegistryPhysicalTable);
	const triggers = await statements.all(`SELECT "name", "tbl_name" FROM sqlite_master WHERE "type" = 'trigger'`);
	const projected = triggers.filter(row => tables.includes(String(row.tbl_name)));
	if (projected.length) {
		throw new RegistryServiceError(`DB triggers are not used (found ${projected.map(row => `'${String(row.name)}' on '${String(row.tbl_name)}'`).join(', ')})`);
	}
	const leftovers = (await statements.all(`SELECT "name" FROM sqlite_master WHERE "type" = 'table'`)).map(row => String(row.name)).filter(name => name.endsWith(temporarySuffix));
	if (leftovers.length) {
		throw new RegistryServiceError(`migration table '${leftovers[0]}' was left behind`);
	}
}

// #endregion

// #region Registry Validate

/**
 * Registry Validate of the NEW Registry = its Physical Table Expansion: `table_registry` contract
 * (unique table UUIDs), Schema Validate (items | logs, physical table names that resolve and are
 * unique), Column Validate (valid unique column names, never the row identity) and Kind Dispatch.
 */
export function validateRegistryProjection(entries: readonly ITableRegistryEntry[]): IRegistryPhysicalSchema {
	return expandRegistryPhysicalSchema(entries);
}

// #endregion

// #region Registry Service

/**
 * `DELETE -> Logical dependency cleanup`: a Registry that logically references a table removes its
 * references to the dropped entry inside the same transaction. relation_registry is always cleaned
 * up by the Registry Service; further participants are supplied by the Registries that own them.
 */
export interface IRegistryDependencyCleanup {
	cleanupDroppedTable(statements: IProjectSqliteStatements, dropped: ITableRegistryEntry): Promise<void>;
}

export interface IRegistryServiceOptions {
	readonly generateUuid?: () => string;
	readonly now?: () => Date;
	readonly dependencyCleanup?: readonly IRegistryDependencyCleanup[];
}

export interface IRegistryMutationResult {
	/** NEW entry; `undefined` for a Delete. */
	readonly entry: ITableRegistryEntry | undefined;
	readonly diff: TableRegistryDiff;
	readonly ddl: readonly RegistryDdlStep[];
}

/** A `relation_registry` mutation. `Update` carries the complete NEW entry, paired with OLD by UUID. */
export type RelationRegistryMutation =
	| { readonly kind: RegistryMutationKind.Insert; readonly entry: IRelationRegistryEntryInput }
	| { readonly kind: RegistryMutationKind.Update; readonly entry: IRelationRegistryEntryInput & { readonly uuid: string } }
	| { readonly kind: RegistryMutationKind.Delete; readonly uuid: string };

export interface IRelationRegistryMutationResult {
	/** NEW entry; `undefined` for a Delete. */
	readonly entry: IRelationRegistryEntry | undefined;
	/** OLD entry; `undefined` for an Insert. */
	readonly before: IRelationRegistryEntry | undefined;
}

/** An `enum_registry` mutation. `Update` carries the complete NEW entry, paired with OLD by UUID. */
export type EnumRegistryMutation =
	| { readonly kind: RegistryMutationKind.Insert; readonly entry: IEnumRegistryEntryInput }
	| { readonly kind: RegistryMutationKind.Update; readonly entry: IEnumRegistryEntryInput & { readonly uuid: string } }
	| { readonly kind: RegistryMutationKind.Delete; readonly uuid: string };

export interface IEnumRegistryMutationResult {
	/** NEW entry; `undefined` for a Delete. */
	readonly entry: IEnumRegistryEntry | undefined;
	/** OLD entry; `undefined` for an Insert. */
	readonly before: IEnumRegistryEntry | undefined;
}

/** A `renderer_registry` mutation. `Update` carries the complete NEW entry, paired with OLD by UUID. */
export type RendererRegistryMutation =
	| { readonly kind: RegistryMutationKind.Insert; readonly entry: IRendererRegistryEntryInput }
	| { readonly kind: RegistryMutationKind.Update; readonly entry: IRendererRegistryEntryInput & { readonly uuid: string } }
	| { readonly kind: RegistryMutationKind.Delete; readonly uuid: string };

export interface IRendererRegistryMutationResult {
	/** NEW entry; `undefined` for a Delete. */
	readonly entry: IRendererRegistryEntry | undefined;
	/** OLD entry; `undefined` for an Insert. */
	readonly before: IRendererRegistryEntry | undefined;
}

/** One entry of a Registry Import: `position` = where it came from (e.g. `table_registry[1]`), reported on rejection. */
export interface IRegistryImportItem<T> {
	readonly position: string;
	readonly entry: T;
}

/** The entries a Registry Import adds, registered in the order enum_registry -> table_registry -> relation_registry. */
export interface IRegistryImportPlan {
	readonly enums: readonly IRegistryImportItem<IEnumRegistryEntryInput>[];
	readonly tables: readonly IRegistryImportItem<ITableRegistryEntryInput>[];
	readonly relations: readonly IRegistryImportItem<IRelationRegistryEntryInput>[];
}

/** The Registry a Registry Import is prepared against (read inside the Import transaction). */
export interface IRegistryImportSnapshot {
	readonly tables: readonly ITableRegistryEntry[];
	readonly enums: readonly IEnumRegistryEntry[];
	readonly relations: readonly IRelationRegistryEntry[];
}

export interface IRegistryImportResult {
	readonly enums: readonly IEnumRegistryEntry[];
	readonly tables: readonly ITableRegistryEntry[];
	readonly relations: readonly IRelationRegistryEntry[];
}

/**
 * A Registry Import entry was rejected by the Registry Service (the whole Import rolled back). `rejection` is the
 * Registry Service error of that entry, unchanged; `plan` is the Import plan with every UUID completed and
 * `existing` the Registry it was validated against, so the caller can present the reason without UUIDs.
 */
export class RegistryImportRejectedError extends RegistryServiceError {
	constructor(
		readonly position: string,
		readonly rejection: Error,
		readonly plan: IRegistryImportPlan,
		readonly existing: IRegistryImportSnapshot,
	) {
		super(`import rejected at ${position}: ${rejection.message}`);
		this.name = 'RegistryImportRejectedError';
	}
}

export interface IRegistryExpansionResult {
	/** Physical Schema expanded from the whole Registry. */
	readonly schema: IRegistryPhysicalSchema;
	/** Physical tables created by this expansion (tables already projected are kept with their Raw Data). */
	readonly created: readonly string[];
}

export class RegistryService {

	private readonly generateUuid: () => string;
	private readonly now: () => Date;
	private readonly dependencyCleanup: readonly IRegistryDependencyCleanup[];

	constructor(private readonly database: Pick<IProjectSqliteDatabase, 'transaction'>, options: IRegistryServiceOptions = {}) {
		this.generateUuid = options.generateUuid ?? generateRandomUuid;
		this.now = options.now ?? (() => new Date());
		this.dependencyCleanup = options.dependencyCleanup ?? [];
	}

	/** Table INSERT -> CREATE TABLE. */
	create(entry: ITableRegistryEntryInput): Promise<IRegistryMutationResult> {
		return this.mutate({ kind: RegistryMutationKind.Insert, entry });
	}

	/** Table UPDATE -> OLD / NEW diff -> ALTER / Migration. */
	alter(entry: ITableRegistryEntryInput & { readonly uuid: string }): Promise<IRegistryMutationResult> {
		return this.mutate({ kind: RegistryMutationKind.Update, entry });
	}

	/** Table DELETE -> DROP TABLE -> Logical dependency cleanup. */
	drop(uuid: string): Promise<IRegistryMutationResult> {
		return this.mutate({ kind: RegistryMutationKind.Delete, uuid });
	}

	/** enum_registry INSERT. */
	createEnum(entry: IEnumRegistryEntryInput): Promise<IEnumRegistryMutationResult> {
		return this.mutateEnum({ kind: RegistryMutationKind.Insert, entry });
	}

	/** enum_registry UPDATE: stored values of every referencing column must remain values of the NEW entry. */
	alterEnum(entry: IEnumRegistryEntryInput & { readonly uuid: string }): Promise<IEnumRegistryMutationResult> {
		return this.mutateEnum({ kind: RegistryMutationKind.Update, entry });
	}

	/** enum_registry DELETE: rejected while a table_registry column references the entry. */
	dropEnum(uuid: string): Promise<IEnumRegistryMutationResult> {
		return this.mutateEnum({ kind: RegistryMutationKind.Delete, uuid });
	}

	/**
	 * `enum_registry` mutation in one transaction:
	 *
	 * ```text
	 * BEGIN -> UUID Complete -> Registry Validate (unique uuid, references from table_registry)
	 *       -> Registry Mutation -> Existing data validate (columns referencing the entry) -> COMMIT
	 * Failure -> ROLLBACK
	 * ```
	 *
	 * There is no physical FK (`Enum -X-> Physical FK`): a referenced entry is protected here only.
	 */
	mutateEnum(mutation: EnumRegistryMutation): Promise<IEnumRegistryMutationResult> {
		assertProjectSqliteAccess(ProjectSqliteAccessor.Authoring);
		assertBoundaryFlow(BoundaryNode.RegistryMutation, BoundaryNode.AppEditorRegistryService);
		return this.database.transaction(statements => this.executeEnum(statements, mutation));
	}

	private async executeEnum(statements: IProjectSqliteStatements, mutation: EnumRegistryMutation): Promise<IEnumRegistryMutationResult> {
		const registry = await readEnumRegistry(statements);
		const tables = await readTableRegistry(statements);
		const find = (uuid: string) => {
			const existing = registry.find(entry => entry.uuid === uuid.toLowerCase());
			if (!existing) {
				throw new RegistryServiceError(`enum_registry has no entry '${uuid}'`);
			}
			return existing;
		};
		const referencing = (uuid: string) => tables.flatMap(table => table.columns
			.filter(column => isEnumRegistryColumn(column) && column.enum === uuid)
			.map(column => ({ table, column })));

		// UUID Complete
		let before: IEnumRegistryEntry | undefined;
		let after: IEnumRegistryEntry | undefined;
		try {
			switch (mutation.kind) {
				case RegistryMutationKind.Insert:
					after = createEnumRegistryEntry(mutation.entry, this.generateUuid, this.now);
					break;
				case RegistryMutationKind.Update:
					if (!mutation.entry.uuid) {
						throw new RegistryServiceError('UPDATE requires the uuid of an existing entry');
					}
					before = find(mutation.entry.uuid);
					after = createEnumRegistryEntry({ ...mutation.entry, created_at: mutation.entry.created_at ?? before.created_at }, this.generateUuid, this.now);
					break;
				case RegistryMutationKind.Delete:
					before = find(mutation.uuid);
					break;
			}
		} catch (error) {
			throw error instanceof EnumRegistryError ? new RegistryServiceError(error.message) : error;
		}

		// Registry Validate
		const next = before ? registry.filter(entry => entry.uuid !== before.uuid) : [...registry];
		if (after) {
			next.push(after);
		}
		let enums: EnumRegistryIndex;
		try {
			enums = new EnumRegistryIndex(next);
		} catch (error) {
			throw error instanceof EnumRegistryError ? new RegistryServiceError(error.message) : error;
		}
		if (before && !after) {
			const uses = referencing(before.uuid);
			if (uses.length) {
				throw new RegistryServiceError(`enum '${before.name}' is referenced by ${uses.map(use => `table '${use.table.name}' column '${use.column.name}'`).join(', ')} and cannot be deleted`);
			}
		}

		// Registry Mutation
		const write = !before ? getEnumRegistryInsert(after!) : after ? getEnumRegistryUpdate(after) : getEnumRegistryDelete(before.uuid);
		await statements.run(write.sql, write.params);

		// Existing data validate: stored values of the referencing columns must be values of the NEW entry.
		if (before && after) {
			for (const use of referencing(after.uuid)) {
				await validateRegistryColumnValues(statements, use.table, use.column, enums);
			}
		}

		return Object.freeze({ entry: after, before });
	}

	/** relation_registry INSERT: main_table / join_table / main_column / join_column must exist in table_registry. */
	createRelation(entry: IRelationRegistryEntryInput): Promise<IRelationRegistryMutationResult> {
		return this.mutateRelation({ kind: RegistryMutationKind.Insert, entry });
	}

	/** relation_registry UPDATE: the NEW entry is validated against table_registry. */
	alterRelation(entry: IRelationRegistryEntryInput & { readonly uuid: string }): Promise<IRelationRegistryMutationResult> {
		return this.mutateRelation({ kind: RegistryMutationKind.Update, entry });
	}

	/** relation_registry DELETE. */
	dropRelation(uuid: string): Promise<IRelationRegistryMutationResult> {
		return this.mutateRelation({ kind: RegistryMutationKind.Delete, uuid });
	}

	/**
	 * `relation_registry` mutation in one transaction:
	 *
	 * ```text
	 * BEGIN -> UUID Complete -> Registry Validate (unique uuid; main_table / join_table / main_column /
	 *       join_column exist, relation_type valid) -> Registry Mutation -> COMMIT
	 * Failure -> ROLLBACK
	 * ```
	 *
	 * A Relation is logical only (`SQLite FK = none`): no DDL is generated for it.
	 */
	mutateRelation(mutation: RelationRegistryMutation): Promise<IRelationRegistryMutationResult> {
		assertProjectSqliteAccess(ProjectSqliteAccessor.Authoring);
		assertBoundaryFlow(BoundaryNode.RegistryMutation, BoundaryNode.AppEditorRegistryService);
		return this.database.transaction(statements => this.executeRelation(statements, mutation));
	}

	private async executeRelation(statements: IProjectSqliteStatements, mutation: RelationRegistryMutation): Promise<IRelationRegistryMutationResult> {
		const registry = await readRelationRegistry(statements);
		const tables = await readTableRegistry(statements);
		const find = (uuid: string) => {
			const existing = registry.find(entry => entry.uuid === uuid.toLowerCase());
			if (!existing) {
				throw new RegistryServiceError(`relation_registry has no entry '${uuid}'`);
			}
			return existing;
		};

		let before: IRelationRegistryEntry | undefined;
		let after: IRelationRegistryEntry | undefined;
		try {
			// UUID Complete
			switch (mutation.kind) {
				case RegistryMutationKind.Insert: {
					// Human Identity: a Relation created without a name gets the default name rule (relation_<n>).
					const name = mutation.entry.name ?? nextRegistryName(RELATION_DEFAULT_NAME_PREFIX, registry.map(entry => entry.name));
					after = createRelationRegistryEntry({ ...mutation.entry, name }, this.generateUuid, this.now);
					break;
				}
				case RegistryMutationKind.Update:
					if (!mutation.entry.uuid) {
						throw new RegistryServiceError('UPDATE requires the uuid of an existing entry');
					}
					before = find(mutation.entry.uuid);
					after = createRelationRegistryEntry({ ...mutation.entry, name: mutation.entry.name ?? before.name, created_at: mutation.entry.created_at ?? before.created_at }, this.generateUuid, this.now);
					break;
				case RegistryMutationKind.Delete:
					before = find(mutation.uuid);
					break;
			}

			// Registry Validate
			const replaced = before?.uuid;
			const next = registry.filter(entry => entry.uuid !== replaced);
			if (after) {
				next.push(after);
			}
			validateRelationReferences(next, tables);
		} catch (error) {
			throw error instanceof RelationRegistryError ? new RegistryServiceError(error.message) : error;
		}

		// Registry Mutation
		const write = !before ? getRelationRegistryInsert(after!) : after ? getRelationRegistryUpdate(after) : getRelationRegistryDelete(before.uuid);
		await statements.run(write.sql, write.params);

		return Object.freeze({ entry: after, before });
	}

	/** renderer_registry INSERT (the executor is a Primitive Renderer Catalog implementation name). */
	createRenderer(entry: IRendererRegistryEntryInput): Promise<IRendererRegistryMutationResult> {
		return this.mutateRenderer({ kind: RegistryMutationKind.Insert, entry });
	}

	/** renderer_registry UPDATE (e.g. name / label). */
	alterRenderer(entry: IRendererRegistryEntryInput & { readonly uuid: string }): Promise<IRendererRegistryMutationResult> {
		return this.mutateRenderer({ kind: RegistryMutationKind.Update, entry });
	}

	/** renderer_registry DELETE: rejected while a renderer_binding references the entry. */
	dropRenderer(uuid: string): Promise<IRendererRegistryMutationResult> {
		return this.mutateRenderer({ kind: RegistryMutationKind.Delete, uuid });
	}

	/**
	 * `renderer_registry` mutation in one transaction:
	 *
	 * ```text
	 * BEGIN -> UUID Complete -> Registry Validate (unique uuid; a referenced entry is not deleted)
	 *       -> Registry Mutation -> COMMIT
	 * Failure -> ROLLBACK
	 * ```
	 *
	 * A Renderer has no Physical Schema: no DDL is generated for it.
	 */
	mutateRenderer(mutation: RendererRegistryMutation): Promise<IRendererRegistryMutationResult> {
		assertProjectSqliteAccess(ProjectSqliteAccessor.Authoring);
		assertBoundaryFlow(BoundaryNode.RegistryMutation, BoundaryNode.AppEditorRegistryService);
		return this.database.transaction(statements => this.executeRenderer(statements, mutation));
	}

	private async executeRenderer(statements: IProjectSqliteStatements, mutation: RendererRegistryMutation): Promise<IRendererRegistryMutationResult> {
		const registry = await readRendererRegistry(statements);
		const find = (uuid: string) => {
			const existing = registry.find(entry => entry.uuid === uuid.toLowerCase());
			if (!existing) {
				throw new RegistryServiceError(`renderer_registry has no entry '${uuid}'`);
			}
			return existing;
		};

		let before: IRendererRegistryEntry | undefined;
		let after: IRendererRegistryEntry | undefined;
		try {
			// UUID Complete
			switch (mutation.kind) {
				case RegistryMutationKind.Insert:
					after = createRendererRegistryEntry(mutation.entry, this.generateUuid, this.now);
					break;
				case RegistryMutationKind.Update:
					if (!mutation.entry.uuid) {
						throw new RegistryServiceError('UPDATE requires the uuid of an existing entry');
					}
					before = find(mutation.entry.uuid);
					after = createRendererRegistryEntry({ ...mutation.entry, created_at: mutation.entry.created_at ?? before.created_at }, this.generateUuid, this.now);
					break;
				case RegistryMutationKind.Delete:
					before = find(mutation.uuid);
					break;
			}

			// Registry Validate
			const replaced = before?.uuid;
			const next = registry.filter(entry => entry.uuid !== replaced);
			if (after) {
				next.push(after);
			}
			validateRendererRegistry(next);
		} catch (error) {
			throw error instanceof RendererRegistryError ? new RegistryServiceError(error.message) : error;
		}
		if (before && !after) {
			const uses = (await readRendererBindings(statements)).filter(binding => binding.renderer.uuid === before.uuid);
			if (uses.length) {
				throw new RegistryServiceError(`renderer '${before.name}' is referenced by ${uses.length} renderer_binding entr${uses.length === 1 ? 'y' : 'ies'} and cannot be deleted`);
			}
		}
		if (before && after) {
			// A renderer_binding is keyed by `inputs[].name`: an input a binding still binds is not removed / renamed.
			const names = new Set(after.inputs.map(input => input.name));
			const orphaned = new Set<string>();
			for (const binding of (await readRendererBindings(statements)).filter(candidate => candidate.renderer.uuid === before.uuid)) {
				for (const name of Object.keys(binding.bindings)) {
					if (!names.has(name)) {
						orphaned.add(name);
					}
				}
			}
			if (orphaned.size) {
				throw new RegistryServiceError(`renderer '${before.name}' input${orphaned.size === 1 ? '' : 's'} ${[...orphaned].map(name => `'${name}'`).join(', ')} ${orphaned.size === 1 ? 'is' : 'are'} bound by a renderer_binding and cannot be removed`);
			}
		}

		// Registry Mutation
		const write = !before ? getRendererRegistryInsert(after!) : after ? getRendererRegistryUpdate(after) : getRendererRegistryDelete(before.uuid);
		await statements.run(write.sql, write.params);

		return Object.freeze({ entry: after, before });
	}

	/**
	 * asset_registry Register of the Asset Scan (29. Asset Registry Persistence) in one transaction:
	 *
	 * ```text
	 * BEGIN -> asset_registry read -> pair resolved Assets by uuid -> Registry Validate (unique uuid / source)
	 *       -> Registry Mutation (INSERT / UPDATE, Conflict Identity = uuid) -> COMMIT
	 * Failure -> ROLLBACK
	 * ```
	 *
	 * `assets` are the Assets the Asset Resolve produced from the discovered files (identity = source). Stored entries
	 * that were not discovered are kept as Missing (never deleted). Nothing is written to the Working Directory.
	 */
	registerAssets(assets: readonly IAsset[]): Promise<IAssetRegistrationPlan> {
		assertProjectSqliteAccess(ProjectSqliteAccessor.Authoring);
		assertBoundaryFlow(BoundaryNode.RegistryMutation, BoundaryNode.AppEditorRegistryService);
		return this.database.transaction(async statements => {
			let plan: IAssetRegistrationPlan;
			try {
				plan = planAssetRegistration(await readAssetRegistry(statements), assets);
			} catch (error) {
				throw error instanceof AssetRegistryError ? new RegistryServiceError(error.message) : error;
			}
			for (const asset of [...plan.registered, ...plan.updated]) {
				const write = getAssetRegistryUpsert(asset);
				await statements.run(write.sql, write.params);
			}
			return plan;
		});
	}

	/**
	 * asset_registry UPDATE (29. Asset Registry Mutation) in one transaction: `name` / `label` / `kind`
	 * (image <-> sprite). `uuid` / `source` / `index` are decided by the Asset Scan only and are kept.
	 */
	alterAsset(change: IAssetChange): Promise<{ readonly entry: IAsset; readonly before: IAsset }> {
		assertProjectSqliteAccess(ProjectSqliteAccessor.Authoring);
		assertBoundaryFlow(BoundaryNode.RegistryMutation, BoundaryNode.AppEditorRegistryService);
		return this.database.transaction(async statements => {
			const registry = await readAssetRegistry(statements);
			const uuid = normalizeAssetUuid(change.uuid);
			const before = registry.find(asset => asset.uuid === uuid);
			if (!before) {
				throw new RegistryServiceError(`asset_registry has no entry '${change.uuid}'`);
			}
			let entry: IAsset;
			try {
				entry = applyAssetChange(before, change);
			} catch (error) {
				throw error instanceof AssetRegistryError ? new RegistryServiceError(error.message) : error;
			}
			const write = getAssetRegistryUpsert(entry);
			await statements.run(write.sql, write.params);
			return Object.freeze({ entry, before });
		});
	}

	/**
	 * Schema Release Record (31. PostgreSQL Schema Migration) in one transaction:
	 *
	 * ```text
	 * BEGIN -> schema_release latest read -> table_registry / enum_registry read -> Schema Snapshot
	 *       -> Schema Diff / Migration Plan (+ Decisions) -> Migration SQL (frozen) -> INSERT (append-only) -> COMMIT
	 * Rejected / missing Decision / invalid Registry -> ROLLBACK (nothing recorded)
	 * ```
	 *
	 * The Snapshot is the Registry Projection, never read from a physical DB. A Snapshot equal to the latest release
	 * appends nothing (`current`). The Build command uses {@link SchemaReleaseRecordMode.Build} (baseline or Safe-only).
	 */
	recordSchemaRelease(request: ISchemaReleaseRecordRequest): Promise<ISchemaReleaseRecordResult> {
		assertProjectSqliteAccess(ProjectSqliteAccessor.Authoring);
		assertBoundaryFlow(BoundaryNode.RegistryMutation, BoundaryNode.AppEditorRegistryService);
		return this.database.transaction(async statements => {
			const latest = await readLatestSchemaRelease(statements);
			const tables = await readTableRegistry(statements);
			const enums = await readEnumRegistry(statements);
			try {
				const result = prepareSchemaRelease(latest, createSchemaSnapshot(tables, enums), request, { uuid: this.generateUuid(), createdAt: this.now().toISOString() });
				if (result.status === 'recorded') {
					await insertSchemaRelease(statements, result.release);
				}
				return result;
			} catch (error) {
				throw error instanceof PostgresqlProjectionError ? new SchemaReleaseError(error.message) : error;
			}
		});
	}

	/**
	 * function_registry Register (30. Function Definition Declaration) in one transaction:
	 *
	 * ```text
	 * BEGIN -> Registry read -> Identity match (source + name) -> UUID Complete (keep on match, generate otherwise)
	 *       -> Registry Validate (unique uuid, executor exists in Code) -> Registry Mutation (INSERT / UPDATE) -> COMMIT
	 * Failure -> ROLLBACK
	 * ```
	 *
	 * The Function Scan is the registration Authority: `declarations` are already parsed and executor-resolved.
	 * A matched entry keeps its uuid / index / created_at and takes the declared content (7. Rename); an unmatched
	 * Declaration is a new entry appended after the last index (7. Generate). Entries without a Declaration are never
	 * deleted, and nothing is written back to a Declaration. A Declaration whose source + name matches more than one
	 * existing entry is ambiguous: it is reported and left untouched.
	 */
	registerFunctionDeclarations(declarations: readonly IFunctionDeclaration[], catalog: IFunctionExecutorCatalog): Promise<IFunctionDeclarationRegistration> {
		assertProjectSqliteAccess(ProjectSqliteAccessor.Authoring);
		assertBoundaryFlow(BoundaryNode.RegistryMutation, BoundaryNode.AppEditorRegistryService);
		return this.database.transaction(statements => this.executeFunctionDeclarations(statements, declarations, catalog));
	}

	private async executeFunctionDeclarations(statements: IProjectSqliteStatements, declarations: readonly IFunctionDeclaration[], catalog: IFunctionExecutorCatalog): Promise<IFunctionDeclarationRegistration> {
		const registry = await readFunctionRegistry(statements, catalog);
		const registered: IFunctionRegistryEntry[] = [];
		const updated: IFunctionRegistryEntry[] = [];
		const unchanged: IFunctionRegistryEntry[] = [];
		const diagnostics: IFunctionDeclarationDiagnostic[] = [];
		let nextIndex = registry.reduce((max, entry) => Math.max(max, entry.index + 1), 0);
		const next = new Map(registry.map(entry => [entry.uuid, entry]));
		try {
			for (const declaration of declarations) {
				const matches = registry.filter(entry => entry.source === declaration.source && entry.name === declaration.name);
				if (matches.length > 1) {
					diagnostics.push(Object.freeze({
						source: declaration.source, name: declaration.name, reason: FunctionDeclarationRejectReason.Duplicate,
						message: `${declaration.source}: function '${declaration.name}' matches ${matches.length} existing function_registry entries`,
					}));
					continue;
				}
				const before = matches[0];
				const content = {
					name: declaration.name,
					label: declaration.label,
					executor: declaration.executor,
					input: declaration.input,
					constructor: declaration.constructor,
					parameters: declaration.parameters,
					output: declaration.output,
					source: declaration.source,
				};
				if (before) {
					const after = createFunctionRegistryEntry({ ...content, uuid: before.uuid, index: before.index, created_at: before.created_at }, this.generateUuid, this.now);
					if (JSON.stringify(encodeFunctionRegistryRow(after)) === JSON.stringify(encodeFunctionRegistryRow(before))) {
						unchanged.push(before);
					} else {
						updated.push(after);
						next.set(after.uuid, after);
					}
				} else {
					const after = createFunctionRegistryEntry({ ...content, index: nextIndex++ }, this.generateUuid, this.now);
					registered.push(after);
					next.set(after.uuid, after);
				}
			}
			// Registry Validate
			validateFunctionRegistry([...next.values()]);
		} catch (error) {
			throw error instanceof FunctionRegistryError ? new RegistryServiceError(error.message) : error;
		}
		// Registry Mutation (the executor is checked against Code again before every statement)
		for (const entry of registered) {
			const write = getFunctionRegistryInsert(entry, catalog);
			await statements.run(write.sql, write.params);
		}
		for (const entry of updated) {
			const write = getFunctionRegistryUpdate(entry, catalog);
			await statements.run(write.sql, write.params);
		}
		return Object.freeze({
			registered: Object.freeze(registered),
			updated: Object.freeze(updated),
			unchanged: Object.freeze(unchanged),
			diagnostics: Object.freeze(diagnostics),
		});
	}

	/**
	 * Registry Import (App Editer 6 Registry JSON Import) in ONE transaction:
	 *
	 * ```text
	 * BEGIN -> Registry read -> prepare(existing) -> UUID Complete (7. Generate: missing -> Generate, present -> Keep)
	 *       -> for each enum_registry, then table_registry, then relation_registry entry:
	 *            the INSERT pipeline of createEnum / create / createRelation
	 *            (Registry Validate -> Registry Mutation -> DDL Migration -> Physical Schema Validate)
	 *       -> COMMIT
	 * Failure -> ROLLBACK (no Registry / Physical Table / Raw Data change)
	 * ```
	 *
	 * Every entry is validated by the same INSERT pipeline as a single Registry Service mutation, against the
	 * existing Registry plus the entries imported before it: Import adds no validation rule of its own. A rejected
	 * entry is reported as {@link RegistryImportRejectedError} with its `position`. `prepare` runs inside the
	 * transaction (its own error rolls back too).
	 */
	importRegistry(prepare: (existing: IRegistryImportSnapshot) => IRegistryImportPlan): Promise<IRegistryImportResult> {
		assertProjectSqliteAccess(ProjectSqliteAccessor.Authoring);
		assertBoundaryFlow(BoundaryNode.RegistryMutation, BoundaryNode.AppEditorRegistryService);
		return this.database.transaction(async statements => {
			const existing: IRegistryImportSnapshot = Object.freeze({
				tables: await readTableRegistry(statements),
				enums: await readEnumRegistry(statements),
				relations: await readRelationRegistry(statements),
			});
			const prepared = prepare(existing);
			const complete = (uuid: string | undefined) => uuid === undefined || uuid === '' ? this.generateUuid() : uuid;
			const plan: IRegistryImportPlan = Object.freeze({
				enums: prepared.enums.map(item => Object.freeze({ position: item.position, entry: { ...item.entry, uuid: complete(item.entry.uuid) } })),
				tables: prepared.tables.map(item => Object.freeze({
					position: item.position,
					entry: { ...item.entry, uuid: complete(item.entry.uuid), columns: Array.isArray(item.entry.columns) ? item.entry.columns.map(column => ({ ...column, uuid: complete(column.uuid) })) : item.entry.columns },
				})),
				relations: prepared.relations.map(item => Object.freeze({ position: item.position, entry: { ...item.entry, uuid: complete(item.entry.uuid) } })),
			});
			const run = async <T>(position: string, step: () => Promise<T>): Promise<T> => {
				try {
					return await step();
				} catch (error) {
					throw error instanceof Error ? new RegistryImportRejectedError(position, error, plan, existing) : error;
				}
			};
			const enums: IEnumRegistryEntry[] = [];
			const tables: ITableRegistryEntry[] = [];
			const relations: IRelationRegistryEntry[] = [];
			for (const item of plan.enums) {
				enums.push((await run(item.position, () => this.executeEnum(statements, { kind: RegistryMutationKind.Insert, entry: item.entry }))).entry!);
			}
			for (const item of plan.tables) {
				tables.push((await run(item.position, () => this.execute(statements, { kind: RegistryMutationKind.Insert, entry: item.entry }))).entry!);
			}
			for (const item of plan.relations) {
				relations.push((await run(item.position, () => this.executeRelation(statements, { kind: RegistryMutationKind.Insert, entry: item.entry }))).entry!);
			}
			return Object.freeze({ enums: Object.freeze(enums), tables: Object.freeze(tables), relations: Object.freeze(relations) });
		});
	}

	/**
	 * Physical Table Expansion of the whole Registry in one transaction:
	 *
	 * ```text
	 * table_registry -> Schema Validate -> Column Validate -> Kind Dispatch -> DDL Generate
	 *                -> Physical Table (CREATE TABLE when missing) -> Physical Schema Validate
	 * ```
	 *
	 * The Registry is the Authority: it is only read. A physical table that already exists keeps its
	 * Raw Data and must match the Registry; a mismatching one rejects the expansion (ROLLBACK) and is
	 * never read back into the Registry nor silently rebuilt.
	 */
	expand(): Promise<IRegistryExpansionResult> {
		assertProjectSqliteAccess(ProjectSqliteAccessor.Authoring);
		assertBoundaryFlow(BoundaryNode.Registry, BoundaryNode.PhysicalSchema);
		return this.database.transaction(async statements => {
			const registry = await readTableRegistry(statements);
			const schema = expandRegistryPhysicalSchema(registry);
			const created: string[] = [];
			for (const table of schema.tables) {
				const existing = await statements.get(`SELECT "type" FROM sqlite_master WHERE "name" = ?`, [table.name]);
				if (!existing) {
					await statements.exec(generateRegistryCreateTable(table));
					const entry = registry.find(candidate => candidate.uuid === table.registryUuid)!;
					for (const column of table.columns.filter(column => column.unique)) {
						await statements.exec(generateRegistryUniqueIndex(table.name, entry, { uuid: column.registryUuid!, name: column.name }));
					}
					created.push(table.name);
				} else if (existing.type !== 'table') {
					throw new RegistryServiceError(`physical name '${table.name}' is used by a ${String(existing.type)} in project.sqlite`);
				}
			}
			await validateRegistryPhysicalSchema(statements, registry);
			return Object.freeze({ schema, created: Object.freeze(created) });
		});
	}

	/** Runs the whole pipeline in one transaction; any failure rolls back Registry and DDL together. */
	mutate(mutation: TableRegistryMutation): Promise<IRegistryMutationResult> {
		assertProjectSqliteAccess(ProjectSqliteAccessor.Authoring);
		assertBoundaryFlow(BoundaryNode.RegistryMutation, BoundaryNode.AppEditorRegistryService);
		return this.database.transaction(statements => this.execute(statements, mutation));
	}

	private async execute(statements: IProjectSqliteStatements, mutation: TableRegistryMutation): Promise<IRegistryMutationResult> {
		const registry = await readTableRegistry(statements);
		const find = (uuid: string) => {
			const normalized = uuid.toLowerCase();
			const existing = registry.find(entry => entry.uuid === normalized);
			if (!existing) {
				throw new RegistryServiceError(`table_registry has no entry '${uuid}'`);
			}
			return existing;
		};

		// UUID Complete
		let before: ITableRegistryEntry | undefined;
		let after: ITableRegistryEntry | undefined;
		try {
			switch (mutation.kind) {
				case RegistryMutationKind.Insert:
					after = createTableRegistryEntry(mutation.entry, this.generateUuid, this.now);
					break;
				case RegistryMutationKind.Update:
					if (!mutation.entry.uuid) {
						throw new RegistryServiceError('UPDATE requires the uuid of an existing entry');
					}
					before = find(mutation.entry.uuid);
					after = createTableRegistryEntry({ ...mutation.entry, created_at: mutation.entry.created_at ?? before.created_at }, this.generateUuid, this.now);
					break;
				case RegistryMutationKind.Delete:
					before = find(mutation.uuid);
					break;
			}
		} catch (error) {
			throw error instanceof TableRegistryError ? new RegistryServiceError(error.message) : error;
		}

		// OLD / NEW Diff
		const diff = diffTableRegistryEntry(before, after);

		// Registry Validate
		const next = before ? registry.filter(entry => entry.uuid !== before.uuid) : [...registry];
		if (after) {
			next.push(after);
		}
		const enums = new EnumRegistryIndex(await readEnumRegistry(statements));
		// SCHEMA CHANGE (items <-> logs) / rename of an existing table = Physical Table rename keeping the Raw
		// Data: a NEW physical name another Physical Table already holds (another Registry table or a table of
		// project.sqlite) is a migration reject (6. Table); nothing has been written yet, the transaction rolls back.
		if (before && after) {
			const table = resolveRegistryPhysicalTable(after);
			if (resolveRegistryPhysicalTable(before) !== table) {
				const holder = registry.find(entry => entry.uuid !== after.uuid && resolveRegistryPhysicalTable(entry) === table);
				if (holder || await statements.get(`SELECT "name" FROM sqlite_master WHERE "name" = ?`, [table])) {
					throw new RegistryMigrationRejectedError(`table '${after.name}' cannot ${before.schema !== after.schema ? `move to ${after.schema}` : 'be renamed'}: the physical table '${table}' already exists${holder ? ` (table '${holder.name}')` : ''}`);
				}
			}
		}
		try {
			validateRegistryProjection(next);
			if (after) {
				validateTableEnumReferences([after], enums);
			}
			// A table / column a Relation references can only go away by a table DELETE (Logical dependency
			// cleanup); an UPDATE that deletes a referenced column is rejected.
			if (diff.kind === TableRegistryChangeKind.Alter) {
				validateRelationReferences(await readRelationRegistry(statements), next);
			}
		} catch (error) {
			throw error instanceof TableRegistryError || error instanceof EnumRegistryError || error instanceof RelationRegistryError ? new RegistryServiceError(error.message) : error;
		}
		if (after) {
			const table = resolveRegistryPhysicalTable(after);
			if ((!before || resolveRegistryPhysicalTable(before) !== table) && await statements.get(`SELECT "name" FROM sqlite_master WHERE "name" = ?`, [table])) {
				throw new RegistryServiceError(`physical name '${table}' of '${after.name}' is already used in project.sqlite`);
			}
		}

		// Registry Mutation
		const write = !before ? getTableRegistryInsert(after!) : after ? getTableRegistryUpdate(after) : getTableRegistryDelete(before.uuid);
		await statements.run(write.sql, write.params);

		// DDL Generate / DDL Migration
		const ddl = generateRegistryDdl(diff);
		await applyRegistryDdl(statements, ddl, enums, (after ?? before)!);
		// An enum column whose enum_registry reference changed without a rebuild keeps its stored text:
		// the stored values must be values of the NEW enum (Invalid existing data -> migration reject).
		if (diff.kind === TableRegistryChangeKind.Alter) {
			const rebuilt = ddl.some(step => step.kind === RegistryDdlStepKind.Rebuild);
			for (const change of diff.columns) {
				if (!rebuilt && change.before && change.after && isEnumRegistryColumn(change.after) && change.before.enum !== change.after.enum) {
					await validateRegistryColumnValues(statements, diff.after, change.after, enums);
				}
			}
		}
		if (diff.kind === TableRegistryChangeKind.Drop) {
			await cleanupRelationRegistryForDroppedTable(statements, diff.before);
			for (const participant of this.dependencyCleanup) {
				await participant.cleanupDroppedTable(statements, diff.before);
			}
		}

		// Physical Schema Validate
		await validateRegistryPhysicalSchema(statements, after ? [after] : [], diff.kind === TableRegistryChangeKind.Drop ? [diff.before] : []);

		return Object.freeze({ entry: after, diff, ddl });
	}
}

// #endregion
