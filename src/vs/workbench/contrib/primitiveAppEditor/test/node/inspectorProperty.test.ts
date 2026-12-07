/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Registry-driven property Components in the Inspector (editor.registry-ui-surface)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (6. Component Dispatch), App Editer.md (25. Kind Dispatch)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { EditorControlType, IEditorControl } from '../../common/editorControls.js';
import {
	createInspectorPropertiesSaveState, createInspectorPropertyState, formatInspectorPropertyInput, parseInspectorPropertyInput,
} from '../../common/inspectorProperty.js';
import { TableColumnKind } from '../../common/tableRegistry.js';

type ArrayControl = Pick<IEditorControl, 'control' | 'required' | 'element'>;

suite('Primitive App Editor - Inspector property Edit Value', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const of = (control: EditorControlType, required = false) => ({ control, required });

	test('presentation input is read by the Component type Kind Dispatch chose', () => {
		// Empty Value (Editor UI 6): decided by the Registry not_null, not per Component
		assert.deepStrictEqual(parseInspectorPropertyInput(of(EditorControlType.TextField), ''), { value: null }, 'nullable text: empty is absent, never \'\'');
		assert.deepStrictEqual(parseInspectorPropertyInput(of(EditorControlType.TextField, true), ''), { value: '' }, 'not_null text: empty text is a value');
		assert.deepStrictEqual(parseInspectorPropertyInput(of(EditorControlType.TextField), ' '), { value: ' ' });
		assert.deepStrictEqual(parseInspectorPropertyInput(of(EditorControlType.NumberField, true), ''), { value: null }, 'not_null non-text: empty is absent (Validation requires a value)');
		assert.deepStrictEqual(parseInspectorPropertyInput(of(EditorControlType.Select, true), ''), { value: null });
		assert.deepStrictEqual(parseInspectorPropertyInput(of(EditorControlType.NumberField), ' 42 '), { value: 42 });
		assert.deepStrictEqual(parseInspectorPropertyInput(of(EditorControlType.NumberField), ''), { value: null });
		assert.deepStrictEqual(parseInspectorPropertyInput(of(EditorControlType.NumberField), 'abc'), { message: 'Not a number.' });
		assert.deepStrictEqual(parseInspectorPropertyInput(of(EditorControlType.Checkbox), true), { value: true });
		assert.deepStrictEqual(parseInspectorPropertyInput(of(EditorControlType.JsonEditor), '{"a":[1]}'), { value: { a: [1] } });
		assert.deepStrictEqual(parseInspectorPropertyInput(of(EditorControlType.JsonEditor), '{'), { message: 'Not valid JSON.' });
		assert.deepStrictEqual(parseInspectorPropertyInput(of(EditorControlType.DatePicker), '2026-11-29'), { value: '2026-11-29' });
		assert.deepStrictEqual(parseInspectorPropertyInput(of(EditorControlType.DateTimePicker), '2026-11-29T10:20:30', 'UTC'), { value: '2026-11-29T10:20:30Z' });
		assert.deepStrictEqual(parseInspectorPropertyInput(of(EditorControlType.DateTimePicker), '2026-11-29T10:20:30', 'Asia/Tokyo'), { value: '2026-11-29T01:20:30Z' }, 'read in the display time zone, saved as UTC (editor.timestamp-timezone)');
		assert.deepStrictEqual(parseInspectorPropertyInput(of(EditorControlType.DateTimePicker), '2026-13-01T10:00', 'UTC'), { message: 'Not a valid timestamp value.' });
		assert.deepStrictEqual(parseInspectorPropertyInput(of(EditorControlType.Select), ''), { value: null });
		assert.deepStrictEqual(parseInspectorPropertyInput(of(EditorControlType.RelationSelect), '00000000-0000-4000-8000-0000000000b1'), { value: '00000000-0000-4000-8000-0000000000b1' });
		// uuid_field (uuid column without a Relation): Empty Value per not_null, a valid UUID stored lower-case, invalid text kept for the Inline Message
		assert.deepStrictEqual(parseInspectorPropertyInput(of(EditorControlType.UuidField), ''), { value: null });
		assert.deepStrictEqual(parseInspectorPropertyInput(of(EditorControlType.UuidField, true), '  '), { value: null });
		assert.deepStrictEqual(parseInspectorPropertyInput(of(EditorControlType.UuidField), ' 00000000-0000-4000-8000-0000000000AB '), { value: '00000000-0000-4000-8000-0000000000ab' });
		assert.deepStrictEqual(parseInspectorPropertyInput(of(EditorControlType.UuidField), 'abc'), { value: 'abc' });
	});

	test('stored values format to the presentation input', () => {
		assert.strictEqual(formatInspectorPropertyInput(of(EditorControlType.Checkbox), null), false);
		assert.strictEqual(formatInspectorPropertyInput(of(EditorControlType.NumberField), 1.5), '1.5');
		assert.strictEqual(formatInspectorPropertyInput(of(EditorControlType.NumberField), null), '');
		assert.strictEqual(formatInspectorPropertyInput(of(EditorControlType.JsonEditor), { a: 1 }), '{\n  "a": 1\n}');
		assert.strictEqual(formatInspectorPropertyInput(of(EditorControlType.DateTimePicker), '2026-11-29T10:20:30+09:00', 'UTC'), '2026-11-29T01:20:30');
		assert.strictEqual(formatInspectorPropertyInput(of(EditorControlType.DateTimePicker), '2026-11-29T01:20:30Z', 'Asia/Tokyo'), '2026-11-29T10:20:30', 'stored UTC presented in the display time zone');
		assert.strictEqual(formatInspectorPropertyInput(of(EditorControlType.DatePicker), '2026-12-01', 'Asia/Tokyo'), '2026-12-01', 'date: never converted');
		assert.strictEqual(formatInspectorPropertyInput(of(EditorControlType.UuidField), '00000000-0000-4000-8000-0000000000b1'), '00000000-0000-4000-8000-0000000000b1');
		assert.strictEqual(formatInspectorPropertyInput(of(EditorControlType.UuidField), null), '');
	});

	test('array_editor: one input per element, each read by the element Component; elements are never absent (editor.column-unique-array-ui)', () => {
		const ints: ArrayControl = { control: EditorControlType.ArrayEditor, required: false, element: { kind: TableColumnKind.Int, control: EditorControlType.NumberField, integer: true } };
		const texts: ArrayControl = { control: EditorControlType.ArrayEditor, required: true, element: { kind: TableColumnKind.Text, control: EditorControlType.TextField } };
		const timestamps: ArrayControl = { control: EditorControlType.ArrayEditor, required: false, element: { kind: TableColumnKind.Timestamp, control: EditorControlType.DateTimePicker } };
		const flags: ArrayControl = { control: EditorControlType.ArrayEditor, required: false, element: { kind: TableColumnKind.Bool, control: EditorControlType.Checkbox } };
		assert.deepStrictEqual(parseInspectorPropertyInput(ints, [' 3 ', '1']), { value: [3, 1] });
		assert.deepStrictEqual(parseInspectorPropertyInput(ints, ['1', 'x']), { message: 'Element 2: Not a number.' });
		assert.deepStrictEqual(parseInspectorPropertyInput(ints, ['']), { message: 'Element 1: A value is required.' });
		assert.deepStrictEqual(parseInspectorPropertyInput(ints, []), { value: null }, 'nullable: no element is the absent value (Empty Value)');
		assert.deepStrictEqual(parseInspectorPropertyInput(texts, []), { value: [] }, 'not_null: no element is the empty List, a value');
		assert.deepStrictEqual(parseInspectorPropertyInput(texts, ['', 'a']), { value: ['', 'a'] }, 'a text element keeps the empty text');
		assert.deepStrictEqual(parseInspectorPropertyInput(flags, [true, false]), { value: [true, false] });
		assert.deepStrictEqual(parseInspectorPropertyInput(ints, '1'), { message: 'Not a list.' });
		assert.deepStrictEqual(parseInspectorPropertyInput(of(EditorControlType.TextField), ['a']), { message: 'Not a single value.' });
		assert.deepStrictEqual(formatInspectorPropertyInput(ints, [3, 1]), ['3', '1']);
		assert.deepStrictEqual(formatInspectorPropertyInput(flags, [true]), [true]);
		assert.deepStrictEqual(formatInspectorPropertyInput(ints, null), []);
		assert.deepStrictEqual(formatInspectorPropertyInput(timestamps, ['2026-11-29T10:20:30+09:00'], 'UTC'), ['2026-11-29T01:20:30']);
		assert.deepStrictEqual(formatInspectorPropertyInput(timestamps, ['2026-11-29T01:20:30Z'], 'Asia/Tokyo'), ['2026-11-29T10:20:30']);
		assert.deepStrictEqual(parseInspectorPropertyInput(timestamps, ['2026-11-29T10:20:30'], 'Asia/Tokyo'), { value: ['2026-11-29T01:20:30Z'] });
	});

	test('edit state and the aggregate save state exposed to the Save action', () => {
		const control = { columnUuid: 'c', value: 1, readOnly: false, explanation: { tooltip: 't', details: [] } } as unknown as IEditorControl;
		const stored = createInspectorPropertyState(control, undefined);
		assert.deepStrictEqual(stored, { value: 1, dirty: false, invalid: false });
		const same = createInspectorPropertyState(control, { value: 1 });
		const invalid = createInspectorPropertyState(control, { value: 'x', message: 'Not a valid int value.' });
		const valid = createInspectorPropertyState(control, { value: 2 });
		assert.deepStrictEqual(createInspectorPropertiesSaveState([{ readOnly: false, state: same }]), { dirty: false, invalid: false, enabled: false });
		assert.deepStrictEqual(createInspectorPropertiesSaveState([{ readOnly: false, state: valid }]), { dirty: true, invalid: false, enabled: true });
		assert.deepStrictEqual(createInspectorPropertiesSaveState([{ readOnly: false, state: valid }, { readOnly: false, state: invalid }]), { dirty: true, invalid: true, enabled: false });
		assert.deepStrictEqual(createInspectorPropertiesSaveState([{ readOnly: true, state: valid }]), { dirty: false, invalid: false, enabled: false });
	});
});
