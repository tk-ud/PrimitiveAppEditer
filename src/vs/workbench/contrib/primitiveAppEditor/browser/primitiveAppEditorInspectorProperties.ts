/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Registry-driven property Components in the Inspector (editor.registry-ui-surface)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (6. Component Dispatch), App Editer.md (25, 39)
 *  Boundary: Editor UI.md (7. Inspector Layout, 8. Icon Button, 16. Explanation / Help, 19. UI Marker)
 *--------------------------------------------------------------------------------------------*/

import { $, append, isHTMLInputElement } from '../../../../base/browser/dom.js';
import { localize } from '../../../../nls.js';
import { EditorControlType, IEditorControl } from '../common/editorControls.js';
import { IInspectorPropertyComponent } from '../common/inspector.js';
import { formatInspectorPropertyInput, InspectorPropertyElementInput, InspectorPropertyInput } from '../common/inspectorProperty.js';
import { formatTimeZoneIndication, getLocalTimeZone } from '../common/timestampTimeZone.js';

/** UI Markers of the property Components (Editor UI 19). The column UUID is the Item Identity, never displayed. */
export const INSPECTOR_PROPERTY_MARKER = 'inspector.property';
export const INSPECTOR_PROPERTY_CONTROL_MARKER = 'inspector.property.control';
export const INSPECTOR_PROPERTY_MESSAGE_MARKER = 'inspector.property.message';
export const INSPECTOR_PROPERTY_HELP_MARKER = 'inspector.property.help';
/** Time zone indication of a datetime picker (Editor UI 6 Date / Timestamp Input): the display time zone its input is read in. */
export const INSPECTOR_PROPERTY_TIME_ZONE_MARKER = 'inspector.property.timezone';
/**
 * Unset Bool (Editor UI 6): the text shown while a Raw Data bool column has no value, and the Icon Button that sets `false`.
 * The checkbox (`inspector.property.control`) carries `data-pae-state` = unset / true / false; valid / invalid stays on its property row.
 */
export const INSPECTOR_PROPERTY_BOOL_UNSET_MARKER = 'inspector.property.bool.unset';
export const INSPECTOR_PROPERTY_BOOL_SET_FALSE_MARKER = 'inspector.property.bool.set-false';
/** array editor (Editor UI 6 Component Dispatch): element List, element row / control / actions, Add Element. */
export const INSPECTOR_ARRAY_MARKERS = Object.freeze({
	elements: 'inspector.property.array.elements',
	element: 'inspector.property.array.element',
	elementControl: 'inspector.property.array.element.control',
	moveUp: 'inspector.property.array.move-up',
	moveDown: 'inspector.property.array.move-down',
	remove: 'inspector.property.array.remove',
	add: 'inspector.property.array.add',
});

/** Edit Value request of one Component; returns the re-validated Component (or undefined when it is gone). */
export type InspectorPropertyEdit = (columnUuid: string, input: InspectorPropertyInput) => IInspectorPropertyComponent | undefined;

let controlId = 0;

/** What a scalar input control is created from: a property Component, or the element Component of an array editor. */
type ScalarControl = Pick<IEditorControl, 'control' | 'required' | 'options' | 'integer' | 'displayValue'>;

function createControl(control: ScalarControl, input: InspectorPropertyInput): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement {
	switch (control.control) {
		case EditorControlType.Checkbox: {
			const element = $('input', { type: 'checkbox' }) as HTMLInputElement;
			element.checked = input === true;
			return element;
		}
		case EditorControlType.Select:
		case EditorControlType.RelationSelect: {
			const element = $('select') as HTMLSelectElement;
			const options = control.options ?? [];
			const value = typeof input === 'string' ? input : '';
			if (!control.required || value === '') {
				append(element, $('option', { value: '' }, ''));
			}
			for (const option of options) {
				append(element, $('option', { value: option.value }, option.label));
			}
			if (value !== '' && !options.some(option => option.value === value)) {
				// The stored value has no option: present its resolved label (never the UUID) so the value is not silently changed.
				append(element, $('option', { value }, control.displayValue ?? localize('primitiveAppEditor.inspector.property.unresolved', "Unresolved value")));
			}
			element.value = value;
			return element;
		}
		case EditorControlType.JsonEditor: {
			const element = $('textarea', { rows: '3', spellcheck: 'false' }) as HTMLTextAreaElement;
			element.value = typeof input === 'string' ? input : '';
			return element;
		}
		default: {
			const type = control.control === EditorControlType.NumberField ? 'number'
				: control.control === EditorControlType.DatePicker ? 'date'
					: control.control === EditorControlType.DateTimePicker ? 'datetime-local'
						: 'text';
			const element = $('input', { type }) as HTMLInputElement;
			if (control.control === EditorControlType.NumberField) {
				element.step = control.integer ? '1' : 'any';
			} else if (control.control === EditorControlType.DateTimePicker) {
				element.step = '1';
			} else if (control.control === EditorControlType.UuidField) {
				// uuid_field: UUID text (8-4-4-4-12 hex) of a `uuid` column without a Relation.
				element.placeholder = '00000000-0000-0000-0000-000000000000';
				element.spellcheck = false;
				element.setAttribute('autocomplete', 'off');
			}
			element.value = typeof input === 'string' ? input : '';
			return element;
		}
	}
}

