/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Host Library Registry, Build Target resolution and Registry Validate (library.host-storage-contract)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (2. Dependency direction, 3. Axes, 6. Capability, 7. Registry),
 *  AWS Lambda DynamoDB Library.md (3. Axes, 7. Registry / External Composition)
 *--------------------------------------------------------------------------------------------*/

import { POSTGRESQL_WEB_APPLICATION_OUTPUT } from '../buildTarget.js';
import { PrimitiveLibraryLanguage, primitiveLibraryLanguageEnvironments } from '../primitiveLibrary/registry.js';
import { runtimeLibraryResources } from '../runtimeLibrary/runtimeLibraryResources.js';
import { StorageCapability, storageCapabilities } from '../storageLibrary/contract.js';
import { IStorageLibraryRegistryEntry, storageLibraryLimits, StorageLibraryRole, storageLibraryRegistry, storageLibraryStorages } from '../storageLibrary/registry.js';
import { storageLibraryResources } from '../storageLibrary/storageLibraryResources.js';
import { HostCapability, hostCapabilities } from './contract.js';
import { hostLibraryResources } from './hostLibraryResources.js';

/**
 * Host Library Registry = the Libraries that connect the Runtime to an execution environment; build_target_resolution = which
 * Host / Storage a (Build Target, Execution Context) uses. Authority: Primitive App Editor Core (this file). Neither is stored
 * in project.sqlite / Working Directory / Build Configuration, and an Application cannot name another combination.
 */

/** The environments a Host of each language may run in. dart has no Host or Storage. */
export const hostLibraryLanguageEnvironments: Readonly<Record<string, readonly string[]>> = Object.freeze({
	[PrimitiveLibraryLanguage.TypeScript]: Object.freeze(['browser']),
	[PrimitiveLibraryLanguage.CSharp]: Object.freeze(['dotnet', 'aws-lambda']),
});

/**
 * The Host environments that are not an environment of the Primitive Library Registry -> the one whose Function / Runtime Library
 * they run (`language_runtime`).
 */
export const hostLibraryLanguageRuntimes: Readonly<Record<string, string>> = Object.freeze({ 'aws-lambda': 'dotnet' });

/** Who shares one Runtime Instance: a server process, or one of the parallel execution environments of a function. */
export const hostLibraryInstanceScopes: readonly string[] = Object.freeze(['process', 'execution_environment']);

export interface IHostLibraryRegistryEntry {
	readonly id: string;
	readonly language: string;
	readonly environment: string;
	/** Present exactly for an environment of `hostLibraryLanguageRuntimes`. */
	readonly language_runtime?: string;
	/** Absent for a browser Host: one Runtime Instance per page. */
	readonly instance_scope?: string;
	readonly capabilities: readonly string[];
	/** The Storage capabilities it needs from the Storage Port. */
	readonly requires_storage: readonly string[];
	readonly depends_on: readonly string[];
	/** Package -> exact version. */
	readonly external_dependencies?: Readonly<Record<string, string>>;
	/** The Library Resource directory relative to hostLibrary/; absent while no Resource supplies the Library. */
	readonly resource?: string;
}

export const hostLibraryRegistry: readonly IHostLibraryRegistryEntry[] = Object.freeze([
	Object.freeze({
		id: 'host-aspnetcore-csharp',
		language: PrimitiveLibraryLanguage.CSharp,
		environment: 'dotnet',
		instance_scope: 'process',
		capabilities: Object.freeze([
			HostCapability.RuntimeHttp, HostCapability.RuntimeInProcess, HostCapability.PersistenceHost,
			HostCapability.PersistenceEndpoint, HostCapability.PersistenceScopeNamed,
		]),
		requires_storage: Object.freeze([StorageCapability.SaveDataSaveLoad, StorageCapability.StateInitialRead]),
		depends_on: Object.freeze(['runtime-csharp', 'storage-port-csharp']),
		resource: 'aspnetcore/csharp',
	}),
	Object.freeze({
		id: 'host-lambda-csharp',
		language: PrimitiveLibraryLanguage.CSharp,
		environment: 'aws-lambda',
		language_runtime: 'dotnet',
		instance_scope: 'execution_environment',
		capabilities: Object.freeze([
			HostCapability.RuntimeHttp, HostCapability.RuntimeInProcess, HostCapability.PersistenceHost,
			HostCapability.PersistenceEndpoint, HostCapability.PersistenceScopeNamed,
		]),
		requires_storage: Object.freeze([StorageCapability.SaveDataSaveLoad, StorageCapability.StateInitialRead]),
		depends_on: Object.freeze(['host-aspnetcore-csharp', 'storage-port-csharp']),
		external_dependencies: Object.freeze({ 'Amazon.Lambda.AspNetCoreServer.Hosting': '2.2.1' }),
		resource: 'lambda/csharp',
	}),
	Object.freeze({
		id: 'host-browser-typescript',
		language: PrimitiveLibraryLanguage.TypeScript,
		environment: 'browser',
		capabilities: Object.freeze([HostCapability.RuntimeFrameLoop, HostCapability.RuntimeInProcess, HostCapability.PersistenceRemote]),
		requires_storage: Object.freeze([]),
		depends_on: Object.freeze(['runtime-typescript']),
		resource: 'web/typescript',
	}),
]);

