/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Registry Editor Tab (editor.registry-editor)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (39. Registry Editor Tab), Editor UI.md (9. Registry Definition Creation)
 *  Boundary: Editor UI.md (6. Structural / Property Responsibility, 8. Icon Button Regulation, 10, 19. UI Marker Regulation)
 *--------------------------------------------------------------------------------------------*/

import { $, append } from '../../../../base/browser/dom.js';
import { localize } from '../../../../nls.js';
import { DataEditorSelection } from '../common/dataEditor.js';
import { IDynamicResolveContext } from '../common/dynamicResolve.js';
import { EnumValuesNotSavedError, IRegistryEditorView, IRelationJoinColumnChoice, RegistryDefinitionKind, registryDefinitionKindLabel, RegistryEditorModel } from '../common/registryEditor.js';
import { relationTypes } from '../common/relationRegistry.js';
import { getRegistryDisplayText } from '../common/registryIdentity.js';
import { TableColumnElementKind, tableColumnElementKinds, TableColumnKind, tableColumnKinds } from '../common/tableRegistry.js';

/** UI Markers of the Registry Editor Tab (Editor UI 19). A column UUID is the Item Identity (`data-pae-item`), never displayed. */
export const REGISTRY_EDITOR_MARKERS = Object.freeze({
	columns: 'editor.registry.columns',
	column: 'editor.registry.column',
	/** The display name / the kind and attributes of one column as separate elements (Editor UI 9 Column); `data-pae-item` is the column UUID. */
	columnLabel: 'editor.registry.column.label',
	columnKind: 'editor.registry.column.kind',
	addColumn: 'editor.registry.add-column',
	removeColumn: 'editor.registry.remove-column',
	moveColumn: 'editor.registry.move-column',
	enumValues: 'editor.registry.enum-values',
	/** Inline reason of a value edit that was not saved, next to the value list (Editor UI 9 / 6 Registry Save Rejection Target). */
	enumValuesMessage: 'editor.registry.enum-values.message',
	enumValue: 'editor.registry.enum-value',
	/** The label / value of one enum value as separate elements (Editor UI 9 Enum); `data-pae-item` is the enum value (unique in the enum). */
	enumValueLabel: 'editor.registry.enum-value.label',
	enumValueValue: 'editor.registry.enum-value.value',
	/** Enum values / Relation joins have no UUID: their item is identified by its display text (Editor UI 19). */
	addEnumValue: 'editor.registry.add-enum-value',
	removeEnumValue: 'editor.registry.remove-enum-value',
	moveEnumValue: 'editor.registry.move-enum-value',
	relationJoins: 'editor.registry.relation-joins',
	/** Inline reason of a join edit that was not saved, next to the join list (Editor UI 9 / 6 Inline Validation). */
	relationJoinsMessage: 'editor.registry.relation-joins.message',
	relationJoin: 'editor.registry.relation-join',
	addRelationJoin: 'editor.registry.add-relation-join',
	removeRelationJoin: 'editor.registry.remove-relation-join',
	moveRelationJoin: 'editor.registry.move-relation-join',
	delete: 'editor.registry.delete',
});

/** Workbench callbacks of a rendered Registry Editor Tab. */
export interface IRegistryEditorHost {
	/** The Shared Selection Context: a column / the definition selected in the Tab updates the Inspector. */
	readonly selection: DataEditorSelection;
	/** Workbench Quick Pick of a structural parameter (column kind, enum, join table / column / type). */
	pick(title: string, choices: readonly { readonly label: string; readonly description?: string; readonly value: string }[]): Promise<string | undefined>;
	/** Destructive confirmation (Workbench dialog) of the definition Delete. */
	confirmDelete(kindLabel: string, label: string): Promise<boolean>;
	/** A structural edit changed the Registry: surfaces (Side Bar, Inspector, this Tab) re-read it. */
	changed(): void;
	/** A rejected Mutation (diagnostic text). */
	report(message: string): void;
}

function iconButton(parent: HTMLElement, icon: string, label: string, marker: string, item?: string, options: { readonly destructive?: boolean; readonly disabled?: boolean } = {}): HTMLButtonElement {
	const button = append(parent, $(`button.pae-icon-button.codicon.codicon-${icon}${options.destructive ? '.pae-destructive' : ''}`, {
		type: 'button', title: label, 'aria-label': label, 'data-pae-marker': marker, ...(item === undefined ? {} : { 'data-pae-item': item }),
	})) as HTMLButtonElement;
	button.disabled = options.disabled === true;
	return button;
}

