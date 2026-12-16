/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - PostgreSQL schema and seed projection (build.postgresql)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. PostgreSQL Web Application Output)
 *--------------------------------------------------------------------------------------------*/

import { ApplicationOutputProjection, IApplicationOutput } from './applicationOutput.js';
import { IBuildRawDataTable } from './buildValidation.js';
import { POSTGRESQL_WEB_APPLICATION_OUTPUT } from './buildTarget.js';
import { expandRegistryPhysicalSchema, RegistryServiceError } from './registryPhysicalExpansion.js';
import { isRegistryUuid, normalizeRegistryUuid } from './registryIdentity.js';
import { quoteIdentifier } from './projectSqlite.js';
import { EnumRegistryIndex, IEnumRegistryEntry, isEnumColumnValue } from './enumRegistry.js';
import { compareTableRegistryOrder, isEnumRegistryColumn, isTableColumnValue, ITableRegistryColumn, ITableRegistryEntry, normalizeTimestampUtc, TableColumnElementKind, TableColumnKind } from './tableRegistry.js';

/**
 * `Registry -> Registry Resolve -> Logical Namespace Resolve -> Table / Column Resolve -> Kind
 * Dispatch -> PostgreSQL DDL Generate -> 001_init_postgresql.sql` and
 * `Raw Data -> Build Target Filter -> Value / Relation Resolve -> PostgreSQL DML Generate ->
 * 002_seed_data.sql`.
 *
 * The PostgreSQL Physical Schema is a Build Projection of the Registry (`Registry = Authority`).
 * It is never read back into the Registry, and project.sqlite is never used as Runtime Storage.
 * Relation / enum references are Logical (no physical foreign key), so the DDL has no `FOREIGN KEY`.
 */

// #region Errors

export const enum PostgresqlProjectionStage {
	RegistryResolve = 'Registry Resolve',
	LogicalNamespaceResolve = 'Logical Namespace Resolve',
	TableColumnResolve = 'Table / Column Resolve',
	KindDispatch = 'Kind Dispatch',
	ValueRelationResolve = 'Value / Relation Resolve',
	/** 31. PostgreSQL Schema Migration: the recorded Schema Releases the Output carries. */
	SchemaHistory = 'Schema History',
}

export class PostgresqlProjectionError extends Error {
	constructor(readonly stage: PostgresqlProjectionStage, message: string) {
		super(`Primitive App Editor PostgreSQL projection (${stage}): ${message}`);
		this.name = 'PostgresqlProjectionError';
	}
}

// #endregion

// #region Kind Dispatch

/**
 * Kind Dispatch table: every scalar / json `table_registry` kind (8. kind) to its PostgreSQL column type.
 * `array` is `<element_kind type>[]` ({@link dispatchPostgresqlColumnType}; enum elements are `TEXT[]`).
 */
export const postgresqlKindTypes: Readonly<Record<Exclude<TableColumnKind, TableColumnKind.Array>, string>> = Object.freeze({
	[TableColumnKind.Uuid]: 'UUID',
	[TableColumnKind.Text]: 'TEXT',
	[TableColumnKind.Int]: 'BIGINT',
	[TableColumnKind.Double]: 'DOUBLE PRECISION',
	[TableColumnKind.Bool]: 'BOOLEAN',
	[TableColumnKind.Date]: 'DATE',
	[TableColumnKind.Timestamp]: 'TIMESTAMPTZ',
	[TableColumnKind.Enum]: 'TEXT',
	[TableColumnKind.Json]: 'JSONB',
} satisfies Record<Exclude<TableColumnKind, TableColumnKind.Array>, string>);

/** Kind Dispatch of a column: its kind's type, or `<element_kind type>[]` for `kind: array` (31. PostgreSQL DDL). */
export function dispatchPostgresqlColumnType(column: { readonly kind: TableColumnKind; readonly element_kind?: TableColumnElementKind | null }): string {
	if (column.kind === TableColumnKind.Array) {
		const element = column.element_kind;
		if (element === null || element === undefined || !Object.prototype.hasOwnProperty.call(postgresqlKindTypes, element) || (element as TableColumnKind) === TableColumnKind.Json) {
			throw new PostgresqlProjectionError(PostgresqlProjectionStage.KindDispatch, `kind 'array' has no valid element_kind ('${String(element)}')`);
		}
		return `${postgresqlKindTypes[element]}[]`;
	}
	const type = (postgresqlKindTypes as Readonly<Record<string, string>>)[column.kind];
	if (type === undefined) {
		throw new PostgresqlProjectionError(PostgresqlProjectionStage.KindDispatch, `unknown kind '${String(column.kind)}'`);
	}
	return type;
}

