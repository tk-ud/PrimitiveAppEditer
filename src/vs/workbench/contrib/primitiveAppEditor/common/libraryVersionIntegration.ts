/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Library Version Integration of the Build (library.lock-build-integration)
 *  Specification SSOT: docs/primitive-app-editor/Library Release.md (7.1 Build in the Editor);
 *  boundary: App Editer.md (31. Library Version Integration), Library Release.md (2. Authority / Boundary, 6.2 Library Lock)
 *--------------------------------------------------------------------------------------------*/

import { Lazy } from '../../../../base/common/lazy.js';
import { IFunctionBindingEntry } from './functionBinding.js';
import { IFunctionRegistryEntry } from './functionRegistry.js';
import { buildBundledReleases, bundledLockArtifact, IBundledRelease, validateBundledReleases } from './libraryRelease/bundledRelease.js';
import { ILibraryLockEntry, ILibraryLockReject, LIBRARY_LOCK_DEFAULT_SOURCE, LIBRARY_LOCK_FILE, LibraryLockRejectKind, parseLibraryLock, resolveLibraryLock, serializeLibraryLock } from './libraryRelease/lock.js';
import { ILibraryReleaseDiagnostic, IReleaseLibraryEntry, libraryReleaseRegistry } from './libraryRelease/registry.js';
import { PrimitiveLibraryLanguage, resolvePrimitiveLibraryImplementation } from './primitiveLibrary/registry.js';
import { BuildTargetExecutionContexts } from './primitiveLibraryIntegration.js';
import { IRendererBuildTarget, usedCoreRendererExecutors } from './rendererLibraryIntegration.js';
import { IRendererBindingEntry, IRendererRegistryEntry } from './rendererRegistry.js';
import { sha256Hex } from './sha256.js';

/**
 * The Editor Build uses only the Library versions bundled with this Editor. A selected Library Lock is verified against them
 * (never written, never a reason to fetch or fall back), and the Application Output records what was integrated. Nothing here
 * reads the network or a file.
 */

/** Application Output path (output root) of the record of the integrated versions. */
export const LIBRARY_LOCK_OUTPUT_FILE = 'library.lock.json';

export class LibraryVersionIntegrationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'LibraryVersionIntegrationError';
	}
}

// #region Bundled versions

const bundledReleases = new Lazy(() => buildBundledReleases());
const bundledDiagnostics = new Lazy(() => validateBundledReleases());

/** Registry Validate / Ledger Validate of this Editor. The inputs are embedded constants, so it runs once. */
export function validateBundledLibraryVersions(diagnostics: readonly ILibraryReleaseDiagnostic[] = bundledDiagnostics.value): void {
	if (diagnostics.length > 0) {
		throw new LibraryVersionIntegrationError(`Library Release Registry / Ledger Validate: ${diagnostics.map(({ id, message }) => `${id}: ${message}`).join('; ')}`);
	}
}

// #endregion

// #region Integrated Library set

export interface ILibraryIntegrationInput {
	readonly bindings: readonly IFunctionBindingEntry[];
	readonly functions: readonly IFunctionRegistryEntry[];
	readonly renderers: readonly IRendererRegistryEntry[];
	readonly rendererBindings: readonly IRendererBindingEntry[];
	readonly contexts: BuildTargetExecutionContexts;
	/** Absent when the Build Target draws nothing. */
	readonly rendererTarget: IRendererBuildTarget | undefined;
}

export interface IIntegratedLibraries {
	/** Library ids, in Library Release Registry order, with their dependencies. */
	readonly libraries: readonly string[];
	/** The executors / renderers the Application uses, per Library. */
	readonly required: readonly { readonly library: string; readonly executor: string }[];
}

/**
 * The Libraries the Build integrates:
 *
 * ```text
 * Function Binding x Context  -> primitive-<language> + runtime-<language>
 * Renderer Binding            -> runtime-<language> of the Context that draws (31. Generated Function Runtime: empty Plan)
 * Build Target that draws     -> renderer-projection-typescript + renderer-<framework> (the generated Renderer Canvas always
 *                                carries their support sources, also without a Core Renderer)
 * each of them                -> its depends_on
 * ```
 *
 * It never throws: a Binding, Context or executor that does not resolve is rejected by the stage that owns it (Function
 * Executor Validate / Renderer Validate), which runs after this one. The generated PostgreSQL Persistence Host is not a
 * Library of the Library Release Registry, so it is not listed.
 */
