/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Build Configuration, Build Target Filter and Build Validation (build.validation)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Build Configuration, Build Target Filter, Build Validation)
 *--------------------------------------------------------------------------------------------*/

import { hasKey } from '../../../../base/common/types.js';
import {
	APPLICATION_DEPENDENCIES_FILE, EMPTY_DEPENDENCY_SET, IApplicationDependencies, IDependencySet, parseApplicationDependencyDeclaration, WEB_PROGRAM_GENERATED_DEPENDENCIES,
} from './applicationDependencies.js';
import { IAsset, validateAssetRegistry } from './assetRegistry.js';
import { IEnumRegistryEntry, validateEnumRegistry, validateTableEnumReferences } from './enumRegistry.js';
import { IFunctionBindingEntry, validateFunctionBindingAgainstRegistry, validateFunctionBindings } from './functionBinding.js';
import { buildFunctionExecutionPlan, IFunctionDependencyEntry, validateFunctionDependencies } from './functionDependency.js';
import { IFunctionExecutorCatalog, IFunctionRegistryEntry, validateFunctionRegistryConformance } from './functionRegistry.js';
import { resolveFunctionExecutors } from './functionProgramScan.js';
import { executionContextsOf, IBuildTargetRegistries, IHostIntegrationInput, resolveBuildTarget, validateHostCapabilities } from './hostStorageIntegration.js';
import { resolvePrimitiveLibraryIntegration } from './primitiveLibraryIntegration.js';
import { LIBRARY_LOCK_FILE } from './libraryRelease/lock.js';
import { IIntegratedLibraryVersions, integratedLibraryVersions, resolveIntegratedLibraries, validateBundledLibraryVersions, validateSelectedLibraryLock } from './libraryVersionIntegration.js';
import { isRegistryUuid, normalizeRegistryUuid } from './registryIdentity.js';
import { validateRegistryProjection } from './registryService.js';
import { ISchemaRelease, serializeSchemaSnapshot, validateSchemaRelease } from './schemaRelease.js';
import { POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE } from './buildTarget.js';
import { IPostgresqlSchemaRelease, validatePostgresqlReservedRelations } from './postgresqlProjection.js';
import { IRelationRegistryEntry, validateRelationReferences, validateRelationRegistry } from './relationRegistry.js';
import {
	IRendererBindingEntry,
	IRendererRegistryEntry,
	validateRendererBindingAgainstRegistry,
	validateRendererBindings,
	validateRendererRegistry,
} from './rendererRegistry.js';
import { ITableRegistryEntry, validateTableRegistry } from './tableRegistry.js';
import { buildTargetRendererTargets, validateRendererLibraryIntegration } from './rendererLibraryIntegration.js';
import { validateCoreRendererLibrary } from './rendererPrimitive.js';

/**
 * `Authoring Data + Build Configuration -> Build Target Filter -> Selected Authoring View ->
 * Application Output Projection`.
 *
 * Build Configuration is a Build / Export Selection. It is neither Application Authority nor
 * Authoring Authority: nothing here writes Registry / Raw Data / Binding, and the Build
 * Configuration is never stored in them. Where it is stored and serialized is the Build
 * implementation's responsibility, so this module only validates and applies an in-memory value.
 */

// #region Build Configuration

/** `build_target`s the current SSOT defines, each with the `runtime_storage_target`s it supports. */
export { POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE };

/** `build_target` -> the `runtime_storage_target`s it supports. A pair outside this table is rejected. */
export const buildTargetRuntimeStorageTargets: ReadonlyMap<string, readonly string[]> = new Map([
	[POSTGRESQL_WEB_APPLICATION_OUTPUT, Object.freeze([POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE])],
]);

/**
 * `build_target` -> its generated dependency set (App Editer 31. Application Dependency Declaration): defined once by
 * the Build target, never subject to the declaration rules. A declaration may not name one of them.
 */
export const buildTargetGeneratedDependencies: ReadonlyMap<string, IDependencySet> = new Map([
	[POSTGRESQL_WEB_APPLICATION_OUTPUT, WEB_PROGRAM_GENERATED_DEPENDENCIES],
]);

/** The Build directory every `output_path` lives under. */
export const BUILD_OUTPUT_DIRECTORY = 'build';

/** The minimum Build Configuration contract. Field names / serialization may be extended by the Build implementation. */
export interface IBuildConfiguration {
	readonly build_target: string;
	readonly runtime_storage_target: string;
	readonly seed_data: {
		readonly include: boolean;
		readonly raw_data: {
			/** `table_registry.uuid`: only the Raw Data of these tables enters the Seed. */
			readonly tables: readonly string[];
			/** Row UUIDs removed from the included tables. */
			readonly exclude_rows: readonly string[];
		};
	};
	readonly include: {
		/** `asset.uuid`. */
		readonly assets: readonly string[];
		/** Working Directory relative paths. */
		readonly functions: readonly string[];
		readonly scripts: readonly string[];
		readonly config: readonly string[];
	};
	/** Working Directory relative path under `build/`. */
	readonly output_path: string;
}

