/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Story Primitives Dialogue / Choice / Branch / Flag (function.primitive-story)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Story Primitive); boundary: 17. Catalog Primitive Rules,
 *  15. Registry Conformance, 18. Executor Dispatch
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { dispatch, UnknownFunctionException } from '../../common/functionDispatcher.js';
import {
	Branch,
	branchDefinition,
	Choice,
	choiceDefinition,
	createFunctionPrimitiveExecutorCatalog,
	Dialogue,
	dialogueDefinition,
	evaluateBranch,
	evaluateChoice,
	evaluateDialogue,
	evaluateFlag,
	Flag,
	flagDefinition,
	functionCatalog,
	functionPrimitiveDefaultOf,
	FunctionPrimitiveError,
	IFunctionPrimitiveDefinition,
	implementedFunctionPrimitives,
	toFunctionRegistryEntryInput,
} from '../../common/functionPrimitive.js';
import { createFunctionRegistryEntry, validateFunctionRegistryConformance, validateFunctionRegistryExecutors } from '../../common/functionRegistry.js';

/** The Registry example of 17. Story Primitive (`input` / `constructor` / `parameters` / `output`). */
const registryExamples: readonly (readonly [IFunctionPrimitiveDefinition, string, string, unknown])[] = [
	[dialogueDefinition, 'Dialogue', 'Dialogue(); Evaluate(lines, index) -> text', {
		input: [{ name: 'lines', kind: 'json' }], constructor: [], parameters: [{ name: 'index', kind: 'double', default: 0 }], output: { kind: 'text' },
	}],
	[choiceDefinition, 'Choice', 'Choice(); Evaluate(options, selection) -> json', {
		input: [{ name: 'options', kind: 'json' }, { name: 'selection', kind: 'double' }], constructor: [], parameters: [], output: { kind: 'json' },
	}],
	[branchDefinition, 'Branch', 'Branch(); Evaluate(condition, when_true, when_false) -> text', {
		input: [{ name: 'condition', kind: 'bool' }], constructor: [],
		parameters: [{ name: 'when_true', kind: 'text', default: '' }, { name: 'when_false', kind: 'text', default: '' }], output: { kind: 'text' },
	}],
	[flagDefinition, 'Flag', 'Flag(); Evaluate(flags, name) -> bool', {
		input: [{ name: 'flags', kind: 'json' }], constructor: [], parameters: [{ name: 'name', kind: 'text' }], output: { kind: 'bool' },
	}],
];

/** Non-integer / non-finite / non-number index or selection values (Catalog Primitive Rules: index (Story) = integer-valued finite number). */
const invalidIndexes: readonly unknown[] = [0.5, -1.5, 1e-9, NaN, Infinity, -Infinity, null, '1', true, [1]];

const lines = Object.freeze(['Hello.', 'Who are you?', '']);

