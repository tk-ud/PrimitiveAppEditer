/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Renderer Library Registry (renderer.library-contract, renderer.library-react)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (27. Renderer Library, 27. Renderer Library Registry)
 *  Boundary: App Editer.md (27. Primitive Renderer Catalog, 28. renderer_registry)
 *--------------------------------------------------------------------------------------------*/

import { IRendererContract } from './contract.js';
import * as gaugeModule from './projection/typescript/gauge.js';
import * as spriteModule from './projection/typescript/sprite.js';
import * as textModule from './projection/typescript/text.js';
import { ICoreRendererProjection } from './projection/typescript/support.js';

/**
 * Renderer Library Registry = which implementation draws a Core executor (executor x language x framework -> implementation).
 * Authority: Primitive App Editor Core (this file, Editor code). It is never stored in project.sqlite / Working Directory /
 * Build Configuration and never registered or changed from an Application or the Editor GUI.
 *
 *   renderer_registry (28)           = what to draw: logical executor + inputs (Application Authoring Data)
 *   renderer_binding (28)            = what feeds it: Runtime Address / Asset
 *   Build Target / Execution Context = where it draws: environment (editor | browser) and drawing framework
 *   Renderer Library Registry        = which implementation is used
 */

export const enum RendererLibraryLanguage {
	TypeScript = 'typescript',
}

export const enum RendererLibraryFramework {
	/** Editor Debug Viewer Application Canvas (browser layer; outside the Library Resource, reference only). */
	WorkbenchDom = 'workbench-dom',
	/** Generated Next.js UI. */
	React = 'react',
}

/** The environments each Projection language may declare. */
export const rendererLibraryLanguageEnvironments: Readonly<Record<string, readonly string[]>> = Object.freeze({
	[RendererLibraryLanguage.TypeScript]: Object.freeze(['editor', 'browser']),
});

/** The environments each Presentation framework may declare. */
export const rendererLibraryFrameworkEnvironments: Readonly<Record<string, readonly string[]>> = Object.freeze({
	[RendererLibraryFramework.WorkbenchDom]: Object.freeze(['editor']),
	[RendererLibraryFramework.React]: Object.freeze(['browser']),
});

/**
 * The Presentation frameworks every executor must have: workbench-dom (the existing Debug Viewer Application Canvas) and
 * react (presentation/react/, the generated Next.js UI).
 */
export const rendererLibraryRequiredFrameworks: readonly string[] = Object.freeze([RendererLibraryFramework.WorkbenchDom, RendererLibraryFramework.React]);

/** A Projection implementation: source `path` (relative to rendererLibrary/) and its exported `symbol`. */
export interface IRendererLibraryProjection {
	readonly language: string;
	readonly path: string;
	readonly symbol: string;
	readonly environments: readonly string[];
}

/** A Presentation implementation. workbench-dom has no `path` / `symbol` (it is the Debug Viewer, outside the Resource). */
export interface IRendererLibraryPresentation {
	readonly framework: string;
	readonly path?: string;
	readonly symbol?: string;
	readonly environments: readonly string[];
}

export interface IRendererLibraryRegistryEntry {
	/** renderer_registry.executor (Core Renderer Identity). */
	readonly executor: string;
	readonly projections: readonly IRendererLibraryProjection[];
	readonly presentations: readonly IRendererLibraryPresentation[];
}

function libraryEntry(executor: string, file: string): IRendererLibraryRegistryEntry {
	// presentation/react/<file>.tsx is outside the Code OSS build (*.ts only): the Editor references it by path / symbol and
	// the react runner (tools/primitive-app-editor/renderer-library-conformance/react) loads it.
	return Object.freeze({
		executor,
		projections: Object.freeze([
			Object.freeze({ language: RendererLibraryLanguage.TypeScript, path: `projection/typescript/${file}.ts`, symbol: `${file}Renderer`, environments: Object.freeze(['editor', 'browser']) }),
		]),
		presentations: Object.freeze([
			Object.freeze({ framework: RendererLibraryFramework.WorkbenchDom, environments: Object.freeze(['editor']) }),
			Object.freeze({ framework: RendererLibraryFramework.React, path: `presentation/react/${file}.tsx`, symbol: `${executor}Renderer`, environments: Object.freeze(['browser']) }),
		]),
	});
}