export class BuildValidationError extends Error {
	constructor(readonly stage: BuildValidationStage, message: string) {
		super(`Primitive App Editor build (${stage}): ${message}`);
		this.name = 'BuildValidationError';
	}
}

/** The Build Validation pipeline, in order. */
export const enum BuildValidationStage {
	BuildConfiguration = 'Build Configuration Validate',
	/** The Library Version part of Build Configuration Validate (31. Library Version Integration). */
	LibraryVersion = 'Library Version Validate',
	Registry = 'Registry Validate',
	PhysicalSchema = 'Physical Schema Validate',
	SchemaRelease = 'Schema Release Validate',
	Relation = 'Relation Validate',
	FunctionExecutor = 'Function Executor Validate',
	Dependency = 'Dependency Validate',
	RuntimeAddress = 'Runtime Address Validate',
	Renderer = 'Renderer Validate',
	Asset = 'Asset Validate',
}

export const buildValidationStages: readonly BuildValidationStage[] = Object.freeze([
	BuildValidationStage.BuildConfiguration,
	BuildValidationStage.LibraryVersion,
	BuildValidationStage.Registry,
	BuildValidationStage.PhysicalSchema,
	BuildValidationStage.SchemaRelease,
	BuildValidationStage.Relation,
	BuildValidationStage.FunctionExecutor,
	BuildValidationStage.Dependency,
	BuildValidationStage.RuntimeAddress,
	BuildValidationStage.Renderer,
	BuildValidationStage.Asset,
]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		return false;
	}
	const prototype = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
}

function fail(stage: BuildValidationStage, message: string): never {
	throw new BuildValidationError(stage, message);
}

function requireText(stage: BuildValidationStage, value: unknown, field: string): string {
	if (typeof value !== 'string' || value.length === 0) {
		fail(stage, `${field} must be non-empty text`);
	}
	return value;
}

function requireList(stage: BuildValidationStage, value: unknown, field: string): readonly unknown[] {
	if (!Array.isArray(value)) {
		fail(stage, `${field} must be a list`);
	}
	return value;
}

/** Normalizes a Working Directory relative path; undefined when it is absolute, empty or escapes the Working Directory. */
export function normalizeWorkingDirectoryPath(path: string): string | undefined {
	if (path.length === 0 || path.includes('\\') || path.startsWith('/') || /^[A-Za-z]:/.test(path)) {
		return undefined;
	}
	const segments: string[] = [];
	for (const segment of path.split('/')) {
		if (segment === '' || segment === '.') {
			continue;
		}
		if (segment === '..') {
			if (segments.length === 0) {
				return undefined;
			}
			segments.pop();
			continue;
		}
		segments.push(segment);
	}
	return segments.length === 0 ? undefined : segments.join('/');
}

function requireUuidList(value: unknown, field: string): readonly string[] {
	const list = requireList(BuildValidationStage.BuildConfiguration, value, field);
	const seen = new Set<string>();
	return Object.freeze(list.map(item => {
		if (!isRegistryUuid(item)) {
			fail(BuildValidationStage.BuildConfiguration, `${field} must contain UUIDs, got ${JSON.stringify(item)}`);
		}
		const uuid = normalizeRegistryUuid(item);
		if (seen.has(uuid)) {
			fail(BuildValidationStage.BuildConfiguration, `${field} lists '${uuid}' more than once`);
		}
		seen.add(uuid);
		return uuid;
	}));
}

function requirePathList(value: unknown, field: string): readonly string[] {
	const list = requireList(BuildValidationStage.BuildConfiguration, value, field);
	const seen = new Set<string>();
	return Object.freeze(list.map(item => {
		const path = typeof item === 'string' ? normalizeWorkingDirectoryPath(item) : undefined;
		if (path === undefined) {
			fail(BuildValidationStage.BuildConfiguration, `${field} must contain Working Directory relative paths, got ${JSON.stringify(item)}`);
		}
		if (seen.has(path)) {
			fail(BuildValidationStage.BuildConfiguration, `${field} lists '${path}' more than once`);
		}
		seen.add(path);
		return path;
	}));
}

/**
 * Contract part of `Build Configuration Validate`: the shape of {@link IBuildConfiguration}, UUID
 * and path syntax, `output_path` under `build/` and the `build_target` / `runtime_storage_target`
 * pairing. Returns the normalized Configuration (UUIDs lower-cased, paths normalized); the input is
 * not modified. Existence of the listed Tables / Rows / Assets / Paths needs Authoring Data and is
 * checked by {@link validateBuild}.
 */
