/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Application Dependency Declaration (build.application-dependency-declaration)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Application Dependency Declaration)
 *--------------------------------------------------------------------------------------------*/

import { visit } from '../../../../base/common/json.js';

/**
 * The external packages the Application code uses (C# API: NuGet / Next.js UI: npm) are declared by the Application
 * in the Working Directory and only read, validated and integrated by the Build:
 *
 * ```text
 * config/application.dependencies.json   (the only path; only when selected by include.config)
 *   { "nuget": { "<id>": "<version>" }, "npm": { "dependencies": { ... }, "devDependencies": { ... } } }
 *        |
 *        v  Build Configuration Validate (schema / exact version / name syntax / duplicates / generated names)
 *        |
 *        v
 * generated C# API project file  PackageReference Version="[x]"   (after the generated dependencies)
 * generated Next.js package.json dependencies / devDependencies "x" (after the generated dependencies)
 * ```
 *
 * Authority: the declaration file is the Application's; the Build never writes it and stores nothing in the Registry /
 * project.sqlite / Build Configuration. The generated dependency set (and its version notation) is the Build target's
 * ({@link WEB_PROGRAM_GENERATED_DEPENDENCIES}) and is not subject to the declaration rules. No registry is queried:
 * whether a declared package exists is found by restore / install, outside the Build.
 */

/** Working Directory relative path of the declaration: no other path is a declaration. */
export const APPLICATION_DEPENDENCIES_FILE = 'config/application.dependencies.json';

export const enum DependencyEcosystem {
	NuGet = 'nuget',
	Npm = 'npm',
}

export const enum NpmDependencySection {
	Dependencies = 'dependencies',
	DevDependencies = 'devDependencies',
}

export const enum DependencyOrigin {
	Generated = 'generated',
	Declared = 'declared',
}

/** One `name -> version` entry, in output order. */
export interface IDependencyEntry {
	readonly name: string;
	readonly version: string;
}

/** A dependency set: NuGet PackageReferences of the C# API and the npm sections of the Next.js UI package.json. */
export interface IDependencySet {
	readonly nuget: readonly IDependencyEntry[];
	readonly npm: {
		readonly dependencies: readonly IDependencyEntry[];
		readonly devDependencies: readonly IDependencyEntry[];
	};
}

/**
 * The generated dependency set of `PostgreSQL Web Application Output`: what the generated code itself uses, with the
 * Build target's version notation. Defined once here and rendered by the generated project file / package.json.
 */
export const WEB_PROGRAM_GENERATED_DEPENDENCIES: IDependencySet = Object.freeze({
	nuget: Object.freeze([{ name: 'Npgsql', version: '8.0.3' }]),
	npm: Object.freeze({
		dependencies: Object.freeze([{ name: 'next', version: '14.2.5' }, { name: 'react', version: '18.3.1' }, { name: 'react-dom', version: '18.3.1' }]),
		devDependencies: Object.freeze([{ name: '@types/node', version: '20.14.10' }, { name: '@types/react', version: '18.3.3' }, { name: 'typescript', version: '5.5.3' }]),
	}),
});

export const EMPTY_DEPENDENCY_SET: IDependencySet = Object.freeze({
	nuget: Object.freeze([]),
	npm: Object.freeze({ dependencies: Object.freeze([]), devDependencies: Object.freeze([]) }),
});

/** A rejected declaration: the message names the file path, the key and the reason. */
export class ApplicationDependencyDeclarationError extends Error {
	constructor(readonly key: string | undefined, readonly reason: string) {
		super(`${APPLICATION_DEPENDENCIES_FILE}${key === undefined ? '' : `: key '${key}'`}: ${reason}`);
		this.name = 'ApplicationDependencyDeclarationError';
	}
}

function reject(key: string | undefined, reason: string): never {
	throw new ApplicationDependencyDeclarationError(key, reason);
}

// #region Rules

/** NuGet package id: letters, digits and `_`, with single `.` / `-` between them; at most 100 characters. */
const NUGET_ID = /^[A-Za-z0-9_]+(?:[.-][A-Za-z0-9_]+)*$/;
const NUGET_ID_MAX = 100;
/** npm package name: lowercase, optionally `@scope/name`, no leading `.` / `_`; at most 214 characters. */
const NPM_NAME = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/;
const NPM_NAME_MAX = 214;

