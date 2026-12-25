/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Registry-driven property Components in the Inspector (editor.registry-ui-surface)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (6, 16, 19), App Editer.md (25, 39)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { hasKey } from '../../../../../base/common/types.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import {
	appendInspectorProperties, INSPECTOR_ARRAY_MARKERS, INSPECTOR_PROPERTY_CONTROL_MARKER, INSPECTOR_PROPERTY_HELP_MARKER, INSPECTOR_PROPERTY_MARKER, INSPECTOR_PROPERTY_MESSAGE_MARKER,
	INSPECTOR_PROPERTY_BOOL_SET_FALSE_MARKER, INSPECTOR_PROPERTY_BOOL_UNSET_MARKER, INSPECTOR_PROPERTY_TIME_ZONE_MARKER,
} from '../../browser/primitiveAppEditorInspectorProperties.js';
import { EditorControlType, IEditorControl } from '../../common/editorControls.js';
import { IInspectorPropertyComponent, InspectorCommand } from '../../common/inspector.js';
import { createInspectorPropertyState, IInspectorPropertyDraft, InspectorPropertyInput, parseInspectorPropertyInput } from '../../common/inspectorProperty.js';
import { TableColumnKind } from '../../common/tableRegistry.js';

const HP = '00000000-0000-4000-8000-0000000000c1';
const TYPE = '00000000-0000-4000-8000-0000000000c2';
const OWNER = '00000000-0000-4000-8000-0000000000c3';
const LOCKED = '00000000-0000-4000-8000-0000000000c4';
const DATA = '00000000-0000-4000-8000-0000000000c5';
const ALICE = '00000000-0000-4000-8000-0000000000b1';

function control(columnUuid: string, kind: TableColumnKind, type: EditorControlType, label: string, value: unknown, extra: Partial<IEditorControl> = {}): IEditorControl {
	return {
		columnUuid, kind, control: type, label, required: false, value,
		explanation: { tooltip: `${label}: ${kind}`, details: [`Kind '${kind}' is defined by the Registry; this control is derived from it.`] },
		...extra,
	};
}

function component(value: IEditorControl, draft?: IInspectorPropertyDraft): IInspectorPropertyComponent {
	return { control: value, state: createInspectorPropertyState(value, draft), save: { command: InspectorCommand.Save, icon: 'save', tooltip: `Save ${value.label}`, destructive: false } };
}

