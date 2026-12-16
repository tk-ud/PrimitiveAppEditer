/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - ASP.NET Core API and Next.js application projection (build.web-program)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Web Application Program)
 *--------------------------------------------------------------------------------------------*/

import { IApplicationDependencies, NpmDependencySection, projectNpmSection, projectNuGetPackageReferences } from './applicationDependencies.js';
import { ApplicationOutputProjection, IApplicationOutput, projectApplicationOutput } from './applicationOutput.js';
import { BuildValidationError, BuildValidationStage, IBuildAuthoringData, POSTGRESQL_WEB_APPLICATION_OUTPUT } from './buildValidation.js';
import { getPostgresqlUniqueConstraintName, IPostgresqlSchema, projectPostgresqlSchema, SCHEMA_HISTORY_DDL } from './postgresqlProjection.js';
import { projectApplicationDefinitionRegistry } from './applicationDefinitionRegistry.js';
import { createAssetManifest, IAssetContextLayout, IAssetProjection, IApplicationDefinitionAsset, projectApplicationDefinitionAssets, rejectAssetOutputCollisions, serializeAssetManifest } from './assetManifest.js';
import { EnumRegistryIndex } from './enumRegistry.js';
import { projectRelationDefinitions } from './relationRegistry.js';
import { isEnumRegistryColumn, ITableRegistryColumn } from './tableRegistry.js';
import { generatedPersistenceContexts, generatedRuntimeContexts, IGeneratedRuntimeContexts, projectGeneratedRuntimeFiles, RUNTIME_PERSISTENCE_ENDPOINT } from './generatedFunctionRuntime.js';
import { bindingsInContext, corePrimitiveExecutors, IResolvedBindingExecution, postgresqlWebApplicationExecutionContexts, projectPrimitiveLibraryFiles, resolvePrimitiveLibraryIntegration } from './primitiveLibraryIntegration.js';

/**
 * ```text
 * Registry + Relation + Function Binding + Renderer Binding + Code Primitive
 *        -> Application Projection -> ASP.NET Core API | Next.js UI -> Application Output
 * ```
 *
 * The Projection is derived only from the Application Output (never from the Editor). Both programs
 * are generic Runtimes over `application.definition.json`, the serialized Application Definition:
 * the C# API connects to PostgreSQL (`Query / CRUD` and `Function Runtime`), and the Next.js UI
 * resolves a Renderer from the result. PostgreSQL identifiers come from the same
 * {@link projectPostgresqlSchema} as `001_init_postgresql.sql`, so DDL and API always agree.
 *
 * Boundary (`App Editor API / Application Language Boundary`): Application-specific Function
 * semantics are the Application's C# responsibility (`IApplicationFunction`); the generated API
 * adds no dedicated Resolver / Primitive to the App Editor and depends on no Editor internals or
 * Node transport. File layout inside the final artifact is `build.deploy`'s.
 *
 * Application Code Integration (App Editer.md 31.): the hand-written Application code selected by `include.functions /
 * scripts / config` is integrated, never interpreted. Its Authority stays in the Working Directory: the
 * projection only lists `{ path, source }` copies (see {@link IApplicationCodeFile}) whose output path is
 * derived deterministically from the Working Directory relative path ({@link mapApplicationCodePath}).
 * The generated code exposes a stable extension contract so no generated file is ever edited:
 *
 * ```text
 * C# API      IApplicationFunction  every implementation in the assembly is registered and resolved by executor
 *             IApplicationModule    discovered by the generated Program.cs (assembly scan, FullName order):
 *                                   ConfigureServices(services, configuration) / MapEndpoints(endpoints)
 *             Authentication / Authorization: the Module's registration (incl. a FallbackPolicy) applies to generated
 *                                   and Application endpoints; pipeline CORS -> authentication -> authorization -> endpoints
 * Next.js UI  ui/app/<route>/page.tsx                     Application pages, routed by the App Router
 *             ui/application/renderers.(tsx|ts)           export rendererComponents (executor -> component)
 *             ui/lib/application.ts (generated)           applicationRendererComponents / applicationRoutes
 * ```
 */

export const WEB_PROGRAM_DEFINITION_FILE = 'application.definition.json';

/** One generated file, relative to the web program projection root. */
export interface IWebProgramFile {
	readonly path: string;
	readonly content: string;
}

/** One hand-written Application code file copied from the Working Directory into the Output. */
export interface IApplicationCodeFile {
	/** Output path, relative to the web program projection root. */
	readonly path: string;
	/** Working Directory relative path: the Authority, only read by the Build. */
	readonly source: string;
}

/**
 * One Asset Resource file (31. Asset Resource Integration): the exact bytes of the selected Asset's `source` that the
 * Asset Manifest hashed, written byte for byte (never re-read, converted or merged by content).
 */
export interface IWebProgramAssetFile {
	/** Output path, relative to the web program projection root (`ui/public/assets/<uuid><.ext>` / `api/Assets/<uuid><.ext>`). */
	readonly path: string;
	readonly uuid: string;
	readonly bytes: Uint8Array;
}

export interface IWebProgramProjection {
	readonly schema: IPostgresqlSchema;
	/** `api/` (ASP.NET Core), `ui/` (Next.js) and the shared Application Definition, sorted by path. Includes the Asset Manifests. */
	readonly files: readonly IWebProgramFile[];
	/** Application code selected by `include.functions / scripts / config`, sorted by path. */
	readonly application: readonly IApplicationCodeFile[];
	/** Asset Resources of the selected Assets (frontend and backend Execution Context), sorted by path. */
	readonly assets: readonly IWebProgramAssetFile[];
}

// #region Application Code Integration

/** Working Directory root of the Application's Next.js code: mirrored into the generated `ui/` project. */
export const APPLICATION_UI_SOURCE_DIRECTORY = 'functions/ui/';
/** Working Directory root of the Application's C# code (`*.cs`). */
export const APPLICATION_FUNCTIONS_SOURCE_DIRECTORY = 'functions/';
/** Output area of the Application's C# code inside the ASP.NET Core project (compiled with it). */
export const APPLICATION_API_DIRECTORY = 'api/Application/';
/** Output area of every other Application content (functions / scripts / config), keeping its relative path. */
export const APPLICATION_CONTENT_DIRECTORY = 'application/';
/** Output area of the csharp Primitive Library implementations inside the ASP.NET Core project (31. Primitive Library Integration). */
export const PRIMITIVE_LIBRARY_API_DIRECTORY = 'api/PrimitiveLibrary/';
/** Output area of the typescript Primitive Library implementations inside the Next.js UI project. */
export const PRIMITIVE_LIBRARY_UI_DIRECTORY = 'ui/lib/primitive-library/';
/** Application renderer registration module inside the UI project (`export const rendererComponents`). */
const APPLICATION_RENDERERS_MODULES = ['ui/application/renderers.tsx', 'ui/application/renderers.ts'];

export const enum ApplicationCodeKind {
	Functions = 'functions',
	Scripts = 'scripts',
	Config = 'config',
}

/**
 * Working Directory relative path -> output path. Deterministic and injective per kind:
 *
 * ```text
 * include.functions  functions/ui/<rest>   -> ui/<rest>                 (Next.js UI project)
 * include.functions  functions/<rest>.cs   -> api/Application/<rest>.cs (compiled into the C# API project)
 * include.functions  other                 -> application/<path>
 * include.scripts / include.config         -> application/<path>
 * ```
 */
export function mapApplicationCodePath(kind: ApplicationCodeKind, source: string): string {
	if (kind === ApplicationCodeKind.Functions) {
		if (source.startsWith(APPLICATION_UI_SOURCE_DIRECTORY)) {
			return `ui/${source.slice(APPLICATION_UI_SOURCE_DIRECTORY.length)}`;
		}
		if (source.startsWith(APPLICATION_FUNCTIONS_SOURCE_DIRECTORY) && source.endsWith('.cs')) {
			return `${APPLICATION_API_DIRECTORY}${source.slice(APPLICATION_FUNCTIONS_SOURCE_DIRECTORY.length)}`;
		}
	}
	return `${APPLICATION_CONTENT_DIRECTORY}${source}`;
}

