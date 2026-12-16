/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Schema Release and Migration Plan (build.schema-release)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. PostgreSQL Schema Migration)
 *--------------------------------------------------------------------------------------------*/

import { POSTGRESQL_WEB_APPLICATION_OUTPUT } from './buildTarget.js';
import { IEnumRegistryEntry } from './enumRegistry.js';
import {
	generatePostgresqlDdl,
	getPostgresqlIndexName,
	getPostgresqlUniqueConstraintName,
	IPostgresqlColumn,
	IPostgresqlTable,
	projectPostgresqlSchema,
	PostgresqlProjectionError,
	postgresqlSaveDataStorage,
} from './postgresqlProjection.js';
import { assertProjectSqliteAccess, corePhysicalTableNameResolver, IProjectSqliteStatements, ProjectSqliteAccessor, ProjectSqliteRow, quoteIdentifier, REGISTRY_SCHEMA } from './projectSqlite.js';
import { isRegistryUuid, normalizeRegistryUuid } from './registryIdentity.js';
import { sha256Hex } from './sha256.js';
import { isEnumRegistryColumn, ITableRegistryEntry, TableColumnElementKind, TableColumnKind } from './tableRegistry.js';

/**
 * The PostgreSQL Physical Schema of a running Application follows Registry changes through Schema Releases:
 *
 * ```text
 * Registry (Authority) -> Schema Snapshot (Registry Projection with UUID Identity, never read from a physical DB)
 * latest Schema Release snapshot + current Snapshot -> Schema Diff (UUID only) -> Migration Plan (classified)
 * Plan + Decisions -> Migration SQL (frozen when recorded) -> schema_release (append-only, Registry Service transaction)
 * ```
 *
 * A recorded release is never updated or deleted, and its SQL / checksum never change when the generator changes later.
 */

// #region Errors

export class SchemaReleaseError extends Error {
	constructor(message: string, readonly details: readonly string[] = []) {
		super(`Primitive App Editor Schema Release: ${message}${details.length > 0 ? `\n${details.map(detail => `  - ${detail}`).join('\n')}` : ''}`);
		this.name = 'SchemaReleaseError';
	}
}

// #endregion

// #region Canonical JSON / sha256

/** JSON with object keys sorted (array order kept), no whitespace: the canonical form hashed as UTF-8 bytes. */
export function canonicalJson(value: unknown): string {
	if (value === null || typeof value !== 'object') {
		const text = JSON.stringify(value);
		if (text === undefined) {
			throw new SchemaReleaseError(`canonical JSON cannot encode ${String(value)}`);
		}
		return text;
	}
	if (Array.isArray(value)) {
		return `[${value.map(canonicalJson).join(',')}]`;
	}
	const record = value as Record<string, unknown>;
	const keys = Object.keys(record).filter(key => record[key] !== undefined).sort();
	return `{${keys.map(key => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`;
}

/** sha256 (lower-case hex) of the UTF-8 bytes of `text`. */
export function sha256OfText(text: string): string {
	return sha256Hex(new TextEncoder().encode(text));
}

// #endregion

// #region Schema Snapshot

/**
 * A Core owned table of the Required Runtime Schema (31. PostgreSQL DDL), identified by a Core fixed Identity
 * (e.g. `core.savedata.event`). `ddl` creates it when a release that lacks it is migrated (Table Add, Safe).
 */
export interface IRequiredRuntimeTable {
	readonly id: string;
	readonly ddl: string;
}

/**
 * The Required Runtime Schema the PostgreSQL DDL Generate outputs: the Save Data Storage tables (`core.savedata.event` /
 * `core.savedata.current`, 31. Persistence Host). A release without them migrates them as Table Add (Safe). Core owned tables
 * are never removed or changed by a Migration.
 */
export const postgresqlRequiredRuntimeSchema: readonly IRequiredRuntimeTable[] = Object.freeze(postgresqlSaveDataStorage.map(table => Object.freeze({ id: table.id, ddl: table.ddl })));

export interface ISchemaSnapshotColumn {
	readonly uuid: string;
	readonly name: string;
	readonly kind: TableColumnKind;
	readonly element_kind: TableColumnElementKind | null;
	/** PostgreSQL column type of the Kind Dispatch. */
	readonly type: string;
	readonly not_null: boolean;
	readonly unique: boolean;
	readonly searchable: boolean;
	/** `enum_registry.uuid` of a `kind: enum` / array of enum column, otherwise `null`. */
	readonly enum_uuid: string | null;
}

export interface ISchemaSnapshotTable {
	readonly uuid: string;
	/** PostgreSQL schema = Logical Namespace. */
	readonly schema: string;
	readonly name: string;
	/** Registry columns in Projection order (the row identity column is fixed and not listed). */
	readonly columns: readonly ISchemaSnapshotColumn[];
}

export interface ISchemaSnapshotEnum {
	readonly uuid: string;
	/** The value set (sorted). */
	readonly values: readonly string[];
}

export interface ISchemaSnapshotRuntime {
	readonly id: string;
}

/** Schema Snapshot: the PostgreSQL Registry Projection with UUID Identity (no Raw Data / Seed / Application objects). */
export interface ISchemaSnapshot {
	readonly tables: readonly ISchemaSnapshotTable[];
	readonly enums: readonly ISchemaSnapshotEnum[];
	readonly runtime: readonly ISchemaSnapshotRuntime[];
}

const compareText = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

/**
 * `Registry -> PostgreSQL Registry Projection -> Schema Snapshot`. Reads only the Registry; a Registry the PostgreSQL
 * projection rejects is rejected here with the same {@link PostgresqlProjectionError}. Tables / columns keep the
 * Projection order, enums are ordered by uuid, enum values and runtime tables are sorted.
 */