/** The Registry of the Core executors (Primitive Renderer Catalog: Gauge / Sprite / Text). */
export const rendererLibraryRegistry: readonly IRendererLibraryRegistryEntry[] = Object.freeze([
	libraryEntry('Gauge', 'gauge'),
	libraryEntry('Sprite', 'sprite'),
	libraryEntry('Text', 'text'),
]);

// #region TypeScript Projection modules

/** A TypeScript Projection module of the Library: its exports (Registry `symbol`). */
export interface IRendererProjectionModule {
	readonly exports: Readonly<Record<string, unknown>>;
}

/** The TypeScript Projection modules keyed by Registry path. */
export const rendererLibraryTypescriptModules: ReadonlyMap<string, IRendererProjectionModule> = new Map<string, IRendererProjectionModule>([
	['projection/typescript/gauge.ts', Object.freeze({ exports: gaugeModule })],
	['projection/typescript/sprite.ts', Object.freeze({ exports: spriteModule })],
	['projection/typescript/text.ts', Object.freeze({ exports: textModule })],
]);

function isCoreRendererProjection(value: unknown): value is ICoreRendererProjection<unknown> {
	return typeof value === 'object' && value !== null
		&& typeof (value as { executor?: unknown }).executor === 'string'
		&& typeof (value as { project?: unknown }).project === 'function';
}

// #endregion

// #region Resolve

export const enum RendererLibraryResolveFailure {
	/** Not a Core Renderer (an Application Renderer executor, or unknown). */
	UnknownExecutor = 'unknown executor',
	MissingImplementation = 'missing implementation',
}

export type RendererLibraryResolveResult<T> =
	| { readonly ok: true; readonly implementation: T }
	| { readonly ok: false; readonly reason: RendererLibraryResolveFailure };

function entryOf(executor: string, registry: readonly IRendererLibraryRegistryEntry[]): IRendererLibraryRegistryEntry | undefined {
	return registry.find(candidate => candidate.executor === executor);
}

/** Projection Resolve (executor, environment): the typescript implementation declaring `environment`. No fallback. */
export function resolveRendererProjection(executor: string, environment: string, registry: readonly IRendererLibraryRegistryEntry[] = rendererLibraryRegistry): RendererLibraryResolveResult<IRendererLibraryProjection> {
	const entry = entryOf(executor, registry);
	if (!entry) {
		return { ok: false, reason: RendererLibraryResolveFailure.UnknownExecutor };
	}
	const implementation = entry.projections.find(candidate => candidate.language === RendererLibraryLanguage.TypeScript && candidate.environments.includes(environment));
	return implementation ? { ok: true, implementation } : { ok: false, reason: RendererLibraryResolveFailure.MissingImplementation };
}

/**
 * Presentation Resolve (executor, environment, framework): the implementation of `framework` declaring `environment`. The
 * framework comes from the Build Target, never from the language; no fallback to another framework or a JSON display.
 */
export function resolveRendererPresentation(executor: string, environment: string, framework: string, registry: readonly IRendererLibraryRegistryEntry[] = rendererLibraryRegistry): RendererLibraryResolveResult<IRendererLibraryPresentation> {
	const entry = entryOf(executor, registry);
	if (!entry) {
		return { ok: false, reason: RendererLibraryResolveFailure.UnknownExecutor };
	}
	const implementation = entry.presentations.find(candidate => candidate.framework === framework && candidate.environments.includes(environment));
	return implementation ? { ok: true, implementation } : { ok: false, reason: RendererLibraryResolveFailure.MissingImplementation };
}

