/** Application Registry entries as returned by /api/registry (§7.3). The UI resolves everything from them. */

export interface Column {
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

export interface Metadata {
	readonly crud?: { readonly read?: string; readonly write?: string };
	readonly roles?: Readonly<Record<string, string>>;
	readonly columns?: Readonly<Record<string, { readonly exposure?: string }>>;
}

export interface TableEntry {
	readonly uuid: string;
	readonly index: number;
	readonly schema: string;
	readonly name: string;
	readonly label: string;
	readonly columns: readonly Column[];
	readonly app_metadata: Metadata;
}

export interface ColumnReference {
	readonly column_uuid?: string;
	readonly row_identity?: boolean;
}

export interface Relation {
	readonly join_table: string;
	readonly main_column: ColumnReference;
	readonly join_column: ColumnReference;
	readonly relation_type: string;
}

export interface SurfaceReference {
	readonly table_id: string;
	readonly column_uuid: string;
}

export interface DtoEntry {
	readonly uuid: string;
	readonly index: number;
	readonly name: string;
	readonly label: string;
	readonly main_table: string;
	readonly relations: readonly Relation[];
	readonly search_surface: readonly SurfaceReference[];
	readonly calendar_todo_rendering: boolean;
}

export interface EnumEntry {
	readonly uuid: string;
	readonly index: number;
	readonly name: string;
	readonly label: string;
	readonly values: readonly { readonly value: string; readonly label: string }[];
	readonly group_tags: readonly string[];
}

export type Values = Readonly<Record<string, unknown>>;

/** One search result / details row (§10.2): the values of every table by table_id. */
export interface Row {
	readonly uuid: string;
	readonly values: Readonly<Record<string, Values | null>>;
}

export const titleOf = (entry: { readonly name: string; readonly label: string }): string => entry.label || entry.name;

export function roleColumn(table: TableEntry, role: string): Column | undefined {
	return table.columns.find(column => column.uuid === table.app_metadata.roles?.[role]);
}

export function canWrite(table: TableEntry, authRole: string): boolean {
	const write = table.app_metadata.crud?.write;
	return write === 'all' || write === 'admin' && authRole === 'admin';
}

/** The tables of a target: the main table and, with a DTO, its joined tables. */
export function members(tables: readonly TableEntry[], main: TableEntry, dto?: DtoEntry): TableEntry[] {
	return [main, ...(dto?.relations ?? []).flatMap(relation => tables.filter(table => table.uuid === relation.join_table))];
}

/** The columns a card shows (§10.4): search_surface, else the title role, else the searchable columns. */
export function surfaceOf(tables: readonly TableEntry[], main: TableEntry, dto?: DtoEntry): { table: TableEntry; column: Column }[] {
	const surface = (dto?.search_surface ?? []).flatMap(reference => {
		const table = tables.find(entry => entry.uuid === reference.table_id);
		const column = table?.columns.find(entry => entry.uuid === reference.column_uuid);
		return table && column ? [{ table, column }] : [];
	});
	if (surface.length > 0) {
		return surface;
	}
	const title = roleColumn(main, 'title');
	return (title ? [title] : main.columns.filter(column => column.searchable)).map(column => ({ table: main, column }));
}

export function formatScalar(kind: string, enumId: string | null, value: unknown, enums: readonly EnumEntry[]): string {
	if (value === null || value === undefined) {
		return '';
	}
	switch (kind) {
		case 'timestamp': return new Date(String(value)).toLocaleString();
		case 'bool': return value ? 'Yes' : 'No';
		case 'enum': return enums.find(entry => entry.uuid === enumId)?.values.find(entry => entry.value === value)?.label || String(value);
		case 'json': return JSON.stringify(value);
		default: return String(value);
	}
}

export function formatValue(column: Column, value: unknown, enums: readonly EnumEntry[]): string {
	return column.kind === 'array' && Array.isArray(value)
		? value.map(item => formatScalar(column.element_kind ?? '', column.enum, item, enums)).join(', ')
		: formatScalar(column.kind, column.enum, value, enums);
}

/** A column that is not in the Registry (a request field of an Application function). */
export function field(name: string, label: string, kind: string, options: Partial<Column> = {}): Column {
	return { uuid: name, index: 0, name, label, kind, not_null: true, unique: false, writable: true, searchable: false, enum: null, element_kind: null, ...options };
}
