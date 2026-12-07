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
		assert.deepStrictEqual(parseInspectorPropertyInput(of(EditorControlType.DateTimePicker), '2026-11-29T10:20:30'), { value: '2026-11-29T10:20:30Z' });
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
		assert.strictEqual(formatInspectorPropertyInput(of(EditorControlType.DateTimePicker), '2026-11-29T10:20:30+09:00'), '2026-11-29T01:20:30');
		assert.strictEqual(formatInspectorPropertyInput(of(EditorControlType.UuidField), '00000000-0000-4000-8000-0000000000b1'), '00000000-0000-4000-8000-0000000000b1');
		assert.strictEqual(formatInspectorPropertyInput(of(EditorControlType.UuidField), null), '');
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
