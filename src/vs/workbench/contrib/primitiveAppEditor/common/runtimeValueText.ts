/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - display text of runtime / Raw Data values and Rows (workbench.runtime-output)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (14. Bottom Panel Output)
 *  Shared by the Bottom Panel, Diagnostic Target Display and Registry Save Rejection Target; independent of the Workbench views.
 *--------------------------------------------------------------------------------------------*/

import { getRegistryDisplayText } from './registryIdentity.js';
import { ITableRegistryEntry, TableColumnKind } from './tableRegistry.js';

const maxValueLength = 200;

/** Display text of a runtime value (JSON where possible), bounded in length. */
export function formatRuntimeValue(value: unknown): string {
	let text: string;
	if (value === undefined) {
		text = 'undefined';
	} else if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
		text = String(value);
	} else {
		try {
			text = JSON.stringify(value) ?? String(value);
		} catch {
			text = String(value);
		}
	}
	return text.length > maxValueLength ? `${text.slice(0, maxValueLength - 1)}…` : text;
}

/** The first non-empty text property of a Row; `undefined` when it has none. */
export function runtimeRowOwnText(table: ITableRegistryEntry, valueOf: (columnUuid: string) => unknown): string | undefined {
	for (const column of table.columns) {
		const value = valueOf(column.uuid);
		if (column.kind === TableColumnKind.Text && typeof value === 'string' && value !== '') {
			return value;
		}
	}
	return undefined;
}

/** Display text of a Row: its first non-empty text property, else its Table. */
export function runtimeRowText(table: ITableRegistryEntry, valueOf: (columnUuid: string) => unknown): string {
	return runtimeRowOwnText(table, valueOf) ?? getRegistryDisplayText(table);
}