const PRERELEASE = '[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*';
/** NuGet exact version: `MAJOR.MINOR.PATCH[.REVISION][-prerelease]`. */
const NUGET_VERSION = new RegExp(`^\\d+\\.\\d+\\.\\d+(?:\\.\\d+)?(?:-${PRERELEASE})?$`);
/** npm exact version: `MAJOR.MINOR.PATCH[-prerelease][+build]`. */
const NPM_VERSION = new RegExp(`^(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)(?:-${PRERELEASE})?(?:\\+${PRERELEASE})?$`);

export function isNuGetPackageId(name: string): boolean {
	return name.length <= NUGET_ID_MAX && NUGET_ID.test(name);
}

export function isNpmPackageName(name: string): boolean {
	return name.length <= NPM_NAME_MAX && NPM_NAME.test(name);
}

/** Why `version` is not an exact version, for the diagnostic. */
function versionReason(ecosystem: DependencyEcosystem, version: string): string {
	const format = ecosystem === DependencyEcosystem.NuGet ? 'MAJOR.MINOR.PATCH[.REVISION][-prerelease]' : 'MAJOR.MINOR.PATCH[-prerelease][+build]';
	let kind: string;
	if (version.length === 0) {
		kind = 'an empty version';
	} else if (/^(?:[a-z][a-z0-9+.-]*:|\.{0,2}\/|~\/|[^\s@/]+\/[^\s@/]+$)/i.test(version)) {
		kind = 'a URL / git / file / workspace reference';
	} else if (/[[\]()]/.test(version)) {
		kind = 'a NuGet interval notation';
	} else if (/[\^~*<>=|\s]|(?:^|\.)[xX](?:\.|$)/.test(version)) {
		kind = 'a version range';
	} else if (/^[A-Za-z][A-Za-z0-9._-]*$/.test(version)) {
		kind = 'a tag';
	} else {
		kind = 'not an exact version';
	}
	return `version '${version}' is ${kind}; only an exact version (${format}) is accepted`;
}

// #endregion

// #region Parse / Validate

