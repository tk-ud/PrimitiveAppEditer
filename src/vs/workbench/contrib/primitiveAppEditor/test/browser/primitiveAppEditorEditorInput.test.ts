/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Editor Area Tab title follows the Target's current name / label (workbench.views-tab-title)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (39. Views State Consistency)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { PrimitiveAppEditorInput } from '../../browser/primitiveAppEditorEditorInput.js';
import { DataEditorTarget } from '../../common/dataEditor.js';
import { createEnumRegistryEntry } from '../../common/enumRegistry.js';
import { editorTabOpenTitle, ISideBarContext, retitleEditorTabs } from '../../common/workbenchViews.js';

const ENUM_A = '00000000-0000-4000-8000-0000000000e2';
const ENUM_B = '00000000-0000-4000-8000-0000000000e3';

suite('Primitive App Editor - Editor Area Tab title', () => {

	const store = ensureNoDisposablesAreLeakedInTestSuite();

	test('two Enum tabs created with default names are retitled in turn; identity and reuse are unchanged', () => {
		const tabA = store.add(new PrimitiveAppEditorInput(DataEditorTarget.RegistryEditor, ENUM_A, 'enum_1'));
		const tabB = store.add(new PrimitiveAppEditorInput(DataEditorTarget.RegistryEditor, ENUM_B, 'enum_2'));
		const changes: string[] = [];
		store.add(tabA.onDidChangeLabel(() => changes.push(`a:${tabA.getName()}`)));
		store.add(tabB.onDidChangeLabel(() => changes.push(`b:${tabB.getName()}`)));
		const resourceA = tabA.resource.toString();

		assert.strictEqual(tabA.setLabel('rarity'), true);
		assert.strictEqual(tabB.getName(), 'enum_2');
		assert.strictEqual(tabB.setLabel('Element'), true);
		assert.strictEqual(tabA.setLabel('rarity'), false, 'unchanged title fires nothing');
		assert.strictEqual(tabA.setLabel(undefined), false, 'an unresolved Target keeps the current title');
		assert.deepStrictEqual(changes, ['a:rarity', 'b:Element']);
		assert.strictEqual(tabA.getName(), 'rarity');
		assert.strictEqual(tabB.getName(), 'Element');

		// Target Identity (UUID) and same-Target reuse do not depend on the title.
		assert.strictEqual(tabA.resource.toString(), resourceA);
		const reopenedA = store.add(new PrimitiveAppEditorInput(DataEditorTarget.RegistryEditor, ENUM_A, 'enum_1'));
		assert.strictEqual(tabA.matches(reopenedA), true);
		assert.strictEqual(tabA.matches(tabB), false);
		// The UUID is never shown in the title.
		assert.ok(!tabA.getName().includes(ENUM_A) && !(tabA.getDescription() ?? '').includes(ENUM_A));
	});

	function snapshot(enums: readonly { readonly uuid: string; readonly index: number; readonly name: string; readonly label?: string }[]): ISideBarContext {
		return {
			registry: { tables: [], enums: enums.map(entry => createEnumRegistryEntry({ ...entry, values: [] }, undefined, () => new Date('2026-12-07T00:00:00Z'))), relations: [], functions: [], renderers: [], rendererBindings: [] },
			functionBindings: [], assets: [], programs: [], rootName: 'game',
		};
	}

	test('the service retitle path (retitleEditorTabs / editorTabOpenTitle) retitles real tab inputs by Target UUID', () => {
		const tabA = store.add(new PrimitiveAppEditorInput(DataEditorTarget.RegistryEditor, ENUM_A, 'enum_1'));
		const tabB = store.add(new PrimitiveAppEditorInput(DataEditorTarget.RegistryEditor, ENUM_B, 'enum_2'));
		const changes: string[] = [];
		store.add(tabA.onDidChangeLabel(() => changes.push(`a:${tabA.getName()}`)));
		store.add(tabB.onDidChangeLabel(() => changes.push(`b:${tabB.getName()}`)));

		assert.deepStrictEqual(retitleEditorTabs(snapshot([{ uuid: ENUM_A, index: 0, name: 'rarity' }, { uuid: ENUM_B, index: 1, name: 'enum_2' }]), [tabA, tabB]), [tabA]);
		assert.deepStrictEqual(retitleEditorTabs(snapshot([{ uuid: ENUM_A, index: 0, name: 'rarity' }, { uuid: ENUM_B, index: 1, name: 'rarity', label: 'Element' }]), [tabA, tabB]), [tabB]);
		assert.deepStrictEqual(changes, ['a:rarity', 'b:Element']);

		// Reused tab on open: the existing input is retitled with the current name / label.
		const current = snapshot([{ uuid: ENUM_A, index: 0, name: 'rarity', label: 'Rarity' }]);
		assert.strictEqual(tabA.setLabel(editorTabOpenTitle(current, DataEditorTarget.RegistryEditor, ENUM_A, 'enum_1')), true);
		assert.strictEqual(tabA.getName(), 'Rarity');
		assert.strictEqual(tabA.resource.toString(), store.add(new PrimitiveAppEditorInput(DataEditorTarget.RegistryEditor, ENUM_A, undefined)).resource.toString());
	});
});