/** The Host of one Execution Context, and either its Storage or the Context that performs its persistence. */
export interface IBuildTargetContext {
	readonly host: string;
	readonly storage?: string;
	readonly persistence?: 'remote';
	readonly remote_context?: string;
}

export type HostStorageContexts = Readonly<Record<string, IBuildTargetContext>>;

export interface IBuildTargetResolution {
	/** The Build Configuration `build_target` it resolves. */
	readonly build_target: string;
	readonly contexts: HostStorageContexts;
}

export const buildTargetResolution: Readonly<Record<string, IBuildTargetResolution>> = Object.freeze({
	'postgresql-web-application': Object.freeze({
		build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT,
		contexts: Object.freeze({
			frontend: Object.freeze({ host: 'host-browser-typescript', persistence: 'remote', remote_context: 'backend' }),
			backend: Object.freeze({ host: 'host-aspnetcore-csharp', storage: 'storage-postgresql-csharp' }),
		}),
	}),
});

/**
 * The Host / Storage combinations of a Build outside the Editor, which selects one through its Library Lock. They are not Build
 * Targets: the Editor neither offers nor outputs them.
 */
export const externalCompositions: Readonly<Record<string, HostStorageContexts>> = Object.freeze({
	'aws-lambda-dynamodb': Object.freeze({
		frontend: Object.freeze({ host: 'host-browser-typescript', persistence: 'remote', remote_context: 'backend' }),
		backend: Object.freeze({ host: 'host-lambda-csharp', storage: 'storage-dynamodb-csharp' }),
	}),
});

// #region Registry Validate

export interface IHostStorageRegistries {
	readonly hosts: readonly IHostLibraryRegistryEntry[];
	readonly storages: readonly IStorageLibraryRegistryEntry[];
	readonly buildTargets: Readonly<Record<string, IBuildTargetResolution>>;
	readonly externalCompositions: Readonly<Record<string, HostStorageContexts>>;
	/** Runtime Library id -> language. */
	readonly runtimes: ReadonlyMap<string, string>;
	/** The embedded Library Resource paths, relative to hostLibrary/ and storageLibrary/. */
	readonly hostResources: readonly string[];
	readonly storageResources: readonly string[];
}

export interface IHostStorageDiagnostic {
	readonly id: string;
	readonly message: string;
}

/** The Registries of this Editor with the embedded Resources. */
export function bundledHostStorageRegistries(): IHostStorageRegistries {
	return {
		hosts: hostLibraryRegistry,
		storages: storageLibraryRegistry,
		buildTargets: buildTargetResolution,
		externalCompositions,
		runtimes: new Map(runtimeLibraryResources.map(({ language }) => language)
			.filter(language => Object.hasOwn(primitiveLibraryLanguageEnvironments, language)).map(language => [`runtime-${language}`, language])),
		hostResources: hostLibraryResources.map(({ path }) => path),
		storageResources: storageLibraryResources.map(({ path }) => path),
	};
}

/** The registered Libraries whose sources no Library Resource supplies yet: a Build cannot output them. */
export function librariesWithoutResource({ hosts, storages }: Pick<IHostStorageRegistries, 'hosts' | 'storages'>): readonly string[] {
	return [...hosts, ...storages].filter(({ resource }) => resource === undefined).map(({ id }) => id);
}

const LIBRARY_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const EXACT_VERSION = /^\d+\.\d+\.\d+$/;