/** Duplicate JSON keys, which `JSON.parse` silently collapses. Reports the first one with its key path. */
function rejectDuplicateKeys(text: string): void {
	const frames: { readonly keys: Set<string>; readonly path: string }[] = [];
	let property: string | undefined;
	const childPath = () => {
		const parent = frames[frames.length - 1];
		return parent === undefined ? '' : property === undefined ? parent.path : parent.path === '' ? property : `${parent.path}.${property}`;
	};
	visit(text, {
		onObjectBegin: () => { frames.push({ keys: new Set(), path: childPath() }); property = undefined; },
		onObjectEnd: () => { frames.pop(); property = undefined; },
		onArrayBegin: () => { frames.push({ keys: new Set(), path: childPath() }); property = undefined; },
		onArrayEnd: () => { frames.pop(); property = undefined; },
		onObjectProperty: name => {
			const frame = frames[frames.length - 1];
			const key = frame.path === '' ? name : `${frame.path}.${name}`;
			if (frame.keys.has(name)) {
				reject(key, 'duplicate JSON key');
			}
			frame.keys.add(name);
			property = name;
		},
		onLiteralValue: () => { property = undefined; },
	}, { disallowComments: true, allowTrailingComma: false, allowEmptyContent: false });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireObject(value: unknown, key: string | undefined): Record<string, unknown> {
	if (!isPlainObject(value)) {
		reject(key, 'must be a JSON object');
	}
	return value;
}

function rejectUnknownKeys(object: Record<string, unknown>, allowed: readonly string[], parent: string | undefined): void {
	for (const key of Object.keys(object)) {
		if (!allowed.includes(key)) {
			reject(parent === undefined ? key : `${parent}.${key}`, `unknown key (allowed: ${allowed.join(', ')})`);
		}
	}
}

function caseInsensitiveOrdinal(a: string, b: string): number {
	const x = a.toUpperCase();
	const y = b.toUpperCase();
	return x < y ? -1 : x > y ? 1 : a < b ? -1 : a > b ? 1 : 0;
}

function ordinal(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

function readEntries(value: unknown, key: string, ecosystem: DependencyEcosystem): IDependencyEntry[] {
	const object = requireObject(value, key);
	const entries: IDependencyEntry[] = [];
	for (const [name, version] of Object.entries(object)) {
		const entryKey = `${key}.${name}`;
		if (name.length === 0) {
			reject(entryKey, 'empty package name');
		}
		if (typeof version !== 'string') {
			reject(entryKey, 'version must be a JSON string');
		}
		if (ecosystem === DependencyEcosystem.NuGet ? !isNuGetPackageId(name) : !isNpmPackageName(name)) {
			reject(entryKey, ecosystem === DependencyEcosystem.NuGet
				? `'${name}' is not a NuGet package id (letters, digits, '_' with single '.' / '-' between them, at most ${NUGET_ID_MAX} characters)`
				: `'${name}' is not an npm package name (lowercase, optional @scope/, no leading '.' / '_', at most ${NPM_NAME_MAX} characters)`);
		}
		if (!(ecosystem === DependencyEcosystem.NuGet ? NUGET_VERSION : NPM_VERSION).test(version)) {
			reject(entryKey, versionReason(ecosystem, version));
		}
		entries.push(Object.freeze({ name, version }));
	}
	return entries;
}

/**
 * Parses and validates the declaration text against the Build target's generated dependency set. Returns the declared
 * set in output order (NuGet: case-insensitive ordinal id order, npm: ordinal name order). Throws
 * {@link ApplicationDependencyDeclarationError} (file path / key / reason) on the first violation. Pure: no I/O.
 */
export function parseApplicationDependencyDeclaration(text: string, generated: IDependencySet): IDependencySet {
	let root: unknown;
	try {
		root = JSON.parse(text);
	} catch (error) {
		reject(undefined, `invalid JSON (${error instanceof Error ? error.message : String(error)})`);
	}
	rejectDuplicateKeys(text);
	const object = requireObject(root, undefined);
	rejectUnknownKeys(object, [DependencyEcosystem.NuGet, DependencyEcosystem.Npm], undefined);

	const nuget = object.nuget === undefined ? [] : readEntries(object.nuget, DependencyEcosystem.NuGet, DependencyEcosystem.NuGet);
	let dependencies: IDependencyEntry[] = [];
	let devDependencies: IDependencyEntry[] = [];
	if (object.npm !== undefined) {
		const npm = requireObject(object.npm, DependencyEcosystem.Npm);
		rejectUnknownKeys(npm, [NpmDependencySection.Dependencies, NpmDependencySection.DevDependencies], DependencyEcosystem.Npm);
		dependencies = npm.dependencies === undefined ? [] : readEntries(npm.dependencies, `npm.${NpmDependencySection.Dependencies}`, DependencyEcosystem.Npm);
		devDependencies = npm.devDependencies === undefined ? [] : readEntries(npm.devDependencies, `npm.${NpmDependencySection.DevDependencies}`, DependencyEcosystem.Npm);
	}

	// NuGet ids compare case-insensitively: a case-only variant is a duplicate even though it is a distinct JSON key.
	const nugetIds = new Map<string, string>();
	for (const entry of nuget) {
		const folded = entry.name.toUpperCase();
		const previous = nugetIds.get(folded);
		if (previous !== undefined) {
			reject(`nuget.${entry.name}`, `duplicate NuGet package id: '${entry.name}' and '${previous}' differ only by case`);
		}
		nugetIds.set(folded, entry.name);
	}
	const generatedNuGet = new Set(generated.nuget.map(entry => entry.name.toUpperCase()));
	for (const entry of nuget) {
		if (generatedNuGet.has(entry.name.toUpperCase())) {
			reject(`nuget.${entry.name}`, `'${entry.name}' is a generated dependency; remove it from the declaration`);
		}
	}
	const generatedNpm = new Set([...generated.npm.dependencies, ...generated.npm.devDependencies].map(entry => entry.name));
	for (const [section, entries] of [[NpmDependencySection.Dependencies, dependencies], [NpmDependencySection.DevDependencies, devDependencies]] as const) {
		for (const entry of entries) {
			if (generatedNpm.has(entry.name)) {
				reject(`npm.${section}.${entry.name}`, `'${entry.name}' is a generated dependency; remove it from the declaration`);
			}
		}
	}
	const runtime = new Set(dependencies.map(entry => entry.name));
	for (const entry of devDependencies) {
		if (runtime.has(entry.name)) {
			reject(`npm.${NpmDependencySection.DevDependencies}.${entry.name}`, `'${entry.name}' is declared in both npm.dependencies and npm.devDependencies`);
		}
	}

	return Object.freeze({
		nuget: Object.freeze(nuget.sort((a, b) => caseInsensitiveOrdinal(a.name, b.name))),
		npm: Object.freeze({
			dependencies: Object.freeze(dependencies.sort((a, b) => ordinal(a.name, b.name))),
			devDependencies: Object.freeze(devDependencies.sort((a, b) => ordinal(a.name, b.name))),
		}),
	});
}

// #endregion

// #region Integration / Listing

/** The integrated dependencies of a Build: the generated set and the declared set (empty when not selected). */
export interface IApplicationDependencies {
	readonly generated: IDependencySet;
	readonly declared: IDependencySet;
	/** The declaration is a Working Directory file but not selected by `include.config`: not integrated. */
	readonly declarationNotSelected: boolean;
}

export interface IDependencyListing {
	readonly ecosystem: DependencyEcosystem;
	/** npm: `dependencies` / `devDependencies`; NuGet has no section. */
	readonly section: NpmDependencySection | undefined;
	readonly name: string;
	readonly version: string;
	readonly origin: DependencyOrigin;
}

/** The integrated dependency list in output order: per ecosystem / section, generated first, then declared. */
export function listApplicationDependencies(dependencies: IApplicationDependencies): readonly IDependencyListing[] {
	const listing: IDependencyListing[] = [];
	const add = (ecosystem: DependencyEcosystem, section: NpmDependencySection | undefined, pick: (set: IDependencySet) => readonly IDependencyEntry[]) => {
		for (const [origin, set] of [[DependencyOrigin.Generated, dependencies.generated], [DependencyOrigin.Declared, dependencies.declared]] as const) {
			for (const entry of pick(set)) {
				listing.push(Object.freeze({ ecosystem, section, name: entry.name, version: entry.version, origin }));
			}
		}
	};
	add(DependencyEcosystem.NuGet, undefined, set => set.nuget);
	add(DependencyEcosystem.Npm, NpmDependencySection.Dependencies, set => set.npm.dependencies);
	add(DependencyEcosystem.Npm, NpmDependencySection.DevDependencies, set => set.npm.devDependencies);
	return Object.freeze(listing);
}

function escapeXmlAttribute(value: string): string {
	return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * PackageReference lines: generated ones with the Build target's notation, declared ones projected to the exact
 * interval `[version]` (NuGet `Version="x"` is a minimum). The declared version string is kept verbatim inside `[ ]`.
 */
export function projectNuGetPackageReferences(dependencies: IApplicationDependencies, indent: string): string {
	return [
		...dependencies.generated.nuget.map(entry => `${indent}<PackageReference Include="${escapeXmlAttribute(entry.name)}" Version="${escapeXmlAttribute(entry.version)}" />`),
		...dependencies.declared.nuget.map(entry => `${indent}<PackageReference Include="${escapeXmlAttribute(entry.name)}" Version="[${escapeXmlAttribute(entry.version)}]" />`),
	].join('\n');
}

/**
 * package.json section as JSON text at `depth` (tab indentation, as `JSON.stringify(_, null, '\t')`): generated entries,
 * then declared entries verbatim (a plain npm version is exact). Serialized from the ordered entries, not through a
 * JS object, so an integer-like package name cannot be reordered.
 */
export function projectNpmSection(dependencies: IApplicationDependencies, section: NpmDependencySection, depth: number): string {
	const entries = [...dependencies.generated.npm[section], ...dependencies.declared.npm[section]];
	if (entries.length === 0) {
		return '{}';
	}
	const indent = '\t'.repeat(depth + 1);
	return `{\n${entries.map(entry => `${indent}${JSON.stringify(entry.name)}: ${JSON.stringify(entry.version)}`).join(',\n')}\n${'\t'.repeat(depth)}}`;
}

// #endregion
