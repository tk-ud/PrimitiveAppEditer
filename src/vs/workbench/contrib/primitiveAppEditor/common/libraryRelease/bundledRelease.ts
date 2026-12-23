/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Library Release, the versions bundled with this Editor (library.release-registry)
 *  Specification SSOT: docs/primitive-app-editor/Library Release.md (4. Validate, 5.3 identity with the bundled Library, 6.2 Lock resolution)
 *--------------------------------------------------------------------------------------------*/

import { hostLibraryResources } from '../hostLibrary/hostLibraryResources.js';
import { hostLibraryRegistry } from '../hostLibrary/registry.js';
import { primitiveLibraryResources } from '../primitiveLibrary/primitiveLibraryResources.js';
import { primitiveLibraryLanguageEnvironments, primitiveLibraryRegistry } from '../primitiveLibrary/registry.js';
import { rendererLibraryFrameworkEnvironments, rendererLibraryLanguageEnvironments, rendererLibraryRegistry } from '../rendererLibrary/registry.js';
import { rendererLibraryResources } from '../rendererLibrary/rendererLibraryResources.js';
import { runtimeLibraryResources } from '../runtimeLibrary/runtimeLibraryResources.js';
import { sha256Hex } from '../sha256.js';
import { storageLibraryRegistry } from '../storageLibrary/registry.js';
import { storageLibraryResources } from '../storageLibrary/storageLibraryResources.js';
import { IReleaseSymbol } from './artifact.js';
import { ICurrentRelease, parseReleaseLedger, validateReleaseLedger } from './ledger.js';
import { releaseContractSources, releaseLedgerSource } from './libraryReleaseResources.js';
import { LibraryLockArtifact, LibraryLockRejectKind } from './lock.js';
import { buildRegisteredArtifact, ILibraryReleaseContext, ILibraryReleaseDiagnostic, IReleaseLibraryIdentity, IReleaseSource, libraryReleaseRegistry, validateLibraryReleaseRegistry } from './registry.js';

/** Binds the Library Release modules to the embedded Resources: nothing here reads a loose file or the network. */

const unique = (values: readonly string[]) => [...new Set(values)];

/** The (language / framework) set of the existing Registries, under the ids of 3.1, and the ids of the Host / Storage Library Registries. */
export function releaseLibraryIdentities(): readonly IReleaseLibraryIdentity[] {
	const functionSymbols = (language: string): IReleaseSymbol[] => primitiveLibraryRegistry.flatMap(({ executor, implementations }) =>
		implementations.filter(implementation => implementation.language === language).map(({ path, symbol }) => ({ executor, path, symbol })));
	const projectionSymbols = (language: string): IReleaseSymbol[] => rendererLibraryRegistry.flatMap(({ executor, projections }) =>
		projections.filter(projection => projection.language === language).map(({ path, symbol }) => ({ executor, path, symbol })));
	// A presentation without a path (workbench-dom) is the Editor's own Canvas, not a Library source.
	const presentationSymbols = (framework: string): IReleaseSymbol[] => rendererLibraryRegistry.flatMap(({ executor, presentations }) =>
		presentations.flatMap(({ framework: candidate, path, symbol }) => candidate === framework && path !== undefined && symbol !== undefined ? [{ executor, path, symbol }] : []));

	const external = (dependencies: Readonly<Record<string, string>> = {}) => Object.keys(dependencies).length > 0 ? { external_dependencies: dependencies } : {};

	return [
		...unique(primitiveLibraryRegistry.flatMap(entry => entry.implementations.map(implementation => implementation.language)))
			.map(language => ({ id: `primitive-${language}`, kind: 'function', language, environments: primitiveLibraryLanguageEnvironments[language], symbols: functionSymbols(language) })),
		// The Runtime Library has no executor Registry: its languages are the Library languages its Resource supplies.
		...unique(runtimeLibraryResources.map(resource => resource.language)).filter(language => Object.hasOwn(primitiveLibraryLanguageEnvironments, language))
			.map(language => ({ id: `runtime-${language}`, kind: 'runtime', language, environments: primitiveLibraryLanguageEnvironments[language], symbols: [] })),
		...unique(rendererLibraryRegistry.flatMap(entry => entry.projections.map(projection => projection.language)))
			.map(language => ({ id: `renderer-projection-${language}`, kind: 'renderer', language, environments: rendererLibraryLanguageEnvironments[language], symbols: projectionSymbols(language) })),
		...unique(rendererLibraryRegistry.flatMap(entry => entry.presentations.map(presentation => presentation.framework))).filter(framework => presentationSymbols(framework).length > 0)
			.map(framework => ({ id: `renderer-${framework}`, kind: 'renderer', framework, environments: rendererLibraryFrameworkEnvironments[framework], symbols: presentationSymbols(framework) })),
		// A Host / Storage has capabilities, not executors.
		...storageLibraryRegistry.map(({ id, language, depends_on, external_dependencies }) =>
			({ id, kind: 'storage', language, symbols: [], depends_on, ...external(external_dependencies) })),
		...hostLibraryRegistry.map(({ id, language, environment, depends_on, external_dependencies }) =>
			({ id, kind: 'host', language, environments: [environment], symbols: [], depends_on, ...external(external_dependencies) })),
	];
}