export function createSchemaSnapshot(tables: readonly ITableRegistryEntry[], enums: readonly IEnumRegistryEntry[], runtime: readonly IRequiredRuntimeTable[] = postgresqlRequiredRuntimeSchema): ISchemaSnapshot {
	const projection = projectPostgresqlSchema(tables);
	const registryColumns = new Map(tables.flatMap(entry => entry.columns.map(column => [normalizeRegistryUuid(column.uuid), column] as const)));
	const enumEntries = new Map(enums.map(entry => [normalizeRegistryUuid(entry.uuid), entry]));
	const referenced = new Set<string>();
	const snapshotTables = projection.tables.map(table => Object.freeze({
		uuid: normalizeRegistryUuid(table.registryUuid),
		schema: table.schema,
		name: table.name,
		columns: Object.freeze(table.columns.filter(column => column.registryUuid !== undefined).map(column => {
			const registryColumn = registryColumns.get(normalizeRegistryUuid(column.registryUuid!))!;
			const enumUuid = isEnumRegistryColumn(registryColumn) && registryColumn.enum ? normalizeRegistryUuid(registryColumn.enum) : null;
			if (enumUuid !== null) {
				if (!enumEntries.has(enumUuid)) {
					throw new SchemaReleaseError(`table '${table.name}' column '${column.name}' references enum '${enumUuid}' that is not in enum_registry`);
				}
				referenced.add(enumUuid);
			}
			return Object.freeze({
				uuid: normalizeRegistryUuid(column.registryUuid!),
				name: column.name,
				kind: column.kind,
				element_kind: column.elementKind,
				type: column.type,
				not_null: column.notNull,
				unique: column.unique,
				searchable: column.searchable,
				enum_uuid: enumUuid,
			});
		})),
	}));
	const snapshotEnums = [...referenced].sort(compareText).map(uuid => Object.freeze({
		uuid,
		values: Object.freeze([...new Set(enumEntries.get(uuid)!.values.map(value => value.value))].sort(compareText)),
	}));
	const ids = runtime.map(table => table.id);
	if (new Set(ids).size !== ids.length) {
		throw new SchemaReleaseError('the Required Runtime Schema lists a table id twice');
	}
	return Object.freeze({
		tables: Object.freeze(snapshotTables),
		enums: Object.freeze(snapshotEnums),
		runtime: Object.freeze([...ids].sort(compareText).map(id => Object.freeze({ id }))),
	});
}

/** The canonical JSON of a Snapshot (stored in `schema_release.snapshot`). */
export function serializeSchemaSnapshot(snapshot: ISchemaSnapshot): string {
	return canonicalJson(snapshot);
}

/** `snapshot_sha256`: sha256 of the UTF-8 bytes of the canonical Snapshot JSON. */
export function getSchemaSnapshotSha256(snapshot: ISchemaSnapshot): string {
	return sha256OfText(serializeSchemaSnapshot(snapshot));
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Decodes a stored Snapshot, rejecting any shape that is not a Schema Snapshot. */
export function parseSchemaSnapshot(text: string): ISchemaSnapshot {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		throw new SchemaReleaseError('a stored snapshot is not JSON');
	}
	const bad = (what: string): never => { throw new SchemaReleaseError(`a stored snapshot is malformed: ${what}`); };
	if (!isRecord(value) || !Array.isArray(value.tables) || !Array.isArray(value.enums) || !Array.isArray(value.runtime)) {
		return bad('tables / enums / runtime');
	}
	const text_ = (item: unknown, what: string) => typeof item === 'string' ? item : bad(what);
	const bool = (item: unknown, what: string) => typeof item === 'boolean' ? item : bad(what);
	const tables = value.tables.map((table: unknown) => {
		if (!isRecord(table) || !Array.isArray(table.columns)) {
			return bad('table');
		}
		return Object.freeze({
			uuid: text_(table.uuid, 'table uuid'), schema: text_(table.schema, 'table schema'), name: text_(table.name, 'table name'),
			columns: Object.freeze(table.columns.map((column: unknown) => {
				if (!isRecord(column)) {
					return bad('column');
				}
				return Object.freeze({
					uuid: text_(column.uuid, 'column uuid'), name: text_(column.name, 'column name'),
					kind: text_(column.kind, 'column kind') as TableColumnKind,
					element_kind: column.element_kind === null ? null : text_(column.element_kind, 'column element_kind') as TableColumnElementKind,
					type: text_(column.type, 'column type'),
					not_null: bool(column.not_null, 'not_null'), unique: bool(column.unique, 'unique'), searchable: bool(column.searchable, 'searchable'),
					enum_uuid: column.enum_uuid === null ? null : text_(column.enum_uuid, 'column enum_uuid'),
				});
			})),
		});
	});
	const enums = value.enums.map((entry: unknown) => isRecord(entry) && Array.isArray(entry.values)
		? Object.freeze({ uuid: text_(entry.uuid, 'enum uuid'), values: Object.freeze(entry.values.map((item: unknown) => text_(item, 'enum value'))) })
		: bad('enum'));
	const runtime = value.runtime.map((entry: unknown) => isRecord(entry) ? Object.freeze({ id: text_(entry.id, 'runtime id') }) : bad('runtime'));
	return Object.freeze({ tables: Object.freeze(tables), enums: Object.freeze(enums), runtime: Object.freeze(runtime) });
}

// #endregion

// #region Schema Diff / Migration Plan

/** 31. Schema Diff / Migration Plan classification. */
export const enum SchemaOperationClass {
	/** Recorded automatically; DDL only. */
	Safe = 'safe',
	/** Recorded with the Decision `accept`; existing data is verified when applied. */
	Conditional = 'conditional',
	/** Recorded with the Decision `drop` (target name confirmed); refused by default. */
	Destructive = 'destructive',
	/** Never recorded. */
	Rejected = 'rejected',
}

export const enum SchemaOperationKind {
	TableAdd = 'table.add',
	TableRemove = 'table.remove',
	TableRename = 'table.rename',
	TableSetSchema = 'table.set_schema',
	ColumnAdd = 'column.add',
	ColumnRemove = 'column.remove',
	ColumnRename = 'column.rename',
	ColumnNotNull = 'column.not_null',
	ColumnUnique = 'column.unique',
	ColumnSearchable = 'column.searchable',
	/** kind / element_kind change: enum -> text (Safe), text -> enum / int -> double (Conditional), any other (Rejected). */
	ColumnKind = 'column.kind',
	/** The enum value set of an enum column: values added only (Safe) or values removed (Conditional). */
	ColumnEnumValues = 'column.enum_values',
	RuntimeAdd = 'runtime.add',
}

export const enum SchemaDecision {
	Accept = 'accept',
	Drop = 'drop',
}

/** One operation of a Migration Plan. `target` is the qualified name a `drop` Decision must confirm. */
export interface ISchemaOperation {
	/** Deterministic id (`<op>:<table uuid>[:<column uuid>]`, `runtime.add:<id>`): the key of a Decision. */
	readonly id: string;
	readonly op: SchemaOperationKind;
	readonly classification: SchemaOperationClass;
	readonly table_uuid: string | null;
	readonly column_uuid: string | null;
	/** `schema.table` / `schema.table.column`: the current name, or the released name for a Remove. */
	readonly target: string;
	readonly from: string | boolean | readonly string[] | null;
	readonly to: string | boolean | readonly string[] | null;
	/** The recorded Decision (Conditional `accept`, Destructive `drop`), `null` otherwise. */
	readonly decision: SchemaDecision | null;
}