/**
 * Inline Message next to a structural list (Editor UI 6 Inline Validation): why its last edit was not saved; no UUID.
 * Returns the function that shows the current reason (`undefined` = none).
 */
function appendListMessage(parent: HTMLElement, list: HTMLElement, marker: string, read: () => string | undefined): () => void {
	const message = append(parent, $('.pae-inline-message', { role: 'alert', 'data-pae-marker': marker }));
	const show = () => {
		const text = read();
		message.textContent = text ?? '';
		message.hidden = text === undefined;
		message.setAttribute('data-pae-state', text === undefined ? 'valid' : 'invalid');
		if (text === undefined) {
			list.removeAttribute('aria-invalid');
		} else {
			list.setAttribute('aria-invalid', 'true');
		}
	};
	show();
	return show;
}

/**
 * Renders the Registry Editor Tab of one definition (App Editer 39): the structure of the definition — Table columns,
 * Enum values, Relation joins — with add / remove / reorder Icon Buttons and the destructive Delete of the definition.
 * Individual properties (name / label / kind / not_null / ...) are not edited here: selecting the definition or a
 * column puts it in the Shared Selection Context, and the Registry Driven Inspector edits it (Editor UI 6).
 * A Function is presented read only (function_registry is registered by the Function Scan).
 */
