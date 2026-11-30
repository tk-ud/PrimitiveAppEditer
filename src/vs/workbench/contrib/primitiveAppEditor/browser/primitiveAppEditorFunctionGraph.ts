/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Function Graph edge authoring surface (editor.function-graph-edges)
 *  Specification SSOT: docs/primitive-app-editor/Function Graph.md (6. Node, 8. Edge, 9. Graph Mutation),
 *  Editor UI.md (11. Function Graph Edge Authoring), App Editer.md (39. Function Graph Tab)
 *  Boundary: Function Graph.md (4, 10, 13, 14), App Editer.md (20, 39), Editor UI.md (11, 19. UI Marker Regulation)
 *--------------------------------------------------------------------------------------------*/

import { $, append, clearNode } from '../../../../base/browser/dom.js';
import { localize } from '../../../../nls.js';
import { DataEditorSelection } from '../common/dataEditor.js';
import { FunctionBindingSource } from '../common/functionBinding.js';
import { FunctionGraphModel, IFunctionGraph, IFunctionGraphNode, IFunctionGraphPort } from '../common/functionGraph.js';
import { appendGraphDiagnostics } from './primitiveAppEditorMarkers.js';

/**
 * UI Markers of the Function Graph Surface (Editor UI 19). `data-pae-item` carries the UUID it reflects (read only):
 * a Node / Node detail its `function_binding.uuid`, an Edge / Edge Delete its `function_dependency.uuid`, a candidate
 * and its Connect its target `function_binding.uuid` (the input name is the item text). UUIDs are never displayed.
 */
export const FUNCTION_GRAPH_MARKERS = Object.freeze({
	nodes: 'editor.graph.nodes',
	node: 'editor.graph.node',
	nodeDetail: 'editor.graph.node.detail',
	edges: 'editor.graph.edges',
	edge: 'editor.graph.edge',
	edgeDelete: 'editor.graph.edge.delete',
	candidate: 'editor.graph.candidate',
	connect: 'editor.graph.connect',
	executable: 'editor.graph.executable',
});

/** Workbench callbacks of a rendered Function Graph. */
export interface IFunctionGraphHost {
	/** The Shared Selection Context: Node / Edge selection updates the single Registry Driven Inspector. */
	readonly selection: DataEditorSelection;
	/** A Dependency Mutation was saved: other surfaces re-read the DB Definition. */
	changed(): void;
	/** A rejected Mutation (diagnostic text). */
	report(message: string): void;
}

function iconButton(parent: HTMLElement, icon: string, label: string, marker: string, item: string, destructive = false): HTMLButtonElement {
	return append(parent, $(`button.pae-icon-button.codicon.codicon-${icon}${destructive ? '.pae-destructive' : ''}`, {
		type: 'button', title: label, 'aria-label': label, 'data-pae-marker': marker, 'data-pae-item': item,
	})) as HTMLButtonElement;
}

function nodeLabel(graph: IFunctionGraph, uuid: string): string {
	return graph.nodes.find(node => node.uuid === uuid)?.label ?? localize('primitiveAppEditor.graph.missingBinding', "Missing binding");
}

/** Port text: `name: kind ← source`; a `function_output` source names its producer Node and whether the Dependency is saved. */
function portText(graph: IFunctionGraph, port: IFunctionGraphPort): string {
	const head = port.kind === undefined ? port.name : `${port.name}: ${port.kind}`;
	if (port.source === undefined) {
		return localize('primitiveAppEditor.graph.portUnbound', "{0} ← not bound", head);
	}
	if (port.source === FunctionBindingSource.FunctionOutput && port.producer !== undefined) {
		return port.edge !== undefined
			? localize('primitiveAppEditor.graph.portConnected', "{0} ← output of {1}", head, nodeLabel(graph, port.producer))
			: localize('primitiveAppEditor.graph.portPending', "{0} ← output of {1} (unsaved Dependency)", head, nodeLabel(graph, port.producer));
	}
	return `${head} ← ${port.source}`;
}

/** Node detail (Function Graph 6): Input / Parameter / Output / Binding State, read only. Detail editing stays in the Inspector / Component. */
function appendNodeDetail(parent: HTMLElement, graph: IFunctionGraph, node: IFunctionGraphNode): void {
	const detail = append(parent, $('dl.pae-graph-node-detail', { 'data-pae-marker': FUNCTION_GRAPH_MARKERS.nodeDetail, 'data-pae-item': node.uuid }));
	const row = (key: string, values: readonly string[]) => {
		append(detail, $('dt', undefined, key));
		append(detail, $('dd', undefined, values.length > 0 ? values.join(', ') : localize('primitiveAppEditor.graph.none', "none")));
	};
	row(localize('primitiveAppEditor.graph.inputs', "Input"), node.inputs.map(port => portText(graph, port)));
	row(localize('primitiveAppEditor.graph.parameters', "Parameter"), node.parameters.map(port => portText(graph, port)));
	row(localize('primitiveAppEditor.graph.output', "Output"), node.output.kind === undefined ? [] : [node.output.kind]);
	const state = [node.state.execution, ...(node.state.target ? [`→ ${node.state.target}`] : []), node.state.merge];
	if (node.missingDefinition) {
		state.push(localize('primitiveAppEditor.graph.missingDefinition', "Function Definition missing"));
	}
	row(localize('primitiveAppEditor.graph.bindingState', "Binding State"), [state.join(' · ')]);
}