export function createBuildConfiguration(input: unknown): IBuildConfiguration {
	const stage = BuildValidationStage.BuildConfiguration;
	if (!isPlainRecord(input)) {
		fail(stage, 'build_configuration must be an object');
	}
	const buildTarget = requireText(stage, input.build_target, 'build_target');
	const runtimeStorageTarget = requireText(stage, input.runtime_storage_target, 'runtime_storage_target');
	const supported = buildTargetRuntimeStorageTargets.get(buildTarget);
	if (!supported) {
		fail(stage, `build_target '${buildTarget}' is not provided by the Build implementation`);
	}
	if (!supported.includes(runtimeStorageTarget)) {
		fail(stage, `build_target '${buildTarget}' does not support runtime_storage_target '${runtimeStorageTarget}'`);
	}

	const seedData = input.seed_data;
	if (!isPlainRecord(seedData)) {
		fail(stage, 'seed_data must be an object');
	}
	if (typeof seedData.include !== 'boolean') {
		fail(stage, 'seed_data.include must be bool');
	}
	if (!isPlainRecord(seedData.raw_data)) {
		fail(stage, 'seed_data.raw_data must be an object');
	}
	const tables = requireUuidList(seedData.raw_data.tables, 'seed_data.raw_data.tables');
	const excludeRows = requireUuidList(seedData.raw_data.exclude_rows, 'seed_data.raw_data.exclude_rows');

	if (!isPlainRecord(input.include)) {
		fail(stage, 'include must be an object');
	}
	const assets = requireUuidList(input.include.assets, 'include.assets');
	const functions = requirePathList(input.include.functions, 'include.functions');
	const scripts = requirePathList(input.include.scripts, 'include.scripts');
	const config = requirePathList(input.include.config, 'include.config');

	const outputPath = typeof input.output_path === 'string' ? normalizeWorkingDirectoryPath(input.output_path) : undefined;
	if (outputPath === undefined) {
		fail(stage, `output_path must be a Working Directory relative path, got ${JSON.stringify(input.output_path)}`);
	}
	if (outputPath !== BUILD_OUTPUT_DIRECTORY && !outputPath.startsWith(`${BUILD_OUTPUT_DIRECTORY}/`)) {
		fail(stage, `output_path '${outputPath}' is outside '${BUILD_OUTPUT_DIRECTORY}/'`);
	}

	return Object.freeze({
		build_target: buildTarget,
		runtime_storage_target: runtimeStorageTarget,
		seed_data: Object.freeze({
			include: seedData.include,
			raw_data: Object.freeze({ tables, exclude_rows: excludeRows }),
		}),
		include: Object.freeze({ assets, functions, scripts, config }),
		output_path: outputPath,
	});
}

// #endregion

// #region Authoring Data / Build Target Filter

/** One Raw Data row as the Build sees it: the Row identity and its values. */
export interface IBuildRawDataRow {
	readonly uuid: string;
	readonly values: Readonly<Record<string, unknown>>;
}

/** The Raw Data of one Physical Table (`table_registry.uuid`). */
export interface IBuildRawDataTable {
	readonly table_uuid: string;
	readonly rows: readonly IBuildRawDataRow[];
}

/**
 * The Authoring Data the Build reads. Everything is supplied by the caller (read from the Registry /
 * Raw Data / Binding / Working Directory) and is never modified.
 */
