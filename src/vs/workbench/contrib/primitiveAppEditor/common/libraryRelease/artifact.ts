/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Library Release, deterministic Release Artifact (library.release-registry)
 *  Specification SSOT: docs/primitive-app-editor/Library Release.md (5. Release Artifact)
 *  Self-contained: relative imports inside libraryRelease/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { compareCodePoints, hasOwn, ILibraryImplements, isJsonObject, isLibraryId, isSha256Hex, LibraryReleaseError, parseLibraryRange, parseLibraryVersion, parseStrictJson, renderReleaseJson, Sha256, unknownKeyOf } from './support.js';

/**
 * `<id>-<version>.tar` = uncompressed POSIX ustar: library.json, then the source files in code point path order. Regular
 * files only, mtime / uid / gid 0, empty uname / gname, mode 0644. The same sources always give the same bytes.
 */

export const RELEASE_MANIFEST_FILE = 'library.json';
export const RELEASE_ARTIFACT_SCHEMA = 1;
/** The manifest `kind` of a Contract Artifact; any other kind is a Library kind. */
export const CONTRACT_KIND = 'contract';
/** `host` / `storage` are defined by Host Storage Library.md. */
export const libraryKinds: readonly string[] = Object.freeze(['function', 'runtime', 'renderer', 'host', 'storage']);

/** One executor implementation: the Projection of the language / framework Registry entry. */
export interface IReleaseSymbol {
	readonly executor: string;
	readonly path: string;
	readonly symbol: string;
}

/** The manifest without `schema` and `files`, which the Artifact generation adds. */
export interface IReleaseDescriptor {
	readonly id: string;
	readonly kind: string;
	readonly version: string;
	readonly language?: string;
	readonly framework?: string;
	readonly environments?: readonly string[];
	/** Library only, as are `depends_on` ({} = no dependency) and `symbols` ([] = no executor Registry, e.g. runtime). */
	readonly implements?: ILibraryImplements;
	readonly depends_on?: Readonly<Record<string, string>>;
	readonly symbols?: readonly IReleaseSymbol[];
	/** Library only: package -> exact version of the Storage SDK (Host Storage Library 9.). Never resolved by a Lock. */
	readonly external_dependencies?: Readonly<Record<string, string>>;
}

/** library.json. */
export interface IReleaseManifest extends IReleaseDescriptor {
	readonly schema: number;
	readonly files: readonly { readonly path: string; readonly sha256: string }[];
}

export interface IReleaseFile {
	/** The Library Resource path (relative to the Library directory, e.g. `csharp/Linear.cs`). */
	readonly path: string;
	readonly content: string;
}

export interface IReleaseArtifact {
	readonly manifest: IReleaseManifest;
	readonly files: readonly IReleaseFile[];
}

export function releaseArtifactName(id: string, version: string): string {
	return `${id}-${version}.tar`;
}

function reject(message: string): never {
	throw new LibraryReleaseError(message);
}

// #region Manifest

/** `/` separated relative path of printable ASCII without `.` / `..` / empty segments, backslash or colon. */
function checkPath(path: unknown): asserts path is string {
	if (typeof path !== 'string' || !/^[\x21-\x7e]+$/.test(path) || /[\\:]/.test(path) || path.split('/').some(segment => segment === '' || segment === '.' || segment === '..')) {
		reject(`path ${JSON.stringify(path)} is not a relative Artifact path`);
	}
}

/** Fixed key order; `depends_on`, `external_dependencies`, `symbols` and `files` in code point order. */
function normalizeManifest(descriptor: IReleaseDescriptor, files: IReleaseManifest['files']): IReleaseManifest {
	return {
		schema: RELEASE_ARTIFACT_SCHEMA,
		id: descriptor.id,
		kind: descriptor.kind,
		version: descriptor.version,
		...(descriptor.language === undefined ? {} : { language: descriptor.language }),
		...(descriptor.framework === undefined ? {} : { framework: descriptor.framework }),
		...(descriptor.environments === undefined ? {} : { environments: [...descriptor.environments] }),
		...(descriptor.implements === undefined ? {} : { implements: { contract: descriptor.implements.contract, version: descriptor.implements.version } }),
		...(descriptor.depends_on === undefined ? {} : { depends_on: Object.fromEntries(Object.entries(descriptor.depends_on).sort(([a], [b]) => compareCodePoints(a, b))) }),
		...(descriptor.external_dependencies === undefined ? {} : { external_dependencies: Object.fromEntries(Object.entries(descriptor.external_dependencies).sort(([a], [b]) => compareCodePoints(a, b))) }),
		...(descriptor.symbols === undefined ? {} : {
			symbols: descriptor.symbols
				.map(({ executor, path, symbol }) => ({ executor, path, symbol }))
				.sort((a, b) => compareCodePoints(a.executor, b.executor) || compareCodePoints(a.path, b.path) || compareCodePoints(a.symbol, b.symbol)),
		}),
		files: files.map(({ path, sha256 }) => ({ path, sha256 })).sort((a, b) => compareCodePoints(a.path, b.path)),
	};
}

