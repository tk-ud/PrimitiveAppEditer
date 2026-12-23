/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Deploy E2E fixture (completion.end-to-end)
 *  Authoring Data -> Build Validation -> Application Output -> Deploy Scaffold, using the shipped projections.
 *--------------------------------------------------------------------------------------------*/

import { AssetKind, createAsset, IAsset } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/assetRegistry.js';
import { BuildAssetFileState, BuildValidationError, IBuildAssetFile, IBuildAuthoringData, POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/buildValidation.js';
import { debugCanvasViewport, layoutDebugCanvas } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/debugViewer.js';
import { BUILTIN_DEPLOY_TEMPLATE_ID, createDeployTemplateRegistry, projectDeployScaffold } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/deployProjection.js';
import { createEnumRegistryEntry } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/enumRegistry.js';
import { createFunctionBindingEntry, IFunctionBindingEntry } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/functionBinding.js';
import { createFunctionDependencyEntry } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/functionDependency.js';
import { createFunctionPrimitiveExecutorCatalog, filterDefinition, linearDefinition, loadDefinition, saveDefinition, toFunctionRegistryEntryInput } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/functionPrimitive.js';
import { createFunctionRegistryEntry } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/functionRegistry.js';
import { IProjectSqliteDatabase, LogicalNamespace } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/projectSqlite.js';
import { rendererCanvas } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/rendererLibrary/contract.js';
import { rendererBuildLogNotes } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/rendererLibraryIntegration.js';
import { createPrimitiveRendererExecutorCatalog } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/rendererPrimitive.js';
import { createRendererBindingEntry, createRendererRegistryEntry } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/rendererRegistry.js';
import { RendererRuntime } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/rendererRuntime.js';
import { buildRuntimeExecutionPlan } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/runtimeExecutionPlan.js';
import { IRuntimeFrameInput, RuntimeLoop } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/runtimeLoop.js';
import { RuntimePersistenceHost } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/runtimePersistenceHost.js';
import { createRuntimeState, IRuntimeState, setRuntimeEntity } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/runtimeState.js';
import { createSchemaSnapshot, prepareSchemaRelease, SchemaReleaseRecordMode } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/schemaRelease.js';
import { createTableRegistryEntry, TableColumnKind } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/tableRegistry.js';

// Persistence Host Conformance Vectors through the generated endpoint (persistence-vectors-check.ts): the batch of the
// browser Host Library (the Frontend Persistence Host of ui/lib/primitive-host/) and the Host-independent comparison of the vectors.
export { editorDdlResources } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/editorDdlResources.js';
export { performPersistenceBatch } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/hostLibrary/web/typescript/persistence.js';
export { checkPersistenceHostConformanceVectorFile, comparePersistenceHostConformanceResults, comparePersistenceHostConformanceStorage, uncoveredPersistenceHostConformanceCases } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/runtimeLibrary/persistenceHostConformance.js';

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
// Generated Function Runtime (App Editer.md 31.): a function_output chain with overwrite / overlay targets in both Contexts.
export const RUNTIME_CHECK = '00000000-0000-4000-8000-0000000002a1';
export const RUNTIME_ROW = '00000000-0000-4000-8000-0000000002b1';
const RUNTIME_BASE = '00000000-0000-4000-8000-0000000002c1';
const RUNTIME_CHAINED = '00000000-0000-4000-8000-0000000002c2';
const RUNTIME_ACCUM = '00000000-0000-4000-8000-0000000002c3';
/** input 'boost' -> base (overlay, input trigger). */
export const RUNTIME_INPUT = '00000000-0000-4000-8000-0000000002d1';
/** 3 x base (state) -> chained (overwrite, tick): the producer of the chain. */
export const RUNTIME_CHAIN = '00000000-0000-4000-8000-0000000002d2';
/** 0.5 x function_output(chain) -> accum (overlay, tick): the consumer of the chain. */
export const RUNTIME_ACCUM_BINDING = '00000000-0000-4000-8000-0000000002d3';
const RUNTIME_DEPENDENCY = '00000000-0000-4000-8000-0000000002f1';
const RUNTIME_SEED = { base: 2, chained: 0, accum: 10 };
// Asset Resource Integration (App Editer.md 31.): a Sprite bound to a selected image, a same-name file in another directory
// (another UUID) and an unselected Asset.
export const ASSET_HERO = '00000000-0000-4000-8000-0000000003a1';
export const ASSET_HERO_UI = '00000000-0000-4000-8000-0000000003a2';
export const ASSET_UNSELECTED = '00000000-0000-4000-8000-0000000003a3';
/** A uuid that is not in the Asset Manifest (resolveAsset -> AssetResolveError, IAssetResolver -> AssetNotFoundException). */
export const ASSET_UNKNOWN = '00000000-0000-4000-8000-0000000003ff';
const SPRITE_RENDERER = '00000000-0000-4000-8000-0000000003e1';
const SPRITE_BINDING = '00000000-0000-4000-8000-0000000003e2';
/** The Schema Release baseline the Build command records (31. PostgreSQL Schema Migration). */
const BASELINE_RELEASE = '00000000-0000-4000-8000-0000000004a1';
const byteRange = (from: number, count: number) => Array.from({ length: count }, (_, i) => (from + i) & 0xff);
/** Working Directory Asset files (binary content: every byte value, so a text conversion would be visible). */
export const ASSET_SOURCES: Readonly<Record<string, Uint8Array>> = {
	'assets/image/hero.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...byteRange(0, 256)]),
	'assets/image/ui/hero.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...byteRange(128, 300)]),
	'assets/other/unused.bin': new Uint8Array([0xde, 0xad, 0xbe, 0xef]),
};
export const SELECTED_ASSETS: readonly string[] = [ASSET_HERO, ASSET_HERO_UI];

function fixtureAssets(): IAsset[] {
	return [
		createAsset({ uuid: ASSET_HERO, index: 0, name: 'hero', label: 'Hero', kind: AssetKind.Sprite, source: 'assets/image/hero.png', metadata: { frames: 1 } }),
		createAsset({ uuid: ASSET_HERO_UI, index: 1, name: 'hero', kind: AssetKind.Image, source: 'assets/image/ui/hero.png' }),
		createAsset({ uuid: ASSET_UNSELECTED, index: 2, name: 'unused', kind: AssetKind.Other, source: 'assets/other/unused.bin' }),
	];
}

/** The Asset source of an Asset uuid in the fixture's Working Directory. */
export function assetSource(uuid: string): string {
	return fixtureAssets().find(asset => asset.uuid === uuid)!.source;
}

/** Frame Input sequence of the explicit frames (frontend step / backend POST /api/runtime/frame); one frame is rejected. */
export const RUNTIME_FRAMES: readonly { readonly time: number; readonly progress: number; readonly input: Record<string, unknown>; readonly events: unknown[] }[] = [
	{ time: 0.5, progress: 0, input: {}, events: [] },
	{ time: 1, progress: 0.25, input: { boost: 2 }, events: [] },
	{ time: 1.5, progress: 0.5, input: { boost: 'not-a-number' }, events: [] },
	{ time: 2, progress: 0.75, input: {}, events: [{ key: 'ignored' }] },
	{ time: 2.5, progress: 1, input: { boost: -1.5 }, events: [] },
];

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
		// Asset Resource Integration: the Application resolves Assets by UUID only (generated ui/lib/assets.ts / IAssetResolver), never by path.
		'functions/ui/application/asset-checks.ts': `// E2E Application code: the Asset UUIDs /asset-check resolves.\nexport const assetChecks = ${JSON.stringify({ selected: SELECTED_ASSETS, unknown: ASSET_UNKNOWN })};\n`,
		'functions/ui/app/asset-check/page.tsx': [
			`'use client';`,
			``,
			`import { useEffect, useState } from 'react';`,
			`import { AssetResolveError, assets, resolveAsset } from '../../lib/assets';`,
			`import { assetChecks } from '../../application/asset-checks';`,
			``,
			`const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, '0')).join('');`,
			``,
			`// Resolves each Asset UUID, fetches its url and hashes the bytes in the browser.`,
			`export default function AssetCheck() {`,
			`\tconst [results, setResults] = useState<string>('pending');`,
			`\tuseEffect(() => {`,
			`\t\t(async () => {`,
			`\t\t\tconst checked = [];`,
			`\t\t\tfor (const uuid of assetChecks.selected) {`,
			`\t\t\t\tconst descriptor = resolveAsset(uuid);`,
			`\t\t\t\tconst response = await fetch(descriptor.url, { cache: 'no-store' });`,
			`\t\t\t\tconst bytes = await response.arrayBuffer();`,
			`\t\t\t\tchecked.push({ descriptor, status: response.status, size: bytes.byteLength, sha256: hex(await crypto.subtle.digest('SHA-256', bytes)) });`,
			`\t\t\t}`,
			`\t\t\tlet unknown: unknown;`,
			`\t\t\ttry {`,
			`\t\t\t\tunknown = { resolved: resolveAsset(assetChecks.unknown) };`,
			`\t\t\t} catch (error) {`,
			`\t\t\t\tunknown = { error: error instanceof AssetResolveError ? 'AssetResolveError' : String(error), uuid: error instanceof AssetResolveError ? error.uuid : undefined };`,
			`\t\t\t}`,
			`\t\t\tsetResults(JSON.stringify({ assets: assets.map(asset => asset.uuid), checked, unknown }));`,
			`\t\t})().catch(error => setResults(JSON.stringify({ error: String(error) })));`,
			`\t}, []);`,
			`\treturn <pre id="asset-results">{results}</pre>;`,
			`}`,
			``,
		].join('\n'),
		// Application Module (C#): reads each Asset through the generated IAssetResolver (the generated API has no Asset endpoint).
		'functions/AssetCheckModule.cs': [
			'using System.Security.Cryptography;',
			'',
			'namespace PrimitiveApplication.Api;',
			'',
			'/// <summary>E2E Application code: GET /asset-check/{uuid} resolves the Asset by UUID and hashes the bytes of OpenRead().</summary>',
			'public sealed class AssetCheckModule : IApplicationModule',
			'{',
			'\tpublic void MapEndpoints(IEndpointRouteBuilder endpoints)',
			'\t{',
			'\t\tendpoints.MapGet("/asset-check/{uuid}", (string uuid, IAssetResolver assets) =>',
			'\t\t{',
			'\t\t\ttry',
			'\t\t\t{',
			'\t\t\t\tvar asset = assets.Resolve(uuid);',
			'\t\t\t\tusing var stream = asset.OpenRead();',
			'\t\t\t\tusing var buffer = new MemoryStream();',
			'\t\t\t\tstream.CopyTo(buffer);',
			'\t\t\t\treturn Results.Ok(new { uuid = asset.Uuid, kind = asset.Kind, name = asset.Name, label = asset.Label, metadata = asset.Metadata, media_type = asset.MediaType, size = asset.Size, sha256 = asset.Sha256, resource = asset.Resource, read_size = buffer.Length, read_sha256 = Convert.ToHexString(SHA256.HashData(buffer.ToArray())).ToLowerInvariant() });',
			'\t\t\t}',
			'\t\t\tcatch (AssetNotFoundException e)',
			'\t\t\t{',
			'\t\t\t\treturn Results.NotFound(new { error = nameof(AssetNotFoundException), uuid = e.Uuid });',
			'\t\t\t}',
			'\t\t});',
			'\t}',
			'}',
			'',
		].join('\n'),
		// Generated Function Runtime: the Application drives the generated Frontend Runtime Host only (no Plan / Source Resolve / Merge here).
		'functions/ui/application/runtime-frames.ts': `// E2E Application code: the explicit Frame Input sequence of /runtime-check.\nexport const runtimeFrames = ${JSON.stringify(RUNTIME_FRAMES)};\n`,
		'functions/ui/app/runtime-check/page.tsx': [
			`'use client';`,
			``,
			`import { useEffect, useState } from 'react';`,
			`import { loadFrontendRuntime } from '../../lib/function-runtime';`,
			`import type { IRuntimeFrameEvent } from '../../lib/function-runtime';`,
			`import { runtimeFrames } from '../../application/runtime-frames';`,
			``,
			`const apiRequests = () => performance.getEntriesByType('resource').filter(entry => entry.name.includes('/api/')).length;`,
			``,
			`// Load once, then explicit frames (step), then the Frame Loop (start / stop): results are produced in the browser.`,
			`export default function RuntimeCheck() {`,
			`\tconst [results, setResults] = useState<string>('pending');`,
			`\tuseEffect(() => {`,
			`\t\t(async () => {`,
			`\t\t\tconst host = await loadFrontendRuntime();`,
			`\t\t\tconst initial = host.state;`,
			`\t\t\tconst requestsAfterLoad = apiRequests();`,
			`\t\t\tconst stepped: unknown[] = [];`,
			`\t\t\tfor (const input of runtimeFrames) {`,
			`\t\t\t\ttry {`,
			`\t\t\t\t\tstepped.push({ ok: true, input, result: await host.step(input), state: host.state });`,
			`\t\t\t\t} catch (error) {`,
			`\t\t\t\t\tstepped.push({ ok: false, input, error: String(error), state: host.state });`,
			`\t\t\t\t}`,
			`\t\t\t}`,
			`\t\t\tconst looped = await new Promise<unknown[]>(resolve => {`,
			`\t\t\t\tconst frames: unknown[] = [];`,
			`\t\t\t\tconst off = host.onFrame((event: IRuntimeFrameEvent) => {`,
			`\t\t\t\t\tframes.push({ ok: true, input: event.input, result: event.result, state: host.state });`,
			`\t\t\t\t\tif (frames.length === 1) { host.clearInput('boost'); }`,
			`\t\t\t\t\tif (frames.length >= 3) { host.stop(); off(); resolve(frames); }`,
			`\t\t\t\t});`,
			`\t\t\t\thost.setInput('boost', 4);`,
			`\t\t\t\thost.setProgress(0.5);`,
			`\t\t\t\thost.start();`,
			`\t\t\t});`,
			`\t\t\tsetResults(JSON.stringify({ initial, stepped, looped, requestsAfterLoad, requestsAfterFrames: apiRequests() }));`,
			`\t\t})().catch(error => setResults(JSON.stringify({ error: String(error) })));`,
			`\t}, []);`,
			`\treturn <pre id="runtime-results">{results}</pre>;`,
			`}`,
			``,
		].join('\n'),
	};
}

