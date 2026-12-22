/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - library-fetch, Library acquisition of a Build outside the Editor (library.release-distribution)
 *  Specification SSOT: docs/primitive-app-editor/Library Release.md (7.2 library-fetch, 6. Distribution / Library Lock)
 *  Node.js 20+ standard modules only; the Lock and Artifact rules are the modules the Editor Build uses.
 *--------------------------------------------------------------------------------------------*/

import { createHash, randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { CONTRACT_KIND, readReleaseArtifact, RELEASE_MANIFEST_FILE, releaseArtifactName } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/libraryRelease/artifact.ts';
import { parseReleaseLedger, ReleaseStatus } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/libraryRelease/ledger.ts';
import {
	ILibraryLock, ILibraryLockEntry, ILibraryLockReject, LIBRARY_LOCK_DEFAULT_SOURCE, LibraryLockArtifact, LibraryLockRejectKind, LibraryLockResult, parseLibraryLock, resolveLibraryLock, serializeLibraryLock,
} from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/libraryRelease/lock.ts';
import { isLibraryId, LibraryReleaseError, parseLibraryVersion, renderReleaseJson } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/libraryRelease/support.ts';
import { LIBRARY_FETCH_VERSION } from './version.ts';

const USAGE = `library-fetch ${LIBRARY_FETCH_VERSION}
usage:
  library-fetch fetch --lock <path> --out <dir> [--cache <dir>] [--offline] [--require <id>:<executor>]...
  library-fetch lock --out <path> [--source <https url>] [--ledger <path | https url>] <id>@<version>...`;

export interface ILibraryFetchOutput {
	out(line: string): void;
	error(line: string): void;
}

/** Exit code 2: the command line is wrong. */
class UsageError extends Error { }
/** Exit code 1: nothing was written. */
class RejectError extends Error { }

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const messageOf = (error: unknown): string => error instanceof Error ? (error.cause instanceof Error ? `${error.message}: ${error.cause.message}` : error.message) : String(error);

function unwrap<T>(result: LibraryLockResult<T>): T {
	if (!result.ok) {
		throw new RejectError(result.rejects.map(({ kind, id, version, reason }: ILibraryLockReject) => `${[kind, id, version].filter(part => part !== undefined).join(' ')}: ${reason}`).join('\n'));
	}
	return result.value;
}

/** Runs one command and returns its exit code: 0, 1 for a reject, 2 for a wrong command line. */
export async function runLibraryFetch(args: readonly string[], output: ILibraryFetchOutput): Promise<number> {
	try {
		const [command, ...rest] = args;
		if (command === 'fetch') {
			await fetchCommand(rest, output);
		} else if (command === 'lock') {
			await lockCommand(rest, output);
		} else {
			throw new UsageError(command === undefined ? 'no command' : `unknown command '${command}'`);
		}
		return 0;
	} catch (error) {
		if (error instanceof UsageError) {
			output.error(`${error.message}\n${USAGE}`);
			return 2;
		}
		output.error(messageOf(error));
		return 1;
	}
}

// #region Command line

interface IOptions {
	/** The value of an option given at most once. */
	one(name: string): string | undefined;
	required(name: string): string;
	many(name: string): readonly string[];
	flag(name: string): boolean;
	readonly positionals: readonly string[];
}

function parseOptions(args: readonly string[], names: readonly string[], flags: readonly string[]): IOptions {
	const parse = () => {
		try {
			return parseArgs({
				args: [...args], strict: true, allowPositionals: true,
				options: Object.fromEntries([...names.map(name => [name, { type: 'string', multiple: true }] as const), ...flags.map(name => [name, { type: 'boolean' }] as const)]),
			});
		} catch (error) {
			throw new UsageError(messageOf(error));
		}
	};
	const { values, positionals }: { values: Readonly<Record<string, unknown>>; positionals: readonly string[] } = parse();
	const many = (name: string) => (values[name] ?? []) as readonly string[];
	const one = (name: string) => {
		const [value, second] = many(name);
		if (second !== undefined || value === '') {
			throw new UsageError(`--${name} takes one value`);
		}
		return value;
	};
	return {
		one, many, positionals,
		flag: name => values[name] === true,
		required: name => one(name) ?? fail(`--${name} is missing`),
	};
}

function fail(message: string): never {
	throw new UsageError(message);
}

// #endregion

// #region Files and network

function readText(path: string): string {
	try {
		return readFileSync(path, 'utf8');
	} catch (error) {
		throw new RejectError(`${path} cannot be read: ${messageOf(error)}`);
	}
}

/** Another process never sees a partly written file. */
function writeAtomic(path: string, content: string | Uint8Array): void {
	mkdirSync(dirname(resolve(path)), { recursive: true });
	const temporary = `${path}.${randomUUID()}.tmp`;
	try {
		writeFileSync(temporary, content, { flag: 'wx' });
		renameSync(temporary, path);
	} finally {
		rmSync(temporary, { force: true });
	}
}

async function download(url: string): Promise<Uint8Array> {
	const response = await fetch(url);
	// `lock` records the digest of what it gets, so a redirect must not leave https.
	if (!response.url.startsWith('https://')) {
		throw new Error(`${url} redirects to ${response.url}`);
	}
	if (!response.ok) {
		throw new Error(`${url} answered ${response.status}`);
	}
	return new Uint8Array(await response.arrayBuffer());
}

const artifactUrl = (source: string, id: string, version: string) => `${source}/lib-${id}-v${version}/${releaseArtifactName(id, version)}`;

async function downloadArtifact(source: string, id: string, version: string): Promise<LibraryLockArtifact> {
	try {
		return { ok: true, bytes: await download(artifactUrl(source, id, version)) };
	} catch (error) {
		return { ok: false, kind: LibraryLockRejectKind.ArtifactMissing, reason: messageOf(error) };
	}
}

// #endregion

// #region fetch

async function fetchCommand(args: readonly string[], output: ILibraryFetchOutput): Promise<void> {
	const options = parseOptions(args, ['lock', 'out', 'cache', 'require'], ['offline']);
	const [lockPath, out, cache, offline] = [options.required('lock'), options.required('out'), options.one('cache'), options.flag('offline')];
	if (options.positionals.length > 0) {
		throw new UsageError(`unexpected argument '${options.positionals[0]}'`);
	}
	if (offline && cache === undefined) {
		throw new UsageError('--offline reads only the cache: --cache is missing');
	}
	const required = options.many('require').map(value => {
		const match = /^([^:]+):([^:]+)$/.exec(value);
		return match && isLibraryId(match[1]) ? { library: match[1], executor: match[2] } : fail(`--require '${value}' is not <id>:<executor>`);
	});

	const lock = unwrap(parseLibraryLock(readText(lockPath)));
	const entries = [...lock.contracts, ...lock.libraries];
	const occupied = [...entries.map(([id]) => id), LOCK_OUTPUT].filter(name => !isFree(join(out, name)));
	if (occupied.length > 0) {
		throw new RejectError(`existing files are not overwritten: ${occupied.map(name => join(out, name)).join(', ')}`);
	}

	const artifacts = new Map<string, LibraryLockArtifact>();
	for (const [id, entry] of entries) {
		artifacts.set(id, await cachedArtifact(lock.source, id, entry, cache, offline, output));
	}
	const resolved = unwrap(resolveLibraryLock(lock, { artifactOf: id => artifacts.get(id)!, sha256, required }));

	// Everything is written beside its place first, so a failure leaves none of it.
	mkdirSync(out, { recursive: true });
	const staging = mkdtempSync(join(out, '.library-fetch-'));
	const placed: string[] = [];
	try {
		for (const [id, { manifest, files }] of resolved) {
			for (const { path, content } of [{ path: RELEASE_MANIFEST_FILE, content: renderReleaseJson(manifest) }, ...files]) {
				const file = join(staging, id, ...path.split('/'));
				mkdirSync(dirname(file), { recursive: true });
				writeFileSync(file, content, { flag: 'wx' });
			}
		}
		writeFileSync(join(staging, LOCK_OUTPUT), serializeLibraryLock(lock));
		for (const name of [...resolved.keys(), LOCK_OUTPUT]) {
			const target = join(out, name);
			if (!isFree(target)) {
				throw new RejectError(`existing files are not overwritten: ${target}`);
			}
			if (existsSync(target)) {
				rmdirSync(target);
			}
			renameSync(join(staging, name), target);
			placed.push(target);
		}
	} catch (error) {
		placed.forEach(target => rmSync(target, { recursive: true, force: true }));
		throw error;
	} finally {
		rmSync(staging, { recursive: true, force: true });
	}
	entries.forEach(([id, { version }]) => output.out(`${id} ${version}`));
}

const LOCK_OUTPUT = 'library.lock.json';

/** Nothing is at `path`, or an empty directory. */
function isFree(path: string): boolean {
	const stat = lstatSync(path, { throwIfNoEntry: false });
	return !stat || (stat.isDirectory() && readdirSync(path).length === 0);
}

/**
 * The bytes of one Lock entry. A cached file is used without a download, also when its digest is wrong: the resolution then
 * rejects it. Only bytes with the digest of the Lock enter the cache.
 */
async function cachedArtifact(source: string, id: string, entry: ILibraryLockEntry, cache: string | undefined, offline: boolean, output: ILibraryFetchOutput): Promise<LibraryLockArtifact> {
	const file = cache === undefined ? undefined : join(cache, `${entry.sha256}.tar`);
	if (file !== undefined && existsSync(file)) {
		const bytes = new Uint8Array(readFileSync(file));
		if (sha256(bytes) !== entry.sha256) {
			output.error(`the cache file ${file} is damaged; delete it to download ${id} ${entry.version} again`);
		}
		return { ok: true, bytes };
	}
	if (offline) {
		return { ok: false, kind: LibraryLockRejectKind.ArtifactMissing, reason: `${file} is not in the cache (--offline)` };
	}
	const artifact = await downloadArtifact(source, id, entry.version);
	if (file !== undefined && artifact.ok && sha256(artifact.bytes) === entry.sha256) {
		writeAtomic(file, artifact.bytes);
	}
	return artifact;
}

// #endregion

// #region lock

async function lockCommand(args: readonly string[], output: ILibraryFetchOutput): Promise<void> {
	const options = parseOptions(args, ['out', 'source', 'ledger'], []);
	const [out, ledgerLocation] = [options.required('out'), options.one('ledger')];
	const source = checkSource(options.one('source') ?? LIBRARY_LOCK_DEFAULT_SOURCE);
	const requested = new Map<string, string>();
	for (const argument of options.positionals) {
		const [id, version, ...more] = argument.split('@');
		if (!isLibraryId(id) || !parseLibraryVersion(version) || more.length > 0) {
			throw new UsageError(`'${argument}' is not <id>@<MAJOR.MINOR.PATCH>`);
		}
		if (requested.has(id)) {
			throw new UsageError(`${id} is given more than once`);
		}
		requested.set(id, version);
	}
	if (requested.size === 0) {
		throw new UsageError('no <id>@<version>');
	}
	if (ledgerLocation !== undefined && /^[a-z][a-z0-9+.-]+:\/\//i.test(ledgerLocation) && !ledgerLocation.startsWith('https://')) {
		throw new UsageError('--ledger is not a path or an https:// URL');
	}

	const ledger = ledgerLocation === undefined ? undefined : await readLedger(ledgerLocation);
	const contracts = new Map<string, ILibraryLockEntry>();
	const libraries = new Map<string, ILibraryLockEntry>();
	const artifacts = new Map<string, LibraryLockArtifact>();
	const rejects: string[] = [];
	for (const [id, version] of requested) {
		const release = ledger?.find(entry => entry.id === id && entry.version === version);
		const reason = release?.reason === undefined ? '' : `: ${release.reason}`;
		if (release?.status === ReleaseStatus.Withdrawn) {
			rejects.push(`withdrawn ${id} ${version}${reason}`);
			continue;
		}
		if (release?.status === ReleaseStatus.Deprecated) {
			output.error(`warning: deprecated ${id} ${version}${reason}`);
		} else if (ledger && !release) {
			output.error(`warning: ${id} ${version} is not in the Ledger`);
		}
		const artifact = await downloadArtifact(source, id, version);
		if (!artifact.ok) {
			rejects.push(`${artifact.kind} ${id} ${version}: ${artifact.reason}`);
			continue;
		}
		const digest = sha256(artifact.bytes);
		if (release && release.sha256 !== digest) {
			rejects.push(`${LibraryLockRejectKind.ArtifactSha256Mismatch} ${id} ${version}: the Ledger has ${release.sha256}, the Artifact is ${digest}`);
			continue;
		}
		try {
			const isContract = readReleaseArtifact(artifact.bytes, sha256).manifest.kind === CONTRACT_KIND;
			(isContract ? contracts : libraries).set(id, { version, sha256: digest });
			artifacts.set(id, artifact);
		} catch (error) {
			if (!(error instanceof LibraryReleaseError)) {
				throw error;
			}
			rejects.push(`${LibraryLockRejectKind.ManifestMismatch} ${id} ${version}: ${error.message}`);
		}
	}
	if (rejects.length > 0) {
		throw new RejectError(rejects.join('\n'));
	}

	const lock: ILibraryLock = { schema: 1, source, contracts, libraries };
	unwrap(resolveLibraryLock(lock, { artifactOf: id => artifacts.get(id)!, sha256 }));
	writeAtomic(out, serializeLibraryLock(lock));
	output.out(`wrote ${out}`);
}

/** The source rule of the Lock schema. */
function checkSource(source: string): string {
	const result = parseLibraryLock(JSON.stringify({ schema: 1, source, contracts: {}, libraries: {} }));
	return result.ok ? source : fail(`--source: ${result.rejects[0].reason}`);
}

async function readLedger(location: string) {
	try {
		return parseReleaseLedger(location.startsWith('https://') ? new TextDecoder().decode(await download(location)) : readText(location));
	} catch (error) {
		throw new RejectError(`the Ledger ${location} cannot be used: ${messageOf(error)}`);
	}
}

// #endregion