export const enum SchemaPlanWarningKind {
	/** A Remove and an Add of the same name with different uuids: not a Rename (no name inference). */
	SameNameRemoveAdd = 'same_name_remove_add',
	/** A new table selected for the Seed: the Seed is applied by the initial deploy only, not by a Migration. */
	SeedNotAppliedOnUpdate = 'seed_not_applied_on_update',
}

export interface ISchemaPlanWarning {
	readonly kind: SchemaPlanWarningKind;
	readonly target: string;
	readonly message: string;
}

/** Migration Plan of the latest release (`base`) -> the current Registry Snapshot. */
export interface ISchemaMigrationPlan {
	readonly base: { readonly seq: number; readonly uuid: string; readonly snapshot_sha256: string };
	readonly snapshot_sha256: string;
	readonly operations: readonly ISchemaOperation[];
	readonly warnings: readonly ISchemaPlanWarning[];
}

const qualified = (table: Pick<ISchemaSnapshotTable, 'schema' | 'name'>, column?: Pick<ISchemaSnapshotColumn, 'name'>) =>
	column ? `${table.schema}.${table.name}.${column.name}` : `${table.schema}.${table.name}`;

/** `kind`, or `array<element_kind>`. */
const kindShape = (column: ISchemaSnapshotColumn) => column.kind === TableColumnKind.Array ? `array<${column.element_kind}>` : column.kind;

function classifyKindChange(before: ISchemaSnapshotColumn, after: ISchemaSnapshotColumn): SchemaOperationClass | undefined {
	const shape = kindShape;
	const from = shape(before);
	const to = shape(after);
	if (from === to) {
		return undefined;
	}
	const change = `${from}->${to}`;
	if (change === 'enum->text' || change === 'array<enum>->array<text>') {
		return SchemaOperationClass.Safe;
	}
	if (change === 'text->enum' || change === 'array<text>->array<enum>' || change === 'int->double') {
		return SchemaOperationClass.Conditional;
	}
	return SchemaOperationClass.Rejected;
}

function operation(op: SchemaOperationKind, classification: SchemaOperationClass, target: string, table: string | null, column: string | null, from: ISchemaOperation['from'] = null, to: ISchemaOperation['to'] = null): ISchemaOperation {
	const id = column !== null ? `${op}:${table}:${column}` : `${op}:${table}`;
	return Object.freeze({ id, op, classification, table_uuid: table, column_uuid: column, target, from, to, decision: null });
}

/**
 * Schema Diff by UUID Identity only (7. Rename): same uuid with another name / schema = Rename / SET SCHEMA, a new uuid
 * = Add, a missing uuid = Remove. Names never pair a Remove with an Add (a same-name pair is warned). Column order
 * changes produce no operation. `seededTables` (table uuids selected for the Seed) warn for new tables.
 */
export function planSchemaMigration(
	base: { readonly seq: number; readonly uuid: string; readonly snapshot: ISchemaSnapshot; readonly snapshot_sha256: string },
	current: ISchemaSnapshot,
	seededTables: readonly string[] = [],
): ISchemaMigrationPlan {
	const operations: ISchemaOperation[] = [];
	const warnings: ISchemaPlanWarning[] = [];
	const before = new Map(base.snapshot.tables.map(table => [table.uuid, table]));
	const after = new Map(current.tables.map(table => [table.uuid, table]));
	const enumValues = (snapshot: ISchemaSnapshot) => new Map(snapshot.enums.map(entry => [entry.uuid, entry.values]));
	const beforeEnums = enumValues(base.snapshot);
	const afterEnums = enumValues(current);
	const seeded = new Set(seededTables.map(uuid => normalizeRegistryUuid(uuid)));

	for (const table of current.tables) {
		const old = before.get(table.uuid);
		if (!old) {
			operations.push(operation(SchemaOperationKind.TableAdd, SchemaOperationClass.Safe, qualified(table), table.uuid, null));
			if (seeded.has(table.uuid)) {
				warnings.push(Object.freeze({ kind: SchemaPlanWarningKind.SeedNotAppliedOnUpdate, target: qualified(table), message: `the Seed of new table '${qualified(table)}' is not applied on an update (Seed is applied by the initial deploy only)` }));
			}
			continue;
		}
		if (old.schema !== table.schema) {
			operations.push(operation(SchemaOperationKind.TableSetSchema, SchemaOperationClass.Safe, qualified(table), table.uuid, null, old.schema, table.schema));
		}
		if (old.name !== table.name) {
			operations.push(operation(SchemaOperationKind.TableRename, SchemaOperationClass.Safe, qualified(table), table.uuid, null, old.name, table.name));
		}
		const oldColumns = new Map(old.columns.map(column => [column.uuid, column]));
		const newColumns = new Set(table.columns.map(column => column.uuid));
		for (const column of table.columns) {
			const previous = oldColumns.get(column.uuid);
			const target = qualified(table, column);
			if (!previous) {
				operations.push(operation(SchemaOperationKind.ColumnAdd, column.not_null ? SchemaOperationClass.Conditional : SchemaOperationClass.Safe, target, table.uuid, column.uuid, null, column.type));
				continue;
			}
			if (previous.name !== column.name) {
				operations.push(operation(SchemaOperationKind.ColumnRename, SchemaOperationClass.Safe, target, table.uuid, column.uuid, previous.name, column.name));
			}
			const kindChange = classifyKindChange(previous, column);
			if (kindChange !== undefined) {
				operations.push(operation(SchemaOperationKind.ColumnKind, kindChange, target, table.uuid, column.uuid, kindShape(previous), kindShape(column)));
			} else if (previous.enum_uuid !== null && column.enum_uuid !== null) {
				// Same enum kind: compare the value sets the column accepted and accepts.
				const was = beforeEnums.get(previous.enum_uuid) ?? [];
				const is = afterEnums.get(column.enum_uuid) ?? [];
				const removed = was.filter(value => !is.includes(value));
				const added = is.filter(value => !was.includes(value));
				if (removed.length > 0 || added.length > 0) {
					operations.push(operation(SchemaOperationKind.ColumnEnumValues, removed.length > 0 ? SchemaOperationClass.Conditional : SchemaOperationClass.Safe, target, table.uuid, column.uuid, Object.freeze([...was]), Object.freeze([...is])));
				}
			}
			if (previous.not_null !== column.not_null) {
				operations.push(operation(SchemaOperationKind.ColumnNotNull, column.not_null ? SchemaOperationClass.Conditional : SchemaOperationClass.Safe, target, table.uuid, column.uuid, previous.not_null, column.not_null));
			}
			if (previous.unique !== column.unique) {
				operations.push(operation(SchemaOperationKind.ColumnUnique, column.unique ? SchemaOperationClass.Conditional : SchemaOperationClass.Safe, target, table.uuid, column.uuid, previous.unique, column.unique));
			}
			if (previous.searchable !== column.searchable) {
				operations.push(operation(SchemaOperationKind.ColumnSearchable, SchemaOperationClass.Safe, target, table.uuid, column.uuid, previous.searchable, column.searchable));
			}
		}
		for (const previous of old.columns) {
			if (!newColumns.has(previous.uuid)) {
				operations.push(operation(SchemaOperationKind.ColumnRemove, SchemaOperationClass.Destructive, qualified(old, previous), table.uuid, previous.uuid));
				if (table.columns.some(column => column.name === previous.name)) {
					warnings.push(Object.freeze({ kind: SchemaPlanWarningKind.SameNameRemoveAdd, target: qualified(table, previous), message: `column '${qualified(table, previous)}' is removed and a different column of the same name is added (different uuid: not a rename)` }));
				}
			}
		}
	}
	for (const old of base.snapshot.tables) {
		if (!after.has(old.uuid)) {
			operations.push(operation(SchemaOperationKind.TableRemove, SchemaOperationClass.Destructive, qualified(old), old.uuid, null));
			if (current.tables.some(table => table.schema === old.schema && table.name === old.name)) {
				warnings.push(Object.freeze({ kind: SchemaPlanWarningKind.SameNameRemoveAdd, target: qualified(old), message: `table '${qualified(old)}' is removed and a different table of the same name is added (different uuid: not a rename)` }));
			}
		}
	}
	const runtimeBefore = new Set(base.snapshot.runtime.map(entry => entry.id));
	for (const entry of current.runtime) {
		if (!runtimeBefore.has(entry.id)) {
			const id = `${SchemaOperationKind.RuntimeAdd}:${entry.id}`;
			operations.push(Object.freeze({ id, op: SchemaOperationKind.RuntimeAdd, classification: SchemaOperationClass.Safe, table_uuid: null, column_uuid: null, target: entry.id, from: null, to: null, decision: null }));
		}
	}
	// Core owned tables are never removed or changed by a Migration (no operation for a runtime id that is gone).
	return Object.freeze({
		base: Object.freeze({ seq: base.seq, uuid: base.uuid, snapshot_sha256: base.snapshot_sha256 }),
		snapshot_sha256: getSchemaSnapshotSha256(current),
		operations: Object.freeze(operations),
		warnings: Object.freeze(warnings),
	});
}

