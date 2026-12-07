/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Registry-driven property Components in the Inspector (editor.registry-ui-surface)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (6, 16, 19), App Editer.md (25, 39)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { hasKey } from '../../../../../base/common/types.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import {
	appendInspectorProperties, INSPECTOR_PROPERTY_CONTROL_MARKER, INSPECTOR_PROPERTY_HELP_MARKER, INSPECTOR_PROPERTY_MARKER, INSPECTOR_PROPERTY_MESSAGE_MARKER,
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
		columnUuid, kind, control: type, label, required: false, readOnly: false, value,
		explanation: { tooltip: `${label}: ${kind}`, details: [`Kind '${kind}' is defined by the Registry; this control is derived from it.`] },
		...extra,
	};
}

function component(value: IEditorControl, draft?: IInspectorPropertyDraft): IInspectorPropertyComponent {
	return { control: value, state: createInspectorPropertyState(value, draft), ...(value.readOnly ? {} : { save: { command: InspectorCommand.Save, icon: 'save', tooltip: `Save ${value.label}`, destructive: false } }) };
}

suite('PrimitiveAppEditor Inspector property Components', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const controls = [
		control(HP, TableColumnKind.Int, EditorControlType.NumberField, 'HP', 50, { integer: true }),
		control(TYPE, TableColumnKind.Enum, EditorControlType.Select, 'Type', 'goblin', { options: [{ value: 'goblin', label: 'Goblin' }, { value: 'orc', label: 'Orc' }], displayValue: 'Goblin' }),
		control(OWNER, TableColumnKind.Uuid, EditorControlType.RelationSelect, 'Owner', ALICE, { options: [{ value: ALICE, label: 'Alice' }], displayValue: 'Alice' }),
		control(LOCKED, TableColumnKind.Bool, EditorControlType.Checkbox, 'Locked', true, { readOnly: true, explanation: { tooltip: 'Locked: bool (read-only)', details: ['This column is not writable in the Registry; the value cannot be changed here.'] } }),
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

	test('writable=false is disabled and its explanation stays reachable from the help Icon Button', () => {
		const parent = render();
		const locked = marked(parent, INSPECTOR_PROPERTY_CONTROL_MARKER, LOCKED) as HTMLInputElement;
		assert.deepStrictEqual([locked.type, locked.checked, locked.disabled, locked.title], ['checkbox', true, true, 'Locked: bool (read-only)']);
		const help = marked(parent, INSPECTOR_PROPERTY_HELP_MARKER, LOCKED) as HTMLButtonElement;
		assert.ok(!help.disabled && help.getAttribute('aria-label')!.startsWith('Locked: bool (read-only)') && help.title === 'Locked: bool (read-only)');
		const details = parent.querySelector<HTMLElement>(`#${help.getAttribute('aria-controls')}`)!;
		assert.ok(details.hidden);
		help.click();
		assert.ok(!details.hidden && help.getAttribute('aria-expanded') === 'true');
		assert.match(details.textContent!, /not writable/);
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
		const locked = marked(parent, INSPECTOR_PROPERTY_CONTROL_MARKER, LOCKED) as HTMLInputElement;
		locked.dispatchEvent(new Event('change'));
		assert.strictEqual(edits.length, 2, 'a read-only control requests no Edit Value');
	});
});
