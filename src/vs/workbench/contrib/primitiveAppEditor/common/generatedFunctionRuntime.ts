/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Generated Function Runtime integration (build.generated-runtime-integration)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Generated Function Runtime, 31. Persistence Host)
 *  Boundary: App Editer.md (22. Runtime Contract, 24. Runtime State, 31. Primitive Library Integration,
 *  31. Application Code Integration)
 *  Host / Storage Libraries (library.host-storage-build-integration): Host Storage Library.md (10. Output paths)
 *--------------------------------------------------------------------------------------------*/

import { IResolvedHostContext, projectHostStorageFiles } from './hostStorageIntegration.js';
import { bindingsInContext, IResolvedBindingExecution } from './primitiveLibraryIntegration.js';
import { PrimitiveLibraryLanguage } from './primitiveLibrary/registry.js';
import { IRuntimeLibraryResource, runtimeLibraryResources } from './runtimeLibrary/runtimeLibraryResources.js';

/**
 * ```text
 * PostgreSQL Web Application Output, per Context whose Host runs in the Application (hostStorageIntegration.ts)
 *   frontend = ui/lib/runtime/                  typescript Runtime Library
 *              ui/lib/primitive-host/           browser Host Library (Frontend Runtime Host, Persistence endpoint client)
 *              ui/application.definition.json   the Definition the UI holds (Load builds the frontend Plan from it)
 *              ui/lib/function-runtime.ts       composition (generated): loadFrontendRuntime()
 *   backend  = api/RuntimeCore/                 csharp Runtime Library
 *              api/PrimitiveHost/               ASP.NET Core Host Library (Backend Runtime Host, Persistence Host, endpoints)
 *              api/PrimitiveStorage/Port/       Storage Port
 *              api/PrimitiveStorage/PostgreSql/ PostgreSQL Storage Library
 *              api/Program.cs                   composition (generated): registers the Host and the Storage, Loads, maps the endpoints
 * ```
 *
 * The Host decides from `application.definition.json` what it runs and publishes. The composition only gives it the Primitive Library
 * implementations the Build integrated and, in the browser, the Table read API as the loader of the Initial State. No Execution Plan,
 * Source Resolve or Target Merge is generated as code. With Renderer Bindings (31. Renderer Library Integration) the frontend Host
 * runs even without a frontend Function Binding (empty Plan). A frontend Save / Load alone brings the backend Host, because it serves
 * the Persistence endpoint, with the Libraries it depends on.
 */

/** Output area of the typescript Runtime Library inside the Next.js UI project. */
export const RUNTIME_LIBRARY_UI_DIRECTORY = 'ui/lib/runtime/';
/** Output area of the csharp Runtime Library inside the ASP.NET Core project. */
export const RUNTIME_LIBRARY_API_DIRECTORY = 'api/RuntimeCore/';
/** The Application Definition the generated UI holds (a copy of the Output's `application.definition.json`). */
export const RUNTIME_UI_DEFINITION_FILE = 'ui/application.definition.json';
/** Frontend Runtime composition module (generated). */
export const FRONTEND_RUNTIME_HOST_FILE = 'ui/lib/function-runtime.ts';

/** One generated file of the Runtime integration, relative to the web program projection root. */
export interface IGeneratedRuntimeFile {
	readonly path: string;
	readonly content: string;
}

