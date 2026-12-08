/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Event Primitives Trigger / Gate / Delay / Repeat (function.primitive-event)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Event Primitive); boundary: 17. Catalog Primitive Rules,
 *  15. Registry Conformance, 18. Executor Dispatch
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { dispatch, UnknownFunctionException } from '../../common/functionDispatcher.js';
import {
	createFunctionPrimitiveExecutorCatalog,
	Delay,
	delayDefinition,
	evaluateDelay,
	evaluateGate,
	evaluateRepeat,
	evaluateTrigger,
	functionCatalog,
	functionPrimitiveDefaultOf,
	FunctionPrimitiveError,
	Gate,
	gateDefinition,
	IFunctionPrimitiveDefinition,
	implementedFunctionPrimitives,
	Repeat,
	repeatDefinition,
	toFunctionRegistryEntryInput,
	Trigger,
	triggerDefinition,
} from '../../common/functionPrimitive.js';
import { createFunctionRegistryEntry, validateFunctionRegistryConformance, validateFunctionRegistryExecutors } from '../../common/functionRegistry.js';

/** The Registry example of 17. Event Primitive (`input` / `constructor` / `parameters` / `output`). */
const registryExamples: readonly (readonly [IFunctionPrimitiveDefinition, string, string, unknown])[] = [
	[triggerDefinition, 'Trigger', 'Trigger(); Evaluate(events) -> bool', {
		input: [{ name: 'events', kind: 'json' }], constructor: [], parameters: [], output: { kind: 'bool' },
	}],
	[gateDefinition, 'Gate', 'Gate(); Evaluate(signal, open) -> bool', {
		input: [{ name: 'signal', kind: 'bool' }], constructor: [], parameters: [{ name: 'open', kind: 'bool', default: true }], output: { kind: 'bool' },
	}],
	[delayDefinition, 'Delay', 'Delay(); Evaluate(time, start, duration) -> bool', {
		input: [{ name: 'time', kind: 'double' }], constructor: [],
		parameters: [{ name: 'start', kind: 'double', default: 0 }, { name: 'duration', kind: 'double', default: 0 }], output: { kind: 'bool' },
	}],
	[repeatDefinition, 'Repeat', 'Repeat(); Evaluate(time, start, interval) -> double', {
		input: [{ name: 'time', kind: 'double' }], constructor: [],
		parameters: [{ name: 'start', kind: 'double', default: 0 }, { name: 'interval', kind: 'double', default: 1 }], output: { kind: 'double' },
	}],
];

const invalidDoubles: readonly unknown[] = [undefined, null, NaN, Infinity, -Infinity, '1', true, [1]];

