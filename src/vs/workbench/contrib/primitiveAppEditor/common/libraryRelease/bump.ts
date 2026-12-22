/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Library Release, version bump classifier (library.release-registry)
 *  Specification SSOT: docs/primitive-app-editor/Library Release.md (3.3 bump rules)
 *  Self-contained: relative imports inside libraryRelease/ only (no Editor module, Node built-in, npm package or DOM API).
 *--------------------------------------------------------------------------------------------*/

import { CONTRACT_KIND, IReleaseArtifact, IReleaseSymbol } from './artifact.js';
import { compareLibraryVersions, hasOwn, isJsonObject, LibraryReleaseError, parseLibraryRange, parseLibraryVersion, parseStrictJson } from './support.js';

/** The size of a change, in ascending order. */
export const enum ReleaseChange {
	None = 0,
	Patch = 1,
	Minor = 2,
	Major = 3,
}

const changeNames = ['none', 'PATCH', 'MINOR', 'MAJOR'];

export interface IReleaseBumpResult {
	readonly ok: boolean;
	/** The smallest bump the detected changes allow. */
	readonly required: ReleaseChange;
	/** The bump from the previous to the next version; None when the version does not increase. */
	readonly actual: ReleaseChange;
	/** Every detected change with its size, for the diagnostic. */
	readonly changes: readonly string[];
	/** Present when the Release is rejected. */
	readonly reason?: string;
}

type Report = (change: ReleaseChange, message: string) => void;

// #region Comparison

/** Structural JSON equality; object key order has no meaning, -0 and 0 differ. */
function jsonEquals(a: unknown, b: unknown): boolean {
	if (Array.isArray(a) && Array.isArray(b)) {
		return a.length === b.length && a.every((value, i) => jsonEquals(value, b[i]));
	}
	if (isJsonObject(a) && isJsonObject(b)) {
		const keys = Object.keys(a);
		return keys.length === Object.keys(b).length && keys.every(key => hasOwn(b, key) && jsonEquals(a[key], b[key]));
	}
	return Object.is(a, b);
}

/** `list` keyed by the text member `key`; the key must be unique, otherwise the comparison would miss an entry. */
function indexBy(list: unknown, key: string, where: string): Map<string, Readonly<Record<string, unknown>>> {
	const result = new Map<string, Readonly<Record<string, unknown>>>();
	for (const entry of Array.isArray(list) ? list : fail(`${where} is not a list`)) {
		const name = isJsonObject(entry) ? entry[key] : undefined;
		if (typeof name !== 'string' || result.has(name)) {
			fail(`${where} has an entry without a unique ${key}`);
		}
		result.set(name as string, entry as Readonly<Record<string, unknown>>);
	}
	return result;
}

function fail(message: string): never {
	throw new LibraryReleaseError(message);
}

function without(value: Readonly<Record<string, unknown>>, keys: readonly string[]): Readonly<Record<string, unknown>> {
	return Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));
}

// #endregion

// #region Contract

/** Members that only describe the contract; changing them changes no case or data. */
const descriptiveKeys = ['formula', 'signature', 'category', 'presentation'];
/** Case members that take no part in its execution or result. */
const caseDescriptiveKeys = ['covers'];

/**
 * Function `input` / `constructor` / `parameters` and Renderer `inputs`: only an addition that has a default keeps existing
 * implementations and users conforming; a removal, a changed value or a changed order does not.
 */
function compareValues(before: unknown, after: unknown, where: string, hasDefault: (value: Readonly<Record<string, unknown>>) => boolean, report: Report): void {
	const previous = indexBy(before, 'name', where);
	const next = indexBy(after, 'name', where);
	for (const [name, value] of previous) {
		const current = next.get(name);
		if (!current) {
			report(ReleaseChange.Major, `${where} '${name}' removed`);
		} else if (!jsonEquals(value, current)) {
			report(ReleaseChange.Major, `${where} '${name}' changed`);
		}
	}
	for (const [name, value] of next) {
		if (!previous.has(name)) {
			report(hasDefault(value) ? ReleaseChange.Minor : ReleaseChange.Major, `${where} '${name}' added ${hasDefault(value) ? 'with' : 'without'} a default`);
		}
	}
	const kept = [...next.keys()].filter(name => previous.has(name));
	const order = [...previous.keys()].filter(name => next.has(name));
	if (kept.some((name, i) => name !== order[i])) {
		report(ReleaseChange.Major, `${where} order changed`);
	}
}

