/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Library Release Registry (library.release-registry)
 *  Specification SSOT: docs/primitive-app-editor/Library Release.md (3.1 Contract / Library, 4. Library Release Registry)
 *--------------------------------------------------------------------------------------------*/

import { buildReleaseArtifact, IReleaseDescriptor, IReleaseFile, IReleaseSymbol, libraryKinds } from './artifact.js';
import { compareLibraryVersions, ILibraryImplements, isLibraryId, LibraryReleaseError, libraryVersionInRange, parseLibraryRange, parseLibraryVersion, Sha256 } from './support.js';

/**
 * Library Release Registry = the current version of every Contract and Library, what each Library implements and depends on,
 * and which Core sources its Release Artifact carries. Authority: Primitive App Editor Core (this file). The language /
 * framework and Host / Storage Registries keep their own Authority; `symbols`, `environments` and `external_dependencies` are read
 * from them.
 */

export interface IReleaseContractEntry {
	readonly id: string;
	readonly version: string;
	/** Contract data files, and directories ending in `/`, relative to common/. */
	readonly sources: readonly string[];
}

export interface IReleaseLibraryEntry {
	readonly id: string;
	readonly kind: string;
	readonly language?: string;
	readonly framework?: string;
	readonly version: string;
	readonly implements: ILibraryImplements;
	readonly depends_on: Readonly<Record<string, string>>;
	/** The Library Resource directory, relative to common/. */
	readonly resource: string;
}

export interface ILibraryReleaseRegistry {
	readonly contracts: readonly IReleaseContractEntry[];
	readonly libraries: readonly IReleaseLibraryEntry[];
}

function contract(id: string, version: string, sources: readonly string[]): IReleaseContractEntry {
	return Object.freeze({ id, version, sources: Object.freeze(sources) });
}

function library(entry: IReleaseLibraryEntry): IReleaseLibraryEntry {
	return Object.freeze({ ...entry, implements: Object.freeze(entry.implements), depends_on: Object.freeze(entry.depends_on) });
}

export const libraryReleaseRegistry: ILibraryReleaseRegistry = Object.freeze({
	contracts: Object.freeze([
		contract('function-contract', '1.0.0', ['primitiveLibrary/contract.json', 'primitiveLibrary/vectors/']),
		// The Runtime Contract has no contract.ts: its data are the Runtime Conformance Vectors.
		contract('runtime-contract', '1.0.0', ['runtimeLibrary/vectors/']),
		contract('renderer-contract', '1.0.0', ['rendererLibrary/contract.json', 'rendererLibrary/vectors/']),
		// The Persistence Host Conformance Vectors are part of host-contract (Host Storage Library 4.).
		contract('host-contract', '1.0.0', ['hostLibrary/contract.json', 'hostLibrary/vectors/', 'runtimeLibrary/persistence-vectors/']),
		contract('storage-contract', '1.0.0', ['storageLibrary/contract.json', 'storageLibrary/vectors/']),
	]),
	libraries: Object.freeze([
		library({
			id: 'primitive-typescript', kind: 'function', language: 'typescript', version: '1.0.0',
			implements: { contract: 'function-contract', version: '1.0.0' }, depends_on: {}, resource: 'primitiveLibrary/typescript',
		}),
		library({
			id: 'primitive-csharp', kind: 'function', language: 'csharp', version: '1.0.0',
			implements: { contract: 'function-contract', version: '1.0.0' }, depends_on: {}, resource: 'primitiveLibrary/csharp',
		}),
		library({
			id: 'primitive-dart', kind: 'function', language: 'dart', version: '1.0.0',
			implements: { contract: 'function-contract', version: '1.0.0' }, depends_on: {}, resource: 'primitiveLibrary/dart',
		}),
		library({
			id: 'runtime-typescript', kind: 'runtime', language: 'typescript', version: '1.0.0',
			implements: { contract: 'runtime-contract', version: '1.0.0' }, depends_on: { 'primitive-typescript': '^1.0.0' }, resource: 'runtimeLibrary/typescript',
		}),
		library({
			id: 'runtime-csharp', kind: 'runtime', language: 'csharp', version: '1.0.0',
			implements: { contract: 'runtime-contract', version: '1.0.0' }, depends_on: { 'primitive-csharp': '^1.0.0' }, resource: 'runtimeLibrary/csharp',
		}),
		library({
			id: 'renderer-projection-typescript', kind: 'renderer', language: 'typescript', version: '1.0.0',
			implements: { contract: 'renderer-contract', version: '1.0.0' }, depends_on: {}, resource: 'rendererLibrary/projection/typescript',
		}),
		library({
			id: 'renderer-react', kind: 'renderer', framework: 'react', version: '1.0.0',
			implements: { contract: 'renderer-contract', version: '1.0.0' }, depends_on: { 'renderer-projection-typescript': '^1.0.0' }, resource: 'rendererLibrary/presentation/react',
		}),
		library({
			id: 'storage-port-csharp', kind: 'storage', language: 'csharp', version: '1.0.0',
			implements: { contract: 'storage-contract', version: '1.0.0' }, depends_on: {}, resource: 'storageLibrary/port/csharp',
		}),
		library({
			id: 'storage-postgresql-csharp', kind: 'storage', language: 'csharp', version: '1.0.0',
			implements: { contract: 'storage-contract', version: '1.0.0' }, depends_on: { 'storage-port-csharp': '^1.0.0' }, resource: 'storageLibrary/postgresql/csharp',
		}),
		// Not in the Ledger yet, so it is verified with every Release but not published.
		library({
			id: 'storage-dynamodb-csharp', kind: 'storage', language: 'csharp', version: '1.0.0',
			implements: { contract: 'storage-contract', version: '1.0.0' }, depends_on: { 'storage-port-csharp': '^1.0.0' }, resource: 'storageLibrary/dynamodb',
		}),
		library({
			id: 'host-aspnetcore-csharp', kind: 'host', language: 'csharp', version: '1.0.0',
			implements: { contract: 'host-contract', version: '1.0.0' }, depends_on: { 'runtime-csharp': '^1.0.0', 'storage-port-csharp': '^1.0.0' }, resource: 'hostLibrary/aspnetcore/csharp',
		}),
		// Like storage-dynamodb-csharp, not in the Ledger yet.
		library({
			id: 'host-lambda-csharp', kind: 'host', language: 'csharp', version: '1.0.0',
			implements: { contract: 'host-contract', version: '1.0.0' }, depends_on: { 'host-aspnetcore-csharp': '^1.0.0', 'storage-port-csharp': '^1.0.0' }, resource: 'hostLibrary/lambda/csharp',
		}),
		library({
			id: 'host-browser-typescript', kind: 'host', language: 'typescript', version: '1.0.0',
			implements: { contract: 'host-contract', version: '1.0.0' }, depends_on: { 'runtime-typescript': '^1.0.0' }, resource: 'hostLibrary/web/typescript',
		}),
	]),
});

