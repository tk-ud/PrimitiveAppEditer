/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Function primitive contract and initial catalog (function.primitive)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (15. Function Definition Contract, 16. Linear, 17. Function Catalog,
 *  17. Persistence Primitive / Function Definition Contract (Save / Load))
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { createFunctionRegistryEntry, getFunctionRegistryInsert, validateFunctionRegistryExecutors } from '../../common/functionRegistry.js';
import {
	createFunctionPrimitiveExecutorCatalog,
	evaluateLinear,
	evaluateLoad,
	evaluateSave,
	functionCatalog,
	FunctionPrimitiveError,
	implementedFunctionPrimitives,
	Linear,
	linearDefinition,
	loadDefinition,
	PersistenceOperation,
	persistenceOperationOf,
	persistenceTargetKind,
	saveDefinition,
	toFunctionRegistryEntryInput,
} from '../../common/functionPrimitive.js';

suite('Primitive App Editor - function primitive', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('Linear: y = ax + b, and y = ax - b with subtract_b', () => {
		assert.strictEqual(new Linear(false).evaluate(2, 3, 4), 10);
		assert.strictEqual(new Linear(true).evaluate(2, 3, 4), 2);
		assert.strictEqual(new Linear(true).evaluate(1, 0, 0), 0 + -0);
	});

	test('Linear registry definition matches the specification and applies defaults', () => {
		assert.deepStrictEqual(linearDefinition.input, [{ name: 'x', kind: 'double' }]);
		assert.deepStrictEqual(linearDefinition.constructor, [{ name: 'subtract_b', kind: 'bool', default: false }]);
		assert.deepStrictEqual(linearDefinition.parameters, [{ name: 'a', kind: 'double', default: 1 }, { name: 'b', kind: 'double', default: 0 }]);
		assert.deepStrictEqual(linearDefinition.output, { kind: 'double' });
		assert.strictEqual(evaluateLinear({ x: 5 }), 5);
		assert.strictEqual(evaluateLinear({ x: 5, a: 2, b: 1, subtract_b: true }), 9);
		assert.throws(() => evaluateLinear({ x: 1, subtract_b: 1 as unknown as boolean }), FunctionPrimitiveError);
	});

	test('the Linear definition registers as a function_registry entry and its executor exists in Code', () => {
		const entry = createFunctionRegistryEntry(toFunctionRegistryEntryInput(linearDefinition, 0));
		assert.deepStrictEqual([entry.name, entry.executor], ['linear', 'Linear']);
		assert.deepStrictEqual(entry.constructor, linearDefinition.constructor);
		const catalog = createFunctionPrimitiveExecutorCatalog();
		validateFunctionRegistryExecutors([entry], catalog);
		assert.ok(getFunctionRegistryInsert(entry, catalog).sql.length > 0);
	});

	test('executors outside the implemented primitives are rejected and the catalog is not completed', () => {
		const catalog = createFunctionPrimitiveExecutorCatalog();
		assert.ok(catalog.has('Linear'));
		assert.ok(catalog.has('Sin'));
		assert.ok(catalog.has('Clamp'));
		assert.ok(catalog.has('Key'));
		assert.ok(catalog.has('Move'));
		assert.ok(catalog.has('Trigger'));
		assert.ok(catalog.has('Dialogue'));
		assert.ok(catalog.has('Query'));
		assert.ok(!catalog.has('Sort'));
		assert.deepStrictEqual(implementedFunctionPrimitives.map(d => d.executor), ['Linear', 'Sin', 'Exp', 'Logistic', 'Noise', 'Set', 'Add', 'Clamp', 'Toggle', 'Compare', 'Key', 'Axis', 'Pointer', 'Action', 'Move', 'Rotate', 'Scale', 'Distance', 'Trigger', 'Gate', 'Delay', 'Repeat', 'Dialogue', 'Choice', 'Branch', 'Flag', 'Query', 'Filter', 'Aggregate', 'Snapshot', 'Save', 'Load']);
		const sort = createFunctionRegistryEntry({ index: 1, name: 'sort', executor: 'Sort', constructor: [], output: { kind: 'json' } });
		assert.throws(() => validateFunctionRegistryExecutors([sort], catalog), /does not exist in Code/);
	});

	test('Function Catalog lists the specified categories and primitives', () => {
		assert.deepStrictEqual(Object.keys(functionCatalog), ['Math', 'State', 'Input', 'Spatial', 'Event', 'Story', 'Data', 'Persistence']);
		assert.deepStrictEqual(functionCatalog.Persistence, ['Save', 'Load']);
		assert.deepStrictEqual(functionCatalog.Math, ['Linear', 'Sin', 'Exp', 'Logistic', 'Noise']);
		assert.deepStrictEqual(functionCatalog.Data, ['Query', 'Filter', 'Aggregate', 'Snapshot']);
	});

	test('Save / Load: Function Definition Contract (input / parameters / output) and registry entries', () => {
		const contract = (definition: typeof saveDefinition) => [definition.name, definition.executor, definition.input, definition.constructor, definition.parameters, definition.output];
		assert.deepStrictEqual(contract(saveDefinition), ['save', 'Save', [{ name: 'data', kind: 'json' }], [], [{ name: 'key', kind: 'text' }], { kind: 'bool' }]);
		assert.deepStrictEqual(contract(loadDefinition), ['load', 'Load', [], [], [{ name: 'key', kind: 'text' }], { kind: 'json' }]);
		assert.deepStrictEqual([saveDefinition.signature, loadDefinition.signature], ['Save(); Evaluate(data, key) -> bool', 'Load(); Evaluate(key) -> json']);
		const catalog = createFunctionPrimitiveExecutorCatalog();
		for (const [index, definition] of [saveDefinition, loadDefinition].entries()) {
			const entry = createFunctionRegistryEntry(toFunctionRegistryEntryInput(definition, index));
			validateFunctionRegistryExecutors([entry], catalog);
		}
		assert.deepStrictEqual([persistenceOperationOf('Save'), persistenceOperationOf('Load'), persistenceOperationOf('Linear')], [PersistenceOperation.Save, PersistenceOperation.Load, undefined]);
		assert.deepStrictEqual([persistenceTargetKind(PersistenceOperation.Save), persistenceTargetKind(PersistenceOperation.Load)], ['bool', 'json']);
	});

	test('Save / Load issue a Persistence Request (no Storage access): key trimmed and non-empty text, data a detached JSON value', () => {
		const data = { hp: 80, items: [1, 'a', null] };
		const request = evaluateSave({ data, key: ' slot1 ' });
		assert.deepStrictEqual(request, { operation: 'save', key: 'slot1', data });
		assert.notStrictEqual(request.data, data, 'the request does not alias Runtime Memory');
		assert.deepStrictEqual(evaluateLoad({ key: 'slot1' }), { operation: 'load', key: 'slot1' });
		for (const key of [undefined, '', '   ', 1]) {
			assert.throws(() => evaluateLoad({ key }), FunctionPrimitiveError);
			assert.throws(() => evaluateSave({ data: 1, key }), FunctionPrimitiveError);
		}
		for (const bad of [undefined, Number.NaN, () => 1, new Date(), { a: undefined }]) {
			assert.throws(() => evaluateSave({ data: bad, key: 'k' }), /data must be a JSON value/);
		}
	});
});
