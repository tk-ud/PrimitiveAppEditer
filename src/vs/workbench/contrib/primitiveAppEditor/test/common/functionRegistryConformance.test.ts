/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Executor Dispatch and Registry Conformance (function.executor-dispatch-conformance)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (15. Registry Conformance, 15. Kind Variable,
 *  18. Executor Dispatch, 30. Function Definition Declaration)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { BuildValidationError, BuildValidationStage, IBuildAuthoringData, POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE, validateBuild } from '../../common/buildValidation.js';
import { createFunctionBindingEntry } from '../../common/functionBinding.js';
import { dispatch, UnknownFunctionException } from '../../common/functionDispatcher.js';
import { createFunctionPrimitiveExecutorCatalog, IFunctionPrimitiveDefinition, linearDefinition, loadDefinition, saveDefinition } from '../../common/functionPrimitive.js';
import { FunctionDeclarationRejectReason, IFunctionDeclaration, validateFunctionDeclarations } from '../../common/functionProgramScan.js';
import {
	checkFunctionRegistryConformance,
	createFunctionExecutorCatalog,
	createFunctionRegistryEntry,
	FunctionRegistryError,
	IFunctionPrimitiveContract,
	IFunctionRegistryEntry,
	validateFunctionRegistryConformance,
} from '../../common/functionRegistry.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { createTableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';

const PLAYER = '00000000-0000-4000-8000-0000000000a1';
const FATIGUE = '00000000-0000-4000-8000-0000000000c1';
const ROW = '00000000-0000-4000-8000-0000000000b1';
const FN = '00000000-0000-4000-8000-0000000000f1';
const UNUSED = '00000000-0000-4000-8000-0000000000f2';
const BIND = '00000000-0000-4000-8000-0000000000d1';
const NOW = '2026-12-07T00:00:00.000Z';
const now = () => new Date(NOW);

type Shape = Pick<IFunctionDeclaration, 'input' | 'constructor' | 'parameters' | 'output'>;

const linearShape: Shape = { input: linearDefinition.input, constructor: linearDefinition.constructor, parameters: linearDefinition.parameters, output: linearDefinition.output };

/** Each Registry Conformance violation of a Linear entry, with the message it must produce. */
const linearViolations: readonly (readonly [string, Shape, RegExp])[] = [
	['missing input name', { ...linearShape, input: [] }, /input 'x' of the Code Primitive is missing/],
	['missing constructor name', { ...linearShape, constructor: [] }, /constructor 'subtract_b' of the Code Primitive is missing/],
	['missing parameters name', { ...linearShape, parameters: [{ name: 'a', kind: 'double' }] }, /parameters 'b' of the Code Primitive is missing/],
	['extra parameters name', { ...linearShape, parameters: [...linearShape.parameters, { name: 'c', kind: 'double' }] }, /parameters 'c' is not part of the Code Primitive contract/],
	['input kind mismatch', { ...linearShape, input: [{ name: 'x', kind: 'float' }] }, /input 'x': kind 'float' does not match the Code Primitive kind 'double'/],
	['constructor kind mismatch', { ...linearShape, constructor: [{ name: 'subtract_b', kind: 'int' }] }, /constructor 'subtract_b': kind 'int' does not match/],
	['output kind mismatch', { ...linearShape, output: { kind: 'int' } }, /output: kind 'int' does not match the Code Primitive kind 'double'/],
	['invalid parameters default', { ...linearShape, parameters: [{ name: 'a', kind: 'double', default: 'fast' }, { name: 'b', kind: 'double' }] }, /parameters 'a': default "fast" is not a double value/],
	['invalid constructor default', { ...linearShape, constructor: [{ name: 'subtract_b', kind: 'bool', default: 1 }] }, /constructor 'subtract_b': default 1 is not a bool value/],
];

/** A Code Primitive with a Kind Variable T (allowed int | double), for the Kind Variable rules. */
const clampContract: IFunctionPrimitiveContract = {
	executor: 'ClampT',
	input: [{ name: 'x', kind: 'T' }],
	constructor: [],
	parameters: [{ name: 'min', kind: 'T' }, { name: 'max', kind: 'T' }],
	output: { kind: 'T' },
	kindVariables: { T: ['int', 'double'] },
};
const clampShape = (x: string, min: string, max: string, output: string, minDefault?: unknown): Shape => ({
	input: [{ name: 'x', kind: x }],
	constructor: [],
	parameters: [minDefault === undefined ? { name: 'min', kind: min } : { name: 'min', kind: min, default: minDefault }, { name: 'max', kind: max }],
	output: { kind: output },
});

