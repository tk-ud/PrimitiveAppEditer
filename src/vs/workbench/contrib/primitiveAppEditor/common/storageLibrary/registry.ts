/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Storage Library Registry (library.host-storage-contract)
 *  Specification SSOT: docs/primitive-app-editor/Host Storage Library.md (5.2 Storage Port, 5.3 Storage Library, 7. Registry)
 *--------------------------------------------------------------------------------------------*/

import { PrimitiveLibraryLanguage } from '../primitiveLibrary/registry.js';
import { StorageCapability } from './contract.js';

/**
 * Storage Library Registry = the Storage Ports (one per language) and the adapters that implement them for one Storage.
 * Authority: Primitive App Editor Core (this file). It is never stored in project.sqlite / Working Directory / Build
 * Configuration and never changed from an Application or the Editor GUI. Registry Validate is hostLibrary/registry.ts, because
 * the rules span both Registries.
 */

export const enum StorageLibraryRole {
	/** The language binding of storage-contract; Host and Storage share nothing else. */
	Port = 'port',
	/** An implementation of the Port for one Storage. */
	Adapter = 'adapter',
}

/** The defined Storage values (3.). */
export const storageLibraryStorages: readonly string[] = Object.freeze(['postgresql']);

export interface IStorageLibraryRegistryEntry {
	readonly id: string;
	readonly role: string;
	readonly language: string;
	/** Adapter only: the Storage it operates. */
	readonly storage?: string;
	/** Adapter only: what it provides. */
	readonly capabilities: readonly string[];
	readonly depends_on: readonly string[];
	/** Package -> exact version of the Storage SDK. */
	readonly external_dependencies: Readonly<Record<string, string>>;
	/**
	 * The Library Resource directory relative to storageLibrary/. Absent while no Resource supplies the Library yet (the entry
	 * fixes its contract); `librariesWithoutResource` names those.
	 */
	readonly resource?: string;
}

export const storageLibraryRegistry: readonly IStorageLibraryRegistryEntry[] = Object.freeze([
	Object.freeze({
		id: 'storage-port-csharp',
		role: StorageLibraryRole.Port,
		language: PrimitiveLibraryLanguage.CSharp,
		capabilities: Object.freeze([]),
		depends_on: Object.freeze([]),
		external_dependencies: Object.freeze({}),
		resource: 'port/csharp',
	}),
	// The Build still outputs csharpPersistenceHost/ of the Runtime Library; library.host-storage-build-integration switches it to this.
	Object.freeze({
		id: 'storage-postgresql-csharp',
		role: StorageLibraryRole.Adapter,
		language: PrimitiveLibraryLanguage.CSharp,
		storage: 'postgresql',
		capabilities: Object.freeze([StorageCapability.SaveDataSaveLoad, StorageCapability.StateInitialRead]),
		depends_on: Object.freeze(['storage-port-csharp']),
		// The version the generated C# API references (applicationDependencies.ts WEB_PROGRAM_GENERATED_DEPENDENCIES).
		external_dependencies: Object.freeze({ Npgsql: '8.0.3' }),
		resource: 'postgresql/csharp',
	}),
]);