export function authoring(vectors: Readonly<Record<string, readonly IVectorCase[]>>): IBuildAuthoringData {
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
	// The check row carries a value in every double column: it is the Base State of the bindings' overwrite targets (21.).
	const checkColumns = [...checks, { kind: TableColumnKind.Double }].map((check, index) => ({ uuid: checkColumn(index), index, name: `out_${index}`, kind: check.kind, not_null: false, writable: true, searchable: false }));
	const functionCheck = createTableRegistryEntry({ uuid: FUNCTION_CHECK, index: 1, schema: LogicalNamespace.Items, name: 'function_check', columns: checkColumns, created_at: NOW });
	const checkAddress = (index: number) => ({ table_uuid: FUNCTION_CHECK, row_uuid: CHECK_ROW, column_uuid: checkColumn(index) });
	const runtimeColumns = [[RUNTIME_BASE, 'base'], [RUNTIME_CHAINED, 'chained'], [RUNTIME_ACCUM, 'accum']].map(([uuid, columnName], index) => ({ uuid, index, name: columnName, kind: TableColumnKind.Double, not_null: false, writable: true, searchable: false }));
	const runtimeCheck = createTableRegistryEntry({ uuid: RUNTIME_CHECK, index: 2, schema: LogicalNamespace.Items, name: 'runtime_check', columns: runtimeColumns, created_at: NOW });
	const runtimeAddress = (column: string) => ({ table_uuid: RUNTIME_CHECK, row_uuid: RUNTIME_ROW, column_uuid: column });
	const both = ['frontend', 'backend'] as const;
	return {
		tables: [player, functionCheck, runtimeCheck],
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
		}, undefined, now),
		// Generated Function Runtime: input-triggered overlay, and a function_output chain (overwrite producer -> overlay consumer).
		createFunctionBindingEntry({
			uuid: RUNTIME_INPUT, index: checks.length + 2, function: { uuid: FN }, constructor: {}, execution: { kind: 'input', contexts: [...both] },
			inputs: { x: { source: 'input', key: 'boost' } }, target: { address: runtimeAddress(RUNTIME_BASE), merge: { kind: 'overlay' } },
		}, undefined, now),
		createFunctionBindingEntry({
			uuid: RUNTIME_CHAIN, index: checks.length + 3, function: { uuid: FN }, constructor: {}, execution: { kind: 'tick', contexts: [...both] },
			inputs: { x: { source: 'state', address: runtimeAddress(RUNTIME_BASE) } }, parameters: { a: { source: 'constant', value: 3 } },
			target: { address: runtimeAddress(RUNTIME_CHAINED), merge: { kind: 'overwrite' } },
		}, undefined, now),
		createFunctionBindingEntry({
			uuid: RUNTIME_ACCUM_BINDING, index: checks.length + 4, function: { uuid: FN }, constructor: {}, execution: { kind: 'tick', contexts: [...both] },
			inputs: { x: { source: 'function_output', function_binding_uuid: RUNTIME_CHAIN } }, parameters: { a: { source: 'constant', value: 0.5 } },
			target: { address: runtimeAddress(RUNTIME_ACCUM), merge: { kind: 'overlay' } },
		}, undefined, now)],
		dependencies: [createFunctionDependencyEntry({ uuid: RUNTIME_DEPENDENCY, source_binding: { uuid: RUNTIME_CHAIN }, target_binding: { uuid: RUNTIME_ACCUM_BINDING }, target_input: { name: 'x' } }, undefined, now)],
		renderers: [
			createRendererRegistryEntry({ uuid: RENDERER, index: 0, name: 'gauge', executor: 'Gauge', inputs: [{ name: 'value', kind: 'double' }] }, undefined, now),
			// The Renderer Contract inputs of the Core executor Sprite (31. Renderer Library Integration: Renderer Validate).
			createRendererRegistryEntry({ uuid: SPRITE_RENDERER, index: 1, name: 'hero_sprite', executor: 'Sprite', inputs: [{ name: 'position_x', kind: 'double' }, { name: 'position_y', kind: 'double' }, { name: 'scale', kind: 'double' }, { name: 'visible', kind: 'bool' }, { name: 'asset', kind: 'asset' }] }, undefined, now),
		],
		rendererBindings: [
			createRendererBindingEntry({ uuid: RBIND, renderer: { uuid: RENDERER }, bindings: { value: { address } } }, undefined, now),
			createRendererBindingEntry({ uuid: SPRITE_BINDING, renderer: { uuid: SPRITE_RENDERER }, bindings: { asset: { asset_uuid: ASSET_HERO } } }, undefined, now),
		],
		assets: fixtureAssets(),
		// The Build file seam: each Asset source read once from the Working Directory.
		assetFiles: new Map<string, IBuildAssetFile>(Object.entries(ASSET_SOURCES).map(([path, bytes]) => [path, { state: BuildAssetFileState.File, bytes }])),
		rawData: [{ table_uuid: RUNTIME_CHECK, rows: [{ uuid: RUNTIME_ROW, values: { [RUNTIME_BASE]: RUNTIME_SEED.base, [RUNTIME_CHAINED]: RUNTIME_SEED.chained, [RUNTIME_ACCUM]: RUNTIME_SEED.accum } }] }, { table_uuid: FUNCTION_CHECK, rows: [{ uuid: CHECK_ROW, values: Object.fromEntries(checkColumns.filter(column => column.kind === TableColumnKind.Double).map(column => [column.uuid, 0])) }] }, { table_uuid: PLAYER, rows: [{ uuid: ROW1, values: { [FATIGUE]: 4242.5, [NAME]: 'seed-player', [STATUS]: 'active', [PAYLOAD]: { level: 3, tags: ['a'] }, [HAPPENED_AT]: '2026-12-01T10:00:00+09:00', [DAY]: '2026-12-01', [CODE]: 'P-1', [SCORES]: [3, 1], [TAGS]: ['active'], [SEEN]: ['2026-12-01T10:00:00+09:00'] } }] }],
		workingDirectoryPaths: Object.keys(workingDirectory([])).sort(),
		executorCatalog: createFunctionPrimitiveExecutorCatalog(),
	};
}