export interface IBuildAuthoringData {
	readonly tables: readonly ITableRegistryEntry[];
	/** `enum_registry`: the Enum values of every `kind: enum` column (11. Usage: Input Validation). */
	readonly enums: readonly IEnumRegistryEntry[];
	readonly relations: readonly IRelationRegistryEntry[];
	readonly functions: readonly IFunctionRegistryEntry[];
	readonly bindings: readonly IFunctionBindingEntry[];
	readonly dependencies: readonly IFunctionDependencyEntry[];
	readonly renderers: readonly IRendererRegistryEntry[];
	readonly rendererBindings: readonly IRendererBindingEntry[];
	readonly assets: readonly IAsset[];
	readonly rawData: readonly IBuildRawDataTable[];
	/** Every file of the Working Directory (relative, `/` separated): the existence check of `include.functions / scripts / config`. */
	readonly workingDirectoryPaths: readonly string[];
	/**
	 * The text of `config/application.dependencies.json` (App Editer 31. Application Dependency Declaration), read
	 * through IFileService; `undefined` when the file does not exist. Only read, never written by the Build.
	 */
	readonly applicationDependencyDeclaration?: string;
	/**
	 * The text of `config/library.lock.json` (Library Release 6.2), read through IFileService; `undefined` when the file does
	 * not exist. Only read, never written by the Build.
	 */
	readonly libraryLock?: string;
	/** Code Primitive executors (`Registry executor -> Code Primitive`). */
	readonly executorCatalog: IFunctionExecutorCatalog;
	/**
	 * Stored Asset Registry entries whose file was not found by the Asset Scan (29. Asset Registry Persistence: Missing).
	 * They are not Build candidates; an `include.assets` naming one is rejected by Asset Validate.
	 */
	readonly missingAssets?: readonly IAsset[];
	/**
	 * The file seam of Asset Resource Validate (31. Asset Resource Integration): the result of reading each Asset
	 * `source` once, keyed by the normalized Working Directory relative path. The bytes read here are the bytes the
	 * Manifest hashes and the Build outputs. A selected Asset whose `source` has no entry was not read and is rejected.
	 */
	readonly assetFiles?: ReadonlyMap<string, IBuildAssetFile>;
	/**
	 * The latest Schema Release of project.sqlite (31. PostgreSQL Schema Migration), `undefined` when none is recorded
	 * (the Build command records the baseline). Read by Schema Release Validate; the Build never writes it.
	 */
	readonly latestSchemaRelease?: Pick<ISchemaRelease, 'seq' | 'uuid' | 'snapshot' | 'snapshot_sha256'>;
	/**
	 * Every recorded Schema Release in seq order (31. PostgreSQL Schema Migration): the Output's Schema History baseline and
	 * `api/Migrations/`. Read from project.sqlite only; `undefined` / empty before the baseline is recorded.
	 */
	readonly schemaReleases?: readonly ISchemaRelease[];
}

/** What reading an Asset `source` found (31. Asset Resource Integration, Asset Resource Validate). */
export const enum BuildAssetFileState {
	File = 'file',
	Missing = 'missing',
	Directory = 'directory',
	Unreadable = 'unreadable',
}

export type IBuildAssetFile =
	| { readonly state: BuildAssetFileState.File; readonly bytes: Uint8Array }
	| { readonly state: BuildAssetFileState.Missing }
	| { readonly state: BuildAssetFileState.Directory }
	| { readonly state: BuildAssetFileState.Unreadable; readonly reason: string };

/** The Working Directory directory every Asset `source` lives under. */
export const ASSET_SOURCE_DIRECTORY = 'assets';

/**
 * The normalized Working Directory relative path of an Asset `source` below `assets/`; `undefined` when it is absolute,
 * has a drive, a backslash or a `..` segment, or is not below `assets/` (31. Asset Resource Validate).
 */
export function normalizeAssetSourcePath(source: string): string | undefined {
	if (source.split('/').includes('..')) {
		return undefined;
	}
	const path = normalizeWorkingDirectoryPath(source);
	return path !== undefined && path.startsWith(`${ASSET_SOURCE_DIRECTORY}/`) ? path : undefined;
}

/** `Selected Authoring View`: what the Application Output Projection is given. */
export interface ISelectedAuthoringView {
	/** Registry and every binding pass through whole (not filter targets). */
	readonly tables: readonly ITableRegistryEntry[];
	readonly enums: readonly IEnumRegistryEntry[];
	readonly relations: readonly IRelationRegistryEntry[];
	readonly functions: readonly IFunctionRegistryEntry[];
	readonly renderers: readonly IRendererRegistryEntry[];
	readonly bindings: readonly IFunctionBindingEntry[];
	readonly dependencies: readonly IFunctionDependencyEntry[];
	readonly rendererBindings: readonly IRendererBindingEntry[];
	/** Seed Raw Data: `seed_data.include && tables && !exclude_rows` only. */
	readonly rawData: readonly IBuildRawDataTable[];
	/** `include.assets` only. */
	readonly assets: readonly IAsset[];
	/** The bytes read once from the `source` of each selected Asset (asset uuid, lower case -> bytes); a selected Asset not read is absent. */
	readonly assetContents: ReadonlyMap<string, Uint8Array>;
	readonly functionPaths: readonly string[];
	readonly scriptPaths: readonly string[];
	readonly configPaths: readonly string[];
	/** Generated dependencies + the declaration (only when `include.config` selects it). */
	readonly applicationDependencies: IApplicationDependencies;
	/** The recorded Schema Releases (31. PostgreSQL Schema Migration), as the Output carries them. */
	readonly schemaReleases: readonly IPostgresqlSchemaRelease[];
}

/**
 * Application Dependency Declaration (App Editer 31.): the generated dependency set of the `build_target` and the
 * declaration of `config/application.dependencies.json` when `include.config` selects it (otherwise it is not
 * integrated and is listed as not selected). Pure: the declaration text comes from the Authoring Data and is never
 * modified. Throws ApplicationDependencyDeclarationError (file path / key / reason) for an invalid declaration.
 */