function compareExecutor(before: Readonly<Record<string, unknown>>, after: Readonly<Record<string, unknown>>, where: string, report: Report): void {
	const handled = [...descriptiveKeys];
	for (const key of ['input', 'constructor', 'parameters']) {
		if (hasOwn(before, key) && hasOwn(after, key)) {
			handled.push(key);
			compareValues(before[key], after[key], `${where} ${key}`, value => hasOwn(value, 'default'), report);
		}
	}
	const previousDefaults = projectionDefaults(before);
	const defaults = projectionDefaults(after);
	if (previousDefaults && defaults && hasOwn(before, 'inputs') && hasOwn(after, 'inputs')) {
		handled.push('inputs', 'projection');
		compareValues(before.inputs, after.inputs, `${where} inputs`, value => hasOwn(defaults, value.name as string), report);
		const keptDefaults = Object.keys(previousDefaults).every(key => hasOwn(defaults, key) && jsonEquals(previousDefaults[key], defaults[key]));
		if (!keptDefaults || !jsonEquals(without(before.projection as Readonly<Record<string, unknown>>, ['defaults']), without(after.projection as Readonly<Record<string, unknown>>, ['defaults']))) {
			report(ReleaseChange.Major, `${where} projection changed`);
		} else if (Object.keys(defaults).length !== Object.keys(previousDefaults).length) {
			report(ReleaseChange.Minor, `${where} projection field added`);
		}
	}
	// Any other member (output, kindVariables, assetKinds, name, ...) decides which values are valid or returned.
	if (!jsonEquals(without(before, handled), without(after, handled))) {
		report(ReleaseChange.Major, `${where} definition changed`);
	}
}

