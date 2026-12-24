import { query } from './client';
import type { Column, Row, TableEntry, Values } from './registry';
import { registryIds } from './registryIds';
import { useSession } from './session';

type Logical = keyof typeof registryIds;

/** Codes the inventory views explain themselves (在庫管理 §9). */
export const INVENTORY_ERRORS: Readonly<Record<string, string>> = {
	insufficient_stock: 'The stock is not sufficient.',
	management_mode_locked: 'The management mode can only be changed without stock and without open items.',
	stock_changed_since_request: 'The stock changed after the request. Reject it and request a new stocktaking.',
	invalid_state_transition: 'The current state does not allow this operation.',
};

/** A Registry table by its UUID with its columns by logical name. */
export interface Bound<T extends Logical> {
	readonly table: TableEntry;
	column(name: keyof (typeof registryIds)[T]['columns'] & string, options?: Partial<Column>): Column;
	value(row: Row, name: keyof (typeof registryIds)[T]['columns'] & string): unknown;
}

export function useTable<T extends Logical>(logical: T): Bound<T> {
	const { tables } = useSession();
	const { table: id, columns } = registryIds[logical] as { table: string; columns: Readonly<Record<string, string>> };
	const table = tables.find(entry => entry.uuid === id);
	if (!table) {
		throw new Error(`Table ${logical} is not registered.`);
	}
	const column = (name: string) => {
		const found = table.columns.find(entry => entry.uuid === columns[name]);
		if (!found) {
			throw new Error(`Column ${logical}.${name} is not registered.`);
		}
		return found;
	};
	return {
		table,
		// the request field keeps its logical name, whatever the column is called now
		column: (name, options) => ({ ...column(name), name, ...options }),
		value: (row, name) => (row.values[id] as Values | null)?.[column(name).name],
	};
}

/** Every row of a table that matches the text (a product_id) through the generic search, page by page. */
export async function readAll(api: ReturnType<typeof useSession>['api'], tableId: string, text?: string): Promise<Row[]> {
	const rows: Row[] = [];
	for (let total = 1; rows.length < total;) {
		const page = await api<{ data: Row[]; total: number }>('GET', `/api/crud/search${query({ table_id: tableId, text, limit: 200, offset: rows.length })}`);
		rows.push(...page.data);
		total = page.data.length === 0 ? 0 : page.total;
	}
	return rows;
}