export function resolveApplicationDependencies(authoring: IBuildAuthoringData, configuration: IBuildConfiguration): IApplicationDependencies {
	const generated = buildTargetGeneratedDependencies.get(configuration.build_target) ?? EMPTY_DEPENDENCY_SET;
	if (!configuration.include.config.includes(APPLICATION_DEPENDENCIES_FILE)) {
		return Object.freeze({ generated, declared: EMPTY_DEPENDENCY_SET, declarationNotSelected: authoring.workingDirectoryPaths.includes(APPLICATION_DEPENDENCIES_FILE) });
	}
	const text = authoring.applicationDependencyDeclaration;
	if (text === undefined) {
		throw new Error(`include.config: '${APPLICATION_DEPENDENCIES_FILE}' could not be read`);
	}
	return Object.freeze({ generated, declared: parseApplicationDependencyDeclaration(text, generated), declarationNotSelected: false });
}

/**
 * `Build Target Filter`: deterministic and read-only. Registry and Function / Renderer Binding pass
 * whole; Raw Data is selected by `seed_data`; assets / functions / scripts / config are selected by
 * `include.*`. Whether a row is Editor / Preview data is never inferred: a row is out of the Seed
 * only because the Configuration does not select it.
 */
export function applyBuildTargetFilter(authoring: IBuildAuthoringData, configuration: IBuildConfiguration): ISelectedAuthoringView {
	const seedTables = new Set(configuration.seed_data.raw_data.tables);
	const excludedRows = new Set(configuration.seed_data.raw_data.exclude_rows);
	const includedAssets = new Set(configuration.include.assets);
	const assets = authoring.assets.filter(asset => includedAssets.has(normalizeRegistryUuid(asset.uuid)));
	const assetContents = new Map<string, Uint8Array>();
	for (const asset of assets) {
		const path = normalizeAssetSourcePath(asset.source);
		const file = path === undefined ? undefined : authoring.assetFiles?.get(path);
		if (file?.state === BuildAssetFileState.File) {
			assetContents.set(normalizeRegistryUuid(asset.uuid), file.bytes);
		}
	}

	const rawData = configuration.seed_data.include
		? authoring.rawData
			.filter(table => seedTables.has(normalizeRegistryUuid(table.table_uuid)))
			.map(table => Object.freeze({ table_uuid: table.table_uuid, rows: Object.freeze(table.rows.filter(row => !excludedRows.has(normalizeRegistryUuid(row.uuid)))) }))
		: [];

	return Object.freeze({
		tables: authoring.tables,
		enums: authoring.enums,
		relations: authoring.relations,
		functions: authoring.functions,
		renderers: authoring.renderers,
		bindings: authoring.bindings,
		dependencies: authoring.dependencies,
		rendererBindings: authoring.rendererBindings,
		rawData: Object.freeze(rawData),
		assets: Object.freeze(assets),
		assetContents,
		functionPaths: configuration.include.functions,
		scriptPaths: configuration.include.scripts,
		configPaths: configuration.include.config,
		applicationDependencies: resolveApplicationDependencies(authoring, configuration),
		schemaReleases: Object.freeze((authoring.schemaReleases ?? []).map(release => Object.freeze({
			seq: release.seq,
			uuid: release.uuid,
			snapshot: serializeSchemaSnapshot(release.snapshot),
			snapshot_sha256: release.snapshot_sha256,
			migration_sql: release.migration_sql,
			migration_sha256: release.migration_sha256,
		}))),
	});
}

// #endregion

// #region Build Validation

function wrap<T>(stage: BuildValidationStage, run: () => T): T {
	try {
		return run();
	} catch (error) {
		if (error instanceof BuildValidationError) {
			throw error;
		}
		throw new BuildValidationError(stage, error instanceof Error ? error.message : String(error));
	}
}

/** The Persistent Addresses a binding refers to, in a stable order. */
function* bindingAddresses(authoring: IBuildAuthoringData): Iterable<{ readonly where: string; readonly table_uuid: string; readonly row_uuid: string }> {
	for (const binding of authoring.bindings) {
		for (const [field, args] of [['inputs', binding.inputs], ['parameters', binding.parameters]] as const) {
			for (const [name, argument] of Object.entries(args)) {
				if (argument.address) {
					yield { where: `function binding '${binding.uuid}' ${field} '${name}'`, ...argument.address };
				}
			}
		}
		yield { where: `function binding '${binding.uuid}' target`, ...binding.target.address };
	}
	for (const binding of authoring.rendererBindings) {
		for (const [name, value] of Object.entries(binding.bindings)) {
			if (hasKey(value, { address: true })) {
				yield { where: `renderer binding '${binding.uuid}' bindings '${name}'`, ...value.address };
			}
		}
	}
}

