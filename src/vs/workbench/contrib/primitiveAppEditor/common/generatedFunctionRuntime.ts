/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Generated Function Runtime integration (build.generated-runtime-integration)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Generated Function Runtime)
 *  Boundary: App Editer.md (22. Runtime Contract, 24. Runtime State, 31. Primitive Library Integration,
 *  31. Application Code Integration)
 *  Backend Persistence Host / Persistence endpoint (build.persistence-host-backend): App Editer.md (31. Persistence Host:
 *  Backend Persistence Host, Frontend Persistence Host endpoint, Persistence Scope); boundary 22. Persistence Request,
 *  22. Persistence Result Reflection, 32. Application Responsibility
 *  Frontend Persistence Host (build.persistence-host-frontend): App Editer.md (31. Persistence Host: Frontend Persistence Host)
 *--------------------------------------------------------------------------------------------*/

import { bindingsInContext, IResolvedBindingExecution } from './primitiveLibraryIntegration.js';
import { IRuntimeLibraryResource, runtimeLibraryResources } from './runtimeLibrary/runtimeLibraryResources.js';

/**
 * ```text
 * PostgreSQL Web Application Output
 *   frontend = ui/lib/runtime/   typescript Runtime Library   (a Binding whose contexts include frontend is in the Build)
 *              ui/application.definition.json                 the Definition the UI holds (Load builds the frontend Plan from it)
 *              ui/lib/function-runtime.ts                     Frontend Runtime Host (generated): loadFrontendRuntime()
 *   backend  = api/RuntimeCore/  csharp Runtime Library       (a Binding whose contexts include backend is in the Build)
 *              api/BackendRuntime.cs                          Backend Runtime Host (generated): Load at startup, default Instance,
 *                                                             POST /api/runtime/frame, GET /api/runtime/state (Program.cs)
 *   persistence (a Save / Load Binding is in the Build, 31. Persistence Host)
 *            = api/PersistenceHost/ PostgreSQL Persistence Host (Library Resource csharpPersistenceHost/, Npgsql)
 *              api/RuntimePersistence.cs                      IPersistenceScopeProvider, Persistence Scope Mode, endpoint validation
 *              backend Save / Load  -> every backend Runtime Instance is bound to the Persistence Host
 *              frontend Save / Load -> POST /api/runtime/persistence (Program.cs); ui/lib/function-runtime.ts binds the
 *                                      Frontend Runtime Host to it (Runtime Library persistence.ts, transport = fetch)
 * ```
 *
 * The Library sources are copied verbatim from the Runtime Library Resource; the generated Hosts only read the Definition /
 * Initial State, hand them to the Library Load and drive frames. With Renderer Bindings (31. Renderer Library Integration) the
 * frontend Runtime is emitted even without a frontend Function Binding (empty Plan) and its Initial State includes the Renderer rows. No Execution Plan, Source Resolve or Target Merge is generated
 * as code: the Plan is built by the Library at Load from `application.definition.json`.
 */

/** Output area of the typescript Runtime Library inside the Next.js UI project. */
export const RUNTIME_LIBRARY_UI_DIRECTORY = 'ui/lib/runtime/';
/** Output area of the csharp Runtime Library inside the ASP.NET Core project. */
export const RUNTIME_LIBRARY_API_DIRECTORY = 'api/RuntimeCore/';
/** The Application Definition the generated UI holds (a copy of the Output's `application.definition.json`). */
export const RUNTIME_UI_DEFINITION_FILE = 'ui/application.definition.json';
/** Frontend Runtime Host module (generated). */
export const FRONTEND_RUNTIME_HOST_FILE = 'ui/lib/function-runtime.ts';
/** Backend Runtime Host (generated). */
export const BACKEND_RUNTIME_HOST_FILE = 'api/BackendRuntime.cs';
/** Output area of the PostgreSQL Persistence Host (Library Resource csharpPersistenceHost/) inside the ASP.NET Core project. */
export const PERSISTENCE_HOST_API_DIRECTORY = 'api/PersistenceHost/';
/** Persistence integration of the generated API (generated): Persistence Scope provider contract, scope resolution, endpoint validation. */
export const RUNTIME_PERSISTENCE_FILE = 'api/RuntimePersistence.cs';
/** The Frontend Persistence Host endpoint of the generated API. */
export const RUNTIME_PERSISTENCE_ENDPOINT = '/api/runtime/persistence';

/** One generated file of the Runtime integration, relative to the web program projection root. */
export interface IGeneratedRuntimeFile {
	readonly path: string;
	readonly content: string;
}

/** Which Execution Context Runtimes the Output carries. */
export interface IGeneratedRuntimeContexts {
	readonly frontend: boolean;
	readonly backend: boolean;
}

/** A Context has a generated Runtime when a Binding whose `execution.contexts` include it is in the Build. */
export function generatedRuntimeContexts(resolved: readonly IResolvedBindingExecution[]): IGeneratedRuntimeContexts {
	return Object.freeze({ frontend: bindingsInContext(resolved, 'frontend').length > 0, backend: bindingsInContext(resolved, 'backend').length > 0 });
}

/** Which Execution Contexts have a Save / Load Binding (17. Persistence Primitive) in the Build, i.e. need a Persistence Host. */
export function generatedPersistenceContexts(resolved: readonly IResolvedBindingExecution[]): IGeneratedRuntimeContexts {
	const persistence = (context: string) => bindingsInContext(resolved, context).some(binding => binding.executor === 'Save' || binding.executor === 'Load');
	return Object.freeze({ frontend: persistence('frontend'), backend: persistence('backend') });
}

