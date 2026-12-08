/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Data Primitives Query / Filter / Aggregate / Snapshot (function.primitive-data)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Data Primitive); boundary: 17. Catalog Primitive Rules,
 *  15. Registry Conformance, 18. Executor Dispatch
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { dispatch, UnknownFunctionException } from '../../common/functionDispatcher.js';
import {
	Aggregate,
	aggregateDefinition,
	createFunctionPrimitiveExecutorCatalog,
	evaluateAggregate,
	evaluateFilter,
	evaluateQuery,
	evaluateSnapshot,
	Filter,
	filterDefinition,
	functionCatalog,
	functionPrimitiveDefaultOf,
	FunctionPrimitiveError,
	IFunctionPrimitiveDefinition,
	implementedFunctionPrimitives,
	Query,
	queryDefinition,
	Snapshot,
	snapshotDefinition,
	toFunctionRegistryEntryInput,
} from '../../common/functionPrimitive.js';
import { createFunctionRegistryEntry, validateFunctionRegistryConformance, validateFunctionRegistryExecutors } from '../../common/functionRegistry.js';

/** The Registry example of 17. Data Primitive (`input` / `constructor` / `parameters` / `output`). */
const registryExamples: readonly (readonly [IFunctionPrimitiveDefinition, string, string, unknown])[] = [
	[queryDefinition, 'Query', 'Query(); Evaluate(records, field, value) -> json', {
		input: [{ name: 'records', kind: 'json' }], constructor: [],
		parameters: [{ name: 'field', kind: 'text' }, { name: 'value', kind: 'json', default: null }], output: { kind: 'json' },
	}],
	[filterDefinition, 'Filter', 'Filter(op); Evaluate(records, field, value) -> json', {
		input: [{ name: 'records', kind: 'json' }], constructor: [{ name: 'op', kind: 'text', default: 'eq' }],
		parameters: [{ name: 'field', kind: 'text' }, { name: 'value', kind: 'json', default: null }], output: { kind: 'json' },
	}],
	[aggregateDefinition, 'Aggregate', 'Aggregate(op); Evaluate(records, field, empty) -> double', {
		input: [{ name: 'records', kind: 'json' }], constructor: [{ name: 'op', kind: 'text', default: 'count' }],
		parameters: [{ name: 'field', kind: 'text', default: '' }, { name: 'empty', kind: 'double', default: 0 }], output: { kind: 'double' },
	}],
	[snapshotDefinition, 'Snapshot', 'Snapshot(); Evaluate(value) -> json', {
		input: [{ name: 'value', kind: 'json' }], constructor: [], parameters: [], output: { kind: 'json' },
	}],
];

const items = Object.freeze([
	Object.freeze({ id: 'sword', kind: 'weapon', price: 120, owned: true, tag: null }),
	Object.freeze({ id: 'potion', kind: 'item', price: 10, owned: false, tag: 'heal' }),
	Object.freeze({ id: 'shield', kind: 'armor', price: 80, owned: true, stats: Object.freeze({ def: 5 }) }),
	Object.freeze({ id: 'ether', kind: 'item', price: 30, owned: false, tag: 'mana' }),
]);

/** records values that are not an array of JSON objects. */
const nonArrayRecords: readonly unknown[] = [undefined, null, 'records', 1, true, { 0: { id: 'a' }, length: 1 }];
const nonObjectRecords: readonly unknown[] = [[null], [1], ['a'], [true], [[{ id: 'a' }]], [{ id: 'a' }, 2]];
const nonScalarValues: readonly unknown[] = [[1], { id: 'a' }, NaN, Infinity, -Infinity, () => 1];