/** The operations of a Plan that block an automatic record. */
export interface ISchemaPlanAssessment {
	readonly rejected: readonly ISchemaOperation[];
	/** Conditional / Destructive operations without their Decision. */
	readonly undecided: readonly ISchemaOperation[];
	/** Only Safe operations: the Build command records it automatically. */
	readonly safeOnly: boolean;
}

function isDecided(operation: ISchemaOperation): boolean {
	return operation.classification === SchemaOperationClass.Conditional ? operation.decision === SchemaDecision.Accept
		: operation.classification === SchemaOperationClass.Destructive ? operation.decision === SchemaDecision.Drop
			: operation.classification === SchemaOperationClass.Safe;
}

export function assessSchemaMigrationPlan(plan: ISchemaMigrationPlan): ISchemaPlanAssessment {
	return Object.freeze({
		rejected: Object.freeze(plan.operations.filter(operation => operation.classification === SchemaOperationClass.Rejected)),
		undecided: Object.freeze(plan.operations.filter(operation => operation.classification !== SchemaOperationClass.Rejected && !isDecided(operation))),
		safeOnly: plan.operations.every(operation => operation.classification === SchemaOperationClass.Safe),
	});
}

/** A user Decision of one operation: `accept` (Conditional) or `drop` with the confirmed target name (Destructive). */
export type ISchemaOperationDecision =
	| { readonly decision: SchemaDecision.Accept }
	| { readonly decision: SchemaDecision.Drop; readonly confirm: string };

/**
 * Applies explicit Decisions (keyed by operation id). A Decision must name an operation of the Plan and match its
 * classification; a `drop` must confirm the exact target name. Rejected operations cannot be decided.
 */
export function applySchemaDecisions(plan: ISchemaMigrationPlan, decisions: Readonly<Record<string, ISchemaOperationDecision>>): ISchemaMigrationPlan {
	const errors: string[] = [];
	const ids = new Set(plan.operations.map(operation => operation.id));
	for (const id of Object.keys(decisions).sort()) {
		if (!ids.has(id)) {
			errors.push(`Decision '${id}' does not name an operation of the Migration Plan`);
		}
	}
	const operations = plan.operations.map(operation => {
		const decision = Object.prototype.hasOwnProperty.call(decisions, operation.id) ? decisions[operation.id] : undefined;
		if (decision === undefined) {
			return operation;
		}
		if (operation.classification === SchemaOperationClass.Conditional && decision.decision === SchemaDecision.Accept) {
			return Object.freeze({ ...operation, decision: SchemaDecision.Accept });
		}
		if (operation.classification === SchemaOperationClass.Destructive && decision.decision === SchemaDecision.Drop) {
			if (decision.confirm !== operation.target) {
				errors.push(`Decision 'drop' of '${operation.id}' must confirm the name '${operation.target}'`);
				return operation;
			}
			return Object.freeze({ ...operation, decision: SchemaDecision.Drop });
		}
		errors.push(`Decision '${decision.decision}' does not apply to the ${operation.classification} operation '${operation.id}'`);
		return operation;
	});
	if (errors.length > 0) {
		throw new SchemaReleaseError('the Decisions are invalid', errors);
	}
	return Object.freeze({ ...plan, operations: Object.freeze(operations) });
}

/** Human readable lines of a Plan (Build Log / diagnostics). No uuid-only lines, no data values. */
export function describeSchemaMigrationPlan(plan: ISchemaMigrationPlan): readonly string[] {
	const lines = plan.operations.map(operation => {
		const change = operation.from !== null || operation.to !== null ? ` (${JSON.stringify(operation.from)} -> ${JSON.stringify(operation.to)})` : '';
		const decision = operation.decision !== null ? ` [${operation.decision}]` : '';
		return `${operation.classification}: ${operation.op} ${operation.target}${change}${decision}`;
	});
	return Object.freeze([...lines, ...plan.warnings.map(warning => `warning: ${warning.message}`)]);
}

// #endregion

// #region Migration SQL Generate

const DOLLAR_TAG = '$pae_check$';

function sqlText(value: string): string {
	if (value.includes('\0')) {
		throw new SchemaReleaseError('a name or enum value contains NUL');
	}
	return `'${value.replace(/'/g, `''`)}'`;
}