function readControl(element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): InspectorPropertyElementInput {
	return isHTMLInputElement(element) && element.type === 'checkbox' ? element.checked : element.value;
}

/**
 * Edit Value Commit (Editor UI 6): the Edit Value of a Properties Section Control is committed on every DOM `input`
 * as well as on `change`, so a value typed into a focused Control enables Save at once and one pointer click on Save
 * saves it (no blur / Tab first). The row is updated in place, never re-rendered, so focus and caret stay. A `change`
 * that follows its `input` with the same value is not committed twice.
 */
function onEditValueInput(element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, commit: (value: InspectorPropertyElementInput) => void): void {
	let committed = readControl(element);
	const listener = (): void => {
		const value = readControl(element);
		if (value === committed) {
			return;
		}
		committed = value;
		commit(value);
	};
	element.addEventListener('input', listener);
	element.addEventListener('change', listener);
}

/**
 * Appends one property row: label, the Component Kind Dispatch chose, a help Icon Button whose Tooltip /
 * Accessible Label give the short explanation and whose popover gives the details, and the Inline Message of
 * an invalid value. A `writable=false` column is edited like any other column; its explanation says that it is
 * read-only at runtime (Editor UI 6 Read-only at Runtime Column).
 */
function appendInspectorProperty(parent: HTMLElement, component: IInspectorPropertyComponent, timeZone: string, edit: InspectorPropertyEdit): void {
	const { control } = component;
	const item = control.columnUuid;
	const id = `pae-inspector-property-${++controlId}`;
	const row = append(parent, $('.pae-property', { 'data-pae-marker': INSPECTOR_PROPERTY_MARKER, 'data-pae-item': item }));
	const label = append(row, $('label.pae-property-label', { for: id, id: `${id}-label` }, control.label));
	const array = control.control === EditorControlType.ArrayEditor ? createArrayEditor(component, `${id}-label`, timeZone, edit) : undefined;
	if (array) {
		// A group is not labelable with `for`: the label names it through aria-labelledby.
		label.removeAttribute('for');
	}
	const element = append(row, array?.element ?? createControl(control, formatInspectorPropertyInput(control, component.state.value, timeZone)));
	element.id = id;
	element.classList.add('pae-property-control');
	element.setAttribute('data-pae-marker', INSPECTOR_PROPERTY_CONTROL_MARKER);
	element.setAttribute('data-pae-item', item);
	element.title = control.explanation.tooltip;

	const helpLabel = localize('primitiveAppEditor.inspector.property.help', "{0}. Show details", control.explanation.tooltip);
	const help = append(row, $('button.pae-property-help.codicon.codicon-info', {
		type: 'button', title: control.explanation.tooltip, 'aria-label': helpLabel, 'aria-expanded': 'false',
		'data-pae-marker': INSPECTOR_PROPERTY_HELP_MARKER, 'data-pae-item': item,
	}));
	const details = append(row, $('ul.pae-property-details', { id: `${id}-details`, role: 'note' }));
	details.hidden = true;
	for (const detail of control.explanation.details) {
		append(details, $('li', undefined, detail));
	}
	help.setAttribute('aria-controls', details.id);
	help.addEventListener('click', () => {
		details.hidden = !details.hidden;
		help.setAttribute('aria-expanded', String(!details.hidden));
	});
	// timestamp: the local date time is entered / shown in the display time zone and saved as UTC; the zone (with its
	// offset at the presented instant) is always shown (Editor UI 6 Date / Timestamp Input).
	const zone = control.control === EditorControlType.DateTimePicker || control.element?.control === EditorControlType.DateTimePicker
		? append(row, $('span.pae-property-timezone', { id: `${id}-timezone`, 'data-pae-marker': INSPECTOR_PROPERTY_TIME_ZONE_MARKER, 'data-pae-item': item }))
		: undefined;
	const updateZone = (value: unknown): void => {
		if (zone) {
			const instant = typeof value === 'string' ? Date.parse(value) : Number.NaN;
			zone.textContent = formatTimeZoneIndication(timeZone, Number.isNaN(instant) ? undefined : instant);
			element.setAttribute('aria-description', zone.textContent);
		}
	};

	// Unset Bool (Editor UI 6): an absent bool is indeterminate, never presented as `false`; presenting it commits nothing.
	let unset: HTMLElement | undefined;
	const updateBool = (checkbox: HTMLInputElement, value: unknown): void => {
		const absent = value === null || value === undefined;
		checkbox.indeterminate = absent;
		checkbox.setAttribute('data-pae-state', absent ? 'unset' : String(value === true));
		if (!absent) {
			unset?.remove();
			unset = undefined;
			checkbox.removeAttribute('aria-description');
		} else if (!unset) {
			unset = append(row, $('.pae-property-unset'));
			const text = append(unset, $('span', { 'data-pae-marker': INSPECTOR_PROPERTY_BOOL_UNSET_MARKER, 'data-pae-item': item }, localize('primitiveAppEditor.inspector.property.bool.unset', "Not set")));
			checkbox.setAttribute('aria-description', text.textContent ?? '');
			const setFalse = localize('primitiveAppEditor.inspector.property.bool.setFalse', "Set {0} to false", control.label);
			const button = append(unset, $('button.pae-icon-button.codicon.codicon-circle-slash', {
				type: 'button', title: setFalse, 'aria-label': setFalse, 'data-pae-marker': INSPECTOR_PROPERTY_BOOL_SET_FALSE_MARKER, 'data-pae-item': item,
			}));
			button.addEventListener('click', () => {
				const next = edit(item, false);
				if (next) {
					// The button disappears with the unset state: the keyboard continues on the checkbox.
					checkbox.focus();
					update(next);
				}
			});
		}
	};

	let message: HTMLElement | undefined;
	const update = (current: IInspectorPropertyComponent): void => {
		const state = current.state.invalid ? 'invalid' : 'valid';
		updateZone(current.state.value);
		row.setAttribute('data-pae-state', state);
		if (control.presentsUnset && isHTMLInputElement(element)) {
			updateBool(element, current.state.value);
		} else {
			element.setAttribute('data-pae-state', state);
		}
		// An Edit Value the Registry Service rejected on Save stays an unsaved draft, never presented as stored.
		if (current.state.rejected) {
			row.setAttribute('data-pae-draft', 'rejected');
		} else if (current.state.dirty) {
			row.setAttribute('data-pae-draft', 'unsaved');
		} else {
			row.removeAttribute('data-pae-draft');
		}
		message?.remove();
		message = undefined;
		if (current.state.message !== undefined) {
			message = append(row, $('.pae-property-message.pae-error', {
				id: `${id}-message`, role: 'alert', 'data-pae-marker': INSPECTOR_PROPERTY_MESSAGE_MARKER, 'data-pae-item': item,
			}, current.state.message));
			element.setAttribute('aria-invalid', 'true');
			element.setAttribute('aria-describedby', message.id);
		} else {
			element.removeAttribute('aria-invalid');
			element.removeAttribute('aria-describedby');
		}
	};
	update(component);
	if (array) {
		array.onDidEdit = update;
	} else {
		const scalar = element as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
		onEditValueInput(scalar, value => {
			const next = edit(item, value);
			if (next) {
				update(next);
			}
		});
	}
}

