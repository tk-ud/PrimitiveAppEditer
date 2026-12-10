/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Application Definition Registry Projection (build.application-definition-registry-projection)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Application Definition Registry Projection)
 *--------------------------------------------------------------------------------------------*/

import { IEnumRegistryEntry } from './enumRegistry.js';
import { IRelationColumnReference, IRelationRegistryEntry, isRowIdentityReference, RelationType } from './relationRegistry.js';
import { ITableRegistryColumn, ITableRegistryEntry } from './tableRegistry.js';

/**
 * ```text
 * table_registry / enum_registry / relation_registry (every entry; Registry is not filtered, 31. Build Target Filter)
 *        -> Application Definition `registry` { tables, enums, relations }
 * ```
 *
 * The `registry` key of `application.definition.json` carries each entry with the 8. / 10. / 11. field names and the
 * stored values: nothing is completed, inferred or defaulted (an empty / absent label is the empty string). The stored
 * order of columns / values / group_tags / joins is kept; entries are ordered by `index`, then by `uuid` (ordinal).
 * Object keys follow the documented order so the same Authoring Data always serializes to the same bytes.
 *
 * Boundary: `function_registry` / `renderer_registry` stay in the existing `functions` / `renderers` keys; the
 * generated API reads only the existing keys. No Application registry storage, business metadata, Deploy state or
 * business logic is projected, and the Definition is never turned back into a Registry (the Editor's Authority is
 * the Registry).
 */

export interface IApplicationDefinitionRegistryColumn {
	readonly uuid: string;
	readonly index: number;
	readonly name: string;
	readonly label: string;
	readonly kind: string;
	readonly not_null: boolean;
	readonly unique: boolean;
	readonly writable: boolean;
	readonly searchable: boolean;
	readonly enum: string | null;
	readonly element_kind: string | null;
}

export interface IApplicationDefinitionRegistryTable {
	readonly uuid: string;
	readonly index: number;
	readonly schema: string;
	readonly name: string;
	readonly label: string;
	readonly created_at: string;
	readonly columns: readonly IApplicationDefinitionRegistryColumn[];
}

export interface IApplicationDefinitionRegistryEnum {
	readonly uuid: string;
	readonly index: number;
	readonly name: string;
	readonly label: string;
	readonly values: readonly { readonly value: string; readonly label: string }[];
	readonly group_tags: readonly string[];
	readonly created_at: string;
}

export type IApplicationDefinitionRegistryColumnReference = { readonly column_uuid: string } | { readonly row_identity: true };

export interface IApplicationDefinitionRegistryRelation {
	readonly uuid: string;
	readonly index: number;
	readonly name: string;
	readonly label: string;
	readonly main_table: string;
	readonly relations: readonly {
		readonly join_table: string;
		readonly main_column: IApplicationDefinitionRegistryColumnReference;
		readonly join_column: IApplicationDefinitionRegistryColumnReference;
		readonly relation_type: RelationType;
	}[];
	readonly created_at: string;
}

/** The `registry` key of the Application Definition. */
export interface IApplicationDefinitionRegistry {
	readonly tables: readonly IApplicationDefinitionRegistryTable[];
	readonly enums: readonly IApplicationDefinitionRegistryEnum[];
	readonly relations: readonly IApplicationDefinitionRegistryRelation[];
}

/** Entry order: `index` ascending, then `uuid` ordinal ascending. */
function byIndexThenUuid(a: { readonly index: number; readonly uuid: string }, b: { readonly index: number; readonly uuid: string }): number {
	return a.index !== b.index ? a.index - b.index : a.uuid < b.uuid ? -1 : a.uuid > b.uuid ? 1 : 0;
}

function ordered<T extends { readonly index: number; readonly uuid: string }>(entries: readonly T[]): readonly T[] {
	return [...entries].sort(byIndexThenUuid);
}

function projectColumn(column: ITableRegistryColumn): IApplicationDefinitionRegistryColumn {
	return {
		uuid: column.uuid,
		index: column.index,
		name: column.name,
		label: column.label ?? '',
		kind: column.kind,
		not_null: column.not_null,
		unique: column.unique,
		writable: column.writable,
		searchable: column.searchable,
		enum: column.enum,
		element_kind: column.element_kind,
	};
}

function projectTable(table: ITableRegistryEntry): IApplicationDefinitionRegistryTable {
	return {
		uuid: table.uuid,
		index: table.index,
		schema: table.schema,
		name: table.name,
		label: table.label ?? '',
		created_at: table.created_at,
		columns: table.columns.map(projectColumn),
	};
}

function projectEnum(entry: IEnumRegistryEntry): IApplicationDefinitionRegistryEnum {
	return {
		uuid: entry.uuid,
		index: entry.index,
		name: entry.name,
		label: entry.label ?? '',
		values: entry.values.map(value => ({ value: value.value, label: value.label ?? '' })),
		group_tags: [...entry.group_tags],
		created_at: entry.created_at,
	};
}

function projectReference(reference: IRelationColumnReference): IApplicationDefinitionRegistryColumnReference {
	return isRowIdentityReference(reference) ? { row_identity: true } : { column_uuid: reference.column_uuid };
}

function projectRelation(entry: IRelationRegistryEntry): IApplicationDefinitionRegistryRelation {
	return {
		uuid: entry.uuid,
		index: entry.index,
		name: entry.name,
		label: entry.label ?? '',
		main_table: entry.main_table,
		relations: entry.relations.map(join => ({
			join_table: join.join_table,
			main_column: projectReference(join.main_column),
			join_column: projectReference(join.join_column),
			relation_type: join.relation_type,
		})),
		created_at: entry.created_at,
	};
}

/**
 * Projects every `table_registry` / `enum_registry` / `relation_registry` entry passed to the Build Target's Schema
 * Projection into the Application Definition `registry` key. Pure and deterministic; the Registry is not modified.
 */
export function projectApplicationDefinitionRegistry(registry: {
	readonly tables: readonly ITableRegistryEntry[];
	readonly enums: readonly IEnumRegistryEntry[];
	readonly relations: readonly IRelationRegistryEntry[];
}): IApplicationDefinitionRegistry {
	return {
		tables: ordered(registry.tables).map(projectTable),
		enums: ordered(registry.enums).map(projectEnum),
		relations: ordered(registry.relations).map(projectRelation),
	};
}
