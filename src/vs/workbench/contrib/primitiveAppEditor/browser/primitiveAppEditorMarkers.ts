/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - UI Marker completion on existing Surfaces (workbench.ui-marker-completion)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (4. Empty Selection, 19. UI Marker Regulation)
 *  docs/primitive-app-editor/Function Graph.md (8. Edge)
 *--------------------------------------------------------------------------------------------*/

import { $, append, clearNode } from '../../../../base/browser/dom.js';

/** Function Graph editing-state Validate diagnostics (cycle / dangling Edge): kind-fixed Marker per entry. */
export const GRAPH_DIAGNOSTIC_MARKER = 'editor.graph.diagnostic';

/** Inspector empty / neutral state (No Selection -> No Mutation Target). */
export const INSPECTOR_EMPTY_MARKER = 'inspector.empty';

/**
 * Appends the Function Graph diagnostics. The Marker only identifies the displayed entry for GUI verification;
 * the Graph's drawn state is not a Runtime Authority and executability stays decided by Load / Build Validate.
 */
export function appendGraphDiagnostics(parent: HTMLElement, diagnostics: readonly string[]): void {
	for (const diagnostic of diagnostics) {
		append(parent, $('.pae-error', { 'data-pae-marker': GRAPH_DIAGNOSTIC_MARKER }, diagnostic));
	}
}

/**
 * Replaces the Inspector contents with a message. A non-error message is the empty / neutral state and carries
 * `inspector.empty`; an error message is not the empty state and carries no Marker. Layout / text are unchanged.
 */
export function appendInspectorMessage(container: HTMLElement, text: string, error = false): void {
	clearNode(container);
	append(container, error ? $('.pae-empty.pae-error', undefined, text) : $('.pae-empty', { 'data-pae-marker': INSPECTOR_EMPTY_MARKER }, text));
}
