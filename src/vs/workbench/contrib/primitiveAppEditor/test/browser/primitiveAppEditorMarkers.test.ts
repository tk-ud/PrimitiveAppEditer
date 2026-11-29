/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - UI Marker completion on existing Surfaces (workbench.ui-marker-completion)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (4. Empty Selection, 19. UI Marker Regulation)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { appendGraphDiagnostics, appendInspectorMessage, GRAPH_DIAGNOSTIC_MARKER, INSPECTOR_EMPTY_MARKER } from '../../browser/primitiveAppEditorMarkers.js';

suite('PrimitiveAppEditor UI Marker completion', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('each Function Graph diagnostic carries the kind-fixed editor.graph.diagnostic Marker and its text unchanged', () => {
		const parent = document.createElement('div');
		appendGraphDiagnostics(parent, ['cycle: a -> b -> a', 'dangling edge']);
		const entries = [...parent.querySelectorAll(`[data-pae-marker="${GRAPH_DIAGNOSTIC_MARKER}"]`)];
		assert.deepStrictEqual(entries.map(entry => entry.textContent), ['cycle: a -> b -> a', 'dangling edge']);
		assert.ok(entries.every(entry => entry.classList.contains('pae-error') && !entry.hasAttribute('data-pae-item')));
	});

	test('no diagnostics render no diagnostic Marker', () => {
		const parent = document.createElement('div');
		appendGraphDiagnostics(parent, []);
		assert.strictEqual(parent.querySelectorAll(`[data-pae-marker="${GRAPH_DIAGNOSTIC_MARKER}"]`).length, 0);
	});

	test('the Inspector empty / neutral message replaces stale contents and carries inspector.empty', () => {
		const container = document.createElement('div');
		const stale = container.appendChild(document.createElement('h3'));
		stale.setAttribute('data-pae-marker', 'inspector.header');
		appendInspectorMessage(container, 'Select an item to inspect it.');
		assert.strictEqual(container.querySelector('[data-pae-marker="inspector.header"]'), null, 'no stale header remains');
		const empty = container.querySelectorAll(`[data-pae-marker="${INSPECTOR_EMPTY_MARKER}"]`);
		assert.strictEqual(empty.length, 1);
		assert.strictEqual(empty[0].textContent, 'Select an item to inspect it.');
		assert.ok(empty[0].classList.contains('pae-empty') && !empty[0].classList.contains('pae-error'));
	});

	test('an Inspector error message is not the empty state', () => {
		const container = document.createElement('div');
		appendInspectorMessage(container, 'resolve failed', true);
		assert.strictEqual(container.querySelector(`[data-pae-marker="${INSPECTOR_EMPTY_MARKER}"]`), null);
		assert.strictEqual(container.querySelector('.pae-error')?.textContent, 'resolve failed');
	});
});