/** One (language / framework) of an existing Registry, as the Library id it is released under. */
export interface IReleaseLibraryIdentity {
	readonly id: string;
	readonly kind: string;
	readonly language?: string;
	readonly framework?: string;
	/** Absent when the Registry has none (Storage). */
	readonly environments?: readonly string[];
	readonly symbols: readonly IReleaseSymbol[];
	/** The dependencies the Registry declares; absent when it declares none itself. */
	readonly depends_on?: readonly string[];
	/** Absent when there is none. */
	readonly external_dependencies?: Readonly<Record<string, string>>;
}

/** A Library Resource or Contract data file; `path` is relative to common/. */
export type IReleaseSource = IReleaseFile;

export interface ILibraryReleaseContext {
	/** The (language / framework) set of the existing Registries. */
	readonly identities: readonly IReleaseLibraryIdentity[];
	/** The embedded Library Resource sources. */
	readonly librarySources: readonly IReleaseSource[];
	/** The embedded Contract data and vectors. */
	readonly contractSources: readonly IReleaseSource[];
}

// #region Artifact

/** Artifact paths are the Library Resource paths, i.e. relative to the Library directory (primitiveLibrary/, ...). */
function artifactFile(source: IReleaseSource): IReleaseFile {
	return { path: source.path.slice(source.path.indexOf('/') + 1), content: source.content };
}

function sourcesOf(sources: readonly IReleaseSource[], selector: string): readonly IReleaseSource[] {
	return sources.filter(source => selector.endsWith('/') ? source.path.startsWith(selector) : source.path === selector);
}

/** The Release Artifact of the current version of a registered Contract / Library. Throws for an unregistered id. */
export function buildRegisteredArtifact(registry: ILibraryReleaseRegistry, id: string, context: ILibraryReleaseContext, sha256: Sha256): Uint8Array {
	const contractEntry = registry.contracts.find(entry => entry.id === id);
	if (contractEntry) {
		const files = contractEntry.sources.flatMap(selector => sourcesOf(context.contractSources, selector)).map(artifactFile);
		return buildReleaseArtifact({ id, kind: 'contract', version: contractEntry.version }, files, sha256);
	}
	const entry = registry.libraries.find(candidate => candidate.id === id);
	const identity = context.identities.find(candidate => candidate.id === id);
	if (!entry || !identity) {
		throw new LibraryReleaseError(`'${id}' is not in the Library Release Registry`);
	}
	const descriptor: IReleaseDescriptor = {
		id, kind: entry.kind, version: entry.version, language: entry.language, framework: entry.framework,
		environments: identity.environments, implements: entry.implements, depends_on: entry.depends_on, symbols: identity.symbols,
		external_dependencies: identity.external_dependencies,
	};
	return buildReleaseArtifact(descriptor, sourcesOf(context.librarySources, `${entry.resource}/`).map(artifactFile), sha256);
}

// #endregion

// #region Registry Validate

export interface ILibraryReleaseDiagnostic {
	readonly id: string;
	readonly message: string;
}

