/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Data Grid structural editing (editor.data-grid-structural)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (6. Data Grid Row Draft), App Editer.md (39. Data Editor Tab)
 *  Boundary: Editor UI.md (6. Structural / Property Responsibility, 8. Icon Button Regulation, 10, 19. UI Marker Regulation),
 *  App Editer.md (12, 26, 39 Tab / Inspector Property Boundary)
 *--------------------------------------------------------------------------------------------*/

import { $, append } from '../../../../base/browser/dom.js';
import { localize } from '../../../../nls.js';
import { DataEditorSelection, DataGridModel } from '../common/dataEditor.js';
import { getRegistryDisplayText } from '../common/registryIdentity.js';

/** UI Markers of the Data Grid (Editor UI 19). The Row UUID is the Item Identity (`data-pae-item`), never displayed. */
export const DATA_GRID_MARKER = 'editor.grid';
export const DATA_GRID_ROW_MARKER = 'editor.grid.row';
export const DATA_GRID_ADD_ROW_MARKER = 'editor.grid.add-row';
export const DATA_GRID_DELETE_ROW_MARKER = 'editor.grid.delete-row';

/** Workbench callbacks of a rendered Data Grid. */
export interface IDataGridHost {
	/** The Shared Selection Context: Row selection and the Row Draft of Add Row. */
	readonly selection: DataEditorSelection;
	/** Destructive confirmation (Workbench dialog) of a Delete Row; `rowLabel` is human text, never the UUID. */
	confirmDeleteRow(rowLabel: string): Promise<boolean>;
	/** A Delete Row changed the Raw Data: surfaces re-read it. */
	changed(): void;
	/** A rejected Delete Row (diagnostic text). */
	report(message: string): void;
}

/**
 * Renders the loaded {@link DataGridModel} as the Editor Area Data Grid (Editor UI 6 Structural / Property Responsibility):
 *
 * ```text
 * Add Row    -> unsaved Row Draft in the Registry Driven Inspector (Selection); nothing is INSERTed, the Grid is unchanged
 * Delete Row -> destructive confirmation -> DELETE by the Row's Item Identity
 * Cells      -> display only (Kind Dispatch display label); a Row's values are edited and saved in the Inspector
 * ```
 *
 * Add Row is an Icon Button of the Grid; Delete Row is a destructive Icon Button on its Row, carrying the Row's Item Identity.
 */
export function appendDataGrid(parent: HTMLElement, model: DataGridModel, host: IDataGridHost): void {
	const selection = host.selection;
	append(parent, $('h2', undefined, getRegistryDisplayText(model.table)));

	const toolbar = append(parent, $('.pae-grid-actions'));
	const addLabel = localize('primitiveAppEditor.dataGrid.addRow', "Add Row");
	const add = append(toolbar, $('button.pae-icon-button.codicon.codicon-add', { type: 'button', title: addLabel, 'aria-label': addLabel, 'data-pae-marker': DATA_GRID_ADD_ROW_MARKER }));
	let selectedRow: HTMLElement | undefined;
	add.addEventListener('click', () => {
		selectedRow?.classList.remove('selected');
		selectedRow = undefined;
		model.addRow(selection);
	});

	const grid = append(parent, $('table', { role: 'grid', 'data-pae-marker': DATA_GRID_MARKER }));
	const head = append(append(grid, $('thead')), $('tr'));
	for (const column of model.columns) {
		append(head, $('th', undefined, column.header));
	}
	append(head, $('th', { 'aria-label': localize('primitiveAppEditor.dataGrid.rowActions', "Row actions") }));
	const body = append(grid, $('tbody'));
	model.rows.forEach((row, index) => {
		const tr = append(body, $('tr', { 'data-pae-marker': DATA_GRID_ROW_MARKER, 'data-pae-item': row.uuid }));
		for (const cell of row.cells) {
			const text = cell.unresolved
				? localize('primitiveAppEditor.dataGrid.unresolved', "Unresolved value")
				: cell.displayValue ?? (cell.value === null || cell.value === undefined ? '' : String(cell.value));
			append(tr, $('td', undefined, text));
		}
		const current = selection.selection;
		if (current && !current.draft && current.uuid === row.uuid && current.table_uuid === model.table.uuid) {
			selectedRow = tr;
			tr.classList.add('selected');
		}
		tr.addEventListener('click', () => {
			model.selectRow(row.uuid, selection);
			selectedRow?.classList.remove('selected');
			selectedRow = tr;
			tr.classList.add('selected');
		});

		const rowText = localize('primitiveAppEditor.dataGrid.rowLabel', "Row {0}", index + 1);
		const deleteLabel = localize('primitiveAppEditor.dataGrid.deleteRowLabel', "Delete {0}", rowText);
		const actions = append(tr, $('td.pae-grid-row-actions'));
		const remove = append(actions, $('button.pae-icon-button.codicon.codicon-trash.pae-destructive', {
			type: 'button', title: deleteLabel, 'aria-label': deleteLabel, 'data-pae-marker': DATA_GRID_DELETE_ROW_MARKER, 'data-pae-item': row.uuid,
		})) as HTMLButtonElement;
		remove.addEventListener('click', event => {
			// The Row's own action: it does not select the Row.
			event.stopPropagation();
			void deleteRow(model, host, row.uuid, rowText, remove);
		});
	});
}

async function deleteRow(model: DataGridModel, host: IDataGridHost, rowUuid: string, rowText: string, button: HTMLButtonElement): Promise<void> {
	if (button.disabled || !await host.confirmDeleteRow(rowText)) {
		return;
	}
	button.disabled = true;
	try {
		await model.deleteRow(rowUuid, host.selection);
	} catch (error) {
		button.disabled = false;
		host.report(error instanceof Error ? error.message : String(error));
		return;
	}
	host.changed();
}