// #endregion

// #region PostgreSQL Physical Schema

/** PostgreSQL truncates identifiers longer than this many bytes, which would silently merge names. */
const MAX_IDENTIFIER_BYTES = 63;

/** Row identity column of every Physical Table. */
const ROW_IDENTITY = 'uuid';

export interface IPostgresqlColumn {
	readonly name: string;
	readonly type: string;
	readonly kind: TableColumnKind;
	/** `element_kind` of a `kind: array` column, otherwise `null`. */
	readonly elementKind: TableColumnElementKind | null;
	readonly notNull: boolean;
	readonly searchable: boolean;
	/** `unique: true` (8. Unique): projected as a UNIQUE constraint ({@link getPostgresqlUniqueConstraintName}). */
	readonly unique: boolean;
	/** `table_registry` column uuid; `undefined` for the row identity column. */
	readonly registryUuid: string | undefined;
}

export interface IPostgresqlTable {
	/** `table_registry` entry uuid. */
	readonly registryUuid: string;
	/** PostgreSQL schema = the Logical Namespace (`items | logs`). */
	readonly schema: string;
	readonly name: string;
	/** Row identity column first, then the Registry columns in Registry order. */
	readonly columns: readonly IPostgresqlColumn[];
}

export interface IPostgresqlSchema {
	readonly schemas: readonly string[];
	readonly tables: readonly IPostgresqlTable[];
}

function checkIdentifier(stage: PostgresqlProjectionStage, identifier: string, what: string): void {
	if (new TextEncoder().encode(identifier).length > MAX_IDENTIFIER_BYTES) {
		throw new PostgresqlProjectionError(stage, `${what} '${identifier}' exceeds ${MAX_IDENTIFIER_BYTES} bytes`);
	}
}

/**
 * `Registry Resolve -> Logical Namespace Resolve -> Table / Column Resolve -> Kind Dispatch`.
 * Only reads the Registry. The SQLite Physical Table Expansion validates the Registry (namespace,
 * names, row identity column) so both Physical Schemas reject exactly the same Registries.
 */
export function projectPostgresqlSchema(entries: readonly ITableRegistryEntry[]): IPostgresqlSchema {
	try {
		expandRegistryPhysicalSchema(entries);
	} catch (error) {
		throw error instanceof RegistryServiceError ? new PostgresqlProjectionError(PostgresqlProjectionStage.RegistryResolve, error.message.replace(/^Primitive App Editor Registry Service: /, '')) : error;
	}
	const owners = new Map<string, string>();
	const tables = [...entries].sort(compareTableRegistryOrder).map(entry => {
		checkIdentifier(PostgresqlProjectionStage.LogicalNamespaceResolve, entry.schema, 'schema');
		checkIdentifier(PostgresqlProjectionStage.TableColumnResolve, entry.name, 'table');
		const key = `${entry.schema}.${entry.name}`;
		if (owners.has(key)) {
			throw new PostgresqlProjectionError(PostgresqlProjectionStage.TableColumnResolve, `tables '${owners.get(key)}' and '${entry.name}' resolve to the same PostgreSQL table '${key}'`);
		}
		owners.set(key, entry.name);
		const columns: IPostgresqlColumn[] = [{ name: ROW_IDENTITY, type: 'UUID', kind: TableColumnKind.Uuid, elementKind: null, notNull: true, searchable: false, unique: false, registryUuid: undefined }];
		for (const column of [...entry.columns].sort(compareTableRegistryOrder)) {
			checkIdentifier(PostgresqlProjectionStage.TableColumnResolve, column.name, 'column');
			columns.push({
				name: column.name, type: dispatchPostgresqlColumnType(column), kind: column.kind, elementKind: column.element_kind,
				notNull: column.not_null, searchable: column.searchable, unique: column.unique, registryUuid: column.uuid,
			});
		}
		return Object.freeze({ registryUuid: entry.uuid, schema: entry.schema, name: entry.name, columns: Object.freeze(columns.map(column => Object.freeze(column))) });
	});
	const schemas = [...new Set(tables.map(table => table.schema))].sort();
	return Object.freeze({ schemas: Object.freeze(schemas), tables: Object.freeze(tables) });
}

// #endregion

// #region DDL Generate

function qualifiedName(table: Pick<IPostgresqlTable, 'schema' | 'name'>): string {
	return `${quoteIdentifier(table.schema)}.${quoteIdentifier(table.name)}`;
}

