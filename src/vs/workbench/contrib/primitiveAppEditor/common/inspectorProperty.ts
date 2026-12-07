/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Registry-driven property Components in the Inspector (editor.registry-ui-surface)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (6. Component Dispatch),
 *  App Editer.md (25. Kind Dispatch, 39. Inspector)
 *  Boundary: Editor UI.md (2, 4, 6, 7, 8, 15, 16, 19)
 *--------------------------------------------------------------------------------------------*/

import { hasKey } from '../../../../base/common/types.js';
import { EditorControlType, IEditorControl } from './editorControls.js';
import { isRegistryUuid, normalizeRegistryUuid } from './registryIdentity.js';
import { formatTimestampInput, getLocalTimeZone, parseTimestampInput } from './timestampTimeZone.js';

/**
 * Edit Value of one Registry-driven property Component of the Inspector.
 *
 * ```text
 * Selection -> Registry Resolve -> Kind Dispatch -> Editor Component (IEditorControl)
 *   -> Edit Value (draft, validated with the Registry column) -> Save -> update
 * ```
 *
 * The presentation input of a Component (the text of a field, the state of a checkbox, the option
 * value of a select) is converted to the stored value by the Component type that Kind Dispatch chose;
 * no table / column specific form exists. A draft is UI state only: it is never persisted, never
 * changes Raw Data and is discarded when the Selection changes. Validation is the Registry check the
 * Resolver runs on Save, so an invalid draft is shown as an Inline Message and blocks Save.
 */

/** Value a scalar presentation control reports: text / option value, or the checked state of a checkbox. */
export type InspectorPropertyElementInput = string | boolean;

/** Value a presentation control reports; an `array_editor` reports the input of every element, in order. */
export type InspectorPropertyInput = InspectorPropertyElementInput | readonly InspectorPropertyElementInput[];

/** Result of reading a presentation input: the stored value, or why it cannot be one (Inline Message). */
export type InspectorPropertyParse =
	| { readonly value: unknown }
	| { readonly message: string };

/**
 * Presentation input of a stored value for the Component of `control`. `enum` / related `uuid` values stay
 * the option value (the select shows the resolved label; the UUID is never rendered as text). A `uuid`
 * without a Relation (`uuid_field`) is Application Data with no human label: its UUID text is the input.
 * A `timestamp` (stored UTC) is the local date time of the display time zone `timeZone` (Editor UI 6 Date / Timestamp Input);
 * a `date` stays the YYYY-MM-DD text (no conversion).
 */
export function formatInspectorPropertyInput(control: Pick<IEditorControl, 'control' | 'element'>, value: unknown, timeZone: string = getLocalTimeZone()): InspectorPropertyInput {
	if (control.control === EditorControlType.ArrayEditor) {
		// array_editor: one input per element, formatted by the element Component (absent = no element).
		const element = control.element ?? { control: EditorControlType.TextField };
		return Array.isArray(value) ? value.map(item => formatInspectorPropertyInput(element, item, timeZone) as InspectorPropertyElementInput) : [];
	}
	if (control.control === EditorControlType.Checkbox) {
		return value === true;
	}
	if (value === null || value === undefined) {
		return '';
	}
	switch (control.control) {
		case EditorControlType.JsonEditor:
			return JSON.stringify(value, undefined, 2) ?? '';
		case EditorControlType.DateTimePicker:
			return typeof value === 'string' ? formatTimestampInput(value, timeZone) : String(value);
		default:
			return typeof value === 'string' ? value : String(value);
	}
}

/**
 * Read the presentation input of the Component of `control` as a stored value. The meaning of an
 * empty input is decided by the Registry Column `not_null` (`control.required`), never per Component
 * (Editor UI 6 Empty Value):
 *
 * ```text
 * not_null = false: empty input -> absent (null); the empty text of a text_field is null too, never ''
 * not_null = true : empty text of a text_field -> '' (a value)
 *                   any other empty input -> absent (null) -> Validation "A value is required."
 * ```
 *
 * A `datetime_picker` input is the local date time of the display time zone `timeZone`, saved as ISO 8601 UTC.
 *
 * The result is not yet validated against the Registry (`validateEditorValue`).
 */
