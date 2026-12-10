/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Registry JSON Import entry points (editor.registry-json-import)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (9. Registry JSON Import)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { MenuId, MenuRegistry, isIMenuItem, IMenuItem } from '../../../../../platform/actions/common/actions.js';
import { ContextKeyExpression } from '../../../../../platform/contextkey/common/contextkey.js';
import { CommandsRegistry } from '../../../../../platform/commands/common/commands.js';
import { IMPORT_REGISTRY_JSON_COMMAND_ID, PrimitiveAppEditorProjectReadyContext } from '../../browser/primitiveAppEditorRegistryImport.js';

function item(menu: MenuId): IMenuItem {
	const found = MenuRegistry.getMenuItems(menu).filter(isIMenuItem).find(candidate => candidate.command.id === IMPORT_REGISTRY_JSON_COMMAND_ID);
	assert.ok(found, `${menu.id} has the Registry JSON Import entry`);
	return found;
}

function evaluate(expression: ContextKeyExpression | undefined, values: Record<string, unknown>): boolean {
	return !expression || expression.evaluate({ getValue: <T>(key: string) => values[key] as T });
}

suite('Primitive App Editor - Registry JSON Import entry points', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('Explorer Context Menu "Import into Registry" is shown for .json files only and disabled before Project Ready', () => {
		assert.ok(CommandsRegistry.getCommand(IMPORT_REGISTRY_JSON_COMMAND_ID));
		const explorer = item(MenuId.ExplorerContext);
		assert.strictEqual(explorer.command.title, 'Import into Registry');
		assert.strictEqual(evaluate(explorer.when, { resourceExtname: '.json', explorerResourceIsFolder: false }), true);
		assert.strictEqual(evaluate(explorer.when, { resourceExtname: '.txt', explorerResourceIsFolder: false }), false);
		assert.strictEqual(evaluate(explorer.when, { resourceExtname: '.json', explorerResourceIsFolder: true }), false);
		assert.strictEqual(evaluate(explorer.command.precondition, { [PrimitiveAppEditorProjectReadyContext.key]: false }), false);
		assert.strictEqual(evaluate(explorer.command.precondition, { [PrimitiveAppEditorProjectReadyContext.key]: true }), true);
	});

	test('Command Palette "Primitive App Editor: Import Registry JSON" needs a .json target and a Ready Project', () => {
		const palette = item(MenuId.CommandPalette);
		const title = palette.command.title;
		assert.strictEqual(typeof title === 'string' ? title : title.value, 'Import Registry JSON');
		const category = palette.command.category;
		assert.strictEqual(typeof category === 'string' ? category : category?.value, 'Primitive App Editor');
		assert.strictEqual(evaluate(palette.when, { resourceExtname: '.json' }), true);
		assert.strictEqual(evaluate(palette.when, { resourceExtname: undefined }), false);
		assert.strictEqual(evaluate(palette.command.precondition, { [PrimitiveAppEditorProjectReadyContext.key]: false }), false);
		assert.strictEqual(evaluate(palette.command.precondition, { [PrimitiveAppEditorProjectReadyContext.key]: true }), true);
	});
});
