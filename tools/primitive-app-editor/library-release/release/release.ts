/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Library Release checks (library.release-distribution)
 *  Specification SSOT: docs/primitive-app-editor/Library Release.md (8. Release Verification, 6.1 GitHub Release, 3.3 bump rules)
 *--------------------------------------------------------------------------------------------*/

import { createHash } from 'node:crypto';
import { buildReleaseArtifact, readReleaseArtifact, releaseArtifactName } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/libraryRelease/artifact.ts';
import { checkReleaseBump } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/libraryRelease/bump.ts';
import { buildBundledReleases, validateBundledReleases } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/libraryRelease/bundledRelease.ts';
import { parseReleaseLedger, validateLedgerAppendOnly, validateReleaseLedger } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/libraryRelease/ledger.ts';
import { ILibraryLockEntry, LIBRARY_LOCK_DEFAULT_SOURCE, resolveLibraryLock } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/libraryRelease/lock.ts';
import { libraryReleaseRegistry } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/libraryRelease/registry.ts';
import { compareLibraryVersions, LibraryReleaseError, parseLibraryVersion } from '../../../../src/vs/workbench/contrib/primitiveAppEditor/common/libraryRelease/support.ts';
import { LIBRARY_FETCH_ID, LIBRARY_FETCH_VERSION } from '../fetch/version.ts';

export { createGitHubReleaseHost } from './github.ts';
export { buildReleaseArtifact, libraryReleaseRegistry, readReleaseArtifact, validateBundledReleases };

export const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** A published `lib-*` tag. A tag without a Release has no asset. */
export interface IPublishedRelease {
	readonly tag: string;
	readonly assets: readonly { readonly name: string; download(): Promise<Uint8Array> }[];
}

export interface IReleaseHost {
	published(): Promise<readonly IPublishedRelease[]>;
	/** Publishes the tag and its only asset together and returns the Release URL. */
	publish(tag: string, asset: string, bytes: Uint8Array, notes: string): Promise<string>;
}

export interface ICurrentArtifact {
	readonly id: string;
	readonly version: string;
	readonly sha256: string;
	readonly bytes: Uint8Array;
}

export interface IReleaseItem extends ICurrentArtifact {
	readonly tag: string;
	readonly asset: string;
}

export interface IReleaseCheck {
	/** Any problem fails the Release. */
	readonly problems: readonly string[];
	/** Ledger entries without a tag: what a publish creates. */
	readonly pending: readonly IReleaseItem[];
	/** Already published Artifacts, verified against the Ledger. */
	readonly published: readonly IReleaseItem[];
	/** Accepted version bumps. */
	readonly bumps: readonly string[];
}

const itemOf = (artifact: ICurrentArtifact): IReleaseItem => ({
	...artifact,
	tag: `lib-${artifact.id}-v${artifact.version}`,
	asset: artifact.id === LIBRARY_FETCH_ID ? `${LIBRARY_FETCH_ID}-${artifact.version}.mjs` : releaseArtifactName(artifact.id, artifact.version),
});

/** What the current sources release: every registered Contract and Library, and library-fetch. */
export function currentArtifacts(libraryFetch: Uint8Array): readonly ICurrentArtifact[] {
	return [...buildBundledReleases().values(), { id: LIBRARY_FETCH_ID, version: LIBRARY_FETCH_VERSION, sha256: sha256(libraryFetch), bytes: libraryFetch }];
}

export interface IReleaseCheckInput {
	readonly ledger: string;
	/** The Ledger of the base commit, whose entries must be kept. */
	readonly baseLedger?: string;
	readonly current: readonly ICurrentArtifact[];
	readonly published: readonly IPublishedRelease[];
}