/**
 * Constraint / index names are relation names shared by one PostgreSQL schema, so they derive from the
 * Machine Identity (never from table / column names, whose `_` makes concatenations ambiguous):
 * `pk_<table uuid>`, `idx_<base32 of table uuid + column uuid>` and `uq_<base32 of table uuid + column uuid>`
 * (both full 128-bit UUIDs, lowercase RFC 4648
 * Base32 without padding: 52 characters, 56 bytes in total), at most 63 bytes, injective and identical for
 * identical Registry input. `generatePostgresqlDdl` still rejects any residual clash.
 */
const hexOf = (uuid: string) => normalizeRegistryUuid(uuid).replace(/-/g, '');

/** Name of the row identity PRIMARY KEY constraint of a table (Machine Identity derived). */
export function getPostgresqlPrimaryKeyName(table: Pick<IPostgresqlTable, 'registryUuid'>): string {
	return `pk_${hexOf(table.registryUuid)}`;
}

const BASE32_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';

/** Lowercase RFC 4648 Base32 without padding of the hex string `hex`. */
function base32OfHex(hex: string): string {
	let bits = 0;
	let value = 0;
	let out = '';
	for (let i = 0; i < hex.length; i += 2) {
		value = (value << 8) | parseInt(hex.slice(i, i + 2), 16);
		bits += 8;
		while (bits >= 5) {
			out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
			bits -= 5;
		}
		value &= (1 << bits) - 1;
	}
	return bits > 0 ? out + BASE32_ALPHABET[(value << (5 - bits)) & 31] : out;
}

/** Name of the index of a `searchable: true` column (Machine Identity derived). */
export function getPostgresqlIndexName(table: Pick<IPostgresqlTable, 'registryUuid'>, column: Pick<IPostgresqlColumn, 'registryUuid'>): string {
	return `idx_${base32OfHex(hexOf(table.registryUuid) + hexOf(column.registryUuid!))}`;
}

/**
 * Name of the UNIQUE constraint of a `unique: true` column. The generated API maps a unique violation
 * (`23505` on this constraint) back to the column (31. Request Validation: 409 ProblemDetails).
 */
export function getPostgresqlUniqueConstraintName(table: Pick<IPostgresqlTable, 'registryUuid'>, column: Pick<IPostgresqlColumn, 'registryUuid'>): string {
	return `uq_${base32OfHex(hexOf(table.registryUuid) + hexOf(column.registryUuid!))}`;
}

/**
 * DDL Generate: `Required Runtime Schema` (`CREATE SCHEMA`), `CREATE TABLE`, `ALTER / Constraint`
 * (row identity primary key, UNIQUE of `unique: true` columns) and `Index` (searchable columns). No physical foreign key, trigger or
 * enum type: Relation and Enum stay Registry-level Logical references.
 */
export function generatePostgresqlDdl(schema: IPostgresqlSchema): string {
	const statements: string[] = [];
	for (const name of schema.schemas) {
		statements.push(`CREATE SCHEMA IF NOT EXISTS ${quoteIdentifier(name)};`);
	}
	for (const table of schema.tables) {
		const columns = table.columns.map(column => `\t${quoteIdentifier(column.name)} ${column.type}${column.notNull ? ' NOT NULL' : ''}`);
		statements.push(`CREATE TABLE ${qualifiedName(table)} (\n${columns.join(',\n')}\n);`);
	}
	const relations = new Map<string, string>();
	const claim = (table: Pick<IPostgresqlTable, 'schema'>, relation: string, owner: string) => {
		const key = `${table.schema}.${relation}`;
		const other = relations.get(key);
		if (other !== undefined) {
			throw new PostgresqlProjectionError(PostgresqlProjectionStage.TableColumnResolve, `${owner} and ${other} resolve to the same PostgreSQL relation '${key}'`);
		}
		relations.set(key, owner);
	};
	for (const table of schema.tables) {
		claim(table, table.name, `table '${table.name}'`);
	}
	for (const table of schema.tables) {
		const constraint = getPostgresqlPrimaryKeyName(table);
		claim(table, constraint, `primary key of table '${table.name}'`);
		statements.push(`ALTER TABLE ${qualifiedName(table)} ADD CONSTRAINT ${quoteIdentifier(constraint)} PRIMARY KEY (${quoteIdentifier(ROW_IDENTITY)});`);
	}
	for (const table of schema.tables) {
		for (const column of table.columns.filter(column => column.unique)) {
			const constraint = getPostgresqlUniqueConstraintName(table, column);
			claim(table, constraint, `unique constraint of column '${table.name}.${column.name}'`);
			statements.push(`ALTER TABLE ${qualifiedName(table)} ADD CONSTRAINT ${quoteIdentifier(constraint)} UNIQUE (${quoteIdentifier(column.name)});`);
		}
	}
	for (const table of schema.tables) {
		for (const column of table.columns.filter(column => column.searchable)) {
			const index = getPostgresqlIndexName(table, column);
			claim(table, index, `index of column '${table.name}.${column.name}'`);
			statements.push(`CREATE INDEX ${quoteIdentifier(index)} ON ${qualifiedName(table)} (${quoteIdentifier(column.name)});`);
		}
	}
	return `${statements.join('\n\n')}\n`;
}

