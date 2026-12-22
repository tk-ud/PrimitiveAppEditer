/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Library Release, Release Ledger (library.release-registry)
 *  Specification SSOT: docs/primitive-app-editor/Library Release.md (4. Ledger Validate, 6.1 deprecated / withdrawn)
 *--------------------------------------------------------------------------------------------*/

import { ILibraryReleaseDiagnostic } from './registry.js';
import { isJsonObject, isLibraryId, isSha256Hex, LibraryReleaseError, parseLibraryVersion, parseStrictJson, unknownKeyOf } from './support.js';

/**
 * ledger.json = the published versions and the digests of their Artifacts, append-only. A version is added when it is to be
 * published, and from then on its content cannot change.
 */

export const enum ReleaseStatus {
	Active = 'active',
	Deprecated = 'deprecated',
	Withdrawn = 'withdrawn',
}

const statuses: readonly unknown[] = [ReleaseStatus.Active, ReleaseStatus.Deprecated, ReleaseStatus.Withdrawn];

export interface IReleaseLedgerEntry {
	readonly id: string;
	readonly version: string;
	readonly sha256: string;
	readonly status: ReleaseStatus;
	readonly reason?: string;
}

/** Parses `{ "schema": 1, "releases": [entry] }`. Throws {@link LibraryReleaseError} for any malformed content. */
export function parseReleaseLedger(text: string): readonly IReleaseLedgerEntry[] {
	const value = parseStrictJson(text);
	if (!isJsonObject(value) || unknownKeyOf(value, ['schema', 'releases']) !== undefined || value.schema !== 1 || !Array.isArray(value.releases)) {
		throw new LibraryReleaseError('the Ledger is not { "schema": 1, "releases": [] }');
	}
	return value.releases.map((entry: unknown, i): IReleaseLedgerEntry => {
		if (!isJsonObject(entry) || unknownKeyOf(entry, ['id', 'version', 'sha256', 'status', 'reason']) !== undefined
			|| !isLibraryId(entry.id) || !parseLibraryVersion(entry.version) || !isSha256Hex(entry.sha256) || !statuses.includes(entry.status)
			|| (entry.reason !== undefined && typeof entry.reason !== 'string')) {
			throw new LibraryReleaseError(`Ledger releases[${i}] is not { id, version, sha256, status: active | deprecated | withdrawn, reason? }`);
		}
		return entry as unknown as IReleaseLedgerEntry;
	});
}

/** The current version of a registered Contract / Library with the digest of the Artifact generated from its sources. */
export interface ICurrentRelease {
	readonly id: string;
	readonly version: string;
	readonly sha256: string;
}

/**
 * Ledger Validate: (id, version) is unique, and a current version that is in the Ledger still generates the published
 * Artifact. A source change under a published version therefore fails until the version is raised.
 */
export function validateReleaseLedger(ledger: readonly IReleaseLedgerEntry[], current: readonly ICurrentRelease[]): readonly ILibraryReleaseDiagnostic[] {
	const diagnostics: ILibraryReleaseDiagnostic[] = [];
	const published = new Map<string, IReleaseLedgerEntry>();
	for (const entry of ledger) {
		const key = `${entry.id} ${entry.version}`;
		if (published.has(key)) {
			diagnostics.push({ id: entry.id, message: `version ${entry.version} is not unique in the Ledger` });
		} else {
			published.set(key, entry);
		}
	}
	for (const { id, version, sha256 } of current) {
		const entry = published.get(`${id} ${version}`);
		if (entry && entry.sha256 !== sha256) {
			diagnostics.push({ id, message: `version ${version} is published with sha256 ${entry.sha256}, but the current sources give ${sha256}: raise the version` });
		}
	}
	return diagnostics;
}

/**
 * Append-only check against an earlier Ledger: its entries stay first, in order, with the same id / version / sha256. Only
 * the status may move to deprecated / withdrawn, and a reason may be appended.
 */
export function validateLedgerAppendOnly(previous: readonly IReleaseLedgerEntry[], next: readonly IReleaseLedgerEntry[]): readonly ILibraryReleaseDiagnostic[] {
	const diagnostics: ILibraryReleaseDiagnostic[] = [];
	previous.forEach((entry, i) => {
		const current = next.at(i);
		const report = (message: string) => diagnostics.push({ id: entry.id, message: `published version ${entry.version}: ${message}` });
		if (!current || current.id !== entry.id || current.version !== entry.version || current.sha256 !== entry.sha256) {
			report('the entry was changed or removed');
			return;
		}
		if (current.status === ReleaseStatus.Active && entry.status !== ReleaseStatus.Active) {
			report(`status ${entry.status} cannot return to active`);
		}
		if (!(current.reason ?? '').startsWith(entry.reason ?? '')) {
			report('the reason can only be appended to');
		}
	});
	return diagnostics;
}
