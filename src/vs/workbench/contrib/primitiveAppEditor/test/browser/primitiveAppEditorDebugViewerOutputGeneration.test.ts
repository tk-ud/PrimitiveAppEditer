/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Debug Viewer Runtime Output ownership by render generation (editor.debug-viewer-output-generation)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (39. Debug Viewer Runtime Output Ownership, Views State Consistency)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { DebugViewerDatabase, IDebugViewerLoad, renderDebugViewer } from '../../browser/primitiveAppEditorSurfaces.js';
import { DataEditorSelection } from '../../common/dataEditor.js';
import { DEBUG_VIEWER_MARKERS, DebugViewerOutputOwnership } from '../../common/debugViewer.js';
import { IDynamicResolveContext } from '../../common/dynamicResolve.js';
import { EnumRegistryIndex } from '../../common/enumRegistry.js';
import { IPrimitiveAppEditorService } from '../../common/primitiveAppEditorService.js';
import { RuntimeLoop } from '../../common/runtimeLoop.js';
import { RuntimeOutputProducer } from '../../common/runtimeOutput.js';
import { createRuntimeState } from '../../common/runtimeState.js';
import { BottomPanelView } from '../../common/workbenchViews.js';

interface IDeferred<T> { readonly promise: Promise<T>; resolve(value: T): void }

function deferred<T>(): IDeferred<T> {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>(r => { resolve = r; });
	return { promise, resolve };
}

async function settle(): Promise<void> {
	for (let i = 0; i < 10; i++) {
		await Promise.resolve();
	}
}

const context: IDynamicResolveContext = {
	tables: [], enums: new EnumRegistryIndex([]), enumEntries: [], relations: [], functions: [], renderers: [], assets: [], functionBindings: [], rendererBindings: [],
};

