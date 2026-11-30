/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Function Graph edge authoring surface (editor.function-graph-edges)
 *  Specification SSOT: docs/primitive-app-editor/Function Graph.md (6, 8, 9), Editor UI.md (11, 19), App Editer.md (39)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { appendFunctionGraph, FUNCTION_GRAPH_MARKERS } from '../../browser/primitiveAppEditorFunctionGraph.js';
import { GRAPH_DIAGNOSTIC_MARKER } from '../../browser/primitiveAppEditorMarkers.js';
import { DataEditorSelection } from '../../common/dataEditor.js';
import { createFunctionBindingEntry, IFunctionBindingEntry, IFunctionBindingEntryInput } from '../../common/functionBinding.js';
import { buildFunctionExecutionPlan, createFunctionDependencyEntry, IFunctionDependencyEntry, IFunctionDependencyEntryInput } from '../../common/functionDependency.js';
import { FunctionGraphModel } from '../../common/functionGraph.js';
import { createFunctionRegistryEntry } from '../../common/functionRegistry.js';
import { IResolverOperationRequest, ResolverOperation } from '../../common/resolver.js';

const FN = '00000000-0000-4000-8000-0000000000f1';
const B1 = '00000000-0000-4000-8000-0000000000b1';
const B2 = '00000000-0000-4000-8000-0000000000b2';
const B3 = '00000000-0000-4000-8000-0000000000b3';
const D1 = '00000000-0000-4000-8000-0000000000d1';
const TABLE = '00000000-0000-4000-8000-0000000000a1';
const ROW = '00000000-0000-4000-8000-0000000000a2';
const COLUMN = '00000000-0000-4000-8000-0000000000a3';
const NEW_EDGE = '00000000-0000-4000-8000-0000000000d9';
const now = () => new Date('2026-11-30T00:00:00Z');

const fn = createFunctionRegistryEntry({
	uuid: FN, index: 0, name: 'linear', label: 'Linear', executor: 'math.linear',
	input: [{ name: 'x', kind: 'double' }], constructor: [], parameters: [{ name: 'a', kind: 'double' }], output: { kind: 'double' },
}, undefined, now);

function binding(uuid: string, index: number, x: IFunctionBindingEntryInput['inputs'][string]): IFunctionBindingEntry {
	return createFunctionBindingEntry({
		uuid, index, function: { uuid: FN }, constructor: {}, execution: { kind: 'tick' },
		inputs: { x }, parameters: { a: { source: 'constant', value: 1 } }, target: { address: { table_uuid: TABLE, row_uuid: ROW, column_uuid: COLUMN }, merge: { kind: 'overwrite' } },
	} as IFunctionBindingEntryInput, undefined, now);
}

const out = (uuid: string) => ({ source: 'function_output', function_binding_uuid: uuid }) as IFunctionBindingEntryInput['inputs'][string];