const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

/** Structure of library.json. The key order and formatting are checked by regenerating the Artifact. */
function checkManifest(value: unknown): asserts value is IReleaseManifest {
	if (!isJsonObject(value)) {
		reject('library.json is not an object');
	}
	const unknown = unknownKeyOf(value, ['schema', 'id', 'kind', 'version', 'language', 'framework', 'environments', 'implements', 'depends_on', 'external_dependencies', 'symbols', 'files']);
	if (unknown !== undefined) {
		reject(`library.json has the unknown key '${unknown}'`);
	}
	if (value.schema !== RELEASE_ARTIFACT_SCHEMA) {
		reject(`library.json schema ${JSON.stringify(value.schema)} is not ${RELEASE_ARTIFACT_SCHEMA}`);
	}
	if (!isLibraryId(value.id)) {
		reject('library.json has no valid id');
	}
	if (!parseLibraryVersion(value.version)) {
		reject(`library.json version ${JSON.stringify(value.version)} is not MAJOR.MINOR.PATCH`);
	}
	if (value.kind === CONTRACT_KIND) {
		const extra = ['language', 'framework', 'environments', 'implements', 'depends_on', 'external_dependencies', 'symbols'].find(key => hasOwn(value, key));
		if (extra !== undefined) {
			reject(`library.json of a contract has the Library key '${extra}'`);
		}
	} else {
		if (!isText(value.kind) || !libraryKinds.includes(value.kind)) {
			reject(`library.json kind ${JSON.stringify(value.kind)} is not contract | ${libraryKinds.join(' | ')}`);
		}
		for (const key of ['language', 'framework']) {
			if (hasOwn(value, key) && !isText(value[key])) {
				reject(`library.json ${key} is not a text`);
			}
		}
		if (hasOwn(value, 'environments') && !(Array.isArray(value.environments) && value.environments.every(isText))) {
			reject('library.json environments is not a list of texts');
		}
		const implemented = value.implements;
		if (!isJsonObject(implemented) || unknownKeyOf(implemented, ['contract', 'version']) !== undefined || !isLibraryId(implemented.contract) || !parseLibraryVersion(implemented.version)) {
			reject('library.json implements is not { contract, version }');
		}
		if (!isJsonObject(value.depends_on) || !Object.entries(value.depends_on).every(([id, range]) => isLibraryId(id) && parseLibraryRange(range))) {
			reject('library.json depends_on is not { "<id>": "^X.Y.Z" }');
		}
		if (hasOwn(value, 'external_dependencies') && !(isJsonObject(value.external_dependencies) && Object.keys(value.external_dependencies).length > 0
			&& Object.entries(value.external_dependencies).every(([name, version]) => /^[A-Za-z0-9@][A-Za-z0-9@/._-]*$/.test(name) && parseLibraryVersion(version)))) {
			reject('library.json external_dependencies is not { "<package>": "X.Y.Z" }');
		}
		if (!Array.isArray(value.symbols) || !value.symbols.every(entry => isJsonObject(entry) && unknownKeyOf(entry, ['executor', 'path', 'symbol']) === undefined && isText(entry.executor) && isText(entry.path) && isText(entry.symbol))) {
			reject('library.json symbols is not a list of { executor, path, symbol }');
		}
	}
	if (!Array.isArray(value.files) || !value.files.every(entry => isJsonObject(entry) && unknownKeyOf(entry, ['path', 'sha256']) === undefined && isSha256Hex(entry.sha256))) {
		reject('library.json files is not a list of { path, sha256 }');
	}
	const paths = new Set<string>();
	for (const { path } of value.files as readonly { readonly path: unknown }[]) {
		checkPath(path);
		if (path === RELEASE_MANIFEST_FILE || paths.has(path)) {
			reject(`path '${path}' is not unique in the Artifact`);
		}
		paths.add(path);
	}
	if (paths.size === 0) {
		reject('library.json lists no file');
	}
	for (const { executor, path } of (value.symbols ?? []) as readonly IReleaseSymbol[]) {
		if (!paths.has(path)) {
			reject(`symbol of ${executor} is in '${path}', which is not an Artifact file`);
		}
	}
}

// #endregion

// #region ustar

const BLOCK = 512;

/** NUL-terminated octal field of `length` bytes. */
function octal(value: number, length: number): string {
	const digits = value.toString(8).padStart(length - 1, '0');
	if (digits.length !== length - 1) {
		reject(`${value} does not fit a ustar field`);
	}
	return `${digits}\0`;
}

/** ustar `name` (100 bytes) and `prefix` (155 bytes), split at a `/` only when the path is longer than `name`. */
function splitName(path: string): { readonly name: string; readonly prefix: string } {
	if (path.length <= 100) {
		return { name: path, prefix: '' };
	}
	const slash = path.indexOf('/', path.length - 101);
	if (slash <= 0 || slash > 155) {
		reject(`path '${path}' is too long for ustar`);
	}
	return { name: path.slice(slash + 1), prefix: path.slice(0, slash) };
}