export function parseInspectorPropertyInput(control: Pick<IEditorControl, 'control' | 'required' | 'element'>, input: InspectorPropertyInput, timeZone: string = getLocalTimeZone()): InspectorPropertyParse {
	if (control.control === EditorControlType.ArrayEditor) {
		return parseArrayInput(control, input, timeZone);
	}
	if (Array.isArray(input)) {
		return { message: 'Not a single value.' };
	}
	if (control.control === EditorControlType.Checkbox) {
		return { value: input === true };
	}
	const text = typeof input === 'string' ? input : String(input);
	if (control.control === EditorControlType.TextField) {
		// Clearing a nullable text is the removal of the value (absent): the Inspector never saves ''.
		return { value: text === '' && !control.required ? null : text };
	}
	if (text.trim() === '') {
		return { value: null };
	}
	switch (control.control) {
		case EditorControlType.NumberField: {
			const value = Number(text.trim());
			return Number.isFinite(value) ? { value } : { message: 'Not a number.' };
		}
		case EditorControlType.JsonEditor:
			try {
				return { value: JSON.parse(text) };
			} catch {
				return { message: 'Not valid JSON.' };
			}
		case EditorControlType.UuidField: {
			// The uuid_field value is a UUID text; a valid UUID is stored lower-case, an invalid one stays as typed for the Inline Message.
			const uuid = text.trim();
			return { value: isRegistryUuid(uuid) ? normalizeRegistryUuid(uuid) : uuid };
		}
		case EditorControlType.DateTimePicker: {
			// `datetime-local` has no zone: the input is read in the display time zone and stored as ISO 8601 UTC.
			const value = parseTimestampInput(text, timeZone);
			return value === undefined ? { message: 'Not a valid timestamp value.' } : { value };
		}
		default:
			return { value: text };
	}
}

/**
 * `array_editor` input (8. Array): every element input is read by the element Component as a required value
 * (an element is never absent; the empty text of a text element is ''). No element is the empty List, a value;
 * for a nullable column it is the absent value instead, as for any empty input (Editor UI 6 Empty Value).
 */
function parseArrayInput(control: Pick<IEditorControl, 'required' | 'element'>, input: InspectorPropertyInput, timeZone: string): InspectorPropertyParse {
	if (!Array.isArray(input)) {
		return { message: 'Not a list.' };
	}
	if (input.length === 0) {
		return { value: control.required ? [] : null };
	}
	const element = { control: control.element?.control ?? EditorControlType.TextField, required: true };
	const values: unknown[] = [];
	for (let position = 0; position < input.length; position++) {
		const parsed = parseInspectorPropertyInput(element, input[position], timeZone);
		if (hasKey(parsed, { message: true })) {
			return { message: `Element ${position + 1}: ${parsed.message}` };
		}
		if (parsed.value === null) {
			return { message: `Element ${position + 1}: A value is required.` };
		}
		values.push(parsed.value);
	}
	return { value: values };
}

/** Edit state of one property Component. */
export interface IInspectorPropertyState {
	/** Value the Component presents: the draft when edited, else the stored Raw Data value. */
	readonly value: unknown;
	/** The draft differs from the stored value and would be saved. */
	readonly dirty: boolean;
	/** Inline Message of an invalid draft / stored value; absent when valid. */
	readonly message?: string;
	readonly invalid: boolean;
	/** The Registry Service rejected the Save of this draft: the value is not stored (Editor UI 6 Inline Validation). */
	readonly rejected?: boolean;
}

/** One edited, not yet saved, property value. */
export interface IInspectorPropertyDraft {
	readonly value: unknown;
	readonly message?: string;
	/** The presentation input could not be read into a value (`value` is the input as entered). */
	readonly unparsed?: boolean;
	/** The Registry Service rejected the Save of this draft; `message` is the reject reason. */
	readonly rejected?: boolean;
}

function sameValue(left: unknown, right: unknown): boolean {
	return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
}

/**
 * Edit state of a Component from its stored control model and an optional draft. The draft is the
 * value already normalized by {@link parseInspectorPropertyInput}, so dirty compares the normalized
 * value with the stored one: a nullable text stored as `null`, edited and cleared again, is not dirty.
 */
export function createInspectorPropertyState(control: IEditorControl, draft: IInspectorPropertyDraft | undefined): IInspectorPropertyState {
	if (!draft) {
		const message = control.explanation.message;
		return Object.freeze({ value: control.value, dirty: false, invalid: message !== undefined, ...(message === undefined ? {} : { message }) });
	}
	return Object.freeze({
		value: draft.value,
		dirty: !sameValue(draft.value, control.value),
		invalid: draft.message !== undefined,
		...(draft.message === undefined ? {} : { message: draft.message }),
		...(draft.rejected ? { rejected: true } : {}),
	});
}

/** Aggregate edit state of the Properties Section, exposed to the Inspector Save action. */
export interface IInspectorPropertiesSaveState {
	/** At least one writable property has an unsaved draft. */
	readonly dirty: boolean;
	/** At least one edited property is invalid: Save is disabled until it is corrected. */
	readonly invalid: boolean;
	/** Save may run: dirty and not invalid. */
	readonly enabled: boolean;
}

export function createInspectorPropertiesSaveState(states: readonly { readonly readOnly: boolean; readonly state: IInspectorPropertyState }[]): IInspectorPropertiesSaveState {
	const edited = states.filter(entry => !entry.readOnly && entry.state.dirty);
	const dirty = edited.length > 0;
	const invalid = states.some(entry => !entry.readOnly && entry.state.dirty && entry.state.invalid);
	return Object.freeze({ dirty, invalid, enabled: dirty && !invalid });
}