export function appendRegistryEditor(parent: HTMLElement, context: IDynamicResolveContext, view: IRegistryEditorView, model: RegistryEditorModel, host: IRegistryEditorHost): void {
	const title = append(parent, $('h2', { tabIndex: 0 }, view.label));
	title.addEventListener('click', () => host.selection.select(Object.freeze({ uuid: view.uuid })));

	const report = (error: unknown) => host.report(error instanceof Error ? error.message : String(error));
	const run = async (button: HTMLButtonElement | undefined, work: () => Promise<unknown>, rejected: (error: unknown) => void | Promise<void> = report) => {
		if (button?.disabled) {
			return;
		}
		if (button) {
			button.disabled = true;
		}
		try {
			await work();
		} catch (error) {
			if (button) {
				button.disabled = false;
			}
			await rejected(error);
			return;
		}
		host.changed();
	};

	const toolbar = append(parent, $('.pae-grid-actions'));
	switch (view.kind) {
		case RegistryDefinitionKind.Table: {
			append(parent, $('p.pae-description', undefined, localize('primitiveAppEditor.registryEditor.schema', "Schema: {0}", view.schema)));
			const addLabel = localize('primitiveAppEditor.registryEditor.addColumn', "Add Column");
			const add = iconButton(toolbar, 'add', addLabel, REGISTRY_EDITOR_MARKERS.addColumn);
			add.addEventListener('click', () => void addColumn(context, view.uuid, model, host, add, run));
			const list = append(parent, $('ul', { role: 'list', 'data-pae-marker': REGISTRY_EDITOR_MARKERS.columns }));
			const items: HTMLElement[] = [];
			for (const column of view.columns) {
				const selected = host.selection.selection?.uuid === column.uuid && host.selection.selection.table_uuid === undefined;
				const item = append(list, $(`li.pae-registry-column${selected ? '.selected' : ''}`, { tabIndex: 0, 'data-pae-marker': REGISTRY_EDITOR_MARKERS.column, 'data-pae-item': column.uuid, ...(selected ? { 'aria-selected': 'true' } : {}) }));
				items.push(item);
				// Display name and kind / attributes are distinguishable elements, never one concatenated word (Editor UI 9 Column):
				// the space separates them when the item is read as text, the flex gap separates them visually.
				append(item, $('span.pae-label', { 'data-pae-marker': REGISTRY_EDITOR_MARKERS.columnLabel, 'data-pae-item': column.uuid }, column.label));
				item.append(' ');
				append(item, $('span.pae-description.pae-registry-column-kind', { 'data-pae-marker': REGISTRY_EDITOR_MARKERS.columnKind, 'data-pae-item': column.uuid }, column.description));
				item.addEventListener('click', () => {
					for (const other of items) {
						other.classList.remove('selected');
						other.removeAttribute('aria-selected');
					}
					item.classList.add('selected');
					item.setAttribute('aria-selected', 'true');
					host.selection.select(Object.freeze({ uuid: column.uuid }));
				});
				const actions = append(item, $('span.pae-actions'));
				const up = iconButton(actions, 'arrow-up', localize('primitiveAppEditor.registryEditor.moveUp', "Move {0} up", column.label), REGISTRY_EDITOR_MARKERS.moveColumn, column.uuid, { disabled: column.first });
				const down = iconButton(actions, 'arrow-down', localize('primitiveAppEditor.registryEditor.moveDown', "Move {0} down", column.label), REGISTRY_EDITOR_MARKERS.moveColumn, column.uuid, { disabled: column.last });
				const remove = iconButton(actions, 'trash', localize('primitiveAppEditor.registryEditor.removeColumn', "Remove {0}", column.label), REGISTRY_EDITOR_MARKERS.removeColumn, column.uuid, { destructive: true });
				up.addEventListener('click', event => { event.stopPropagation(); void run(up, () => model.moveColumn(view.uuid, column.uuid, -1)); });
				down.addEventListener('click', event => { event.stopPropagation(); void run(down, () => model.moveColumn(view.uuid, column.uuid, 1)); });
				remove.addEventListener('click', event => {
					event.stopPropagation();
					void run(remove, async () => {
						await model.removeColumn(view.uuid, column.uuid);
						if (host.selection.selection?.uuid === column.uuid) {
							host.selection.select(undefined);
						}
					});
				});
			}
			break;
		}
		case RegistryDefinitionKind.Enum: {
			const addLabel = localize('primitiveAppEditor.registryEditor.addValue', "Add Value");
			const add = iconButton(toolbar, 'add', addLabel, REGISTRY_EDITOR_MARKERS.addEnumValue);
			const list = append(parent, $('ul', { role: 'list', 'data-pae-marker': REGISTRY_EDITOR_MARKERS.enumValues }));
			const showMessage = appendListMessage(parent, list, REGISTRY_EDITOR_MARKERS.enumValuesMessage, () => model.enumValuesMessage(view.uuid));
			const runValues: Run = async (button, work) => {
				await run(button, work, async error => {
					// The rejection is visible while the names of its Raw Data are read; Diagnostics gets the same final wording.
					showMessage();
					if (error instanceof EnumValuesNotSavedError) {
						host.report(await error.described);
					} else {
						report(error);
					}
				});
				showMessage();
			};
			add.addEventListener('click', () => void runValues(add, () => model.addEnumValue(view.uuid)));
			for (const value of view.values) {
				// Label and value are distinguishable elements, never one concatenated word (Editor UI 9 Enum):
				// the value is a separate monospace element, shown only when it differs from the label.
				const item = append(list, $('li.pae-enum-value', { 'data-pae-marker': REGISTRY_EDITOR_MARKERS.enumValue }));
				append(item, $('span.pae-label', { 'data-pae-marker': REGISTRY_EDITOR_MARKERS.enumValueLabel, 'data-pae-item': value.value }, value.label));
				if (value.label !== value.value) {
					append(item, $('code.pae-description.pae-enum-value-value', { 'data-pae-marker': REGISTRY_EDITOR_MARKERS.enumValueValue, 'data-pae-item': value.value }, value.value));
				}
				const actions = append(item, $('span.pae-actions'));
				const up = iconButton(actions, 'arrow-up', localize('primitiveAppEditor.registryEditor.moveUp', "Move {0} up", value.label), REGISTRY_EDITOR_MARKERS.moveEnumValue, undefined, { disabled: value.first });
				const down = iconButton(actions, 'arrow-down', localize('primitiveAppEditor.registryEditor.moveDown', "Move {0} down", value.label), REGISTRY_EDITOR_MARKERS.moveEnumValue, undefined, { disabled: value.last });
				const remove = iconButton(actions, 'trash', localize('primitiveAppEditor.registryEditor.removeValue', "Remove {0}", value.label), REGISTRY_EDITOR_MARKERS.removeEnumValue, undefined, { destructive: true });
				up.addEventListener('click', () => void runValues(up, () => model.moveEnumValue(view.uuid, value.position, -1)));
				down.addEventListener('click', () => void runValues(down, () => model.moveEnumValue(view.uuid, value.position, 1)));
				remove.addEventListener('click', () => void runValues(remove, () => model.removeEnumValue(view.uuid, value.position)));
			}
			break;
		}
		case RegistryDefinitionKind.Relation: {
			const addLabel = localize('primitiveAppEditor.registryEditor.addJoin', "Add Join");
			const add = iconButton(toolbar, 'add', addLabel, REGISTRY_EDITOR_MARKERS.addRelationJoin);
			const list = append(parent, $('ul', { role: 'list', 'data-pae-marker': REGISTRY_EDITOR_MARKERS.relationJoins }));
			// Inline Validation of the join list (Editor UI 9 / 6): why the last join edit was not saved; no UUID.
			const showMessage = appendListMessage(parent, list, REGISTRY_EDITOR_MARKERS.relationJoinsMessage, () => model.relationJoinMessage(view.uuid));
			const runJoin: Run = async (button, work) => {
				await run(button, work);
				showMessage();
			};
			add.addEventListener('click', () => void addJoin(view.uuid, model, host, add, runJoin, showMessage));
			for (const join of view.joins) {
				const item = append(list, $('li', { 'data-pae-marker': REGISTRY_EDITOR_MARKERS.relationJoin }));
				append(item, $('span.pae-label', undefined, join.label));
				const actions = append(item, $('span.pae-actions'));
				const up = iconButton(actions, 'arrow-up', localize('primitiveAppEditor.registryEditor.moveJoinUp', "Move join {0} up", join.position + 1), REGISTRY_EDITOR_MARKERS.moveRelationJoin, undefined, { disabled: join.first });
				const down = iconButton(actions, 'arrow-down', localize('primitiveAppEditor.registryEditor.moveJoinDown', "Move join {0} down", join.position + 1), REGISTRY_EDITOR_MARKERS.moveRelationJoin, undefined, { disabled: join.last });
				const remove = iconButton(actions, 'trash', localize('primitiveAppEditor.registryEditor.removeJoin', "Remove join {0}", join.position + 1), REGISTRY_EDITOR_MARKERS.removeRelationJoin, undefined, { destructive: true });
				up.addEventListener('click', () => void runJoin(up, () => model.moveRelationJoin(view.uuid, join.position, -1)));
				down.addEventListener('click', () => void runJoin(down, () => model.moveRelationJoin(view.uuid, join.position, 1)));
				remove.addEventListener('click', () => void runJoin(remove, () => model.removeRelationJoin(view.uuid, join.position)));
			}
			break;
		}
		case RegistryDefinitionKind.Renderer:
		case RegistryDefinitionKind.Function: {
			const list = append(parent, $('dl', { 'data-pae-marker': 'editor.definition' }));
			append(list, $('dt', undefined, localize('primitiveAppEditor.executor', "Executor")));
			append(list, $('dd', undefined, view.executor));
			for (const input of view.inputs) {
				append(list, $('dt', undefined, localize('primitiveAppEditor.inputs', "Input")));
				append(list, $('dd', undefined, input));
			}
			if (view.kind === RegistryDefinitionKind.Function) {
				append(list, $('dt', undefined, localize('primitiveAppEditor.output', "Output")));
				append(list, $('dd', undefined, view.output));
			}
			break;
		}
	}

	if (view.deletable) {
		const kindLabel = registryDefinitionKindLabel(view.kind);
		const deleteLabel = localize('primitiveAppEditor.registryEditor.delete', "Delete {0} {1}", kindLabel, view.label);
		const remove = iconButton(toolbar, 'trash', deleteLabel, REGISTRY_EDITOR_MARKERS.delete, undefined, { destructive: true });
		remove.addEventListener('click', () => void (async () => {
			if (remove.disabled || !await host.confirmDelete(kindLabel, view.label)) {
				return;
			}
			await run(remove, async () => {
				await model.delete(view.uuid);
				if (RegistryEditorModel.isOwnedSelection(context, view.uuid, host.selection.selection)) {
					host.selection.select(undefined);
				}
			});
		})());
	}
}