/**
 * Renders the Function Graph (Function Graph 6 / 8 / 9): Nodes (= `function_binding`) with their detail, persisted
 * Edges (= `function_dependency`) with Delete, unsaved Dependencies as connection candidates with Connect, the
 * executable state and the editing-state diagnostics. Connect = INSERT `function_dependency`, Edge Delete = DELETE
 * `function_dependency`; each is followed by a reload from the DB so the drawn state never diverges from it. An
 * unsaved Dependency is never drawn as a valid Edge, and the executable state is the Load / Build Validate result.
 */
export function appendFunctionGraph(parent: HTMLElement, model: FunctionGraphModel, host: IFunctionGraphHost): void {
	const root = append(parent, $('.pae-function-graph'));
	const render = () => {
		clearNode(root);
		renderGraph(root, model.graph);
	};

	const renderGraph = (container: HTMLElement, graph: IFunctionGraph) => {
		append(container, $('h2', undefined, localize('primitiveAppEditor.functionGraph', "Function Graph")));

		const pendingCount = graph.pendingEdges.length;
		append(container, $('p.pae-description', { 'data-pae-marker': FUNCTION_GRAPH_MARKERS.executable, 'data-pae-state': String(graph.executable) }, graph.executable
			? localize('primitiveAppEditor.graph.executable', "Executable")
			: pendingCount > 0
				? localize('primitiveAppEditor.graph.notExecutablePending', "Not executable: {0} unsaved Dependency(s) (Load / Build rejects)", pendingCount)
				: localize('primitiveAppEditor.graph.notExecutable', "Not executable (Load / Build rejects)")));

		const nodes = append(container, $('ul', { role: 'list', 'data-pae-marker': FUNCTION_GRAPH_MARKERS.nodes }));
		for (const node of graph.nodes) {
			const item = append(nodes, $('li', { tabIndex: 0, 'data-pae-marker': FUNCTION_GRAPH_MARKERS.node, 'data-pae-item': node.uuid }));
			append(item, $('span.pae-label', undefined, node.label));
			appendNodeDetail(item, graph, node);
			item.addEventListener('click', () => model.selectNode(node.uuid, host.selection));
		}

		const run = async (button: HTMLButtonElement, work: () => Promise<unknown>) => {
			if (button.disabled) {
				return;
			}
			button.disabled = true;
			try {
				await work();
			} catch (error) {
				button.disabled = false;
				const message = error instanceof Error ? error.message : String(error);
				appendGraphDiagnostics(diagnostics, [message]);
				host.report(message);
				return;
			}
			render();
			host.changed();
		};

		if (graph.edges.length > 0) {
			append(container, $('h3', undefined, localize('primitiveAppEditor.dependencies', "Dependencies")));
			const edges = append(container, $('ul', { role: 'list', 'data-pae-marker': FUNCTION_GRAPH_MARKERS.edges }));
			for (const edge of graph.edges) {
				const item = append(edges, $('li', { tabIndex: 0, 'data-pae-marker': FUNCTION_GRAPH_MARKERS.edge, 'data-pae-item': edge.uuid }));
				append(item, $('span.pae-label', undefined, edge.label));
				item.classList.toggle('pae-selected', model.selectedEdgeUuid === edge.uuid);
				item.addEventListener('click', () => {
					model.selectEdge(edge.uuid, host.selection);
					for (const other of edges.children) {
						other.classList.toggle('pae-selected', other === item);
					}
				});
				const remove = iconButton(item, 'trash', localize('primitiveAppEditor.graph.deleteEdge', "Delete Dependency {0}", edge.label), FUNCTION_GRAPH_MARKERS.edgeDelete, edge.uuid, true);
				remove.addEventListener('click', event => {
					event.stopPropagation();
					void run(remove, () => model.removeEdge(edge.uuid));
				});
			}
		}

		if (pendingCount > 0) {
			append(container, $('h3', undefined, localize('primitiveAppEditor.graph.candidates', "Unsaved Dependencies")));
			const candidates = append(container, $('ul.pae-graph-candidates', { role: 'list' }));
			for (const pending of graph.pendingEdges) {
				const text = `${nodeLabel(graph, pending.source)} → ${nodeLabel(graph, pending.target)}.${pending.input}`;
				const item = append(candidates, $('li.pae-graph-candidate', { 'data-pae-marker': FUNCTION_GRAPH_MARKERS.candidate, 'data-pae-item': pending.target }));
				append(item, $('span.pae-label', undefined, text));
				const connect = iconButton(item, 'plug', localize('primitiveAppEditor.graph.connect', "Connect {0}", text), FUNCTION_GRAPH_MARKERS.connect, pending.target);
				connect.addEventListener('click', () => void run(connect, () => model.addEdge(pending.source, pending.target, pending.input)));
			}
		}

		const diagnostics = append(container, $('div.pae-graph-diagnostics'));
		appendGraphDiagnostics(diagnostics, graph.diagnostics);
	};

	render();
}
