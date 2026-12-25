/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - display names of the objects a diagnostic names by UUID (editor.diagnostic-target-display)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (14. Diagnostic Target Display)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { AssetKind, createAsset } from '../../common/assetRegistry.js';
import { IBuildAuthoringData } from '../../common/buildValidation.js';
import { buildDiagnosticTargets, describeDiagnosticTargets, IDiagnosticTargetSource, previewDiagnosticTargets } from '../../common/diagnosticTargets.js';
import { EnumRegistryIndex } from '../../common/enumRegistry.js';
import { IFunctionBindingEntry } from '../../common/functionBinding.js';
import { createFunctionPrimitiveExecutorCatalog } from '../../common/functionPrimitive.js';
import { IRendererBindingEntry } from '../../common/rendererRegistry.js';
import { createRuntimeState, setRuntimeEntity } from '../../common/runtimeState.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { createTableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';

const id = (prefix: string) => `${prefix}-0000-4000-8000-000000000000`;
const ENEMY = id('a1000000');
const ITEM = id('a2000000');
const NAME = id('c1000000');
const HP = id('c2000000');
const COUNT = id('c3000000');
const GOBLIN = id('b1000000');
const UNNAMED = id('b2000000');
const POTION = id('b3000000');
const ENUM = id('e1000000');
const RELATION = id('e2000000');
const FN = id('f1000000');
const FN_SAME = id('f2000000');
const RENDERER = id('d1000000');
const ASSET = id('d2000000');
const BINDING = id('91000000');
const BINDING_SAME = id('92000000');
const RENDERER_BINDING = id('93000000');
const UNKNOWN = id('99000000');

const now = () => new Date('2026-12-25T00:00:00Z');
const column = (uuid: string, index: number, name: string, kind: TableColumnKind, label?: string) => ({ uuid, index, name, ...(label ? { label } : {}), kind, not_null: false, writable: true, searchable: true });

const tables = [
	createTableRegistryEntry({ uuid: ENEMY, index: 0, schema: LogicalNamespace.Items, name: 'enemy', label: 'Enemy', columns: [column(NAME, 0, 'name', TableColumnKind.Text, 'Name'), column(HP, 1, 'hp', TableColumnKind.Double, 'HP')] }, undefined, now),
	createTableRegistryEntry({ uuid: ITEM, index: 1, schema: LogicalNamespace.Items, name: 'item', columns: [column(COUNT, 0, 'count', TableColumnKind.Int)] }, undefined, now),
];
const identity = <T>(uuid: string, name: string, label?: string) => ({ uuid, name, ...(label ? { label } : {}) }) as unknown as T;
const enums = [identity<IBuildAuthoringData['enums'][number]>(ENUM, 'rank', 'Rank')];
const relations = [identity<IBuildAuthoringData['relations'][number]>(RELATION, 'enemy_item', 'Enemy Item')];
const functions = [identity<IBuildAuthoringData['functions'][number]>(FN, 'damage', 'Damage'), identity<IBuildAuthoringData['functions'][number]>(FN_SAME, 'damage', 'Damage')];
const renderers = [identity<IBuildAuthoringData['renderers'][number]>(RENDERER, 'gauge')];
const assets = [createAsset({ uuid: ASSET, index: 0, name: 'hero', kind: AssetKind.Sprite, source: 'assets/sprite/hero.png' })];
const bindings = [[BINDING, FN], [BINDING_SAME, FN_SAME]].map(([uuid, fn]) => ({ uuid, function: { uuid: fn } }) as unknown as IFunctionBindingEntry);
const rendererBindings = [{ uuid: RENDERER_BINDING, renderer: { uuid: RENDERER } } as unknown as IRendererBindingEntry];

function authoring(changes: Partial<IBuildAuthoringData> = {}): IBuildAuthoringData {
	return {
		tables, enums, relations, functions, bindings, dependencies: [], renderers, rendererBindings, assets,
		rawData: [
			{ table_uuid: ENEMY, rows: [{ uuid: GOBLIN, values: { [NAME]: 'Goblin', [HP]: 5 } }, { uuid: UNNAMED, values: { [NAME]: '', [HP]: 1 } }] },
			{ table_uuid: ITEM, rows: [{ uuid: POTION, values: { [COUNT]: 3 } }] },
		],
		workingDirectoryPaths: [], executorCatalog: createFunctionPrimitiveExecutorCatalog(), ...changes,
	};
}