function header(path: string, size: number): Uint8Array {
	const block = new Uint8Array(BLOCK);
	const put = (offset: number, text: string) => {
		for (let i = 0; i < text.length; i++) {
			block[offset + i] = text.charCodeAt(i);
		}
	};
	const { name, prefix } = splitName(path);
	put(0, name);
	put(100, octal(0o644, 8)); // mode
	put(108, octal(0, 8)); // uid
	put(116, octal(0, 8)); // gid
	put(124, octal(size, 12));
	put(136, octal(0, 12)); // mtime
	put(148, ' '.repeat(8)); // checksum, counted as spaces
	put(156, '0'); // regular file
	put(257, 'ustar\0' + '00');
	put(329, octal(0, 8)); // devmajor
	put(337, octal(0, 8)); // devminor
	put(345, prefix);
	put(148, `${octal(block.reduce((sum, byte) => sum + byte, 0), 7)} `);
	return block;
}

const padded = (size: number) => Math.ceil(size / BLOCK) * BLOCK;

function writeTar(entries: readonly { readonly path: string; readonly bytes: Uint8Array }[]): Uint8Array {
	// Two zero blocks end the archive.
	const tar = new Uint8Array(entries.reduce((size, entry) => size + BLOCK + padded(entry.bytes.length), 2 * BLOCK));
	let offset = 0;
	for (const { path, bytes } of entries) {
		tar.set(header(path, bytes.length), offset);
		tar.set(bytes, offset + BLOCK);
		offset += BLOCK + padded(bytes.length);
	}
	return tar;
}

/** Reads name and content only; everything else is checked by comparing with the regenerated bytes. */
function readTar(tar: Uint8Array): { readonly path: string; readonly bytes: Uint8Array }[] {
	const text = (offset: number, length: number) => {
		const field = Array.from(tar.subarray(offset, offset + length), byte => String.fromCharCode(byte)).join('');
		const end = field.indexOf('\0');
		return end === -1 ? field : field.slice(0, end);
	};
	const entries: { path: string; bytes: Uint8Array }[] = [];
	let offset = 0;
	while (offset + BLOCK <= tar.length && tar[offset] !== 0) {
		const sizeField = text(offset + 124, 12);
		const start = offset + BLOCK;
		const size = /^[0-7]{11}$/.test(sizeField) ? parseInt(sizeField, 8) : reject('the Artifact is not a ustar archive');
		if (start + size > tar.length) {
			reject('the Artifact is truncated');
		}
		const prefix = text(offset + 345, 155);
		const name = text(offset, 100);
		entries.push({ path: prefix === '' ? name : `${prefix}/${name}`, bytes: tar.subarray(start, start + size) });
		offset = start + padded(size);
	}
	return entries;
}

// #endregion

/** The Artifact bytes of a Contract / Library: the same descriptor and files give the same bytes in any input order. */
export function buildReleaseArtifact(descriptor: IReleaseDescriptor, files: readonly IReleaseFile[], sha256: Sha256): Uint8Array {
	const encoder = new TextEncoder();
	const sources = files.map(file => ({ path: file.path, bytes: encoder.encode(file.content) })).sort((a, b) => compareCodePoints(a.path, b.path));
	const manifest = normalizeManifest(descriptor, sources.map(({ path, bytes }) => ({ path, sha256: sha256(bytes) })));
	checkManifest(manifest);
	return writeTar([{ path: RELEASE_MANIFEST_FILE, bytes: encoder.encode(renderReleaseJson(manifest)) }, ...sources]);
}

/**
 * Reads an Artifact. It is accepted only when regenerating it from its own manifest and files gives the same bytes, so the
 * entry order, header values, file digests and library.json formatting are all verified. Throws {@link LibraryReleaseError}.
 */
export function readReleaseArtifact(tar: Uint8Array, sha256: Sha256): IReleaseArtifact {
	const decode = (bytes: Uint8Array, path: string): string => {
		try {
			return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
		} catch {
			return reject(`'${path}' is not UTF-8`);
		}
	};
	const [first, ...sources] = readTar(tar);
	if (first?.path !== RELEASE_MANIFEST_FILE) {
		reject('the first Artifact entry is not library.json');
	}
	const manifest = parseStrictJson(decode(first.bytes, first.path));
	checkManifest(manifest);
	const files = sources.map(({ path, bytes }) => ({ path, content: decode(bytes, path) }));
	const canonical = buildReleaseArtifact(manifest, files, sha256);
	if (canonical.length !== tar.length || canonical.some((byte, i) => byte !== tar[i])) {
		reject('the Artifact is not the deterministic archive of its library.json and files');
	}
	return { manifest, files };
}
