/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Runtime / Build Status Bar status (workbench.status-bar-runtime-build)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (3. Status Bar Status)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { errorHandler, setUnexpectedErrorHandler } from '../../../../../base/common/errors.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { BUILD_STATUS_ENTRY_ID, BuildStatus, BuildStatusProjection, RUNTIME_STATUS_ENTRY_ID, RuntimeStatus, RuntimeStatusProjection, toBuildStatusEntry, toRuntimeStatusEntry } from '../../common/runtimeBuildStatus.js';
import { RuntimeLoop } from '../../common/runtimeLoop.js';
import { createRuntimeState } from '../../common/runtimeState.js';

suite('PrimitiveAppEditor - Runtime / Build Status Bar status', () => {
	const disposables = new DisposableStore();

	teardown(() => disposables.clear());

	ensureNoDisposablesAreLeakedInTestSuite();

	const createLoop = () => new RuntimeLoop(createRuntimeState(), []);

	test('Status Bar item ids are the fixed GUI identifiers', () => {
		assert.strictEqual(RUNTIME_STATUS_ENTRY_ID, 'status.primitiveAppEditor.runtime');
		assert.strictEqual(BUILD_STATUS_ENTRY_ID, 'status.primitiveAppEditor.build');
	});

	test('RuntimeLoop.onWillStep observes the start of each frame before it executes; an observer failure does not change the frame', () => {
		const loop = createLoop();
		const seen: string[] = [];
		const stopWill = loop.onWillStep(frame => { seen.push(`will ${frame} (committed ${loop.frames})`); throw new Error('observer'); });
		const stopDid = loop.onDidStep(event => seen.push(`did ${event.frame}`));
		const errors: unknown[] = [];
		const onError = (error: unknown) => errors.push(error);
		// onUnexpectedError is routed to the global handler; the frame still commits.
		const previous = errorHandler.getUnexpectedErrorHandler();
		setUnexpectedErrorHandler(onError);
		try {
			loop.step({ time: 1, progress: 0 });
		} finally {
			setUnexpectedErrorHandler(previous);
		}
		stopWill();
		loop.step({ time: 2, progress: 0 });
		stopDid();
		assert.deepStrictEqual(seen, ['will 1 (committed 0)', 'did 1', 'did 2']);
		assert.strictEqual(errors.length, 1);
		assert.strictEqual(loop.frames, 2);
	});

	test('Runtime: Stopped without a loop or before its first frame, Running while a frame executes, Paused after it; detach / reset return to Stopped', () => {
		const projection = disposables.add(new RuntimeStatusProjection());
		const changes: RuntimeStatus[] = [];
		disposables.add(projection.onDidChange(status => changes.push(status)));
		assert.strictEqual(projection.status, RuntimeStatus.Stopped);

		const loop = createLoop();
		const detach = projection.attach(loop);
		assert.strictEqual(projection.status, RuntimeStatus.Stopped, 'a connected loop that has not stepped is Stopped');
		let during: RuntimeStatus | undefined;
		const stop = loop.onWillStep(() => { during = projection.status; });
		loop.step({ time: 1, progress: 0 });
		stop();
		assert.strictEqual(during, RuntimeStatus.Running);
		assert.strictEqual(projection.status, RuntimeStatus.Paused);

		// A newer loop (a new Debug Viewer render generation) is the one projected.
		const next = createLoop();
		const detachNext = projection.attach(next);
		assert.strictEqual(projection.status, RuntimeStatus.Stopped);
		detachNext();
		assert.strictEqual(projection.status, RuntimeStatus.Paused, 'the still attached earlier loop is projected again');
		detach();
		detach();
		assert.strictEqual(projection.status, RuntimeStatus.Stopped);
		loop.step({ time: 2, progress: 0 });
		assert.strictEqual(projection.status, RuntimeStatus.Stopped, 'a detached loop is no longer observed');

		projection.attach(next);
		next.step({ time: 1, progress: 0 });
		assert.strictEqual(projection.status, RuntimeStatus.Paused);
		projection.reset();
		assert.strictEqual(projection.status, RuntimeStatus.Stopped);
		next.step({ time: 2, progress: 0 });
		assert.strictEqual(projection.status, RuntimeStatus.Stopped);

		assert.deepStrictEqual(changes, [
			RuntimeStatus.Running, RuntimeStatus.Paused, // first step
			RuntimeStatus.Stopped, // newer loop attached
			RuntimeStatus.Paused, // newer loop detached
			RuntimeStatus.Stopped, // earlier loop detached
			RuntimeStatus.Running, RuntimeStatus.Paused, // newer loop stepped
			RuntimeStatus.Stopped, // reset
		]);
	});

	test('Runtime: a rejected frame leaves the loop Paused (waiting at the failed step)', () => {
		const projection = disposables.add(new RuntimeStatusProjection());
		const loop = new RuntimeLoop(createRuntimeState(), [{ binding: { uuid: 'broken' } } as never]);
		projection.attach(loop);
		assert.throws(() => loop.step({ time: 1, progress: 0 }));
		assert.strictEqual(loop.frames, 0);
		assert.strictEqual(projection.status, RuntimeStatus.Paused);
	});

	test('Build: Not Built -> Invalid while the validation is invalid -> Exported / Failed by the Action -> reset', () => {
		const projection = disposables.add(new BuildStatusProjection());
		const changes: BuildStatus[] = [];
		disposables.add(projection.onDidChange(status => changes.push(status)));
		assert.strictEqual(projection.status, BuildStatus.NotBuilt);
		projection.reportValidation(true);
		assert.strictEqual(projection.status, BuildStatus.NotBuilt, 'a valid validation without an Action is still Not Built');
		projection.reportValidation(false);
		assert.strictEqual(projection.status, BuildStatus.Invalid);
		projection.reportValidation(true);
		projection.reportExported();
		assert.strictEqual(projection.status, BuildStatus.Exported);
		projection.reportValidation(true);
		assert.strictEqual(projection.status, BuildStatus.Exported, 'the re-validation after an Export keeps the Action result');
		projection.reportFailed(new Error('Scaffold file already exists'));
		assert.deepStrictEqual([projection.status, projection.detail], [BuildStatus.Failed, 'Scaffold file already exists']);
		projection.reportValidation(false);
		assert.strictEqual(projection.status, BuildStatus.Invalid);
		projection.reset();
		assert.deepStrictEqual([projection.status, projection.detail], [BuildStatus.NotBuilt, undefined]);
		assert.deepStrictEqual(changes, [BuildStatus.Invalid, BuildStatus.NotBuilt, BuildStatus.Exported, BuildStatus.Failed, BuildStatus.Invalid, BuildStatus.NotBuilt]);
	});

	test('entries are status only: label text, aria label and tooltip, no command', () => {
		for (const status of [RuntimeStatus.Stopped, RuntimeStatus.Running, RuntimeStatus.Paused]) {
			const entry = toRuntimeStatusEntry(status);
			assert.ok(entry.text.endsWith(`Runtime: ${status}`), entry.text);
			assert.ok(entry.ariaLabel && entry.tooltip && entry.name);
			assert.ok(!Object.keys(entry).includes('command'));
		}
		for (const status of [BuildStatus.NotBuilt, BuildStatus.Invalid, BuildStatus.Exported, BuildStatus.Failed]) {
			const entry = toBuildStatusEntry(status);
			assert.ok(entry.text.endsWith(`Build: ${status}`), entry.text);
			assert.ok(entry.ariaLabel && entry.tooltip && entry.name);
			assert.ok(!Object.keys(entry).includes('command'));
		}
		assert.strictEqual(toBuildStatusEntry(BuildStatus.Failed, 'disk full').tooltip, 'disk full');
		assert.strictEqual(toBuildStatusEntry(BuildStatus.Invalid).kind, 'warning');
		assert.strictEqual(toBuildStatusEntry(BuildStatus.Failed).kind, 'error');
	});
});