function qualifiedSql(table: Pick<ISchemaSnapshotTable, 'schema' | 'name'>): string {
	return `${quoteIdentifier(table.schema)}.${quoteIdentifier(table.name)}`;
}

function temporaryName(uuid: string): string {
	return `pae_tmp_${uuid.replace(/-/g, '')}`;
}

function asPostgresqlColumn(column: ISchemaSnapshotColumn): IPostgresqlColumn {
	return { name: column.name, type: column.type, kind: column.kind, elementKind: column.element_kind, notNull: column.not_null, searchable: column.searchable, unique: column.unique, registryUuid: column.uuid };
}

function asPostgresqlTable(table: ISchemaSnapshotTable): IPostgresqlTable {
	return {
		registryUuid: table.uuid, schema: table.schema, name: table.name,
		columns: [{ name: 'uuid', type: 'UUID', kind: TableColumnKind.Uuid, elementKind: null, notNull: true, searchable: false, unique: false, registryUuid: undefined }, ...table.columns.map(asPostgresqlColumn)],
	};
}

/** A `DO` block that counts violating rows and aborts (table / column / count only, never values). */
function verificationBlock(count: string, table: ISchemaSnapshotTable, column: ISchemaSnapshotColumn, reason: string): string {
	const body = [
		`DO ${DOLLAR_TAG}`,
		'DECLARE violations bigint;',
		'BEGIN',
		`\tSELECT COUNT(*) INTO violations FROM ${qualifiedSql(table)} WHERE ${count};`,
		'\tIF violations > 0 THEN',
		`\t\tRAISE EXCEPTION 'Schema Migration: %.% has % row(s) %', ${sqlText(`${table.schema}.${table.name}`)}, ${sqlText(column.name)}, violations, ${sqlText(reason)};`,
		'\tEND IF;',
		'END',
		`${DOLLAR_TAG};`,
	].join('\n');
	if (body.split(DOLLAR_TAG).length !== 3) {
		throw new SchemaReleaseError(`a name or enum value of '${table.name}.${column.name}' contains '${DOLLAR_TAG}'`);
	}
	return body;
}

function enumVerification(table: ISchemaSnapshotTable, column: ISchemaSnapshotColumn, values: readonly string[]): string {
	const set = `ARRAY[${values.map(sqlText).join(', ')}]::TEXT[]`;
	const name = quoteIdentifier(column.name);
	const count = column.kind === TableColumnKind.Array
		? `EXISTS (SELECT 1 FROM unnest(${name}) AS element(value) WHERE element.value IS NOT NULL AND NOT (element.value = ANY (${set})))`
		: `${name} IS NOT NULL AND NOT (${name} = ANY (${set}))`;
	return verificationBlock(count, table, column, 'with a value outside the enum value set');
}

const MAX_SAFE_DOUBLE_INTEGER = '9007199254740992';

/**
 * Migration SQL of a decided Plan (frozen in `schema_release.migration_sql`). The Runner applies it inside its
 * transaction, so the SQL has no BEGIN / COMMIT:
 *
 * ```text
 * 1. Conditional verification (released names): enum value set (array per element) and |int| <= 2^53
 * 2. Destructive: DROP COLUMN, DROP TABLE
 * 3. CREATE SCHEMA of moved / added tables; table SET SCHEMA / RENAME, column RENAME (temporary names when a target is taken)
 * 4. Required Runtime Schema Add, Table Add (CREATE TABLE / PRIMARY KEY / UNIQUE / INDEX), Column Add
 * 5. Column changes: TYPE (int -> double), NOT NULL, UNIQUE, INDEX
 * ```
 *
 * NOT NULL / UNIQUE rely on PostgreSQL's own validation. The SQL depends only on the two Snapshots and the Plan.
 */