function authoring(functions: readonly IFunctionRegistryEntry[], bound = FN): IBuildAuthoringData {
	const column = { uuid: FATIGUE, index: 0, name: 'fatigue', kind: TableColumnKind.Double, not_null: false, writable: true, searchable: true };
	const address = { table_uuid: PLAYER, row_uuid: ROW, column_uuid: FATIGUE };
	return {
		enums: [],
		tables: [createTableRegistryEntry({ uuid: PLAYER, index: 0, schema: LogicalNamespace.Items, name: 'player', columns: [column], created_at: NOW })],
		relations: [],
		functions,
		bindings: [createFunctionBindingEntry({
			uuid: BIND, index: 0, function: { uuid: bound }, constructor: {}, execution: { kind: 'tick' },
			inputs: { x: { source: 'state', address } }, target: { address, merge: { kind: 'overwrite' } },
		}, undefined, now)],
		dependencies: [],
		renderers: [],
		rendererBindings: [],
		assets: [],
		rawData: [{ table_uuid: PLAYER, rows: [{ uuid: ROW, values: { [FATIGUE]: 1 } }] }],
		workingDirectoryPaths: ['functions/linear.ts'],
		executorCatalog: createFunctionPrimitiveExecutorCatalog(),
		resolveExecutorProgram: executor => executor === 'Linear' ? 'functions/linear.ts' : undefined,
	};
}

const buildConfiguration = {
	build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT,
	runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
	seed_data: { include: true, raw_data: { tables: [PLAYER], exclude_rows: [] } },
	include: { assets: [], functions: ['functions/linear.ts'], scripts: [], config: [] },
	output_path: 'build/out',
};

function linearEntry(uuid: string, name: string, shape: Shape = linearShape): IFunctionRegistryEntry {
	return createFunctionRegistryEntry({ uuid, index: 0, name, executor: 'Linear', ...shape }, undefined, now);
}

