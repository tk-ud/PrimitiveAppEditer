/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Host / Storage Library Integration of the Build (library.host-storage-build-integration)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (7. Build Target resolution, 8. Capability, 10. Output paths);
 *  boundary: App Editer.md (19. Execution Context, 31. Generated Function Runtime, 31. Persistence Host, 31. Build Validation)
 *--------------------------------------------------------------------------------------------*/

import { POSTGRESQL_WEB_APPLICATION_OUTPUT } from './buildTarget.js';
import { IFunctionBindingEntry } from './functionBinding.js';
import { persistenceOperationOf } from './functionPrimitive.js';
import { IFunctionRegistryEntry } from './functionRegistry.js';
import { HostCapability, hostContract } from './hostLibrary/contract.js';
import { hostLibraryResources } from './hostLibrary/hostLibraryResources.js';
import { buildTargetResolution, hostLibraryRegistry, IBuildTargetResolution, IHostLibraryRegistryEntry } from './hostLibrary/registry.js';
import { BuildTargetExecutionContexts } from './primitiveLibraryIntegration.js';
import { StorageCapability } from './storageLibrary/contract.js';
import { IStorageLibraryRegistryEntry, storageLibraryRegistry } from './storageLibrary/registry.js';
import { storageLibraryResources } from './storageLibrary/storageLibraryResources.js';

/**
 * ```text
 * (Build Target, Execution Context) -> build_target_resolution -> Host Library, and its Storage Library or remote Context
 *   -> required capabilities of the Application Definition within the provided ones, else the Build is rejected
 *   -> the sources of the Host, the Storage and the Storage Port are copied into the Application Output
 * ```
 *
 * There is no other way to name a Host / Storage, and no fallback to another Build Target, Host or Storage.
 */

export class HostStorageIntegrationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'HostStorageIntegrationError';
	}
}

// #region Build Target resolution

/** The Registries the resolution reads. */
export interface IBuildTargetRegistries {
	readonly hosts: readonly IHostLibraryRegistryEntry[];
	readonly storages: readonly IStorageLibraryRegistryEntry[];
	readonly buildTargets: Readonly<Record<string, IBuildTargetResolution>>;
}

const bundledRegistries: IBuildTargetRegistries = Object.freeze({ hosts: hostLibraryRegistry, storages: storageLibraryRegistry, buildTargets: buildTargetResolution });

/** One Execution Context of a Build Target with its Registry entries. */
export interface IResolvedHostContext {
	readonly context: string;
	readonly host: IHostLibraryRegistryEntry;
	readonly storage: IStorageLibraryRegistryEntry | undefined;
	/** The Context whose Host performs the Save / Load of this one. */
	readonly remoteContext: string | undefined;
}

/** Execution Context -> its Host / Storage. A Context the Build Target does not define is absent (unsupported execution context). */
export type ResolvedBuildTarget = ReadonlyMap<string, IResolvedHostContext>;

/** Resolves the Build Configuration `build_target`; empty when build_target_resolution does not have it. */
export function resolveBuildTarget(buildTarget: string, registries: IBuildTargetRegistries = bundledRegistries): ResolvedBuildTarget {
	const resolution = Object.values(registries.buildTargets).find(candidate => candidate.build_target === buildTarget);
	const find = <T extends { readonly id: string }>(entries: readonly T[], id: string, context: string): T => {
		const entry = entries.find(candidate => candidate.id === id);
		if (!entry) {
			throw new HostStorageIntegrationError(`context '${context}': Library '${id}' of build_target_resolution is not registered`);
		}
		return entry;
	};
	return new Map(Object.entries(resolution?.contexts ?? {}).map(([context, { host, storage, remote_context }]) => [context, Object.freeze({
		context,
		host: find(registries.hosts, host, context),
		storage: storage === undefined ? undefined : find(registries.storages, storage, context),
		remoteContext: remote_context,
	})]));
}