/**
 * Registry Validate: unique ids, version format, kind / language / framework equal to the existing Registries, `implements`
 * within the current MAJOR of the Contract, dependencies that exist, match their range and have no cycle, sources present in
 * the embedded Resource / Contract data, and the Library id set equal to the (language / framework) set.
 */
export function validateLibraryReleaseRegistry(registry: ILibraryReleaseRegistry, context: ILibraryReleaseContext): readonly ILibraryReleaseDiagnostic[] {
	const diagnostics: ILibraryReleaseDiagnostic[] = [];
	const report = (id: string, message: string) => diagnostics.push(Object.freeze({ id, message }));

	const ids = new Set<string>();
	for (const { id, version } of [...registry.contracts, ...registry.libraries]) {
		if (!isLibraryId(id)) {
			report(id, 'id is not lower-case words joined by -');
		}
		if (ids.has(id)) {
			report(id, 'id is not unique');
		}
		ids.add(id);
		if (!parseLibraryVersion(version)) {
			report(id, `version '${version}' is not MAJOR.MINOR.PATCH`);
		}
	}

	for (const { id, sources } of registry.contracts) {
		if (sources.length === 0) {
			report(id, 'contract has no sources');
		}
		for (const selector of sources) {
			if (sourcesOf(context.contractSources, selector).length === 0) {
				report(id, `source '${selector}' does not exist in the Contract data`);
			}
		}
	}

	const contracts = new Map(registry.contracts.map(entry => [entry.id, entry]));
	const libraries = new Map(registry.libraries.map(entry => [entry.id, entry]));
	const identities = new Map(context.identities.map(identity => [identity.id, identity]));
	for (const entry of registry.libraries) {
		const { id } = entry;
		const identity = identities.get(id);
		if (!libraryKinds.includes(entry.kind)) {
			report(id, `kind '${entry.kind}' is not one of ${libraryKinds.join(' | ')}`);
		}
		if (!identity) {
			report(id, 'Library has no language / framework in the existing Registries');
		} else {
			for (const key of ['kind', 'language', 'framework'] as const) {
				if (entry[key] !== identity[key]) {
					report(id, `${key} '${entry[key]}' differs from the existing Registry value '${identity[key]}'`);
				}
			}
			const declared = identity.depends_on && [...identity.depends_on].sort().join(', ');
			const released = Object.keys(entry.depends_on).sort().join(', ');
			if (declared !== undefined && declared !== released) {
				report(id, `depends_on '${released}' differs from the existing Registry value '${declared}'`);
			}
		}

		const implemented = parseLibraryVersion(entry.implements.version);
		const contractEntry = contracts.get(entry.implements.contract);
		const current = parseLibraryVersion(contractEntry?.version);
		if (!contractEntry) {
			report(id, `implemented contract '${entry.implements.contract}' is not registered`);
		}
		if (!implemented) {
			report(id, `implemented version '${entry.implements.version}' is not MAJOR.MINOR.PATCH`);
		} else if (current && (implemented[0] !== current[0] || compareLibraryVersions(implemented, current) > 0)) {
			report(id, `implements ${entry.implements.contract} ${entry.implements.version}, outside the current ${contractEntry!.version} (same MAJOR, not higher)`);
		}

		for (const [dependency, range] of Object.entries(entry.depends_on)) {
			const target = libraries.get(dependency);
			if (!parseLibraryRange(range)) {
				report(id, `dependency range '${range}' of ${dependency} is not ^X.Y.Z`);
			}
			if (!target) {
				report(id, `dependency '${dependency}' is not a registered Library`);
			} else if (parseLibraryRange(range) && parseLibraryVersion(target.version) && !libraryVersionInRange(target.version, range)) {
				report(id, `dependency ${dependency} ${target.version} is outside ${range}`);
			}
		}
		if (dependsOnItself(id, libraries)) {
			report(id, 'dependency cycle');
		}

		const files = sourcesOf(context.librarySources, `${entry.resource}/`).map(artifactFile);
		if (files.length === 0) {
			report(id, `resource '${entry.resource}' does not exist in the Library Resource`);
		}
		if (files.some(file => file.path.split('/').some(segment => segment.endsWith('vectors')))) {
			report(id, `resource '${entry.resource}' contains vectors`);
		}
		for (const symbol of identity?.symbols ?? []) {
			if (!files.some(file => file.path === symbol.path)) {
				report(id, `symbol of ${symbol.executor} is in '${symbol.path}', outside the resource`);
			}
		}
	}
	for (const id of identities.keys()) {
		if (!libraries.has(id)) {
			report(id, 'language / framework of the existing Registries has no Library');
		}
	}
	return Object.freeze(diagnostics);
}

function dependsOnItself(id: string, libraries: ReadonlyMap<string, IReleaseLibraryEntry>): boolean {
	const seen = new Set<string>();
	const pending = Object.keys(libraries.get(id)!.depends_on);
	for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
		if (next === id) {
			return true;
		}
		if (!seen.has(next)) {
			seen.add(next);
			pending.push(...Object.keys(libraries.get(next)?.depends_on ?? {}));
		}
	}
	return false;
}

// #endregion