// #endregion

// #region DML Generate

function textLiteral(value: string): string {
	if (value.includes('\0')) {
		throw new PostgresqlProjectionError(PostgresqlProjectionStage.ValueRelationResolve, 'a text value contains NUL, which PostgreSQL cannot store');
	}
	return `'${value.replace(/'/g, `''`)}'`;
}

/**
 * Value Resolve: the PostgreSQL literal of a Raw Data value of `column` (already a valid value of its kind).
 * An `array` value is an `ARRAY[...]` literal cast to the column type (`ARRAY[]::<type>[]` when empty).
 */
function valueLiteral(kind: TableColumnKind, value: unknown, column?: Pick<IPostgresqlColumn, 'type' | 'elementKind'>): string {
	if (value === null || value === undefined) {
		return 'NULL';
	}
	if (kind === TableColumnKind.Array) {
		return `ARRAY[${(value as unknown[]).map(element => valueLiteral(column!.elementKind!, element)).join(', ')}]::${column!.type}`;
	}
	switch (kind) {
		case TableColumnKind.Int:
		case TableColumnKind.Double:
			return String(value);
		case TableColumnKind.Bool:
			return value ? 'TRUE' : 'FALSE';
		case TableColumnKind.Json:
			return `${textLiteral(JSON.stringify(value))}::jsonb`;
		case TableColumnKind.Timestamp:
			// 8. Date / Timestamp: Storage is UTC, so the Seed emits the UTC ISO 8601 form (Z).
			return textLiteral(normalizeTimestampUtc(String(value)));
		default:
			return textLiteral(String(value));
	}
}

function resolveSeedRows(table: IPostgresqlTable, entry: ITableRegistryEntry, data: IBuildRawDataTable, enums: EnumRegistryIndex): string[] {
	const columns = new Map(entry.columns.map((column: ITableRegistryColumn) => [normalizeRegistryUuid(column.uuid), column]));
	const registryColumns = new Map(entry.columns.map(column => [column.uuid, column]));
	const seen = new Set<string>();
	// 8. Unique: a Seed must satisfy the UNIQUE constraints of 001_init_postgresql.sql (instants / UUIDs compared as PostgreSQL does).
	const uniqueKey = (column: IPostgresqlColumn, value: unknown) =>
		column.kind === TableColumnKind.Timestamp ? normalizeTimestampUtc(String(value)) : column.kind === TableColumnKind.Uuid ? normalizeRegistryUuid(String(value)) : JSON.stringify(value);
	const uniqueSeen = new Map<string, Map<string, string>>();
	return [...data.rows].sort((a, b) => a.uuid < b.uuid ? -1 : a.uuid > b.uuid ? 1 : 0).map(row => {
		const where = `table '${entry.name}' row '${row.uuid}'`;
		if (!isRegistryUuid(row.uuid) || seen.has(normalizeRegistryUuid(row.uuid))) {
			throw new PostgresqlProjectionError(PostgresqlProjectionStage.ValueRelationResolve, `${where}: the Row identity must be a unique UUID`);
		}
		seen.add(normalizeRegistryUuid(row.uuid));
		const given = new Map<string, unknown>();
		for (const [key, value] of Object.entries(row.values)) {
			const column = columns.get(normalizeRegistryUuid(key));
			if (!column) {
				throw new PostgresqlProjectionError(PostgresqlProjectionStage.ValueRelationResolve, `${where}: value key '${key}' is not a column of the table`);
			}
			given.set(column.uuid, value);
		}
		const literals = table.columns.map(column => {
			if (column.registryUuid === undefined) {
				return textLiteral(normalizeRegistryUuid(row.uuid));
			}
			const value = given.get(column.registryUuid) ?? null;
			if (!isTableColumnValue({ kind: column.kind, element_kind: column.elementKind, not_null: column.notNull }, value)) {
				const kind = column.kind === TableColumnKind.Array ? `array' of '${column.elementKind}` : column.kind;
				throw new PostgresqlProjectionError(PostgresqlProjectionStage.ValueRelationResolve, `${where} column '${column.name}': ${JSON.stringify(value)} is not a value of kind '${kind}'${column.notNull ? ' not_null' : ''}`);
			}
			const registryColumn = registryColumns.get(column.registryUuid)!;
			// 11. Usage (Input Validation): a Seed enum value (every element of an array of enum) must be one of the referenced enum_registry values.
			if (isEnumRegistryColumn(registryColumn) && value !== null && !isEnumColumnValue(enums, registryColumn, value)) {
				throw new PostgresqlProjectionError(PostgresqlProjectionStage.ValueRelationResolve, `${where} column '${column.name}': ${JSON.stringify(value)} is not a value of enum '${registryColumn.enum}'`);
			}
			if (column.unique && value !== null) {
				const values = uniqueSeen.get(column.registryUuid) ?? new Map<string, string>();
				uniqueSeen.set(column.registryUuid, values);
				const key = uniqueKey(column, value);
				const holder = values.get(key);
				if (holder !== undefined) {
					throw new PostgresqlProjectionError(PostgresqlProjectionStage.ValueRelationResolve, `${where} column '${column.name}' is unique: ${JSON.stringify(value)} is already held by row '${holder}'`);
				}
				values.set(key, row.uuid);
			}
			return valueLiteral(column.kind, value, column);
		});
		return `(${literals.join(', ')})`;
	});
}