/** Registry Validate of 7. Empty when the Registries are consistent; an inconsistency is never repaired by an Application. */
export function validateHostStorageRegistries(registries: IHostStorageRegistries): readonly IHostStorageDiagnostic[] {
	const { hosts, storages, buildTargets, runtimes } = registries;
	const diagnostics: IHostStorageDiagnostic[] = [];
	const report = (id: string, message: string) => diagnostics.push(Object.freeze({ id, message }));
	const hostById = new Map(hosts.map(entry => [entry.id, entry]));
	const storageById = new Map(storages.map(entry => [entry.id, entry]));

	const ids = new Set<string>(runtimes.keys());
	for (const { id, language, capabilities, depends_on } of [...hosts, ...storages]) {
		if (!LIBRARY_ID.test(id)) {
			report(id, 'id is not lower-case words joined by -');
		}
		if (ids.has(id)) {
			report(id, 'id is not unique');
		}
		ids.add(id);
		if (!Object.hasOwn(hostLibraryLanguageEnvironments, language)) {
			report(id, `language '${language}' is not one of ${Object.keys(hostLibraryLanguageEnvironments).join(' | ')}`);
		}
		if (new Set(capabilities).size !== capabilities.length || new Set(depends_on).size !== depends_on.length) {
			report(id, 'capabilities / depends_on has a duplicate');
		}
	}
	const checkStorageCapabilities = (id: string, member: string, capabilities: readonly string[]) => {
		for (const capability of capabilities.filter(name => !storageCapabilities.includes(name))) {
			report(id, `${member} '${capability}' is not a Storage capability`);
		}
	};
	const checkExternalDependencies = (id: string, dependencies: Readonly<Record<string, string>>) => {
		for (const [name, version] of Object.entries(dependencies)) {
			if (!EXACT_VERSION.test(version)) {
				report(id, `external dependency ${name} '${version}' is not an exact version`);
			}
		}
	};
	const checkResource = (id: string, resource: string | undefined, paths: readonly string[]) => {
		if (resource !== undefined && !paths.some(path => path.startsWith(`${resource}/`))) {
			report(id, `resource '${resource}' does not exist in the Library Resource`);
		}
	};

	const portLanguages = new Set<string>();
	for (const entry of storages) {
		const { id, role, language, storage, capabilities, limits, depends_on, external_dependencies } = entry;
		checkResource(id, entry.resource, registries.storageResources);
		checkStorageCapabilities(id, 'capability', capabilities);
		if (role === StorageLibraryRole.Port) {
			if (portLanguages.has(language)) {
				report(id, `language '${language}' already has a Storage Port`);
			}
			portLanguages.add(language);
			if (storage !== undefined || capabilities.length > 0 || limits !== undefined || depends_on.length > 0 || Object.keys(external_dependencies).length > 0) {
				report(id, 'a Storage Port has no storage, capabilities, limits or dependencies');
			}
			continue;
		}
		if (role !== StorageLibraryRole.Adapter) {
			report(id, `role '${role}' is not ${StorageLibraryRole.Port} | ${StorageLibraryRole.Adapter}`);
		}
		if (storage === undefined || !storageLibraryStorages.includes(storage)) {
			report(id, `storage '${storage}' is not one of ${storageLibraryStorages.join(' | ')}`);
		}
		if (capabilities.length === 0) {
			report(id, 'an adapter provides no Storage capability');
		}
		for (const [name, value] of Object.entries(limits ?? {})) {
			if (!storageLibraryLimits.includes(name)) {
				report(id, `limit '${name}' is not one of ${storageLibraryLimits.join(' | ')}`);
			} else if (!Number.isSafeInteger(value) || value <= 0) {
				report(id, `limit ${name} '${value}' is not a positive integer`);
			}
		}
		checkExternalDependencies(id, external_dependencies);
		if (!depends_on.some(dependency => storageById.get(dependency)?.role === StorageLibraryRole.Port)) {
			report(id, 'an adapter depends on no Storage Port');
		}
		for (const dependency of depends_on) {
			const target = storageById.get(dependency);
			if (target?.role === StorageLibraryRole.Port) {
				if (target.language !== language) {
					report(id, `dependency '${dependency}' has language '${target.language}', not '${language}'`);
				}
			} else {
				report(id, ids.has(dependency) ? `dependency '${dependency}' is not a Storage Port` : `dependency '${dependency}' does not exist`);
			}
		}
	}

	for (const entry of hosts) {
		const { id, language, environment, language_runtime, instance_scope, capabilities, requires_storage, depends_on } = entry;
		checkResource(id, entry.resource, registries.hostResources);
		checkExternalDependencies(id, entry.external_dependencies ?? {});
		if (!(Object.hasOwn(hostLibraryLanguageEnvironments, language) && hostLibraryLanguageEnvironments[language].includes(environment))) {
			report(id, `environment '${environment}' is not an environment of language '${language}'`);
		}
		const runtime = Object.hasOwn(hostLibraryLanguageRuntimes, environment) ? hostLibraryLanguageRuntimes[environment] : undefined;
		if (language_runtime !== runtime) {
			report(id, `language_runtime '${language_runtime}' of environment '${environment}' is not '${runtime}'`);
		}
		if (instance_scope !== undefined && !hostLibraryInstanceScopes.includes(instance_scope)) {
			report(id, `instance_scope '${instance_scope}' is not one of ${hostLibraryInstanceScopes.join(' | ')}`);
		}
		for (const capability of capabilities.filter(name => !Object.hasOwn(hostCapabilities, name))) {
			report(id, `capability '${capability}' is not a Host capability`);
		}
		checkStorageCapabilities(id, 'requires_storage', requires_storage);
		if (requires_storage.length > 0) {
			if (!storages.some(storage => storage.role === StorageLibraryRole.Adapter && storage.language === language && provides(storage, requires_storage))) {
				report(id, `no ${language} adapter provides requires_storage ${requires_storage.join(', ')}`);
			}
			if (!depends_on.some(dependency => storageById.get(dependency)?.role === StorageLibraryRole.Port)) {
				report(id, 'requires_storage without a dependency on a Storage Port');
			}
		}
		for (const dependency of depends_on) {
			const storage = storageById.get(dependency);
			const host = hostById.get(dependency);
			const target = storage?.language ?? host?.language ?? runtimes.get(dependency);
			if (target === undefined) {
				report(id, `dependency '${dependency}' does not exist`);
				continue;
			}
			if (target !== language) {
				report(id, `dependency '${dependency}' has language '${target}', not '${language}'`);
			}
			if (storage && storage.role !== StorageLibraryRole.Port) {
				report(id, `a Host does not depend on the concrete Storage Library '${dependency}'`);
			}
			if (host && !host.requires_storage.every(capability => requires_storage.includes(capability))) {
				report(id, `requires_storage does not include that of the Host '${dependency}'`);
			}
		}
		if (dependsOnItself(id, hostById)) {
			report(id, 'dependency cycle');
		}
	}

	for (const id of Object.keys(registries.externalCompositions).filter(id => Object.hasOwn(buildTargets, id))) {
		report(id, 'external composition has the id of a Build Target');
	}
	for (const [target, contexts] of [...Object.entries(buildTargets).map(([id, { contexts }]) => [id, contexts] as const), ...Object.entries(registries.externalCompositions)]) {
		for (const [name, context] of Object.entries(contexts)) {
			const id = `${target}.${name}`;
			const host = hostById.get(context.host);
			if (!host) {
				report(id, `host '${context.host}' is not registered`);
			}
			if (context.storage !== undefined) {
				const storage = storageById.get(context.storage);
				if (storage?.role !== StorageLibraryRole.Adapter) {
					report(id, `storage '${context.storage}' is not a registered adapter`);
				} else if (host && storage.language !== host.language) {
					report(id, `host language '${host.language}' differs from storage language '${storage.language}'`);
				} else if (host && !provides(storage, host.requires_storage)) {
					report(id, `storage '${context.storage}' does not provide requires_storage of '${context.host}'`);
				}
			} else if (host && host.requires_storage.length > 0) {
				report(id, `host '${context.host}' requires a storage`);
			}
			if (context.persistence === 'remote') {
				if (host && !host.capabilities.includes(HostCapability.PersistenceRemote)) {
					report(id, `host '${context.host}' does not provide ${HostCapability.PersistenceRemote}`);
				}
				const remote = context.remote_context !== undefined && Object.hasOwn(contexts, context.remote_context) ? contexts[context.remote_context] : undefined;
				if (!remote || !hostById.get(remote.host)?.capabilities.includes(HostCapability.PersistenceEndpoint)) {
					report(id, `remote_context '${context.remote_context}' is not a Context of the Build Target that provides ${HostCapability.PersistenceEndpoint}`);
				}
			} else if (context.remote_context !== undefined) {
				report(id, 'remote_context without remote persistence');
			}
		}
	}
	return Object.freeze(diagnostics);
}

function provides(storage: IStorageLibraryRegistryEntry, required: readonly string[]): boolean {
	return required.every(capability => storage.capabilities.includes(capability));
}

/** Only Host -> Host edges can close a cycle: Runtime Libraries and Ports depend on neither Registry. */
function dependsOnItself(id: string, hosts: ReadonlyMap<string, IHostLibraryRegistryEntry>): boolean {
	const seen = new Set<string>();
	const pending = [...hosts.get(id)!.depends_on];
	for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
		if (next === id) {
			return true;
		}
		if (!seen.has(next)) {
			seen.add(next);
			pending.push(...hosts.get(next)?.depends_on ?? []);
		}
	}
	return false;
}

// #endregion