/** Steps 1 (Ledger), 2 (Artifacts), 3 (bump), 4 (Lock consistency of the released set) and 5 (immutability). */
export async function checkReleases(input: IReleaseCheckInput): Promise<IReleaseCheck> {
	const ledger = parseReleaseLedger(input.ledger);
	const problems = [
		...validateReleaseLedger(ledger, input.current),
		...(input.baseLedger === undefined ? [] : validateLedgerAppendOnly(parseReleaseLedger(input.baseLedger), ledger)),
	].map(({ id, message }) => `${id}: ${message}`);

	const published: IReleaseItem[] = [];
	for (const { tag, assets } of input.published) {
		const entry = ledger.find(candidate => itemOf({ ...candidate, bytes: new Uint8Array() }).tag === tag);
		if (!entry) {
			problems.push(`${tag} is published but not in the Ledger`);
			continue;
		}
		const expected = itemOf({ ...entry, bytes: new Uint8Array() }).asset;
		if (assets.length !== 1 || assets[0].name !== expected) {
			problems.push(`${tag} must have the single asset ${expected}, but has [${assets.map(({ name }) => name).join(', ')}]`);
			continue;
		}
		const bytes = await assets[0].download();
		const digest = sha256(bytes);
		if (digest !== entry.sha256) {
			problems.push(`${tag}: the published asset has sha256 ${digest}, the Ledger has ${entry.sha256}`);
			continue;
		}
		published.push(itemOf({ id: entry.id, version: entry.version, sha256: digest, bytes }));
	}

	const pending: IReleaseItem[] = [];
	const bumps: string[] = [];
	const tags = new Set(input.published.map(({ tag }) => tag));
	for (const entry of ledger) {
		const { tag } = itemOf({ ...entry, bytes: new Uint8Array() });
		if (tags.has(tag)) {
			continue;
		}
		const current = input.current.find(({ id }) => id === entry.id);
		if (current?.version !== entry.version) {
			problems.push(`${tag} is not published and cannot be generated: the current version is ${current?.version ?? 'none'}`);
			continue;
		}
		if (current.sha256 !== entry.sha256 || pending.some(item => item.tag === tag)) {
			continue; // Ledger Validate reported it.
		}
		const previous = latest(published.filter(({ id }) => id === entry.id));
		if (previous) {
			checkBump(previous, current, problems, bumps);
		}
		pending.push(itemOf(current));
	}
	problems.push(...checkConsistency(input.current));
	return { problems, pending, published, bumps };
}

const versionOf = (artifact: ICurrentArtifact) => parseLibraryVersion(artifact.version)!;

function latest(artifacts: readonly IReleaseItem[]): IReleaseItem | undefined {
	return [...artifacts].sort((a, b) => compareLibraryVersions(versionOf(b), versionOf(a)))[0];
}

function checkBump(previous: ICurrentArtifact, next: ICurrentArtifact, problems: string[], bumps: string[]): void {
	const title = `${next.id} ${previous.version} -> ${next.version}`;
	if (next.id === LIBRARY_FETCH_ID) {
		// A command line tool has neither symbols nor vectors: only the version order can be checked.
		if (compareLibraryVersions(versionOf(next), versionOf(previous)) <= 0) {
			problems.push(`${title}: the version is not higher than the published one`);
		}
		return;
	}
	try {
		const result = checkReleaseBump(readReleaseArtifact(previous.bytes, sha256), readReleaseArtifact(next.bytes, sha256));
		if (result.ok) {
			bumps.push(`${title}: ${result.changes.join('; ') || 'no interface change'}`);
		} else {
			problems.push(`${title}: ${result.reason}${result.changes.length > 0 ? ` (${result.changes.join('; ')})` : ''}`);
		}
	} catch (error) {
		if (!(error instanceof LibraryReleaseError)) {
			throw error;
		}
		problems.push(`${title}: ${error.message}`);
	}
}

/** The runners execute the current sources, so the current versions together must form a consistent Lock (3.4). */
function checkConsistency(current: readonly ICurrentArtifact[]): readonly string[] {
	const contracts = new Map<string, ILibraryLockEntry>();
	const libraries = new Map<string, ILibraryLockEntry>();
	const artifacts = new Map(current.filter(({ id }) => id !== LIBRARY_FETCH_ID).map(artifact => [artifact.id, artifact]));
	for (const { id, version, sha256: digest, bytes } of artifacts.values()) {
		(readReleaseArtifact(bytes, sha256).manifest.kind === 'contract' ? contracts : libraries).set(id, { version, sha256: digest });
	}
	const result = resolveLibraryLock({ schema: 1, source: LIBRARY_LOCK_DEFAULT_SOURCE, contracts, libraries }, { artifactOf: id => ({ ok: true, bytes: artifacts.get(id)!.bytes }), sha256 });
	return result.ok ? [] : result.rejects.map(({ kind, id, reason }) => `${kind} ${id}: ${reason}`);
}

/** Step 6: one Release per pending item, each read back and compared with the Ledger digest. Existing tags are never touched. */
export async function publishReleases(host: IReleaseHost, check: IReleaseCheck, log: (line: string) => void): Promise<void> {
	if (check.problems.length > 0) {
		throw new Error('a Release with problems is not published');
	}
	for (const { id, version, sha256: digest, tag, asset, bytes } of check.pending) {
		const url = await host.publish(tag, asset, bytes, `${id} ${version}\n\n\`${asset}\`\nsha256 \`${digest}\`\n`);
		let release = (await host.published()).find(candidate => candidate.tag === tag);
		// The listing can be a moment behind the publish.
		for (let retry = 0; !release?.assets.length && retry < 5; retry++) {
			await new Promise(resolve => setTimeout(resolve, 2000));
			release = (await host.published()).find(candidate => candidate.tag === tag);
		}
		const actual = release?.assets.length === 1 ? sha256(await release.assets[0].download()) : 'no single asset';
		if (actual !== digest) {
			throw new Error(`${tag} was published, but reading it back gives ${actual} instead of ${digest}`);
		}
		log(`published ${tag} sha256 ${digest} ${url}`);
	}
}