/**
 * Returns every file (Application Output + Deploy Scaffold + Application code copied from the Working Directory) the Build /
 * Export would write, path -> content, and the Asset Resources (path -> bytes). No `functions/*.cs` implements a Function:
 * Core Primitives come from the Primitive Library (the only C# Application code is the Asset check Application Module).
 */
export function buildDeployFiles(existingFiles: readonly string[] = [], vectors: Readonly<Record<string, readonly IVectorCase[]>> = {}): { files: Record<string, string>; assets: Record<string, Uint8Array>; compose: string } {
	const configuration = {
		build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT,
		runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
		seed_data: { include: true, raw_data: { tables: [PLAYER, FUNCTION_CHECK, RUNTIME_CHECK], exclude_rows: [] } },
		include: { assets: [...SELECTED_ASSETS], functions: Object.keys(workingDirectory([])).sort(), scripts: [], config: [] },
		output_path: 'build/out',
		deploy: { template_id: BUILTIN_DEPLOY_TEMPLATE_ID, host: 'linux' },
	};
	// 31. PostgreSQL Schema Migration: the Build command records the baseline before it writes (fixed identity: deterministic Output).
	const data = authoring(vectors);
	const baseline = prepareSchemaRelease(undefined, createSchemaSnapshot(data.tables, data.enums), { mode: SchemaReleaseRecordMode.Build }, { uuid: BASELINE_RELEASE, createdAt: '2026-12-16T00:00:00.000Z' }).release;
	const { result, scaffold } = projectDeployScaffold({ ...data, schemaReleases: [baseline], latestSchemaRelease: baseline }, configuration, createDeployTemplateRegistry(), existingFiles);
	const files: Record<string, string> = {};
	for (const file of [...result.webProgram.files, ...result.postgresql.files, ...scaffold.files]) {
		files[file.path] = file.content;
	}
	const sources = workingDirectory(functionChecks(vectors).checks);
	for (const file of result.webProgram.application) {
		files[file.path] = sources[file.source];
	}
	// Asset Resources (binary): the bytes the Asset Manifest hashed.
	const assets: Record<string, Uint8Array> = {};
	for (const file of result.webProgram.assets) {
		assets[file.path] = file.bytes;
	}
	const compose = scaffold.files.find(file => file.requested === 'compose.yml')!.path;
	return { files, assets, compose };
}

// #region Persistence Host fixture (build.persistence-host-backend)

/** Save / Load fixture (App Editer.md 31. Persistence Host): a table whose row holds the Save data and the Save / Load targets. */
export const PERSISTENCE_TABLE = '00000000-0000-4000-8000-0000000005a1';
export const PERSISTENCE_ROW = '00000000-0000-4000-8000-0000000005b1';
const PERSISTENCE_DATA = '00000000-0000-4000-8000-0000000005c1';
export const PERSISTENCE_SAVED = '00000000-0000-4000-8000-0000000005c2';
export const PERSISTENCE_LOADED = '00000000-0000-4000-8000-0000000005c3';
export const PERSISTENCE_FRONTEND_SAVED = '00000000-0000-4000-8000-0000000005c4';
export const PERSISTENCE_FRONTEND_LOADED = '00000000-0000-4000-8000-0000000005c5';
const PERSISTENCE_SAVE_FN = '00000000-0000-4000-8000-0000000005f1';
const PERSISTENCE_LOAD_FN = '00000000-0000-4000-8000-0000000005f2';
/** backend Save of the row's data column under key 'slot1' (input-triggered). */
export const PERSISTENCE_BACKEND_SAVE = '00000000-0000-4000-8000-0000000005d1';
/** backend Load of key 'slot1' (event-triggered). */
export const PERSISTENCE_BACKEND_LOAD = '00000000-0000-4000-8000-0000000005d2';
/** frontend Save of key 'fslot' (input-triggered): its Requests reach POST /api/runtime/persistence. */
export const PERSISTENCE_FRONTEND_SAVE = '00000000-0000-4000-8000-0000000005d3';
/** frontend Load of key 'fslot' (event-triggered). */
export const PERSISTENCE_FRONTEND_LOAD = '00000000-0000-4000-8000-0000000005d4';
export const PERSISTENCE_BACKEND_KEY = 'slot1';
export const PERSISTENCE_FRONTEND_KEY = 'fslot';
/** The Seed value of the row's data column (what the backend Save stores). */
export const PERSISTENCE_SEED_DATA = { hp: 80, name: 'Alice', items: [1, 2.5, 'x'] };

/** A Save / Load Binding a Persistence Host Conformance Vector case names (its Requests' binding_uuid / operation / key). */
export interface IPersistenceVectorBinding {
	readonly binding_uuid: string;
	readonly operation: 'save' | 'load';
	readonly key: string;
}