/**
 * Value / Relation Resolve + DML Generate: one `INSERT` per selected Physical Table, rows ordered by
 * Row identity. Relation values are plain UUID values (Logical references, no physical foreign key),
 * so no insertion order between tables is required. A table with no selected row emits nothing.
 */
export function generatePostgresqlSeedDml(schema: IPostgresqlSchema, entries: readonly ITableRegistryEntry[], seed: readonly IBuildRawDataTable[], enums: readonly IEnumRegistryEntry[]): string {
	const enumIndex = new EnumRegistryIndex(enums);
	const tables = new Map(schema.tables.map(table => [normalizeRegistryUuid(table.registryUuid), table]));
	const registry = new Map(entries.map(entry => [normalizeRegistryUuid(entry.uuid), entry]));
	const statements: string[] = [];
	const seeded = new Set<string>();
	const order = new Map(schema.tables.map((table, index) => [normalizeRegistryUuid(table.registryUuid), index]));
	const position = (data: IBuildRawDataTable) => order.get(normalizeRegistryUuid(data.table_uuid)) ?? Number.MAX_SAFE_INTEGER;
	for (const data of [...seed].sort((a, b) => position(a) - position(b))) {
		const key = normalizeRegistryUuid(data.table_uuid);
		const table = tables.get(key);
		const entry = registry.get(key);
		if (!table || !entry) {
			throw new PostgresqlProjectionError(PostgresqlProjectionStage.ValueRelationResolve, `Raw Data table '${data.table_uuid}' is not in table_registry`);
		}
		if (seeded.has(key)) {
			throw new PostgresqlProjectionError(PostgresqlProjectionStage.ValueRelationResolve, `Raw Data table '${data.table_uuid}' appears twice in the Seed`);
		}
		seeded.add(key);
		const rows = resolveSeedRows(table, entry, data, enumIndex);
		if (rows.length > 0) {
			statements.push(`INSERT INTO ${qualifiedName(table)} (${table.columns.map(column => quoteIdentifier(column.name)).join(', ')}) VALUES\n${rows.map(row => `\t${row}`).join(',\n')};`);
		}
	}
	return statements.length === 0 ? '' : `${statements.join('\n\n')}\n`;
}

// #endregion

// #region Save Data Storage (31. Persistence Host, Required Runtime Schema)

/**
 * A Core owned table of the Save Data Storage (31. Persistence Host: Save Data Storage (PostgreSQL)). `id` is the Core fixed
 * Identity the Schema Snapshot `runtime` carries; `relations` are the PostgreSQL relations (table, primary key / unique index)
 * of `schema` that Core reserves; `ddl` creates the table alone (the Migration of a release that lacks it: Table Add, Safe).
 */
