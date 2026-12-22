/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Library Release, Library Lock (library.release-registry)
 *  Specification SSOT: docs/primitive-app-editor/Library Release.md (6.2 Library Lock, 3.4 compatibility)
 *  Self-contained: relative imports inside libraryRelease/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { CONTRACT_KIND, IReleaseArtifact, readReleaseArtifact } from './artifact.js';
import { compareCodePoints, hasOwn, isJsonObject, isLibraryId, isSha256Hex, LibraryReleaseError, libraryVersionInRange, parseLibraryVersion, parseStrictJson, renderReleaseJson, satisfiesContract, Sha256, unknownKeyOf } from './support.js';

/**
 * The Library Lock is the Application's choice of exact versions. Resolving it only verifies it: no version is ever
 * searched from a range, and nothing falls back to another version, language or framework.
 */

/** Working Directory relative path: no other path is a Library Lock. */
export const LIBRARY_LOCK_FILE = 'config/library.lock.json';
export const LIBRARY_LOCK_DEFAULT_SOURCE = 'https://github.com/tk-ud/PrimitiveAppEditer/releases/download';

export interface ILibraryLockEntry {
	readonly version: string;
	readonly sha256: string;
}

export interface ILibraryLock {
	readonly schema: 1;
	readonly source: string;
	readonly contracts: ReadonlyMap<string, ILibraryLockEntry>;
	readonly libraries: ReadonlyMap<string, ILibraryLockEntry>;
}

export const enum LibraryLockRejectKind {
	SchemaInvalid = 'lock schema invalid',
	ArtifactMissing = 'artifact missing',
	ArtifactSha256Mismatch = 'artifact sha256 mismatch',
	ManifestMismatch = 'manifest mismatch',
	ContractVersionConflict = 'contract version conflict',
	ContractNotSatisfied = 'contract not satisfied',
	DependencyNotSatisfied = 'dependency not satisfied',
	MissingDependency = 'missing dependency',
	MissingImplementation = 'missing implementation',
	/** Editor Build only: the Lock selects a version this Editor does not carry. */
	VersionNotBundled = 'version not bundled',
}

export interface ILibraryLockReject {
	readonly kind: LibraryLockRejectKind;
	/** Absent for a schema reject. */
	readonly id?: string;
	readonly version?: string;
	readonly reason: string;
}

export type LibraryLockResult<T> =
	| { readonly ok: true; readonly value: T }
	| { readonly ok: false; readonly rejects: readonly ILibraryLockReject[] };

// #region Schema

function invalid(reason: string): never {
	throw new LibraryReleaseError(reason);
}

