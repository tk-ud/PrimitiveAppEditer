/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - rejected Enum value edit of the Registry Editor Tab (editor.registry-editor-enum-value-rejection)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (6. Registry Save Rejection Target, 9. Registry Definition Creation)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IDynamicResolveContext } from '../../common/dynamicResolve.js';
import { createEnumRegistryEntry, EnumRegistryIndex } from '../../common/enumRegistry.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { EnumValuesNotSavedError, RegistryEditorModel } from '../../common/registryEditor.js';
import { RegistryMigrationRejectedError, RegistryServiceError } from '../../common/registryService.js';
import { ResolverOperation } from '../../common/resolver.js';
import { createTableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';

const TABLE = 'a1000000-0000-4000-8000-000000000000';
const NAME = 'c1000000-0000-4000-8000-000000000000';
const RANK = 'c2000000-0000-4000-8000-000000000000';
const ROW = 'b1000000-0000-4000-8000-000000000000';
const ENUM = 'e1000000-0000-4000-8000-000000000000';
const MISSING = '99000000-0000-4000-8000-000000000000';

const now = () => new Date('2026-12-26T00:00:00Z');
const column = { not_null: false, writable: true, searchable: true };
const table = createTableRegistryEntry({
	uuid: TABLE, index: 0, schema: LogicalNamespace.Items, name: 'employee', label: 'Employees', columns: [
		{ ...column, uuid: NAME, index: 0, name: 'name', kind: TableColumnKind.Text }, { ...column, uuid: RANK, index: 1, name: 'rank', label: 'Grade', kind: TableColumnKind.Enum, enum: ENUM },
	],
}, undefined, now);
const enumEntries = [createEnumRegistryEntry({ uuid: ENUM, index: 0, name: 'rank', label: 'Rank', values: [{ value: 'junior' }, { value: 'senior' }] }, undefined, now)];
const context: IDynamicResolveContext = {
	tables: [table], enums: new EnumRegistryIndex(enumEntries), enumEntries, relations: [], functions: [], renderers: [], assets: [], functionBindings: [], rendererBindings: [],
};
const inUse = () => new RegistryMigrationRejectedError(`table 'items__employee' row '${ROW}' column 'rank': "junior" (enum) is not a value of kind 'enum'`,
	{ kind: 'value', table_uuid: TABLE, row_uuid: ROW, column_uuid: RANK, value: 'junior', from: table.columns[1], to: table.columns[1] });
const named = `The change was not saved: Employees · Aoi · Grade: "junior" (enum) is not a value of enum 'Rank'.`;

/** A model whose `alter` gives the results in order (an Error rejects) and whose Raw Data is read when `rows` resolves. */
function createModel(results: (Error | undefined)[], options: { readonly rows?: Promise<unknown>; readonly loadContext?: () => Promise<IDynamicResolveContext> } = {}) {
	const unexpected = async () => { throw new Error('unexpected'); };
	return new RegistryEditorModel({
		create: unexpected, drop: unexpected,
		alter: async () => {
			const result = results.shift();
			if (result) {
				throw result;
			}
			return { operation: ResolverOperation.Alter, kind: 'enum', result: {} };
		},
		select: async () => ({ operation: ResolverOperation.Select, kind: 'raw', result: await (options.rows ?? [{ uuid: ROW, values: { [NAME]: 'Aoi' } }]) }),
	}, context, options.loadContext ?? (async () => context));
}

async function rejected(edit: Promise<void>): Promise<EnumValuesNotSavedError> {
	try {
		await edit;
	} catch (error) {
		assert.ok(error instanceof EnumValuesNotSavedError);
		return error;
	}
	assert.fail('the edit is saved');
}

suite('Primitive App Editor - rejected Enum value edit (editor.registry-editor-enum-value-rejection)', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('the rejection is there before the names are read, is then named, and is cleared by the next saved edit', async () => {
		const model = createModel([inUse(), undefined]);
		assert.strictEqual(model.enumValuesMessage(ENUM), undefined);
		const error = await rejected(model.removeEnumValue(ENUM, 0));
		assert.match(error.message, /^The change was not saved: .*"junior" \(enum\) is not a value of the referenced enum\.$/);
		assert.strictEqual(await error.described, named);
		assert.strictEqual(model.enumValuesMessage(ENUM), named);
		await model.moveEnumValue(ENUM, 0, 1);
		assert.strictEqual(model.enumValuesMessage(ENUM), undefined);
	});

	test('names that cannot be read leave the rejection', async () => {
		const model = createModel([inUse()], { loadContext: async () => { throw new Error('closed'); } });
		const error = await rejected(model.removeEnumValue(ENUM, 0));
		assert.strictEqual(await error.described, error.message);
		assert.strictEqual(model.enumValuesMessage(ENUM), error.message);
	});

	test('late names overwrite neither a later success nor a later rejection', async () => {
		for (const later of [undefined, new RegistryServiceError('busy')]) {
			let release!: (rows: unknown) => void;
			const model = createModel([inUse(), later], { rows: new Promise(resolve => { release = resolve; }) });
			const error = await rejected(model.removeEnumValue(ENUM, 0));
			await model.addEnumValue(ENUM).catch(() => { });
			release([{ uuid: ROW, values: { [NAME]: 'Aoi' } }]);
			assert.strictEqual(await error.described, named);
			assert.strictEqual(model.enumValuesMessage(ENUM), later && 'The change was not saved: busy.');
		}
	});

	test('any other rejection has a user-facing reason without a UUID or a physical table name', async () => {
		const reasons: string[] = [];
		for (const error of [
			new RegistryServiceError(`Primitive App Editor enum_registry: enum 'rank': duplicate value 'junior'`),
			new RegistryServiceError(`physical table 'items__employee' of '${ENUM}' does not exist`),
			new RegistryServiceError(`physical table 'logs__gone' of '${MISSING}' does not exist`),
		]) {
			const thrown = await rejected(createModel([error]).addEnumValue(ENUM));
			assert.strictEqual(await thrown.described, thrown.message);
			reasons.push(thrown.message);
		}
		const model = createModel([]);
		for (const edit of [model.removeEnumValue(ENUM, 5), model.addEnumValue(MISSING)]) {
			reasons.push((await rejected(edit)).message);
		}
		assert.ok(model.enumValuesMessage(MISSING));
		assert.deepStrictEqual(reasons.map(reason => reason.replace(/^The change was not saved: /, '')), [
			'Another value of this enum already has this text.',
			`physical table 'Employees' of 'Rank' does not exist.`,
			`physical table 'a missing definition' of 'a missing definition' does not exist.`,
			'there is no value at position 6.',
			'the enum is no longer in the Registry.',
		]);
	});
});