/** Initial input of a new element: unchecked for a checkbox, else empty (Inline Message until a value is entered). */
function newElementInput(control: EditorControlType): InspectorPropertyElementInput {
	return control === EditorControlType.Checkbox ? false : '';
}

interface IArrayEditor {
	readonly element: HTMLElement;
	/** Called with the re-validated Component after every edit (Inline Message / invalid state of the property). */
	onDidEdit?: (component: IInspectorPropertyComponent) => void;
}

/**
 * array editor (Editor UI 6 Component Dispatch, App Editer 8 Array): an ordered List of element Components, each
 * the Kind Dispatch of `element_kind`, with Move Up / Move Down / Remove per element and Add Element. Every edit
 * reports the inputs of all elements as one Edit Value of the property; the List is validated element by element
 * and an invalid element is the Inline Message of the property.
 */
function createArrayEditor(component: IInspectorPropertyComponent, labelId: string, timeZone: string, edit: InspectorPropertyEdit): IArrayEditor {
	const { control } = component;
	const item = control.columnUuid;
	const elementControl: ScalarControl = { control: control.element?.control ?? EditorControlType.TextField, required: true, options: control.element?.options, integer: control.element?.integer };
	const formatted = formatInspectorPropertyInput(control, component.state.value, timeZone);
	const inputs: InspectorPropertyElementInput[] = Array.isArray(formatted) ? [...formatted] : [];
	const group = $('.pae-array-editor', { role: 'group', 'aria-labelledby': labelId });
	const list = append(group, $('ol.pae-array-elements', { 'data-pae-marker': INSPECTOR_ARRAY_MARKERS.elements }));
	const editor: IArrayEditor = { element: group };

	const commit = (): void => {
		const next = edit(item, Object.freeze([...inputs]));
		if (next) {
			editor.onDidEdit?.(next);
		}
	};
	const button = (parent: HTMLElement, icon: string, title: string, marker: string, disabled: boolean, run: () => void): void => {
		const element = append(parent, $(`button.pae-icon-button.codicon.codicon-${icon}`, { type: 'button', title, 'aria-label': title, 'data-pae-marker': marker, 'data-pae-item': item })) as HTMLButtonElement;
		element.disabled = disabled;
		element.addEventListener('click', () => {
			run();
			render();
			commit();
		});
	};
	const render = (): void => {
		list.textContent = '';
		inputs.forEach((input, position) => {
			const elementLabel = localize('primitiveAppEditor.inspector.array.element', "{0} element {1}", control.label, position + 1);
			const row = append(list, $('li.pae-array-element', { 'data-pae-marker': INSPECTOR_ARRAY_MARKERS.element, 'data-pae-item': item }));
			const element = append(row, createControl(elementControl, input));
			element.classList.add('pae-property-control');
			element.setAttribute('data-pae-marker', INSPECTOR_ARRAY_MARKERS.elementControl);
			element.setAttribute('data-pae-item', item);
			element.setAttribute('aria-label', elementLabel);
			element.title = elementLabel;
			onEditValueInput(element, value => {
				inputs[position] = value;
				commit();
			});
			button(row, 'arrow-up', localize('primitiveAppEditor.inspector.array.moveUp', "Move {0} up", elementLabel), INSPECTOR_ARRAY_MARKERS.moveUp, position === 0, () => {
				[inputs[position - 1], inputs[position]] = [inputs[position], inputs[position - 1]];
			});
			button(row, 'arrow-down', localize('primitiveAppEditor.inspector.array.moveDown', "Move {0} down", elementLabel), INSPECTOR_ARRAY_MARKERS.moveDown, position === inputs.length - 1, () => {
				[inputs[position], inputs[position + 1]] = [inputs[position + 1], inputs[position]];
			});
			button(row, 'trash', localize('primitiveAppEditor.inspector.array.remove', "Remove {0}", elementLabel), INSPECTOR_ARRAY_MARKERS.remove, false, () => {
				inputs.splice(position, 1);
			});
		});
	};
	render();
	button(group, 'add', localize('primitiveAppEditor.inspector.array.add', "Add {0} element", control.label), INSPECTOR_ARRAY_MARKERS.add, false, () => {
		inputs.push(newElementInput(elementControl.control));
	});
	return editor;
}

/** Appends the Properties Section: one Registry-driven Component per column, in Registry order; `timestamp` values in the display time zone `timeZone`. */
export function appendInspectorProperties(parent: HTMLElement, components: readonly IInspectorPropertyComponent[], edit: InspectorPropertyEdit, timeZone: string = getLocalTimeZone()): HTMLElement {
	const section = append(parent, $('.pae-properties', { 'data-pae-marker': 'inspector.properties' }));
	for (const component of components) {
		appendInspectorProperty(section, component, timeZone, edit);
	}
	return section;
}