export function generateSchemaMigrationSql(base: ISchemaSnapshot, current: ISchemaSnapshot, plan: ISchemaMigrationPlan, runtime: readonly IRequiredRuntimeTable[] = postgresqlRequiredRuntimeSchema): string {
	const assessment = assessSchemaMigrationPlan(plan);
	if (assessment.rejected.length > 0 || assessment.undecided.length > 0) {
		throw new SchemaReleaseError('the Migration Plan has Rejected or undecided operations', [...assessment.rejected, ...assessment.undecided].map(operation => `${operation.classification}: ${operation.op} ${operation.target}`));
	}
	const before = new Map(base.tables.map(table => [table.uuid, table]));
	const after = new Map(current.tables.map(table => [table.uuid, table]));
	const afterEnums = new Map(current.enums.map(entry => [entry.uuid, entry.values]));
	const byOp = (kind: SchemaOperationKind) => plan.operations.filter(operation => operation.op === kind);
	const column = (snapshot: Map<string, ISchemaSnapshotTable>, operation: ISchemaOperation) => {
		const table = snapshot.get(operation.table_uuid!)!;
		return { table, column: table.columns.find(candidate => candidate.uuid === operation.column_uuid)! };
	};
	const statements: string[] = [];

	// 1. Conditional verification against the released physical names, before any change.
	for (const operation of plan.operations) {
		if (operation.op === SchemaOperationKind.ColumnKind && operation.classification === SchemaOperationClass.Conditional) {
			const released = column(before, operation);
			const target = column(after, operation).column;
			if (target.kind === TableColumnKind.Double) {
				const name = quoteIdentifier(released.column.name);
				statements.push(verificationBlock(`${name} > ${MAX_SAFE_DOUBLE_INTEGER} OR ${name} < -${MAX_SAFE_DOUBLE_INTEGER}`, released.table, released.column, `with |value| > 2^53`));
			} else {
				statements.push(enumVerification(released.table, released.column, afterEnums.get(target.enum_uuid!) ?? []));
			}
		} else if (operation.op === SchemaOperationKind.ColumnEnumValues && operation.classification === SchemaOperationClass.Conditional) {
			const released = column(before, operation);
			const target = column(after, operation).column;
			statements.push(enumVerification(released.table, released.column, afterEnums.get(target.enum_uuid!) ?? []));
		}
	}

	// 2. Destructive (released names; a removed table drops its columns, constraints and indexes).
	for (const operation of byOp(SchemaOperationKind.ColumnRemove)) {
		const released = column(before, operation);
		statements.push(`ALTER TABLE ${qualifiedSql(released.table)} DROP COLUMN ${quoteIdentifier(released.column.name)};`);
	}
	for (const operation of byOp(SchemaOperationKind.TableRemove)) {
		statements.push(`DROP TABLE ${qualifiedSql(before.get(operation.table_uuid!)!)};`);
	}

	// 3. Namespace / Rename.
	const created = new Set(base.tables.map(table => table.schema));
	const ensureSchema = (schema: string) => {
		if (!created.has(schema)) {
			created.add(schema);
			statements.push(`CREATE SCHEMA IF NOT EXISTS ${quoteIdentifier(schema)};`);
		}
	};
	const moved = current.tables.filter(table => {
		const old = before.get(table.uuid);
		return old !== undefined && (old.schema !== table.schema || old.name !== table.name);
	});
	const surviving = base.tables.filter(table => after.has(table.uuid));
	const occupiedBy = (schema: string, name: string, self: string) => surviving.some(table => table.uuid !== self && table.schema === schema && table.name === name);
	const tableCycle = moved.some(table => {
		const old = before.get(table.uuid)!;
		return occupiedBy(table.schema, table.name, table.uuid) || (old.schema !== table.schema && old.name !== table.name && occupiedBy(table.schema, old.name, table.uuid));
	});
	for (const table of moved) {
		ensureSchema(table.schema);
	}
	if (tableCycle) {
		// A target is held by another moving table (e.g. A <-> B): every moved table goes through a temporary name.
		for (const table of moved) {
			const old = before.get(table.uuid)!;
			statements.push(`ALTER TABLE ${qualifiedSql(old)} RENAME TO ${quoteIdentifier(temporaryName(table.uuid))};`);
		}
		for (const table of moved) {
			const old = before.get(table.uuid)!;
			if (old.schema !== table.schema) {
				statements.push(`ALTER TABLE ${quoteIdentifier(old.schema)}.${quoteIdentifier(temporaryName(table.uuid))} SET SCHEMA ${quoteIdentifier(table.schema)};`);
			}
		}
		for (const table of moved) {
			statements.push(`ALTER TABLE ${quoteIdentifier(table.schema)}.${quoteIdentifier(temporaryName(table.uuid))} RENAME TO ${quoteIdentifier(table.name)};`);
		}
	} else {
		for (const table of moved) {
			const old = before.get(table.uuid)!;
			if (old.schema !== table.schema) {
				statements.push(`ALTER TABLE ${qualifiedSql(old)} SET SCHEMA ${quoteIdentifier(table.schema)};`);
			}
			if (old.name !== table.name) {
				statements.push(`ALTER TABLE ${quoteIdentifier(table.schema)}.${quoteIdentifier(old.name)} RENAME TO ${quoteIdentifier(table.name)};`);
			}
		}
	}
	for (const table of current.tables) {
		const old = before.get(table.uuid);
		if (!old) {
			continue;
		}
		const released = new Map(old.columns.map(entry => [entry.uuid, entry]));
		const renamed = table.columns.filter(entry => released.has(entry.uuid) && released.get(entry.uuid)!.name !== entry.name);
		if (renamed.length === 0) {
			continue;
		}
		const kept = old.columns.filter(entry => table.columns.some(candidate => candidate.uuid === entry.uuid));
		const columnCycle = renamed.some(entry => kept.some(other => other.uuid !== entry.uuid && other.name === entry.name));
		const name = qualifiedSql(table);
		if (columnCycle) {
			for (const entry of renamed) {
				statements.push(`ALTER TABLE ${name} RENAME COLUMN ${quoteIdentifier(released.get(entry.uuid)!.name)} TO ${quoteIdentifier(temporaryName(entry.uuid))};`);
			}
			for (const entry of renamed) {
				statements.push(`ALTER TABLE ${name} RENAME COLUMN ${quoteIdentifier(temporaryName(entry.uuid))} TO ${quoteIdentifier(entry.name)};`);
			}
		} else {
			for (const entry of renamed) {
				statements.push(`ALTER TABLE ${name} RENAME COLUMN ${quoteIdentifier(released.get(entry.uuid)!.name)} TO ${quoteIdentifier(entry.name)};`);
			}
		}
	}

	// 4. Add.
	const runtimeDdl = new Map(runtime.map(entry => [entry.id, entry.ddl]));
	for (const operation of byOp(SchemaOperationKind.RuntimeAdd)) {
		const ddl = runtimeDdl.get(operation.target);
		if (ddl === undefined) {
			throw new SchemaReleaseError(`the Required Runtime Schema has no DDL for '${operation.target}'`);
		}
		statements.push(ddl.trim());
	}
	const added = byOp(SchemaOperationKind.TableAdd).map(operation => after.get(operation.table_uuid!)!);
	if (added.length > 0) {
		for (const table of added) {
			ensureSchema(table.schema);
		}
		statements.push(generatePostgresqlDdl({ schemas: [], tables: added.map(asPostgresqlTable) }).trim());
	}
	for (const operation of byOp(SchemaOperationKind.ColumnAdd)) {
		const { table, column: entry } = column(after, operation);
		statements.push(`ALTER TABLE ${qualifiedSql(table)} ADD COLUMN ${quoteIdentifier(entry.name)} ${entry.type}${entry.not_null ? ' NOT NULL' : ''};`);
		if (entry.unique) {
			statements.push(`ALTER TABLE ${qualifiedSql(table)} ADD CONSTRAINT ${quoteIdentifier(getPostgresqlUniqueConstraintName(asPostgresqlTable(table), asPostgresqlColumn(entry)))} UNIQUE (${quoteIdentifier(entry.name)});`);
		}
		if (entry.searchable) {
			statements.push(`CREATE INDEX ${quoteIdentifier(getPostgresqlIndexName(asPostgresqlTable(table), asPostgresqlColumn(entry)))} ON ${qualifiedSql(table)} (${quoteIdentifier(entry.name)});`);
		}
	}

	// 5. Column changes (current names).
	for (const operation of plan.operations) {
		if (operation.column_uuid === null || operation.op === SchemaOperationKind.ColumnAdd || operation.op === SchemaOperationKind.ColumnRemove) {
			continue;
		}
		const { table, column: entry } = column(after, operation);
		const name = qualifiedSql(table);
		const columnName = quoteIdentifier(entry.name);
		switch (operation.op) {
			case SchemaOperationKind.ColumnKind:
				// enum <-> text keeps TEXT / TEXT[]; only int -> double changes the physical type.
				if (column(before, operation).column.type !== entry.type) {
					statements.push(`ALTER TABLE ${name} ALTER COLUMN ${columnName} TYPE ${entry.type};`);
				}
				break;
			case SchemaOperationKind.ColumnNotNull:
				statements.push(`ALTER TABLE ${name} ALTER COLUMN ${columnName} ${entry.not_null ? 'SET' : 'DROP'} NOT NULL;`);
				break;
			case SchemaOperationKind.ColumnUnique: {
				const constraint = quoteIdentifier(getPostgresqlUniqueConstraintName(asPostgresqlTable(table), asPostgresqlColumn(entry)));
				statements.push(entry.unique ? `ALTER TABLE ${name} ADD CONSTRAINT ${constraint} UNIQUE (${columnName});` : `ALTER TABLE ${name} DROP CONSTRAINT ${constraint};`);
				break;
			}
			case SchemaOperationKind.ColumnSearchable: {
				const index = quoteIdentifier(getPostgresqlIndexName(asPostgresqlTable(table), asPostgresqlColumn(entry)));
				statements.push(entry.searchable ? `CREATE INDEX ${index} ON ${name} (${columnName});` : `DROP INDEX ${quoteIdentifier(table.schema)}.${index};`);
				break;
			}
			default:
				break;
		}
	}

	const header = [
		'-- Primitive App Editor Schema Migration (App Editer.md 31. PostgreSQL Schema Migration)',
		`-- from release ${plan.base.seq} snapshot ${plan.base.snapshot_sha256}`,
		`-- to snapshot ${plan.snapshot_sha256}`,
	].join('\n');
	return `${[header, ...statements].join('\n\n')}\n`;
}