export interface IPostgresqlSaveDataStorageTable {
	readonly id: string;
	readonly schema: string;
	readonly name: string;
	readonly relations: readonly string[];
	readonly ddl: string;
}

const saveDataStorageTable = (id: string, schema: string, name: string, columns: readonly string[], constraints: readonly (readonly [kind: string, name: string, column: string])[]): IPostgresqlSaveDataStorageTable => Object.freeze({
	id, schema, name,
	relations: Object.freeze([name, ...constraints.map(([, constraint]) => constraint)]),
	ddl: [
		`CREATE SCHEMA IF NOT EXISTS ${quoteIdentifier(schema)};`,
		`CREATE TABLE ${quoteIdentifier(schema)}.${quoteIdentifier(name)} (`,
		[...columns.map(column => `\t${column}`), ...constraints.map(([kind, constraint, column]) => `\tCONSTRAINT ${quoteIdentifier(constraint)} ${kind} (${quoteIdentifier(column)})`)].join(',\n'),
		');',
	].join('\n'),
});

/**
 * `logs.savedata` (Save Event) and `registry.current` (Save Data current, UPSERT ON CONFLICT (key)): the 32. Runtime Save Data
 * model projected as is (same columns / UNIQUE key / conflict target as the Editor Built-in DDL 001_savedata.sql). `saveId` is a
 * Logical reference to `logs.savedata.uuid` (no physical foreign key) and no mutation history table is created.
 */
export const postgresqlSaveDataStorage: readonly IPostgresqlSaveDataStorageTable[] = Object.freeze([
	saveDataStorageTable('core.savedata.event', 'logs', 'savedata', ['"uuid" UUID NOT NULL', '"timestamptz" TIMESTAMPTZ NOT NULL'], [['PRIMARY KEY', 'pk_core_savedata', 'uuid']]),
	saveDataStorageTable('core.savedata.current', 'registry', 'current', ['"uuid" UUID NOT NULL', '"saveId" UUID NOT NULL', '"key" TEXT NOT NULL', '"data" JSONB NOT NULL'],
		[['PRIMARY KEY', 'pk_core_current', 'uuid'], ['UNIQUE', 'uq_core_current_key', 'key']]),
]);

/**
 * The Save Data Storage part of `001_init_postgresql.sql`, output whether or not a Save / Load Binding is in the Build (adding or
 * removing a Binding never creates or drops a Core owned table): the schemas first, then the tables.
 */
export function generateSaveDataStorageDdl(): string {
	// 31. Persistence Host: `registry` then `logs`, as the specification lists them.
	const schemas = ['registry', 'logs'].map(schema => `CREATE SCHEMA IF NOT EXISTS ${quoteIdentifier(schema)};`);
	const tables = postgresqlSaveDataStorage.map(table => table.ddl.split('\n').filter(line => !line.startsWith('CREATE SCHEMA')).join('\n'));
	return `-- Save Data Storage (App Editer.md 31. Persistence Host): Core owned, written by the Persistence Host.\n${[...schemas, ...tables].join('\n')}\n`;
}

/**
 * Physical Schema Validate (31. Build Validation, PostgreSQL Web Application Output): no Application table, constraint or index
 * resolves to a PostgreSQL relation Core reserves for the Save Data Storage (never overwritten or renamed). Throws
 * {@link PostgresqlProjectionError} naming the Application relation and the Core relation.
 */
export function validatePostgresqlReservedRelations(entries: readonly ITableRegistryEntry[]): void {
	const reserved = new Map<string, string>();
	for (const table of postgresqlSaveDataStorage) {
		for (const relation of table.relations) {
			reserved.set(`${table.schema}.${relation}`, `${table.schema}.${table.name}`);
		}
	}
	const check = (schema: string, relation: string, owner: string) => {
		const core = reserved.get(`${schema}.${relation}`);
		if (core !== undefined) {
			throw new PostgresqlProjectionError(PostgresqlProjectionStage.TableColumnResolve, `${owner} resolves to the PostgreSQL relation '${schema}.${relation}' reserved by the Core Save Data Storage (${core})`);
		}
	};
	for (const entry of entries) {
		check(entry.schema, entry.name, `table '${entry.name}'`);
		check(entry.schema, getPostgresqlPrimaryKeyName({ registryUuid: entry.uuid }), `primary key of table '${entry.name}'`);
		for (const column of entry.columns) {
			if (column.unique) {
				check(entry.schema, getPostgresqlUniqueConstraintName({ registryUuid: entry.uuid }, { registryUuid: column.uuid }), `unique constraint of column '${entry.name}.${column.name}'`);
			}
			if (column.searchable) {
				check(entry.schema, getPostgresqlIndexName({ registryUuid: entry.uuid }, { registryUuid: column.uuid }), `index of column '${entry.name}.${column.name}'`);
			}
		}
	}
}

