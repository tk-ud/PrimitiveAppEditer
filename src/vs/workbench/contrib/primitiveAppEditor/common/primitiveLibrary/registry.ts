/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library Registry (function.primitive-library-registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (17. Primitive Library, 17. Primitive Library Registry)
 *--------------------------------------------------------------------------------------------*/

import { IPrimitiveContract } from './contract.js';

/**
 * Primitive Library Registry = which language implementation runs a logical executor (executor x language -> implementation).
 * Authority: Primitive App Editor Core (this file, Editor code). It is never stored in project.sqlite / Working Directory /
 * Build Configuration, never registered or changed from an Application or the Editor GUI, and Function Scan only reads it.
 *
 *   Function Registry (function_registry, 14) = what runs: logical executor + Function Definition (Application Authoring Data)
 *   Execution Context (19)                    = where it runs (Function Binding)
 *   Primitive Library Registry                = which language implementation is used
 */

export const enum PrimitiveLibraryLanguage {
	TypeScript = 'typescript',
	CSharp = 'csharp',
	Dart = 'dart',
}

/**
 * The environments each language may declare. typescript has no Node-only environment (the implementation depends on no
 * Node API); dart runs on the Dart VM only (flutter is not a supported Target and is never registered).
 */
export const primitiveLibraryLanguageEnvironments: Readonly<Record<string, readonly string[]>> = Object.freeze({
	[PrimitiveLibraryLanguage.TypeScript]: Object.freeze(['editor', 'browser']),
	[PrimitiveLibraryLanguage.CSharp]: Object.freeze(['dotnet']),
	[PrimitiveLibraryLanguage.Dart]: Object.freeze(['dart']),
});

/** One language implementation of an executor: the source `path` (relative to primitiveLibrary/) and its public `symbol`. */
export interface IPrimitiveLibraryImplementation {
	readonly language: string;
	readonly path: string;
	readonly symbol: string;
	readonly environments: readonly string[];
}

export interface IPrimitiveLibraryRegistryEntry {
	/** function_registry.executor (Code Primitive Identity, 15). */
	readonly executor: string;
	/** 17. Catalog Scope Category. */
	readonly category: string;
	readonly implementations: readonly IPrimitiveLibraryImplementation[];
}

/**
 * One Registry entry: the TypeScript implementation (`typescript/<file>.ts`, environments editor | browser), the C#
 * implementation (`csharp/<Executor>.cs`, class `PrimitiveAppEditor.PrimitiveLibrary.<Executor>`, environment dotnet) and
 * the Dart implementation (`dart/<file>.dart`, class `<symbol>`, environment dart = Dart VM standalone; no Build Target
 * integrates it and flutter is never registered). The Dart symbol is the TypeScript symbol (`SetPrimitive` does not shadow
 * dart:core `Set` either).
 */
function libraryEntry(executor: string, category: string, file: string, symbol: string = executor): IPrimitiveLibraryRegistryEntry {
	return Object.freeze({
		executor,
		category,
		implementations: Object.freeze([
			Object.freeze({ language: PrimitiveLibraryLanguage.TypeScript, path: `typescript/${file}.ts`, symbol, environments: Object.freeze(['editor', 'browser']) }),
			Object.freeze({ language: PrimitiveLibraryLanguage.CSharp, path: `csharp/${executor}.cs`, symbol: executor, environments: Object.freeze(['dotnet']) }),
			Object.freeze({ language: PrimitiveLibraryLanguage.Dart, path: `dart/${file}.dart`, symbol, environments: Object.freeze(['dart']) }),
		]),
	});
}

/**
 * The Registry of the 32 Catalog executors. Every executor has its TypeScript implementation (the Editor Preview Code
 * Primitive), its C# implementation (Web Backend) and its Dart implementation (standalone execution / verification only).
 */
export const primitiveLibraryRegistry: readonly IPrimitiveLibraryRegistryEntry[] = Object.freeze([
	libraryEntry('Linear', 'math', 'linear'),
	libraryEntry('Sin', 'math', 'sin'),
	libraryEntry('Exp', 'math', 'exp'),
	libraryEntry('Logistic', 'math', 'logistic'),
	libraryEntry('Noise', 'math', 'noise'),
	// Named `SetPrimitive` in TypeScript so the module does not shadow the global `Set`.
	libraryEntry('Set', 'state', 'set', 'SetPrimitive'),
	libraryEntry('Add', 'state', 'add'),
	libraryEntry('Clamp', 'state', 'clamp'),
	libraryEntry('Toggle', 'state', 'toggle'),
	libraryEntry('Compare', 'state', 'compare'),
	libraryEntry('Key', 'input', 'key'),
	libraryEntry('Axis', 'input', 'axis'),
	libraryEntry('Pointer', 'input', 'pointer'),
	libraryEntry('Action', 'input', 'action'),
	libraryEntry('Move', 'spatial', 'move'),
	libraryEntry('Rotate', 'spatial', 'rotate'),
	libraryEntry('Scale', 'spatial', 'scale'),
	libraryEntry('Distance', 'spatial', 'distance'),
	libraryEntry('Trigger', 'event', 'trigger'),
	libraryEntry('Gate', 'event', 'gate'),
	libraryEntry('Delay', 'event', 'delay'),
	libraryEntry('Repeat', 'event', 'repeat'),
	libraryEntry('Dialogue', 'story', 'dialogue'),
	libraryEntry('Choice', 'story', 'choice'),
	libraryEntry('Branch', 'story', 'branch'),
	libraryEntry('Flag', 'story', 'flag'),
	libraryEntry('Query', 'data', 'query'),
	libraryEntry('Filter', 'data', 'filter'),
	libraryEntry('Aggregate', 'data', 'aggregate'),
	libraryEntry('Snapshot', 'data', 'snapshot'),
	libraryEntry('Save', 'persistence', 'save'),
	libraryEntry('Load', 'persistence', 'load'),
]);

// #region Resolve

export const enum PrimitiveLibraryResolveFailure {
	UnknownExecutor = 'unknown executor',
	MissingImplementation = 'missing implementation',
}

export type PrimitiveLibraryResolveResult =
	| { readonly ok: true; readonly implementation: IPrimitiveLibraryImplementation }
	| { readonly ok: false; readonly reason: PrimitiveLibraryResolveFailure };

/**
 * Resolve (executor, language): the matching implementation. An executor outside the Registry -> unknown executor; no
 * implementation in `language` -> missing implementation. Never falls back to another language.
 */
export function resolvePrimitiveLibraryImplementation(executor: string, language: string, registry: readonly IPrimitiveLibraryRegistryEntry[] = primitiveLibraryRegistry): PrimitiveLibraryResolveResult {
	const entry = registry.find(candidate => candidate.executor === executor);
	if (!entry) {
		return { ok: false, reason: PrimitiveLibraryResolveFailure.UnknownExecutor };
	}
	const implementation = entry.implementations.find(candidate => candidate.language === language);
	return implementation ? { ok: true, implementation } : { ok: false, reason: PrimitiveLibraryResolveFailure.MissingImplementation };
}

// #endregion

// #region Registry Validate

/** A language source of the Library Resource (only `language` / `path` are needed to check path existence). */
export interface IPrimitiveLibrarySourceRef {
	readonly language: string;
	readonly path: string;
}

/** A TypeScript Code Primitive module of the Library: its exports (for the symbol) and its definition. */
export interface ITypescriptPrimitiveModuleRef {
	readonly exports: Readonly<Record<string, unknown>>;
	readonly definition: unknown;
}

export interface IPrimitiveLibraryValidateContext {
	/** Library Resource sources (path existence). */
	readonly resources: readonly IPrimitiveLibrarySourceRef[];
	/** The 32 executors of the Code Primitive catalog (17. Catalog Scope). */
	readonly catalogExecutors: readonly string[];
	/** contract.ts: the language-independent Function Definition Contract. */
	readonly contracts: readonly IPrimitiveContract[];
	/** TypeScript implementation modules keyed by Registry path. */
	readonly typescriptModules: ReadonlyMap<string, ITypescriptPrimitiveModuleRef>;
}

export interface IPrimitiveLibraryRegistryDiagnostic {
	readonly executor: string;
	readonly message: string;
}

function canonicalJson(value: unknown): string {
	if (Array.isArray(value)) {
		return `[${value.map(canonicalJson).join(',')}]`;
	}
	if (value !== null && typeof value === 'object') {
		return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`).join(',')}}`;
	}
	return value === undefined ? 'undefined' : JSON.stringify(value);
}

/** The Function Definition Contract fields of a definition (the contract compares these; the key order has no meaning). */
function contractFields(value: unknown): unknown {
	const record = (value ?? {}) as Record<string, unknown>;
	const fields: Record<string, unknown> = {};
	for (const key of ['executor', 'name', 'formula', 'signature', 'input', 'constructor', 'parameters', 'output', 'kindVariables']) {
		if (Object.prototype.hasOwnProperty.call(record, key) && record[key] !== undefined) {
			fields[key] = record[key];
		}
	}
	return fields;
}

/**
 * Registry Validate (17. Primitive Library Registry): uniqueness of executor / (executor, language) / path, language and
 * environment values, path existence in the Library Resource, executor set = the Catalog executors, a TypeScript
 * implementation for every executor whose module exports the symbol, a csharp and a dart implementation for every
 * executor (17. Catalog: csharp / dart are supplied for all 32 executors) and contract.ts = the TypeScript definition.
 * A violation rejects the Build; the Registry's own inconsistency is never compensated on the Application side.
 */
export function validatePrimitiveLibraryRegistry(registry: readonly IPrimitiveLibraryRegistryEntry[], context: IPrimitiveLibraryValidateContext): readonly IPrimitiveLibraryRegistryDiagnostic[] {
	const diagnostics: IPrimitiveLibraryRegistryDiagnostic[] = [];
	const report = (executor: string, message: string) => diagnostics.push(Object.freeze({ executor, message }));
	const executors = new Set<string>();
	const paths = new Set<string>();
	const resourcePaths = new Set(context.resources.map(resource => `${resource.language}\u0000${resource.path}`));
	const contracts = new Map(context.contracts.map(contract => [contract.executor, contract]));

	for (const entry of registry) {
		if (executors.has(entry.executor)) {
			report(entry.executor, 'executor is not unique in the Registry');
		}
		executors.add(entry.executor);
		const languages = new Set<string>();
		for (const implementation of entry.implementations) {
			const allowed = Object.prototype.hasOwnProperty.call(primitiveLibraryLanguageEnvironments, implementation.language) ? primitiveLibraryLanguageEnvironments[implementation.language] : undefined;
			if (!allowed) {
				report(entry.executor, `language '${implementation.language}' is not one of typescript | csharp | dart`);
			}
			if (languages.has(implementation.language)) {
				report(entry.executor, `(executor, language) is not unique: ${implementation.language}`);
			}
			languages.add(implementation.language);
			if (paths.has(implementation.path)) {
				report(entry.executor, `path '${implementation.path}' is not unique in the Registry`);
			}
			paths.add(implementation.path);
			if (!implementation.path.startsWith(`${implementation.language}/`)) {
				report(entry.executor, `path '${implementation.path}' is outside the ${implementation.language}/ directory`);
			}
			if (!resourcePaths.has(`${implementation.language}\u0000${implementation.path}`)) {
				report(entry.executor, `path '${implementation.path}' does not exist in the Library Resource`);
			}
			if (implementation.symbol.trim() === '') {
				report(entry.executor, 'symbol must not be empty');
			}
			if (implementation.environments.length === 0) {
				report(entry.executor, `${implementation.language} implementation declares no environment`);
			}
			for (const environment of implementation.environments) {
				if (allowed && !allowed.includes(environment)) {
					report(entry.executor, `environment '${environment}' is not allowed for ${implementation.language} (${allowed.join(' | ')})`);
				}
			}
		}

		const contract = contracts.get(entry.executor);
		if (!contract) {
			report(entry.executor, 'executor has no Function Definition Contract in contract.ts');
		} else if (contract.category !== entry.category) {
			report(entry.executor, `category '${entry.category}' differs from the contract category '${contract.category}'`);
		}
		if (!entry.implementations.some(implementation => implementation.language === PrimitiveLibraryLanguage.CSharp)) {
			report(entry.executor, 'executor has no csharp implementation');
		}
		if (!entry.implementations.some(implementation => implementation.language === PrimitiveLibraryLanguage.Dart)) {
			report(entry.executor, 'executor has no dart implementation');
		}
		const typescript = entry.implementations.find(implementation => implementation.language === PrimitiveLibraryLanguage.TypeScript);
		if (!typescript) {
			report(entry.executor, 'executor has no typescript implementation (Editor Preview Code Primitive)');
			continue;
		}
		const module = context.typescriptModules.get(typescript.path);
		if (!module) {
			report(entry.executor, `typescript module '${typescript.path}' is not loaded by the Library`);
			continue;
		}
		if (!Object.prototype.hasOwnProperty.call(module.exports, typescript.symbol)) {
			report(entry.executor, `typescript module '${typescript.path}' does not export '${typescript.symbol}'`);
		}
		const definition = module.definition as { readonly executor?: unknown } | undefined;
		if (definition?.executor !== entry.executor) {
			report(entry.executor, `typescript module '${typescript.path}' implements executor '${String(definition?.executor)}'`);
		}
		if (contract && canonicalJson(contractFields(contract)) !== canonicalJson(contractFields(definition))) {
			report(entry.executor, 'contract.ts differs from the typescript Function Definition');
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
			report(executor, 'executor is not a Catalog executor');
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