suite('Primitive App Editor - Data Primitive (Query / Filter / Aggregate / Snapshot)', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('Function Definition Contracts match the Registry examples and signatures of 17. Data Primitive', () => {
		for (const [definition, executor, signature, example] of registryExamples) {
			assert.strictEqual(definition.executor, executor);
			assert.strictEqual(definition.signature, signature);
			assert.deepStrictEqual({ input: definition.input, constructor: definition.constructor, parameters: definition.parameters, output: definition.output }, example);
			assert.strictEqual(definition.kindVariables, undefined, executor);
			assert.ok(implementedFunctionPrimitives.includes(definition), executor);
		}
		assert.deepStrictEqual(functionCatalog.Data, ['Query', 'Filter', 'Aggregate', 'Snapshot']);
		assert.strictEqual(functionPrimitiveDefaultOf('Query', 'parameters', 'value'), null);
		assert.strictEqual(functionPrimitiveDefaultOf('Query', 'parameters', 'field'), undefined, 'field has no default');
		assert.strictEqual(functionPrimitiveDefaultOf('Filter', 'constructor', 'op'), 'eq');
		assert.strictEqual(functionPrimitiveDefaultOf('Aggregate', 'constructor', 'op'), 'count');
		assert.strictEqual(functionPrimitiveDefaultOf('Aggregate', 'parameters', 'field'), '');
		assert.strictEqual(functionPrimitiveDefaultOf('Aggregate', 'parameters', 'empty'), 0);
	});

	test('Registry Conformance: the Registry examples conform with and without defaults', () => {
		const catalog = createFunctionPrimitiveExecutorCatalog();
		const definitions = [queryDefinition, filterDefinition, aggregateDefinition, snapshotDefinition];
		const withDefaults = definitions.map((definition, index) => createFunctionRegistryEntry({ ...toFunctionRegistryEntryInput(definition, index), name: `my_${definition.name}` }));
		const withoutDefaults = definitions.map((definition, index) => createFunctionRegistryEntry({
			...toFunctionRegistryEntryInput(definition, index),
			name: `bare_${definition.name}`,
			constructor: definition.constructor.map(item => ({ name: item.name, kind: item.kind })),
			parameters: definition.parameters.map(item => ({ name: item.name, kind: item.kind })),
		}));
		validateFunctionRegistryExecutors([...withDefaults, ...withoutDefaults], catalog);
		validateFunctionRegistryConformance([...withDefaults, ...withoutDefaults], catalog);

		const wrongOutput = createFunctionRegistryEntry({ ...toFunctionRegistryEntryInput(aggregateDefinition, 0), output: { kind: 'json' } });
		assert.throws(() => validateFunctionRegistryConformance([wrongOutput], catalog), /contract mismatch/);
		const wrongInput = createFunctionRegistryEntry({ ...toFunctionRegistryEntryInput(queryDefinition, 0), input: [{ name: 'records', kind: 'text' }] });
		assert.throws(() => validateFunctionRegistryConformance([wrongInput], catalog), /contract mismatch/);
		const wrongDefault = createFunctionRegistryEntry({
			...toFunctionRegistryEntryInput(filterDefinition, 0),
			constructor: [{ name: 'op', kind: 'text', default: 1 }],
		});
		assert.throws(() => validateFunctionRegistryConformance([wrongDefault], catalog), /contract mismatch/);
	});

	test('Query: the first record whose field eq value, otherwise null (normal / boundary)', () => {
		assert.deepStrictEqual(evaluateQuery({ records: items, field: 'kind', value: 'item' }), items[1], 'first match in order');
		assert.deepStrictEqual(evaluateQuery({ records: items, field: 'price', value: 80 }), items[2]);
		assert.deepStrictEqual(evaluateQuery({ records: items, field: 'owned', value: false }), items[1]);
		assert.deepStrictEqual(evaluateQuery({ records: items, field: 'tag', value: null }), items[0], 'explicit null field matches null');
		assert.deepStrictEqual(evaluateQuery({ records: items, field: 'tag' }), items[0], 'absent value -> null');
		assert.strictEqual(evaluateQuery({ records: items, field: 'kind', value: 'shield' }), null, 'no match -> null');
		assert.strictEqual(evaluateQuery({ records: items, field: 'price', value: '120' }), null, 'kind differs (text vs number)');
		assert.strictEqual(evaluateQuery({ records: items, field: 'owned', value: 1 }), null, 'kind differs (bool vs number)');
		assert.strictEqual(evaluateQuery({ records: items, field: 'missing', value: null }), null, 'a record without the field does not match (even null)');
		assert.strictEqual(evaluateQuery({ records: items, field: 'stats', value: null }), null, 'a non-scalar field value never matches');
		assert.strictEqual(evaluateQuery({ records: items, field: 'toString', value: null }), null, 'inherited keys are not fields');
		assert.strictEqual(evaluateQuery({ records: [], field: 'id', value: 'a' }), null, 'empty records');
		assert.deepStrictEqual(evaluateQuery({ records: [{ ' id': 1 }], field: ' id', value: 1 }), { ' id': 1 }, 'field is matched exactly');
		assert.deepStrictEqual(new Query().evaluate([{ a: 0 }], 'a', -0), { a: 0 });
	});

	test('Query / Filter / Snapshot: json output is detached and frozen (no alias of the input)', () => {
		const record = { id: 'a', tags: ['x'] };
		const records = [record];
		const found = evaluateQuery({ records, field: 'id', value: 'a' }) as { tags: string[] };
		const filtered = evaluateFilter({ records, field: 'id', value: 'a' }) as { tags: string[] }[];
		const snapshot = evaluateSnapshot({ value: records }) as { tags: string[] }[];
		for (const output of [found, filtered, filtered[0], snapshot, snapshot[0]]) {
			assert.ok(Object.isFrozen(output));
		}
		assert.notStrictEqual(found, record);
		assert.notStrictEqual(filtered, records);
		assert.notStrictEqual(filtered[0], record);
		assert.notStrictEqual(snapshot, records);
		assert.notStrictEqual(snapshot[0].tags, record.tags);
		record.tags.push('late');
		records.push({ id: 'b', tags: [] });
		assert.deepStrictEqual(found, { id: 'a', tags: ['x'] });
		assert.deepStrictEqual(filtered, [{ id: 'a', tags: ['x'] }]);
		assert.deepStrictEqual(snapshot, [{ id: 'a', tags: ['x'] }]);
	});

	test('Filter: eq / ne strict scalar match, lt / le / gt / ge on numbers or text only, original order', () => {
		const ids = (op: string | undefined, field: string, value?: unknown) => (evaluateFilter({ records: items, op, field, value }) as { id: string }[]).map(record => record.id);
		assert.deepStrictEqual(ids(undefined, 'kind', 'item'), ['potion', 'ether'], 'absent op -> eq');
		assert.deepStrictEqual(ids('eq', 'owned', true), ['sword', 'shield']);
		assert.deepStrictEqual(ids('ne', 'kind', 'item'), ['sword', 'shield']);
		assert.deepStrictEqual(ids('ne', 'tag', null), ['potion', 'shield', 'ether'], 'a record without the field does not match -> ne holds');
		assert.deepStrictEqual(ids('eq', 'tag'), ['sword'], 'absent value -> null');
		assert.deepStrictEqual(ids('lt', 'price', 80), ['potion', 'ether']);
		assert.deepStrictEqual(ids('le', 'price', 80), ['potion', 'shield', 'ether']);
		assert.deepStrictEqual(ids('gt', 'price', 80), ['sword']);
		assert.deepStrictEqual(ids('ge', 'price', 80), ['sword', 'shield']);
		assert.deepStrictEqual(ids('lt', 'id', 'shield'), ['potion', 'ether'], 'text in UTF-16 code unit order');
		assert.deepStrictEqual(ids('ge', 'id', 'shield'), ['sword', 'shield']);
		assert.deepStrictEqual(ids('lt', 'price', '1000'), [], 'number vs text does not hold');
		assert.deepStrictEqual(ids('gt', 'owned', false), [], 'bool ordering does not hold');
		assert.deepStrictEqual(ids('le', 'tag', null), [], 'null ordering does not hold');
		assert.deepStrictEqual(ids('lt', 'missing', 1), [], 'missing field does not hold');
		assert.deepStrictEqual(ids('gt', 'stats', 0), [], 'non-scalar field does not hold');
		assert.deepStrictEqual(evaluateFilter({ records: [{ t: 'Z' }, { t: 'a' }, { t: 'é' }], op: 'lt', field: 't', value: 'b' }), [{ t: 'Z' }, { t: 'a' }], 'code unit order, not locale');
		assert.deepStrictEqual(evaluateFilter({ records: [], op: 'gt', field: 'price', value: 0 }), [], 'empty records -> []');
		assert.deepStrictEqual(new Filter('ge').evaluate([{ n: 1 }, { n: 2 }], 'n', 2), [{ n: 2 }]);
	});

	test('Query / Filter: non-array records, non-object record, empty / non-text field, non-scalar value, unknown op fail Evaluate', () => {
		for (const [name, evaluate] of [['query', evaluateQuery], ['filter', evaluateFilter]] as const) {
			for (const records of nonArrayRecords) {
				assert.throws(() => evaluate({ records, field: 'id', value: 'a' }), new RegExp(`${name}: records must be an array of objects`), JSON.stringify(records));
			}
			for (const records of nonObjectRecords) {
				assert.throws(() => evaluate({ records, field: 'id', value: 'a' }), new RegExp(`${name}: records\\[\\d\\] must be an object`), JSON.stringify(records));
			}
			assert.throws(() => evaluate({ records: [{ id: NaN }], field: 'id', value: 'a' }), new RegExp(`${name}: records must be a JSON value`));
			assert.throws(() => evaluate({ records: [new Date(0)], field: 'id', value: 'a' }), new RegExp(`${name}: records must be a JSON value`));
			assert.throws(() => evaluate({ records: items, field: '', value: 'a' }), new RegExp(`${name}: field must not be empty`));
			for (const field of [undefined, null, 1, true, ['id']]) {
				assert.throws(() => evaluate({ records: items, field, value: 'a' }), new RegExp(`${name}: field must be text`), JSON.stringify(field));
			}
			for (const value of nonScalarValues) {
				assert.throws(() => evaluate({ records: items, field: 'id', value }), new RegExp(`${name}: value must be a scalar`), String(value));
			}
		}
		for (const op of ['', 'EQ', 'lte', 'contains', 1, null]) {
			assert.throws(() => evaluateFilter({ records: items, op, field: 'id' }), /filter: op .* must be one of eq \| ne \| lt \| le \| gt \| ge/, String(op));
		}
		assert.throws(() => new Filter('in'), FunctionPrimitiveError);
	});

	test('Aggregate: count / sum / min / max / average with empty (normal / boundary)', () => {
		assert.strictEqual(evaluateAggregate({ records: items }), 4, 'absent op -> count, field not required');
		assert.strictEqual(evaluateAggregate({ records: [{}, { a: 'x' }], op: 'count', field: 'price' }), 2, 'count does not read the field');
		assert.strictEqual(evaluateAggregate({ records: items, op: 'sum', field: 'price' }), 240);
		assert.strictEqual(evaluateAggregate({ records: items, op: 'min', field: 'price' }), 10);
		assert.strictEqual(evaluateAggregate({ records: items, op: 'max', field: 'price' }), 120);
		assert.strictEqual(evaluateAggregate({ records: items, op: 'average', field: 'price' }), 60);
		assert.strictEqual(evaluateAggregate({ records: [{ n: -2.5 }], op: 'average', field: 'n' }), -2.5);
		assert.strictEqual(evaluateAggregate({ records: [], op: 'count' }), 0);
		assert.strictEqual(evaluateAggregate({ records: [], op: 'sum', field: 'n', empty: 7 }), 0, 'sum of empty is 0 (not empty)');
		assert.strictEqual(evaluateAggregate({ records: [], op: 'min', field: 'n' }), 0, 'absent empty -> 0');
		assert.strictEqual(evaluateAggregate({ records: [], op: 'min', field: 'n', empty: -1 }), -1);
		assert.strictEqual(evaluateAggregate({ records: [], op: 'max', field: 'n', empty: 99 }), 99);
		assert.strictEqual(evaluateAggregate({ records: [], op: 'average', field: 'n', empty: 3.5 }), 3.5);
		assert.strictEqual(new Aggregate('max').evaluate([{ n: 1 }, { n: 3 }], 'n', 0), 3);
	});

	test('Aggregate: non-finite / missing / non-number field values, empty field, overflow, invalid records / op / empty fail Evaluate', () => {
		for (const op of ['sum', 'min', 'max', 'average']) {
			for (const record of [{}, { n: '1' }, { n: null }, { n: true }, { n: [1] }, { n: { v: 1 } }]) {
				assert.throws(() => evaluateAggregate({ records: [{ n: 1 }, record], op, field: 'n' }), new RegExp(`aggregate \\(${op}\\): records\\[1\\]\\.n must be a finite number`), `${op} ${JSON.stringify(record)}`);
			}
			assert.throws(() => evaluateAggregate({ records: [{ n: Infinity }], op, field: 'n' }), /aggregate: records must be a JSON value/, 'a non-finite number is not a JSON value');
			assert.throws(() => evaluateAggregate({ records: [{ n: 1 }], op }), new RegExp(`aggregate \\(${op}\\): field must not be empty`), 'field required');
			assert.throws(() => evaluateAggregate({ records: [], op, field: '' }), new RegExp(`aggregate \\(${op}\\): field must not be empty`), 'field required even when empty');
		}
		assert.throws(() => evaluateAggregate({ records: [{ n: Number.MAX_VALUE }, { n: Number.MAX_VALUE }], op: 'sum', field: 'n' }), /aggregate \(sum\): result Infinity is not finite/);
		assert.throws(() => evaluateAggregate({ records: [{ n: Number.MAX_VALUE }, { n: Number.MAX_VALUE }], op: 'average', field: 'n' }), /aggregate \(average\): result Infinity is not finite/);
		for (const records of nonArrayRecords) {
			assert.throws(() => evaluateAggregate({ records }), /aggregate: records must be an array of objects/, JSON.stringify(records));
		}
		for (const records of nonObjectRecords) {
			assert.throws(() => evaluateAggregate({ records }), /aggregate: records\[\d\] must be an object/, JSON.stringify(records));
		}
		for (const op of ['', 'COUNT', 'avg', 'median', 1, null]) {
			assert.throws(() => evaluateAggregate({ records: [], op }), /aggregate: op .* must be one of count \| sum \| min \| max \| average/, String(op));
		}
		for (const empty of [NaN, Infinity, null, '0', true]) {
			assert.throws(() => evaluateAggregate({ records: [], op: 'min', field: 'n', empty }), /aggregate: empty must be a finite double/, String(empty));
		}
		for (const field of [null, 1, true]) {
			assert.throws(() => evaluateAggregate({ records: [], field }), /aggregate: field must be text/, String(field));
		}
	});

	test('Snapshot: output = a detached copy of any JSON value; non-JSON fails Evaluate', () => {
		for (const value of [null, 0, -1.5, 'text', true, [], {}, [1, 'a', null, { b: [false] }], { nested: { list: [1, 2] } }]) {
			assert.deepStrictEqual(evaluateSnapshot({ value }), value, JSON.stringify(value));
		}
		const value = { a: { b: [1] } };
		const copy = new Snapshot().evaluate(value) as { a: { b: number[] } };
		assert.notStrictEqual(copy, value);
		assert.notStrictEqual(copy.a, value.a);
		value.a.b.push(2);
		assert.deepStrictEqual(copy, { a: { b: [1] } });
		for (const invalid of [undefined, NaN, Infinity, [NaN], { a: () => 1 }, new Date(0), new Map()]) {
			assert.throws(() => evaluateSnapshot({ value: invalid }), /snapshot: value must be a JSON value/, String(invalid));
		}
	});

	test('Dispatcher selects Data Primitives by executor; Registry names stay unknown; Evaluate is pure', () => {
		assert.deepStrictEqual(dispatch('Query', { records: items, field: 'id', value: 'ether' }), items[3]);
		assert.deepStrictEqual(dispatch('Filter', { records: items, op: 'gt', field: 'price', value: 100 }), [items[0]]);
		assert.strictEqual(dispatch('Aggregate', { records: items, op: 'sum', field: 'price' }), 240);
		assert.deepStrictEqual(dispatch('Snapshot', { value: { a: 1 } }), { a: 1 });
		for (const name of ['query', 'filter', 'aggregate', 'snapshot', 'Unknown']) {
			assert.throws(() => dispatch(name, { records: [] }), UnknownFunctionException, name);
		}
		const args = Object.freeze({ records: items, op: 'average', field: 'price' });
		assert.strictEqual(dispatch('Aggregate', args), dispatch('Aggregate', args), 'no Function Instance state across calls');
		assert.deepStrictEqual(items.map(item => item.id), ['sword', 'potion', 'shield', 'ether'], 'the input is not mutated');
	});
});