/** The TypeScript Projection implementation of a Core executor for `environment` (resolved through the Registry). */
export function resolveRendererProjectionImplementation(executor: string, environment: string): ICoreRendererProjection<unknown> | undefined {
	const resolved = resolveRendererProjection(executor, environment);
	if (!resolved.ok) {
		return undefined;
	}
	const exported = rendererLibraryTypescriptModules.get(resolved.implementation.path)?.exports[resolved.implementation.symbol];
	return isCoreRendererProjection(exported) ? exported : undefined;
}

// #endregion

// #region Registry Validate

/** A source of the Library Resource (path existence). */
export interface IRendererLibrarySourceRef {
	readonly path: string;
}

/** A Renderer definition as the Editor Catalog declares it (rendererPrimitive.ts). */
export interface IRendererDefinitionRef {
	readonly executor: string;
	readonly name: string;
	readonly inputs: readonly { readonly name: string; readonly kind: string }[];
}

export interface IRendererLibraryValidateContext {
	/** Library Resource sources (path existence). */
	readonly resources: readonly IRendererLibrarySourceRef[];
	/** The executors of the Primitive Renderer Catalog. */
	readonly catalogExecutors: readonly string[];
	/** contract.ts. */
	readonly contracts: readonly IRendererContract[];
	/** rendererPrimitive.ts definitions (executor / name / inputs). */
	readonly definitions: readonly IRendererDefinitionRef[];
	/** TypeScript Projection modules keyed by Registry path. */
	readonly typescriptModules: ReadonlyMap<string, IRendererProjectionModule>;
	/** Presentation frameworks every executor must have (default {@link rendererLibraryRequiredFrameworks}). */
	readonly requiredFrameworks?: readonly string[];
}

export interface IRendererLibraryRegistryDiagnostic {
	readonly executor: string;
	readonly message: string;
}

function own<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
	return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

function inputsText(inputs: readonly { readonly name: string; readonly kind: string }[]): string {
	return JSON.stringify(inputs.map(input => [input.name, input.kind]));
}

/**
 * Registry Validate (27. Renderer Library Registry): uniqueness of executor / (executor, language) / (executor, framework) /
 * path, language / framework / environment values, path existence in the Library Resource, executor set = the Primitive
 * Renderer Catalog, a typescript Projection whose module exports the symbol, the required Presentation frameworks, and
 * contract.ts = the rendererPrimitive.ts definitions (executor / name / inputs). A violation rejects the Build.
 */