/** The Runtime Library sources of `language`, copied verbatim into `directory` (file name kept, sorted by path). */
export function projectRuntimeLibraryFiles(language: 'typescript' | 'csharp' | 'csharpPersistenceHost', directory: string, resources: readonly IRuntimeLibraryResource[] = runtimeLibraryResources): readonly IGeneratedRuntimeFile[] {
	return Object.freeze(resources
		.filter(resource => resource.language === language)
		.map(resource => Object.freeze({ path: `${directory}${resource.path.slice(resource.path.lastIndexOf('/') + 1)}`, content: resource.content }))
		.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** The executors used in `context`, sorted, each with the file name (no extension) of its Library implementation. */
function usedExecutors(resolved: readonly IResolvedBindingExecution[], context: string): readonly { readonly executor: string; readonly file: string }[] {
	const used = new Map<string, string>();
	for (const binding of bindingsInContext(resolved, context)) {
		const path = binding.contexts.find(candidate => candidate.context === context)!.implementation.path;
		used.set(binding.executor, path.slice(path.lastIndexOf('/') + 1).replace(/\.(ts|cs)$/, ''));
	}
	return [...used].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([executor, file]) => ({ executor, file }));
}

// #region Frontend Runtime Host

/**
 * The Frontend Persistence Host transport of the generated UI (31. Persistence Host: Frontend Persistence Host): one batch per call,
 * POST /api/runtime/persistence with the Application's request options (its credentials / authorization headers, never a scope);
 * a transport failure or a 4xx / 5xx rejects, which the Runtime Library turns into failed Results + a Diagnostic.
 */
const FRONTEND_PERSISTENCE_TRANSPORT = [
	'',
	'/** POST /api/runtime/persistence: the Storage Operation of the generated API (PostgreSQL). The browser never stores Save Data itself. */',
	'function persistenceTransport(init: RequestInit | undefined): IRuntimePersistenceTransport {',
	'\treturn {',
	'\t\tasync send(requests) {',
	'\t\t\tconst headers = new Headers(init?.headers);',
	'\t\t\theaders.set(\'content-type\', \'application/json\');',
	`\t\t\tconst response = await fetch(\`\${API_BASE}${RUNTIME_PERSISTENCE_ENDPOINT}\`, { cache: 'no-store', ...init, method: 'POST', headers, body: JSON.stringify({ requests }) });`,
	'\t\t\tif (!response.ok) {',
	'\t\t\t\tconst problem = await response.json().catch(() => undefined) as { title?: unknown; detail?: unknown } | undefined;',
	'\t\t\t\tconst reason = typeof problem?.detail === \'string\' ? problem.detail : typeof problem?.title === \'string\' ? problem.title : response.statusText;',
	`\t\t\t\tthrow new Error(\`POST ${RUNTIME_PERSISTENCE_ENDPOINT} failed: \${response.status}\${reason ? \` \${reason}\` : ''}\`);`,
	'\t\t\t}',
	'\t\t\treturn ((await response.json()) as { results?: unknown }).results;',
	'\t\t},',
	'\t};',
	'}',
];

function frontendRuntimeHost(resolved: readonly IResolvedBindingExecution[], persistence: boolean): string {
	const executors = usedExecutors(resolved, 'frontend');
	return [
		`// Generated by the Build (App Editer.md 31. Generated Function Runtime: Frontend Runtime Host${persistence ? ', 31. Persistence Host: Frontend Persistence Host' : ''}). Do not edit.`,
		'// Load: the frontend Execution Context Plan is built by the Runtime Library (./runtime/) from application.definition.json, which the',
		'// UI holds; the Initial State (the rows the Plan addresses) is read once from the generated Table read API. Frames never use HTTP.',
		...(persistence ? [
			'// Save / Load: after a committed frame its Persistence Requests are sent to POST /api/runtime/persistence (one batch in flight) and',
			'// the Results reach the first frame after the response; step(frameInput) waits for them (frame N Requests -> frame N+1).',
		] : []),
		`import applicationDefinition from '../application.definition.json';`,
		`import { API_BASE } from './api';`,
		`import { initialStateEntityOf, initialStateRowsOf, runtimeDefinitionOf } from './runtime/application';`,
		`import type { IApplicationDefinitionTable } from './runtime/application';`,
		`import type { IRuntimeDefinition, IRuntimeInitialState } from './runtime/definition';`,
		`import { FrontendRuntimeHost } from './runtime/host';`,
		`import type { IRuntimeClock, IRuntimeFrameScheduler } from './runtime/host';`,
		`import type { IRuntimePrimitive } from './runtime/load';`,
		...(persistence ? [`import type { IRuntimePersistenceTransport } from './runtime/persistence';`] : []),
		`import { Runtime } from './runtime/runtime';`,
		`import { loadReject, messageOf } from './runtime/support';`,
		...executors.map(({ file }) => `import { ${file}Implementation } from './primitive-library/${file}';`),
		'',
		`export { FrontendRuntimeHost } from './runtime/host';`,
		`export type { IRuntimeClock, IRuntimeFrameErrorEvent, IRuntimeFrameEvent, IRuntimeFrameScheduler${persistence ? ', IRuntimePersistenceDiagnosticEvent' : ''} } from './runtime/host';`,
		`export type { IRuntimeFrameInput, IRuntimeFrameResult, IRuntimePersistenceResult } from './runtime/frame';`,
		`export type { IRuntimeStateSnapshot } from './runtime/runtime';`,
		`export { RuntimeLibraryError } from './runtime/support';`,
		'',
		'/** Executor Resolve of the frontend Context: the Primitive Library typescript implementations the Build integrated. */',
		'const primitives: ReadonlyMap<string, IRuntimePrimitive> = new Map<string, IRuntimePrimitive>([',
		...executors.map(({ executor, file }) => `\t['${executor}', ${file}Implementation],`),
		']);',
		'',
		'export interface FrontendRuntimeLoadOptions {',
		'\t/** Monotonic clock in milliseconds (default: performance.now). */',
		'\treadonly clock?: IRuntimeClock;',
		'\t/** Display-frame scheduler (default: requestAnimationFrame / cancelAnimationFrame). */',
		'\treadonly scheduler?: IRuntimeFrameScheduler;',
		persistence
			? '\t/** Request options of the Initial State reads and the Persistence requests (e.g. the Application\'s credentials when its authorization policy requires them). */'
			: '\t/** Request options of the Initial State reads (e.g. the Application\'s credentials when its authorization policy requires them). */',
		'\treadonly init?: RequestInit;',
		'\treadonly onListenerError?: (error: unknown) => void;',
		'}',
		'',
		'/** The frontend Runtime Definition read from the Application Definition the UI holds. */',
		'export function frontendRuntimeDefinition(): IRuntimeDefinition {',
		'\treturn runtimeDefinitionOf(applicationDefinition, \'frontend\');',
		'}',
		'',
		'/** A row the Initial State reads: its table / row and the Bindings (Function or Renderer) that address it. */',
		'interface InitialStateRow {',
		'\treadonly table_uuid: string;',
		'\treadonly row_uuid: string;',
		'\treadonly bindings: readonly string[];',
		'}',
		'',
		'/**',
		' * The rows of the Initial State (31. Renderer Library Integration): the rows the frontend Plan addresses and the rows the Renderer',
		' * Bindings address (the Renderers are consumers of the Runtime State), each once, sorted by table / row.',
		' */',
		'function initialStateRows(definition: IRuntimeDefinition): readonly InitialStateRow[] {',
		'\tconst rows = new Map<string, { table_uuid: string; row_uuid: string; bindings: Set<string> }>();',
		'\tconst add = (table_uuid: string, row_uuid: string, bindings: readonly string[]) => {',
		'\t\tconst key = `${table_uuid.toLowerCase()}/${row_uuid.toLowerCase()}`;',
		'\t\tconst row = rows.get(key) ?? { table_uuid: table_uuid.toLowerCase(), row_uuid: row_uuid.toLowerCase(), bindings: new Set<string>() };',
		'\t\tbindings.forEach(binding => row.bindings.add(binding.toLowerCase()));',
		'\t\trows.set(key, row);',
		'\t};',
		'\tfor (const row of initialStateRowsOf(definition, \'frontend\')) {',
		'\t\tadd(row.table_uuid, row.row_uuid, row.bindings);',
		'\t}',
		'\tconst renderers = (applicationDefinition as unknown as { readonly bindings: { readonly renderers?: readonly { readonly uuid: string; readonly bindings: Readonly<Record<string, { readonly address?: { readonly table_uuid: string; readonly row_uuid: string } }>> }[] } }).bindings.renderers ?? [];',
		'\tfor (const binding of renderers) {',
		'\t\tfor (const bound of Object.values(binding.bindings)) {',
		'\t\t\tif (bound.address) {',
		'\t\t\t\tadd(bound.address.table_uuid, bound.address.row_uuid, [binding.uuid]);',
		'\t\t\t}',
		'\t\t}',
		'\t}',
		'\treturn [...rows.values()]',
		'\t\t.sort((a, b) => a.table_uuid < b.table_uuid ? -1 : a.table_uuid > b.table_uuid ? 1 : a.row_uuid < b.row_uuid ? -1 : a.row_uuid > b.row_uuid ? 1 : 0)',
		'\t\t.map(row => ({ table_uuid: row.table_uuid, row_uuid: row.row_uuid, bindings: [...row.bindings].sort() }));',
		'}',
		'',
		'/**',
		' * Initial State: every row the frontend Plan or a Renderer Binding addresses, read once through GET /api/tables/{schema}/{table}/{uuid}.',
		' * A row that does not exist or a failed read is a Load reject (the Runtime does not start).',
		' */',
		'async function readInitialState(definition: IRuntimeDefinition, init: RequestInit | undefined): Promise<IRuntimeInitialState> {',
		'\tconst tables = (applicationDefinition as unknown as { readonly tables: readonly IApplicationDefinitionTable[] }).tables;',
		'\tconst entities: ReturnType<typeof initialStateEntityOf>[] = [];',
		'\tfor (const row of initialStateRows(definition)) {',
		'\t\tconst table = tables.find(candidate => candidate.uuid.toLowerCase() === row.table_uuid);',
		'\t\tif (!table) {',
		'\t\t\tthrow loadReject(`table \'${row.table_uuid}\' of row \'${row.row_uuid}\' is not in the Application Definition`, row.bindings);',
		'\t\t}',
		'\t\tconst path = `/api/tables/${encodeURIComponent(table.schema)}/${encodeURIComponent(table.name)}/${encodeURIComponent(row.row_uuid)}`;',
		'\t\tlet values: Record<string, unknown>;',
		'\t\ttry {',
		'\t\t\tconst response = await fetch(`${API_BASE}${path}`, { cache: \'no-store\', ...init });',
		'\t\t\tif (!response.ok) {',
		'\t\t\t\tthrow new Error(response.status === 404 ? \'the row does not exist\' : `GET ${path} failed: ${response.status}`);',
		'\t\t\t}',
		'\t\t\tvalues = await response.json() as Record<string, unknown>;',
		'\t\t} catch (error) {',
		'\t\t\tthrow loadReject(`Initial State row \'${row.row_uuid}\' of table \'${table.name}\': ${messageOf(error)}`, row.bindings);',
		'\t\t}',
		'\t\tentities.push(initialStateEntityOf(table, row.row_uuid, values));',
		'\t}',
		'\treturn { entities };',
		'}',
		...(persistence ? FRONTEND_PERSISTENCE_TRANSPORT : []),
		'',
		'/**',
		' * Loads the frontend Runtime (Definition -> Initial State -> Runtime Library Load) and returns its Frontend Runtime Host:',
		' * start / stop / step(frameInput) / setInput / clearInput / emit / setProgress / state / onFrame / onError. Rejects with the',
		' * Load reject (RuntimeLibraryError kind \'load\') when the Definition or the Initial State cannot be Loaded.',
		' */',
		'export async function loadFrontendRuntime(options: FrontendRuntimeLoadOptions = {}): Promise<FrontendRuntimeHost> {',
		'\tconst definition = frontendRuntimeDefinition();',
		'\tconst initialState = await readInitialState(definition, options.init);',
		'\tconst runtime = new Runtime(definition, initialState, { primitives, context: \'frontend\' });',
		'\treturn new FrontendRuntimeHost(runtime, {',
		'\t\tclock: options.clock ?? { now: () => performance.now() },',
		'\t\tscheduler: options.scheduler ?? { request: callback => requestAnimationFrame(callback), cancel: handle => cancelAnimationFrame(handle as number) },',
		...(persistence ? ['\t\tpersistence: persistenceTransport(options.init),'] : []),
		'\t\tonListenerError: options.onListenerError,',
		'\t});',
		'}',
		'',
	].join('\n');
}

// #endregion

// #region Backend Runtime Host

/** The Persistence Host of a backend Runtime Instance: the PostgreSQL Persistence Host under the Instance's Persistence Scope. */
const INSTANCE_PERSISTENCE_HOST_CS = `
/// <summary>
/// The Persistence Host bound to one backend Runtime Instance (31. Persistence Host: Backend Persistence Host): the Requests of
/// each committed frame are performed by the PostgreSQL Persistence Host under the Instance's Persistence Scope, in Request Order,
/// inside the Instance serialization; the Instance hands the Results to its next frame.
/// </summary>
internal sealed class InstancePersistenceHost(PostgresqlPersistenceHost host, PersistenceScope scope) : IRuntimePersistenceHost
{
\tpublic RuntimePersistenceOutcome Perform(IReadOnlyList<RuntimePersistenceRequest> requests)
\t{
\t\tvar outcome = host.Perform(requests.Select(request => request.ToJson()).ToArray(), scope);
\t\treturn new RuntimePersistenceOutcome(outcome.Results, outcome.Diagnostics);
\t}
}
`;

function backendRuntimeHostCs(resolved: readonly IResolvedBindingExecution[], persistence: boolean): string {
	const executors = usedExecutors(resolved, 'backend');
	const implementations = executors.map(({ executor }) => `\t\t\t["${executor}"] = global::PrimitiveAppEditor.PrimitiveLibrary.${executor}.EvaluateArguments,\n`).join('');
	const createInstance = persistence ? `\t/// <summary>
\t/// Loads a new Runtime Instance from the Definition and the current PostgreSQL Initial State, bound to the Persistence Host under
\t/// the default Persistence Scope (application mode: the application scope; named mode: no scope, so its Save / Load are failed +
\t/// diagnostics). Throws a Load reject.
\t/// </summary>
\tpublic Task<RuntimeInstance> CreateInstanceAsync(CancellationToken cancellation) => LoadInstanceAsync(persistence.DefaultScope, cancellation);

\t/// <summary>
\t/// Loads a new Runtime Instance whose Save / Load use the Application's Persistence Scope <paramref name="persistenceScope"/>
\t/// (named mode, e.g. one Instance per user / Save Slot: stored key = scope + "/" + key). A missing / invalid scope makes its
\t/// Save / Load failed + diagnostics (never the application scope). In application mode a scope is refused (ArgumentException).
\t/// </summary>
\tpublic Task<RuntimeInstance> CreateInstanceAsync(string? persistenceScope, CancellationToken cancellation) => LoadInstanceAsync(persistence.ScopeOf(persistenceScope), cancellation);

\tprivate async Task<RuntimeInstance> LoadInstanceAsync(PersistenceScope scope, CancellationToken cancellation)
\t{
\t\tvar runtimeDefinition = RuntimeDefinition();
\t\tvar initialState = await ReadInitialStateWhenReachableAsync(runtimeDefinition, cancellation);
\t\treturn new RuntimeInstance(runtimeDefinition, initialState, new RuntimeLoadOptions(Primitives, "backend"), new InstancePersistenceHost(persistence.Host, scope));
\t}
` : `\t/// <summary>Loads a new Runtime Instance from the Definition and the current PostgreSQL Initial State. Throws a Load reject.</summary>
\tpublic async Task<RuntimeInstance> CreateInstanceAsync(CancellationToken cancellation)
\t{
\t\tvar runtimeDefinition = RuntimeDefinition();
\t\tvar initialState = await ReadInitialStateWhenReachableAsync(runtimeDefinition, cancellation);
\t\treturn new RuntimeInstance(runtimeDefinition, initialState, new RuntimeLoadOptions(Primitives, "backend"));
\t}
`;
	return `// Generated by the Build (App Editer.md 31. Generated Function Runtime: Backend Runtime Host${persistence ? ', 31. Persistence Host: Backend Persistence Host' : ''}). Do not edit.
using System.Diagnostics;
using System.Text.Json;
using System.Text.Json.Nodes;
using Npgsql;
${persistence ? 'using PrimitiveAppEditor.PersistenceHost;\n' : ''}using PrimitiveAppEditor.PrimitiveLibrary;
using PrimitiveAppEditor.RuntimeLibrary;

namespace PrimitiveApplication.Api;

/// <summary>
/// Backend Runtime Host: the backend Execution Context Plan is built by the Runtime Library (api/RuntimeCore/) from
/// application.definition.json; the Initial State is read from the PostgreSQL rows the Plan addresses. The default Runtime Instance
/// is Loaded at startup, before any endpoint is served (a Load reject stops the startup). Runtime State is process memory only and
/// is never written back to PostgreSQL; an API restart Loads the Initial State again. There is no resident frame loop or timer:
/// each frame request runs exactly one frame. Application Modules may inject this Host and create additional Instances
/// (<see cref="CreateInstanceAsync(CancellationToken)"/>), whose scope and lifetime are the Application's.${persistence ? `
/// Save / Load Bindings of the backend Context: every Instance is bound to the PostgreSQL Persistence Host (31. Persistence Host).
/// The Requests of a committed frame are performed after it, inside the Instance serialization, and their Results reach the
/// Instance's next frame; a frame reject performs nothing. The Host supplies the Results, so a Frame Input never carries them.` : ''}
/// </summary>
public sealed class BackendRuntimeHost(ApplicationDefinition definition, TableRuntime tables${persistence ? ', RuntimePersistence persistence' : ''})
{
\t/// <summary>Executor Resolve of the backend Context: the Primitive Library csharp implementations the Build integrated.</summary>
\tprivate static readonly IReadOnlyDictionary<string, RuntimePrimitive> Primitives = RuntimePrimitives.Create(
\t\tnew Dictionary<string, Func<PrimitiveArguments, PrimitiveKindBindings, JsonNode?>>(StringComparer.Ordinal)
\t\t{
${implementations}\t\t});

\tprivate readonly object _gate = new();
\tprivate readonly Stopwatch _clock = new();
\tprivate RuntimeInstance? _instance;

\t/// <summary>The default Runtime Instance (Loaded at startup).</summary>
\tpublic RuntimeInstance Instance => _instance ?? throw new InvalidOperationException("The backend Runtime is not Loaded.");

\t/// <summary>The backend Runtime Definition read from application.definition.json.</summary>
\tpublic JsonObject RuntimeDefinition() => RuntimeApplicationDefinition.DefinitionOf(JsonNode.Parse(definition.Root.GetRawText()), "backend");

\t/// <summary>The Initial State: every row the backend Plan addresses, read from PostgreSQL. A missing row is a Load reject.</summary>
\tpublic async Task<JsonObject> ReadInitialStateAsync(JsonObject runtimeDefinition, CancellationToken cancellation)
\t{
\t\tvar document = JsonNode.Parse(definition.Root.GetRawText())!;
\t\tvar entities = new JsonArray();
\t\tforeach (var row in RuntimeApplicationDefinition.InitialStateRowsOf(runtimeDefinition, "backend"))
\t\t{
\t\t\tvar table = definition.Tables.FirstOrDefault(t => string.Equals(t.Uuid, row.TableUuid, StringComparison.OrdinalIgnoreCase))
\t\t\t\t?? throw RuntimeSupport.LoadReject($"table '{row.TableUuid}' of row '{row.RowUuid}' is not in the Application Definition", row.Bindings);
\t\t\tif (!Guid.TryParse(row.RowUuid, out var uuid))
\t\t\t{
\t\t\t\tthrow RuntimeSupport.LoadReject($"row '{row.RowUuid}' of table '{table.Name}' is not a UUID", row.Bindings);
\t\t\t}
\t\t\tvar values = await tables.SelectOneAsync(table, uuid, cancellation)
\t\t\t\t?? throw RuntimeSupport.LoadReject($"Initial State row '{row.RowUuid}' of table '{table.Name}' does not exist", row.Bindings);
\t\t\tvar tableJson = document["tables"]!.AsArray().OfType<JsonObject>().First(t => string.Equals((string?)t["uuid"], table.Uuid, StringComparison.OrdinalIgnoreCase));
\t\t\tvar properties = values.ToDictionary(entry => entry.Key, entry => JsonSerializer.SerializeToNode(entry.Value, JsonOptions));
\t\t\tentities.Add(RuntimeApplicationDefinition.EntityOf(tableJson, row.RowUuid, properties));
\t\t}
\t\treturn new JsonObject { ["entities"] = entities };
\t}

\tprivate static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

${createInstance}
\t/// <summary>
\t/// Waits a bounded time for PostgreSQL to accept connections (a container start order race), then reads the Initial State once.
\t/// A database that stays unreachable, a missing row or any other failure rejects the Load.
\t/// </summary>
\tprivate async Task<JsonObject> ReadInitialStateWhenReachableAsync(JsonObject runtimeDefinition, CancellationToken cancellation)
\t{
\t\tfor (var attempt = 1; ; attempt++)
\t\t{
\t\t\ttry
\t\t\t{
\t\t\t\treturn await ReadInitialStateAsync(runtimeDefinition, cancellation);
\t\t\t}
\t\t\tcatch (NpgsqlException e) when (e is not PostgresException && attempt < 15)
\t\t\t{
\t\t\t\tawait Task.Delay(TimeSpan.FromSeconds(1), cancellation);
\t\t\t}
\t\t}
\t}

\t/// <summary>Loads the default Instance (startup, before any endpoint is served). Throws a Load reject.</summary>
\tpublic async Task LoadAsync(CancellationToken cancellation)
\t{
\t\tvar instance = await CreateInstanceAsync(cancellation);
\t\tlock (_gate)
\t\t{
\t\t\t_instance = instance;
\t\t\t_clock.Restart();
\t\t}
\t}

\t/// <summary>
\t/// One frame of the default Instance from a frame request body <c>{ progress?, input?, events? }</c>: time is the Host's monotonic
\t/// seconds since the Instance Load (never given by the request), absent members are progress 0 / no input / no events. Frames run
\t/// serialized. Throws the frame reject (Runtime State unchanged).
\t/// </summary>
\tpublic RuntimeFrameResult ExecuteFrame(JsonObject request)
\t{
\t\tlock (_gate)
\t\t{
\t\t\tvar frame = new JsonObject
\t\t\t{
\t\t\t\t["time"] = _clock.Elapsed.TotalSeconds,
\t\t\t\t["progress"] = request.TryGetPropertyValue("progress", out var progress) ? progress?.DeepClone() : 0,
\t\t\t\t["input"] = request.TryGetPropertyValue("input", out var input) ? input?.DeepClone() : new JsonObject(),
\t\t\t\t["events"] = request.TryGetPropertyValue("events", out var events) ? events?.DeepClone() : new JsonArray(),
\t\t\t};
\t\t\treturn Instance.ExecuteFrame(frame);
\t\t}
\t}

\t/// <summary>
\t/// Frame request body check (400): a JSON object whose members are only progress / input / events, with input an object and
\t/// events a list. time is given by the Host and persistence by the Persistence Host, so a body carrying either is invalid. A
\t/// progress that is not a finite number is left to the Runtime (frame reject, 22. Source Resolve).
\t/// </summary>
\tpublic static string? ValidateFrameRequest(JsonNode? body)
\t{
\t\tif (body is not JsonObject request)
\t\t{
\t\t\treturn "The frame request body must be a JSON object { progress?, input?, events? }.";
\t\t}
\t\tforeach (var member in request)
\t\t{
\t\t\tswitch (member.Key)
\t\t\t{
\t\t\t\tcase "progress":
\t\t\t\t\tbreak;
\t\t\t\tcase "input" when member.Value is not JsonObject:
\t\t\t\t\treturn "input must be an object keyed by input name.";
\t\t\t\tcase "events" when member.Value is not JsonArray:
\t\t\t\t\treturn "events must be a list.";
\t\t\t\tcase "input":
\t\t\t\tcase "events":
\t\t\t\t\tbreak;
\t\t\t\tcase "time":
\t\t\t\t\treturn "time is given by the Runtime Host (seconds since the Runtime Instance Load); a request does not specify it.";
\t\t\t\tcase "persistence":
\t\t\t\t\treturn "persistence is supplied by the Persistence Host; a request does not carry it.";
\t\t\t\tdefault:
\t\t\t\t\treturn $"Unknown member '{member.Key}' (a frame request has progress / input / events only).";
\t\t\t}
\t\t}
\t\treturn null;
\t}
}
${persistence ? INSTANCE_PERSISTENCE_HOST_CS : ''}`;
}

// #endregion

// #region Persistence integration (31. Persistence Host)

function runtimePersistenceCs(): string {
	return `// Generated by the Build (App Editer.md 31. Persistence Host: Persistence Scope, Backend Persistence Host, Frontend Persistence Host
// endpoint). Do not edit.
using System.Text.Json.Nodes;
using Npgsql;
using PrimitiveAppEditor.PersistenceHost;

namespace PrimitiveApplication.Api;

/// <summary>
/// Persistence Scope provider (31. Persistence Host: Persistence Scope). An Application Module that registers an implementation in
/// ConfigureServices switches the Deploy to the named mode: the stored key becomes scope + "/" + the Binding's key. The scope (user
/// id / Save Slot / tenant ...) is the Application's decision; Core never infers it from authentication data and never reads a
/// scope from the request body or headers itself.
/// </summary>
public interface IPersistenceScopeProvider
{
\t/// <summary>
\t/// The scope of this HTTP request (<c>[A-Za-z0-9_.-]{1,64}</c>), or null when there is none: the request is then refused
\t/// (403, no Storage Operation) and never falls back to the application scope.
\t/// </summary>
\tstring? GetScope(HttpContext context);
}

/// <summary>
/// The Persistence integration of the generated API: the PostgreSQL Persistence Host (api/PersistenceHost/), the Persistence
/// Scope Mode of this Deploy (application unless an <see cref="IPersistenceScopeProvider"/> is registered) and the validation
/// of the Frontend Persistence Host endpoint batch.
/// </summary>
public sealed class RuntimePersistence
{
\tprivate readonly ApplicationDefinition _definition;
\tprivate IReadOnlyDictionary<string, (string Operation, string? Key)>? _frontendBindings;

\tpublic RuntimePersistence(ApplicationDefinition definition, NpgsqlDataSource dataSource, IServiceProvider services)
\t{
\t\t_definition = definition;
\t\tHost = new PostgresqlPersistenceHost(dataSource);
\t\tMode = services.GetService<IServiceProviderIsService>()?.IsService(typeof(IPersistenceScopeProvider)) == true
\t\t\t? PersistenceScopeMode.Named
\t\t\t: PersistenceScopeMode.Application;
\t}

\t/// <summary>The Storage Operation on the Core Save Data Storage (registry.current / logs.savedata).</summary>
\tpublic PostgresqlPersistenceHost Host { get; }

\t/// <summary>The Persistence Scope Mode of this Deploy (one per Deploy).</summary>
\tpublic PersistenceScopeMode Mode { get; }

\t/// <summary>The startup log line of the Persistence Scope Mode.</summary>
\tpublic string ModeNote => Mode == PersistenceScopeMode.Application
\t\t? "Persistence Scope: application (shared) - every user and Runtime Instance shares the Save Data of a key."
\t\t: "Persistence Scope: named - stored key = scope + '/' + key; the scope comes from the Application's IPersistenceScopeProvider.";

\t/// <summary>The scope of an Instance created without one: application mode -> application; named mode -> none.</summary>
\tpublic PersistenceScope DefaultScope => Mode == PersistenceScopeMode.Application ? PersistenceScope.Application : PersistenceScope.Named(null);

\t/// <summary>The scope of an Instance created with the Application's <paramref name="scope"/> (named mode only).</summary>
\tpublic PersistenceScope ScopeOf(string? scope)
\t{
\t\tif (Mode == PersistenceScopeMode.Application)
\t\t{
\t\t\treturn scope is null ? PersistenceScope.Application
\t\t\t\t: throw new ArgumentException("The Persistence Scope Mode is application (no IPersistenceScopeProvider is registered); an Instance has no named scope.", nameof(scope));
\t\t}
\t\treturn PersistenceScope.Named(scope);
\t}

\t/// <summary>The scope of an HTTP request: application mode -> application; named mode -> the provider's decision only.</summary>
\tpublic PersistenceScope ScopeOf(HttpContext context) => Mode == PersistenceScopeMode.Application
\t\t? PersistenceScope.Application
\t\t: PersistenceScope.Named(context.RequestServices.GetRequiredService<IPersistenceScopeProvider>().GetScope(context));

\t/// <summary>Save / Load Bindings whose contexts include frontend: binding uuid -> (operation, parameters.key constant).</summary>
\tprivate IReadOnlyDictionary<string, (string Operation, string? Key)> FrontendBindings()
\t{
\t\tif (_frontendBindings is not null)
\t\t{
\t\t\treturn _frontendBindings;
\t\t}
\t\tvar root = JsonNode.Parse(_definition.Root.GetRawText())!.AsObject();
\t\tvar executors = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
\t\tforeach (var function in (root["functions"] as JsonArray ?? new JsonArray()).OfType<JsonObject>())
\t\t{
\t\t\tif (Text(function["uuid"]) is { } uuid && Text(function["executor"]) is { } executor)
\t\t\t{
\t\t\t\texecutors[uuid] = executor;
\t\t\t}
\t\t}
\t\tvar bindings = new Dictionary<string, (string Operation, string? Key)>(StringComparer.OrdinalIgnoreCase);
\t\tforeach (var binding in ((root["bindings"] as JsonObject)?["functions"] as JsonArray ?? new JsonArray()).OfType<JsonObject>())
\t\t{
\t\t\tvar operation = Text((binding["function"] as JsonObject)?["uuid"]) is { } function && executors.TryGetValue(function, out var executor)
\t\t\t\t? executor switch { "Save" => "save", "Load" => "load", _ => null }
\t\t\t\t: null;
\t\t\tvar frontend = ((binding["execution"] as JsonObject)?["contexts"] as JsonArray)?.Any(context => Text(context) == "frontend") == true;
\t\t\tif (operation is null || !frontend || Text(binding["uuid"]) is not { } uuid)
\t\t\t{
\t\t\t\tcontinue;
\t\t\t}
\t\t\tvar key = (binding["parameters"] as JsonObject)?["key"] as JsonObject;
\t\t\tbindings[uuid] = (operation, key is not null && Text(key["source"]) == "constant" ? Text(key["value"]) : null);
\t\t}
\t\treturn _frontendBindings = bindings;
\t}

\tprivate static string? Text(JsonNode? node) => node is JsonValue value && value.TryGetValue<string>(out var text) ? text : null;

\t/// <summary>
\t/// Frontend Persistence Host endpoint batch check (400), done for the whole batch before any Storage Operation: the body is an
\t/// object with a <c>requests</c> list; each Request names a Save / Load Binding whose contexts include frontend, its operation
\t/// matches the Binding's executor, its key equals the Binding's parameters.key, a save carries data and a load carries none.
\t/// Other members (e.g. a scope) are ignored: the scope comes from the provider only. Returns the error, or null with the
\t/// Requests <c>{ binding_uuid, operation, key, data? }</c> in order.
\t/// </summary>
\tpublic string? ValidateFrontendRequests(JsonNode? body, out IReadOnlyList<JsonObject> requests)
\t{
\t\trequests = Array.Empty<JsonObject>();
\t\tif (body is not JsonObject record)
\t\t{
\t\t\treturn "The persistence request body must be a JSON object { requests: [{ binding_uuid, operation, key, data? }] }.";
\t\t}
\t\tif (!record.TryGetPropertyValue("requests", out var list) || list is not JsonArray items)
\t\t{
\t\t\treturn "requests must be a list of Persistence Requests.";
\t\t}
\t\tvar bindings = FrontendBindings();
\t\tvar accepted = new List<JsonObject>(items.Count);
\t\tfor (var index = 0; index < items.Count; index++)
\t\t{
\t\t\tvar where = $"requests[{index}]";
\t\t\tif (items[index] is not JsonObject request)
\t\t\t{
\t\t\t\treturn $"{where} must be an object {{ binding_uuid, operation, key, data? }}.";
\t\t\t}
\t\t\tif (Text(request["binding_uuid"]) is not { } uuid || !bindings.TryGetValue(uuid, out var binding))
\t\t\t{
\t\t\t\treturn $"{where}: binding_uuid does not name a Save / Load Binding whose contexts include frontend.";
\t\t\t}
\t\t\tif (Text(request["operation"]) is not { } operation || operation != binding.Operation)
\t\t\t{
\t\t\t\treturn $"{where}: operation must be '{binding.Operation}' for Binding '{uuid}'.";
\t\t\t}
\t\t\tif (Text(request["key"]) is not { } key || binding.Key is null || key != binding.Key)
\t\t\t{
\t\t\t\treturn $"{where}: key must be the parameters.key of Binding '{uuid}'.";
\t\t\t}
\t\t\tvar hasData = request.TryGetPropertyValue("data", out var data);
\t\t\tif (operation == "save" && !hasData)
\t\t\t{
\t\t\t\treturn $"{where}: a save carries data.";
\t\t\t}
\t\t\tif (operation == "load" && hasData)
\t\t\t{
\t\t\t\treturn $"{where}: a load carries no data.";
\t\t\t}
\t\t\tvar accept = new JsonObject { ["binding_uuid"] = uuid, ["operation"] = operation, ["key"] = key };
\t\t\tif (hasData)
\t\t\t{
\t\t\t\taccept["data"] = data?.DeepClone();
\t\t\t}
\t\t\taccepted.Add(accept);
\t\t}
\t\trequests = accepted;
\t\treturn null;
\t}
}
`;
}

// #endregion

/**
 * The Runtime integration files of the Output: per Context with a Binding in the Build, the Runtime Library copy and the generated
 * Host. `definition` is the content of the Output's `application.definition.json` (copied for the UI). `rendererBindings`: the Build
 * has a Renderer Binding, so the frontend Runtime is emitted (31. Renderer Library Integration).
 */
export function projectGeneratedRuntimeFiles(resolved: readonly IResolvedBindingExecution[], definition: string, rendererBindings = false): readonly IGeneratedRuntimeFile[] {
	const contexts = generatedRuntimeContexts(resolved);
	const persistence = generatedPersistenceContexts(resolved);
	const files: IGeneratedRuntimeFile[] = [];
	// 31. Renderer Library Integration: a Renderer Binding reads the Frontend Runtime Host state, so the UI carries the Runtime even
	// when no Function Binding runs in the frontend (empty Plan: Runtime State = Initial State).
	if (contexts.frontend || rendererBindings) {
		files.push(
			...projectRuntimeLibraryFiles('typescript', RUNTIME_LIBRARY_UI_DIRECTORY),
			{ path: RUNTIME_UI_DEFINITION_FILE, content: definition },
			{ path: FRONTEND_RUNTIME_HOST_FILE, content: frontendRuntimeHost(resolved, persistence.frontend) },
		);
	}
	if (contexts.backend) {
		files.push(
			...projectRuntimeLibraryFiles('csharp', RUNTIME_LIBRARY_API_DIRECTORY),
			{ path: BACKEND_RUNTIME_HOST_FILE, content: backendRuntimeHostCs(resolved, persistence.backend) },
		);
	}
	// 31. Persistence Host: the PostgreSQL Persistence Host serves the backend Runtime Instances and the frontend endpoint.
	if (persistence.frontend || persistence.backend) {
		files.push(
			...projectRuntimeLibraryFiles('csharpPersistenceHost', PERSISTENCE_HOST_API_DIRECTORY),
			{ path: RUNTIME_PERSISTENCE_FILE, content: runtimePersistenceCs() },
		);
	}
	return Object.freeze(files.map(file => Object.freeze(file)).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