/** Save / Load E2E (Deploy Configuration.md 7.2 step 13): the Frame Input sequences of /persistence-check and of the backend frames. */
export const PERSISTENCE_LOAD_FRAMES: readonly IRuntimeFrameInput[] = [
	{ time: 1, progress: 0, input: {}, events: [{ key: 'load' }] },
	{ time: 2, progress: 0, input: {}, events: [] },
];
export const PERSISTENCE_SAVE_FRAMES: readonly IRuntimeFrameInput[] = [
	{ time: 1, progress: 0, input: { save: true }, events: [] },
	{ time: 2, progress: 0, input: {}, events: [{ key: 'load' }] },
	{ time: 3, progress: 0, input: {}, events: [] },
	{ time: 4, progress: 0, input: { save: true }, events: [] },
	{ time: 5, progress: 0, input: {}, events: [] },
];

/**
 * Application code of the Save / Load E2E: /persistence-check drives the generated Frontend Runtime Host only (loadFrontendRuntime,
 * step, start / stop); Save / Load go through the generated Frontend Persistence Host. `?mode=load` runs the Load frames, else the
 * Save frames then a Frame Loop (start) until the Load Result arrives. `?user=<name>[&claim=1]` signs in through the Application's
 * own token endpoint (named mode deploy) and passes the token as the request options; the page never names a Persistence Scope.
 */
function persistenceWorkingDirectory(): Record<string, string> {
	return {
		'functions/ui/application/persistence-frames.ts': `// E2E Application code: the explicit Frame Input sequences of /persistence-check.\nexport const loadFrames = ${JSON.stringify(PERSISTENCE_LOAD_FRAMES)};\nexport const saveFrames = ${JSON.stringify(PERSISTENCE_SAVE_FRAMES)};\n`,
		'functions/ui/app/persistence-check/page.tsx': [
			`'use client';`,
			``,
			`import { useEffect, useState } from 'react';`,
			`import { API_BASE } from '../../lib/api';`,
			`import { loadFrontendRuntime } from '../../lib/function-runtime';`,
			`import type { IRuntimeFrameEvent, IRuntimePersistenceDiagnosticEvent } from '../../lib/function-runtime';`,
			`import { loadFrames, saveFrames } from '../../application/persistence-frames';`,
			``,
			`// Load, explicit frames (step), then the Frame Loop (start / stop): Save / Load reach PostgreSQL through the generated API only.`,
			`export default function PersistenceCheck() {`,
			`\tconst [results, setResults] = useState<string>('pending');`,
			`\tuseEffect(() => {`,
			`\t\t(async () => {`,
			`\t\t\tconst params = new URLSearchParams(window.location.search);`,
			`\t\t\tconst user = params.get('user');`,
			`\t\t\tlet init: RequestInit | undefined;`,
			`\t\t\tif (user) {`,
			`\t\t\t\tconst token = await fetch(\`\${API_BASE}/api/application/token?user=\${encodeURIComponent(user)}\${params.get('claim') ? '&claim=1' : ''}\`, { method: 'POST' });`,
			`\t\t\t\tinit = { headers: { Authorization: \`Bearer \${(await token.json()).accessToken}\` } };`,
			`\t\t\t}`,
			`\t\t\tconst host = await loadFrontendRuntime({ init });`,
			`\t\t\tconst diagnostics: IRuntimePersistenceDiagnosticEvent[] = [];`,
			`\t\t\thost.onPersistenceDiagnostic(event => diagnostics.push(event));`,
			`\t\t\tconst initial = host.state;`,
			`\t\t\tconst stepped: unknown[] = [];`,
			`\t\t\tfor (const input of params.get('mode') === 'load' ? loadFrames : saveFrames) {`,
			`\t\t\t\ttry {`,
			`\t\t\t\t\tstepped.push({ ok: true, input, result: await host.step(input), state: host.state });`,
			`\t\t\t\t} catch (error) {`,
			`\t\t\t\t\tstepped.push({ ok: false, input, error: String(error), state: host.state });`,
			`\t\t\t\t}`,
			`\t\t\t}`,
			`\t\t\tawait host.settled();`,
			`\t\t\tconst looped: unknown[] = [];`,
			`\t\t\tif (params.get('mode') !== 'load') {`,
			`\t\t\t\tawait new Promise<void>((resolve, reject) => {`,
			`\t\t\t\t\tconst timer = setTimeout(() => { host.stop(); reject(new Error('the Load Result did not arrive')); }, 20000);`,
			`\t\t\t\t\tconst off = host.onFrame((event: IRuntimeFrameEvent) => {`,
			`\t\t\t\t\t\tlooped.push({ ok: true, input: event.input, result: event.result, state: host.state });`,
			`\t\t\t\t\t\tif (event.input.persistence) { clearTimeout(timer); host.stop(); off(); resolve(); }`,
			`\t\t\t\t\t});`,
			`\t\t\t\t\thost.emit('load');`,
			`\t\t\t\t\thost.start();`,
			`\t\t\t\t});`,
			`\t\t\t}`,
			`\t\t\tsetResults(JSON.stringify({ initial, stepped, looped, diagnostics, browserStorage: { local: localStorage.length, session: sessionStorage.length } }));`,
			`\t\t})().catch(error => setResults(JSON.stringify({ error: String(error) })));`,
			`\t}, []);`,
			`\treturn <pre id="persistence-results">{results}</pre>;`,
			`}`,
			``,
		].join('\n'),
	};
}

/**
 * Application Module (C#) of the named mode deploy: framework BearerToken authentication, an Authorization FallbackPolicy requiring
 * the claim 'persistence' = 'write', the Application's own anonymous token endpoint, and an IPersistenceScopeProvider deciding the
 * Persistence Scope from the authenticated user's name (Core never infers it).
 */
export const PERSISTENCE_NAMED_MODULE_CS = `using System.Security.Claims;
using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.AspNetCore.Authorization;

namespace PrimitiveApplication.Api.Application;

public sealed class E2EUserModule : IApplicationModule
{
	public void ConfigureServices(IServiceCollection services, IConfiguration configuration)
	{
		services.AddAuthentication(BearerTokenDefaults.AuthenticationScheme).AddBearerToken();
		services.AddAuthorization(options => options.FallbackPolicy = new AuthorizationPolicyBuilder().RequireAuthenticatedUser().RequireClaim("persistence", "write").Build());
		services.AddSingleton<IPersistenceScopeProvider, UserScope>();
	}

	public void MapEndpoints(IEndpointRouteBuilder endpoints)
	{
		endpoints.MapPost("/api/application/token", (HttpRequest request) =>
		{
			var claims = new List<Claim> { new(ClaimTypes.Name, request.Query["user"].ToString()) };
			if (request.Query.ContainsKey("claim")) { claims.Add(new Claim("persistence", "write")); }
			return Results.SignIn(new ClaimsPrincipal(new ClaimsIdentity(claims, BearerTokenDefaults.AuthenticationScheme)), authenticationScheme: BearerTokenDefaults.AuthenticationScheme);
		}).AllowAnonymous();
	}
}

/// <summary>The Application decides the scope: the authenticated user's name (none when anonymous).</summary>
public sealed class UserScope : IPersistenceScopeProvider
{
	public string? GetScope(HttpContext context) => context.User.Identity?.IsAuthenticated == true ? context.User.Identity.Name : null;
}
`;

