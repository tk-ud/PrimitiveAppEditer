/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Library Release, shared support (library.release-registry)
 *  Specification SSOT: docs/primitive-app-editor/Library Release.md (3.2 version, 3.4 compatibility, 5.2 determinism)
 *  Self-contained: relative imports inside libraryRelease/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

/** SHA-256 of `bytes` as lower-case hex. Supplied by the caller so that these modules stay self-contained. */
export type Sha256 = (bytes: Uint8Array) => string;

/** A value the Library Release rules do not accept. */
export class LibraryReleaseError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'LibraryReleaseError';
	}
}

// #region Version

const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const LIBRARY_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;

export type LibraryVersion = readonly [major: number, minor: number, patch: number];

/** `MAJOR.MINOR.PATCH` (no leading zero, pre-release or build metadata); undefined when `text` is anything else. */
export function parseLibraryVersion(text: unknown): LibraryVersion | undefined {
	const match = typeof text === 'string' ? VERSION.exec(text) : null;
	if (!match) {
		return undefined;
	}
	const version: LibraryVersion = [Number(match[1]), Number(match[2]), Number(match[3])];
	return version.every(Number.isSafeInteger) ? version : undefined;
}

/** Numeric MAJOR, MINOR, PATCH order. */
export function compareLibraryVersions(a: LibraryVersion, b: LibraryVersion): number {
	return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/** The base version of a dependency range `^X.Y.Z`, the only range form; undefined for anything else. */
export function parseLibraryRange(range: unknown): LibraryVersion | undefined {
	return typeof range === 'string' && range.startsWith('^') ? parseLibraryVersion(range.slice(1)) : undefined;
}

function sameMajorAtLeast(version: LibraryVersion | undefined, base: LibraryVersion | undefined): boolean {
	return version !== undefined && base !== undefined && version[0] === base[0] && compareLibraryVersions(version, base) >= 0;
}

/** `^X.Y.Z` = the MAJOR is X and the version is at least X.Y.Z (also for MAJOR 0). */
export function libraryVersionInRange(version: string, range: string): boolean {
	return sameMajorAtLeast(parseLibraryVersion(version), parseLibraryRange(range));
}

/** What a Library implements. */
export interface ILibraryImplements {
	readonly contract: string;
	readonly version: string;
}

/** A Library satisfies version V of a Contract: same contract, same MAJOR and an implemented version of at least V. */
export function satisfiesContract(implemented: ILibraryImplements, contract: string, version: string): boolean {
	return implemented.contract === contract && sameMajorAtLeast(parseLibraryVersion(implemented.version), parseLibraryVersion(version));
}

export function isLibraryId(value: unknown): value is string {
	return typeof value === 'string' && LIBRARY_ID.test(value);
}

export function isSha256Hex(value: unknown): value is string {
	return typeof value === 'string' && SHA256_HEX.test(value);
}

// #endregion

// #region Order / JSON

/** Unicode code point order (`<` compares UTF-16 code units). */
export function compareCodePoints(a: string, b: string): number {
	const left = Array.from(a, char => char.codePointAt(0)!);
	const right = Array.from(b, char => char.codePointAt(0)!);
	const length = Math.min(left.length, right.length);
	for (let i = 0; i < length; i++) {
		if (left[i] !== right[i]) {
			return left[i] - right[i];
		}
	}
	return left.length - right.length;
}

/** The JSON text of library.json / contract.json: 2 space indent, LF, one trailing newline; keys in insertion order. */
export function renderReleaseJson(value: unknown): string {
	return `${JSON.stringify(value, null, 2)}\n`;
}

export function isJsonObject(value: unknown): value is Readonly<Record<string, unknown>> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function hasOwn(value: object, key: string): boolean {
	return Object.prototype.hasOwnProperty.call(value, key);
}

/** `JSON.parse` that also rejects duplicate object keys, which `JSON.parse` silently collapses. */
export function parseStrictJson(text: string): unknown {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch (error) {
		throw new LibraryReleaseError(`not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
	}
	// The text is valid JSON here, so a string token followed by `:` is always a key of the innermost open object.
	const open: Set<string>[] = [];
	for (const match of text.matchAll(/("(?:[^"\\]|\\.)*")(\s*:)?|[{}]/g)) {
		if (match[0] === '{') {
			open.push(new Set());
		} else if (match[0] === '}') {
			open.pop();
		} else if (match[2] !== undefined) {
			const key = JSON.parse(match[1]) as string;
			const keys = open[open.length - 1];
			if (keys.has(key)) {
				throw new LibraryReleaseError(`duplicate key '${key}'`);
			}
			keys.add(key);
		}
	}
	return value;
}

/** The first key of `value` outside `allowed`. */
export function unknownKeyOf(value: Readonly<Record<string, unknown>>, allowed: readonly string[]): string | undefined {
	return Object.keys(value).find(key => !allowed.includes(key));
}

// #endregion