/** The environment / language of each Context, for the Primitive Library Integration. */
export function executionContextsOf(target: ResolvedBuildTarget): BuildTargetExecutionContexts {
	return Object.freeze(Object.fromEntries([...target].map(([context, { host }]) => [context, Object.freeze({ environment: host.environment, language: host.language })])));
}

/** PostgreSQL Web Application Output: frontend = Next.js UI (browser / typescript), backend = C# API (dotnet / csharp). */
export const postgresqlWebApplicationExecutionContexts: BuildTargetExecutionContexts = executionContextsOf(resolveBuildTarget(POSTGRESQL_WEB_APPLICATION_OUTPUT));

// #endregion

// #region Capability

/** The part of the (filtered) Application Definition that decides which Hosts run and what they need. */
export interface IHostIntegrationInput {
	readonly bindings: readonly IFunctionBindingEntry[];
	readonly functions: readonly IFunctionRegistryEntry[];
	readonly rendererBindings: readonly { readonly uuid: string }[];
	/** The environment the Renderers draw in; absent when the Build Target draws nothing. */
	readonly rendererEnvironment: string | undefined;
}

/** A capability the Application Definition needs from a Library of a Context, and the Binding that needs it. */
export interface IRequiredCapability {
	readonly context: string;
	readonly capability: string;
	/** Absent when the Context has no Library of that kind. */
	readonly library: { readonly id: string; readonly capabilities: readonly string[] } | undefined;
	readonly subject: string;
}

/** What each Binding needs, in Binding order. A Context the Build Target does not define is left to Function Executor Validate. */
export function requiredCapabilities(input: IHostIntegrationInput, target: ResolvedBuildTarget): readonly IRequiredCapability[] {
	const required: IRequiredCapability[] = [];
	const executors = new Map(input.functions.map(entry => [entry.uuid, entry.executor]));
	const runs = (at: IResolvedHostContext, subject: string) => {
		const entry = hostContract.frame.entries.find(({ environments }) => environments.includes(at.host.environment));
		required.push({ context: at.context, capability: entry?.capability ?? HostCapability.RuntimeInProcess, library: at.host, subject });
	};
	for (const binding of input.bindings) {
		const executor = executors.get(binding.function.uuid);
		for (const context of [...binding.execution.contexts ?? []].sort()) {
			const at = target.get(context);
			if (!at || executor === undefined) {
				continue;
			}
			const subject = `binding '${binding.uuid}' executor '${executor}' context '${context}' language '${at.host.language}'`;
			runs(at, subject);
			if (at.storage) {
				// Every Binding has a target address, whose row the Host reads at Load.
				required.push({ context, capability: StorageCapability.StateInitialRead, library: at.storage, subject });
			}
			if (persistenceOperationOf(executor) === undefined) {
				continue;
			}
			if (at.remoteContext !== undefined) {
				required.push({ context, capability: HostCapability.PersistenceRemote, library: at.host, subject });
				required.push({ context: at.remoteContext, capability: HostCapability.PersistenceEndpoint, library: target.get(at.remoteContext)?.host, subject });
			}
			const performer = at.remoteContext === undefined ? at : target.get(at.remoteContext);
			required.push({ context: performer?.context ?? at.remoteContext!, capability: HostCapability.PersistenceHost, library: performer?.host, subject });
			required.push({ context: performer?.context ?? at.remoteContext!, capability: StorageCapability.SaveDataSaveLoad, library: performer?.storage, subject });
		}
	}
	const drawing = drawingContext(input, target);
	for (const binding of drawing ? input.rendererBindings : []) {
		runs(drawing!, `renderer binding '${binding.uuid}' context '${drawing!.context}' language '${drawing!.host.language}'`);
	}
	return required;
}

/** Rejects the first capability a Library does not provide (31. Function Executor Validate: host capability unavailable). */
export function validateHostCapabilities(input: IHostIntegrationInput, target: ResolvedBuildTarget): void {
	for (const { context, capability, library, subject } of requiredCapabilities(input, target)) {
		if (!library?.capabilities.includes(capability)) {
			throw new HostStorageIntegrationError(`${subject}: host capability unavailable (context '${context}' capability '${capability}' ${library ? `library '${library.id}'` : 'has no library'})`);
		}
	}
}