export function persistenceAuthoring(vectorBindings: readonly IPersistenceVectorBinding[] = [], workingDirectoryPaths: readonly string[] = [], contexts: readonly string[] = ['backend', 'frontend']): IBuildAuthoringData {
	const now = () => new Date(NOW);
	const columns = [
		[PERSISTENCE_DATA, 'data', TableColumnKind.Json], [PERSISTENCE_SAVED, 'saved', TableColumnKind.Bool], [PERSISTENCE_LOADED, 'loaded', TableColumnKind.Json],
		[PERSISTENCE_FRONTEND_SAVED, 'fsaved', TableColumnKind.Bool], [PERSISTENCE_FRONTEND_LOADED, 'floaded', TableColumnKind.Json],
	].map(([uuid, columnName, kind], index) => ({ uuid, index, name: columnName, kind: kind as TableColumnKind, not_null: false, writable: true, searchable: false }));
	const at = (column: string) => ({ table_uuid: PERSISTENCE_TABLE, row_uuid: PERSISTENCE_ROW, column_uuid: column });
	const binding = (uuid: string, index: number, fn: string, kind: 'input' | 'event', contexts: string[], key: string, inputs: Record<string, unknown>, target: string) => createFunctionBindingEntry({
		uuid, index, function: { uuid: fn }, constructor: {}, execution: { kind, contexts }, inputs: inputs as IFunctionBindingEntry['inputs'],
		parameters: { key: { source: 'constant', value: key } }, target: { address: at(target), merge: { kind: 'overwrite' } },
	}, undefined, now);
	return {
		tables: [createTableRegistryEntry({ uuid: PERSISTENCE_TABLE, index: 0, schema: LogicalNamespace.Items, name: 'save_check', columns, created_at: NOW })],
		enums: [], relations: [],
		functions: [
			createFunctionRegistryEntry({ uuid: PERSISTENCE_SAVE_FN, ...toFunctionRegistryEntryInput(saveDefinition, 0) }, undefined, now),
			createFunctionRegistryEntry({ uuid: PERSISTENCE_LOAD_FN, ...toFunctionRegistryEntryInput(loadDefinition, 1) }, undefined, now),
		],
		bindings: [
			binding(PERSISTENCE_BACKEND_SAVE, 0, PERSISTENCE_SAVE_FN, 'input', ['backend'], PERSISTENCE_BACKEND_KEY, { data: { source: 'state', address: at(PERSISTENCE_DATA) } }, PERSISTENCE_SAVED),
			binding(PERSISTENCE_BACKEND_LOAD, 1, PERSISTENCE_LOAD_FN, 'event', ['backend'], PERSISTENCE_BACKEND_KEY, {}, PERSISTENCE_LOADED),
			binding(PERSISTENCE_FRONTEND_SAVE, 2, PERSISTENCE_SAVE_FN, 'input', ['frontend'], PERSISTENCE_FRONTEND_KEY, { data: { source: 'state', address: at(PERSISTENCE_DATA) } }, PERSISTENCE_FRONTEND_SAVED),
			binding(PERSISTENCE_FRONTEND_LOAD, 3, PERSISTENCE_LOAD_FN, 'event', ['frontend'], PERSISTENCE_FRONTEND_KEY, {}, PERSISTENCE_FRONTEND_LOADED),
			// Persistence Host Conformance Vectors through the endpoint: the frontend Save / Load Bindings the case's Requests name.
			...vectorBindings.map((vector, i) => vector.operation === 'save'
				? binding(vector.binding_uuid, 4 + i, PERSISTENCE_SAVE_FN, 'input', ['frontend'], vector.key, { data: { source: 'state', address: at(PERSISTENCE_DATA) } }, PERSISTENCE_FRONTEND_SAVED)
				: binding(vector.binding_uuid, 4 + i, PERSISTENCE_LOAD_FN, 'event', ['frontend'], vector.key, {}, PERSISTENCE_FRONTEND_LOADED)),
		].filter(({ execution }) => execution.contexts!.some(context => contexts.includes(context))),
		dependencies: [], renderers: [], rendererBindings: [], assets: [],
		rawData: [{ table_uuid: PERSISTENCE_TABLE, rows: [{ uuid: PERSISTENCE_ROW, values: { [PERSISTENCE_DATA]: PERSISTENCE_SEED_DATA, [PERSISTENCE_SAVED]: false, [PERSISTENCE_FRONTEND_SAVED]: false } }] }],
		workingDirectoryPaths: [...workingDirectoryPaths], executorCatalog: createFunctionPrimitiveExecutorCatalog(),
	};
}

/**
 * The Application Output (+ Deploy Scaffold) of the Save / Load fixture: Save / Load Bindings in the backend Context (bound to the
 * backend Runtime Instances) and in the frontend Context (served by POST /api/runtime/persistence), or only those of `contexts`.
 * path -> content.
 */
export function buildPersistenceFiles(vectorBindings: readonly IPersistenceVectorBinding[] = [], applicationCode = false, contexts?: readonly string[]): Record<string, string> {
	const sources = applicationCode ? persistenceWorkingDirectory() : {};
	const configuration = {
		build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT,
		runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
		seed_data: { include: true, raw_data: { tables: [PERSISTENCE_TABLE], exclude_rows: [] } },
		include: { assets: [], functions: Object.keys(sources).sort(), scripts: [], config: [] },
		output_path: 'build/out',
		deploy: { template_id: BUILTIN_DEPLOY_TEMPLATE_ID, host: 'linux' },
	};
	const data = persistenceAuthoring(vectorBindings, Object.keys(sources).sort(), contexts);
	const baseline = prepareSchemaRelease(undefined, createSchemaSnapshot(data.tables, data.enums), { mode: SchemaReleaseRecordMode.Build }, { uuid: '00000000-0000-4000-8000-0000000005e1', createdAt: '2026-12-16T00:00:00.000Z' }).release;
	const { result, scaffold } = projectDeployScaffold({ ...data, schemaReleases: [baseline], latestSchemaRelease: baseline }, configuration, createDeployTemplateRegistry(), []);
	const files: Record<string, string> = {};
	for (const file of [...result.webProgram.files, ...result.postgresql.files, ...scaffold.files]) {
		files[file.path] = file.content;
	}
	for (const file of result.webProgram.application) {
		files[file.path] = (sources as Record<string, string>)[file.source];
	}
	return files;
}

/** The adopted Compose YAML of a Build's files (the Scaffold's compose.yml). */
export function persistenceComposeFile(files: Record<string, string>): string {
	return Object.keys(files).find(path => /^compose(-\d+)?\.yml$/.test(path))!;
}

/**
 * Editor Preview reference of the Save / Load E2E: the Editor Runtime (runtime.execution-plan + runtime.loop) driven by the Editor
 * Preview Persistence Host (runtimePersistenceHost.ts, application mode) on `database` (an Editor project.sqlite Save Data schema,
 * 001_savedata.sql). Each run is a new Runtime (Initial State from `rows`) over the same Storage, as each page load / API start of
 * the generated Application is. Returns per run the Initial State and the compared frames.
 */
export async function editorPersistenceRuns(context: 'frontend' | 'backend', rows: Readonly<Record<string, readonly Record<string, unknown>[]>>, runs: readonly (readonly unknown[])[], database: Pick<IProjectSqliteDatabase, 'transaction'>): Promise<{ readonly initial: IComparedFrame['state']; readonly frames: IComparedFrame[] }[]> {
	const data = persistenceAuthoring();
	const bindings = data.bindings.filter(binding => (binding.execution.contexts as readonly string[] | undefined)?.includes(context));
	const results: { initial: IComparedFrame['state']; frames: IComparedFrame[] }[] = [];
	for (const frames of runs) {
		const state = createRuntimeState();
		const table = data.tables[0];
		const row = (rows[PERSISTENCE_TABLE] ?? []).find(candidate => candidate.uuid === PERSISTENCE_ROW);
		if (!row) {
			throw new Error('Editor Runtime reference: the save_check row was not read');
		}
		setRuntimeEntity(state, PERSISTENCE_TABLE, PERSISTENCE_ROW, Object.fromEntries(table.columns.filter(column => Object.prototype.hasOwnProperty.call(row, column.name)).map(column => [column.uuid, structuredClone(row[column.name])])));
		const plan = buildRuntimeExecutionPlan(state, { functions: data.functions, bindings, dependencies: [], tables: data.tables, catalog: data.executorCatalog });
		const host = new RuntimePersistenceHost(new RuntimeLoop(state, plan), database);
		const initial = comparableFrame(false, undefined, editorSnapshot(host.loop.state)).state;
		const compared: IComparedFrame[] = [];
		for (const input of frames) {
			try {
				const result = await host.step(structuredClone(input) as IRuntimeFrameInput);
				compared.push(comparableFrame(true, structuredClone({
					executed: [...result.executed],
					targets: [...result.targets].map(([key, value]) => { const [table_uuid, row_uuid, column_uuid] = key.split('/'); return { table_uuid, row_uuid, column_uuid, value }; }),
					persistence: result.persistence.map(request => ({ ...request })),
					diagnostics: result.diagnostics.map(diagnostic => ({ ...diagnostic })),
				}), editorSnapshot(host.loop.state)));
			} catch {
				compared.push(comparableFrame(false, undefined, editorSnapshot(host.loop.state)));
			}
		}
		results.push({ initial, frames: compared });
	}
	return results;
}

// #endregion

// #region Editor Runtime reference (Generated Function Runtime verification)