function validateBuildConfigurationAgainst(authoring: IBuildAuthoringData, configuration: IBuildConfiguration): void {
	const stage = BuildValidationStage.BuildConfiguration;
	const tables = new Map(authoring.tables.map(table => [normalizeRegistryUuid(table.uuid), table]));
	for (const uuid of configuration.seed_data.raw_data.tables) {
		if (!tables.has(uuid)) {
			fail(stage, `seed_data.raw_data.tables: table '${uuid}' is not in table_registry`);
		}
	}
	const rowsByUuid = new Set<string>();
	for (const table of authoring.rawData) {
		for (const row of table.rows) {
			rowsByUuid.add(normalizeRegistryUuid(row.uuid));
		}
	}
	for (const uuid of configuration.seed_data.raw_data.exclude_rows) {
		if (!rowsByUuid.has(uuid)) {
			fail(stage, `seed_data.raw_data.exclude_rows: row '${uuid}' does not exist in Raw Data`);
		}
	}
	// A Missing entry (file not found) is in the Asset Registry: Asset Validate rejects it with its uuid and reason.
	const assets = new Set([...authoring.assets, ...authoring.missingAssets ?? []].map(asset => normalizeRegistryUuid(asset.uuid)));
	for (const uuid of configuration.include.assets) {
		if (!assets.has(uuid)) {
			fail(stage, `include.assets: asset '${uuid}' is not in the Asset Registry`);
		}
	}
	const paths = new Set(authoring.workingDirectoryPaths);
	for (const [field, list] of [['functions', configuration.include.functions], ['scripts', configuration.include.scripts], ['config', configuration.include.config]] as const) {
		for (const path of list) {
			if (!paths.has(path)) {
				fail(stage, `include.${field}: '${path}' does not exist in the Working Directory`);
			}
		}
	}
	// Application Dependency Declaration Validate: rejected before anything is projected or written.
	resolveApplicationDependencies(authoring, configuration);
}

/** The Library versions of a Build (31. Library Version Integration). */
export interface IBuildLibraryVersions extends IIntegratedLibraryVersions {
	/** `include.config` selects the Library Lock, so it was verified; otherwise the bundled versions are used without one. */
	readonly lockSelected: boolean;
}

function hostIntegrationInput(authoring: IBuildAuthoringData, configuration: IBuildConfiguration): IHostIntegrationInput {
	return {
		bindings: authoring.bindings, functions: authoring.functions, rendererBindings: authoring.rendererBindings,
		rendererEnvironment: buildTargetRendererTargets.get(configuration.build_target)?.environment,
	};
}

/**
 * Library Version Validate (Library Release 7.1): Host / Storage Library Registry and Library Release Registry / Ledger Validate, then the Library Lock when
 * `include.config` selects it. The integrated versions are always the bundled ones. Throws a stage LibraryVersion
 * {@link BuildValidationError}.
 */
export function validateLibraryVersions(authoring: IBuildAuthoringData, configuration: IBuildConfiguration): IBuildLibraryVersions {
	return wrap(BuildValidationStage.LibraryVersion, () => {
		validateBundledLibraryVersions();
		const integrated = resolveIntegratedLibraries({
			bindings: authoring.bindings,
			functions: authoring.functions,
			renderers: authoring.renderers,
			rendererBindings: authoring.rendererBindings,
			target: resolveBuildTarget(configuration.build_target),
			rendererTarget: buildTargetRendererTargets.get(configuration.build_target),
		});
		const lockSelected = configuration.include.config.includes(LIBRARY_LOCK_FILE);
		if (lockSelected) {
			if (authoring.libraryLock === undefined) {
				throw new Error(`include.config: '${LIBRARY_LOCK_FILE}' could not be read`);
			}
			validateSelectedLibraryLock(authoring.libraryLock, integrated);
		}
		return Object.freeze({ ...integratedLibraryVersions(integrated), lockSelected });
	});
}

/**
 * Asset Resource Validate (31. Asset Resource Integration): every `include.assets` entry is a present Asset Registry
 * entry (not Missing), its `source` normalizes below `assets/`, and the file seam read it as a regular file. Each
 * violation is an Asset stage error naming the asset uuid and the reason; nothing falls back or is skipped. The output
 * path collision depends on the Build target layout: the Build target projection rejects it with the same Asset stage
 * error before anything is written (assetManifest.ts rejectAssetOutputCollisions; PostgreSQL Web Application Output:
 * webProgramProjection.ts).
 */