suite('PrimitiveAppEditor Inspector property Components', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const controls = [
		control(HP, TableColumnKind.Int, EditorControlType.NumberField, 'HP', 50, { integer: true }),
		control(TYPE, TableColumnKind.Enum, EditorControlType.Select, 'Type', 'goblin', { options: [{ value: 'goblin', label: 'Goblin' }, { value: 'orc', label: 'Orc' }], displayValue: 'Goblin' }),
		control(OWNER, TableColumnKind.Uuid, EditorControlType.RelationSelect, 'Owner', ALICE, { options: [{ value: ALICE, label: 'Alice' }], displayValue: 'Alice' }),
		control(LOCKED, TableColumnKind.Bool, EditorControlType.Checkbox, 'Locked', true, { explanation: { tooltip: 'Locked: bool (read-only at runtime)', details: ['This column is read-only at runtime: the running application does not change it. Its initial value is edited here.'] } }),
		control(DATA, TableColumnKind.Json, EditorControlType.JsonEditor, 'Data', { a: 1 }),
	];

	function render(edits: [string, InspectorPropertyInput][] = []) {
		const parent = document.createElement('div');
		appendInspectorProperties(parent, controls.map(c => component(c)), (columnUuid, input) => {
			edits.push([columnUuid, input]);
			const edited = controls.find(c => c.columnUuid === columnUuid)!;
			const parsed = parseInspectorPropertyInput(edited, input);
			const message = hasKey(parsed, { message: true }) ? parsed.message : (edited.integer && !Number.isInteger(parsed.value) ? 'Not a valid int value.' : undefined);
			return component(edited, { value: hasKey(parsed, { value: true }) ? parsed.value : input, ...(message ? { message } : {}) });
		});
		return parent;
	}
	const marked = (parent: HTMLElement, marker: string, item: string) => parent.querySelector<HTMLElement>(`[data-pae-marker="${marker}"][data-pae-item="${item}"]`);

	test('each column renders its Kind-dispatched control with the column UUID as Item Identity, never as text', () => {
		const parent = render();
		assert.strictEqual(parent.querySelectorAll(`[data-pae-marker="${INSPECTOR_PROPERTY_MARKER}"]`).length, 5);
		const hp = marked(parent, INSPECTOR_PROPERTY_CONTROL_MARKER, HP) as HTMLInputElement;
		assert.deepStrictEqual([hp.tagName, hp.type, hp.step, hp.value], ['INPUT', 'number', '1', '50']);
		const type = marked(parent, INSPECTOR_PROPERTY_CONTROL_MARKER, TYPE) as HTMLSelectElement;
		assert.deepStrictEqual([type.tagName, type.value, type.selectedOptions[0].textContent], ['SELECT', 'goblin', 'Goblin']);
		const owner = marked(parent, INSPECTOR_PROPERTY_CONTROL_MARKER, OWNER) as HTMLSelectElement;
		assert.deepStrictEqual([owner.value, owner.selectedOptions[0].textContent], [ALICE, 'Alice']);
		assert.strictEqual((marked(parent, INSPECTOR_PROPERTY_CONTROL_MARKER, DATA) as HTMLTextAreaElement).tagName, 'TEXTAREA');
		const label = parent.querySelector<HTMLLabelElement>('label')!;
		assert.strictEqual(label.htmlFor, hp.id);
		assert.ok(!parent.textContent!.includes('0000'), 'UUID is not displayed');
		for (const element of parent.querySelectorAll('[title], [aria-label]')) {
			assert.ok(!`${element.getAttribute('title')}${element.getAttribute('aria-label')}`.includes('0000'), 'UUID is not in Tooltip / Accessible Label');
		}
		assert.ok(!parent.querySelector(`[data-pae-marker="${INSPECTOR_PROPERTY_MESSAGE_MARKER}"]`), 'valid values have no Inline Message');
	});

	test('a uuid column without a Relation renders a uuid_field text input with the UUID value and an Inline Message for an invalid format (editor.uuid-column-input)', () => {
		const TARGET = '00000000-0000-4000-8000-0000000000c6';
		const field = control(TARGET, TableColumnKind.Uuid, EditorControlType.UuidField, 'Target', ALICE);
		const parent = document.createElement('div');
		appendInspectorProperties(parent, [component(field)], (_columnUuid, input) => {
			const parsed = parseInspectorPropertyInput(field, input);
			const value = hasKey(parsed, { value: true }) ? parsed.value : input;
			const message = typeof value === 'string' && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ? 'Not a valid UUID (8-4-4-4-12 hex).' : undefined;
			return component(field, { value, ...(message ? { message } : {}) });
		});
		const input = marked(parent, INSPECTOR_PROPERTY_CONTROL_MARKER, TARGET) as HTMLInputElement;
		assert.deepStrictEqual([input.tagName, input.type, input.value, input.spellcheck], ['INPUT', 'text', ALICE, false]);
		assert.strictEqual(parent.querySelectorAll('select').length, 0, 'no empty select for a uuid column without a Relation');
		input.value = 'abc';
		input.dispatchEvent(new Event('change'));
		assert.strictEqual(marked(parent, INSPECTOR_PROPERTY_MESSAGE_MARKER, TARGET)!.textContent, 'Not a valid UUID (8-4-4-4-12 hex).');
		assert.strictEqual(input.getAttribute('aria-invalid'), 'true');
		input.value = ALICE.toUpperCase();
		input.dispatchEvent(new Event('change'));
		assert.strictEqual(marked(parent, INSPECTOR_PROPERTY_MESSAGE_MARKER, TARGET), null);
	});

	test('an array column renders the array editor: element controls by element_kind, add / remove / reorder, element Inline Message (editor.column-unique-array-ui)', () => {
		const TAGS = '00000000-0000-4000-8000-0000000000c7';
		const options = [{ value: 'fire', label: 'Fire' }, { value: 'water', label: 'Water' }];
		const tags = control(TAGS, TableColumnKind.Array, EditorControlType.ArrayEditor, 'Tags', ['fire', 'water'], { element: { kind: TableColumnKind.Enum, control: EditorControlType.Select, options } });
		const edits: InspectorPropertyInput[] = [];
		const parent = document.createElement('div');
		appendInspectorProperties(parent, [component(tags)], (_columnUuid, input) => {
			edits.push(input);
			const parsed = parseInspectorPropertyInput(tags, input);
			return component(tags, hasKey(parsed, { message: true }) ? { value: input, message: parsed.message } : { value: parsed.value });
		});
		const group = marked(parent, INSPECTOR_PROPERTY_CONTROL_MARKER, TAGS)!;
		assert.deepStrictEqual([group.getAttribute('role'), parent.querySelector('label')!.id === group.getAttribute('aria-labelledby')], ['group', true]);
		const elements = () => [...parent.querySelectorAll<HTMLSelectElement>(`[data-pae-marker="${INSPECTOR_ARRAY_MARKERS.elementControl}"][data-pae-item="${TAGS}"]`)];
		assert.deepStrictEqual(elements().map(element => [element.tagName, element.value, element.selectedOptions[0].textContent, element.getAttribute('aria-label')]), [
			['SELECT', 'fire', 'Fire', 'Tags element 1'], ['SELECT', 'water', 'Water', 'Tags element 2'],
		]);
		const buttons = (marker: string) => [...parent.querySelectorAll<HTMLButtonElement>(`[data-pae-marker="${marker}"][data-pae-item="${TAGS}"]`)];
		assert.deepStrictEqual(buttons(INSPECTOR_ARRAY_MARKERS.moveUp).map(button => button.disabled), [true, false]);
		assert.deepStrictEqual(buttons(INSPECTOR_ARRAY_MARKERS.moveDown).map(button => button.disabled), [false, true]);
		assert.ok(buttons(INSPECTOR_ARRAY_MARKERS.remove).every(button => button.getAttribute('aria-label')!.startsWith('Remove Tags element')));

		buttons(INSPECTOR_ARRAY_MARKERS.moveDown)[0].click();
		assert.deepStrictEqual(edits.at(-1), ['water', 'fire']);
		assert.deepStrictEqual(elements().map(element => element.value), ['water', 'fire']);

		// Add Element: a new empty element is invalid (an element is never absent) until a value is selected.
		buttons(INSPECTOR_ARRAY_MARKERS.add)[0].click();
		assert.deepStrictEqual(edits.at(-1), ['water', 'fire', '']);
		assert.strictEqual(marked(parent, INSPECTOR_PROPERTY_MESSAGE_MARKER, TAGS)!.textContent, 'Element 3: A value is required.');
		assert.strictEqual(group.getAttribute('data-pae-state'), 'invalid');
		const added = elements()[2];
		added.value = 'fire';
		added.dispatchEvent(new Event('change'));
		assert.deepStrictEqual(edits.at(-1), ['water', 'fire', 'fire']);
		assert.strictEqual(marked(parent, INSPECTOR_PROPERTY_MESSAGE_MARKER, TAGS), null);

		buttons(INSPECTOR_ARRAY_MARKERS.remove)[0].click();
		assert.deepStrictEqual(edits.at(-1), ['fire', 'fire']);
		assert.strictEqual(elements().length, 2);
		assert.ok(!parent.textContent!.includes('0000'), 'UUID is not displayed');
	});

	test('an array element commits its Edit Value on input without re-rendering the element (Editor UI 6 Edit Value Commit, editor.inspector-input-commit)', () => {
		const NAMES = '00000000-0000-4000-8000-0000000000c8';
		const names = control(NAMES, TableColumnKind.Array, EditorControlType.ArrayEditor, 'Names', ['a', 'b'], { element: { kind: TableColumnKind.Text, control: EditorControlType.TextField } });
		const edits: InspectorPropertyInput[] = [];
		const parent = document.createElement('div');
		appendInspectorProperties(parent, [component(names)], (_columnUuid, input) => {
			edits.push(input);
			const parsed = parseInspectorPropertyInput(names, input);
			return component(names, hasKey(parsed, { message: true }) ? { value: input, message: parsed.message } : { value: parsed.value });
		});
		const elements = () => [...parent.querySelectorAll<HTMLInputElement>(`[data-pae-marker="${INSPECTOR_ARRAY_MARKERS.elementControl}"][data-pae-item="${NAMES}"]`)];
		const second = elements()[1];
		second.value = 'bc';
		second.dispatchEvent(new Event('input'));
		second.dispatchEvent(new Event('change'));
		second.value = '';
		second.dispatchEvent(new Event('input'));
		assert.deepStrictEqual({ edits, same: elements()[1] === second, value: second.value }, {
			edits: [['a', 'bc'], ['a', '']], same: true, value: '',
		});
	});

	test('a datetime picker presents the stored UTC instant in the display time zone, shows the zone and reports the local input (editor.timestamp-timezone)', () => {
		const AT = '00000000-0000-4000-8000-0000000000c9';
		const DAY = '00000000-0000-4000-8000-0000000000ca';
		const at = control(AT, TableColumnKind.Timestamp, EditorControlType.DateTimePicker, 'At', '2026-12-01T01:00:00Z');
		const day = control(DAY, TableColumnKind.Date, EditorControlType.DatePicker, 'Day', '2026-12-01');
		const parent = document.createElement('div');
		const edits: [string, InspectorPropertyInput][] = [];
		appendInspectorProperties(parent, [component(at), component(day)], (columnUuid, input) => {
			edits.push([columnUuid, input]);
			const parsed = parseInspectorPropertyInput(at, input, 'Asia/Tokyo');
			return component(at, hasKey(parsed, { message: true }) ? { value: input, message: parsed.message } : { value: parsed.value });
		}, 'Asia/Tokyo');
		const input = marked(parent, INSPECTOR_PROPERTY_CONTROL_MARKER, AT) as HTMLInputElement;
		assert.deepStrictEqual([input.type, input.value], ['datetime-local', '2026-12-01T10:00'], 'the browser normalizes :00 seconds of a datetime-local value');
		const zone = marked(parent, INSPECTOR_PROPERTY_TIME_ZONE_MARKER, AT)!;
		assert.strictEqual(zone.textContent, 'Asia/Tokyo UTC+09:00');
		assert.strictEqual(input.getAttribute('aria-description'), 'Asia/Tokyo UTC+09:00');
		const date = marked(parent, INSPECTOR_PROPERTY_CONTROL_MARKER, DAY) as HTMLInputElement;
		assert.deepStrictEqual([date.type, date.value], ['date', '2026-12-01'], 'date: no conversion');
		assert.strictEqual(marked(parent, INSPECTOR_PROPERTY_TIME_ZONE_MARKER, DAY), null, 'date has no time zone');
		input.value = '2026-12-01T11:30';
		input.dispatchEvent(new Event('change'));
		assert.deepStrictEqual(edits, [[AT, '2026-12-01T11:30']]);
	});

	test('writable=false: the array editor edits, adds, removes and reorders elements like any other column (editor.raw-data-runtime-readonly-authoring)', () => {
		const SCORES = '00000000-0000-4000-8000-0000000000c8';
		const scores = control(SCORES, TableColumnKind.Array, EditorControlType.ArrayEditor, 'Scores', [1, 2], { explanation: { tooltip: 'Scores: array of int (read-only at runtime)', details: [] }, element: { kind: TableColumnKind.Int, control: EditorControlType.NumberField, integer: true } });
		const parent = document.createElement('div');
		const edits: InspectorPropertyInput[] = [];
		appendInspectorProperties(parent, [component(scores)], (_columnUuid, input) => {
			edits.push(input);
			const parsed = parseInspectorPropertyInput(scores, input);
			return component(scores, hasKey(parsed, { message: true }) ? { value: input, message: parsed.message } : { value: parsed.value });
		});
		const all = <T extends HTMLElement>(marker: string) => [...parent.querySelectorAll<T>(`[data-pae-marker="${marker}"]`)];
		const inputs = () => all<HTMLInputElement>(INSPECTOR_ARRAY_MARKERS.elementControl);
		assert.deepStrictEqual(inputs().map(input => [input.type, input.value, input.step, input.disabled]), [['number', '1', '1', false], ['number', '2', '1', false]]);
		const group = marked(parent, INSPECTOR_PROPERTY_CONTROL_MARKER, SCORES)!;
		assert.deepStrictEqual([group.hasAttribute('aria-readonly'), group.title], [false, 'Scores: array of int (read-only at runtime)']);
		inputs()[0].value = '5';
		inputs()[0].dispatchEvent(new Event('input'));
		all<HTMLButtonElement>(INSPECTOR_ARRAY_MARKERS.moveDown)[0].click();
		all<HTMLButtonElement>(INSPECTOR_ARRAY_MARKERS.add)[0].click();
		all<HTMLButtonElement>(INSPECTOR_ARRAY_MARKERS.remove)[2].click();
		assert.deepStrictEqual(edits, [['5', '2'], ['2', '5'], ['2', '5', ''], ['2', '5']]);
	});

	test('writable=false: the Control is enabled and requests an Edit Value; Tooltip / Accessible Label / details say read-only at runtime', () => {
		const edits: [string, InspectorPropertyInput][] = [];
		const parent = render(edits);
		const locked = marked(parent, INSPECTOR_PROPERTY_CONTROL_MARKER, LOCKED) as HTMLInputElement;
		assert.deepStrictEqual([locked.type, locked.checked, locked.disabled, locked.hasAttribute('aria-readonly'), locked.title], ['checkbox', true, false, false, 'Locked: bool (read-only at runtime)']);
		locked.checked = false;
		locked.dispatchEvent(new Event('change'));
		assert.deepStrictEqual(edits, [[LOCKED, false]]);
		assert.strictEqual(marked(parent, INSPECTOR_PROPERTY_MARKER, LOCKED)!.getAttribute('data-pae-draft'), 'unsaved');
		const help = marked(parent, INSPECTOR_PROPERTY_HELP_MARKER, LOCKED) as HTMLButtonElement;
		assert.deepStrictEqual([help.disabled, help.getAttribute('aria-label'), help.title], [false, 'Locked: bool (read-only at runtime). Show details', 'Locked: bool (read-only at runtime)']);
		const details = parent.querySelector<HTMLElement>(`#${help.getAttribute('aria-controls')}`)!;
		assert.ok(details.hidden);
		help.click();
		assert.ok(!details.hidden && help.getAttribute('aria-expanded') === 'true');
		assert.match(details.textContent!, /read-only at runtime/);
	});

	test('Unset Bool applies to Raw Data bool columns only: a Registry definition property and array elements stay plain checkboxes (editor.bool-unset-state)', () => {
		const FLAGS = '00000000-0000-4000-8000-0000000000cb';
		const parent = document.createElement('div');
		const definition = control('not_null', TableColumnKind.Bool, EditorControlType.Checkbox, 'Not Null', null);
		const flags = control(FLAGS, TableColumnKind.Array, EditorControlType.ArrayEditor, 'Flags', [false], { element: { kind: TableColumnKind.Bool, control: EditorControlType.Checkbox } });
		appendInspectorProperties(parent, [component(definition), component(flags)], () => undefined);
		const boxes = [...parent.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
		assert.deepStrictEqual(boxes.map(box => [box.indeterminate, box.checked, box.getAttribute('data-pae-state')]), [[false, false, 'valid'], [false, false, null]]);
		assert.strictEqual(parent.querySelector(`[data-pae-marker="${INSPECTOR_PROPERTY_BOOL_UNSET_MARKER}"], [data-pae-marker="${INSPECTOR_PROPERTY_BOOL_SET_FALSE_MARKER}"]`), null);
	});

	test('an invalid Edit Value shows the Inline Message next to the control; correction removes it', () => {
		const edits: [string, InspectorPropertyInput][] = [];
		const parent = render(edits);
		const hp = marked(parent, INSPECTOR_PROPERTY_CONTROL_MARKER, HP) as HTMLInputElement;
		hp.value = '1.5';
		hp.dispatchEvent(new Event('change'));
		assert.deepStrictEqual(edits, [[HP, '1.5']]);
		const message = marked(parent, INSPECTOR_PROPERTY_MESSAGE_MARKER, HP)!;
		assert.strictEqual(message.textContent, 'Not a valid int value.');
		assert.deepStrictEqual([marked(parent, INSPECTOR_PROPERTY_MARKER, HP)!.getAttribute('data-pae-state'), hp.getAttribute('data-pae-state'), hp.getAttribute('aria-invalid'), hp.getAttribute('aria-describedby')], ['invalid', 'invalid', 'true', message.id]);
		hp.value = '60';
		hp.dispatchEvent(new Event('change'));
		assert.strictEqual(marked(parent, INSPECTOR_PROPERTY_MESSAGE_MARKER, HP), null);
		assert.deepStrictEqual([hp.getAttribute('data-pae-state'), hp.hasAttribute('aria-invalid')], ['valid', false]);
	});
});
