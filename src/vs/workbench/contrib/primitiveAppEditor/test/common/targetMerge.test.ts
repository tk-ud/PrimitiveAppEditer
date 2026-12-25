/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - target merge (binding.merge)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (21. Target Merge)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { createFunctionBindingEntry, IFunctionBindingEntry } from '../../common/functionBinding.js';
import { buildFunctionExecutionPlan } from '../../common/functionDependency.js';
import {
	dispatchTargetMerge,
	isTargetMergeAllowed,
	mergeExecutionPlanOutputs,
	mergeTargetOutputs,
	mergeTargetValues,
	normalizeTargetMergeValue,
	targetMergeKey,
	TargetMergeSemantics,
	TargetMergeValueKind,
} from '../../common/targetMerge.js';

const T = '00000000-0000-4000-8000-0000000000a2';
const R = '00000000-0000-4000-8000-0000000000b1';
const C = '00000000-0000-4000-8000-0000000000c1';
const C2 = '00000000-0000-4000-8000-0000000000c2';
const F = '00000000-0000-4000-8000-0000000000f1';
const A = '00000000-0000-4000-8000-0000000000d1';
const B = '00000000-0000-4000-8000-0000000000d2';
const D = '00000000-0000-4000-8000-0000000000d3';
const now = () => new Date('2026-10-15T00:00:00Z');
const addr = { table_uuid: T, row_uuid: R, column_uuid: C };

function binding(uuid: string, index: number, merge: string, column = C): IFunctionBindingEntry {
	return createFunctionBindingEntry({
		uuid, index, function: { uuid: F }, constructor: {}, execution: { kind: 'tick' },
		inputs: { x: { source: 'time' } }, target: { address: { ...addr, column_uuid: column }, merge: { kind: merge } },
	}, undefined, now);
}

const close = (actual: readonly number[], expected: readonly number[]) => {
	assert.strictEqual(actual.length, expected.length);
	actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-9, `[${i}] ${value} != ${expected[i]}`));
};