/** The Runtime Library sources of `language`, copied verbatim into `directory` (file name kept, sorted by path). */
export function projectRuntimeLibraryFiles(language: string, directory: string, resources: readonly IRuntimeLibraryResource[] = runtimeLibraryResources): readonly IGeneratedRuntimeFile[] {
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

// #region Frontend composition

function frontendRuntimeHost(resolved: readonly IResolvedBindingExecution[]): string {
	const executors = usedExecutors(resolved, 'frontend');
	const persistence = executors.some(({ executor }) => executor === 'Save' || executor === 'Load');
	return [
		`// Generated by the Build (App Editer.md 31. Generated Function Runtime: Frontend Runtime Host${persistence ? ', 31. Persistence Host: Frontend Persistence Host' : ''}). Do not edit.`,
		'// Load: the browser Host Library (./primitive-host/) builds the frontend Execution Context Plan with the Runtime Library (./runtime/)',
		'// from application.definition.json, which the UI holds; the Initial State (the rows the Plan and the Renderer Bindings address) is',
		'// read once from the generated Table read API. Frames never use HTTP.',
		...(persistence ? [
			'// Save / Load: after a committed frame its Persistence Requests are sent to POST /api/runtime/persistence (one batch in flight) and',
			'// the Results reach the first frame after the response; step(frameInput) waits for them (frame N Requests -> frame N+1).',
		] : []),
		`import applicationDefinition from '../application.definition.json';`,
		`import { API_BASE } from './api';`,
		`import type { FrontendRuntimeHost, IRuntimeClock, IRuntimeFrameScheduler } from './primitive-host/host';`,
		`import { loadBrowserHost } from './primitive-host/load';`,
		`import type { IInitialStateRow } from './primitive-host/load';`,
		...(persistence ? [`import { createPersistenceTransport } from './primitive-host/persistence';`] : []),
		`import { runtimeDefinitionOf } from './runtime/application';`,
		`import type { IRuntimeDefinition } from './runtime/definition';`,
		`import type { IRuntimePrimitive } from './runtime/load';`,
		...executors.map(({ file }) => `import { ${file}Implementation } from './primitive-library/${file}';`),
		'',
		`export { FrontendRuntimeHost } from './primitive-host/host';`,
		`export type { IRuntimeClock, IRuntimeFrameErrorEvent, IRuntimeFrameEvent, IRuntimeFrameScheduler${persistence ? ', IRuntimePersistenceDiagnosticEvent' : ''} } from './primitive-host/host';`,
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
		'/** One row of the Initial State through GET /api/tables/{schema}/{table}/{uuid}; undefined when it does not exist. */',
		'async function readInitialRow({ table, row_uuid }: IInitialStateRow, init: RequestInit | undefined): Promise<Record<string, unknown> | undefined> {',
		'\tconst path = `/api/tables/${encodeURIComponent(table.schema)}/${encodeURIComponent(table.name)}/${encodeURIComponent(row_uuid)}`;',
		'\tconst response = await fetch(`${API_BASE}${path}`, { cache: \'no-store\', ...init });',
		'\tif (response.status === 404) {',
		'\t\treturn undefined;',
		'\t}',
		'\tif (!response.ok) {',
		'\t\tthrow new Error(`GET ${path} failed: ${response.status}`);',
		'\t}',
		'\treturn await response.json() as Record<string, unknown>;',
		'}',
		'',
		'/**',
		' * Loads the frontend Runtime (Definition -> Initial State -> Runtime Library Load) and returns its Frontend Runtime Host:',
		' * start / stop / step(frameInput) / setInput / clearInput / emit / setProgress / state / onFrame / onError. Rejects with the',
		' * Load reject (RuntimeLibraryError kind \'load\') when the Definition or the Initial State cannot be Loaded.',
		' */',
		'export async function loadFrontendRuntime(options: FrontendRuntimeLoadOptions = {}): Promise<FrontendRuntimeHost> {',
		'\treturn loadBrowserHost({',
		'\t\tdefinition: applicationDefinition,',
		'\t\tprimitives,',
		'\t\treadInitialRow: row => readInitialRow(row, options.init),',
		...(persistence ? ['\t\tpersistence: createPersistenceTransport(API_BASE, options.init),'] : []),
		'\t\tclock: options.clock,',
		'\t\tscheduler: options.scheduler,',
		'\t\tonListenerError: options.onListenerError,',
		'\t});',
		'}',
		'',
	].join('\n');
}

// #endregion

// #region Backend composition (api/Program.cs)

/** The parts of `api/Program.cs` that compose the Host; each is empty when no Host runs in the backend. */
export interface IBackendHostProgram {
	readonly usings: string;
	readonly services: string;
	readonly load: string;
	readonly endpoints: string;
}

/** How a Storage Library is registered (Host Storage Library 5.3: public registration API). */
const storageRegistrations: Readonly<Record<string, { readonly namespace: string; readonly method: string }>> = Object.freeze({
	'storage-postgresql-csharp': Object.freeze({ namespace: 'PrimitiveAppEditor.Storage.PostgreSql', method: 'AddPrimitivePostgreSqlStorage' }),
});

export function backendHostProgram(resolved: readonly IResolvedBindingExecution[], hosts: readonly IResolvedHostContext[]): IBackendHostProgram {
	const backend = hosts.find(({ host }) => host.id === 'host-aspnetcore-csharp');
	if (!backend) {
		return { usings: '', services: '', load: '', endpoints: '' };
	}
	const storage = storageRegistrations[backend.storage!.id];
	const implementations = usedExecutors(resolved, backend.context).map(({ executor }) => `\t["${executor}"] = global::PrimitiveAppEditor.PrimitiveLibrary.${executor}.EvaluateArguments,\n`).join('');
	return {
		usings: `using PrimitiveAppEditor.HostLibrary;\nusing ${storage.namespace};\n`,
		services: `// Host / Storage Libraries (31. Generated Function Runtime, 31. Persistence Host): api/PrimitiveHost/ runs the backend Bindings and serves
// Save / Load on the Storage of api/PrimitiveStorage/. The dictionary is the Executor Resolve of the backend Context: the Primitive
// Library csharp implementations the Build integrated. An Application Module that registers IPersistenceScopeProvider selects the
// named Persistence Scope.
builder.Services.AddPrimitiveAspNetCoreHost(new PrimitiveHostOptions(new Dictionary<string, Func<global::PrimitiveAppEditor.PrimitiveLibrary.PrimitiveArguments, global::PrimitiveAppEditor.PrimitiveLibrary.PrimitiveKindBindings, global::System.Text.Json.Nodes.JsonNode?>>(StringComparer.Ordinal)
{
${implementations}}));
builder.Services.${storage.method}();
`,
		load: `// Verify the Storage and Load the default Runtime Instance (backend Plan + Initial State) before any endpoint is served. A reject
// stops the startup and logs the binding uuids and the reason.
try
{
\tawait app.LoadPrimitiveHostAsync();
}
catch (Exception e)
{
\tConsole.Error.WriteLine($"Generated Function Runtime (backend): {e.Message}");
\tEnvironment.ExitCode = 1;
\treturn;
}
`,
		endpoints: `// Generated Function Runtime / Persistence Host: the endpoints the Definition needs (POST /api/runtime/frame, GET /api/runtime/state,
// POST /api/runtime/persistence).
app.MapPrimitiveHost();

`,
	};
}

// #endregion

/**
 * The Runtime integration files of the Output: for each of `hosts`, the Runtime Library copy, the Host / Storage Libraries and the
 * generated composition of the UI. `definition` is the content of the Output's `application.definition.json` (copied for the UI).
 */
export function projectGeneratedRuntimeFiles(resolved: readonly IResolvedBindingExecution[], definition: string, hosts: readonly IResolvedHostContext[]): readonly IGeneratedRuntimeFile[] {
	const runs = (language: string) => hosts.some(({ host }) => host.language === language);
	const files: IGeneratedRuntimeFile[] = [...projectHostStorageFiles(hosts)];
	if (runs(PrimitiveLibraryLanguage.TypeScript)) {
		files.push(
			...projectRuntimeLibraryFiles(PrimitiveLibraryLanguage.TypeScript, RUNTIME_LIBRARY_UI_DIRECTORY),
			{ path: RUNTIME_UI_DEFINITION_FILE, content: definition },
			{ path: FRONTEND_RUNTIME_HOST_FILE, content: frontendRuntimeHost(resolved) },
		);
	}
	if (runs(PrimitiveLibraryLanguage.CSharp)) {
		files.push(...projectRuntimeLibraryFiles(PrimitiveLibraryLanguage.CSharp, RUNTIME_LIBRARY_API_DIRECTORY));
	}
	return Object.freeze(files.map(file => Object.freeze(file)).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