export function resolveIntegratedLibraries(input: ILibraryIntegrationInput): IIntegratedLibraries {
	const registered = libraryReleaseRegistry.libraries;
	const used = new Set<string>();
	const required = new Map<string, { readonly library: string; readonly executor: string }>();
	const use = (library: IReleaseLibraryEntry | undefined, executor?: string) => {
		if (!library) {
			return;
		}
		if (!used.has(library.id)) {
			used.add(library.id);
			for (const dependency of Object.keys(library.depends_on)) {
				use(registered.find(candidate => candidate.id === dependency));
			}
		}
		if (executor !== undefined) {
			required.set(`${library.id} ${executor}`, Object.freeze({ library: library.id, executor }));
		}
	};
	const ofLanguage = (kind: string, language: string) => registered.find(library => library.kind === kind && library.language === language);

	const executors = new Map(input.functions.map(entry => [entry.uuid, entry.executor]));
	for (const binding of input.bindings) {
		const executor = executors.get(binding.function.uuid);
		for (const context of binding.execution.contexts ?? []) {
			const target = Object.hasOwn(input.contexts, context) ? input.contexts[context] : undefined;
			if (executor !== undefined && target && resolvePrimitiveLibraryImplementation(executor, target.language).ok) {
				use(ofLanguage('function', target.language), executor);
				use(ofLanguage('runtime', target.language));
			}
		}
	}

	const { rendererTarget } = input;
	if (rendererTarget) {
		const projection = ofLanguage('renderer', PrimitiveLibraryLanguage.TypeScript);
		const presentation = registered.find(library => library.kind === 'renderer' && library.framework === rendererTarget.framework);
		use(projection);
		use(presentation);
		for (const executor of usedCoreRendererExecutors(input.renderers, input.rendererBindings)) {
			use(projection, executor);
			use(presentation, executor);
		}
		const drawing = Object.values(input.contexts).find(context => context.environment === rendererTarget.environment);
		if (input.rendererBindings.length > 0 && drawing) {
			use(ofLanguage('runtime', drawing.language));
		}
	}

	return Object.freeze({
		libraries: Object.freeze(registered.map(library => library.id).filter(id => used.has(id))),
		required: Object.freeze([...required.values()]),
	});
}

// #endregion

// #region Library Lock

/**
 * Verifies the text of `config/library.lock.json`: Lock schema and resolution (6.2) with the Artifacts of the bundled Resource,
 * and every integrated Library is in the Lock. Throws {@link LibraryVersionIntegrationError} listing every reject.
 */
export function validateSelectedLibraryLock(text: string, integrated: IIntegratedLibraries, releases: ReadonlyMap<string, IBundledRelease> = bundledReleases.value): void {
	const parsed = parseLibraryLock(text);
	if (!parsed.ok) {
		throw lockRejected(parsed.rejects, releases);
	}
	const lock = parsed.value;
	const missing = integrated.libraries.filter(id => !lock.libraries.has(id))
		.map((id): ILibraryLockReject => ({ kind: LibraryLockRejectKind.MissingDependency, id, reason: 'the Build integrates this Library, which is not in the Lock' }));
	const resolved = resolveLibraryLock(lock, {
		artifactOf: (id, version) => bundledLockArtifact(releases, id, version),
		sha256: sha256Hex,
		required: integrated.required.filter(({ library }) => lock.libraries.has(library)),
	});
	const rejects = resolved.ok ? missing : [...missing, ...resolved.rejects];
	if (rejects.length > 0) {
		throw lockRejected(rejects, releases);
	}
}

function lockRejected(rejects: readonly ILibraryLockReject[], releases: ReadonlyMap<string, IBundledRelease>): LibraryVersionIntegrationError {
	return new LibraryVersionIntegrationError(`${LIBRARY_LOCK_FILE}: ${rejects.map(({ kind, id, version, reason }) => {
		const subject = [id, version].filter(part => part !== undefined).join(' ');
		// The same version with another digest is not the bundled one either (7.1).
		const bundled = kind === LibraryLockRejectKind.ArtifactSha256Mismatch && id !== undefined ? `; this Editor bundles ${id} ${releases.get(id)?.version}` : '';
		return `${kind}: ${subject ? `${subject}: ` : ''}${reason}${bundled}`;
	}).join(' | ')}`);
}

// #endregion

// #region Application Output

export interface IIntegratedLibraryVersions {
	readonly contracts: ReadonlyMap<string, ILibraryLockEntry>;
	readonly libraries: ReadonlyMap<string, ILibraryLockEntry>;
}

/** The bundled version / sha256 of the integrated Libraries and of the Contracts they implement. */
export function integratedLibraryVersions(integrated: IIntegratedLibraries, releases: ReadonlyMap<string, IBundledRelease> = bundledReleases.value): IIntegratedLibraryVersions {
	const entries = (ids: readonly string[]) => new Map(ids.map((id): [string, ILibraryLockEntry] => {
		const release = releases.get(id);
		if (!release) {
			throw new LibraryVersionIntegrationError(`'${id}' is not bundled with this Editor`);
		}
		return [id, Object.freeze({ version: release.version, sha256: release.sha256 })];
	}));
	const implemented = new Set(libraryReleaseRegistry.libraries.filter(library => integrated.libraries.includes(library.id)).map(library => library.implements.contract));
	return Object.freeze({
		contracts: entries(libraryReleaseRegistry.contracts.map(contract => contract.id).filter(id => implemented.has(id))),
		libraries: entries(integrated.libraries),
	});
}

/** The content of the Output's `library.lock.json` (a valid Library Lock, default source). Deterministic. */
export function serializeIntegratedLibraryLock(versions: IIntegratedLibraryVersions): string {
	return serializeLibraryLock({ schema: 1, source: LIBRARY_LOCK_DEFAULT_SOURCE, ...versions });
}

// #endregion