// #endregion

// #region schema_release storage

/** `registry.schema_release` (Editor Built-in DDL 014): append-only Schema Release history. */
export const schemaReleaseTable = Object.freeze({ schema: REGISTRY_SCHEMA, table: 'schema_release' } as const);

export const schemaReleasePhysicalTable = corePhysicalTableNameResolver.resolve(schemaReleaseTable.schema, schemaReleaseTable.table);

export interface ISchemaRelease {
	/** 1, 2, ... (1 = baseline). */
	readonly seq: number;
	readonly uuid: string;
	/** UTC ISO 8601. */
	readonly created_at: string;
	readonly snapshot: ISchemaSnapshot;
	readonly snapshot_sha256: string;
	/** Migration Plan with the Decisions; `undefined` for the baseline (stored as `{}`). */
	readonly plan: ISchemaMigrationPlan | undefined;
	/** Frozen Migration SQL; empty for the baseline. */
	readonly migration_sql: string;
	readonly migration_sha256: string;
}

const schemaReleaseColumns = ['seq', 'uuid', 'created_at', 'snapshot', 'snapshot_sha256', 'plan', 'migration_sql', 'migration_sha256'] as const;

function decodeSchemaRelease(row: ProjectSqliteRow): ISchemaRelease {
	const snapshotText = String(row.snapshot);
	const sha = String(row.snapshot_sha256);
	if (sha256OfText(snapshotText) !== sha) {
		throw new SchemaReleaseError(`release ${row.seq}: the stored snapshot does not match its snapshot_sha256`);
	}
	const migration = String(row.migration_sql);
	if (sha256OfText(migration) !== String(row.migration_sha256)) {
		throw new SchemaReleaseError(`release ${row.seq}: the stored migration_sql does not match its migration_sha256`);
	}
	const plan = JSON.parse(String(row.plan)) as ISchemaMigrationPlan | Record<string, never>;
	return Object.freeze({
		seq: Number(row.seq),
		uuid: String(row.uuid),
		created_at: String(row.created_at),
		snapshot: parseSchemaSnapshot(snapshotText),
		snapshot_sha256: sha,
		plan: Object.keys(plan).length === 0 ? undefined : plan as ISchemaMigrationPlan,
		migration_sql: migration,
		migration_sha256: String(row.migration_sha256),
	});
}

/** Every Schema Release in seq order (checksums verified). */
export async function readSchemaReleases(statements: IProjectSqliteStatements): Promise<readonly ISchemaRelease[]> {
	assertProjectSqliteAccess(ProjectSqliteAccessor.Authoring);
	const rows = await statements.all(`SELECT ${schemaReleaseColumns.map(quoteIdentifier).join(', ')} FROM ${quoteIdentifier(schemaReleasePhysicalTable)} ORDER BY "seq"`);
	const releases = rows.map(decodeSchemaRelease);
	releases.forEach((release, index) => {
		if (release.seq !== index + 1) {
			throw new SchemaReleaseError(`schema_release is not contiguous at seq ${release.seq}`);
		}
	});
	return Object.freeze(releases);
}

/** The latest Schema Release, `undefined` when none is recorded. */
export async function readLatestSchemaRelease(statements: IProjectSqliteStatements): Promise<ISchemaRelease | undefined> {
	assertProjectSqliteAccess(ProjectSqliteAccessor.Authoring);
	const row = await statements.get(`SELECT ${schemaReleaseColumns.map(quoteIdentifier).join(', ')} FROM ${quoteIdentifier(schemaReleasePhysicalTable)} ORDER BY "seq" DESC LIMIT 1`);
	return row ? decodeSchemaRelease(row) : undefined;
}