/** One frame as compared: Frame Result + Next State (entities sorted by row, function outputs), or a frame reject. */
export interface IComparedFrame {
	readonly ok: boolean;
	readonly result?: { readonly executed: readonly string[]; readonly targets: readonly unknown[]; readonly persistence: readonly unknown[]; readonly diagnostics: readonly unknown[] };
	readonly state: { readonly entities: readonly unknown[]; readonly functions: Readonly<Record<string, unknown>> };
}

const byKey = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

/** The comparable part of a Frame Result (targets by address) and of a Runtime State (entities by row, without time / input). */
export function comparableFrame(ok: boolean, result: any, state: any): IComparedFrame {
	const key = (t: any) => `${t.table_uuid}/${t.row_uuid}/${t.column_uuid}`;
	return {
		ok,
		...(ok ? { result: { executed: [...result.executed], targets: [...result.targets].sort((a, b) => byKey(key(a), key(b))), persistence: [...result.persistence], diagnostics: [...result.diagnostics] } } : {}),
		state: { entities: [...state.entities].sort((a: any, b: any) => byKey(a.row_uuid, b.row_uuid)), functions: state.functions },
	};
}

export function editorSnapshot(state: IRuntimeState): { entities: unknown[]; functions: Record<string, unknown> } {
	const functions: Record<string, unknown> = {};
	for (const [uuid, slot] of state.functions) {
		if (slot.output !== undefined) {
			functions[uuid] = slot.output;
		}
	}
	return structuredClone({ entities: [...state.entities].map(([row_uuid, entity]) => ({ table_uuid: entity.table_uuid, row_uuid, properties: Object.fromEntries(entity.properties) })), functions });
}

/**
 * The Editor Runtime (runtime.execution-plan + runtime.loop, the Editor Preview semantics) over the Bindings of `context` and the
 * dependencies between them, with the Initial State built from `rows` (table uuid -> rows as the generated Table read API returns
 * them, keyed by column name) for the rows those Bindings address (frontend: and the rows the Renderer Bindings address), then the
 * Frame Input sequence `frames`.
 */
export function editorRuntimeFrames(vectors: Readonly<Record<string, readonly IVectorCase[]>>, context: 'frontend' | 'backend', rows: Readonly<Record<string, readonly Record<string, unknown>[]>>, frames: readonly unknown[]): { readonly plan: readonly string[]; readonly initial: IComparedFrame['state']; readonly frames: readonly IComparedFrame[] } {
	const data = authoring(vectors);
	const bindings: IFunctionBindingEntry[] = data.bindings.filter(binding => (binding.execution.contexts as readonly string[] | undefined)?.includes(context));
	const included = new Set(bindings.map(binding => binding.uuid));
	const dependencies = data.dependencies.filter(dependency => included.has(dependency.target_binding.uuid));
	const addressed = new Set<string>();
	for (const binding of bindings) {
		for (const argument of [...Object.values(binding.inputs), ...Object.values(binding.parameters)]) {
			if (argument.source === 'state' && argument.address) {
				addressed.add(`${argument.address.table_uuid}/${argument.address.row_uuid}`);
			}
		}
		addressed.add(`${binding.target.address.table_uuid}/${binding.target.address.row_uuid}`);
	}
	// 31. Renderer Library Integration: the frontend Initial State also holds the rows the Renderer Bindings address.
	if (context === 'frontend') {
		for (const binding of data.rendererBindings) {
			for (const value of Object.values(binding.bindings)) {
				const address = (value as { readonly address?: { readonly table_uuid: string; readonly row_uuid: string } }).address;
				if (address) {
					addressed.add(`${address.table_uuid}/${address.row_uuid}`);
				}
			}
		}
	}
	const state = createRuntimeState();
	for (const key of [...addressed].sort()) {
		const [tableUuid, rowUuid] = key.split('/');
		const table = data.tables.find(candidate => candidate.uuid === tableUuid)!;
		const row = (rows[tableUuid] ?? []).find(candidate => candidate.uuid === rowUuid);
		if (!row) {
			throw new Error(`Editor Runtime reference: row '${rowUuid}' of table '${table.name}' was not read`);
		}
		setRuntimeEntity(state, tableUuid, rowUuid, Object.fromEntries(table.columns.filter(column => Object.prototype.hasOwnProperty.call(row, column.name)).map(column => [column.uuid, structuredClone(row[column.name])])));
	}
	const plan = buildRuntimeExecutionPlan(state, { functions: data.functions, bindings, dependencies, tables: data.tables, catalog: data.executorCatalog });
	const loop = new RuntimeLoop(state, plan);
	const initial = comparableFrame(false, undefined, editorSnapshot(loop.state)).state;
	const results = frames.map(input => {
		try {
			const result = loop.step(structuredClone(input) as IRuntimeFrameInput);
			const generated = {
				executed: [...result.executed],
				targets: [...result.targets].map(([key, value]) => {
					const [table_uuid, row_uuid, column_uuid] = key.split('/');
					return { table_uuid, row_uuid, column_uuid, value };
				}),
				persistence: result.persistence.map(request => ({ ...request })),
				diagnostics: result.diagnostics.map(diagnostic => ({ ...diagnostic })),
			};
			return comparableFrame(true, structuredClone(generated), editorSnapshot(loop.state));
		} catch {
			return comparableFrame(false, undefined, editorSnapshot(loop.state));
		}
	});
	return { plan: plan.map(step => step.binding.uuid), initial, frames: results };
}

// #endregion

// #region Renderer fixture (build.renderer-library-integration, Deploy Configuration.md 7.2 step 14)

/** Renderer fixture (App Editer.md 31. Renderer Library Integration): one row feeding Gauge / Text / Sprite and an Application Renderer. */
export const RENDER_TABLE = '00000000-0000-4000-8000-0000000007a1';
export const RENDER_ROW = '00000000-0000-4000-8000-0000000007b1';
const RENDER_GAUGE_VALUE = '00000000-0000-4000-8000-0000000007c1';
const RENDER_CAPTION = '00000000-0000-4000-8000-0000000007c2';
const RENDER_POS_X = '00000000-0000-4000-8000-0000000007c3';
const RENDER_POS_Y = '00000000-0000-4000-8000-0000000007c4';
const RENDER_SCALE = '00000000-0000-4000-8000-0000000007c5';
const RENDER_VISIBLE = '00000000-0000-4000-8000-0000000007c6';
const RENDER_HIDDEN = '00000000-0000-4000-8000-0000000007c7';
const RENDER_FN = '00000000-0000-4000-8000-0000000007f1';
const RENDER_BOOST = '00000000-0000-4000-8000-0000000007d1';
const RENDER_MOVE = '00000000-0000-4000-8000-0000000007d2';
const RENDER_ZOOM = '00000000-0000-4000-8000-0000000007d3';
const GAUGE_RENDERER = '00000000-0000-4000-8000-0000000007e1';
const TEXT_RENDERER = '00000000-0000-4000-8000-0000000007e2';
const HERO_RENDERER = '00000000-0000-4000-8000-0000000007e3';
const BADGE_RENDERER = '00000000-0000-4000-8000-0000000007e4';
export const RENDER_GAUGE_BINDING = '00000000-0000-4000-8000-0000000007e5';
export const RENDER_TEXT_BINDING = '00000000-0000-4000-8000-0000000007e6';
export const RENDER_HERO_BINDING = '00000000-0000-4000-8000-0000000007e7';
export const RENDER_GHOST_BINDING = '00000000-0000-4000-8000-0000000007e8';
export const RENDER_BADGE_BINDING = '00000000-0000-4000-8000-0000000007e9';
/** The Core Renderer Bindings (drawn by the Editor Preview and by the generated Renderer Canvas), in Definition order. */
export const RENDER_CORE_BINDINGS: readonly string[] = [RENDER_GAUGE_BINDING, RENDER_TEXT_BINDING, RENDER_HERO_BINDING, RENDER_GHOST_BINDING];
export const RENDER_SEED = { gauge_value: 0.4, caption: 'hello renderer', pos_x: 40, pos_y: -20, scale: 1.5, visible: true, hidden: false };
/** The Application Renderer executor (not a Core executor): drawn by ui/application/renderers.tsx. */
export const APPLICATION_RENDERER_EXECUTOR = 'Badge';

/** The explicit frame of /renderer-check (Runtime State change through the input-triggered Bindings). */
export const RENDER_STEP_FRAME = { time: 1, progress: 0, input: { boost: 0.75, move: -60, zoom: 0.5 }, events: [] as unknown[] };
/** setInput('boost', 1.5) then a Frame Loop (start / stop): the frames carry the input snapshot below. */
export const RENDER_LOOP_INPUT = { boost: 1.5, move: -60, zoom: 0.5 };