suite('PrimitiveAppEditor Debug Viewer Runtime Output Generation', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	/** A fake App Editor: a real RuntimeOutputProducer per connect, writing to a recorded Bottom Panel sink. */
	function setup() {
		const lines: [BottomPanelView, string][] = [];
		const sink = { append: (view: BottomPanelView, text: string) => { lines.push([view, text]); } };
		const connected = new Set<RuntimeOutputProducer>();
		const session = { database: {} as DebugViewerDatabase as DebugViewerDatabase | undefined };
		const appEditor = {
			session,
			views: { selection: new DataEditorSelection() },
			output: sink,
			connectRuntimeOutput: (loop: RuntimeLoop) => {
				const producer: RuntimeOutputProducer = new RuntimeOutputProducer(loop, [], sink, () => connected.delete(producer));
				connected.add(producer);
				return producer;
			},
		} as unknown as IPrimitiveAppEditorService;
		const ownership = new DebugViewerOutputOwnership<RuntimeOutputProducer>();
		const loads: { readonly loop: RuntimeLoop; readonly result: IDeferred<IDebugViewerLoad> }[] = [];
		const load = () => {
			const state = createRuntimeState();
			const loop = new RuntimeLoop(state, []);
			const result = deferred<IDebugViewerLoad>();
			loads.push({ loop, result });
			return result.promise;
		};
		const finish = (index: number) => {
			const { loop, result } = loads[index];
			result.resolve({ state: loop.state, loop, rendering: undefined, diagnostics: [] });
		};
		const render = () => {
			const parent = document.createElement('div');
			const adopted = renderDebugViewer(parent, appEditor, () => Promise.resolve(context), ownership, load);
			return { parent, adopted };
		};
		const mounted = (parent: HTMLElement) => parent.querySelector(`[data-pae-marker="${DEBUG_VIEWER_MARKERS.canvas}"]`) !== null;
		return { lines, connected, session, ownership, loads, finish, render, mounted };
	}

	test('concurrent re-render: the earlier render (Load finishing last) connects nothing; only the latest producer is connected', async () => {
		const t = setup();
		const first = t.render();
		const second = t.render();
		await settle();
		assert.strictEqual(t.loads.length, 2);
		t.finish(1);
		assert.strictEqual(await second.adopted, true);
		t.finish(0);
		assert.strictEqual(await first.adopted, false, 'a superseded render is not adopted');
		assert.strictEqual(t.mounted(first.parent), false, 'the superseded Surface is not mounted');
		assert.strictEqual(t.mounted(second.parent), true);
		assert.strictEqual(t.connected.size, 1);
		assert.strictEqual([...t.connected][0], t.ownership.output);
		t.loads[0].loop.step({ time: 1, progress: 0 });
		assert.deepStrictEqual(t.lines, [], 'the discarded Runtime Loop never writes to the Bottom Panel');
		t.loads[1].loop.step({ time: 1, progress: 0 });
		assert.ok(t.lines.length > 0, 'the latest Runtime Loop writes to the Bottom Panel');
		t.ownership.release();
		assert.strictEqual(t.connected.size, 0);
	});

	test('re-render after adoption disposes the earlier generation producer at render start', async () => {
		const t = setup();
		const first = t.render();
		await settle();
		t.finish(0);
		assert.strictEqual(await first.adopted, true);
		const earlier = t.ownership.output!;
		assert.strictEqual(earlier.connected, true);
		const second = t.render();
		assert.strictEqual(earlier.connected, false, 'the earlier producer is disposed when the new render starts');
		assert.strictEqual(t.connected.size, 0);
		await settle();
		t.finish(1);
		assert.strictEqual(await second.adopted, true);
		assert.strictEqual(t.connected.size, 1);
		t.loads[0].loop.step({ time: 1, progress: 0 });
		assert.deepStrictEqual(t.lines, []);
		t.ownership.release();
	});

	test('Project switch during Load: no producer is connected and the Surface is not adopted', async () => {
		const t = setup();
		const rendered = t.render();
		await settle();
		t.session.database = {} as DebugViewerDatabase; // another Project's project.sqlite
		t.finish(0);
		assert.strictEqual(await rendered.adopted, false);
		assert.strictEqual(t.mounted(rendered.parent), false);
		assert.strictEqual(t.connected.size, 0);
		assert.strictEqual(t.ownership.output, undefined);
		t.loads[0].loop.step({ time: 1, progress: 0 });
		assert.deepStrictEqual(t.lines, []);
	});

	test('Project Close during Load: no producer is connected and the Surface is not adopted', async () => {
		const t = setup();
		const rendered = t.render();
		await settle();
		t.session.database = undefined;
		t.finish(0);
		assert.strictEqual(await rendered.adopted, false);
		assert.strictEqual(t.mounted(rendered.parent), false);
		assert.strictEqual(t.connected.size, 0);
	});

	test('ownership: begin advances the generation; adopt checks generation and Project synchronously and keeps at most one producer', () => {
		const ownership = new DebugViewerOutputOwnership();
		const disposed: string[] = [];
		const producer = (name: string) => ({ dispose: () => { disposed.push(name); } });
		const g1 = ownership.begin();
		const g2 = ownership.begin();
		assert.deepStrictEqual(ownership.adopt(g1, () => true, () => producer('a')), { adopted: false });
		assert.deepStrictEqual(ownership.adopt(g2, () => false, () => producer('b')), { adopted: false });
		const adopted = ownership.adopt(g2, () => true, () => producer('c'));
		assert.strictEqual(adopted.adopted, true);
		assert.deepStrictEqual(disposed, [], 'a rejected adoption never calls connect');
		assert.deepStrictEqual(ownership.adopt(g2, () => true, undefined), { adopted: true, output: undefined });
		assert.deepStrictEqual(disposed, ['c'], 'a re-adoption releases the previously owned producer');
		ownership.adopt(g2, () => true, () => producer('d'));
		ownership.begin();
		assert.deepStrictEqual(disposed, ['c', 'd']);
		assert.strictEqual(ownership.output, undefined);
	});
});