/** The only write to `schema_release`: one INSERT (append-only; the DDL rejects UPDATE / DELETE). */
export async function insertSchemaRelease(statements: IProjectSqliteStatements, release: ISchemaRelease): Promise<void> {
	assertProjectSqliteAccess(ProjectSqliteAccessor.Authoring);
	await statements.run(
		`INSERT INTO ${quoteIdentifier(schemaReleasePhysicalTable)} (${schemaReleaseColumns.map(quoteIdentifier).join(', ')}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		[release.seq, release.uuid, release.created_at, serializeSchemaSnapshot(release.snapshot), release.snapshot_sha256, release.plan ? canonicalJson(release.plan) : '{}', release.migration_sql, release.migration_sha256],
	);
}

// #endregion

// #region Schema Release Record

export const enum SchemaReleaseRecordMode {
	/** The Build command: baseline or a Safe-only diff only. */
	Build = 'build',
	/** An explicit record with the user's Decisions (Build / Export Configuration Surface). */
	Decided = 'decided',
}

export interface ISchemaReleaseRecordRequest {
	readonly mode: SchemaReleaseRecordMode;
	readonly decisions?: Readonly<Record<string, ISchemaOperationDecision>>;
	/** Table uuids selected for the Seed (Plan warning for new tables). */
	readonly seededTables?: readonly string[];
}

export interface ISchemaReleaseRecordResult {
	/** `recorded`: one release appended; `current`: the latest release already matches the Registry. */
	readonly status: 'recorded' | 'current';
	readonly release: ISchemaRelease;
	/** The Plan of the appended release; `undefined` for the baseline and for `current`. */
	readonly plan: ISchemaMigrationPlan | undefined;
}

/**
 * Prepares the release to append (pure; the Registry Service runs it inside its transaction):
 *
 * ```text
 * no release                              -> baseline (seq 1, plan {}, empty SQL)
 * Snapshot equals the latest release       -> current (nothing appended)
 * Rejected operation                      -> SchemaReleaseError (never recorded)
 * Build mode with Conditional / Destructive -> SchemaReleaseError (Decisions required)
 * Decided mode                            -> Decisions applied; any undecided operation -> SchemaReleaseError
 * otherwise                               -> next seq with the frozen Migration SQL
 * ```
 */
export function prepareSchemaRelease(
	latest: ISchemaRelease | undefined,
	current: ISchemaSnapshot,
	request: ISchemaReleaseRecordRequest,
	identity: { readonly uuid: string; readonly createdAt: string },
): ISchemaReleaseRecordResult {
	const sha = getSchemaSnapshotSha256(current);
	const release = (seq: number, plan: ISchemaMigrationPlan | undefined, sql: string): ISchemaRelease => Object.freeze({
		seq, uuid: normalizeRegistryUuid(identity.uuid), created_at: identity.createdAt, snapshot: current, snapshot_sha256: sha, plan, migration_sql: sql, migration_sha256: sha256OfText(sql),
	});
	if (!isRegistryUuid(identity.uuid)) {
		throw new SchemaReleaseError(`release uuid '${identity.uuid}' is not a UUID`);
	}
	if (!latest) {
		if (request.decisions && Object.keys(request.decisions).length > 0) {
			throw new SchemaReleaseError('the baseline release takes no Decisions');
		}
		return Object.freeze({ status: 'recorded', release: release(1, undefined, ''), plan: undefined });
	}
	if (latest.snapshot_sha256 === sha) {
		return Object.freeze({ status: 'current', release: latest, plan: undefined });
	}
	let plan = planSchemaMigration(latest, current, request.seededTables);
	if (request.mode === SchemaReleaseRecordMode.Decided) {
		plan = applySchemaDecisions(plan, request.decisions ?? {});
	} else if (request.decisions && Object.keys(request.decisions).length > 0) {
		throw new SchemaReleaseError('the Build command records without Decisions');
	}
	const assessment = assessSchemaMigrationPlan(plan);
	if (assessment.rejected.length > 0) {
		throw new SchemaReleaseError('the Migration Plan has Rejected operations; change the Registry (add a new column and migrate the data in the Application) before recording', assessment.rejected.map(operation => `rejected: ${operation.op} ${operation.target} (${JSON.stringify(operation.from)} -> ${JSON.stringify(operation.to)})`));
	}
	if (assessment.undecided.length > 0) {
		throw new SchemaReleaseError(request.mode === SchemaReleaseRecordMode.Build
			? 'the Migration Plan has Conditional / Destructive operations; record the release with explicit Decisions before Build'
			: 'the Migration Plan has operations without a Decision', assessment.undecided.map(operation => `${operation.classification}: ${operation.op} ${operation.target} needs '${operation.classification === SchemaOperationClass.Conditional ? SchemaDecision.Accept : SchemaDecision.Drop}'`));
	}
	return Object.freeze({ status: 'recorded', release: release(latest.seq + 1, plan, generateSchemaMigrationSql(latest.snapshot, current, plan)), plan });
}

// #endregion

// #region Schema Release Validate

/**
 * Schema Release Validate (31. Build Validation, PostgreSQL Web Application Output): the current Registry Snapshot must
 * equal the latest release after the Build command's automatic record. With no release (baseline) or a Safe-only diff
 * the Build command records first, so it passes; Conditional / Destructive without Decisions or Rejected reject.
 */
export function validateSchemaRelease(tables: readonly ITableRegistryEntry[], enums: readonly IEnumRegistryEntry[], latest: Pick<ISchemaRelease, 'seq' | 'uuid' | 'snapshot' | 'snapshot_sha256'> | undefined): void {
	let current: ISchemaSnapshot;
	try {
		current = createSchemaSnapshot(tables, enums);
	} catch (error) {
		throw error instanceof PostgresqlProjectionError ? new SchemaReleaseError(error.message) : error;
	}
	if (!latest || latest.snapshot_sha256 === getSchemaSnapshotSha256(current)) {
		return;
	}
	const plan = planSchemaMigration(latest, current);
	const assessment = assessSchemaMigrationPlan(plan);
	if (assessment.rejected.length > 0 || assessment.undecided.length > 0) {
		throw new SchemaReleaseError(
			`the Registry differs from Schema Release ${latest.seq} by operations the Build command does not record (record the release with Decisions; Rejected operations need a Registry change)`,
			[...assessment.rejected, ...assessment.undecided].map(operation => `${operation.classification}: ${operation.op} ${operation.target}`),
		);
	}
}

// #endregion

// #region Build command

/** The Registry Service operation the Build command uses (structural, so this module does not import the Service). */
export interface ISchemaReleaseRecorder {
	recordSchemaRelease(request: ISchemaReleaseRecordRequest): Promise<ISchemaReleaseRecordResult>;
}

/** Build Log sink of the Build command (`error` for a refused record). */
export type SchemaReleaseBuildLog = (text: string, severity: 'info' | 'warning' | 'error') => void;

/**
 * The Build command's record before Build (31. PostgreSQL Schema Migration), for the PostgreSQL Web Application
 * Output only: no release -> baseline, Safe-only diff -> next seq (Plan written to the Build Log), equal -> nothing.
 * Conditional / Destructive without Decisions and Rejected are refused (logged, rethrown): the Build must not run.
 */
export async function recordBuildSchemaRelease(
	recorder: ISchemaReleaseRecorder,
	configuration: { readonly build_target: string; readonly seed_data: { readonly include: boolean; readonly raw_data: { readonly tables: readonly string[] } } },
	log: SchemaReleaseBuildLog,
): Promise<ISchemaReleaseRecordResult | undefined> {
	if (configuration.build_target !== POSTGRESQL_WEB_APPLICATION_OUTPUT) {
		return undefined;
	}
	let result: ISchemaReleaseRecordResult;
	try {
		result = await recorder.recordSchemaRelease({ mode: SchemaReleaseRecordMode.Build, seededTables: configuration.seed_data.include ? configuration.seed_data.raw_data.tables : [] });
	} catch (error) {
		log(error instanceof Error ? error.message : String(error), 'error');
		throw error;
	}
	const { release, plan } = result;
	if (result.status === 'current') {
		log(`Schema Release ${release.seq} matches the Registry (no new release).`, 'info');
	} else if (!plan) {
		log(`Schema Release ${release.seq} (baseline) recorded: snapshot ${release.snapshot_sha256}.`, 'info');
	} else {
		log(`Schema Release ${release.seq} recorded (from release ${plan.base.seq}): snapshot ${release.snapshot_sha256}, migration ${release.migration_sha256}.`, 'info');
		for (const line of describeSchemaMigrationPlan(plan)) {
			log(`  ${line}`, line.startsWith('warning:') ? 'warning' : 'info');
		}
	}
	return result;
}

// #endregion