suite('Primitive App Editor - Event Primitive (Trigger / Gate / Delay / Repeat)', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('Function Definition Contracts match the Registry examples and signatures of 17. Event Primitive', () => {
		for (const [definition, executor, signature, example] of registryExamples) {
			assert.strictEqual(definition.executor, executor);
			assert.strictEqual(definition.signature, signature);
			assert.deepStrictEqual({ input: definition.input, constructor: definition.constructor, parameters: definition.parameters, output: definition.output }, example);
			assert.strictEqual(definition.kindVariables, undefined, executor);
			assert.ok(implementedFunctionPrimitives.includes(definition), executor);
		}
		assert.deepStrictEqual(functionCatalog.Event, ['Trigger', 'Gate', 'Delay', 'Repeat']);
		assert.strictEqual(functionPrimitiveDefaultOf('Gate', 'parameters', 'open'), true);
		assert.strictEqual(functionPrimitiveDefaultOf('Delay', 'parameters', 'start'), 0);
		assert.strictEqual(functionPrimitiveDefaultOf('Delay', 'parameters', 'duration'), 0);
		assert.strictEqual(functionPrimitiveDefaultOf('Repeat', 'parameters', 'interval'), 1);
	});

	test('Registry Conformance: the Registry examples conform with and without defaults', () => {
		const catalog = createFunctionPrimitiveExecutorCatalog();
		const definitions = [triggerDefinition, gateDefinition, delayDefinition, repeatDefinition];
		const withDefaults = definitions.map((definition, index) => createFunctionRegistryEntry({ ...toFunctionRegistryEntryInput(definition, index), name: `my_${definition.name}` }));
		const withoutDefaults = definitions.map((definition, index) => createFunctionRegistryEntry({
			...toFunctionRegistryEntryInput(definition, index),
			name: `bare_${definition.name}`,
			parameters: definition.parameters.map(item => ({ name: item.name, kind: item.kind })),
		}));
		validateFunctionRegistryExecutors([...withDefaults, ...withoutDefaults], catalog);
		validateFunctionRegistryConformance([...withDefaults, ...withoutDefaults], catalog);

		const wrongOutput = createFunctionRegistryEntry({ ...toFunctionRegistryEntryInput(repeatDefinition, 0), output: { kind: 'bool' } });
		assert.throws(() => validateFunctionRegistryConformance([wrongOutput], catalog), /contract mismatch/);
		const wrongInput = createFunctionRegistryEntry({ ...toFunctionRegistryEntryInput(triggerDefinition, 0), input: [{ name: 'events', kind: 'bool' }] });
		assert.throws(() => validateFunctionRegistryConformance([wrongInput], catalog), /contract mismatch/);
	});

	test('Trigger: output = (number of events > 0) (normal / boundary)', () => {
		assert.strictEqual(evaluateTrigger({ events: [] }), false, 'empty event list (no event of key this frame)');
		assert.strictEqual(evaluateTrigger({ events: ['hit'] }), true);
		assert.strictEqual(evaluateTrigger({ events: [{ key: 'hit', damage: 2 }, 'hit'] }), true);
		assert.strictEqual(new Trigger().evaluate([null]), true, 'any element counts');
		const events = Object.freeze(['hit']);
		evaluateTrigger({ events });
		assert.deepStrictEqual(events, ['hit'], 'input is not mutated');
	});

	test('Trigger: events that are not an array / not a JSON value fail Evaluate', () => {
		for (const events of [undefined, null, 'hit', 1, true, { length: 1 }, { 0: 'hit' }]) {
			assert.throws(() => evaluateTrigger({ events }), /trigger: events must be an array/, JSON.stringify(events));
		}
		assert.throws(() => evaluateTrigger({ events: [NaN] }), /trigger: events must be a JSON value/);
		assert.throws(() => evaluateTrigger({ events: [() => 1] }), /trigger: events must be a JSON value/);
		assert.throws(() => evaluateTrigger({ events: 'x' }), FunctionPrimitiveError);
	});

	test('Gate: output = signal and open (truth table, default open = true)', () => {
		assert.strictEqual(new Gate().evaluate(true, true), true);
		assert.strictEqual(new Gate().evaluate(true, false), false);
		assert.strictEqual(new Gate().evaluate(false, true), false);
		assert.strictEqual(new Gate().evaluate(false, false), false);
		assert.strictEqual(evaluateGate({ signal: true }), true, 'absent open -> true');
		assert.strictEqual(evaluateGate({ signal: false }), false);
		assert.strictEqual(evaluateGate({ signal: true, open: false }), false);
	});

	test('Gate: non-bool signal / open fail Evaluate (no implicit completion)', () => {
		for (const value of [undefined, null, 1, 0, 'true', [true]]) {
			if (value !== undefined) {
				assert.throws(() => evaluateGate({ signal: true, open: value }), /gate: open must be a bool/, JSON.stringify(value));
			}
			assert.throws(() => evaluateGate({ signal: value, open: true }), /gate: signal must be a bool/, JSON.stringify(value));
		}
	});

	test('Delay: output = (time - start >= duration) (normal / boundary)', () => {
		assert.strictEqual(evaluateDelay({ time: 0 }), true, 'defaults start 0, duration 0: elapsed 0 >= 0');
		assert.strictEqual(evaluateDelay({ time: -0.1 }), false, 'time < start');
		assert.strictEqual(evaluateDelay({ time: 3, start: 1, duration: 2 }), true, 'elapsed = duration');
		assert.strictEqual(evaluateDelay({ time: 2.999, start: 1, duration: 2 }), false);
		assert.strictEqual(evaluateDelay({ time: 0.5, start: 1, duration: 0 }), false, 'time < start never elapses');
		assert.strictEqual(new Delay().evaluate(100, -5, 0), true);
	});

	test('Delay: duration < 0 / invalid time, start, duration / non-finite elapsed fail Evaluate', () => {
		assert.throws(() => evaluateDelay({ time: 5, duration: -1 }), /delay: duration -1 must not be negative/);
		assert.throws(() => evaluateDelay({ time: 5, duration: -Number.MIN_VALUE }), /must not be negative/);
		for (const value of invalidDoubles) {
			assert.throws(() => evaluateDelay({ time: value }), /delay: time must be a finite double/, String(value));
			if (value !== undefined) {
				assert.throws(() => evaluateDelay({ time: 1, start: value }), /delay: start must be a finite double/, String(value));
				assert.throws(() => evaluateDelay({ time: 1, duration: value }), /delay: duration must be a finite double/, String(value));
			}
		}
		assert.throws(() => evaluateDelay({ time: Number.MAX_VALUE, start: -Number.MAX_VALUE }), /delay: result Infinity is not a finite double/);
	});

	test('Repeat: time < start -> 0, otherwise floor((time - start) / interval) (normal / boundary)', () => {
		assert.strictEqual(evaluateRepeat({ time: 0 }), 0, 'defaults start 0, interval 1');
		assert.strictEqual(evaluateRepeat({ time: 0.999 }), 0);
		assert.strictEqual(evaluateRepeat({ time: 1 }), 1, 'an interval completes exactly at its end');
		assert.strictEqual(evaluateRepeat({ time: 7.5 }), 7);
		assert.strictEqual(evaluateRepeat({ time: -3 }), 0, 'time < start -> 0');
		assert.strictEqual(evaluateRepeat({ time: 1.99, start: 2, interval: 0.5 }), 0);
		assert.strictEqual(evaluateRepeat({ time: 2, start: 2, interval: 0.5 }), 0, 'time = start');
		assert.strictEqual(evaluateRepeat({ time: 3.25, start: 2, interval: 0.5 }), 2);
		assert.strictEqual(new Repeat().evaluate(10, -2, 4), 3);
	});

	test('Repeat: interval <= 0 / invalid time, start, interval / non-finite result fail Evaluate', () => {
		for (const interval of [0, -0, -1]) {
			assert.throws(() => evaluateRepeat({ time: 5, interval }), /repeat: interval -?\d+ must be greater than 0/, String(interval));
		}
		assert.throws(() => evaluateRepeat({ time: -5, start: 0, interval: 0 }), /must be greater than 0/, 'interval is checked even when time < start');
		for (const value of invalidDoubles) {
			assert.throws(() => evaluateRepeat({ time: value }), /repeat: time must be a finite double/, String(value));
			if (value !== undefined) {
				assert.throws(() => evaluateRepeat({ time: 1, start: value }), /repeat: start must be a finite double/, String(value));
				assert.throws(() => evaluateRepeat({ time: 1, interval: value }), /repeat: interval must be a finite double/, String(value));
			}
		}
		assert.throws(() => evaluateRepeat({ time: Number.MAX_VALUE, interval: Number.MIN_VALUE }), /repeat: result Infinity is not a finite double/);
	});

	test('Dispatcher selects Event Primitives by executor; Registry names stay unknown; Evaluate is pure', () => {
		assert.strictEqual(dispatch('Trigger', { events: ['hit'] }), true);
		assert.strictEqual(dispatch('Gate', { signal: true, open: false }), false);
		assert.strictEqual(dispatch('Delay', { time: 2, start: 1, duration: 1 }), true);
		assert.strictEqual(dispatch('Repeat', { time: 5, start: 1, interval: 2 }), 2);
		for (const name of ['trigger', 'gate', 'delay', 'repeat', 'Dialogue']) {
			assert.throws(() => dispatch(name, { time: 1 }), UnknownFunctionException, name);
		}
		const args = Object.freeze({ time: 3, start: 0, interval: 1 });
		assert.strictEqual(dispatch('Repeat', args), dispatch('Repeat', args), 'no Function Instance state across calls');
	});
});