suite('Primitive App Editor - target merge', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('merge dispatch by value kind', () => {
		assert.strictEqual(dispatchTargetMerge(TargetMergeValueKind.Double), TargetMergeSemantics.Additive);
		assert.strictEqual(dispatchTargetMerge(TargetMergeValueKind.Vector), TargetMergeSemantics.Additive);
		assert.strictEqual(dispatchTargetMerge(TargetMergeValueKind.Quaternion), TargetMergeSemantics.Compose);
		assert.strictEqual(dispatchTargetMerge(TargetMergeValueKind.Bool), TargetMergeSemantics.Overwrite);
		assert.strictEqual(dispatchTargetMerge(TargetMergeValueKind.Text), TargetMergeSemantics.Overwrite);
		assert.strictEqual(dispatchTargetMerge(TargetMergeValueKind.Json), TargetMergeSemantics.Overwrite);
	});

	test('json: overwrite only (Target Value Replace); overlay is rejected; values are validated and detached', () => {
		const loaded = { hp: 80, items: [1, { a: true }] };
		const merged = mergeTargetValues('overwrite', TargetMergeValueKind.Json, { old: 1 }, [loaded]);
		assert.deepStrictEqual(merged, loaded);
		assert.notStrictEqual(merged, loaded);
		assert.ok(Object.isFrozen(merged));
		assert.deepStrictEqual(mergeTargetValues('overwrite', TargetMergeValueKind.Json, null, []), null);
		assert.throws(() => mergeTargetValues('overlay', TargetMergeValueKind.Json, { old: 1 }, [{ a: 1 }]), /json Target accepts merge.kind overwrite only/);
		assert.throws(() => normalizeTargetMergeValue(TargetMergeValueKind.Json, undefined, 'v'), /json must be a JSON value/);
		assert.throws(() => normalizeTargetMergeValue(TargetMergeValueKind.Json, { a: Number.NaN }, 'v'), /json must be a JSON value/);
		assert.deepStrictEqual([isTargetMergeAllowed('json', 'overlay'), isTargetMergeAllowed('json', 'overwrite'), isTargetMergeAllowed('double', 'overlay')], [false, true, true]);
	});

	test('overwrite: last output in execution order replaces the value; no output keeps the base', () => {
		assert.strictEqual(mergeTargetValues('overwrite', TargetMergeValueKind.Double, 10, [1, 2, 3]), 3);
		assert.strictEqual(mergeTargetValues('overwrite', TargetMergeValueKind.Double, 10, []), 10);
		assert.deepStrictEqual(mergeTargetValues('overwrite', TargetMergeValueKind.Vector, [0, 0], [[1, 2], [3, 4]]), [3, 4]);
	});

	test('overlay: final = base + sum of overlays (double / vector)', () => {
		assert.strictEqual(mergeTargetValues('overlay', TargetMergeValueKind.Double, 10, [1, 2, 3]), 16);
		assert.strictEqual(mergeTargetValues('overlay', TargetMergeValueKind.Double, 10, []), 10);
		assert.deepStrictEqual(mergeTargetValues('overlay', TargetMergeValueKind.Vector, [1, 1, 1], [[1, 2, 3], [0, 0, 1]]), [2, 3, 5]);
		assert.throws(() => mergeTargetValues('overlay', TargetMergeValueKind.Vector, [1, 1], [[1, 2, 3]]), /vector length 3 does not match 2/);
	});

	test('overlay: quaternion composes, bool / text overwrite', () => {
		const identity = [0, 0, 0, 1];
		const zQuarter = [0, 0, Math.SQRT1_2, Math.SQRT1_2]; // 90 degrees about z
		close(mergeTargetValues('overlay', TargetMergeValueKind.Quaternion, identity, [zQuarter]) as number[], zQuarter);
		// two 90 degree turns = 180 degrees about z
		close(mergeTargetValues('overlay', TargetMergeValueKind.Quaternion, identity, [zQuarter, zQuarter]) as number[], [0, 0, 1, 0]);
		// outputs are normalized before composing
		close(mergeTargetValues('overlay', TargetMergeValueKind.Quaternion, identity, [[0, 0, 2, 2]]) as number[], zQuarter);
		assert.strictEqual(mergeTargetValues('overlay', TargetMergeValueKind.Bool, false, [true, false, true]), true);
		assert.strictEqual(mergeTargetValues('overlay', TargetMergeValueKind.Text, 'a', ['b', 'c']), 'c');
	});

	test('normalize rejects values that do not match their kind', () => {
		assert.throws(() => normalizeTargetMergeValue(TargetMergeValueKind.Double, '1', 'x'), /double must be a finite number/);
		assert.throws(() => normalizeTargetMergeValue(TargetMergeValueKind.Double, Infinity, 'x'), /finite/);
		assert.throws(() => normalizeTargetMergeValue(TargetMergeValueKind.Vector, [], 'x'), /non-empty/);
		assert.throws(() => normalizeTargetMergeValue(TargetMergeValueKind.Quaternion, [0, 0, 0, 0], 'x'), /must not be zero/);
		assert.throws(() => normalizeTargetMergeValue(TargetMergeValueKind.Quaternion, [1, 2, 3], 'x'), /\[x, y, z, w\]/);
		assert.throws(() => normalizeTargetMergeValue(TargetMergeValueKind.Bool, 1, 'x'), /boolean/);
		assert.throws(() => normalizeTargetMergeValue(TargetMergeValueKind.Text, 1, 'x'), /string/);
		assert.throws(() => mergeTargetValues('blend', TargetMergeValueKind.Double, 0, []), /overwrite \| overlay/);
		assert.throws(() => mergeTargetValues('overlay', TargetMergeValueKind.Double, 0, [Number.MAX_VALUE, Number.MAX_VALUE]), /finite/);
	});

	test('execution plan outputs merge per Target using each binding merge.kind', () => {
		// Same Target C written by A and D (overlay); B alone overwrites C2. Plan order: A(0), B(1), D(2).
		const bindings = [binding(D, 2, 'overlay'), binding(A, 0, 'overlay'), binding(B, 1, 'overwrite', C2)];
		const plan = buildFunctionExecutionPlan(bindings, []);
		const outputs = new Map<string, unknown>([[A, 2], [B, 7], [D, 3]]);
		const key = targetMergeKey(addr);
		const key2 = targetMergeKey({ ...addr, column_uuid: C2 });
		const targets = new Map([
			[key, { kind: TargetMergeValueKind.Double, base: 10 }],
			[key2, { kind: TargetMergeValueKind.Double, base: 100 }],
		]);
		const results = mergeExecutionPlanOutputs(plan, outputs, targets);
		assert.deepStrictEqual(results.map(result => [result.merges, result.value, result.bindings]), [
			[['overlay', 'overlay'], 15, [A, D]],
			[['overwrite'], 7, [B]],
		]);
		// a binding that did not run contributes nothing
		const partial = mergeExecutionPlanOutputs(plan, new Map([[D, 3]]), targets);
		assert.deepStrictEqual(partial.map(result => result.value), [13, 100]);
	});

	test('same Target, per-binding policy: overlay -> overwrite, overwrite -> overlay, same policy', () => {
		const targets = new Map([[targetMergeKey(addr), { kind: TargetMergeValueKind.Double, base: 10 }]]);
		const run = (first: string, second: string, third?: string) => {
			const bindings = [binding(A, 0, first), binding(B, 1, second), ...(third ? [binding(D, 2, third)] : [])];
			const plan = buildFunctionExecutionPlan(bindings, []);
			return mergeExecutionPlanOutputs(plan, new Map<string, unknown>([[A, 1], [B, 5], [D, 2]]), targets)[0].value;
		};
		assert.strictEqual(run('overlay', 'overwrite'), 5); // 10 + 1, then replaced by 5
		assert.strictEqual(run('overwrite', 'overlay'), 6); // replaced by 1, then + 5
		assert.strictEqual(run('overlay', 'overlay'), 16);
		assert.strictEqual(run('overwrite', 'overwrite'), 5);
		assert.strictEqual(run('overlay', 'overwrite', 'overlay'), 7); // 10 + 1 -> 5 -> 5 + 2
		// deterministic: execution plan order decides, not the order bindings are listed in
		const plan = buildFunctionExecutionPlan([binding(B, 1, 'overwrite'), binding(A, 0, 'overlay')], []);
		assert.strictEqual(mergeExecutionPlanOutputs(plan, new Map<string, unknown>([[A, 1], [B, 5]]), targets)[0].value, 5);
		// type dispatch is kept under mixed policies
		assert.strictEqual(mergeTargetOutputs(TargetMergeValueKind.Text, 'a', [{ merge: 'overlay', value: 'b' }, { merge: 'overwrite', value: 'c' }]), 'c');
		assert.deepStrictEqual(mergeTargetOutputs(TargetMergeValueKind.Vector, [1, 1], [{ merge: 'overwrite', value: [2, 2] }, { merge: 'overlay', value: [1, 0] }]), [3, 2]);
		assert.throws(() => mergeTargetOutputs(TargetMergeValueKind.Double, 0, [{ merge: 'blend', value: 1 }]), /overwrite \| overlay/);
	});

	test('Null Base State: the first overwrite is accepted, a first overlay is rejected, no output keeps null (every value kind)', () => {
		const values: readonly [TargetMergeValueKind, unknown, unknown][] = [
			[TargetMergeValueKind.Double, 2, 'x'],
			[TargetMergeValueKind.Vector, [1, 2], []],
			[TargetMergeValueKind.Quaternion, [0, 0, 0, 1], [0, 0, 0, 0]],
			[TargetMergeValueKind.Bool, false, 0],
			[TargetMergeValueKind.Text, '', null],
			[TargetMergeValueKind.Json, { a: null }, Number.NaN],
		];
		for (const [kind, value, invalid] of values) {
			for (const base of [null, undefined]) {
				assert.deepStrictEqual(mergeTargetValues('overwrite', kind, base, [value]), value, kind);
				assert.throws(() => mergeTargetValues('overlay', kind, base, [value]), kind === TargetMergeValueKind.Json ? /overwrite only|target base/ : /target base/, kind);
				assert.throws(() => mergeTargetOutputs(kind, base, [{ merge: 'overlay', value }, { merge: 'overwrite', value }]), kind === TargetMergeValueKind.Json ? /overwrite only|target base/ : /target base/, kind);
				assert.throws(() => mergeTargetValues('overwrite', kind, base, [invalid]), /target output\[0\]/, kind);
				assert.strictEqual(mergeTargetValues('overwrite', kind, base, []), null, kind);
				assert.strictEqual(mergeTargetValues('overlay', kind, base, []), null, kind);
			}
			// A Base State that is not null is still validated.
			if (kind !== TargetMergeValueKind.Text) {
				assert.throws(() => mergeTargetValues('overwrite', kind, invalid, [value]), /target base/, kind);
			}
		}
		assert.throws(() => mergeTargetValues('overwrite', TargetMergeValueKind.Text, 1, ['a']), /target base/);
	});

	test('Null Base State: later outputs apply their own policy to the overwritten value', () => {
		const merge = (kind: TargetMergeValueKind, ...outputs: [string, unknown][]) => mergeTargetOutputs(kind, null, outputs.map(([merge, value]) => ({ merge, value })));
		assert.strictEqual(merge(TargetMergeValueKind.Double, ['overwrite', 2], ['overlay', 3]), 5);
		assert.strictEqual(merge(TargetMergeValueKind.Double, ['overwrite', 2], ['overlay', 3], ['overwrite', 7]), 7);
		assert.deepStrictEqual(merge(TargetMergeValueKind.Vector, ['overwrite', [1, 2]], ['overlay', [1, 1]]), [2, 3]);
		assert.throws(() => merge(TargetMergeValueKind.Vector, ['overwrite', [1, 2]], ['overlay', [1]]), /vector length/);
		assert.deepStrictEqual(merge(TargetMergeValueKind.Quaternion, ['overwrite', [1, 0, 0, 0]], ['overlay', [0, 1, 0, 0]]), [0, 0, 1, 0]);
		assert.strictEqual(merge(TargetMergeValueKind.Json, ['overwrite', { a: 1 }], ['overwrite', null]), null);
		assert.throws(() => merge(TargetMergeValueKind.Double, ['overwrite', Number.MAX_VALUE], ['overlay', Number.MAX_VALUE]), /finite/);

		// Execution Plan: the first contributing output decides; a binding that did not run is not the first.
		const plan = buildFunctionExecutionPlan([binding(A, 0, 'overlay'), binding(B, 1, 'overwrite'), binding(D, 2, 'overlay')], []);
		const run = (outputs: [string, unknown][]) => mergeExecutionPlanOutputs(plan, new Map(outputs), new Map([[targetMergeKey(addr), { kind: TargetMergeValueKind.Double, base: null }]]))[0].value;
		assert.strictEqual(run([[B, 2], [D, 3]]), 5);
		assert.strictEqual(run([]), null);
		assert.throws(() => run([[A, 1], [B, 2]]), /base: double must be a finite number/);
	});

	test('execution plan: a Target needs a supplied value kind and base state', () => {
		const single = buildFunctionExecutionPlan([binding(A, 0, 'overlay')], []);
		assert.throws(() => mergeExecutionPlanOutputs(single, new Map(), new Map()), /no value kind \/ base state supplied/);
	});
});