suite('Primitive App Editor - Story Primitive (Dialogue / Choice / Branch / Flag)', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('Function Definition Contracts match the Registry examples and signatures of 17. Story Primitive', () => {
		for (const [definition, executor, signature, example] of registryExamples) {
			assert.strictEqual(definition.executor, executor);
			assert.strictEqual(definition.signature, signature);
			assert.deepStrictEqual({ input: definition.input, constructor: definition.constructor, parameters: definition.parameters, output: definition.output }, example);
			assert.strictEqual(definition.kindVariables, undefined, executor);
			assert.ok(implementedFunctionPrimitives.includes(definition), executor);
		}
		assert.deepStrictEqual(functionCatalog.Story, ['Dialogue', 'Choice', 'Branch', 'Flag']);
		assert.strictEqual(functionPrimitiveDefaultOf('Dialogue', 'parameters', 'index'), 0);
		assert.strictEqual(functionPrimitiveDefaultOf('Branch', 'parameters', 'when_true'), '');
		assert.strictEqual(functionPrimitiveDefaultOf('Branch', 'parameters', 'when_false'), '');
		assert.strictEqual(functionPrimitiveDefaultOf('Flag', 'parameters', 'name'), undefined, 'name has no default');
	});

	test('Registry Conformance: the Registry examples conform with and without defaults', () => {
		const catalog = createFunctionPrimitiveExecutorCatalog();
		const definitions = [dialogueDefinition, choiceDefinition, branchDefinition, flagDefinition];
		const withDefaults = definitions.map((definition, index) => createFunctionRegistryEntry({ ...toFunctionRegistryEntryInput(definition, index), name: `my_${definition.name}` }));
		const withoutDefaults = definitions.map((definition, index) => createFunctionRegistryEntry({
			...toFunctionRegistryEntryInput(definition, index),
			name: `bare_${definition.name}`,
			parameters: definition.parameters.map(item => ({ name: item.name, kind: item.kind })),
		}));
		validateFunctionRegistryExecutors([...withDefaults, ...withoutDefaults], catalog);
		validateFunctionRegistryConformance([...withDefaults, ...withoutDefaults], catalog);

		const wrongOutput = createFunctionRegistryEntry({ ...toFunctionRegistryEntryInput(dialogueDefinition, 0), output: { kind: 'json' } });
		assert.throws(() => validateFunctionRegistryConformance([wrongOutput], catalog), /contract mismatch/);
		const wrongInput = createFunctionRegistryEntry({ ...toFunctionRegistryEntryInput(flagDefinition, 0), input: [{ name: 'flags', kind: 'text' }] });
		assert.throws(() => validateFunctionRegistryConformance([wrongInput], catalog), /contract mismatch/);
		const wrongDefault = createFunctionRegistryEntry({
			...toFunctionRegistryEntryInput(branchDefinition, 0),
			parameters: [{ name: 'when_true', kind: 'text', default: 1 }, { name: 'when_false', kind: 'text' }],
		});
		assert.throws(() => validateFunctionRegistryConformance([wrongDefault], catalog), /contract mismatch/);
	});

	test('Dialogue: 0 <= index < length(lines) -> lines[index], otherwise "" (normal / boundary)', () => {
		assert.strictEqual(evaluateDialogue({ lines }), 'Hello.', 'absent index -> 0');
		assert.strictEqual(evaluateDialogue({ lines, index: 1 }), 'Who are you?');
		assert.strictEqual(evaluateDialogue({ lines, index: 2 }), '', 'an empty line is a line');
		assert.strictEqual(evaluateDialogue({ lines, index: 3 }), '', 'index = length -> end of dialogue');
		assert.strictEqual(evaluateDialogue({ lines, index: 100 }), '');
		assert.strictEqual(evaluateDialogue({ lines, index: -1 }), '', 'negative index -> end of dialogue');
		assert.strictEqual(evaluateDialogue({ lines, index: -0 }), 'Hello.');
		assert.strictEqual(evaluateDialogue({ lines: [], index: 0 }), '', 'no lines');
		assert.strictEqual(new Dialogue().evaluate(['a', 'b'], 1), 'b');
		assert.deepStrictEqual(lines, ['Hello.', 'Who are you?', ''], 'input is not mutated');
	});

	test('Dialogue: lines that are not a text array / non-integer index fail Evaluate', () => {
		for (const value of [undefined, null, 'Hello.', 1, true, { 0: 'Hello.', length: 1 }, ['Hello.', 1], ['Hello.', null], [['nested']], [{ text: 'Hello.' }]]) {
			assert.throws(() => evaluateDialogue({ lines: value, index: 0 }), /dialogue: lines must be an array of text/, JSON.stringify(value));
		}
		assert.throws(() => evaluateDialogue({ lines: ['a', 2], index: 5 }), /lines must be an array of text/, 'every line is checked even out of range');
		for (const index of invalidIndexes) {
			assert.throws(() => evaluateDialogue({ lines, index }), /dialogue: index/, String(index));
		}
		assert.throws(() => evaluateDialogue({ lines, index: 0.5 }), /dialogue: index 0.5 must be an integer/);
		assert.throws(() => evaluateDialogue({ lines, index: NaN }), /dialogue: index must be a finite double/);
		assert.throws(() => evaluateDialogue({ lines: 'x' }), FunctionPrimitiveError);
	});

	test('Choice: 0 <= selection < length(options) -> options[selection], otherwise null (normal / boundary)', () => {
		const options = Object.freeze([{ label: 'Fight', next: 3 }, 'Run', null, [1, 2]]);
		assert.deepStrictEqual(evaluateChoice({ options, selection: 0 }), { label: 'Fight', next: 3 });
		assert.strictEqual(evaluateChoice({ options, selection: 1 }), 'Run');
		assert.strictEqual(evaluateChoice({ options, selection: 2 }), null, 'a null option is selected as null');
		assert.deepStrictEqual(evaluateChoice({ options, selection: 3 }), [1, 2]);
		assert.strictEqual(evaluateChoice({ options, selection: 4 }), null, 'selection = length -> not selected');
		assert.strictEqual(evaluateChoice({ options, selection: -1 }), null, 'negative selection -> not selected');
		assert.strictEqual(evaluateChoice({ options: [], selection: 0 }), null);
		assert.strictEqual(new Choice().evaluate(['a'], 0), 'a');
	});

	test('Choice: the selected json output is detached from options (no alias)', () => {
		const option = { label: 'Fight', tags: ['brave'] };
		const options = [option];
		const selected = evaluateChoice({ options, selection: 0 }) as { label: string; tags: string[] };
		assert.notStrictEqual(selected, option);
		assert.notStrictEqual(selected.tags, option.tags);
		option.tags.push('late');
		assert.deepStrictEqual(selected, { label: 'Fight', tags: ['brave'] });
	});

	test('Choice: options that are not an array / not JSON, non-integer or absent selection fail Evaluate', () => {
		for (const options of [undefined, null, 'Run', 1, true, { 0: 'Run' }]) {
			assert.throws(() => evaluateChoice({ options, selection: 0 }), /choice: options must be an array/, JSON.stringify(options));
		}
		assert.throws(() => evaluateChoice({ options: ['a', NaN], selection: 0 }), /choice: options must be a JSON value/);
		assert.throws(() => evaluateChoice({ options: [() => 1], selection: 5 }), /choice: options must be a JSON value/);
		for (const selection of [undefined, ...invalidIndexes]) {
			assert.throws(() => evaluateChoice({ options: ['a'], selection }), /choice: selection/, String(selection));
		}
		assert.throws(() => evaluateChoice({ options: ['a'], selection: 1.5 }), /choice: selection 1.5 must be an integer/);
	});

	test('Branch: output = condition ? when_true : when_false (defaults "")', () => {
		assert.strictEqual(evaluateBranch({ condition: true, when_true: 'Open', when_false: 'Locked' }), 'Open');
		assert.strictEqual(evaluateBranch({ condition: false, when_true: 'Open', when_false: 'Locked' }), 'Locked');
		assert.strictEqual(evaluateBranch({ condition: true }), '', 'absent when_true -> ""');
		assert.strictEqual(evaluateBranch({ condition: false, when_true: 'Open' }), '', 'absent when_false -> ""');
		assert.strictEqual(new Branch().evaluate(false, 'a', 'b'), 'b');
	});

	test('Branch: non-bool condition / non-text when_true, when_false fail Evaluate', () => {
		for (const value of [undefined, null, 1, 0, 'true', [true]]) {
			assert.throws(() => evaluateBranch({ condition: value, when_true: 'a', when_false: 'b' }), /branch: condition must be a bool/, JSON.stringify(value));
		}
		for (const value of [null, 1, true, ['a'], { text: 'a' }]) {
			assert.throws(() => evaluateBranch({ condition: true, when_true: value }), /branch: when_true must be text/, JSON.stringify(value));
			assert.throws(() => evaluateBranch({ condition: true, when_false: value }), /branch: when_false must be text/, JSON.stringify(value));
		}
	});

	test('Flag: output = (flags has name as its own key and that value is true) (normal / boundary)', () => {
		const flags = Object.freeze({ met_king: true, door_open: false, gold: 1, label: 'true', nested: { met_king: true } });
		assert.strictEqual(evaluateFlag({ flags, name: 'met_king' }), true);
		assert.strictEqual(evaluateFlag({ flags, name: '  met_king\t' }), true, 'name is trimmed');
		assert.strictEqual(evaluateFlag({ flags, name: 'door_open' }), false);
		assert.strictEqual(evaluateFlag({ flags, name: 'gold' }), false, '1 is not true');
		assert.strictEqual(evaluateFlag({ flags, name: 'label' }), false, '"true" is not true');
		assert.strictEqual(evaluateFlag({ flags, name: 'unknown' }), false, 'absent key -> false');
		assert.strictEqual(evaluateFlag({ flags, name: 'Met_King' }), false, 'keys are case sensitive');
		assert.strictEqual(evaluateFlag({ flags: {}, name: 'met_king' }), false);
		for (const inherited of ['toString', 'constructor', 'hasOwnProperty', '__proto__']) {
			assert.strictEqual(evaluateFlag({ flags, name: inherited }), false, `inherited ${inherited} is not an own key`);
		}
		assert.strictEqual(evaluateFlag({ flags: JSON.parse('{"__proto__": true}'), name: '__proto__' }), true, 'an own __proto__ key');
		assert.strictEqual(new Flag().evaluate(Object.create(null, { x: { value: true, enumerable: true } }), 'x'), true);
	});

	test('Flag: flags that are not a JSON object / non-text or empty name fail Evaluate', () => {
		for (const flags of [undefined, null, [], [true], 'met_king', 1, true]) {
			assert.throws(() => evaluateFlag({ flags, name: 'met_king' }), /flag: flags must be a JSON object/, JSON.stringify(flags));
		}
		assert.throws(() => evaluateFlag({ flags: { a: NaN }, name: 'a' }), /flag: flags must be a JSON object/);
		assert.throws(() => evaluateFlag({ flags: new Date(0), name: 'a' }), /flag: flags must be a JSON object/);
		for (const name of ['', ' ', '\t\n']) {
			assert.throws(() => evaluateFlag({ flags: { a: true }, name }), /flag: name must not be empty/, JSON.stringify(name));
		}
		for (const name of [undefined, null, 1, true, ['a']]) {
			assert.throws(() => evaluateFlag({ flags: { a: true }, name }), /flag: name must be text/, JSON.stringify(name));
		}
	});

	test('Dispatcher selects Story Primitives by executor; Registry names stay unknown; Evaluate is pure', () => {
		assert.strictEqual(dispatch('Dialogue', { lines: ['a', 'b'], index: 1 }), 'b');
		assert.strictEqual(dispatch('Choice', { options: ['a', 'b'], selection: 5 }), null);
		assert.strictEqual(dispatch('Branch', { condition: false, when_true: 'a', when_false: 'b' }), 'b');
		assert.strictEqual(dispatch('Flag', { flags: { a: true }, name: 'a' }), true);
		for (const name of ['dialogue', 'choice', 'branch', 'flag', 'Unknown']) {
			assert.throws(() => dispatch(name, { lines: [] }), UnknownFunctionException, name);
		}
		const args = Object.freeze({ lines: Object.freeze(['a', 'b']), index: 1 });
		assert.strictEqual(dispatch('Dialogue', args), dispatch('Dialogue', args), 'no Function Instance state across calls');
	});
});