function validateAssetResources(authoring: IBuildAuthoringData, configuration: IBuildConfiguration): void {
	const stage = BuildValidationStage.Asset;
	const present = new Map(authoring.assets.map(asset => [normalizeRegistryUuid(asset.uuid), asset]));
	const missing = new Map((authoring.missingAssets ?? []).map(asset => [normalizeRegistryUuid(asset.uuid), asset]));
	for (const uuid of configuration.include.assets) {
		const asset = present.get(uuid);
		if (!asset) {
			const stored = missing.get(uuid);
			fail(stage, stored
				? `include.assets: asset '${uuid}' is Missing: no file at source '${stored.source}' (Missing Definition)`
				: `include.assets: asset '${uuid}' is not in the Asset Registry (Missing Definition)`);
		}
		const path = normalizeAssetSourcePath(asset.source);
		if (path === undefined) {
			fail(stage, `include.assets: asset '${uuid}' source '${asset.source}' is not a Working Directory relative path below ${ASSET_SOURCE_DIRECTORY}/ (absolute / ../ / drive / backslash are rejected)`);
		}
		const file = authoring.assetFiles?.get(path);
		if (!file) {
			fail(stage, `include.assets: asset '${uuid}' source '${path}' was not read by the Build`);
		}
		switch (file.state) {
			case BuildAssetFileState.File:
				break;
			case BuildAssetFileState.Missing:
				throw new BuildValidationError(stage, `include.assets: asset '${uuid}' source '${path}' does not exist`);
			case BuildAssetFileState.Directory:
				throw new BuildValidationError(stage, `include.assets: asset '${uuid}' source '${path}' is a directory, not a regular file`);
			case BuildAssetFileState.Unreadable:
				throw new BuildValidationError(stage, `include.assets: asset '${uuid}' source '${path}' could not be read: ${file.reason}`);
		}
	}
}

/**
 * `Build Configuration Validate (incl. Library Version Validate) -> Registry Validate -> Physical Schema Validate -> Schema Release Validate -> Relation Validate
 * -> Function Executor Validate -> Dependency Validate -> Runtime Address Validate -> Renderer
 * Validate -> Asset Validate -> Build`. The first failing stage rejects with a
 * {@link BuildValidationError} naming it; nothing is written. A passing run returns the normalized
 * Configuration and the Selected Authoring View the Build projects. `registries`: other Host / Storage Registries than the
 * bundled ones (tests).
 */