const SPRITE_CONTRACT_INPUTS = [{ name: 'position_x', kind: 'double' }, { name: 'position_y', kind: 'double' }, { name: 'scale', kind: 'double' }, { name: 'visible', kind: 'bool' }, { name: 'asset', kind: 'asset' }];

/** The Application Renderer variants of ui/application/renderers.tsx: the normal one, a Core-name registration, none for Badge. */
export type RendererApplicationVariant = 'normal' | 'core-registration' | 'missing-executor';

function rendererApplicationRenderers(variant: RendererApplicationVariant): string {
	const badge = `\t${APPLICATION_RENDERER_EXECUTOR}: ({ renderer, values }) => <strong data-badge={renderer.name}>{\`badge:\${String(values['value'])}\`}</strong>,`;
	const gauge = `\tGauge: ({ values }) => <meter value={Number(values['value'] ?? 0)} />,`;
	return [
		`import type { RendererComponent, RendererErrorListener } from '../lib/renderers';`,
		'',
		'// E2E Application code: the Application Renderers of the fixture (Core executors come from the generated Renderer Library).',
		'export const rendererComponents: Record<string, RendererComponent> = {',
		...(variant === 'missing-executor' ? [] : [badge]),
		...(variant === 'core-registration' ? [gauge] : []),
		'};',
		'',
		'// Renderer errors notified to the Application (31. Application Contract: onRendererError(binding uuid, executor, reason)).',
		'export const onRendererError: RendererErrorListener = (binding_uuid, executor, reason) => {',
		'\tconst errors = ((globalThis as unknown as { __paeRendererErrors?: unknown[] }).__paeRendererErrors ??= []);',
		'\terrors.push({ binding_uuid, executor, reason });',
		'};',
		'',
	].join('\n');
}

function rendererWorkingDirectory(variant: RendererApplicationVariant): Record<string, string> {
	return {
		'functions/ui/application/renderers.tsx': rendererApplicationRenderers(variant),
		// The Application page drives only the generated Frontend Runtime Host and draws the generated RendererCanvas.
		'functions/ui/app/renderer-check/page.tsx': [
			`'use client';`,
			'',
			`import { useEffect, useState } from 'react';`,
			`import { loadFrontendRuntime, type FrontendRuntimeHost } from '../../lib/function-runtime';`,
			`import { RendererCanvas } from '../../lib/renderers';`,
			'',
			'// The harness drives frames through window.__paeRuntime (the Host contract: step / setInput / start / stop).',
			'export default function RendererCheck() {',
			'\tconst [host, setHost] = useState<FrontendRuntimeHost>();',
			'\tconst [error, setError] = useState<string>();',
			'\tuseEffect(() => {',
			'\t\tloadFrontendRuntime().then(loaded => {',
			'\t\t\t(window as unknown as { __paeRuntime?: FrontendRuntimeHost }).__paeRuntime = loaded;',
			'\t\t\tsetHost(loaded);',
			'\t\t}, reason => setError(String(reason)));',
			'\t}, []);',
			'\tif (error !== undefined) {',
			'\t\treturn <p id="renderer-load-error">{error}</p>;',
			'\t}',
			'\treturn host ? <section id="renderer-check"><RendererCanvas host={host} /></section> : <p id="renderer-loading">loading</p>;',
			'}',
			'',
		].join('\n'),
	};
}

export interface IRendererAuthoringOptions {
	/** Overrides of the renderer_registry inputs per executor (Build reject: incompatible renderer contract). */
	readonly inputs?: Readonly<Record<string, readonly { name: string; kind: string }[]>>;
	/** The Asset bound to the hero Sprite (Build reject: missing Asset / incompatible kind). */
	readonly heroAsset?: string;
}

function rendererAuthoring(options: IRendererAuthoringOptions = {}, workingDirectoryPaths: readonly string[] = []): IBuildAuthoringData {
	const now = () => new Date(NOW);
	const column = (uuid: string, index: number, name: string, kind: TableColumnKind) => ({ uuid, index, name, kind, not_null: false, writable: true, searchable: false });
	const table = createTableRegistryEntry({
		uuid: RENDER_TABLE, index: 0, schema: LogicalNamespace.Items, name: 'render_check', created_at: NOW, columns: [
			column(RENDER_GAUGE_VALUE, 0, 'gauge_value', TableColumnKind.Double), column(RENDER_CAPTION, 1, 'caption', TableColumnKind.Text),
			column(RENDER_POS_X, 2, 'pos_x', TableColumnKind.Double), column(RENDER_POS_Y, 3, 'pos_y', TableColumnKind.Double),
			column(RENDER_SCALE, 4, 'scale', TableColumnKind.Double), column(RENDER_VISIBLE, 5, 'visible', TableColumnKind.Bool),
			column(RENDER_HIDDEN, 6, 'hidden', TableColumnKind.Bool),
		],
	});
	const at = (column_uuid: string) => ({ address: { table_uuid: RENDER_TABLE, row_uuid: RENDER_ROW, column_uuid } });
	// Input-triggered Linear (a = 1, b = 0) Bindings in the frontend Context: input -> render_check column (overwrite).
	const inputBinding = (uuid: string, index: number, key: string, column_uuid: string) => createFunctionBindingEntry({
		uuid, index, function: { uuid: RENDER_FN }, constructor: {}, execution: { kind: 'input', contexts: ['frontend'] },
		inputs: { x: { source: 'input', key } }, target: { address: at(column_uuid).address, merge: { kind: 'overwrite' } },
	}, undefined, now);
	const inputs = (executor: string, fallback: readonly { name: string; kind: string }[]) => [...(options.inputs?.[executor] ?? fallback)];
	return {
		tables: [table],
		enums: [],
		relations: [],
		functions: [createFunctionRegistryEntry({ uuid: RENDER_FN, ...toFunctionRegistryEntryInput(linearDefinition, 0) }, undefined, now)],
		bindings: [inputBinding(RENDER_BOOST, 0, 'boost', RENDER_GAUGE_VALUE), inputBinding(RENDER_MOVE, 1, 'move', RENDER_POS_X), inputBinding(RENDER_ZOOM, 2, 'zoom', RENDER_SCALE)],
		dependencies: [],
		renderers: [
			createRendererRegistryEntry({ uuid: GAUGE_RENDERER, index: 0, name: 'gauge', executor: 'Gauge', inputs: inputs('Gauge', [{ name: 'value', kind: 'double' }]) }, undefined, now),
			createRendererRegistryEntry({ uuid: TEXT_RENDERER, index: 1, name: 'caption', executor: 'Text', inputs: inputs('Text', [{ name: 'value', kind: 'text' }]) }, undefined, now),
			createRendererRegistryEntry({ uuid: HERO_RENDERER, index: 2, name: 'hero', executor: 'Sprite', inputs: inputs('Sprite', SPRITE_CONTRACT_INPUTS) }, undefined, now),
			createRendererRegistryEntry({ uuid: BADGE_RENDERER, index: 3, name: 'badge', executor: APPLICATION_RENDERER_EXECUTOR, inputs: [{ name: 'value', kind: 'text' }] }, undefined, now),
		],
		rendererBindings: [
			createRendererBindingEntry({ uuid: RENDER_GAUGE_BINDING, renderer: { uuid: GAUGE_RENDERER }, bindings: { value: at(RENDER_GAUGE_VALUE) } }, undefined, now),
			createRendererBindingEntry({ uuid: RENDER_TEXT_BINDING, renderer: { uuid: TEXT_RENDERER }, bindings: { value: at(RENDER_CAPTION) } }, undefined, now),
			createRendererBindingEntry({
				uuid: RENDER_HERO_BINDING, renderer: { uuid: HERO_RENDERER },
				bindings: { position_x: at(RENDER_POS_X), position_y: at(RENDER_POS_Y), scale: at(RENDER_SCALE), visible: at(RENDER_VISIBLE), asset: { asset_uuid: options.heroAsset ?? ASSET_HERO } },
			}, undefined, now),
			createRendererBindingEntry({ uuid: RENDER_GHOST_BINDING, renderer: { uuid: HERO_RENDERER }, bindings: { visible: at(RENDER_HIDDEN), asset: { asset_uuid: ASSET_HERO_UI } } }, undefined, now),
			createRendererBindingEntry({ uuid: RENDER_BADGE_BINDING, renderer: { uuid: BADGE_RENDERER }, bindings: { value: at(RENDER_CAPTION) } }, undefined, now),
		],
		assets: fixtureAssets(),
		assetFiles: new Map<string, IBuildAssetFile>(Object.entries(ASSET_SOURCES).map(([path, bytes]) => [path, { state: BuildAssetFileState.File, bytes }])),
		rawData: [{
			table_uuid: RENDER_TABLE, rows: [{
				uuid: RENDER_ROW, values: {
					[RENDER_GAUGE_VALUE]: RENDER_SEED.gauge_value, [RENDER_CAPTION]: RENDER_SEED.caption, [RENDER_POS_X]: RENDER_SEED.pos_x, [RENDER_POS_Y]: RENDER_SEED.pos_y,
					[RENDER_SCALE]: RENDER_SEED.scale, [RENDER_VISIBLE]: RENDER_SEED.visible, [RENDER_HIDDEN]: RENDER_SEED.hidden,
				},
			}],
		}],
		workingDirectoryPaths: [...workingDirectoryPaths],
		executorCatalog: createFunctionPrimitiveExecutorCatalog(),
	};
}