// #endregion

// #region Application Output Projection

export const POSTGRESQL_INIT_FILE = '001_init_postgresql.sql';
export const POSTGRESQL_SEED_FILE = '002_seed_data.sql';

/** One generated file, named relative to the PostgreSQL projection (the artifact layout is `build.deploy`'s). */
export interface IPostgresqlProjectionFile {
	readonly path: string;
	readonly content: string;
}

/** The PostgreSQL Projection of an Application Output. */
export interface IPostgresqlProjection {
	readonly schema: IPostgresqlSchema;
	/**
	 * `001_init_postgresql.sql` (DDL + Schema History baseline), `002_seed_data.sql` (DML; omitted when no Raw Data is selected)
	 * and the Schema Migration files `api/Migrations/` (31. PostgreSQL Schema Migration), sorted by path.
	 */
	readonly files: readonly IPostgresqlProjectionFile[];
}

// #endregion

// #region Schema History / Migration files (31. PostgreSQL Schema Migration)

/**
 * One recorded Schema Release as the Output carries it (frozen in project.sqlite `schema_release`; the Build only reads it).
 * `snapshot` is the canonical Snapshot JSON whose UTF-8 bytes `snapshot_sha256` hashes; `migration_sql` is empty for seq 1.
 */
export interface IPostgresqlSchemaRelease {
	readonly seq: number;
	readonly uuid: string;
	readonly snapshot: string;
	readonly snapshot_sha256: string;
	readonly migration_sql: string;
	readonly migration_sha256: string;
}

/** The Core fixed schema of the Schema History (Logical Namespaces are `items` / `logs` only, so it never collides). */
export const SCHEMA_HISTORY_SCHEMA = 'primitive_app';
export const SCHEMA_HISTORY_TABLE = 'schema_history';

/**
 * `primitive_app.schema_history` (Required Runtime Schema, Core owned): one row per applied release. The same DDL is used by
 * `001_init_postgresql.sql` and by the generated Migration Runner's `--adopt`.
 */
export const SCHEMA_HISTORY_DDL = [
	`CREATE SCHEMA IF NOT EXISTS ${quoteIdentifier(SCHEMA_HISTORY_SCHEMA)};`,
	'',
	`CREATE TABLE IF NOT EXISTS ${quoteIdentifier(SCHEMA_HISTORY_SCHEMA)}.${quoteIdentifier(SCHEMA_HISTORY_TABLE)} (`,
	'\t"seq" INTEGER PRIMARY KEY,',
	'\t"uuid" UUID NOT NULL,',
	'\t"snapshot_sha256" TEXT NOT NULL,',
	'\t"migration_sha256" TEXT NOT NULL,',
	`\t"mode" TEXT NOT NULL CHECK ("mode" IN ('init', 'migrate', 'adopt')),`,
	'\t"applied_at" TIMESTAMPTZ NOT NULL DEFAULT now()',
	');',
].join('\n');

/** Output directory of the Migration files (copied to the API publish output). */
export const SCHEMA_MIGRATIONS_DIRECTORY = 'api/Migrations/';
export const SCHEMA_MIGRATIONS_MANIFEST_FILE = `${SCHEMA_MIGRATIONS_DIRECTORY}manifest.json`;

const SHA256_HEX = /^[0-9a-f]{64}$/;

function checkSchemaReleases(releases: readonly IPostgresqlSchemaRelease[]): void {
	releases.forEach((release, index) => {
		const where = `Schema Release ${release.seq}`;
		if (release.seq !== index + 1) {
			throw new PostgresqlProjectionError(PostgresqlProjectionStage.SchemaHistory, `the Schema Releases are not contiguous at seq ${release.seq} (expected ${index + 1})`);
		}
		if (!isRegistryUuid(release.uuid) || !SHA256_HEX.test(release.snapshot_sha256) || !SHA256_HEX.test(release.migration_sha256)) {
			throw new PostgresqlProjectionError(PostgresqlProjectionStage.SchemaHistory, `${where} has a malformed uuid or sha256`);
		}
		if ((release.seq === 1) !== (release.migration_sql.length === 0)) {
			throw new PostgresqlProjectionError(PostgresqlProjectionStage.SchemaHistory, `${where}: only the baseline (seq 1) has an empty Migration SQL`);
		}
	});
}

