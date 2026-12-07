/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Registry-driven property Components in the Inspector (editor.registry-ui-surface)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (6. Component Dispatch), App Editer.md (25, 39)
 *  Boundary: Editor UI.md (7. Inspector Layout, 8. Icon Button, 16. Explanation / Help, 19. UI Marker)
 *--------------------------------------------------------------------------------------------*/

import { $, append, isHTMLInputElement } from '../../../../base/browser/dom.js';
import { localize } from '../../../../nls.js';
import { EditorControlType } from '../common/editorControls.js';
import { IInspectorPropertyComponent } from '../common/inspector.js';
import { formatInspectorPropertyInput, InspectorPropertyInput } from '../common/inspectorProperty.js';

/** UI Markers of the property Components (Editor UI 19). The column UUID is the Item Identity, never displayed. */
export const INSPECTOR_PROPERTY_MARKER = 'inspector.property';
export const INSPECTOR_PROPERTY_CONTROL_MARKER = 'inspector.property.control';
export const INSPECTOR_PROPERTY_MESSAGE_MARKER = 'inspector.property.message';
export const INSPECTOR_PROPERTY_HELP_MARKER = 'inspector.property.help';

/** Edit Value request of one Component; returns the re-validated Component (or undefined when it is gone). */
export type InspectorPropertyEdit = (columnUuid: string, input: InspectorPropertyInput) => IInspectorPropertyComponent | undefined;

let controlId = 0;

function createControl(component: IInspectorPropertyComponent): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement {
	const { control, state } = component;
	const input = formatInspectorPropertyInput(control, state.value);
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

function readControl(element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): InspectorPropertyInput {
	return isHTMLInputElement(element) && element.type === 'checkbox' ? element.checked : element.value;
}

/**
 * Appends one property row: label, the Component Kind Dispatch chose, a help Icon Button whose Tooltip /
 * Accessible Label give the short explanation and whose popover gives the details, and the Inline Message of
 * an invalid value. A `writable=false` column is a disabled control whose explanation stays reachable.
 */
function appendInspectorProperty(parent: HTMLElement, component: IInspectorPropertyComponent, edit: InspectorPropertyEdit): void {
	const { control } = component;
	const item = control.columnUuid;
	const id = `pae-inspector-property-${++controlId}`;
	const row = append(parent, $('.pae-property', { 'data-pae-marker': INSPECTOR_PROPERTY_MARKER, 'data-pae-item': item }));
	append(row, $('label.pae-property-label', { for: id }, control.label));
	const element = append(row, createControl(component));
	element.id = id;
	element.classList.add('pae-property-control');
	element.setAttribute('data-pae-marker', INSPECTOR_PROPERTY_CONTROL_MARKER);
	element.setAttribute('data-pae-item', item);
	element.title = control.explanation.tooltip;
	if (control.readOnly) {
		element.disabled = true;
		element.setAttribute('aria-readonly', 'true');
	}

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

	let message: HTMLElement | undefined;
	const update = (current: IInspectorPropertyComponent): void => {
		const state = current.state.invalid ? 'invalid' : 'valid';
		row.setAttribute('data-pae-state', state);
		element.setAttribute('data-pae-state', state);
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
	if (!control.readOnly) {
		element.addEventListener('change', () => {
			const next = edit(item, readControl(element));
			if (next) {
				update(next);
			}
		});
	}
}

/** Appends the Properties Section: one Registry-driven Component per column, in Registry order. */
export function appendInspectorProperties(parent: HTMLElement, components: readonly IInspectorPropertyComponent[], edit: InspectorPropertyEdit): HTMLElement {
	const section = append(parent, $('.pae-properties', { 'data-pae-marker': 'inspector.properties' }));
	for (const component of components) {
		appendInspectorProperty(section, component, edit);
	}
	return section;
}
