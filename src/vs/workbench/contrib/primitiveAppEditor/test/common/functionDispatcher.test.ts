/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Function dispatcher (function.dispatcher)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (18. Function Dispatcher)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { dispatch, UnknownFunctionException } from '../../common/functionDispatcher.js';
import { FunctionPrimitiveError } from '../../common/functionPrimitive.js';

suite('Primitive App Editor - function dispatcher', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('Linear is resolved by executor, its arguments dispatched and its output returned', () => {
		assert.strictEqual(dispatch('Linear', { x: 3, a: 2, b: 4 }), 10);
		assert.strictEqual(dispatch('Linear', { x: 3, a: 2, b: 4, subtract_b: true }), 2);
		assert.strictEqual(dispatch('Linear', { x: 5 }), 5);
	});

	test('primitive argument errors propagate unchanged', () => {
		assert.throws(() => dispatch('Linear', { x: 1, subtract_b: 1 }), FunctionPrimitiveError);
	});

	test('Save / Load return their Persistence Request', () => {
		assert.deepStrictEqual(dispatch('Save', { data: { a: 1 }, key: 'slot1' }), { operation: 'save', key: 'slot1', data: { a: 1 } });
		assert.deepStrictEqual(dispatch('Load', { key: ' slot1' }), { operation: 'load', key: 'slot1' });
		assert.throws(() => dispatch('Load', { key: '' }), FunctionPrimitiveError);
	});

	test('unknown executors, not-yet-implemented primitives and Registry names throw UnknownFunctionException', () => {
		// The Registry name (Human Identifier) is never a Primitive selection key (18. Executor Dispatch).
		for (const name of ['Unknown', 'query', 'dialogue', 'trigger', 'move', 'key', 'action', 'sin', 'noise', 'set', 'clamp', 'linear', 'save', 'load', 'player_speed', 'constructor', '']) {
			let thrown: unknown;
			try {
				dispatch(name, { x: 1 });
			} catch (e) {
				thrown = e;
			}
			assert.ok(thrown instanceof UnknownFunctionException, name);
			assert.strictEqual((thrown as UnknownFunctionException).functionName, name);
		}
	});
});
