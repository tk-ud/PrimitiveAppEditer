/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Deploy E2E fixture (completion.end-to-end)
 *  Authoring Data -> Build Validation -> Application Output -> Deploy Scaffold, using the shipped projections.
 *--------------------------------------------------------------------------------------------*/

import { IBuildAuthoringData, POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/buildValidation.js';
import { BUILTIN_DEPLOY_TEMPLATE_ID, createDeployTemplateRegistry, projectDeployScaffold } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/deployProjection.js';
import { createEnumRegistryEntry } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/enumRegistry.js';
import { createFunctionBindingEntry } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/functionBinding.js';
import { createFunctionPrimitiveExecutorCatalog, filterDefinition, linearDefinition, toFunctionRegistryEntryInput } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/functionPrimitive.js';
import { createFunctionRegistryEntry } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/functionRegistry.js';
import { LogicalNamespace } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/projectSqlite.js';
import { createRendererBindingEntry, createRendererRegistryEntry } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/rendererRegistry.js';
import { createTableRegistryEntry, TableColumnKind } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/tableRegistry.js';

export const PLAYER = '00000000-0000-4000-8000-0000000000a1';
export const FATIGUE = '00000000-0000-4000-8000-0000000000c1';
export const NAME = '00000000-0000-4000-8000-0000000000c2';
const STATUS = '00000000-0000-4000-8000-0000000000c3';
const PAYLOAD = '00000000-0000-4000-8000-0000000000c4';
const HAPPENED_AT = '00000000-0000-4000-8000-0000000000c5';
const DAY = '00000000-0000-4000-8000-0000000000c6';
const STATUS_ENUM = '00000000-0000-4000-8000-0000000000c7';
const CODE = '00000000-0000-4000-8000-0000000000c8';
const SCORES = '00000000-0000-4000-8000-0000000000c9';
const TAGS = '00000000-0000-4000-8000-0000000000ca';
const SEEN = '00000000-0000-4000-8000-0000000000cb';
const ROW1 = '00000000-0000-4000-8000-0000000000b1';
const FN = '00000000-0000-4000-8000-0000000000f1';
export const BIND = '00000000-0000-4000-8000-0000000000d1';
const RENDERER = '00000000-0000-4000-8000-0000000000e1';
const RBIND = '00000000-0000-4000-8000-0000000000e2';
const NOW = '2026-10-18T00:00:00.000Z';
// Primitive Library Integration (App Editer.md 31.): Core Primitive bindings with no hand-written Application Function.
export const FUNCTION_CHECK = '00000000-0000-4000-8000-0000000001a1';
const CHECK_ROW = '00000000-0000-4000-8000-0000000001b1';
const FN_FILTER = '00000000-0000-4000-8000-0000000000f2';
/** A Linear binding that runs only in the frontend Execution Context (the backend answers 404 for it). */
export const FRONTEND_ONLY = '00000000-0000-4000-8000-0000000001d0';
const checkColumn = (index: number) => `00000000-0000-4000-8000-0000000001c${index.toString(16)}`;
const checkBinding = (index: number) => `00000000-0000-4000-8000-0000000001e${index.toString(16)}`;

/** One Primitive Library Conformance vector case (primitiveLibrary/vectors/<executor>.json). */
export interface IVectorCase {
	readonly name: string;
	readonly constructor: Record<string, unknown>;
	readonly input: Record<string, unknown>;
	readonly parameters: Record<string, unknown>;
	readonly expect: { readonly value?: unknown; readonly error?: boolean };
}

/** A vector case bound to the Function Binding (frontend + backend) whose constructor is the case's constructor. */
export interface IFunctionCheck {
	readonly name: string;
	readonly binding: string;
	readonly args: Record<string, unknown>;
	readonly expect: { readonly value?: unknown; readonly error?: boolean };
}

const VECTOR_FUNCTIONS: readonly { readonly executor: string; readonly fn: string; readonly kind: TableColumnKind }[] = [
	{ executor: 'Linear', fn: '00000000-0000-4000-8000-0000000000f1', kind: TableColumnKind.Double },
	{ executor: 'Filter', fn: FN_FILTER, kind: TableColumnKind.Json },
];

/**
 * One binding (contexts [frontend, backend]) per distinct constructor of the vector cases that expect a value, and the checks:
 * every case whose constructor has a binding (error cases with a constructor no valid case uses are not bindable).
 */
export function functionChecks(vectors: Readonly<Record<string, readonly IVectorCase[]>>): { readonly bindings: readonly { uuid: string; executor: string; fn: string; kind: TableColumnKind; constructor: Record<string, unknown> }[]; readonly checks: readonly IFunctionCheck[] } {
	const bindings: { uuid: string; executor: string; fn: string; kind: TableColumnKind; constructor: Record<string, unknown> }[] = [];
	const checks: IFunctionCheck[] = [];
	for (const { executor, fn, kind } of VECTOR_FUNCTIONS) {
		const cases = vectors[executor] ?? [];
		const key = (value: Record<string, unknown>) => JSON.stringify(Object.entries(value).sort());
		const byConstructor = new Map<string, string>();
		for (const item of cases.filter(c => !c.expect.error)) {
			if (!byConstructor.has(key(item.constructor))) {
				const uuid = checkBinding(bindings.length);
				byConstructor.set(key(item.constructor), uuid);
				bindings.push({ uuid, executor, fn, kind, constructor: item.constructor });
			}
		}
		for (const item of cases) {
			const binding = byConstructor.get(key(item.constructor));
			if (binding) {
				checks.push({ name: `${executor}: ${item.name}`, binding, args: { ...item.input, ...item.parameters }, expect: item.expect });
			}
		}
	}
	return { bindings, checks };
}

/** Application code (Working Directory) of the E2E: a page that evaluates the frontend bindings in the browser. */
function workingDirectory(checks: readonly IFunctionCheck[]): Record<string, string> {
	return {
		'functions/ui/application/function-checks.ts': `// E2E Application code: the vector cases evaluated by /function-check.\nexport const functionChecks: readonly { readonly binding: string; readonly args: Readonly<Record<string, unknown>> }[] = ${JSON.stringify(checks.map(check => ({ binding: check.binding, args: check.args })))};\n`,
		'functions/ui/app/function-check/page.tsx': [
			`'use client';`,
			``,
			`import { useEffect, useState } from 'react';`,
			`import { evaluateFunctionBinding } from '../../lib/functions';`,
			`import { functionChecks } from '../../application/function-checks';`,
			``,
			`// Evaluated in useEffect only: the results are produced in the browser, never during server rendering.`,
			`export default function FunctionCheck() {`,
			`\tconst [results, setResults] = useState<string>('pending');`,
			`\tuseEffect(() => {`,
			`\t\tsetResults(JSON.stringify([...functionChecks, { binding: '${BIND}', args: { x: 1 } }].map(check => {`,
			`\t\t\ttry {`,
			`\t\t\t\treturn { ok: true, value: evaluateFunctionBinding(check.binding, check.args) };`,
			`\t\t\t} catch (error) {`,
			`\t\t\t\treturn { ok: false, error: error instanceof Error ? error.message : String(error) };`,
			`\t\t\t}`,
			`\t\t})));`,
			`\t}, []);`,
			`\treturn <pre id="function-results">{results}</pre>;`,
			`}`,
			``,
		].join('\n'),
	};
}

function authoring(vectors: Readonly<Record<string, readonly IVectorCase[]>>): IBuildAuthoringData {
	const fatigue = { uuid: FATIGUE, index: 0, name: 'fatigue', kind: TableColumnKind.Double, not_null: false, writable: true, searchable: true };
	const name = { uuid: NAME, index: 1, name: 'label', kind: TableColumnKind.Text, not_null: true, writable: true, searchable: true };
	// Value conformance columns (App Editer.md 31. Request Validation / 8. Date / Timestamp / 11. Usage).
	const status = { uuid: STATUS, index: 2, name: 'status', kind: TableColumnKind.Enum, not_null: false, writable: true, searchable: false, enum: STATUS_ENUM };
	const payload = { uuid: PAYLOAD, index: 3, name: 'payload', kind: TableColumnKind.Json, not_null: false, writable: true, searchable: false };
	const happenedAt = { uuid: HAPPENED_AT, index: 4, name: 'happened_at', kind: TableColumnKind.Timestamp, not_null: false, writable: true, searchable: false };
	const day = { uuid: DAY, index: 5, name: 'day', kind: TableColumnKind.Date, not_null: false, writable: true, searchable: false };
	// Unique / array columns (App Editer.md 8. Unique / 8. Array).
	const code = { uuid: CODE, index: 6, name: 'code', kind: TableColumnKind.Text, unique: true, not_null: false, writable: true, searchable: false };
	const scores = { uuid: SCORES, index: 7, name: 'scores', kind: TableColumnKind.Array, element_kind: TableColumnKind.Int, not_null: false, writable: true, searchable: false };
	const tags = { uuid: TAGS, index: 8, name: 'tags', kind: TableColumnKind.Array, element_kind: TableColumnKind.Enum, enum: STATUS_ENUM, not_null: false, writable: true, searchable: false };
	const seen = { uuid: SEEN, index: 9, name: 'seen', kind: TableColumnKind.Array, element_kind: TableColumnKind.Timestamp, not_null: false, writable: true, searchable: false };
	const player = createTableRegistryEntry({ uuid: PLAYER, index: 0, schema: LogicalNamespace.Items, name: 'player', columns: [fatigue, name, status, payload, happenedAt, day, code, scores, tags, seen], created_at: NOW });
	const address = { table_uuid: PLAYER, row_uuid: ROW1, column_uuid: FATIGUE };
	const now = () => new Date(NOW);
	const { bindings: checks } = functionChecks(vectors);
	const checkColumns = [...checks, { kind: TableColumnKind.Double }].map((check, index) => ({ uuid: checkColumn(index), index, name: `out_${index}`, kind: check.kind, not_null: false, writable: true, searchable: false }));
	const functionCheck = createTableRegistryEntry({ uuid: FUNCTION_CHECK, index: 1, schema: LogicalNamespace.Items, name: 'function_check', columns: checkColumns, created_at: NOW });
	const checkAddress = (index: number) => ({ table_uuid: FUNCTION_CHECK, row_uuid: CHECK_ROW, column_uuid: checkColumn(index) });
	return {
		tables: [player, functionCheck],
		enums: [createEnumRegistryEntry({ uuid: STATUS_ENUM, index: 0, name: 'player_status', values: [{ value: 'active' }, { value: 'retired' }], created_at: NOW })],
		relations: [],
		functions: [
			createFunctionRegistryEntry({ uuid: FN, ...toFunctionRegistryEntryInput(linearDefinition, 0) }, undefined, now),
			createFunctionRegistryEntry({ uuid: FN_FILTER, ...toFunctionRegistryEntryInput(filterDefinition, 1) }, undefined, now),
		],
		// execution.contexts is explicit (App Editer.md §19 Execution Context): Build rejects a binding without contexts.
		// backend = the generated C# API (/api/functions/{binding}) of the PostgreSQL Web Application Output.
		bindings: [createFunctionBindingEntry({
			uuid: BIND, index: 0, function: { uuid: FN }, constructor: {}, execution: { kind: 'tick', contexts: ['backend'] },
			inputs: { x: { source: 'state', address } }, target: { address, merge: { kind: 'overwrite' } },
		}, undefined, now),
		// Core Primitive bindings in both Contexts (no Application Function implements them) and one frontend-only binding.
		...checks.map((check, index) => createFunctionBindingEntry({
			uuid: check.uuid, index: index + 1, function: { uuid: check.fn }, constructor: check.constructor, execution: { kind: 'tick', contexts: ['frontend', 'backend'] },
			inputs: check.executor === 'Linear' ? { x: { source: 'constant', value: 0 } } : { records: { source: 'constant', value: [] } },
			parameters: check.executor === 'Linear' ? {} : { field: { source: 'constant', value: 'p' } },
			target: { address: checkAddress(index), merge: { kind: 'overwrite' } },
		}, undefined, now)),
		createFunctionBindingEntry({
			uuid: FRONTEND_ONLY, index: checks.length + 1, function: { uuid: FN }, constructor: {}, execution: { kind: 'tick', contexts: ['frontend'] },
			inputs: { x: { source: 'constant', value: 0 } }, target: { address: checkAddress(checks.length), merge: { kind: 'overwrite' } },
		}, undefined, now)],
		dependencies: [],
		renderers: [createRendererRegistryEntry({ uuid: RENDERER, index: 0, name: 'gauge', executor: 'Gauge', inputs: [{ name: 'value', kind: 'double' }] }, undefined, now)],
		rendererBindings: [createRendererBindingEntry({ uuid: RBIND, renderer: { uuid: RENDERER }, bindings: { value: { address } } }, undefined, now)],
		assets: [],
		rawData: [{ table_uuid: FUNCTION_CHECK, rows: [{ uuid: CHECK_ROW, values: {} }] }, { table_uuid: PLAYER, rows: [{ uuid: ROW1, values: { [FATIGUE]: 4242.5, [NAME]: 'seed-player', [STATUS]: 'active', [PAYLOAD]: { level: 3, tags: ['a'] }, [HAPPENED_AT]: '2026-12-01T10:00:00+09:00', [DAY]: '2026-12-01', [CODE]: 'P-1', [SCORES]: [3, 1], [TAGS]: ['active'], [SEEN]: ['2026-12-01T10:00:00+09:00'] } }] }],
		workingDirectoryPaths: Object.keys(workingDirectory([])).sort(),
		executorCatalog: createFunctionPrimitiveExecutorCatalog(),
	};
}

/**
 * Returns every file (Application Output + Deploy Scaffold + Application code copied from the Working Directory) the Build /
 * Export would write, path -> content. No `functions/*.cs` exists: Core Primitives come from the Primitive Library.
 */
export function buildDeployFiles(existingFiles: readonly string[] = [], vectors: Readonly<Record<string, readonly IVectorCase[]>> = {}): { files: Record<string, string>; compose: string } {
	const configuration = {
		build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT,
		runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
		seed_data: { include: true, raw_data: { tables: [PLAYER, FUNCTION_CHECK], exclude_rows: [] } },
		include: { assets: [], functions: Object.keys(workingDirectory([])).sort(), scripts: [], config: [] },
		output_path: 'build/out',
		deploy: { template_id: BUILTIN_DEPLOY_TEMPLATE_ID, host: 'linux' },
	};
	const { result, scaffold } = projectDeployScaffold(authoring(vectors), configuration, createDeployTemplateRegistry(), existingFiles);
	const files: Record<string, string> = {};
	for (const file of [...result.webProgram.files, ...result.postgresql.files, ...scaffold.files]) {
		files[file.path] = file.content;
	}
	const sources = workingDirectory(functionChecks(vectors).checks);
	for (const file of result.webProgram.application) {
		files[file.path] = sources[file.source];
	}
	const compose = scaffold.files.find(file => file.requested === 'compose.yml')!.path;
	return { files, compose };
}