type Run = (button: HTMLButtonElement | undefined, work: () => Promise<unknown>) => Promise<void>;

/**
 * Add Column: the kind (the element kind of an array column, and the enum of an enum column or an array of enum)
 * is chosen with the Workbench Quick Pick; the column is then selected for the Inspector.
 */
async function addColumn(context: IDynamicResolveContext, tableUuid: string, model: RegistryEditorModel, host: IRegistryEditorHost, button: HTMLButtonElement, run: Run): Promise<void> {
	const enums = [...context.enumEntries].sort((a, b) => a.index - b.index);
	const kinds = tableColumnKinds.filter(kind => kind !== TableColumnKind.Enum || enums.length > 0);
	const kind = await host.pick(localize('primitiveAppEditor.registryEditor.columnKind', "Add Column: select the kind"), kinds.map(candidate => ({ label: candidate, value: candidate })));
	if (kind === undefined) {
		return;
	}
	let elementKind: string | undefined;
	if (kind === TableColumnKind.Array) {
		// 8. Array: the elements are values of one scalar kind (no nested List, no json).
		const elementKinds = tableColumnElementKinds.filter(candidate => candidate !== TableColumnKind.Enum || enums.length > 0);
		elementKind = await host.pick(localize('primitiveAppEditor.registryEditor.columnElementKind', "Add Column: select the kind of the array elements"), elementKinds.map(candidate => ({ label: candidate, value: candidate })));
		if (elementKind === undefined) {
			return;
		}
	}
	let enumUuid: string | undefined;
	if (kind === TableColumnKind.Enum || elementKind === TableColumnKind.Enum) {
		enumUuid = await host.pick(localize('primitiveAppEditor.registryEditor.columnEnum', "Add Column: select the enum"), enums.map(entry => ({ label: getRegistryDisplayText(entry), description: entry.name, value: entry.uuid })));
		if (enumUuid === undefined) {
			return;
		}
	}
	await run(button, async () => {
		const uuid = await model.addColumn(tableUuid, {
			kind: kind as TableColumnKind,
			...(elementKind === undefined ? {} : { element_kind: elementKind as TableColumnElementKind }),
			...(enumUuid === undefined ? {} : { enum: enumUuid }),
		});
		host.selection.select(Object.freeze({ uuid }));
	});
}