// #endregion

// #region Integrated Libraries

function drawingContext(input: IHostIntegrationInput, target: ResolvedBuildTarget): IResolvedHostContext | undefined {
	return input.rendererBindings.length === 0 ? undefined : [...target.values()].find(({ host }) => host.environment === input.rendererEnvironment);
}

/**
 * The Contexts whose Host runs in the Application: a Function Binding or the Renderers use it, or it performs the Save / Load of
 * another Context. In build_target_resolution order.
 */
export function integratedHostContexts(input: IHostIntegrationInput, target: ResolvedBuildTarget): readonly IResolvedHostContext[] {
	const executors = new Map(input.functions.map(entry => [entry.uuid, entry.executor]));
	const used = new Set<string | undefined>([drawingContext(input, target)?.context]);
	for (const binding of input.bindings) {
		const executor = executors.get(binding.function.uuid);
		for (const context of binding.execution.contexts ?? []) {
			used.add(context);
			if (executor !== undefined && persistenceOperationOf(executor) !== undefined) {
				used.add(target.get(context)?.remoteContext);
			}
		}
	}
	return [...target.values()].filter(({ context }) => used.has(context));
}

/** Library id -> its directory in the Application Output. */
export const hostStorageOutputDirectories: Readonly<Record<string, string>> = Object.freeze({
	'host-aspnetcore-csharp': 'api/PrimitiveHost/',
	'storage-port-csharp': 'api/PrimitiveStorage/Port/',
	'storage-postgresql-csharp': 'api/PrimitiveStorage/PostgreSql/',
	'host-browser-typescript': 'ui/lib/primitive-host/',
});

/** The relative import of the typescript Runtime Library in hostLibrary/web/typescript/, and in the Output (ui/lib/primitive-host/). */
const LIBRARY_RUNTIME_IMPORT = `'../../../runtimeLibrary/typescript/`;
const OUTPUT_RUNTIME_IMPORT = `'../runtime/`;

export interface IHostStorageOutputFile {
	readonly path: string;
	readonly content: string;
}

/**
 * The sources of the Host, Storage and Storage Port Libraries of `contexts`, sorted by path. They are copied from the Library
 * Resource; only the relative import of the Runtime Library is rewritten to the Output layout. The Runtime / Primitive Libraries
 * they depend on are output by their own integration.
 */
export function projectHostStorageFiles(contexts: readonly IResolvedHostContext[], registries: IBuildTargetRegistries = bundledRegistries): readonly IHostStorageOutputFile[] {
	const sources = new Map([
		...registries.hosts.map(({ id, resource, depends_on }) => ({ id, resource, depends_on, resources: hostLibraryResources })),
		...registries.storages.map(({ id, resource, depends_on }) => ({ id, resource, depends_on, resources: storageLibraryResources })),
	].map(entry => [entry.id, entry]));
	const files = new Map<string, IHostStorageOutputFile>();
	const add = (id: string) => {
		const source = sources.get(id);
		if (!source) {
			return; // A Runtime Library.
		}
		const directory = hostStorageOutputDirectories[id];
		const resources = source.resources.filter(({ path }) => path.startsWith(`${source.resource}/`));
		if (directory === undefined || resources.length === 0) {
			throw new HostStorageIntegrationError(`Library '${id}' has no ${directory === undefined ? 'Output directory' : 'Library Resource'}`);
		}
		for (const { path, content } of resources) {
			const target = `${directory}${path.slice(path.lastIndexOf('/') + 1)}`;
			files.set(target, Object.freeze({ path: target, content: content.split(LIBRARY_RUNTIME_IMPORT).join(OUTPUT_RUNTIME_IMPORT) }));
		}
		source.depends_on.forEach(add);
	};
	for (const { host, storage } of contexts) {
		add(host.id);
		if (storage) {
			add(storage.id);
		}
	}
	return Object.freeze([...files.values()].sort((a, b) => a.path < b.path ? -1 : 1));
}

// #endregion