function byPath<T extends { readonly path: string }>(a: T, b: T): number {
	return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

/** Every Application code file the Output carries, sorted by path; an identical copy listed twice appears once. */
export function createApplicationCodeFiles(output: IApplicationOutput): readonly IApplicationCodeFile[] {
	const files = new Map<string, IApplicationCodeFile>();
	for (const [kind, sources] of [
		[ApplicationCodeKind.Functions, output.program.functions],
		[ApplicationCodeKind.Scripts, output.program.scripts],
		[ApplicationCodeKind.Config, output.program.config],
	] as const) {
		for (const source of sources) {
			const path = mapApplicationCodePath(kind, source);
			const known = files.get(path);
			if (known && known.source !== source) {
				throw new BuildValidationError(BuildValidationStage.BuildConfiguration, `Application code '${source}' and '${known.source}' map to the same output path '${path}'`);
			}
			files.set(path, Object.freeze({ path, source }));
		}
	}
	return Object.freeze([...files.values()].sort(byPath));
}

/**
 * Build Validation: an Application code file whose output path equals a generated file (compared
 * case-insensitively, so no file system can merge them) is rejected; the generated file is never overwritten.
 */
export function rejectApplicationCodeCollisions(application: readonly IApplicationCodeFile[], generated: readonly string[]): void {
	const reserved = new Map(generated.map(path => [path.toLowerCase(), path]));
	for (const file of application) {
		const clash = reserved.get(file.path.toLowerCase());
		if (clash !== undefined) {
			throw new BuildValidationError(BuildValidationStage.BuildConfiguration, `Application code '${file.source}' maps to '${file.path}', which collides with the generated file '${clash}'`);
		}
	}
}

/** `ui/app/<segments>/page.<ext>` -> the static route; route groups `(x)` are dropped, dynamic / private / parallel routes are not listed. */
function applicationRoute(path: string): string | undefined {
	const match = /^ui\/app\/(.+)\/page\.(tsx|ts|jsx|js)$/.exec(path);
	if (!match) {
		return undefined;
	}
	const segments = match[1].split('/');
	if (segments.some(segment => /^[\[@_]/.test(segment))) {
		return undefined;
	}
	const route = segments.filter(segment => !/^\(.*\)$/.test(segment));
	return route.length === 0 ? undefined : `/${route.join('/')}`;
}

// #region Asset Resource Integration (31.): output paths

/**
 * PostgreSQL Web Application Output Asset placement (31. Asset Resource Integration): frontend Resources under
 * `ui/public/assets/` (Next.js static files, Manifest resource `assets/<file>`), backend Resources under `api/Assets/`
 * (Manifest resource `Assets/<file>`, relative to the publish base directory).
 */
export const webProgramAssetLayouts: ReadonlyMap<string, IAssetContextLayout> = new Map<string, IAssetContextLayout>([
	['frontend', { resource: name => `assets/${name}`, output: name => `ui/public/assets/${name}` }],
	['backend', { resource: name => `Assets/${name}`, output: name => `api/Assets/${name}` }],
]);

/** The Asset Manifest output path of each Execution Context. */
export const webProgramAssetManifestFiles: ReadonlyMap<string, string> = new Map([
	['frontend', 'ui/lib/asset-manifest.json'],
	['backend', 'api/Assets/asset-manifest.json'],
]);

/**
 * Asset Validate, output path collision (31. Asset Resource Integration / Build Validation): the Resource and Manifest
 * paths of the selected Assets in this Build target's layout must not equal (ignoring case) a generated file or an
 * Application code output path. A collision is a stage Asset BuildValidationError naming the asset uuid; nothing is
 * overwritten. Runs inside the Build before anything is written, like the Application code collision reject.
 */
function rejectWebProgramAssetOutputCollisions(projection: IAssetProjection, generated: readonly IWebProgramFile[], application: readonly IApplicationCodeFile[]): void {
	const { resources } = projection;
	rejectAssetOutputCollisions(
		[...resources.map(resource => ({ path: resource.path, uuid: resource.uuid })), ...[...webProgramAssetManifestFiles.values()].map(path => ({ path }))],
		[
			...generated.map(file => ({ path: file.path, origin: 'the generated file' })),
			...application.map(file => ({ path: file.path, origin: `Application code '${file.source}'` })),
		],
	);
}

/** The generated frontend Asset resolver module (imports `ui/lib/asset-manifest.json`). */
export const WEB_PROGRAM_UI_ASSETS_FILE = 'ui/lib/assets.ts';
/** The generated Migration Runner / Schema Version Check (31. PostgreSQL Schema Migration). */
export const WEB_PROGRAM_API_SCHEMA_MIGRATION_FILE = 'api/SchemaMigration.cs';

/** The generated backend Asset resolver (`IAssetResolver`, DI registered by Program.cs). */
export const WEB_PROGRAM_API_ASSET_RESOLVER_FILE = 'api/AssetResolver.cs';

/**
 * `ui/lib/assets.ts` (31. Asset Resource Integration, frontend): `resolveAsset(uuid)` -> `{ uuid, kind, name, label, metadata,
 * media_type, size, sha256, url }` from the frontend Asset Manifest (`./asset-manifest.json`) and the Registry values of the
 * Application Definition `assets`. `url` is the Next.js static file URL of the Resource under the configured basePath, so
 * Application code never builds a path. An unknown uuid throws AssetResolveError (no fallback). Nothing reads the Working
 * Directory, project.sqlite or the Editor.
 */
function serializeUiAssets(assets: readonly IApplicationDefinitionAsset[]): string {
	const registry: Record<string, { name: string; label: string; metadata: Readonly<Record<string, unknown>> }> = {};
	for (const asset of assets) {
		registry[asset.uuid] = { name: asset.name, label: asset.label, metadata: asset.metadata };
	}
	return [
		'// Generated by the Build (App Editer.md 31. Asset Resource Integration). Do not edit.',
		'// Asset UUID -> the Asset Resource served by Next.js from public/assets/ (the frontend Asset Manifest: ./asset-manifest.json).',
		`import manifest from './asset-manifest.json';`,
		'',
		'export type AssetKind = \'image\' | \'sprite\' | \'audio\' | \'font\' | \'shader\' | \'other\';',
		'',
		'/** A resolved Asset: the Registry values of the Application Definition `assets` and the frontend Asset Manifest entry. */',
		'export interface AssetDescriptor {',
		'\treadonly uuid: string;',
		'\treadonly kind: AssetKind;',
		'\treadonly name: string;',
		'\treadonly label: string;',
		'\treadonly metadata: Readonly<Record<string, unknown>>;',
		'\treadonly media_type: string;',
		'\treadonly size: number;',
		'\t/** SHA-256 (lower-case hex) of the Resource bytes. */',
		'\treadonly sha256: string;',
		'\t/** URL of the Resource (Next.js static file, basePath included). */',
		'\treadonly url: string;',
		'}',
		'',
		'interface AssetManifestEntry {',
		'\treadonly uuid: string;',
		'\treadonly kind: AssetKind;',
		'\treadonly media_type: string;',
		'\treadonly size: number;',
		'\treadonly sha256: string;',
		'\treadonly resource: string;',
		'}',
		'',
		'/** The uuid is not in the Asset Manifest of this Application Output (no fallback, empty image or JSON view replaces it). */',
		'export class AssetResolveError extends Error {',
		'\tconstructor(readonly uuid: string) {',
		'\t\tsuper(`Asset \'${uuid}\' is not in the Asset Manifest`);',
		'\t\tthis.name = \'AssetResolveError\';',
		'\t}',
		'}',
		'',
		'/** Registry values (name / label / metadata) of the Application Definition `assets`, by uuid. */',
		`const registry: Readonly<Record<string, { readonly name: string; readonly label: string; readonly metadata: Readonly<Record<string, unknown>> }>> = ${JSON.stringify(registry, null, '\t')};`,
		'',
		'const entries: readonly AssetManifestEntry[] = (manifest as { readonly assets: readonly AssetManifestEntry[] }).assets;',
		'',
		'/** The Next.js basePath (inlined by Next.js from next.config `basePath`; empty when none is configured). */',
		'const basePath: string = process.env.__NEXT_ROUTER_BASEPATH ?? \'\';',
		'',
		'const descriptors: ReadonlyMap<string, AssetDescriptor> = new Map(entries.map(entry => {',
		'\tconst values = registry[entry.uuid];',
		'\tif (!values) {',
		'\t\tthrow new Error(`Asset Manifest entry \'${entry.uuid}\' is not in the Application Definition assets`);',
		'\t}',
		'\tconst descriptor: AssetDescriptor = Object.freeze({',
		'\t\tuuid: entry.uuid, kind: entry.kind, name: values.name, label: values.label, metadata: values.metadata,',
		'\t\tmedia_type: entry.media_type, size: entry.size, sha256: entry.sha256, url: `${basePath}/${entry.resource}`,',
		'\t});',
		'\treturn [entry.uuid, descriptor] as const;',
		'}));',
		'',
		'/** Every Asset of this Application Output, in Asset Manifest order. */',
		'export const assets: readonly AssetDescriptor[] = Object.freeze([...descriptors.values()]);',
		'',
		'/** Resolves an Asset UUID to its descriptor. Throws AssetResolveError for a uuid that is not in the Asset Manifest. */',
		'export function resolveAsset(uuid: string): AssetDescriptor {',
		'\tconst descriptor = typeof uuid === \'string\' ? descriptors.get(uuid.toLowerCase()) : undefined;',
		'\tif (!descriptor) {',
		'\t\tthrow new AssetResolveError(String(uuid));',
		'\t}',
		'\treturn descriptor;',
		'}',
		'',
	].join('\n');
}

/**
 * `api/AssetResolver.cs` (31. Asset Resource Integration, backend): `IAssetResolver.Resolve(uuid)` -> descriptor + `OpenRead()`
 * over the Asset Resources copied to the publish output (`Assets/`, relative to the base directory). An unknown uuid throws
 * AssetNotFoundException. No Asset HTTP endpoint is generated (an Application that needs one adds it in an Application Module).
 */
const assetResolverCs = () => `using System.Text.Json;

namespace ${API_NAMESPACE};

/// <summary>The Asset UUID is not in the Asset Manifest of this Application Output (no fallback).</summary>
public sealed class AssetNotFoundException : Exception
{
\tpublic AssetNotFoundException(string uuid) : base($"Asset '{uuid}' is not in the Asset Manifest")
\t{
\t\tUuid = uuid;
\t}

\tpublic string Uuid { get; }
}

/// <summary>A resolved Asset: the Registry values of the Application Definition <c>assets</c> and the backend Asset Manifest entry.</summary>
public sealed class AssetDescriptor
{
\tprivate readonly string path;

\tinternal AssetDescriptor(string uuid, string kind, string name, string label, JsonElement metadata, string mediaType, long size, string sha256, string resource, string path)
\t{
\t\tUuid = uuid;
\t\tKind = kind;
\t\tName = name;
\t\tLabel = label;
\t\tMetadata = metadata;
\t\tMediaType = mediaType;
\t\tSize = size;
\t\tSha256 = sha256;
\t\tResource = resource;
\t\tthis.path = path;
\t}

\tpublic string Uuid { get; }
\tpublic string Kind { get; }
\tpublic string Name { get; }
\tpublic string Label { get; }
\tpublic JsonElement Metadata { get; }
\tpublic string MediaType { get; }
\tpublic long Size { get; }
\t/// <summary>SHA-256 (lower-case hex) of the Resource bytes.</summary>
\tpublic string Sha256 { get; }
\t/// <summary>The Resource reference relative to the publish base directory (<c>Assets/&lt;uuid&gt;&lt;.ext&gt;</c>).</summary>
\tpublic string Resource { get; }

\t/// <summary>Opens the Asset Resource of the publish output for reading.</summary>
\tpublic Stream OpenRead() => File.OpenRead(path);
}

/// <summary>Asset UUID -> Asset Resource of this Application Output (registered in DI by the generated Program.cs).</summary>
public interface IAssetResolver
{
\t/// <summary>Every Asset of this Application Output, in Asset Manifest order.</summary>
\tIReadOnlyList<AssetDescriptor> Assets { get; }

\t/// <summary>Resolves an Asset UUID. Throws <see cref="AssetNotFoundException"/> for a uuid that is not in the Asset Manifest.</summary>
\tAssetDescriptor Resolve(string uuid);
}

/// <summary>Resolves against <c>Assets/asset-manifest.json</c> of the base directory only: the Asset Resources are part of this Application Output (no Editor or authoring data is read).</summary>
public sealed class AssetResolver : IAssetResolver
{
\tpublic const string ManifestPath = "Assets/asset-manifest.json";

\tprivate readonly Dictionary<string, AssetDescriptor> byUuid = new(StringComparer.Ordinal);

\tpublic AssetResolver(string baseDirectory, ApplicationDefinition definition)
\t{
\t\tvar root = Path.GetFullPath(baseDirectory);
\t\tvar registry = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
\t\tif (definition.Root.TryGetProperty("assets", out var assets))
\t\t{
\t\t\tforeach (var asset in assets.EnumerateArray())
\t\t\t{
\t\t\t\tregistry[asset.GetProperty("uuid").GetString()!] = asset;
\t\t\t}
\t\t}
\t\tusing var manifest = JsonDocument.Parse(File.ReadAllText(Path.Combine(root, ManifestPath)));
\t\tvar list = new List<AssetDescriptor>();
\t\tforeach (var entry in manifest.RootElement.GetProperty("assets").EnumerateArray())
\t\t{
\t\t\tvar uuid = entry.GetProperty("uuid").GetString()!;
\t\t\tif (!registry.TryGetValue(uuid, out var values))
\t\t\t{
\t\t\t\tthrow new InvalidOperationException($"Asset Manifest entry '{uuid}' is not in the Application Definition assets");
\t\t\t}
\t\t\tvar resource = entry.GetProperty("resource").GetString()!;
\t\t\tvar path = Path.GetFullPath(Path.Combine(root, resource));
\t\t\tif (!path.StartsWith(root.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar, StringComparison.Ordinal))
\t\t\t{
\t\t\t\tthrow new InvalidOperationException($"Asset Manifest entry '{uuid}' resource '{resource}' is outside the base directory");
\t\t\t}
\t\t\tvar descriptor = new AssetDescriptor(uuid, entry.GetProperty("kind").GetString()!, values.GetProperty("name").GetString()!, values.GetProperty("label").GetString()!,
\t\t\t\tvalues.GetProperty("metadata").Clone(), entry.GetProperty("media_type").GetString()!, entry.GetProperty("size").GetInt64(), entry.GetProperty("sha256").GetString()!, resource, path);
\t\t\tlist.Add(descriptor);
\t\t\tbyUuid[uuid] = descriptor;
\t\t}
\t\tAssets = list;
\t}

\tpublic IReadOnlyList<AssetDescriptor> Assets { get; }

\tpublic AssetDescriptor Resolve(string uuid) =>
\t\tuuid is not null && byUuid.TryGetValue(uuid.ToLowerInvariant(), out var descriptor) ? descriptor : throw new AssetNotFoundException(uuid ?? string.Empty);
}
`;

// #endregion

/** `ui/lib/application.ts`: the generated seam through which Application UI code is registered. */
function serializeUiApplication(application: readonly IApplicationCodeFile[]): string {
	const paths = new Set(application.map(file => file.path));
	const renderers = APPLICATION_RENDERERS_MODULES.find(module => paths.has(module));
	const routes = [...new Set(application.map(file => applicationRoute(file.path)).filter((route): route is string => route !== undefined))].sort();
	const lines = [
		'// Generated by the Build from the included Application code (App Editer.md 31. Application Code Integration). Do not edit.',
		`import type { RendererComponent, RendererErrorHandler } from './renderers';`,
	];
	if (renderers) {
		lines.push(`import { rendererComponents as registered } from '../application/renderers';`);
		lines.push(`import * as applicationRendererModule from '../application/renderers';`);
	}
	lines.push(
		'',
		'/** Renderer components the Application registers (`ui/application/renderers.tsx`: `export const rendererComponents`). */',
		`export const applicationRendererComponents: Readonly<Record<string, RendererComponent>> = ${renderers ? 'registered' : '{}'};`,
		'',
		'/**',
		' * Renderer error notification (31. Asset Resource Integration): the optional `export const onRendererError` of',
		' * `ui/application/renderers.tsx` is called when a Renderer is not drawn because a bound value cannot be resolved.',
		' */',
		...(renderers ? [
			'const applicationRendererMembers: Readonly<Record<string, unknown>> = applicationRendererModule;',
			`export const applicationRendererErrorHandler: RendererErrorHandler | undefined = typeof applicationRendererMembers['onRendererError'] === 'function' ? applicationRendererMembers['onRendererError'] as RendererErrorHandler : undefined;`,
		] : [
			'export const applicationRendererErrorHandler: RendererErrorHandler | undefined = undefined;',
		]),
		'',
		'/** Static routes of the Application pages (`ui/app/<route>/page.tsx`). */',
		`export const applicationRoutes: readonly string[] = ${JSON.stringify(routes)};`,
		'',
	);
	return lines.join('\n');
}

// #endregion

// #region Application Definition

/**
 * Serializes the Application Definition (Schema / Binding). Seed Raw Data stays in `002_seed_data.sql`.
 * Each `kind: enum` column (and array of enum) carries the `values[].value` of its `enum_registry` entry (`enumValues`,
 * 11. Usage: Input Validation), so Request Validation derives its rule from the Definition only; other columns carry
 * `null`. An array column carries its `elementKind` (8. Array); a `unique: true` column carries the name of its
 * PostgreSQL UNIQUE constraint (`uniqueConstraint`), through which the API maps a unique violation to 409 (8. Unique).
 * The last key `registry` is the complete Registry Projection (31. Application Definition Registry Projection,
 * {@link projectApplicationDefinitionRegistry}); the keys before it are unchanged and the generated API reads only them.
 */
function serializeDefinition(output: IApplicationOutput, schema: IPostgresqlSchema): string {
	const { definition } = output;
	const enums = new EnumRegistryIndex(definition.schema.enums);
	const registryColumns = new Map<string, ITableRegistryColumn>(definition.schema.tables.flatMap(table => table.columns.map(column => [column.uuid, column] as const)));
	const enumValues = (registryUuid: string | undefined): readonly string[] | null => {
		const column = registryUuid === undefined ? undefined : registryColumns.get(registryUuid);
		return column && isEnumRegistryColumn(column) ? enums.resolveColumn(column).values.map(value => value.value) : null;
	};
	return `${JSON.stringify({
		tables: schema.tables.map(table => ({
			uuid: table.registryUuid,
			schema: table.schema,
			name: table.name,
			columns: table.columns.map(column => ({
				uuid: column.registryUuid ?? null, name: column.name, kind: column.kind, notNull: column.notNull, searchable: column.searchable, enumValues: enumValues(column.registryUuid),
				elementKind: column.elementKind, unique: column.unique, uniqueConstraint: column.unique ? getPostgresqlUniqueConstraintName(table, column) : null,
			})),
		})),
		relations: projectRelationDefinitions(definition.schema.relations, definition.schema.tables),
		functions: definition.schema.functions,
		renderers: definition.schema.renderers,
		bindings: {
			functions: definition.binding.functions,
			dependencies: definition.binding.dependencies,
			renderers: definition.binding.renderers,
		},
		registry: projectApplicationDefinitionRegistry(definition.schema),
		assets: projectApplicationDefinitionAssets(output.program.assets),
	}, null, '\t')}\n`;
}

// #endregion

// #region ASP.NET Core API

const API_NAMESPACE = 'PrimitiveApplication.Api';

/**
 * The C# API project file. PackageReferences are the generated dependency set (Build target notation) followed by the
 * Application Dependency Declaration's NuGet entries projected to the exact interval `[version]` (App Editer 31.).
 */
const csproj = (dependencies: IApplicationDependencies) => `<Project Sdk="Microsoft.NET.Sdk.Web">
\t<PropertyGroup>
\t\t<TargetFramework>net8.0</TargetFramework>
\t\t<Nullable>enable</Nullable>
\t\t<ImplicitUsings>enable</ImplicitUsings>
\t\t<RootNamespace>${API_NAMESPACE}</RootNamespace>
\t</PropertyGroup>
\t<ItemGroup>
${projectNuGetPackageReferences(dependencies, '\t\t')}
\t</ItemGroup>
\t<ItemGroup>
\t\t<Content Include="../${WEB_PROGRAM_DEFINITION_FILE}" Link="${WEB_PROGRAM_DEFINITION_FILE}" CopyToOutputDirectory="PreserveNewest" />
\t</ItemGroup>
\t<!-- Schema Migration: the Schema Releases (Migrations/manifest.json, <seq>.snapshot.json, <seq>.sql) are copied to the build / publish output; the Migration Runner and the Schema Version Check read them from the base directory. -->
\t<ItemGroup>
\t\t<Content Remove="Migrations/**" />
\t\t<None Remove="Migrations/**" />
\t\t<Content Include="Migrations/**" CopyToOutputDirectory="PreserveNewest" CopyToPublishDirectory="PreserveNewest" />
\t</ItemGroup>
\t<!-- Asset Resource Integration: the Asset Resources and the Asset Manifest (Assets/) are copied to the build / publish output; IAssetResolver reads them from the base directory. -->
\t<ItemGroup>
\t\t<Content Remove="Assets/**" />
\t\t<None Remove="Assets/**" />
\t\t<Content Include="Assets/**" CopyToOutputDirectory="PreserveNewest" CopyToPublishDirectory="PreserveNewest" />
\t</ItemGroup>
</Project>
`;

const APPSETTINGS = `{
\t"ConnectionStrings": {
\t\t"Application": "Host=localhost;Database=application;Username=application;Password="
\t},
\t"Logging": { "LogLevel": { "Default": "Information" } },
\t"AllowedHosts": "*"
}
`;

const DEFINITION_CS = `using System.Text.Json;

namespace ${API_NAMESPACE};

/// <summary>
/// One column. <c>EnumValues</c> is the <c>enum_registry</c> <c>values[].value</c> list of a <c>kind: enum</c> column (or an array of enum),
/// otherwise null. <c>ElementKind</c> is the element kind of a <c>kind: array</c> column. <c>UniqueConstraint</c> is the PostgreSQL
/// UNIQUE constraint of a <c>unique: true</c> column.
/// </summary>
public sealed record ColumnDefinition(string? Uuid, string Name, string Kind, bool NotNull, bool Searchable, IReadOnlyList<string>? EnumValues, string? ElementKind = null, bool Unique = false, string? UniqueConstraint = null);

public sealed record TableDefinition(string Uuid, string Schema, string Name, IReadOnlyList<ColumnDefinition> Columns)
{
\tpublic string Qualified => $"{Quote(Schema)}.{Quote(Name)}";

\tpublic static string Quote(string identifier) => "\\"" + identifier.Replace("\\"", "\\"\\"") + "\\"";
}

/// <summary>The Application Definition projected by the Build. The only source of table / column identifiers.</summary>
public sealed class ApplicationDefinition
{
\tpublic IReadOnlyList<TableDefinition> Tables { get; }
\tpublic JsonElement Functions { get; }
\tpublic JsonElement Renderers { get; }
\tpublic JsonElement Bindings { get; }
\t/// <summary>The whole <c>application.definition.json</c> (the generated Function Runtime builds its Plan from it at Load).</summary>
\tpublic JsonElement Root { get; }

\tprivate ApplicationDefinition(JsonDocument document)
\t{
\t\tvar root = document.RootElement;
\t\tRoot = root.Clone();
\t\tTables = JsonSerializer.Deserialize<List<TableDefinition>>(root.GetProperty("tables"), new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
\t\tFunctions = root.GetProperty("functions").Clone();
\t\tRenderers = root.GetProperty("renderers").Clone();
\t\tBindings = root.GetProperty("bindings").Clone();
\t}

\tpublic static ApplicationDefinition Load(string path)
\t{
\t\tusing var document = JsonDocument.Parse(File.ReadAllText(path));
\t\treturn new ApplicationDefinition(document);
\t}

\tpublic TableDefinition? Find(string schema, string name) => Tables.FirstOrDefault(t => t.Schema == schema && t.Name == name);
}
`;

const TABLE_RUNTIME_CS = `using System.Globalization;
using System.Text.Json;
using Npgsql;
using NpgsqlTypes;

namespace ${API_NAMESPACE};

/// <summary>Query / CRUD against PostgreSQL. Identifiers come only from the Application Definition; values are always parameters.</summary>
public sealed class TableRuntime(NpgsqlDataSource dataSource)
{
\tprivate const string RowIdentity = "uuid";

\tpublic async Task<IReadOnlyList<Dictionary<string, object?>>> SelectAsync(TableDefinition table, CancellationToken cancellation)
\t{
\t\tawait using var command = dataSource.CreateCommand($"SELECT * FROM {table.Qualified} ORDER BY {TableDefinition.Quote(RowIdentity)}");
\t\treturn await ReadAsync(table, command, cancellation);
\t}

\tpublic async Task<Dictionary<string, object?>?> SelectOneAsync(TableDefinition table, Guid uuid, CancellationToken cancellation)
\t{
\t\tawait using var command = dataSource.CreateCommand($"SELECT * FROM {table.Qualified} WHERE {TableDefinition.Quote(RowIdentity)} = $1");
\t\tcommand.Parameters.AddWithValue(NpgsqlDbType.Uuid, uuid);
\t\treturn (await ReadAsync(table, command, cancellation)).FirstOrDefault();
\t}

\tpublic async Task InsertAsync(TableDefinition table, Guid uuid, JsonElement values, CancellationToken cancellation)
\t{
\t\tvar columns = table.Columns.Where(c => c.Name != RowIdentity && values.TryGetProperty(c.Name, out _)).ToList();
\t\tvar names = new[] { RowIdentity }.Concat(columns.Select(c => c.Name)).Select(TableDefinition.Quote);
\t\tvar placeholders = Enumerable.Range(1, columns.Count + 1).Select(i => "$" + i);
\t\tawait using var command = dataSource.CreateCommand($"INSERT INTO {table.Qualified} ({string.Join(", ", names)}) VALUES ({string.Join(", ", placeholders)})");
\t\tcommand.Parameters.AddWithValue(NpgsqlDbType.Uuid, uuid);
\t\tforeach (var column in columns)
\t\t{
\t\t\tcommand.Parameters.Add(Parameter(column, values.GetProperty(column.Name)));
\t\t}
\t\tawait command.ExecuteNonQueryAsync(cancellation);
\t}

\tpublic async Task<bool> UpdateAsync(TableDefinition table, Guid uuid, JsonElement values, CancellationToken cancellation)
\t{
\t\tvar columns = table.Columns.Where(c => c.Name != RowIdentity && values.TryGetProperty(c.Name, out _)).ToList();
\t\tif (columns.Count == 0)
\t\t{
\t\t\treturn await SelectOneAsync(table, uuid, cancellation) is not null;
\t\t}
\t\tvar assignments = columns.Select((c, i) => $"{TableDefinition.Quote(c.Name)} = \${i + 1}");
\t\tawait using var command = dataSource.CreateCommand($"UPDATE {table.Qualified} SET {string.Join(", ", assignments)} WHERE {TableDefinition.Quote(RowIdentity)} = \${columns.Count + 1}");
\t\tforeach (var column in columns)
\t\t{
\t\t\tcommand.Parameters.Add(Parameter(column, values.GetProperty(column.Name)));
\t\t}
\t\tcommand.Parameters.AddWithValue(NpgsqlDbType.Uuid, uuid);
\t\treturn await command.ExecuteNonQueryAsync(cancellation) > 0;
\t}

\tpublic async Task<bool> DeleteAsync(TableDefinition table, Guid uuid, CancellationToken cancellation)
\t{
\t\tawait using var command = dataSource.CreateCommand($"DELETE FROM {table.Qualified} WHERE {TableDefinition.Quote(RowIdentity)} = $1");
\t\tcommand.Parameters.AddWithValue(NpgsqlDbType.Uuid, uuid);
\t\treturn await command.ExecuteNonQueryAsync(cancellation) > 0;
\t}

\tprivate static async Task<IReadOnlyList<Dictionary<string, object?>>> ReadAsync(TableDefinition table, NpgsqlCommand command, CancellationToken cancellation)
\t{
\t\tvar rows = new List<Dictionary<string, object?>>();
\t\tawait using var reader = await command.ExecuteReaderAsync(cancellation);
\t\twhile (await reader.ReadAsync(cancellation))
\t\t{
\t\t\tvar row = new Dictionary<string, object?>();
\t\t\tfor (var i = 0; i < reader.FieldCount; i++)
\t\t\t{
\t\t\t\tvar name = reader.GetName(i);
\t\t\t\tvar column = table.Columns.FirstOrDefault(c => c.Name == name);
\t\t\t\trow[name] = reader.IsDBNull(i) ? null : ResponseValue.FromDatabase(column?.Kind, column?.ElementKind, reader.GetValue(i));
\t\t\t}
\t\t\trows.Add(row);
\t\t}
\t\treturn rows;
\t}

\t/// <summary>Kind Dispatch of the column kind to the PostgreSQL parameter type.</summary>
\tprivate static NpgsqlParameter Parameter(ColumnDefinition column, JsonElement value)
\t{
\t\tif (value.ValueKind == JsonValueKind.Null)
\t\t{
\t\t\treturn new NpgsqlParameter { Value = DBNull.Value };
\t\t}
\t\treturn column.Kind switch
\t\t{
\t\t\t"uuid" => new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Uuid, Value = value.GetGuid() },
\t\t\t"int" => new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Bigint, Value = value.GetInt64() },
\t\t\t"double" => new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Double, Value = value.GetDouble() },
\t\t\t"bool" => new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Boolean, Value = value.GetBoolean() },
\t\t\t"date" => new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Date, Value = DateOnly.ParseExact(value.GetString()!, "yyyy-MM-dd", CultureInfo.InvariantCulture) },
\t\t\t// 8. Date / Timestamp: the explicit offset (checked by RequestValidation) is applied and the instant is stored as UTC.
\t\t\t"timestamp" => new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.TimestampTz, Value = DateTimeOffset.Parse(value.GetString()!, CultureInfo.InvariantCulture, DateTimeStyles.None).UtcDateTime },
\t\t\t"json" => new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Jsonb, Value = value.GetRawText() },
\t\t\t// 8. Array: a PostgreSQL array of the element kind (enum elements are text).
\t\t\t"array" => ArrayParameter(column.ElementKind, value),
\t\t\t_ => new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Text, Value = value.GetString() },
\t\t};
\t}

\tprivate static NpgsqlParameter ArrayParameter(string? elementKind, JsonElement value)
\t{
\t\tvar items = value.EnumerateArray().ToList();
\t\treturn elementKind switch
\t\t{
\t\t\t"uuid" => new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Uuid, Value = items.Select(i => i.GetGuid()).ToArray() },
\t\t\t"int" => new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Bigint, Value = items.Select(i => i.GetInt64()).ToArray() },
\t\t\t"double" => new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Double, Value = items.Select(i => i.GetDouble()).ToArray() },
\t\t\t"bool" => new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Boolean, Value = items.Select(i => i.GetBoolean()).ToArray() },
\t\t\t"date" => new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Date, Value = items.Select(i => DateOnly.ParseExact(i.GetString()!, "yyyy-MM-dd", CultureInfo.InvariantCulture)).ToArray() },
\t\t\t"timestamp" => new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.TimestampTz, Value = items.Select(i => DateTimeOffset.Parse(i.GetString()!, CultureInfo.InvariantCulture, DateTimeStyles.None).UtcDateTime).ToArray() },
\t\t\t_ => new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Text, Value = items.Select(i => i.GetString()!).ToArray() },
\t\t};
\t}
}

/// <summary>
/// Response Value: a stored value -> the JSON value of the column's Semantic Type (App Editer.md 31. Request Validation).
/// json -> JSON value (never a JSON string of it), timestamp -> UTC ISO 8601 (Z), date -> yyyy-MM-dd,
/// array -> JSON array whose elements are the element kind's representation.
/// </summary>
public static class ResponseValue
{
\tpublic static object? FromDatabase(string? kind, string? elementKind, object value) =>
\t\tkind == "array" && value is Array items ? items.Cast<object>().Select(item => FromDatabase(elementKind, item)).ToArray() : FromDatabase(kind, value);

\tpublic static object? FromDatabase(string? kind, object value) => (kind, value) switch
\t{
\t\t("json", string text) => JsonDocument.Parse(text).RootElement.Clone(),
\t\t("timestamp", DateTime instant) => FormatTimestamp(instant.Kind == DateTimeKind.Unspecified ? DateTime.SpecifyKind(instant, DateTimeKind.Utc) : instant.ToUniversalTime()),
\t\t("timestamp", DateTimeOffset instant) => FormatTimestamp(instant.UtcDateTime),
\t\t("date", DateTime day) => day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
\t\t("date", DateOnly day) => day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
\t\t_ => value,
\t};

\t/// <summary>yyyy-MM-ddTHH:mm:ss[.fffffff]Z: the fraction is written only when it is not zero, without trailing zeros.</summary>
\tpublic static string FormatTimestamp(DateTime utc) => utc.ToString("yyyy'-'MM'-'dd'T'HH':'mm':'ss.FFFFFFF'Z'", CultureInfo.InvariantCulture);
}
`;

const REQUEST_VALIDATION_CS = `using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace ${API_NAMESPACE};

/// <summary>
/// Request Validation for Insert / Update bodies. Rules derive only from the Application Definition (column kind / element kind /
/// not_null / enum values); every violation is collected so that one 400 ProblemDetails reports them all. Unknown keys are ignored.
/// A unique violation reported by PostgreSQL on the UNIQUE constraint of a unique column maps to 409 (<see cref="UniqueViolation"/>).
/// </summary>
public static class RequestValidation
{
\tprivate const string RowIdentity = "uuid";

\tpublic static Dictionary<string, string[]> Validate(TableDefinition table, JsonElement body, bool isInsert)
\t{
\t\tvar errors = new Dictionary<string, string[]>();
\t\tif (body.ValueKind != JsonValueKind.Object)
\t\t{
\t\t\terrors[""] = ["The request body must be a JSON object."];
\t\t\treturn errors;
\t\t}
\t\tforeach (var column in table.Columns)
\t\t{
\t\t\tvar present = body.TryGetProperty(column.Name, out var value);
\t\t\tif (column.Name == RowIdentity)
\t\t\t{
\t\t\t\tif (present && !IsValid("uuid", value, allowNull: false))
\t\t\t\t{
\t\t\t\t\terrors[column.Name] = ["Must be a UUID string."];
\t\t\t\t}
\t\t\t\tcontinue;
\t\t\t}
\t\t\tif (!present)
\t\t\t{
\t\t\t\tif (isInsert && column.NotNull)
\t\t\t\t{
\t\t\t\t\terrors[column.Name] = ["A value is required."];
\t\t\t\t}
\t\t\t\tcontinue;
\t\t\t}
\t\t\tif (value.ValueKind == JsonValueKind.Null)
\t\t\t{
\t\t\t\tif (column.NotNull)
\t\t\t\t{
\t\t\t\t\terrors[column.Name] = ["Must not be null."];
\t\t\t\t}
\t\t\t\tcontinue;
\t\t\t}
\t\t\tif (column.Kind == "array")
\t\t\t{
\t\t\t\t// 8. Array: a JSON array whose every element is a value of the element kind; an element is never null.
\t\t\t\tif (value.ValueKind != JsonValueKind.Array || !value.EnumerateArray().All(item => IsValid(column.ElementKind ?? "", item, allowNull: false)))
\t\t\t\t{
\t\t\t\t\terrors[column.Name] = ["Must be a JSON array of non-null elements. Each element: " + Expected(column.ElementKind ?? "")];
\t\t\t\t}
\t\t\t\telse if (column.ElementKind == "enum" && value.EnumerateArray().Any(item => !(column.EnumValues ?? []).Contains(item.GetString()!, StringComparer.Ordinal)))
\t\t\t\t{
\t\t\t\t\terrors[column.Name] = ["Every element must be one of the enum values: " + string.Join(", ", column.EnumValues ?? []) + "."];
\t\t\t\t}
\t\t\t}
\t\t\telse if (!IsValid(column.Kind, value, allowNull: true))
\t\t\t{
\t\t\t\terrors[column.Name] = [Expected(column.Kind)];
\t\t\t}
\t\t\telse if (column.Kind == "enum" && !(column.EnumValues ?? []).Contains(value.GetString()!, StringComparer.Ordinal))
\t\t\t{
\t\t\t\t// 11. Usage (Input Validation): only enum_registry values[].value are valid.
\t\t\t\terrors[column.Name] = ["Must be one of the enum values: " + string.Join(", ", column.EnumValues ?? []) + "."];
\t\t\t}
\t\t}
\t\treturn errors;
\t}

\t/// <summary>
\t/// 8. Unique: the errors (column name -> message) of a unique violation on <paramref name="constraint"/>, or null when the
\t/// constraint is not the UNIQUE constraint of a unique column (other DB constraints are not translated to 4xx).
\t/// </summary>
\tpublic static Dictionary<string, string[]>? UniqueViolation(TableDefinition table, string? constraint)
\t{
\t\tvar column = constraint is null ? null : table.Columns.FirstOrDefault(c => c.Unique && c.UniqueConstraint == constraint);
\t\treturn column is null ? null : new Dictionary<string, string[]> { [column.Name] = ["The value is already used by another row (unique)."] };
\t}

\t/// <summary>Kind Dispatch of the column kind to the accepted JSON type / format (the inverse of TableRuntime.Parameter).</summary>
\tinternal static bool IsValid(string kind, JsonElement value, bool allowNull)
\t{
\t\tif (value.ValueKind == JsonValueKind.Null)
\t\t{
\t\t\treturn allowNull;
\t\t}
\t\treturn kind switch
\t\t{
\t\t\t"uuid" => value.ValueKind == JsonValueKind.String && value.TryGetGuid(out _),
\t\t\t"int" => value.ValueKind == JsonValueKind.Number && value.TryGetInt64(out _),
\t\t\t"double" => value.ValueKind == JsonValueKind.Number && value.TryGetDouble(out var d) && double.IsFinite(d),
\t\t\t"bool" => value.ValueKind is JsonValueKind.True or JsonValueKind.False,
\t\t\t"date" => value.ValueKind == JsonValueKind.String && IsDate(value.GetString()!),
\t\t\t"timestamp" => value.ValueKind == JsonValueKind.String && IsTimestamp(value.GetString()!),
\t\t\t"json" => true,
\t\t\t_ => value.ValueKind == JsonValueKind.String,
\t\t};
\t}

\t/// <summary>date: a calendar day yyyy-MM-dd only (no time part, no offset).</summary>
\tinternal static bool IsDate(string text) =>
\t\tDatePattern.IsMatch(text) && DateOnly.TryParseExact(text, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);

\t/// <summary>timestamp: ISO 8601 date-time with an explicit offset (Z or +hh:mm / -hh:mm). A zone-less value is never read as UTC.</summary>
\tinternal static bool IsTimestamp(string text) =>
\t\tTimestampPattern.IsMatch(text)
\t\t&& IsDate(text[..10])
\t\t&& DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.None, out _);

\tprivate static readonly Regex DatePattern = new(@"^\\d{4}-\\d{2}-\\d{2}$", RegexOptions.CultureInvariant);
\tprivate static readonly Regex TimestampPattern = new(@"^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}(:\\d{2}(\\.\\d{1,7})?)?(Z|[+-]\\d{2}:\\d{2})$", RegexOptions.CultureInvariant);

\tprivate static string Expected(string kind) => kind switch
\t{
\t\t"uuid" => "Must be a UUID string.",
\t\t"int" => "Must be a 64-bit integer.",
\t\t"double" => "Must be a finite number.",
\t\t"bool" => "Must be true or false.",
\t\t"date" => "Must be a date string (yyyy-MM-dd) without a time part.",
\t\t"timestamp" => "Must be an ISO 8601 timestamp string with an explicit offset (Z or +hh:mm).",
\t\t_ => "Must be a string.",
\t};
}
`;

/** A C# verbatim string literal (`@"..."`, quotes doubled): any JSON text embeds safely. */
function csharpVerbatim(text: string): string {
	return `@"${text.replaceAll('"', '""')}"`;
}

/** The single-binding call table (31. Primitive Library Integration): binding uuid -> executor / constructor / parameters / kinds. */
function bindingCallTable(bindings: readonly IResolvedBindingExecution[]): Record<string, unknown> {
	const table: Record<string, unknown> = {};
	for (const binding of bindings) {
		table[binding.binding] = { executor: binding.executor, constructor: binding.constructor, parameters: binding.parameters, kinds: binding.kinds };
	}
	return table;
}

/**
 * `api/FunctionRuntime.cs`: Function Binding -> executor -> result. A Core Primitive (Primitive Library Registry executor) is
 * resolved by executor to the copied csharp Library implementation (`api/PrimitiveLibrary/`), never to an Application Function;
 * an IApplicationFunction whose Executor is a Core Primitive executor is rejected when the runtime is created (at startup,
 * before any endpoint is served). Only bindings whose `execution.contexts` include backend are executed.
 */
function functionRuntimeCs(resolved: readonly IResolvedBindingExecution[]): string {
	const backend = bindingsInContext(resolved, 'backend');
	const executors = [...new Set(backend.map(binding => binding.executor))].sort();
	const implementations = executors.map(executor => `\t\t\t["${executor}"] = global::PrimitiveAppEditor.PrimitiveLibrary.${executor}.EvaluateArguments,\n`).join('');
	return `using System.Text.Json;
using System.Text.Json.Nodes;
${executors.length > 0 ? 'using PrimitiveAppEditor.PrimitiveLibrary;\n' : ''}
namespace ${API_NAMESPACE};

/// <summary>
/// Application-specific Function. Its semantics are the Application's responsibility; the generated API only
/// resolves it by the <c>executor</c> name of <c>function_registry</c> and invokes it. Its Executor must not be a Core
/// Primitive executor (<see cref="CorePrimitives.Executors"/>): such a Function is rejected at startup.
/// </summary>
public interface IApplicationFunction
{
\tstring Executor { get; }

\tTask<JsonElement> InvokeAsync(FunctionInvocation invocation, CancellationToken cancellation);
}

public sealed record FunctionInvocation(string Executor, JsonElement Constructor, JsonElement Input, JsonElement Parameters);

/// <summary>
/// Core Primitives (App Editer.md 31. Primitive Library Integration): the Primitive Library implementations the Build copied
/// into api/PrimitiveLibrary/ for the executors of the bindings that run in the backend Execution Context.
/// </summary>
public static class CorePrimitives
{
\t/// <summary>Every Core Primitive executor of the Primitive Library Registry.</summary>
\tpublic static readonly IReadOnlySet<string> Executors = new HashSet<string>(StringComparer.Ordinal)
\t{
${corePrimitiveExecutors().map(executor => `\t\t"${executor}",\n`).join('')}\t};

${executors.length > 0 ? `\t/// <summary>executor -> csharp Library implementation (Registry-shaped arguments, resolved Kind Variables).</summary>
\tinternal static readonly IReadOnlyDictionary<string, Func<PrimitiveArguments, PrimitiveKindBindings, JsonNode?>> Implementations =
\t\tnew Dictionary<string, Func<PrimitiveArguments, PrimitiveKindBindings, JsonNode?>>(StringComparer.Ordinal)
\t\t{
${implementations}\t\t};

` : ''}\t/// <summary>Backend bindings: uuid -> executor / constructor (Constructor Bind values) / parameters (defaults) / kinds.</summary>
\tinternal static readonly JsonObject Bindings = JsonNode.Parse(${csharpVerbatim(JSON.stringify(bindingCallTable(backend)))})!.AsObject();
}

public enum FunctionInvocationStatus
{
\tOk,
\tUnknownBinding,
\tNotInBackendContext,
\tInvalidArguments,
}

public sealed record FunctionInvocationResult(FunctionInvocationStatus Status, JsonNode? Output = null, string? Detail = null);

/// <summary>Function Runtime: Function Binding -> executor -> result. Register Application Functions in the service container.</summary>
public sealed class FunctionRuntime
{
\tprivate readonly ApplicationDefinition _definition;
\tprivate readonly Dictionary<string, IApplicationFunction> _functions;

\tpublic FunctionRuntime(ApplicationDefinition definition, IEnumerable<IApplicationFunction> functions)
\t{
\t\t_definition = definition;
\t\tvar registered = functions.ToList();
\t\tforeach (var function in registered)
\t\t{
\t\t\tif (CorePrimitives.Executors.Contains(function.Executor))
\t\t\t{
\t\t\t\tthrow new InvalidOperationException($"Application Function '{function.GetType().FullName}' uses the Core Primitive executor '{function.Executor}'. Core Primitives are resolved from the Primitive Library; an Application Function must not provide or override one.");
\t\t\t}
\t\t}
\t\t_functions = registered.ToDictionary(f => f.Executor);
\t}

\tpublic async Task<FunctionInvocationResult> InvokeBindingAsync(string bindingUuid, JsonElement input, CancellationToken cancellation)
\t{
\t\tvar binding = _definition.Bindings.GetProperty("functions").EnumerateArray()
\t\t\t.Where(b => b.GetProperty("uuid").GetString() == bindingUuid).Select(b => (JsonElement?)b).FirstOrDefault();
\t\tif (binding is null)
\t\t{
\t\t\treturn new FunctionInvocationResult(FunctionInvocationStatus.UnknownBinding, Detail: $"Function Binding '{bindingUuid}' does not exist.");
\t\t}
\t\tvar execution = binding.Value.GetProperty("execution");
\t\tvar backend = execution.TryGetProperty("contexts", out var contexts) && contexts.ValueKind == JsonValueKind.Array
\t\t\t&& contexts.EnumerateArray().Any(context => context.GetString() == "backend");
\t\tif (!backend)
\t\t{
\t\t\treturn new FunctionInvocationResult(FunctionInvocationStatus.NotInBackendContext, Detail: $"Function Binding '{bindingUuid}' is not executed in the backend Execution Context.");
\t\t}
\t\tvar functionUuid = binding.Value.GetProperty("function").GetProperty("uuid").GetString();
\t\tvar entry = _definition.Functions.EnumerateArray().First(f => f.GetProperty("uuid").GetString() == functionUuid);
\t\tvar executor = entry.GetProperty("executor").GetString()!;
\t\tif (CorePrimitives.Executors.Contains(executor))
\t\t{
\t\t\treturn EvaluateCorePrimitive(bindingUuid, executor, input);
\t\t}
\t\tif (!_functions.TryGetValue(executor, out var function))
\t\t{
\t\t\tthrow new InvalidOperationException($"No Application Function is registered for executor '{executor}'.");
\t\t}
\t\tvar result = await function.InvokeAsync(
\t\t\tnew FunctionInvocation(executor, binding.Value.GetProperty("constructor"), input, binding.Value.GetProperty("parameters")),
\t\t\tcancellation);
\t\treturn new FunctionInvocationResult(FunctionInvocationStatus.Ok, JsonNode.Parse(result.GetRawText()));
\t}

\t/// <summary>
\t/// Single-binding call contract (shared with the Frontend): arguments = constructor values + parameter defaults, overridden by
\t/// the request's input / parameter values (a JSON object keyed by Registry names). An Evaluate failure is an invalid request.
\t/// </summary>
\tprivate static FunctionInvocationResult EvaluateCorePrimitive(string bindingUuid, string executor, JsonElement input)
\t{
\t\tif (input.ValueKind != JsonValueKind.Object)
\t\t{
\t\t\treturn new FunctionInvocationResult(FunctionInvocationStatus.InvalidArguments, Detail: "The request body must be a JSON object of input / parameter values.");
\t\t}
${executors.length > 0 ? `\t\tif (CorePrimitives.Bindings[bindingUuid] is not JsonObject call || !CorePrimitives.Implementations.TryGetValue(executor, out var implementation))
\t\t{
\t\t\tthrow new InvalidOperationException($"Function Binding '{bindingUuid}' (executor '{executor}') has no integrated Primitive Library implementation.");
\t\t}
\t\tvar values = new Dictionary<string, JsonNode?>(StringComparer.Ordinal);
\t\tforeach (var field in new[] { "constructor", "parameters" })
\t\t{
\t\t\tforeach (var member in call[field]!.AsObject())
\t\t\t{
\t\t\t\tvalues[member.Key] = member.Value?.DeepClone();
\t\t\t}
\t\t}
\t\tforeach (var member in input.EnumerateObject())
\t\t{
\t\t\tvalues[member.Name] = JsonNode.Parse(member.Value.GetRawText());
\t\t}
\t\tvar kinds = new Dictionary<string, string>(StringComparer.Ordinal);
\t\tforeach (var member in call["kinds"]!.AsObject())
\t\t{
\t\t\tkinds[member.Key] = member.Value!.GetValue<string>();
\t\t}
\t\ttry
\t\t{
\t\t\treturn new FunctionInvocationResult(FunctionInvocationStatus.Ok, implementation(new PrimitiveArguments(values), new PrimitiveKindBindings(kinds)));
\t\t}
\t\tcatch (PrimitiveEvaluateException e)
\t\t{
\t\t\treturn new FunctionInvocationResult(FunctionInvocationStatus.InvalidArguments, Detail: e.Message);
\t\t}` : `\t\tthrow new InvalidOperationException($"Function Binding '{bindingUuid}' (executor '{executor}') has no integrated Primitive Library implementation.");`}
\t}
}
`;
}

const APPLICATION_MODULE_CS = `using System.Reflection;

namespace ${API_NAMESPACE};

/// <summary>
/// Application Module: hand-written Application code (api/Application/) adds services and endpoints through
/// this contract. The generated Program.cs discovers every implementation at startup, so no generated file is
/// edited. An implementation needs a public parameterless constructor.
/// </summary>
public interface IApplicationModule
{
\tvoid ConfigureServices(IServiceCollection services, IConfiguration configuration) { }

\tvoid MapEndpoints(IEndpointRouteBuilder endpoints) { }
}

/// <summary>Assembly scan of the Application extension contract, in FullName order (deterministic).</summary>
public static class ApplicationModules
{
\tpublic static IReadOnlyList<IApplicationModule> Discover(Assembly assembly) =>
\t\tImplementations<IApplicationModule>(assembly).Select(type => (IApplicationModule)(Activator.CreateInstance(type)
\t\t\t?? throw new InvalidOperationException($"Application Module '{type.FullName}' could not be created."))).ToList();

\t/// <summary>Registers every <see cref="IApplicationFunction"/> implementation; FunctionRuntime resolves it by executor.</summary>
\tpublic static void AddApplicationFunctions(IServiceCollection services, Assembly assembly)
\t{
\t\tforeach (var type in Implementations<IApplicationFunction>(assembly))
\t\t{
\t\t\tservices.AddSingleton(typeof(IApplicationFunction), type);
\t\t}
\t}

\tprivate static IEnumerable<Type> Implementations<T>(Assembly assembly) => assembly.GetTypes()
\t\t.Where(type => type is { IsClass: true, IsAbstract: false, ContainsGenericParameters: false } && typeof(T).IsAssignableFrom(type))
\t\t.OrderBy(type => type.FullName, StringComparer.Ordinal);
}
`;

const BACKEND_RUNTIME_LOAD = `// Generated Function Runtime (backend): Load the default Runtime Instance (backend Plan + PostgreSQL Initial State) before any
// endpoint is served. A Load reject stops the startup and logs the binding uuids and the reason.
try
{
\tawait app.Services.GetRequiredService<BackendRuntimeHost>().LoadAsync(CancellationToken.None);
}
catch (Exception e)
{
\tvar bindings = e is RuntimeLibraryException reject ? string.Join(", ", reject.Bindings) : string.Empty;
\tConsole.Error.WriteLine($"Generated Function Runtime (backend): Load rejected [bindings: {bindings}]: {e.Message}");
\tEnvironment.ExitCode = 1;
\treturn;
}
`;

const BACKEND_RUNTIME_ENDPOINTS = `// Generated Function Runtime (backend): one frame of the default Runtime Instance per request (time is given by the Host).
app.MapPost("/api/runtime/frame", async (HttpRequest request, BackendRuntimeHost runtime, CancellationToken cancellation) =>
{
\tJsonNode? body;
\ttry
\t{
\t\tbody = await JsonNode.ParseAsync(request.Body, cancellationToken: cancellation);
\t}
\tcatch (JsonException e)
\t{
\t\treturn Results.Problem(statusCode: StatusCodes.Status400BadRequest, title: "Invalid frame request body.", detail: e.Message);
\t}
\tif (BackendRuntimeHost.ValidateFrameRequest(body) is { } invalid)
\t{
\t\treturn Results.Problem(statusCode: StatusCodes.Status400BadRequest, title: "Invalid frame request body.", detail: invalid);
\t}
\ttry
\t{
\t\treturn Results.Text(runtime.ExecuteFrame(body!.AsObject()).ToJson().ToJsonString(), "application/json");
\t}
\tcatch (RuntimeLibraryException e) when (e.Kind == RuntimeRejectKind.Frame)
\t{
\t\treturn Results.Problem(statusCode: StatusCodes.Status422UnprocessableEntity, title: "Frame rejected.", detail: e.Message,
\t\t\textensions: new Dictionary<string, object?> { ["bindings"] = e.Bindings });
\t}
});

// Generated Function Runtime (backend): the Runtime State of the default Instance (never written back to PostgreSQL).
app.MapGet("/api/runtime/state", (BackendRuntimeHost runtime) => Results.Text(runtime.Instance.State.ToJsonString(), "application/json"));

`;

/**
 * 31. Persistence Host: Frontend Persistence Host endpoint. The whole batch is validated before any Storage Operation (400,
 * Storage unchanged); the Persistence Scope comes only from the Application's IPersistenceScopeProvider (named mode without a
 * scope -> 403, Storage unchanged; a body / header scope is never read). No authorization metadata of its own: the Application
 * authorization policy applies. The Results are returned in Request order.
 */
const PERSISTENCE_ENDPOINT = `// Frontend Persistence Host endpoint (31. Persistence Host): the frontend Runtime's Persistence Requests, performed in order.
app.MapPost("${RUNTIME_PERSISTENCE_ENDPOINT}", async (HttpContext context, RuntimePersistence persistence, CancellationToken cancellation) =>
{
\tJsonNode? body;
\ttry
\t{
\t\tbody = await JsonNode.ParseAsync(context.Request.Body, cancellationToken: cancellation);
\t}
\tcatch (JsonException e)
\t{
\t\treturn Results.Problem(statusCode: StatusCodes.Status400BadRequest, title: "Invalid persistence request body.", detail: e.Message);
\t}
\tif (persistence.ValidateFrontendRequests(body, out var requests) is { } invalid)
\t{
\t\treturn Results.Problem(statusCode: StatusCodes.Status400BadRequest, title: "Invalid persistence request body.", detail: invalid);
\t}
\tvar scope = persistence.ScopeOf(context);
\tif (!scope.IsResolved)
\t{
\t\treturn Results.Problem(statusCode: StatusCodes.Status403Forbidden, title: "Persistence Scope is not available.",
\t\t\tdetail: "The Application's IPersistenceScopeProvider gave no valid scope for this request; no Storage Operation was performed.");
\t}
\tvar outcome = persistence.Host.Perform(requests, scope);
\treturn Results.Text(new JsonObject { ["results"] = new JsonArray(outcome.Results.Select(result => (JsonNode?)result).ToArray()) }.ToJsonString(), "application/json");
});

`;

/**
 * `api/SchemaMigration.cs` (31. PostgreSQL Schema Migration): the Migration Runner (`migrate --plan | --apply | --adopt <seq>` through
 * the existing ENTRYPOINT) and the Schema Version Check of the serving API. It reads the releases this Output carries
 * (`Migrations/manifest.json`, copied to the publish output) and `primitive_app.schema_history`; the serving API never runs DDL.
 */
const SCHEMA_MIGRATION_CS = `using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Npgsql;

namespace ${API_NAMESPACE};

/// <summary>
/// One Schema Release of this Output (App Editer.md 31. PostgreSQL Schema Migration): <c>Migrations/manifest.json</c> entry with its
/// canonical Snapshot and frozen Migration SQL, both checked against their sha256 when loaded.
/// </summary>
public sealed record SchemaRelease(int Seq, Guid Uuid, string SnapshotSha256, string MigrationSha256, string? MigrationFile, JsonElement Snapshot, string MigrationSql);

/// <summary>One <c>primitive_app.schema_history</c> row.</summary>
public sealed record SchemaHistoryRow(int Seq, Guid Uuid, string SnapshotSha256, string MigrationSha256, string Mode);

public sealed class SchemaMigrationException(string message) : Exception(message);

/// <summary>The Schema Releases carried by this Output (<c>Migrations/</c> in the publish output), in seq order.</summary>
public sealed class SchemaReleaseManifest
{
\tpublic const string Directory = "Migrations";

\tpublic IReadOnlyList<SchemaRelease> Releases { get; }

\tpublic SchemaRelease? Latest => Releases.Count == 0 ? null : Releases[^1];

\tprivate SchemaReleaseManifest(IReadOnlyList<SchemaRelease> releases) => Releases = releases;

\tstatic string Sha256(byte[] bytes) => Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();

\t/// <summary>Reads and verifies the manifest: contiguous seq, Snapshot / Migration SQL bytes matching their sha256.</summary>
\tpublic static SchemaReleaseManifest Load(string baseDirectory)
\t{
\t\tvar directory = Path.Combine(baseDirectory, Directory);
\t\tvar manifestPath = Path.Combine(directory, "manifest.json");
\t\tif (!File.Exists(manifestPath))
\t\t{
\t\t\tthrow new SchemaMigrationException($"the Output has no {Directory}/manifest.json");
\t\t}
\t\tusing var manifest = JsonDocument.Parse(File.ReadAllBytes(manifestPath));
\t\tvar releases = new List<SchemaRelease>();
\t\tforeach (var entry in manifest.RootElement.EnumerateArray())
\t\t{
\t\t\tvar seq = entry.GetProperty("seq").GetInt32();
\t\t\tif (seq != releases.Count + 1)
\t\t\t{
\t\t\t\tthrow new SchemaMigrationException($"{Directory}/manifest.json is not contiguous at seq {seq}");
\t\t\t}
\t\t\tvar snapshotSha256 = entry.GetProperty("snapshot_sha256").GetString()!;
\t\t\tvar snapshotBytes = File.ReadAllBytes(Path.Combine(directory, entry.GetProperty("snapshot_file").GetString()!));
\t\t\tif (Sha256(snapshotBytes) != snapshotSha256)
\t\t\t{
\t\t\t\tthrow new SchemaMigrationException($"release {seq}: the snapshot does not match its snapshot_sha256 (the Output was modified)");
\t\t\t}
\t\t\tvar migrationSha256 = entry.GetProperty("migration_sha256").GetString()!;
\t\t\tvar migrationFile = entry.GetProperty("migration_file").ValueKind == JsonValueKind.Null ? null : entry.GetProperty("migration_file").GetString();
\t\t\tvar migrationBytes = migrationFile is null ? Array.Empty<byte>() : File.ReadAllBytes(Path.Combine(directory, migrationFile));
\t\t\tif (Sha256(migrationBytes) != migrationSha256)
\t\t\t{
\t\t\t\tthrow new SchemaMigrationException($"release {seq}: the Migration SQL does not match its migration_sha256 (the Output was modified)");
\t\t\t}
\t\t\tusing var snapshot = JsonDocument.Parse(snapshotBytes);
\t\t\treleases.Add(new SchemaRelease(seq, Guid.Parse(entry.GetProperty("uuid").GetString()!), snapshotSha256, migrationSha256, migrationFile, snapshot.RootElement.Clone(), Encoding.UTF8.GetString(migrationBytes)));
\t\t}
\t\tif (releases.Count == 0)
\t\t{
\t\t\tthrow new SchemaMigrationException($"{Directory}/manifest.json lists no Schema Release (Build records the baseline before it writes the Output)");
\t\t}
\t\treturn new SchemaReleaseManifest(releases);
\t}

\tpublic SchemaRelease? Find(int seq) => seq >= 1 && seq <= Releases.Count ? Releases[seq - 1] : null;
}

public enum SchemaHistoryState
{
\t/// <summary>No <c>primitive_app.schema_history</c> or no row.</summary>
\tMissing,
\t/// <summary>The latest row is the latest release of this Output.</summary>
\tCurrent,
\t/// <summary>The database is at an older release of this Output.</summary>
\tOlder,
\t/// <summary>The database has a release this Output does not know (newer Application).</summary>
\tNewer,
\t/// <summary>A row's uuid / sha256 differs from this Output's release of the same seq.</summary>
\tDiverged,
}

/// <summary>
/// Schema History and Catalog checks shared by the Migration Runner and the Schema Version Check. The catalog is only compared with
/// a release Snapshot (never read back into a Schema); objects outside the Snapshot are ignored.
/// </summary>
public static class SchemaHistory
{
\tpublic const string Table = "\\"primitive_app\\".\\"schema_history\\"";

\t/// <summary>Same DDL as <c>001_init_postgresql.sql</c>.</summary>
\tpublic const string Ddl = ${csharpVerbatim(SCHEMA_HISTORY_DDL)};

\tpublic static async Task<IReadOnlyList<SchemaHistoryRow>?> ReadAsync(NpgsqlConnection connection, NpgsqlTransaction? transaction, CancellationToken cancellation)
\t{
\t\tawait using (var exists = new NpgsqlCommand("SELECT to_regclass('primitive_app.schema_history') IS NOT NULL", connection, transaction))
\t\t{
\t\t\tif (!(bool)(await exists.ExecuteScalarAsync(cancellation))!)
\t\t\t{
\t\t\t\treturn null;
\t\t\t}
\t\t}
\t\tvar rows = new List<SchemaHistoryRow>();
\t\tawait using var command = new NpgsqlCommand($"SELECT \\"seq\\", \\"uuid\\", \\"snapshot_sha256\\", \\"migration_sha256\\", \\"mode\\" FROM {Table} ORDER BY \\"seq\\"", connection, transaction);
\t\tawait using var reader = await command.ExecuteReaderAsync(cancellation);
\t\twhile (await reader.ReadAsync(cancellation))
\t\t{
\t\t\trows.Add(new SchemaHistoryRow(reader.GetInt32(0), reader.GetGuid(1), reader.GetString(2), reader.GetString(3), reader.GetString(4)));
\t\t}
\t\treturn rows;
\t}

\t/// <summary>Compares every history row with this Output's release of the same seq.</summary>
\tpublic static (SchemaHistoryState State, string Detail) Compare(SchemaReleaseManifest manifest, IReadOnlyList<SchemaHistoryRow>? rows)
\t{
\t\tif (rows is null || rows.Count == 0)
\t\t{
\t\t\treturn (SchemaHistoryState.Missing, "the database has no primitive_app.schema_history row");
\t\t}
\t\tvar latest = manifest.Latest!;
\t\tforeach (var row in rows)
\t\t{
\t\t\tif (manifest.Find(row.Seq) is not { } release)
\t\t\t{
\t\t\t\treturn (SchemaHistoryState.Newer, $"the database is at release {rows[^1].Seq} ({rows[^1].Uuid}); this Application knows releases 1..{latest.Seq}");
\t\t\t}
\t\t\tif (release.Uuid != row.Uuid || release.SnapshotSha256 != row.SnapshotSha256 || release.MigrationSha256 != row.MigrationSha256)
\t\t\t{
\t\t\t\treturn (SchemaHistoryState.Diverged, $"release {row.Seq} of the database ({row.Uuid}) differs from release {release.Seq} of this Application ({release.Uuid}): the release history diverged or was modified");
\t\t\t}
\t\t}
\t\tvar applied = rows[^1].Seq;
\t\treturn applied == latest.Seq
\t\t\t? (SchemaHistoryState.Current, $"the database is at the latest release {applied}")
\t\t\t: (SchemaHistoryState.Older, $"the database is at release {applied}; this Application needs release {latest.Seq}");
\t}

\tstatic string PostgresType(string type)
\t{
\t\tvar array = type.EndsWith("[]", StringComparison.Ordinal);
\t\tvar element = array ? type[..^2] : type;
\t\tvar name = element switch
\t\t{
\t\t\t"UUID" => "uuid",
\t\t\t"TEXT" => "text",
\t\t\t"BIGINT" => "bigint",
\t\t\t"DOUBLE PRECISION" => "double precision",
\t\t\t"BOOLEAN" => "boolean",
\t\t\t"DATE" => "date",
\t\t\t"TIMESTAMPTZ" => "timestamp with time zone",
\t\t\t"JSONB" => "jsonb",
\t\t\t_ => element.ToLowerInvariant(),
\t\t};
\t\treturn array ? $"{name}[]" : name;
\t}

\t/// <summary>
\t/// Checks that the database catalog satisfies a release Snapshot: each table (row identity <c>uuid</c> primary key), each column
\t/// with its type and NOT NULL, the UNIQUE constraint of <c>unique</c> columns and an index of <c>searchable</c> columns.
\t/// Returns the problems (table / column names only, never values).
\t/// </summary>
\tpublic static async Task<IReadOnlyList<string>> VerifyCatalogAsync(NpgsqlConnection connection, NpgsqlTransaction? transaction, JsonElement snapshot, CancellationToken cancellation)
\t{
\t\tvar tables = snapshot.GetProperty("tables").EnumerateArray().ToList();
\t\tvar schemas = tables.Select(table => table.GetProperty("schema").GetString()!).Distinct().ToArray();
\t\tvar columns = new Dictionary<(string, string, string), (string Type, bool NotNull)>();
\t\tvar keys = new HashSet<(string, string, string, char)>();
\t\tvar indexed = new HashSet<(string, string, string)>();
\t\tasync Task Read(string sql, Action<NpgsqlDataReader> row)
\t\t{
\t\t\tawait using var command = new NpgsqlCommand(sql, connection, transaction);
\t\t\tcommand.Parameters.AddWithValue("schemas", schemas);
\t\t\tawait using var reader = await command.ExecuteReaderAsync(cancellation);
\t\t\twhile (await reader.ReadAsync(cancellation))
\t\t\t{
\t\t\t\trow(reader);
\t\t\t}
\t\t}
\t\tawait Read("""
\t\t\tSELECT n.nspname, c.relname, a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull
\t\t\tFROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid = a.attrelid JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
\t\t\tWHERE c.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped AND n.nspname = ANY(@schemas)
\t\t\t""", reader => columns[(reader.GetString(0), reader.GetString(1), reader.GetString(2))] = (reader.GetString(3), reader.GetBoolean(4)));
\t\tawait Read("""
\t\t\tSELECT n.nspname, c.relname, a.attname, con.contype::text
\t\t\tFROM pg_catalog.pg_constraint con JOIN pg_catalog.pg_class c ON c.oid = con.conrelid JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
\t\t\tJOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum = con.conkey[1]
\t\t\tWHERE con.contype IN ('p', 'u') AND cardinality(con.conkey) = 1 AND n.nspname = ANY(@schemas)
\t\t\t""", reader => keys.Add((reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetString(3)[0])));
\t\tawait Read("""
\t\t\tSELECT n.nspname, c.relname, a.attname
\t\t\tFROM pg_catalog.pg_index i JOIN pg_catalog.pg_class c ON c.oid = i.indrelid JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
\t\t\tJOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum = i.indkey[0]
\t\t\tWHERE i.indnatts = 1 AND n.nspname = ANY(@schemas)
\t\t\t""", reader => indexed.Add((reader.GetString(0), reader.GetString(1), reader.GetString(2))));

\t\tvar problems = new List<string>();
\t\tforeach (var table in tables)
\t\t{
\t\t\tvar schema = table.GetProperty("schema").GetString()!;
\t\t\tvar name = table.GetProperty("name").GetString()!;
\t\t\tvar qualified = $"{schema}.{name}";
\t\t\tif (!columns.TryGetValue((schema, name, "uuid"), out var identity))
\t\t\t{
\t\t\t\tproblems.Add($"table {qualified} is missing");
\t\t\t\tcontinue;
\t\t\t}
\t\t\tif (identity.Type != "uuid" || !keys.Contains((schema, name, "uuid", 'p')))
\t\t\t{
\t\t\t\tproblems.Add($"table {qualified}: the row identity column uuid is not a uuid primary key");
\t\t\t}
\t\t\tforeach (var column in table.GetProperty("columns").EnumerateArray())
\t\t\t{
\t\t\t\tvar columnName = column.GetProperty("name").GetString()!;
\t\t\t\tvar where = $"{qualified}.{columnName}";
\t\t\t\tif (!columns.TryGetValue((schema, name, columnName), out var actual))
\t\t\t\t{
\t\t\t\t\tproblems.Add($"column {where} is missing");
\t\t\t\t\tcontinue;
\t\t\t\t}
\t\t\t\tvar expected = PostgresType(column.GetProperty("type").GetString()!);
\t\t\t\tif (actual.Type != expected)
\t\t\t\t{
\t\t\t\t\tproblems.Add($"column {where} is {actual.Type}, the release needs {expected}");
\t\t\t\t}
\t\t\t\tvar notNull = column.GetProperty("not_null").GetBoolean();
\t\t\t\tif (actual.NotNull != notNull)
\t\t\t\t{
\t\t\t\t\tproblems.Add($"column {where} is {(actual.NotNull ? "NOT NULL" : "nullable")}, the release needs {(notNull ? "NOT NULL" : "nullable")}");
\t\t\t\t}
\t\t\t\tif (column.GetProperty("unique").GetBoolean() && !keys.Contains((schema, name, columnName, 'u')))
\t\t\t\t{
\t\t\t\t\tproblems.Add($"column {where} has no UNIQUE constraint");
\t\t\t\t}
\t\t\t\tif (column.GetProperty("searchable").GetBoolean() && !indexed.Contains((schema, name, columnName)))
\t\t\t\t{
\t\t\t\t\tproblems.Add($"column {where} has no index (searchable)");
\t\t\t\t}
\t\t\t}
\t\t}
\t\treturn problems;
\t}

\tstatic bool IsTransient(Exception error) => error switch
\t{
\t\tPostgresException postgres => postgres.SqlState is PostgresErrorCodes.CannotConnectNow or PostgresErrorCodes.InvalidCatalogName or PostgresErrorCodes.AdminShutdown,
\t\tNpgsqlException => true,
\t\tSystem.Net.Sockets.SocketException => true,
\t\tTimeoutException => true,
\t\t_ => false,
\t};

\t/// <summary>Opens a connection, retrying for a bounded time while the database is not ready (initial deploy).</summary>
\tpublic static async Task<NpgsqlConnection> OpenAsync(NpgsqlDataSource dataSource, TimeSpan limit, CancellationToken cancellation)
\t{
\t\tvar deadline = DateTime.UtcNow + limit;
\t\twhile (true)
\t\t{
\t\t\ttry
\t\t\t{
\t\t\t\treturn await dataSource.OpenConnectionAsync(cancellation);
\t\t\t}
\t\t\tcatch (Exception error) when (IsTransient(error) && DateTime.UtcNow < deadline)
\t\t\t{
\t\t\t\tawait Task.Delay(TimeSpan.FromSeconds(2), cancellation);
\t\t\t}
\t\t}
\t}
}

/// <summary>
/// Schema Version Check (31. PostgreSQL Schema Migration): the serving API compares the latest release it carries with
/// <c>primitive_app.schema_history</c> and never runs DDL. Returns null when they match, otherwise the reason to refuse the start.
/// </summary>
public static class SchemaVersionCheck
{
\tpublic static async Task<string?> RunAsync(NpgsqlDataSource dataSource, IConfiguration configuration, CancellationToken cancellation)
\t{
\t\tSchemaReleaseManifest manifest;
\t\ttry
\t\t{
\t\t\tmanifest = SchemaReleaseManifest.Load(AppContext.BaseDirectory);
\t\t}
\t\tcatch (Exception error) when (error is SchemaMigrationException or IOException or JsonException)
\t\t{
\t\t\treturn $"Schema Version Check: {error.Message}";
\t\t}
\t\tvar limit = TimeSpan.FromSeconds(configuration.GetValue("SchemaVersionCheck:TimeoutSeconds", 60));
\t\tvar deadline = DateTime.UtcNow + limit;
\t\twhile (true)
\t\t{
\t\t\ttry
\t\t\t{
\t\t\t\tawait using var connection = await SchemaHistory.OpenAsync(dataSource, deadline - DateTime.UtcNow, cancellation);
\t\t\t\tvar (state, detail) = SchemaHistory.Compare(manifest, await SchemaHistory.ReadAsync(connection, null, cancellation));
\t\t\t\treturn state switch
\t\t\t\t{
\t\t\t\t\tSchemaHistoryState.Current => null,
\t\t\t\t\tSchemaHistoryState.Missing or SchemaHistoryState.Older =>
\t\t\t\t\t\t$"Schema Version Check: {detail}. Stop the API and run 'docker compose -f <compose file> run --rm api migrate --plan', then 'migrate --apply' (Deploy Configuration.md 5. Update Deploy); a database deployed before Schema Migration is registered with 'migrate --adopt <seq>'.",
\t\t\t\t\t_ => $"Schema Version Check: {detail}. This Application does not match the database schema; deploy the Application that created the database's release.",
\t\t\t\t};
\t\t\t}
\t\t\tcatch (PostgresException error) when (error.SqlState is PostgresErrorCodes.CannotConnectNow && DateTime.UtcNow < deadline)
\t\t\t{
\t\t\t\tawait Task.Delay(TimeSpan.FromSeconds(2), cancellation);
\t\t\t}
\t\t\tcatch (Exception error) when (error is NpgsqlException or System.Net.Sockets.SocketException or TimeoutException)
\t\t\t{
\t\t\t\treturn $"Schema Version Check: the Schema History could not be read within {limit.TotalSeconds:0}s: {(error is PostgresException postgres ? postgres.MessageText : error.Message)}";
\t\t\t}
\t\t}
\t}
}

/// <summary>
/// Migration Runner (31. PostgreSQL Schema Migration): <c>migrate --plan | --apply | --adopt &lt;seq&gt;</c> through the API ENTRYPOINT.
/// Connects with ConnectionStrings:Migration (falls back to ConnectionStrings:Application). Run explicitly by the user only.
/// </summary>
public static class SchemaMigration
{
\t/// <summary>The advisory lock key serializing Migration Runners on one database.</summary>
\tconst long LockKey = 0x5041455F4D494752;

\tconst string Usage = "usage: migrate --plan | --apply | --adopt <seq>";

\tpublic static IConfiguration LoadConfiguration() => new ConfigurationBuilder()
\t\t.SetBasePath(AppContext.BaseDirectory)
\t\t.AddJsonFile("appsettings.json", optional: true)
\t\t.AddEnvironmentVariables()
\t\t.Build();

\tpublic static async Task<int> RunAsync(string[] args, IConfiguration configuration)
\t{
\t\tvar command = args.Length > 0 ? args[0] : string.Empty;
\t\tint? adoptSeq = null;
\t\tif (command == "--adopt")
\t\t{
\t\t\tif (args.Length != 2 || !int.TryParse(args[1], out var seq))
\t\t\t{
\t\t\t\tConsole.Error.WriteLine(Usage);
\t\t\t\treturn 2;
\t\t\t}
\t\t\tadoptSeq = seq;
\t\t}
\t\telse if (args.Length != 1 || (command != "--plan" && command != "--apply"))
\t\t{
\t\t\tConsole.Error.WriteLine(Usage);
\t\t\treturn 2;
\t\t}
\t\tvar connectionString = configuration.GetConnectionString("Migration");
\t\tif (string.IsNullOrEmpty(connectionString))
\t\t{
\t\t\tconnectionString = configuration.GetConnectionString("Application");
\t\t}
\t\tif (string.IsNullOrEmpty(connectionString))
\t\t{
\t\t\tConsole.Error.WriteLine("migrate: set ConnectionStrings__Migration (or ConnectionStrings__Application)");
\t\t\treturn 2;
\t\t}
\t\ttry
\t\t{
\t\t\tvar manifest = SchemaReleaseManifest.Load(AppContext.BaseDirectory);
\t\t\tawait using var dataSource = NpgsqlDataSource.Create(connectionString);
\t\t\tawait using var connection = await SchemaHistory.OpenAsync(dataSource, TimeSpan.FromSeconds(60), CancellationToken.None);
\t\t\treturn command switch
\t\t\t{
\t\t\t\t"--plan" => await PlanAsync(connection, manifest),
\t\t\t\t"--apply" => await ApplyAsync(connection, manifest),
\t\t\t\t_ => await AdoptAsync(connection, manifest, adoptSeq!.Value),
\t\t\t};
\t\t}
\t\tcatch (PostgresException error)
\t\t{
\t\t\t// MessageText only: Detail can carry row values.
\t\t\tConsole.Error.WriteLine($"migrate: failed: {error.MessageText} (SQLSTATE {error.SqlState})");
\t\t\treturn 1;
\t\t}
\t\tcatch (Exception error) when (error is SchemaMigrationException or NpgsqlException or IOException or JsonException)
\t\t{
\t\t\tConsole.Error.WriteLine($"migrate: failed: {error.Message}");
\t\t\treturn 1;
\t\t}
\t}

\tstatic async Task Execute(NpgsqlConnection connection, NpgsqlTransaction transaction, string sql)
\t{
\t\tawait using var command = new NpgsqlCommand(sql, connection, transaction);
\t\tawait command.ExecuteNonQueryAsync();
\t}

\t/// <summary>pg_advisory_xact_lock: one Migration Runner at a time; released with the transaction.</summary>
\tstatic async Task LockAsync(NpgsqlConnection connection, NpgsqlTransaction transaction)
\t{
\t\tawait using var command = new NpgsqlCommand("SELECT pg_advisory_xact_lock(@key)", connection, transaction);
\t\tcommand.Parameters.AddWithValue("key", LockKey);
\t\tawait command.ExecuteNonQueryAsync();
\t}

\tstatic async Task<int> PlanAsync(NpgsqlConnection connection, SchemaReleaseManifest manifest)
\t{
\t\tawait using var transaction = await connection.BeginTransactionAsync();
\t\tawait Execute(connection, transaction, "SET TRANSACTION READ ONLY");
\t\tvar rows = await SchemaHistory.ReadAsync(connection, transaction, CancellationToken.None);
\t\tvar (state, detail) = SchemaHistory.Compare(manifest, rows);
\t\tConsole.WriteLine($"migrate --plan: {detail}.");
\t\tswitch (state)
\t\t{
\t\t\tcase SchemaHistoryState.Current:
\t\t\t\tConsole.WriteLine("Nothing to apply.");
\t\t\t\treturn 0;
\t\t\tcase SchemaHistoryState.Missing:
\t\t\t\tConsole.WriteLine("This database has no Schema History: a database deployed before Schema Migration is registered with 'migrate --adopt <seq>'.");
\t\t\t\treturn 1;
\t\t\tcase SchemaHistoryState.Older:
\t\t\t\tbreak;
\t\t\tdefault:
\t\t\t\treturn 1;
\t\t}
\t\tvar applied = rows![^1].Seq;
\t\tvar problems = await SchemaHistory.VerifyCatalogAsync(connection, transaction, manifest.Find(applied)!.Snapshot, CancellationToken.None);
\t\tforeach (var problem in problems)
\t\t{
\t\t\tConsole.WriteLine($"catalog: {problem}");
\t\t}
\t\tif (problems.Count > 0)
\t\t{
\t\t\tConsole.WriteLine($"The database does not match release {applied}; --apply will refuse.");
\t\t\treturn 1;
\t\t}
\t\tforeach (var release in manifest.Releases.Where(release => release.Seq > applied))
\t\t{
\t\t\tConsole.WriteLine($"--- release {release.Seq} ({release.Uuid}) {release.MigrationFile} sha256 {release.MigrationSha256}");
\t\t\tConsole.WriteLine(release.MigrationSql.TrimEnd());
\t\t}
\t\tConsole.WriteLine("The database was not changed. Back up the database (e.g. pg_dump), then run 'migrate --apply'.");
\t\treturn 0;
\t}

\tstatic async Task<int> ApplyAsync(NpgsqlConnection connection, SchemaReleaseManifest manifest)
\t{
\t\tawait using var transaction = await connection.BeginTransactionAsync();
\t\tawait LockAsync(connection, transaction);
\t\tvar rows = await SchemaHistory.ReadAsync(connection, transaction, CancellationToken.None);
\t\tvar (state, detail) = SchemaHistory.Compare(manifest, rows);
\t\tswitch (state)
\t\t{
\t\t\tcase SchemaHistoryState.Current:
\t\t\t\tConsole.WriteLine($"migrate --apply: {detail}; nothing to apply.");
\t\t\t\tawait transaction.RollbackAsync();
\t\t\t\treturn 0;
\t\t\tcase SchemaHistoryState.Missing:
\t\t\t\tthrow new SchemaMigrationException($"{detail}; a database deployed before Schema Migration is registered with 'migrate --adopt <seq>'");
\t\t\tcase SchemaHistoryState.Older:
\t\t\t\tbreak;
\t\t\tdefault:
\t\t\t\tthrow new SchemaMigrationException(detail);
\t\t}
\t\tvar applied = rows![^1].Seq;
\t\tvar before = await SchemaHistory.VerifyCatalogAsync(connection, transaction, manifest.Find(applied)!.Snapshot, CancellationToken.None);
\t\tif (before.Count > 0)
\t\t{
\t\t\tthrow new SchemaMigrationException($"the database does not match release {applied}; nothing was changed:\\n  {string.Join("\\n  ", before)}");
\t\t}
\t\tvar latest = manifest.Latest!;
\t\tforeach (var release in manifest.Releases.Where(release => release.Seq > applied))
\t\t{
\t\t\tConsole.WriteLine($"migrate --apply: release {release.Seq} ({release.Uuid}) {release.MigrationFile}");
\t\t\tawait Execute(connection, transaction, release.MigrationSql);
\t\t\tawait InsertHistory(connection, transaction, release, "migrate");
\t\t}
\t\tvar after = await SchemaHistory.VerifyCatalogAsync(connection, transaction, latest.Snapshot, CancellationToken.None);
\t\tif (after.Count > 0)
\t\t{
\t\t\tthrow new SchemaMigrationException($"after the Migration the database does not match release {latest.Seq}; rolled back:\\n  {string.Join("\\n  ", after)}");
\t\t}
\t\tawait transaction.CommitAsync();
\t\tConsole.WriteLine($"migrate --apply: the database is at release {latest.Seq}.");
\t\treturn 0;
\t}

\tstatic async Task<int> AdoptAsync(NpgsqlConnection connection, SchemaReleaseManifest manifest, int seq)
\t{
\t\tif (manifest.Find(seq) is not { } release)
\t\t{
\t\t\tthrow new SchemaMigrationException($"this Application has no release {seq} (releases 1..{manifest.Latest!.Seq})");
\t\t}
\t\tawait using var transaction = await connection.BeginTransactionAsync();
\t\tawait LockAsync(connection, transaction);
\t\tif (await SchemaHistory.ReadAsync(connection, transaction, CancellationToken.None) is { Count: > 0 } rows)
\t\t{
\t\t\tthrow new SchemaMigrationException($"the database already has a Schema History (release {rows[^1].Seq}); use 'migrate --apply'");
\t\t}
\t\tvar problems = await SchemaHistory.VerifyCatalogAsync(connection, transaction, release.Snapshot, CancellationToken.None);
\t\tif (problems.Count > 0)
\t\t{
\t\t\tthrow new SchemaMigrationException($"the database does not satisfy release {seq}; nothing was registered:\\n  {string.Join("\\n  ", problems)}");
\t\t}
\t\tawait Execute(connection, transaction, SchemaHistory.Ddl);
\t\tawait InsertHistory(connection, transaction, release, "adopt");
\t\tawait transaction.CommitAsync();
\t\tConsole.WriteLine($"migrate --adopt: the database is registered as release {seq}; run 'migrate --apply' for later releases.");
\t\treturn 0;
\t}

\tstatic async Task InsertHistory(NpgsqlConnection connection, NpgsqlTransaction transaction, SchemaRelease release, string mode)
\t{
\t\tawait using var command = new NpgsqlCommand($"INSERT INTO {SchemaHistory.Table} (\\"seq\\", \\"uuid\\", \\"snapshot_sha256\\", \\"migration_sha256\\", \\"mode\\") VALUES (@seq, @uuid, @snapshot, @migration, @mode)", connection, transaction);
\t\tcommand.Parameters.AddWithValue("seq", release.Seq);
\t\tcommand.Parameters.AddWithValue("uuid", release.Uuid);
\t\tcommand.Parameters.AddWithValue("snapshot", release.SnapshotSha256);
\t\tcommand.Parameters.AddWithValue("migration", release.MigrationSha256);
\t\tcommand.Parameters.AddWithValue("mode", mode);
\t\tawait command.ExecuteNonQueryAsync();
\t}
}
`;

/**
 * `api/Program.cs`. With a backend generated Function Runtime (31. Generated Function Runtime: Backend Runtime Host) the default
 * Runtime Instance is Loaded before any endpoint is served (a Load reject stops the startup) and the frame / state endpoints are
 * mapped; they carry no authorization metadata of their own, so the Application policy applies to them. With a Save / Load
 * Binding (31. Persistence Host) RuntimePersistence is registered (Persistence Scope Mode logged at startup) and, for the frontend
 * Context, POST /api/runtime/persistence is mapped under the same policy.
 */
const programCs = (backendRuntime: boolean, persistence: IGeneratedRuntimeContexts) => `using System.Reflection;
using System.Text.Json;
${backendRuntime || persistence.frontend ? 'using System.Text.Json.Nodes;\n' : ''}using ${API_NAMESPACE};
using Npgsql;
${backendRuntime ? 'using PrimitiveAppEditor.RuntimeLibrary;\n' : ''}
// 31. PostgreSQL Schema Migration: 'migrate --plan | --apply | --adopt <seq>' runs the Migration Runner instead of the server
// (docker compose -f <compose file> run --rm api migrate ...). Nothing runs it automatically.
if (args.Length > 0 && args[0] == "migrate")
{
\tEnvironment.ExitCode = await SchemaMigration.RunAsync(args[1..], SchemaMigration.LoadConfiguration());
\treturn;
}

var builder = WebApplication.CreateBuilder(args);
// Application Code Integration: Application Modules / Functions are discovered in this assembly (api/Application/).
var applicationAssembly = Assembly.GetExecutingAssembly();
var applicationModules = ApplicationModules.Discover(applicationAssembly);
builder.Services.AddSingleton(ApplicationDefinition.Load(Path.Combine(AppContext.BaseDirectory, "${WEB_PROGRAM_DEFINITION_FILE}")));
builder.Services.AddSingleton(NpgsqlDataSource.Create(builder.Configuration.GetConnectionString("Application")!));
builder.Services.AddSingleton<TableRuntime>();
builder.Services.AddSingleton<FunctionRuntime>();
// Asset Resource Integration: Asset UUID -> the Asset Resource in the publish output (no Asset HTTP endpoint is generated).
builder.Services.AddSingleton<IAssetResolver>(services => new AssetResolver(AppContext.BaseDirectory, services.GetRequiredService<ApplicationDefinition>()));
${persistence.frontend || persistence.backend ? '// Persistence Host (31.): PostgreSQL Save Data Storage; named Persistence Scope when an Application Module registers IPersistenceScopeProvider.\nbuilder.Services.AddSingleton<RuntimePersistence>();\n' : ''}${backendRuntime ? 'builder.Services.AddSingleton<BackendRuntimeHost>();\n' : ''}ApplicationModules.AddApplicationFunctions(builder.Services, applicationAssembly);
// Authentication / Authorization Extension: only the framework services the pipeline below needs. No scheme, default
// or policy is chosen here; with no Application registration every endpoint stays anonymous.
builder.Services.AddAuthentication();
builder.Services.AddAuthorization();
// Application Module service registration runs before the application is built (authentication / authorization
// including an Authorization FallbackPolicy are the Application's decision).
foreach (var module in applicationModules)
{
\tmodule.ConfigureServices(builder.Services, builder.Configuration);
}
builder.Services.AddCors(options => options.AddDefaultPolicy(policy => policy
\t.WithOrigins(builder.Configuration["Ui:Origin"] ?? "http://localhost:3000").AllowAnyHeader().AllowAnyMethod()));

var app = builder.Build();
// Primitive Library Integration: create the Function Runtime before any endpoint is served, so an Application Function
// whose Executor is a Core Primitive executor stops the startup (no implicit override or precedence).
app.Services.GetRequiredService<FunctionRuntime>();
// Asset Resource Integration: the Asset Manifest is read before any endpoint is served (a broken Output stops the startup).
app.Services.GetRequiredService<IAssetResolver>();
// Schema Version Check (31. PostgreSQL Schema Migration): the latest release this Output carries must be the database's latest
// schema_history row (bounded retry while the database initializes); otherwise the start is refused before anything is served.
// It follows the Output checks that need no database and precedes everything that reads PostgreSQL (backend Runtime Load).
if (await SchemaVersionCheck.RunAsync(app.Services.GetRequiredService<NpgsqlDataSource>(), app.Configuration, CancellationToken.None) is { } refused)
{
\tConsole.Error.WriteLine(refused);
\tEnvironment.ExitCode = 1;
\treturn;
}
${persistence.frontend || persistence.backend ? '// Persistence Host (31.): the Persistence Scope Mode of this Deploy (decided by the Application Module registrations).\nConsole.WriteLine(app.Services.GetRequiredService<RuntimePersistence>().ModeNote);\n' : ''}${backendRuntime ? BACKEND_RUNTIME_LOAD : ''}// Middleware order: CORS -> authentication -> authorization -> endpoints. A CORS preflight (OPTIONS) is answered by
// CORS before authorization; generated endpoints carry no AllowAnonymous / authorization metadata of their own, so the
// Application policy applies to them and to Application endpoints alike.
app.UseCors();
app.UseAuthentication();
app.UseAuthorization();

// Application Runtime: HTTP Request -> Query / CRUD | Function Runtime -> PostgreSQL -> Result.
app.MapGet("/api/definition", (ApplicationDefinition definition) => Results.Ok(new
{
\ttables = definition.Tables,
\trenderers = definition.Renderers,
\tbindings = definition.Bindings.GetProperty("renderers"),
}));

var tables = app.MapGroup("/api/tables/{schema}/{table}");

tables.MapGet("", async (string schema, string table, ApplicationDefinition definition, TableRuntime runtime, CancellationToken cancellation) =>
\tdefinition.Find(schema, table) is { } t ? Results.Ok(await runtime.SelectAsync(t, cancellation)) : Results.NotFound());

tables.MapGet("{uuid:guid}", async (string schema, string table, Guid uuid, ApplicationDefinition definition, TableRuntime runtime, CancellationToken cancellation) =>
{
\tif (definition.Find(schema, table) is not { } t) { return Results.NotFound(); }
\treturn await runtime.SelectOneAsync(t, uuid, cancellation) is { } row ? Results.Ok(row) : Results.NotFound();
});

tables.MapPost("", async (string schema, string table, JsonElement values, ApplicationDefinition definition, TableRuntime runtime, CancellationToken cancellation) =>
{
\tif (definition.Find(schema, table) is not { } t) { return Results.NotFound(); }
\tif (RequestValidation.Validate(t, values, isInsert: true) is { Count: > 0 } errors) { return Results.ValidationProblem(errors); }
\tvar uuid = values.TryGetProperty("uuid", out var given) ? given.GetGuid() : Guid.NewGuid();
\ttry
\t{
\t\tawait runtime.InsertAsync(t, uuid, values, cancellation);
\t}
\tcatch (PostgresException e) when (e.SqlState == PostgresErrorCodes.UniqueViolation && RequestValidation.UniqueViolation(t, e.ConstraintName) is { } conflict)
\t{
\t\treturn Results.ValidationProblem(conflict, statusCode: StatusCodes.Status409Conflict, title: "Unique constraint violation.");
\t}
\treturn Results.Created($"/api/tables/{schema}/{table}/{uuid}", new { uuid });
});

tables.MapPut("{uuid:guid}", async (string schema, string table, Guid uuid, JsonElement values, ApplicationDefinition definition, TableRuntime runtime, CancellationToken cancellation) =>
{
\tif (definition.Find(schema, table) is not { } t) { return Results.NotFound(); }
\tif (RequestValidation.Validate(t, values, isInsert: false) is { Count: > 0 } errors) { return Results.ValidationProblem(errors); }
\ttry
\t{
\t\treturn await runtime.UpdateAsync(t, uuid, values, cancellation) ? Results.NoContent() : Results.NotFound();
\t}
\tcatch (PostgresException e) when (e.SqlState == PostgresErrorCodes.UniqueViolation && RequestValidation.UniqueViolation(t, e.ConstraintName) is { } conflict)
\t{
\t\treturn Results.ValidationProblem(conflict, statusCode: StatusCodes.Status409Conflict, title: "Unique constraint violation.");
\t}
});

tables.MapDelete("{uuid:guid}", async (string schema, string table, Guid uuid, ApplicationDefinition definition, TableRuntime runtime, CancellationToken cancellation) =>
{
\tif (definition.Find(schema, table) is not { } t) { return Results.NotFound(); }
\treturn await runtime.DeleteAsync(t, uuid, cancellation) ? Results.NoContent() : Results.NotFound();
});

// Function Binding call (backend Execution Context only): a binding whose execution.contexts do not include backend is 404.
app.MapPost("/api/functions/{binding}", async (string binding, JsonElement input, FunctionRuntime runtime, CancellationToken cancellation) =>
{
\tvar result = await runtime.InvokeBindingAsync(binding, input, cancellation);
\treturn result.Status switch
\t{
\t\tFunctionInvocationStatus.Ok => Results.Json(result.Output),
\t\tFunctionInvocationStatus.UnknownBinding => Results.Problem(statusCode: StatusCodes.Status404NotFound, title: "Function Binding not found.", detail: result.Detail),
\t\tFunctionInvocationStatus.NotInBackendContext => Results.Problem(statusCode: StatusCodes.Status404NotFound, title: "Function Binding is not executed in the backend Execution Context.", detail: result.Detail),
\t\t_ => Results.Problem(statusCode: StatusCodes.Status400BadRequest, title: "Function evaluation failed.", detail: result.Detail),
\t};
});

${backendRuntime ? BACKEND_RUNTIME_ENDPOINTS : ''}${persistence.frontend ? PERSISTENCE_ENDPOINT : ''}foreach (var module in applicationModules)
{
\tmodule.MapEndpoints(app);
}

app.Run();
`;

// #endregion

// #region Next.js UI

/** The Next.js UI package.json: generated dependencies followed by the declared npm entries verbatim (App Editer 31.). */
const uiPackageJson = (dependencies: IApplicationDependencies) => `${JSON.stringify({
	name: 'primitive-application-ui',
	private: true,
	scripts: { dev: 'next dev', build: 'next build', start: 'next start' },
	dependencies: '\u0000dependencies',
	devDependencies: '\u0000devDependencies',
}, null, '\t')
	.replace('"\\u0000dependencies"', () => projectNpmSection(dependencies, NpmDependencySection.Dependencies, 1))
	.replace('"\\u0000devDependencies"', () => projectNpmSection(dependencies, NpmDependencySection.DevDependencies, 1))}\n`;

const UI_TSCONFIG = `${JSON.stringify({
	compilerOptions: {
		target: 'es2022', lib: ['dom', 'esnext'], jsx: 'preserve', module: 'esnext', moduleResolution: 'bundler', resolveJsonModule: true,
		strict: true, noEmit: true, esModuleInterop: true, skipLibCheck: true, isolatedModules: true, incremental: true,
		plugins: [{ name: 'next' }],
	},
	include: ['next-env.d.ts', '**/*.ts', '**/*.tsx'],
	exclude: ['node_modules'],
}, null, '\t')}\n`;

const UI_NEXT_CONFIG = `/** @type {import('next').NextConfig} */
const nextConfig = {
\t// The Primitive Library copied into lib/primitive-library/ (App Editer.md 31. Primitive Library Integration) is ESM TypeScript
\t// that imports its siblings with '.js' specifiers; resolve them to the '.ts' sources (falling back to '.js').
\twebpack: config => {
\t\tconfig.resolve.extensionAlias = { ...config.resolve.extensionAlias, '.js': ['.ts', '.tsx', '.js'] };
\t\treturn config;
\t},
};

export default nextConfig;
`;

const UI_API_TS = `// API_BASE_URL (server-side, runtime) lets a deployment reach the API over its internal address;
// NEXT_PUBLIC_API_BASE is the public address.
export const API_BASE = process.env.API_BASE_URL ?? process.env.NEXT_PUBLIC_API_BASE ?? 'http://localhost:5000';

export interface RendererInput {
\treadonly name: string;
\treadonly kind: string;
}

export interface RendererDefinition {
\treadonly uuid: string;
\treadonly name: string;
\treadonly label?: string;
\treadonly executor: string;
\treadonly inputs: readonly RendererInput[];
}

export interface RendererBinding {
\treadonly uuid: string;
\treadonly renderer: { readonly uuid: string };
\treadonly bindings: Readonly<Record<string, { readonly address?: { table_uuid: string; row_uuid: string; column_uuid: string }; readonly asset_uuid?: string }>>;
}

export interface TableDefinition {
\treadonly uuid: string;
\treadonly schema: string;
\treadonly name: string;
\treadonly columns: readonly { uuid: string | null; name: string; kind: string }[];
}

export interface ApplicationDefinition {
\treadonly tables: readonly TableDefinition[];
\treadonly renderers: readonly RendererDefinition[];
\treadonly bindings: readonly RendererBinding[];
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
\tconst response = await fetch(\`\${API_BASE}\${path}\`, { cache: 'no-store', ...init });
\tif (!response.ok) {
\t\tthrow new Error(\`\${init?.method ?? 'GET'} \${path} failed: \${response.status}\`);
\t}
\treturn response.status === 204 ? (undefined as T) : response.json() as Promise<T>;
}

export const getDefinition = () => request<ApplicationDefinition>('/api/definition');
export const selectRows = (table: Pick<TableDefinition, 'schema' | 'name'>) =>
\trequest<Record<string, unknown>[]>(\`/api/tables/\${encodeURIComponent(table.schema)}/\${encodeURIComponent(table.name)}\`);
`;

const UI_RENDERERS_TSX = `import type { ReactNode } from 'react';
import type { RendererBinding, RendererDefinition, TableDefinition } from './api';
import { resolveAsset } from './assets';

export interface RendererProps {
\treadonly renderer: RendererDefinition;
\treadonly binding: RendererBinding;
\t/**
\t * Keyed by renderer input name: the result of the PostgreSQL query for each bound Persistent Address, and the resolved
\t * AssetDescriptor (./assets resolveAsset) for each input bound to an Asset (never the bare asset_uuid).
\t */
\treadonly values: Readonly<Record<string, unknown>>;
}

export type RendererComponent = (props: RendererProps) => ReactNode;

/** A Renderer whose bound value cannot be resolved (e.g. an asset_uuid outside the Asset Manifest): it is not drawn. */
export class RendererValueError extends Error {
\tconstructor(readonly binding: string, readonly input: string, readonly reason: unknown) {
\t\tsuper(\`Renderer Binding '\${binding}' input '\${input}': \${reason instanceof Error ? reason.message : String(reason)}\`);
\t\tthis.name = 'RendererValueError';
\t}
}

/** Application notification of a Renderer that is not drawn (\`ui/application/renderers.tsx\`: \`export const onRendererError\`). */
export type RendererErrorHandler = (error: RendererValueError, renderer: RendererDefinition) => void;

/** The error view of a Renderer that is not drawn: no fallback, empty image or JSON view of the values. */
export function RendererErrorView({ renderer, error }: { readonly renderer: RendererDefinition; readonly error: RendererValueError }): ReactNode {
\treturn (
\t\t<section role="alert" data-renderer-error={error.binding}>
\t\t\t<h2>{renderer.label ?? renderer.name}</h2>
\t\t\t<p>{error.message}</p>
\t\t</section>
\t);
}

/**
 * Renderer Registry of the UI: \`renderer_registry.executor\` -> component. The Application registers
 * its own components in \`ui/application/renderers.tsx\` (\`export const rendererComponents\`), which takes
 * precedence; an unregistered executor falls back to the generic JSON view.
 */
export const rendererComponents: Record<string, RendererComponent> = {};

export function GenericRenderer({ renderer, values }: RendererProps): ReactNode {
\treturn (
\t\t<section>
\t\t\t<h2>{renderer.label ?? renderer.name}</h2>
\t\t\t<pre>{JSON.stringify(values, null, 2)}</pre>
\t\t</section>
\t);
}

/**
 * Resolves the bound value of each input: a Persistent Address (table / row / column uuid) from the queried rows, an Asset
 * (asset_uuid) to its AssetDescriptor. Throws RendererValueError when an Asset cannot be resolved (the Renderer is not drawn).
 */
export function resolveValues(binding: RendererBinding, tables: readonly TableDefinition[], rows: Readonly<Record<string, readonly Record<string, unknown>[]>>): Record<string, unknown> {
\tconst values: Record<string, unknown> = {};
\tfor (const [input, bound] of Object.entries(binding.bindings)) {
\t\tif (bound.asset_uuid !== undefined) {
\t\t\ttry {
\t\t\t\tvalues[input] = resolveAsset(bound.asset_uuid);
\t\t\t} catch (error) {
\t\t\t\tthrow new RendererValueError(binding.uuid, input, error);
\t\t\t}
\t\t\tcontinue;
\t\t}
\t\tconst address = bound.address;
\t\tconst table = tables.find(t => t.uuid === address?.table_uuid);
\t\tconst column = table?.columns.find(c => c.uuid === address?.column_uuid);
\t\tconst row = table && rows[table.uuid]?.find(r => r['uuid'] === address?.row_uuid);
\t\tvalues[input] = column && row ? row[column.name] : null;
\t}
\treturn values;
}
`;

const UI_LAYOUT_TSX = `import type { ReactNode } from 'react';

export default function RootLayout({ children }: { children: ReactNode }) {
\treturn (
\t\t<html lang="en">
\t\t\t<body>{children}</body>
\t\t</html>
\t);
}
`;

const UI_PAGE_TSX = `import { getDefinition, selectRows } from '../lib/api';
import { applicationRendererComponents, applicationRendererErrorHandler, applicationRoutes } from '../lib/application';
import { GenericRenderer, RendererErrorView, RendererValueError, rendererComponents, resolveValues } from '../lib/renderers';

export const dynamic = 'force-dynamic';

// Result -> Renderer: query the bound tables through the C# API, then render each Renderer Binding.
export default async function Page() {
\tconst definition = await getDefinition();
\tconst used = new Set(definition.bindings.flatMap(b => Object.values(b.bindings).map(v => v.address?.table_uuid)));
\tconst rows: Record<string, Record<string, unknown>[]> = {};
\tfor (const table of definition.tables.filter(t => used.has(t.uuid))) {
\t\trows[table.uuid] = await selectRows(table);
\t}
\treturn (
\t\t<main>
\t\t\t{applicationRoutes.length > 0 && (
\t\t\t\t<nav>
\t\t\t\t\t<ul>{applicationRoutes.map(route => <li key={route}><a href={route}>{route}</a></li>)}</ul>
\t\t\t\t</nav>
\t\t\t)}
\t\t\t{definition.bindings.map(binding => {
\t\t\t\tconst renderer = definition.renderers.find(r => r.uuid === binding.renderer.uuid);
\t\t\t\tif (!renderer) {
\t\t\t\t\treturn null;
\t\t\t\t}
\t\t\t\tconst Component = applicationRendererComponents[renderer.executor] ?? rendererComponents[renderer.executor] ?? GenericRenderer;
\t\t\t\tlet values: Record<string, unknown>;
\t\t\t\ttry {
\t\t\t\t\tvalues = resolveValues(binding, definition.tables, rows);
\t\t\t\t} catch (error) {
\t\t\t\t\tif (!(error instanceof RendererValueError)) {
\t\t\t\t\t\tthrow error;
\t\t\t\t\t}
\t\t\t\t\t// An unresolved value is a render error of this Renderer, notified to the Application (no fallback).
\t\t\t\t\tapplicationRendererErrorHandler?.(error, renderer);
\t\t\t\t\treturn <RendererErrorView key={binding.uuid} renderer={renderer} error={error} />;
\t\t\t\t}
\t\t\t\treturn <Component key={binding.uuid} renderer={renderer} binding={binding} values={values} />;
\t\t\t})}
\t\t</main>
\t);
}
`;

/** `ui/lib/primitive-library/<file>.ts` module specifier of a typescript Library implementation, and its implementation export. */
function typescriptImplementationImport(path: string): { readonly module: string; readonly symbol: string } {
	const file = path.slice(path.lastIndexOf('/') + 1).replace(/\.ts$/, '');
	return { module: `./primitive-library/${file}`, symbol: `${file}Implementation` };
}

/**
 * `ui/lib/functions.ts` (31. Primitive Library Integration): the bindings whose `execution.contexts` include frontend are
 * evaluated locally with the copied typescript Library (`ui/lib/primitive-library/`); nothing is requested from the Backend /
 * Editor API (no fetch / HTTP). Same single-binding call contract as `POST /api/functions/{binding}`.
 */
function serializeUiFunctions(resolved: readonly IResolvedBindingExecution[]): string {
	const frontend = bindingsInContext(resolved, 'frontend');
	const implementations = new Map<string, { readonly module: string; readonly symbol: string }>();
	for (const binding of frontend) {
		const context = binding.contexts.find(candidate => candidate.context === 'frontend')!;
		implementations.set(binding.executor, typescriptImplementationImport(context.implementation.path));
	}
	const executors = [...implementations.keys()].sort();
	const table: Record<string, unknown> = {};
	for (const binding of frontend) {
		table[binding.binding] = { executor: binding.executor, constructorValues: binding.constructor, parameters: binding.parameters, kinds: binding.kinds };
	}
	// With no frontend binding no Library source is copied, so nothing is imported and every call is rejected.
	const library = executors.length > 0;
	return [
		'// Generated by the Build (App Editer.md 31. Primitive Library Integration). Do not edit.',
		'// Frontend Execution Context: every Function Binding whose execution.contexts include frontend is evaluated here, locally,',
		'// with the Primitive Library copied into ./primitive-library/ (no fetch / HTTP; nothing is requested from the Backend or the Editor).',
		...(library ? [
			`import type { IPrimitiveImplementation } from './primitive-library/support';`,
			...executors.map(executor => `import { ${implementations.get(executor)!.symbol} } from '${implementations.get(executor)!.module}';`),
		] : []),
		'',
		'export interface FrontendFunctionBinding {',
		'\treadonly executor: string;',
		'\t/** Constructor Bind values (Registry default, else the Code Primitive default, overridden by the binding). */',
		'\treadonly constructorValues: Readonly<Record<string, unknown>>;',
		'\t/** Parameter defaults; the caller\'s input / parameter values (Registry names) take precedence. */',
		'\treadonly parameters: Readonly<Record<string, unknown>>;',
		'\treadonly kinds: Readonly<Record<string, string>>;',
		'}',
		'',
		...(library ? [
			'const implementations: Readonly<Record<string, IPrimitiveImplementation>> = {',
			...executors.map(executor => `\t${executor}: ${implementations.get(executor)!.symbol},`),
			'};',
			'',
		] : []),
		'/** Function Bindings of the frontend Execution Context, keyed by binding uuid. */',
		`export const frontendFunctionBindings: Readonly<Record<string, FrontendFunctionBinding>> = ${JSON.stringify(table, null, '\t')};`,
		'',
		'/** Evaluates one frontend Function Binding with the resolved input / parameter values and returns its output (same contract as POST /api/functions/{binding}). */',
		'export function evaluateFunctionBinding(binding: string, args: Readonly<Record<string, unknown>> = {}): unknown {',
		'\tconst entry = Object.prototype.hasOwnProperty.call(frontendFunctionBindings, binding) ? frontendFunctionBindings[binding] : undefined;',
		'\tif (!entry) {',
		'\t\tthrow new Error(`Function Binding \'${binding}\' is not executed in the frontend Execution Context`);',
		'\t}',
		library
			? '\treturn implementations[entry.executor].evaluate({ ...entry.constructorValues, ...entry.parameters, ...args }, entry.kinds);'
			: '\tthrow new Error(`Function Binding \'${binding}\' (executor \'${entry.executor}\', ${Object.keys(args).length} argument(s)) has no Primitive Library implementation`);',
		'}',
		'',
	].join('\n');
}

// #endregion

/** `build_target` 'PostgreSQL Web Application Output': Application Output -> ASP.NET Core API + Next.js UI. */
export const webProgramApplicationOutputProjection: ApplicationOutputProjection<IWebProgramProjection> = (output: IApplicationOutput) => {
	const schema = projectPostgresqlSchema(output.definition.schema.tables);
	const application = createApplicationCodeFiles(output);
	// 31. Primitive Library Integration (already validated by Function Executor Validate): the Library implementations of the
	// used executors per Execution Context, copied from the Library Resource.
	const resolved = resolvePrimitiveLibraryIntegration(output.definition.binding.functions, output.definition.schema.functions, postgresqlWebApplicationExecutionContexts);
	const library = [
		...projectPrimitiveLibraryFiles(resolved, 'backend', PRIMITIVE_LIBRARY_API_DIRECTORY),
		...projectPrimitiveLibraryFiles(resolved, 'frontend', PRIMITIVE_LIBRARY_UI_DIRECTORY),
	];
	// 31. Generated Function Runtime: the Runtime Library and the generated Runtime Host of each Context with a Binding in the Build.
	const definition = serializeDefinition(output, schema);
	const runtime = projectGeneratedRuntimeFiles(resolved, definition);
	const files: IWebProgramFile[] = [
		{ path: WEB_PROGRAM_DEFINITION_FILE, content: definition },
		{ path: 'api/PrimitiveApplication.Api.csproj', content: csproj(output.program.dependencies) },
		{ path: 'api/appsettings.json', content: APPSETTINGS },
		{ path: 'api/ApplicationDefinition.cs', content: DEFINITION_CS },
		{ path: 'api/TableRuntime.cs', content: TABLE_RUNTIME_CS },
		{ path: 'api/RequestValidation.cs', content: REQUEST_VALIDATION_CS },
		{ path: 'api/FunctionRuntime.cs', content: functionRuntimeCs(resolved) },
		{ path: 'api/ApplicationModule.cs', content: APPLICATION_MODULE_CS },
		{ path: WEB_PROGRAM_API_SCHEMA_MIGRATION_FILE, content: SCHEMA_MIGRATION_CS },
		{ path: 'api/Program.cs', content: programCs(generatedRuntimeContexts(resolved).backend, generatedPersistenceContexts(resolved)) },
		{ path: 'ui/package.json', content: uiPackageJson(output.program.dependencies) },
		{ path: 'ui/tsconfig.json', content: UI_TSCONFIG },
		{ path: 'ui/next.config.mjs', content: UI_NEXT_CONFIG },
		{ path: 'ui/lib/api.ts', content: UI_API_TS },
		{ path: 'ui/lib/application.ts', content: serializeUiApplication(application) },
		{ path: 'ui/lib/renderers.tsx', content: UI_RENDERERS_TSX },
		{ path: 'ui/app/layout.tsx', content: UI_LAYOUT_TSX },
		{ path: 'ui/app/page.tsx', content: UI_PAGE_TSX },
		{ path: 'ui/lib/functions.ts', content: serializeUiFunctions(resolved) },
		{ path: WEB_PROGRAM_UI_ASSETS_FILE, content: serializeUiAssets(projectApplicationDefinitionAssets(output.program.assets)) },
		{ path: WEB_PROGRAM_API_ASSET_RESOLVER_FILE, content: assetResolverCs() },
		...library.map(file => ({ path: file.path, content: file.content })),
		...runtime,
	];
	rejectApplicationCodeCollisions(application, files.map(file => file.path));
	// 31. Asset Resource Integration: the Manifest of each Execution Context and the Resources carrying the hashed bytes. Their
	// output paths are checked against the generated and Application code paths before anything is returned (never overwritten).
	const assetProjection = createAssetManifest(output.program, webProgramAssetLayouts);
	rejectWebProgramAssetOutputCollisions(assetProjection, files, application);
	for (const [context, path] of webProgramAssetManifestFiles) {
		files.push({ path, content: serializeAssetManifest(assetProjection.manifests.get(context) ?? []) });
	}
	files.sort(byPath);
	const assets = assetProjection.resources.map(resource => Object.freeze({ path: resource.path, uuid: resource.uuid, bytes: resource.bytes })).sort(byPath);
	return Object.freeze({ schema, files: Object.freeze(files.map(file => Object.freeze(file))), application, assets: Object.freeze(assets) });
};

/** The Application Output Projections of `build.web-program`, keyed by `build_target`. */
export const webProgramApplicationOutputProjections: ReadonlyMap<string, ApplicationOutputProjection<IWebProgramProjection>> = new Map([
	[POSTGRESQL_WEB_APPLICATION_OUTPUT, webProgramApplicationOutputProjection],
]);

/** `Authoring Data + Build Configuration -> Build Validation -> Build Target Filter -> Application Output -> Web Program Projection`. */
export function projectWebProgramApplicationOutput(authoring: IBuildAuthoringData, input: unknown): { readonly output: IApplicationOutput; readonly result: IWebProgramProjection } {
	return projectApplicationOutput(authoring, input, webProgramApplicationOutputProjections);
}