/** The Library Release Registry inputs, taken from the embedded Resources and the existing Registries. */
export function bundledReleaseContext(): ILibraryReleaseContext {
	const under = (directory: string, resources: readonly { readonly path: string; readonly content: string }[]): IReleaseSource[] =>
		resources.map(({ path, content }) => ({ path: `${directory}/${path}`, content }));
	return {
		identities: releaseLibraryIdentities(),
		librarySources: [
			...under('primitiveLibrary', primitiveLibraryResources),
			...under('runtimeLibrary', runtimeLibraryResources),
			...under('rendererLibrary', rendererLibraryResources),
			...under('hostLibrary', hostLibraryResources),
			...under('storageLibrary', storageLibraryResources),
		],
		contractSources: releaseContractSources,
	};
}

export interface IBundledRelease extends ICurrentRelease {
	readonly bytes: Uint8Array;
}

/** The Artifact of every registered Contract / Library at its current version, by id. */
export function buildBundledReleases(): ReadonlyMap<string, IBundledRelease> {
	const context = bundledReleaseContext();
	return new Map([...libraryReleaseRegistry.contracts, ...libraryReleaseRegistry.libraries].map(({ id, version }) => {
		const bytes = buildRegisteredArtifact(libraryReleaseRegistry, id, context, sha256Hex);
		return [id, { id, version, sha256: sha256Hex(bytes), bytes }];
	}));
}

/** Registry Validate and, when the Registry is valid, Ledger Validate of this Editor. */
export function validateBundledReleases(): readonly ILibraryReleaseDiagnostic[] {
	const diagnostics = validateLibraryReleaseRegistry(libraryReleaseRegistry, bundledReleaseContext());
	return diagnostics.length > 0 ? diagnostics : validateReleaseLedger(parseReleaseLedger(releaseLedgerSource), [...buildBundledReleases().values()]);
}

/** The Lock resolution source of the Editor: only the bundled version of an id exists. */
export function bundledLockArtifact(releases: ReadonlyMap<string, IBundledRelease>, id: string, version: string): LibraryLockArtifact {
	const release = releases.get(id);
	if (!release) {
		return { ok: false, kind: LibraryLockRejectKind.ArtifactMissing, reason: 'this Editor has no Library or Contract of this id' };
	}
	if (release.version !== version) {
		return { ok: false, kind: LibraryLockRejectKind.VersionNotBundled, reason: `this Editor bundles ${id} ${release.version}; the version of the Lock is used by a Build outside the Editor` };
	}
	return { ok: true, bytes: release.bytes };
}