/**
 * The Schema History part of `001_init_postgresql.sql`: the table and the baseline row of the latest release (mode `init`).
 * Without a recorded release only the table is created (the Build command records the baseline before it writes).
 */
export function generateSchemaHistoryInit(releases: readonly IPostgresqlSchemaRelease[]): string {
	checkSchemaReleases(releases);
	const latest = releases.at(-1);
	const lines = ['-- Schema History (App Editer.md 31. PostgreSQL Schema Migration): the release this database was created from.', SCHEMA_HISTORY_DDL];
	if (latest) {
		lines.push('', `INSERT INTO ${quoteIdentifier(SCHEMA_HISTORY_SCHEMA)}.${quoteIdentifier(SCHEMA_HISTORY_TABLE)} ("seq", "uuid", "snapshot_sha256", "migration_sha256", "mode") VALUES (${latest.seq}, ${textLiteral(normalizeRegistryUuid(latest.uuid))}, ${textLiteral(latest.snapshot_sha256)}, ${textLiteral(latest.migration_sha256)}, 'init');`);
	}
	return `${lines.join('\n')}\n`;
}

/**
 * `api/Migrations/manifest.json` (every release `{ seq, uuid, snapshot_sha256, snapshot_file, migration_file, migration_sha256 }`
 * in seq order), `api/Migrations/<seq>.sql` (seq >= 2, the frozen SQL byte for byte) and `api/Migrations/<seq>.snapshot.json`
 * (the canonical Snapshot the Runner checks the database catalog against). Deterministic: depends only on the releases.
 */
export function projectSchemaMigrationFiles(releases: readonly IPostgresqlSchemaRelease[]): readonly IPostgresqlProjectionFile[] {
	checkSchemaReleases(releases);
	const files: IPostgresqlProjectionFile[] = [];
	const manifest = releases.map(release => {
		const snapshotFile = `${release.seq}.snapshot.json`;
		const migrationFile = release.seq === 1 ? null : `${release.seq}.sql`;
		files.push({ path: `${SCHEMA_MIGRATIONS_DIRECTORY}${snapshotFile}`, content: release.snapshot });
		if (migrationFile) {
			files.push({ path: `${SCHEMA_MIGRATIONS_DIRECTORY}${migrationFile}`, content: release.migration_sql });
		}
		return {
			seq: release.seq,
			uuid: normalizeRegistryUuid(release.uuid),
			snapshot_sha256: release.snapshot_sha256,
			snapshot_file: snapshotFile,
			migration_file: migrationFile,
			migration_sha256: release.migration_sha256,
		};
	});
	files.push({ path: SCHEMA_MIGRATIONS_MANIFEST_FILE, content: `${JSON.stringify(manifest, null, '\t')}\n` });
	return files.map(file => Object.freeze(file));
}

/** `build_target` 'PostgreSQL Web Application Output': the Application Output -> PostgreSQL Projection. */
export const postgresqlApplicationOutputProjection: ApplicationOutputProjection<IPostgresqlProjection> = (output: IApplicationOutput) => {
	const entries = output.definition.schema.tables;
	const schema = projectPostgresqlSchema(entries);
	validatePostgresqlReservedRelations(entries);
	const releases = output.definition.schema.releases ?? [];
	// 001 = the latest release's whole schema (the Registry equals it once the Build command recorded) + the Required Runtime
	// Schema (Save Data Storage, always) + the Schema History baseline.
	const init = `${generatePostgresqlDdl(schema)}\n${generateSaveDataStorageDdl()}\n${generateSchemaHistoryInit(releases)}`;
	const files: IPostgresqlProjectionFile[] = [Object.freeze({ path: POSTGRESQL_INIT_FILE, content: init })];
	const seed = generatePostgresqlSeedDml(schema, entries, output.definition.data.seed, output.definition.schema.enums);
	if (seed.length > 0) {
		files.push(Object.freeze({ path: POSTGRESQL_SEED_FILE, content: seed }));
	}
	files.push(...projectSchemaMigrationFiles(releases));
	files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
	return Object.freeze({ schema, files: Object.freeze(files) });
};

/** The Application Output Projections of `build.postgresql`, keyed by `build_target`. */
export const postgresqlApplicationOutputProjections: ReadonlyMap<string, ApplicationOutputProjection<IPostgresqlProjection>> = new Map([
	[POSTGRESQL_WEB_APPLICATION_OUTPUT, postgresqlApplicationOutputProjection],
]);

// #endregion