suite('PrimitiveAppEditor Function Graph edge authoring surface', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const settle = async () => { for (let i = 0; i < 10; i++) { await new Promise(resolve => setTimeout(resolve, 0)); } };

	/** seeded-project-pending-dependency shape: B1 (time), B2 <- B1 (saved D1), B3 <- B1 (unsaved). */
	async function render(bindings: readonly IFunctionBindingEntry[] = [binding(B1, 0, { source: 'time' }), binding(B2, 1, out(B1)), binding(B3, 2, out(B1))]) {
		let dependencies: IFunctionDependencyEntry[] = [createFunctionDependencyEntry({ uuid: D1, source_binding: { uuid: B1 }, target_binding: { uuid: B2 }, target_input: { name: 'x' } }, undefined, now)];
		const requests: IResolverOperationRequest[] = [];
		const result = (operation: ResolverOperation, kind: string, value: unknown) => ({ operation, kind, result: value });
		// Mirrors FunctionDependencyService: Validate (incl. cycle) before anything is written.
		const model = new FunctionGraphModel({
			select: async request => request.target.kind === 'function_binding'
				? result(ResolverOperation.Select, 'function_binding', bindings.map(entry => ({ binding: entry })))
				: result(ResolverOperation.Select, 'function_dependency', dependencies),
			insert: async request => {
				requests.push(request);
				const entry = createFunctionDependencyEntry({ ...(request.payload as unknown as IFunctionDependencyEntryInput), uuid: request.target.uuid ?? NEW_EDGE }, undefined, now);
				buildFunctionExecutionPlan(bindings, [...dependencies, entry], { allowUndeclared: true });
				dependencies = [...dependencies, entry];
				return result(ResolverOperation.Insert, 'function_dependency', { uuid: entry.uuid });
			},
			delete: async request => {
				requests.push(request);
				dependencies = dependencies.filter(entry => entry.uuid !== request.target.uuid);
				return result(ResolverOperation.Delete, 'function_dependency', 1);
			},
		}, () => ({ functions: [fn], tables: [] }));
		await model.load();
		const selection = new DataEditorSelection();
		const container = document.createElement('div');
		const changes: number[] = [];
		const reports: string[] = [];
		appendFunctionGraph(container, model, { selection, changed: () => changes.push(1), report: message => reports.push(message) });
		const all = (marker: string) => [...container.querySelectorAll<HTMLElement>(`[data-pae-marker="${marker}"]`)];
		const executable = () => all(FUNCTION_GRAPH_MARKERS.executable).map(element => element.getAttribute('data-pae-state'));
		const items = (marker: string) => all(marker).map(element => [element.getAttribute('data-pae-item'), element.querySelector('.pae-label')?.textContent ?? element.textContent]);
		return { container, selection, changes, reports, requests, all, executable, items, dependencies: () => dependencies };
	}

	test('unsaved Dependency is a candidate (not an Edge), the Graph is not executable and Nodes show Input / Parameter / Output / Binding State', async () => {
		const graph = await render();
		assert.deepStrictEqual(graph.executable(), ['false']);
		assert.deepStrictEqual(graph.items(FUNCTION_GRAPH_MARKERS.edge), [[D1, 'Linear → Linear.x']]);
		assert.deepStrictEqual(graph.items(FUNCTION_GRAPH_MARKERS.candidate), [[B3, 'Linear → Linear.x']]);
		assert.deepStrictEqual(graph.all(FUNCTION_GRAPH_MARKERS.connect).map(button => button.getAttribute('data-pae-item')), [B3]);
		assert.deepStrictEqual(graph.all(FUNCTION_GRAPH_MARKERS.edgeDelete).map(button => button.getAttribute('data-pae-item')), [D1]);
		assert.strictEqual(graph.all(GRAPH_DIAGNOSTIC_MARKER).length, 0);

		// Node detail: one per Node, keyed by the binding UUID, read only, no UUID in the displayed text
		assert.deepStrictEqual(graph.all(FUNCTION_GRAPH_MARKERS.nodeDetail).map(detail => detail.getAttribute('data-pae-item')), [B1, B2, B3]);
		const detail = (uuid: string) => {
			const element = graph.all(FUNCTION_GRAPH_MARKERS.nodeDetail).find(candidate => candidate.getAttribute('data-pae-item') === uuid)!;
			return [...element.querySelectorAll('dt')].map((dt, i) => [dt.textContent, element.querySelectorAll('dd')[i].textContent]);
		};
		assert.deepStrictEqual(detail(B1), [['Input', 'x: double ← time'], ['Parameter', 'a: double ← constant'], ['Output', 'double'], ['Binding State', 'tick · overwrite']]);
		assert.deepStrictEqual(detail(B2)[0], ['Input', 'x: double ← output of Linear']);
		assert.deepStrictEqual(detail(B3)[0], ['Input', 'x: double ← output of Linear (unsaved Dependency)']);
		assert.strictEqual(graph.container.querySelectorAll('input, select, textarea').length, 0);
		for (const uuid of [B1, B2, B3, D1, FN, TABLE, ROW, COLUMN]) {
			assert.ok(!graph.container.textContent!.includes(uuid));
		}
		// Icon-only Controls keep Tooltip / Accessible Label
		for (const button of [...graph.all(FUNCTION_GRAPH_MARKERS.connect), ...graph.all(FUNCTION_GRAPH_MARKERS.edgeDelete)]) {
			assert.ok(button.title && button.title === button.getAttribute('aria-label'), button.outerHTML);
			assert.strictEqual(button.textContent, '');
		}

		// Node click -> Shared Selection Context (the single Inspector); Edge click -> its consuming binding
		graph.all(FUNCTION_GRAPH_MARKERS.node)[2].click();
		assert.deepStrictEqual(graph.selection.selection, { uuid: B3 });
		graph.all(FUNCTION_GRAPH_MARKERS.edge)[0].click();
		assert.deepStrictEqual(graph.selection.selection, { uuid: B2 });
	});

	test('Connect = INSERT function_dependency -> Edge +1 and executable; Edge Delete = DELETE -> back to candidate, not executable', async () => {
		const graph = await render();
		graph.all(FUNCTION_GRAPH_MARKERS.connect)[0].click();
		await settle();
		assert.deepStrictEqual(graph.requests.map(request => [request.target.kind, (request.payload as object)]), [
			['function_dependency', { source_binding: { uuid: B1 }, target_binding: { uuid: B3 }, target_input: { name: 'x' } }],
		]);
		assert.deepStrictEqual(graph.items(FUNCTION_GRAPH_MARKERS.edge).map(([uuid]) => uuid), [D1, NEW_EDGE]);
		assert.deepStrictEqual(graph.all(FUNCTION_GRAPH_MARKERS.candidate), []);
		assert.deepStrictEqual(graph.executable(), ['true']);
		assert.strictEqual(graph.changes.length, 1);

		graph.all(FUNCTION_GRAPH_MARKERS.edgeDelete).find(button => button.getAttribute('data-pae-item') === NEW_EDGE)!.click();
		await settle();
		assert.deepStrictEqual(graph.requests[1].target, { kind: 'function_dependency', uuid: NEW_EDGE });
		assert.deepStrictEqual(graph.items(FUNCTION_GRAPH_MARKERS.edge).map(([uuid]) => uuid), [D1]);
		assert.deepStrictEqual(graph.items(FUNCTION_GRAPH_MARKERS.candidate), [[B3, 'Linear → Linear.x']]);
		assert.deepStrictEqual(graph.executable(), ['false']);
		assert.strictEqual(graph.changes.length, 2);
		// Edge Delete does not select the Edge
		assert.strictEqual(graph.selection.selection, undefined);
	});

	test('a connection that closes a cycle is rejected before writing and shown as editor.graph.diagnostic', async () => {
		// B1.x declared function_output of B2 while B1 -> B2 is saved: the candidate B2 -> B1 closes a cycle.
		const graph = await render([binding(B1, 0, out(B2)), binding(B2, 1, out(B1))]);
		assert.deepStrictEqual(graph.items(FUNCTION_GRAPH_MARKERS.candidate), [[B1, 'Linear → Linear.x']]);
		graph.all(FUNCTION_GRAPH_MARKERS.connect)[0].click();
		await settle();
		const diagnostics = graph.all(GRAPH_DIAGNOSTIC_MARKER).map(element => element.textContent ?? '');
		assert.strictEqual(diagnostics.length, 1);
		assert.match(diagnostics[0], /cycle detected/);
		assert.deepStrictEqual(graph.reports, diagnostics);
		assert.deepStrictEqual(graph.dependencies().map(entry => entry.uuid), [D1]);
		assert.deepStrictEqual(graph.items(FUNCTION_GRAPH_MARKERS.edge).map(([uuid]) => uuid), [D1]);
		assert.deepStrictEqual(graph.executable(), ['false']);
		assert.strictEqual(graph.changes.length, 0);
		assert.strictEqual((graph.all(FUNCTION_GRAPH_MARKERS.connect)[0] as HTMLButtonElement).disabled, false);
	});
});