function projectionDefaults(executor: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> | undefined {
	return isJsonObject(executor.projection) && isJsonObject(executor.projection.defaults) ? executor.projection.defaults : undefined;
}

/** Lists of the Host / Storage contract data and the member that names an entry. An addition changes nothing for existing users (Host Storage Library 6.3). */
const capabilityLists: readonly (readonly [list: string, key: string])[] = [['capabilities', 'capability'], ['operations', 'operation']];

function compareCapabilityData(before: Readonly<Record<string, unknown>>, after: Readonly<Record<string, unknown>>, path: string, report: Report): void {
	for (const [list, key] of capabilityLists) {
		const previous = indexBy(before[list] ?? [], key, `${path} ${list}`);
		const next = indexBy(after[list] ?? [], key, `${path} ${list}`);
		for (const [name, value] of previous) {
			if (!jsonEquals(value, next.get(name))) {
				report(ReleaseChange.Major, `${key} ${name} ${next.has(name) ? 'changed' : 'removed'}`);
			}
		}
		for (const name of [...next.keys()].filter(name => !previous.has(name))) {
			report(ReleaseChange.Minor, `${key} ${name} added`);
		}
	}
	const lists = capabilityLists.map(([list]) => list);
	if (!jsonEquals(without(before, lists), without(after, lists))) {
		report(ReleaseChange.Major, `${path} shared contract data changed`);
	}
}

function compareContractData(before: unknown, after: unknown, path: string, report: Report): void {
	if (!isJsonObject(before) || !isJsonObject(after)) {
		fail(`${path} is not an object`);
	}
	if (hasOwn(before, 'capabilities') && hasOwn(after, 'capabilities')) {
		compareCapabilityData(before, after, path, report);
		return;
	}
	const previous = indexBy(before.executors, 'executor', `${path} executors`);
	const next = indexBy(after.executors, 'executor', `${path} executors`);
	for (const [executor, value] of previous) {
		const current = next.get(executor);
		if (current) {
			compareExecutor(value, current, `executor ${executor}`, report);
		} else {
			report(ReleaseChange.Major, `executor ${executor} removed`);
		}
	}
	for (const executor of next.keys()) {
		if (!previous.has(executor)) {
			report(ReleaseChange.Minor, `executor ${executor} added`);
		}
	}
	// `errors` is the prose list of Projection failures; the failures themselves are the vectors' `expect.error`.
	if (!jsonEquals(without(before, ['executors', 'errors']), without(after, ['executors', 'errors']))) {
		report(ReleaseChange.Major, `${path} shared contract data changed`);
	}
}

function compareVectors(before: unknown, after: unknown, path: string, report: Report): void {
	const casesOf = (value: unknown) => indexBy(isJsonObject(value) ? value.cases : undefined, 'name', `${path} cases`);
	const previous = casesOf(before);
	const next = casesOf(after);
	for (const [name, value] of previous) {
		const current = next.get(name);
		if (!current) {
			report(ReleaseChange.Major, `${path} case '${name}' removed`);
		} else if (!jsonEquals(without(value, caseDescriptiveKeys), without(current, caseDescriptiveKeys))) {
			// A case whose conditions changed no longer verifies what the published case did, like a changed expect.
			report(ReleaseChange.Major, `${path} case '${name}' changed`);
		}
	}
	for (const name of next.keys()) {
		if (!previous.has(name)) {
			report(ReleaseChange.Minor, `${path} case '${name}' added`);
		}
	}
	if (!jsonEquals(without(before as Readonly<Record<string, unknown>>, ['cases']), without(after as Readonly<Record<string, unknown>>, ['cases']))) {
		report(ReleaseChange.Major, `${path} vector group changed`);
	}
}

function compareContracts(previous: IReleaseArtifact, next: IReleaseArtifact, report: Report): void {
	const before = new Map(previous.files.map(file => [file.path, parseStrictJson(file.content)]));
	const after = new Map(next.files.map(file => [file.path, parseStrictJson(file.content)]));
	for (const [path, value] of before) {
		if (!after.has(path)) {
			report(ReleaseChange.Major, `${path} removed`);
		} else if (/^(?:[\w-]+-)?vectors\//.test(path)) {
			compareVectors(value, after.get(path), path, report);
		} else {
			compareContractData(value, after.get(path), path, report);
		}
	}
	for (const path of after.keys()) {
		if (!before.has(path)) {
			report(ReleaseChange.Minor, `${path} added`);
		}
	}
}

// #endregion

// #region Library

const symbolKey = (symbol: IReleaseSymbol) => `${symbol.executor} (${symbol.path}: ${symbol.symbol})`;

function compareLibraries(previous: IReleaseArtifact, next: IReleaseArtifact, report: Report): void {
	const before = previous.manifest;
	const after = next.manifest;
	if (before.language !== after.language || before.framework !== after.framework) {
		report(ReleaseChange.Major, 'language / framework changed');
	}
	compareSets(before.environments ?? [], after.environments ?? [], 'environment', report);
	compareSets((before.symbols ?? []).map(symbolKey), (after.symbols ?? []).map(symbolKey), 'symbol', report);

	const implementedBefore = parseLibraryVersion(before.implements?.version);
	const implementedAfter = parseLibraryVersion(after.implements?.version);
	if (implementedBefore && implementedAfter) {
		if (before.implements?.contract !== after.implements?.contract || implementedBefore[0] !== implementedAfter[0]) {
			report(ReleaseChange.Major, 'implemented Contract MAJOR changed');
		} else if (compareLibraryVersions(implementedAfter, implementedBefore) < 0) {
			report(ReleaseChange.Major, 'implemented Contract version lowered');
		} else if (implementedAfter[1] !== implementedBefore[1]) {
			report(ReleaseChange.Minor, 'implemented Contract MINOR raised');
		}
	}

	const rangesBefore = before.depends_on ?? {};
	const rangesAfter = after.depends_on ?? {};
	for (const [id, range] of Object.entries(rangesAfter)) {
		if (!hasOwn(rangesBefore, id)) {
			report(ReleaseChange.Minor, `dependency ${id} added`);
		} else if (parseLibraryRange(rangesBefore[id])?.[0] !== parseLibraryRange(range)?.[0]) {
			report(ReleaseChange.Major, `dependency ${id} MAJOR changed`);
		}
	}
}

function compareSets(before: readonly string[], after: readonly string[], what: string, report: Report): void {
	for (const value of before) {
		if (!after.includes(value)) {
			report(ReleaseChange.Major, `${what} ${value} removed`);
		}
	}
	for (const value of after) {
		if (!before.includes(value)) {
			report(ReleaseChange.Minor, `${what} ${value} added`);
		}
	}
}

// #endregion

/**
 * The bump check of a Release against the latest published Artifact of the same id: the version must rise by at least the
 * detected change, and a Release whose content is the published one is rejected (no empty Release).
 */
export function checkReleaseBump(previous: IReleaseArtifact, next: IReleaseArtifact): IReleaseBumpResult {
	const { manifest: before } = previous;
	const { manifest: after } = next;
	const from = parseLibraryVersion(before.version);
	const to = parseLibraryVersion(after.version);
	if (before.id !== after.id || before.kind !== after.kind || !from || !to) {
		fail(`${before.kind} ${before.id} ${before.version} and ${after.kind} ${after.id} ${after.version} are not versions of one Library`);
	}
	const higher = compareLibraryVersions(to, from) > 0;
	const actual = !higher ? ReleaseChange.None : to[0] !== from[0] ? ReleaseChange.Major : to[1] !== from[1] ? ReleaseChange.Minor : ReleaseChange.Patch;

	// The files are compared through their sha256 in the manifest.
	if (jsonEquals({ ...before, version: '' }, { ...after, version: '' })) {
		return { ok: false, required: ReleaseChange.None, actual, changes: [], reason: `${after.id} ${after.version} has the same content as ${before.version}` };
	}
	let required = ReleaseChange.Patch;
	const changes: string[] = [];
	const report: Report = (change, message) => {
		required = Math.max(required, change);
		changes.push(`${changeNames[change]}: ${message}`);
	};
	if (after.kind === CONTRACT_KIND) {
		compareContracts(previous, next, report);
	} else {
		compareLibraries(previous, next, report);
	}
	const base = { required, actual, changes };
	if (!higher) {
		return { ok: false, ...base, reason: `${after.id} ${after.version} is not higher than the published ${before.version}` };
	}
	if (actual < required) {
		return { ok: false, ...base, reason: `${after.id} ${before.version} -> ${after.version} is a ${changeNames[actual]} bump, but the changes require ${changeNames[required]}` };
	}
	return { ok: true, ...base };
}