suite('Primitive App Editor - Executor Dispatch and Registry Conformance (15 / 18 / 30)', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('Executor Dispatch selects the Code Primitive by executor; the Registry name is never a selection key', () => {
		// name: player_speed, executor: Linear -> Linear
		assert.strictEqual(dispatch(linearDefinition.executor, { x: 2, a: 3, b: 1 }), 7);
		assert.deepStrictEqual(dispatch(saveDefinition.executor, { data: [1], key: 'slot' }), { operation: 'save', key: 'slot', data: [1] });
		assert.deepStrictEqual(dispatch(loadDefinition.executor, { key: 'slot' }), { operation: 'load', key: 'slot' });
		assert.throws(() => dispatch('player_speed', { x: 2 }), UnknownFunctionException);
		assert.throws(() => dispatch('linear', { x: 2 }), UnknownFunctionException);
	});

	test('the Code Primitives conform to their own contract and the catalog exposes it by executor', () => {
		const catalog = createFunctionPrimitiveExecutorCatalog();
		for (const definition of [linearDefinition, saveDefinition, loadDefinition] as IFunctionPrimitiveDefinition[]) {
			assert.strictEqual(catalog.contractOf?.(definition.executor), definition);
			assert.deepStrictEqual(checkFunctionRegistryConformance(definition, definition), []);
		}
		assert.strictEqual(catalog.contractOf?.('linear'), undefined);
		// A names-only catalog checks executor existence only.
		assert.strictEqual(createFunctionExecutorCatalog(['Linear']).contractOf?.('Linear'), undefined);
	});

	test('Registry Conformance: order free, Registry defaults optional or of the element kind', () => {
		const reordered: Shape = { ...linearShape, parameters: [{ name: 'b', kind: 'double', default: 5 }, { name: 'a', kind: 'double' }] };
		assert.deepStrictEqual(checkFunctionRegistryConformance(reordered, linearDefinition), []);
		const noDefaults: Shape = { input: [{ name: 'x', kind: 'double' }], constructor: [{ name: 'subtract_b', kind: 'bool', default: true }], parameters: [{ name: 'a', kind: 'double' }, { name: 'b', kind: 'double' }], output: { kind: 'double' } };
		assert.deepStrictEqual(checkFunctionRegistryConformance(noDefaults, linearDefinition), []);
		const saveWithDefault: Shape = { ...saveDefinition, parameters: [{ name: 'key', kind: 'text', default: 'slot1' }] };
		assert.deepStrictEqual(checkFunctionRegistryConformance(saveWithDefault, saveDefinition), []);
		assert.match(checkFunctionRegistryConformance({ ...saveDefinition, parameters: [{ name: 'key', kind: 'text', default: 3 }] }, saveDefinition).join(), /not a text value/);
	});

	test('each Registry Conformance violation is reported', () => {
		for (const [label, shape, message] of linearViolations) {
			const violations = checkFunctionRegistryConformance(shape, linearDefinition);
			assert.strictEqual(violations.length, 1, `${label}: ${violations.join('; ')}`);
			assert.match(violations[0], message, label);
		}
	});

	test('Kind Variable T: one allowed concrete kind for every T of the entry', () => {
		assert.deepStrictEqual(checkFunctionRegistryConformance(clampShape('int', 'int', 'int', 'int', 0), clampContract), []);
		assert.deepStrictEqual(checkFunctionRegistryConformance(clampShape('double', 'double', 'double', 'double', 0.5), clampContract), []);
		assert.match(checkFunctionRegistryConformance(clampShape('int', 'double', 'int', 'int'), clampContract).join(), /Kind Variable T is resolved to 'double' but already to 'int'/);
		assert.match(checkFunctionRegistryConformance(clampShape('int', 'int', 'int', 'double'), clampContract).join(), /output: Kind Variable T is resolved to 'double' but already to 'int'/);
		assert.match(checkFunctionRegistryConformance(clampShape('text', 'text', 'text', 'text'), clampContract).join(), /'text' is not an allowed kind of Kind Variable T \(int \| double\)/);
		assert.match(checkFunctionRegistryConformance(clampShape('T', 'T', 'T', 'T'), clampContract).join(), /'T' is not an allowed kind/, 'the Registry stores concrete kinds only');
		assert.match(checkFunctionRegistryConformance(clampShape('int', 'int', 'int', 'int', 0.5), clampContract).join(), /default 0.5 is not a int value/);
		const catalog = createFunctionExecutorCatalog([clampContract]);
		assert.throws(() => validateFunctionRegistryConformance([{ name: 'clamp', executor: 'ClampT', ...clampShape('int', 'double', 'int', 'int') }], catalog), FunctionRegistryError);
	});

	test('Function Scan rejects a non-conforming Declaration as a contract mismatch diagnostic and keeps the others', () => {
		const declaration = (name: string, shape: Shape): IFunctionDeclaration => ({ source: `functions/${name}.function.json`, name, executor: 'Linear', ...shape });
		const parsed = [declaration('player_speed', linearShape), ...linearViolations.map(([, shape], index) => declaration(`bad${index}`, shape))];
		const validation = validateFunctionDeclarations(parsed, createFunctionPrimitiveExecutorCatalog());
		assert.deepStrictEqual(validation.declarations.map(item => item.name), ['player_speed']);
		assert.strictEqual(validation.diagnostics.length, linearViolations.length);
		validation.diagnostics.forEach((diagnostic, index) => {
			assert.strictEqual(diagnostic.reason, FunctionDeclarationRejectReason.ContractMismatch);
			assert.strictEqual(diagnostic.name, `bad${index}`);
			assert.match(diagnostic.message, /contract mismatch/);
			assert.match(diagnostic.message, linearViolations[index][2]);
		});
	});

	test('Build Validation (Function Executor Validate) rejects a referenced non-conforming entry, not an unreferenced one', () => {
		const conforming = linearEntry(FN, 'player_speed');
		assert.ok(validateBuild(authoring([conforming, linearEntry(UNUSED, 'legacy', { ...linearShape, output: { kind: 'float' } })]), buildConfiguration), 'an unreferenced non-conforming entry does not fail the Build');
		for (const [label, shape, message] of linearViolations) {
			let thrown: unknown;
			try {
				validateBuild(authoring([linearEntry(FN, 'player_speed', shape)]), buildConfiguration);
			} catch (error) {
				thrown = error;
			}
			assert.ok(thrown instanceof BuildValidationError, label);
			assert.strictEqual(thrown.stage, BuildValidationStage.FunctionExecutor, label);
			assert.match(thrown.message, /contract mismatch with Code Primitive 'Linear'/, label);
			assert.match(thrown.message, message, label);
		}
	});
});