function rendererConfiguration(paths: readonly string[], assets: readonly string[] = SELECTED_ASSETS): Record<string, unknown> {
	return {
		build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT,
		runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
		seed_data: { include: true, raw_data: { tables: [RENDER_TABLE], exclude_rows: [] } },
		include: { assets: [...assets], functions: [...paths].sort(), scripts: [], config: [] },
		output_path: 'build/out',
		deploy: { template_id: BUILTIN_DEPLOY_TEMPLATE_ID, host: 'linux' },
	};
}

function rendererBuild(options: IRendererAuthoringOptions, variant: RendererApplicationVariant, assets?: readonly string[]) {
	const sources = rendererWorkingDirectory(variant);
	const paths = Object.keys(sources).sort();
	const data = rendererAuthoring(options, paths);
	const baseline = prepareSchemaRelease(undefined, createSchemaSnapshot(data.tables, data.enums), { mode: SchemaReleaseRecordMode.Build }, { uuid: '00000000-0000-4000-8000-0000000007ff', createdAt: '2026-12-16T00:00:00.000Z' }).release;
	return { sources, ...projectDeployScaffold({ ...data, schemaReleases: [baseline], latestSchemaRelease: baseline }, rendererConfiguration(paths, assets), createDeployTemplateRegistry(), []) };
}

/**
 * The Application Output (+ Deploy Scaffold + Application code) of the Renderer fixture: path -> content, the Asset Resources
 * (path -> bytes) and the Build Log notes of the Renderer Library Integration.
 */
export function buildRendererFiles(variant: RendererApplicationVariant = 'normal'): { files: Record<string, string>; assets: Record<string, Uint8Array>; buildLog: readonly string[] } {
	const { sources, result, scaffold } = rendererBuild({}, variant);
	const files: Record<string, string> = {};
	for (const file of [...result.webProgram.files, ...result.postgresql.files, ...scaffold.files]) {
		files[file.path] = file.content;
	}
	for (const file of result.webProgram.application) {
		files[file.path] = (sources as Record<string, string>)[file.source];
	}
	const assets: Record<string, Uint8Array> = {};
	for (const file of result.webProgram.assets) {
		assets[file.path] = file.bytes;
	}
	const data = rendererAuthoring({}, Object.keys(sources));
	return { files, assets, buildLog: rendererBuildLogNotes(data.renderers, data.rendererBindings) };
}

/**
 * Build rejects of the Renderer Library Integration (Renderer Validate / Asset Validate): each case -> the BuildValidationError stage
 * and message, or 'accepted' when the Build did not reject.
 */
export function rendererBuildRejects(): Readonly<Record<string, { readonly stage?: string; readonly message: string }>> {
	const cases: Record<string, () => unknown> = {
		'missing Asset (not in the Asset Registry)': () => rendererBuild({ heroAsset: ASSET_UNKNOWN }, 'normal'),
		'missing Asset (not in include.assets)': () => rendererBuild({}, 'normal', [ASSET_HERO_UI]),
		'incompatible Asset kind (Sprite bound to kind other)': () => rendererBuild({ heroAsset: ASSET_UNSELECTED }, 'normal', [...SELECTED_ASSETS, ASSET_UNSELECTED]),
		'incompatible executor (Gauge renderer_registry inputs differ from the Renderer Contract)': () => rendererBuild({ inputs: { Gauge: [{ name: 'value', kind: 'text' }] } }, 'normal'),
		'incompatible executor (Sprite renderer_registry without the Contract inputs)': () => rendererBuild({ inputs: { Sprite: [{ name: 'asset', kind: 'asset' }, { name: 'position_x', kind: 'double' }, { name: 'position_y', kind: 'double' }, { name: 'scale', kind: 'double' }, { name: 'visible', kind: 'bool' }, { name: 'tint', kind: 'text' }] } }, 'normal'),
	};
	const results: Record<string, { stage?: string; message: string }> = {};
	for (const [name, run] of Object.entries(cases)) {
		try {
			run();
			results[name] = { message: 'accepted' };
		} catch (error) {
			results[name] = error instanceof BuildValidationError ? { stage: error.stage, message: error.message } : { message: String(error) };
		}
	}
	return results;
}

/** One drawn Renderer Binding as compared (Presentation semantics; pixel exactness is not required). */
export interface IRendererCanvasSemantics {
	readonly binding_uuid: string;
	readonly executor: string;
	readonly visible: boolean;
	readonly placement: { readonly x: number; readonly y: number; readonly scale: number };
	readonly gauge_ratio?: number;
	readonly text?: string;
	/** Sprite: the Asset image (Editor: the Working Directory source; generated: the resolveAsset url). */
	readonly image?: string;
}

/**
 * Editor Preview reference: the Editor Runtime (runtime.execution-plan + runtime.loop) over the frontend Bindings with the Initial
 * State built from `rows` (as the generated Table read API returns them), the Frame Input sequence `frames`, then the Debug Viewer
 * Application Canvas (Renderer Runtime with the Primitive Renderer Catalog -> layoutDebugCanvas, identity camera). The Editor Preview
 * Loads Core Renderers only (an Application Renderer executor is a Runtime Load reject), so the Core Renderer Bindings are drawn.
 * The Sprite image is the Asset's Working Directory source (the Editor's Host resolved Resource).
 */
export function editorRendererCanvas(rows: Readonly<Record<string, readonly Record<string, unknown>[]>>, frames: readonly unknown[]): readonly IRendererCanvasSemantics[] {
	const data = rendererAuthoring();
	const state = createRuntimeState();
	const table = data.tables[0];
	const row = (rows[RENDER_TABLE] ?? []).find(candidate => candidate.uuid === RENDER_ROW);
	if (!row) {
		throw new Error('Editor Preview reference: the render_check row was not read');
	}
	setRuntimeEntity(state, RENDER_TABLE, RENDER_ROW, Object.fromEntries(table.columns.filter(column => Object.prototype.hasOwnProperty.call(row, column.name)).map(column => [column.uuid, structuredClone(row[column.name])])));
	const plan = buildRuntimeExecutionPlan(state, { functions: data.functions, bindings: data.bindings, dependencies: [], tables: data.tables, catalog: data.executorCatalog });
	const loop = new RuntimeLoop(state, plan);
	const core = data.rendererBindings.filter(binding => RENDER_CORE_BINDINGS.includes(binding.uuid));
	const rendering = RendererRuntime.build(state, { renderers: data.renderers, bindings: core, tables: data.tables, assets: data.assets, catalog: createPrimitiveRendererExecutorCatalog() })
		.withAssetResources(new Map(data.assets.map(asset => [asset.uuid, asset.source])));
	for (const frame of frames) {
		loop.step(structuredClone(frame) as IRuntimeFrameInput);
	}
	const items = rendering.project().map(projection => ({ ...projection, entities: [] }));
	return layoutDebugCanvas({ camera: rendererCanvas.identityCamera, items }).map(item => {
		const placement = { x: item.left - debugCanvasViewport.width / 2, y: item.top - debugCanvasViewport.height / 2, scale: item.scale };
		const base = { binding_uuid: item.binding_uuid, executor: item.executor, visible: item.visible, placement };
		switch (item.kind) {
			case 'gauge': return { ...base, gauge_ratio: item.gauge, text: item.text };
			case 'text': return { ...base, text: item.text };
			default: return { ...base, ...(item.image === undefined ? {} : { image: item.image }) };
		}
	});
}

// #endregion