export function validateBuild(authoring: IBuildAuthoringData, input: unknown, registries?: IBuildTargetRegistries): { readonly configuration: IBuildConfiguration; readonly view: ISelectedAuthoringView } {
	const configuration = createBuildConfiguration(input);
	wrap(BuildValidationStage.BuildConfiguration, () => validateBuildConfigurationAgainst(authoring, configuration));
	validateLibraryVersions(authoring, configuration);
	const view = applyBuildTargetFilter(authoring, configuration);

	wrap(BuildValidationStage.Registry, () => {
		validateTableRegistry(authoring.tables);
		validateEnumRegistry(authoring.enums);
		validateTableEnumReferences(authoring.tables, authoring.enums);
		validateRelationRegistry(authoring.relations);
		validateRendererRegistry(authoring.renderers);
		validateAssetRegistry(authoring.assets);
	});

	wrap(BuildValidationStage.PhysicalSchema, () => {
		validateRegistryProjection(authoring.tables);
		if (configuration.build_target === POSTGRESQL_WEB_APPLICATION_OUTPUT) {
			// 31. Persistence Host: an Application table / constraint / index never resolves to a Core reserved Save Data Storage relation.
			validatePostgresqlReservedRelations(authoring.tables);
		}
	});

	if (configuration.build_target === POSTGRESQL_WEB_APPLICATION_OUTPUT) {
		// 31. PostgreSQL Schema Migration: the Registry must equal the latest Schema Release after the Build command's
		// automatic record (baseline / Safe-only); Conditional / Destructive without Decisions and Rejected reject.
		wrap(BuildValidationStage.SchemaRelease, () => {
			const releases = authoring.schemaReleases ?? [];
			const last = releases.at(-1);
			const latest = authoring.latestSchemaRelease ?? last;
			// The releases the Output carries end at the latest release Schema Release Validate compares with.
			if (latest && releases.length > 0 && (last?.seq !== latest.seq || last.uuid !== latest.uuid)) {
				throw new BuildValidationError(BuildValidationStage.SchemaRelease, `the Schema Release list ends at seq ${last?.seq} but the latest release is seq ${latest.seq}`);
			}
			validateSchemaRelease(authoring.tables, authoring.enums, latest);
		});
	}

	wrap(BuildValidationStage.Relation, () => validateRelationReferences(authoring.relations, authoring.tables));

	wrap(BuildValidationStage.FunctionExecutor, () => {
		// Registry executor -> Code Primitive: a missing executor rejects.
		resolveFunctionExecutors(authoring.functions, authoring.executorCatalog);
		validateFunctionBindings(authoring.bindings);
		for (const binding of authoring.bindings) {
			const definition = authoring.functions.find(candidate => candidate.uuid === binding.function.uuid);
			if (!definition) {
				throw new BuildValidationError(BuildValidationStage.FunctionExecutor, `binding '${binding.uuid}': function_registry has no function '${binding.function.uuid}' (Missing Definition)`);
			}
			// Registry Conformance (15): a referenced entry must conform to its Code Primitive contract.
			validateFunctionRegistryConformance([definition], authoring.executorCatalog);
		}
		// 31. Primitive Library Integration: execution.contexts x Build Target -> (executor, language) in the Primitive Library
		// Registry. A Core Primitive's implementation comes from the Library; no Program is required in include.functions.
		const target = resolveBuildTarget(configuration.build_target, registries);
		resolvePrimitiveLibraryIntegration(authoring.bindings, authoring.functions, executionContextsOf(target));
		// Host Storage Library 8.: what the Bindings need is provided by the Host / Storage of the Build Target.
		validateHostCapabilities(hostIntegrationInput(authoring, configuration), target);
	});

	wrap(BuildValidationStage.Dependency, () => {
		for (const binding of authoring.bindings) {
			validateFunctionBindingAgainstRegistry(binding, authoring.functions, authoring.tables, authoring.bindings);
		}
		validateFunctionDependencies(authoring.dependencies);
		buildFunctionExecutionPlan(authoring.bindings, authoring.dependencies);
	});

	wrap(BuildValidationStage.RuntimeAddress, () => {
		const authored = new Map<string, Set<string>>();
		for (const table of authoring.rawData) {
			authored.set(normalizeRegistryUuid(table.table_uuid), new Set(table.rows.map(row => normalizeRegistryUuid(row.uuid))));
		}
		const selected = new Map<string, Set<string>>();
		for (const table of view.rawData) {
			selected.set(normalizeRegistryUuid(table.table_uuid), new Set(table.rows.map(row => normalizeRegistryUuid(row.uuid))));
		}
		for (const address of bindingAddresses(authoring)) {
			const table = normalizeRegistryUuid(address.table_uuid);
			const row = normalizeRegistryUuid(address.row_uuid);
			// Only a Row that exists in Raw Data and is removed by the Filter is an error; a Row that
			// never existed is not the Filter's doing.
			if (authored.get(table)?.has(row) && !selected.get(table)?.has(row)) {
				throw new BuildValidationError(BuildValidationStage.RuntimeAddress, `${address.where}: row '${address.row_uuid}' of table '${address.table_uuid}' is excluded by the Build Target Filter`);
			}
		}
	});

	wrap(BuildValidationStage.Renderer, () => {
		validateRendererBindings(authoring.rendererBindings);
		for (const binding of authoring.rendererBindings) {
			validateRendererBindingAgainstRegistry(binding, authoring.renderers, authoring.tables);
		}
		// 31. Renderer Library Integration: Renderer Library Registry Validate, then per Core Renderer Binding the Build Target
		// Resolve (environment / framework), the Renderer Contract inputs and the Asset kind. Application Renderers go to the Build Log.
		validateRendererLibraryIntegration({
			renderers: authoring.renderers,
			rendererBindings: authoring.rendererBindings,
			assets: authoring.assets,
			target: buildTargetRendererTargets.get(configuration.build_target),
			libraryDiagnostics: validateCoreRendererLibrary(),
		});
	});

	wrap(BuildValidationStage.Asset, () => {
		validateAssetResources(authoring, configuration);
		const known = new Set(authoring.assets.map(asset => normalizeRegistryUuid(asset.uuid)));
		const included = new Set(view.assets.map(asset => normalizeRegistryUuid(asset.uuid)));
		for (const binding of authoring.rendererBindings) {
			for (const [name, value] of Object.entries(binding.bindings)) {
				if (!hasKey(value, { asset_uuid: true })) {
					continue;
				}
				const uuid = normalizeRegistryUuid(value.asset_uuid);
				if (!known.has(uuid)) {
					throw new BuildValidationError(BuildValidationStage.Asset, `renderer binding '${binding.uuid}' bindings '${name}': asset '${uuid}' is not in the Asset Registry`);
				}
				if (!included.has(uuid)) {
					throw new BuildValidationError(BuildValidationStage.Asset, `renderer binding '${binding.uuid}' bindings '${name}': asset '${uuid}' is not in include.assets`);
				}
			}
		}
	});

	return Object.freeze({ configuration, view });
}

// #endregion