function parseSource(value: unknown): string {
	// The Artifact path is appended to it, so it has no query / fragment; `@` in the authority would be a credential.
	if (typeof value !== 'string' || !/^https:\/\/[^\s/?#@\\]+(?:\/[^\s/?#\\]+)*$/.test(value) || !URL.canParse(value)) {
		invalid('source is not an https:// URL without credentials, query, fragment and trailing slash');
	}
	return value;
}

function parseEntries(value: unknown, section: string): ReadonlyMap<string, ILibraryLockEntry> {
	if (!isJsonObject(value)) {
		invalid(`${section} is not an object`);
	}
	const entries = new Map<string, ILibraryLockEntry>();
	for (const [id, entry] of Object.entries(value)) {
		const where = `${section}.${id}`;
		if (!isLibraryId(id)) {
			invalid(`${where} is not an id`);
		}
		if (!isJsonObject(entry)) {
			invalid(`${where} is not { version, sha256 }`);
		}
		const unknown = unknownKeyOf(entry, ['version', 'sha256']);
		if (unknown !== undefined) {
			invalid(`${where} has the unknown key '${unknown}'`);
		}
		const { version, sha256 } = entry;
		if (typeof version !== 'string' || !parseLibraryVersion(version)) {
			invalid(`${where}.version is not an exact MAJOR.MINOR.PATCH`);
		}
		if (!isSha256Hex(sha256)) {
			invalid(`${where}.sha256 is not a lower-case SHA-256`);
		}
		entries.set(id, { version, sha256 });
	}
	return entries;
}

/** Schema Validate of the Lock text. An omitted `source` is the default one. */
export function parseLibraryLock(text: string): LibraryLockResult<ILibraryLock> {
	try {
		const value = parseStrictJson(text);
		if (!isJsonObject(value)) {
			invalid('the Lock is not an object');
		}
		const unknown = unknownKeyOf(value, ['schema', 'source', 'contracts', 'libraries']);
		if (unknown !== undefined) {
			invalid(`unknown key '${unknown}'`);
		}
		if (value.schema !== 1) {
			invalid('schema is not 1');
		}
		const contracts = parseEntries(value.contracts, 'contracts');
		const libraries = parseEntries(value.libraries, 'libraries');
		const shared = [...contracts.keys()].find(id => libraries.has(id));
		if (shared !== undefined) {
			invalid(`'${shared}' is in both contracts and libraries`);
		}
		return { ok: true, value: { schema: 1, source: hasOwn(value, 'source') ? parseSource(value.source) : LIBRARY_LOCK_DEFAULT_SOURCE, contracts, libraries } };
	} catch (error) {
		if (error instanceof LibraryReleaseError) {
			return { ok: false, rejects: [{ kind: LibraryLockRejectKind.SchemaInvalid, reason: error.message }] };
		}
		throw error;
	}
}

/** The normalized text of a Lock: `source` is explicit and the ids are in code point order. */
export function serializeLibraryLock(lock: ILibraryLock): string {
	const entries = (map: ReadonlyMap<string, ILibraryLockEntry>) => Object.fromEntries([...map]
		.sort(([a], [b]) => compareCodePoints(a, b))
		.map(([id, { version, sha256 }]) => [id, { version, sha256 }]));
	return renderReleaseJson({ schema: lock.schema, source: lock.source, contracts: entries(lock.contracts), libraries: entries(lock.libraries) });
}

// #endregion

// #region Resolve

/** The Artifact bytes of one Lock entry, or why there are none. */
export type LibraryLockArtifact =
	| { readonly ok: true; readonly bytes: Uint8Array }
	| { readonly ok: false; readonly kind: LibraryLockRejectKind.ArtifactMissing | LibraryLockRejectKind.VersionNotBundled; readonly reason: string };

export interface ILibraryLockResolveOptions {
	/** The Artifact of exactly (id, version): the bundled one (Editor Build) or the fetched / cached one (library-fetch). */
	readonly artifactOf: (id: string, version: string) => LibraryLockArtifact;
	readonly sha256: Sha256;
	/** The executors / renderers the user of the Lock needs, per Library. */
	readonly required?: readonly { readonly library: string; readonly executor: string }[];
}

/** The verified Artifact of every Lock entry, by id. */
export type ResolvedLibraryLock = ReadonlyMap<string, IReleaseArtifact>;

/**
 * Verifies the Lock: Artifact digests, manifests, Lock consistency (3.4) and the required executors. The consistency is
 * checked only when every Artifact is valid. Any reject gives no result at all, so nothing is partially used.
 */
export function resolveLibraryLock(lock: ILibraryLock, options: ILibraryLockResolveOptions): LibraryLockResult<ResolvedLibraryLock> {
	const rejects: ILibraryLockReject[] = [];
	const resolved = new Map<string, IReleaseArtifact>();
	const report = (kind: LibraryLockRejectKind, id: string, version: string | undefined, reason: string) => {
		rejects.push(version === undefined ? { kind, id, reason } : { kind, id, version, reason });
	};

	for (const [entries, isContract] of [[lock.contracts, true], [lock.libraries, false]] as const) {
		for (const [id, { version, sha256 }] of entries) {
			const artifact = options.artifactOf(id, version);
			if (!artifact.ok) {
				report(artifact.kind, id, version, artifact.reason);
				continue;
			}
			const actual = options.sha256(artifact.bytes);
			if (actual !== sha256) {
				report(LibraryLockRejectKind.ArtifactSha256Mismatch, id, version, `the Lock has ${sha256}, the Artifact is ${actual}`);
				continue;
			}
			try {
				const release = readReleaseArtifact(artifact.bytes, options.sha256);
				const { manifest } = release;
				if (manifest.id !== id || manifest.version !== version) {
					report(LibraryLockRejectKind.ManifestMismatch, id, version, `library.json is ${manifest.id} ${manifest.version}`);
				} else if ((manifest.kind === CONTRACT_KIND) !== isContract) {
					report(LibraryLockRejectKind.ManifestMismatch, id, version, `library.json kind '${manifest.kind}' does not belong in ${isContract ? 'contracts' : 'libraries'}`);
				} else {
					resolved.set(id, release);
				}
			} catch (error) {
				if (!(error instanceof LibraryReleaseError)) {
					throw error;
				}
				report(LibraryLockRejectKind.ManifestMismatch, id, version, error.message);
			}
		}
	}

	if (rejects.length === 0) {
		checkConsistency(lock, resolved, report);
		for (const { library, executor } of options.required ?? []) {
			const entry = lock.libraries.get(library);
			if (!entry) {
				report(LibraryLockRejectKind.MissingDependency, library, undefined, `the Library is required for ${executor} but is not in the Lock`);
			} else if (!resolved.get(library)?.manifest.symbols?.some(symbol => symbol.executor === executor)) {
				report(LibraryLockRejectKind.MissingImplementation, library, entry.version, `the Library does not implement ${executor}`);
			}
		}
	}
	return rejects.length > 0 ? { ok: false, rejects } : { ok: true, value: resolved };
}

function checkConsistency(lock: ILibraryLock, resolved: ResolvedLibraryLock, report: (kind: LibraryLockRejectKind, id: string, version: string, reason: string) => void): void {
	const majorsOf = new Map<string, Set<number>>();
	const implementations = [...lock.libraries].map(([id, { version }]) => ({ id, version, manifest: resolved.get(id)!.manifest }));
	for (const { manifest } of implementations) {
		const { contract, version } = manifest.implements!;
		majorsOf.set(contract, (majorsOf.get(contract) ?? new Set()).add(parseLibraryVersion(version)![0]));
	}
	// Libraries of different Contract MAJORs can never share the one version the Lock has for that Contract.
	for (const [contract, majors] of majorsOf) {
		const entry = lock.contracts.get(contract);
		if (entry && majors.size > 1) {
			const users = implementations.filter(({ manifest }) => manifest.implements!.contract === contract).map(({ id, manifest }) => `${id} implements ${manifest.implements!.version}`);
			report(LibraryLockRejectKind.ContractVersionConflict, contract, entry.version, users.join(', '));
		}
	}
	for (const { id, version, manifest } of implementations) {
		const implemented = manifest.implements!;
		const contract = lock.contracts.get(implemented.contract);
		if (!contract) {
			report(LibraryLockRejectKind.MissingDependency, id, version, `it implements ${implemented.contract} ${implemented.version}, but the Contract is not in the Lock (required: the same MAJOR, not higher than ${implemented.version})`);
		} else if (majorsOf.get(implemented.contract)!.size === 1 && !satisfiesContract(implemented, implemented.contract, contract.version)) {
			report(LibraryLockRejectKind.ContractNotSatisfied, id, version, `it implements ${implemented.contract} ${implemented.version}, the Lock has ${contract.version}`);
		}
		for (const [dependency, range] of Object.entries(manifest.depends_on ?? {})) {
			const entry = lock.libraries.get(dependency);
			if (!entry) {
				report(LibraryLockRejectKind.MissingDependency, id, version, `it depends on ${dependency} ${range}, which is not in the Lock`);
			} else if (!libraryVersionInRange(entry.version, range)) {
				report(LibraryLockRejectKind.DependencyNotSatisfied, id, version, `it depends on ${dependency} ${range}, the Lock has ${entry.version}`);
			}
		}
	}
}

// #endregion