suite('Primitive App Editor - Diagnostic Target Display', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const source = buildDiagnosticTargets(authoring());
	/** The text added to the diagnostic; the diagnostic itself must stay in front of it unchanged. */
	const added = (text: string, from: IDiagnosticTargetSource = source) => {
		const described = describeDiagnosticTargets(text, from);
		assert.ok(described.startsWith(text), described);
		return described.slice(text.length);
	};

	test('each object kind is shown by its name / label', () => {
		assert.deepStrictEqual([ENEMY, ITEM, HP, COUNT, ENUM, RELATION, FN, RENDERER, ASSET, BINDING, RENDERER_BINDING].map(uuid => added(`object '${uuid}'`)), [
			' (a1000000: Enemy)', ' (a2000000: item)', ' (c2000000: HP)', ' (c3000000: count)', ' (e1000000: Rank)', ' (e2000000: Enemy Item)',
			' (f1000000: Damage)', ' (d1000000: gauge)', ' (d2000000: hero)', ' (91000000: Damage)', ' (93000000: gauge)',
		]);
	});

	test('a Runtime Address is shown as Table · Row · Column with the Row rule of the Bottom Panel Output', () => {
		assert.strictEqual(added(`target ${ENEMY}/${GOBLIN}/${HP}: rejected`), ' (a1000000/b1000000/c2000000: Enemy · Goblin · HP)');
		assert.strictEqual(added(`target ${ENEMY}/${UNNAMED}/${HP}: rejected`), ' (a1000000/b2000000/c2000000: Enemy · Enemy · HP)', 'no text value: the Table');
		assert.strictEqual(added(`target ${ITEM}/${POTION}/${COUNT}: rejected`), ' (a2000000/b3000000/c3000000: item · item · count)');
	});

	test('several UUIDs are each named once, in order of appearance', () => {
		assert.strictEqual(
			added(`binding '${BINDING}' target: row '${GOBLIN}' of table '${ENEMY}' (binding '${BINDING.toUpperCase()}')`),
			' (91000000: Damage; b1000000: Enemy · Goblin; a1000000: Enemy)');
		assert.strictEqual(
			added(`binding '${BINDING}': target ${ENEMY}/${GOBLIN}/${HP}: different kinds`),
			' (91000000: Damage; a1000000/b1000000/c2000000: Enemy · Goblin · HP)');
	});

	test('an unresolved UUID is left as it is and never named after another object', () => {
		assert.strictEqual(added(`binding '${UNKNOWN}' of 'Damage' is missing`), '');
		assert.strictEqual(added('no UUID in Enemy'), '');
		assert.strictEqual(added(`binding '${UNKNOWN}' did not execute before '${BINDING}'`), ' (91000000: Damage)');
		// An address is named as a whole only when it exists; else just the parts that do.
		assert.strictEqual(added(`target ${ENEMY}/${UNKNOWN}/${HP}`), ' (a1000000: Enemy; c2000000: HP)');
		assert.strictEqual(added(`target ${ITEM}/${GOBLIN}/${COUNT}`), ' (a2000000: item; b1000000: Enemy · Goblin; c3000000: count)', 'the Row belongs to another Table');
		// A Function Binding whose Function is missing, and a UUID stored for more than one object.
		assert.strictEqual(added(`binding '${BINDING}'`, buildDiagnosticTargets(authoring({ functions: [] }))), '');
		const shared = authoring({ rawData: [ENEMY, ITEM].map(table_uuid => ({ table_uuid, rows: [{ uuid: GOBLIN, values: {} }] })) });
		assert.strictEqual(added(`row '${GOBLIN}'`, buildDiagnosticTargets(shared)), '');
	});

	test('objects with the same name are told apart by the UUID they belong to', () => {
		assert.strictEqual(added(`'${BINDING_SAME}' before '${BINDING}'`), ' (92000000: Damage; 91000000: Damage)');
		// UUIDs that share their beginning are keyed by as much of it as tells them apart.
		const twin = '91000000-0000-4000-8000-000000000001';
		const twins = buildDiagnosticTargets(authoring({ bindings: [...bindings, { ...bindings[1], uuid: twin }] }));
		assert.strictEqual(added(`'${BINDING}' and '${twin}'`, twins), ` (${BINDING}: Damage; ${twin}: Damage)`);
		assert.strictEqual(added(`'${BINDING}' and '${UNKNOWN.replace('99', '91').replace(/0$/, '2')}'`), ` (${BINDING}: Damage)`, 'an unresolved UUID with the same beginning is not confused with it');
	});

	test('names are those of the Registry at display time; missing Assets of the Build are named', () => {
		const renamed = authoring({ functions: [identity<IBuildAuthoringData['functions'][number]>(FN, 'damage', 'Hit')] });
		assert.strictEqual(added(`binding '${BINDING}'`, buildDiagnosticTargets(renamed)), ' (91000000: Hit)');
		assert.strictEqual(added(`asset '${ASSET}'`, buildDiagnosticTargets(authoring({ assets: [], missingAssets: assets }))), ' (d2000000: hero)');
	});

	test('Preview: Rows are named from the Runtime State', () => {
		const state = createRuntimeState();
		setRuntimeEntity(state, ENEMY, GOBLIN, { [NAME]: 'Goblin', [HP]: 5 });
		const preview = previewDiagnosticTargets({ tables, enums: new EnumRegistryIndex([]), enumEntries: enums, relations, functions, renderers, assets, functionBindings: bindings, rendererBindings }, state);
		assert.strictEqual(added(`target ${ENEMY}/${GOBLIN}/${HP}`, preview), ' (a1000000/b1000000/c2000000: Enemy · Goblin · HP)');
		assert.strictEqual(added(`target ${ENEMY}/${UNNAMED}/${HP}`, preview), ' (a1000000: Enemy; c2000000: HP)');
		assert.deepStrictEqual([ENUM, RELATION, RENDERER, ASSET, BINDING, RENDERER_BINDING].map(uuid => added(uuid, preview)), [
			' (e1000000: Rank)', ' (e2000000: Enemy Item)', ' (d1000000: gauge)', ' (d2000000: hero)', ' (91000000: Damage)', ' (93000000: gauge)',
		]);
	});
});