/** Quick Pick items of join column candidates: a candidate violating a Relation Validate rule shows its reason before selection. */
function joinColumnItems(columns: readonly IRelationJoinColumnChoice[]) {
	return columns.map(column => ({ label: column.label, value: column.value, ...(column.invalidReason === undefined ? {} : { description: column.invalidReason }) }));
}

/**
 * Add Join: join table, main column, join column and relation type are chosen with the Workbench Quick Pick. Every
 * column candidate is evaluated with the Relation Validate rules (Editor UI 9): its reason is shown in the Quick Pick,
 * and a violating candidate selected anyway is not saved; the reason is shown next to the join list instead.
 */
async function addJoin(relationUuid: string, model: RegistryEditorModel, host: IRegistryEditorHost, button: HTMLButtonElement, run: Run, showMessage: () => void): Promise<void> {
	let choices;
	try {
		choices = model.joinChoices(relationUuid);
	} catch (error) {
		host.report(error instanceof Error ? error.message : String(error));
		return;
	}
	if (choices.mainColumns.length === 0 || choices.tables.length === 0) {
		host.report(localize('primitiveAppEditor.registryEditor.joinNeedsColumns', "A join needs the main table and a table to join."));
		return;
	}
	const joinTable = await host.pick(localize('primitiveAppEditor.registryEditor.joinTable', "Add Join: select the join table"), choices.tables.map(table => ({ label: table.label, value: table.uuid })));
	const table = choices.tables.find(candidate => candidate.uuid === joinTable);
	if (!table) {
		return;
	}
	// Candidates are the Registry Columns and the Row Identity (Editor UI 9 / App Editer 10 Row Identity Join).
	const mainPicked = await host.pick(localize('primitiveAppEditor.registryEditor.mainColumn', "Add Join: select the main table column"), joinColumnItems(choices.mainColumns));
	const mainColumn = choices.mainColumns.find(candidate => candidate.value === mainPicked);
	if (mainColumn === undefined) {
		return;
	}
	if (!model.selectRelationJoinCandidate(relationUuid, mainColumn)) {
		showMessage();
		return;
	}
	const joinColumns = model.joinColumnChoices(relationUuid, table.uuid, mainColumn.reference);
	const joinPicked = await host.pick(localize('primitiveAppEditor.registryEditor.joinColumn', "Add Join: select the column of {0}", table.label), joinColumnItems(joinColumns));
	const joinColumn = joinColumns.find(candidate => candidate.value === joinPicked);
	if (joinColumn === undefined) {
		return;
	}
	if (!model.selectRelationJoinCandidate(relationUuid, joinColumn)) {
		showMessage();
		return;
	}
	const relationType = await host.pick(localize('primitiveAppEditor.registryEditor.relationType', "Add Join: select the relation type"), relationTypes.map(type => ({ label: type, value: type })));
	if (relationType === undefined) {
		return;
	}
	await run(button, () => model.addRelationJoin(relationUuid, { joinTable: table.uuid, mainColumn: mainColumn.reference, joinColumn: joinColumn.reference, relationType }));
}