export function validateRendererLibraryRegistry(registry: readonly IRendererLibraryRegistryEntry[], context: IRendererLibraryValidateContext): readonly IRendererLibraryRegistryDiagnostic[] {
	const diagnostics: IRendererLibraryRegistryDiagnostic[] = [];
	const report = (executor: string, message: string) => diagnostics.push(Object.freeze({ executor, message }));
	const executors = new Set<string>();
	const paths = new Set<string>();
	const resourcePaths = new Set(context.resources.map(resource => resource.path));
	const contracts = new Map(context.contracts.map(contract => [contract.executor, contract]));
	const definitions = new Map(context.definitions.map(definition => [definition.executor, definition]));
	const requiredFrameworks = context.requiredFrameworks ?? rendererLibraryRequiredFrameworks;

	const checkPath = (executor: string, path: string, directory: string) => {
		if (paths.has(path)) {
			report(executor, `path '${path}' is not unique in the Registry`);
		}
		paths.add(path);
		if (!path.startsWith(directory)) {
			report(executor, `path '${path}' is outside the ${directory} directory`);
		}
		if (!resourcePaths.has(path)) {
			report(executor, `path '${path}' does not exist in the Library Resource`);
		}
	};
	const checkEnvironments = (executor: string, what: string, environments: readonly string[], allowed: readonly string[] | undefined) => {
		if (environments.length === 0) {
			report(executor, `${what} declares no environment`);
		}
		for (const environment of environments) {
			if (allowed && !allowed.includes(environment)) {
				report(executor, `environment '${environment}' is not allowed for ${what} (${allowed.join(' | ')})`);
			}
		}
	};

	for (const entry of registry) {
		if (executors.has(entry.executor)) {
			report(entry.executor, 'executor is not unique in the Registry');
		}
		executors.add(entry.executor);

		const languages = new Set<string>();
		for (const projection of entry.projections) {
			const allowed = own(rendererLibraryLanguageEnvironments, projection.language);
			if (!allowed) {
				report(entry.executor, `language '${projection.language}' is not one of typescript`);
			}
			if (languages.has(projection.language)) {
				report(entry.executor, `(executor, language) is not unique: ${projection.language}`);
			}
			languages.add(projection.language);
			checkPath(entry.executor, projection.path, `projection/${projection.language}/`);
			if (projection.symbol.trim() === '') {
				report(entry.executor, 'projection symbol must not be empty');
			}
			checkEnvironments(entry.executor, `${projection.language} projection`, projection.environments, allowed);
		}

		const frameworks = new Set<string>();
		for (const presentation of entry.presentations) {
			const allowed = own(rendererLibraryFrameworkEnvironments, presentation.framework);
			if (!allowed) {
				report(entry.executor, `framework '${presentation.framework}' is not one of workbench-dom | react`);
			}
			if (frameworks.has(presentation.framework)) {
				report(entry.executor, `(executor, framework) is not unique: ${presentation.framework}`);
			}
			frameworks.add(presentation.framework);
			if (presentation.framework === RendererLibraryFramework.WorkbenchDom) {
				if (presentation.path !== undefined || presentation.symbol !== undefined) {
					report(entry.executor, 'the workbench-dom presentation is the Debug Viewer Application Canvas and has no Library path / symbol');
				}
			} else if (presentation.path === undefined || presentation.symbol === undefined || presentation.symbol.trim() === '') {
				report(entry.executor, `${presentation.framework} presentation has no path / symbol`);
			} else {
				checkPath(entry.executor, presentation.path, `presentation/${presentation.framework}/`);
			}
			checkEnvironments(entry.executor, `${presentation.framework} presentation`, presentation.environments, allowed);
		}
		for (const framework of requiredFrameworks) {
			if (!frameworks.has(framework)) {
				report(entry.executor, `executor has no ${framework} presentation`);
			}
		}

		const typescript = entry.projections.find(projection => projection.language === RendererLibraryLanguage.TypeScript);
		if (!typescript) {
			report(entry.executor, 'executor has no typescript projection');
		} else {
			const module = context.typescriptModules.get(typescript.path);
			const exported = module && Object.prototype.hasOwnProperty.call(module.exports, typescript.symbol) ? module.exports[typescript.symbol] : undefined;
			if (!module) {
				report(entry.executor, `typescript module '${typescript.path}' is not loaded by the Library`);
			} else if (!isCoreRendererProjection(exported)) {
				report(entry.executor, `typescript module '${typescript.path}' does not export the projection '${typescript.symbol}'`);
			} else if (exported.executor !== entry.executor) {
				report(entry.executor, `typescript module '${typescript.path}' projects executor '${exported.executor}'`);
			}
		}

		const contract = contracts.get(entry.executor);
		const definition = definitions.get(entry.executor);
		if (!contract) {
			report(entry.executor, 'executor has no Renderer Contract in contract.ts');
		}
		if (!definition) {
			report(entry.executor, 'executor has no rendererPrimitive.ts definition');
		}
		if (contract && definition && (contract.name !== definition.name || inputsText(contract.inputs) !== inputsText(definition.inputs))) {
			report(entry.executor, 'contract.ts differs from the rendererPrimitive.ts definition (executor / name / inputs)');
		}
	}

	const catalog = new Set(context.catalogExecutors);
	for (const executor of catalog) {
		if (!executors.has(executor)) {
			report(executor, 'Catalog executor is missing from the Registry');
		}
	}
	for (const executor of executors) {
		if (!catalog.has(executor)) {
			report(executor, 'executor is not a Primitive Renderer Catalog executor');
		}
	}
	for (const contract of context.contracts) {
		if (!executors.has(contract.executor)) {
			report(contract.executor, 'contract.ts declares an executor outside the Registry');
		}
	}
	return Object.freeze(diagnostics);
}

// #endregion
