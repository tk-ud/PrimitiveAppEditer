/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Primitive Library Integration (build.primitive-library-integration)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Primitive Library Integration);
 *  boundary: 17. Primitive Library Registry, 19. Execution Context, 31. Application Code Integration
 *--------------------------------------------------------------------------------------------*/

import { FunctionBindingSource, IFunctionBindingEntry } from './functionBinding.js';
import { functionCatalog, functionPrimitiveDefaultOf, functionPrimitiveDefinitionOf, persistenceOperationOf } from './functionPrimitive.js';
import { IFunctionRegistryEntry, resolveFunctionKindVariables } from './functionRegistry.js';
import { primitiveContracts } from './primitiveLibrary/contract.js';
import { IPrimitiveLibraryResource, primitiveLibraryResources } from './primitiveLibrary/primitiveLibraryResources.js';
import {
	IPrimitiveLibraryImplementation, IPrimitiveLibraryRegistryEntry, PrimitiveLibraryLanguage, primitiveLibraryRegistry, resolvePrimitiveLibraryImplementation,
	validatePrimitiveLibraryRegistry,
} from './primitiveLibrary/registry.js';
import { typescriptPrimitiveModules } from './primitiveLibrary/typescriptLibrary.js';

/**
 * ```text
 * Function Binding (included in the Build)
 *   -> function_registry entry -> logical executor (18. Function Name Resolve)
 *   -> execution.contexts x Build Target -> environment / language (19. Execution Context)
 *   -> Primitive Library Registry Resolve (executor, language) (17. Primitive Library Registry)
 *   -> the implementation's environments contain that environment
 *   -> integrated into the Runtime project of that Context
 * ```
 *
 * The Build never generates a Code Primitive Program and never requires one in `include.functions`: the Library Resource
 * implementation of each used (executor, language) is copied into the Application Output.
 */

/** What a Build Target supplies for one Execution Context. */
export interface IExecutionContextTarget {
	/** The execution environment (a value of the language's allowed environments, 17. Primitive Library Registry). */
	readonly environment: string;
	/** A Primitive Library Registry language (typescript | csharp | dart). */
	readonly language: string;
	/** Whether the Target's generated Runtime of this Context supplies a Persistence Host (Save / Load, 19. Host capability). */
	readonly persistenceHost: boolean;
}

/** Execution Context -> what the Build Target supplies. A Context absent from the table is not defined by the Target. */
export type BuildTargetExecutionContexts = Readonly<Record<string, IExecutionContextTarget>>;

/**
 * PostgreSQL Web Application Output (19. Execution Context: Build Target resolution; 31. Persistence Host: both Contexts get a
 * Persistence Host): frontend = Next.js UI (browser / typescript), backend = C# API (dotnet / csharp).
 */
export const postgresqlWebApplicationExecutionContexts: BuildTargetExecutionContexts = Object.freeze({
	frontend: Object.freeze({ environment: 'browser', language: PrimitiveLibraryLanguage.TypeScript, persistenceHost: true }),
	backend: Object.freeze({ environment: 'dotnet', language: PrimitiveLibraryLanguage.CSharp, persistenceHost: true }),
});

/** Function Executor Validate failure (the Build wraps it into the stage FunctionExecutor BuildValidationError). */
export class PrimitiveLibraryIntegrationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'PrimitiveLibraryIntegrationError';
	}
}

/** One Context of a binding, resolved to its Library implementation. */
export interface IResolvedExecutionContext {
	readonly context: string;
	readonly environment: string;
	readonly language: string;
	readonly implementation: IPrimitiveLibraryImplementation;
}

/**
 * One included binding, resolved: the single-binding call contract `executor / constructor / input / parameters -> output`
 * that the Frontend and the Backend share. `constructor` holds the Constructor Bind values (Registry default, else the Code
 * Primitive default, overridden by the binding), `parameters` the parameter defaults; the caller passes the resolved input /
 * parameter values, which take precedence (the same merge as the Editor Runtime Function Instance).
 */
export interface IResolvedBindingExecution {
	readonly binding: string;
	readonly executor: string;
	readonly contexts: readonly IResolvedExecutionContext[];
	readonly constructor: Readonly<Record<string, unknown>>;
	readonly parameters: Readonly<Record<string, unknown>>;
	readonly kinds: Readonly<Record<string, string>>;
}

/** Registry `default`s of `field`; an absent Registry default takes the Code Primitive default (15. Registry Conformance). */
function defaultsOf(definition: IFunctionRegistryEntry, field: 'constructor' | 'parameters'): Record<string, unknown> {
	const values: Record<string, unknown> = {};
	for (const item of definition[field]) {
		const value = item.default ?? functionPrimitiveDefaultOf(definition.executor, field, item.name);
		if (value !== undefined) {
			values[item.name] = value;
		}
	}
	return values;
}

/** The producer bindings this binding reads through `source: function_output` (inputs and parameters), sorted. */
function functionOutputProducers(binding: IFunctionBindingEntry): readonly string[] {
	const producers = new Set<string>();
	for (const args of [binding.inputs, binding.parameters]) {
		for (const argument of Object.values(args)) {
			if (argument.source === FunctionBindingSource.FunctionOutput && argument.function_binding_uuid !== undefined) {
				producers.add(argument.function_binding_uuid);
			}
		}
	}
	return [...producers].sort();
}

/**
 * Registry Validate as the precondition of Function Executor Validate: the Registry's own inconsistency rejects the Build and
 * is never compensated on the Application side.
 */
function validateRegistry(registry: readonly IPrimitiveLibraryRegistryEntry[], resources: readonly IPrimitiveLibraryResource[], catalogExecutors: readonly string[]): void {
	const diagnostics = validatePrimitiveLibraryRegistry(registry, { resources, catalogExecutors, contracts: primitiveContracts, typescriptModules: typescriptPrimitiveModules });
	if (diagnostics.length > 0) {
		throw new PrimitiveLibraryIntegrationError(`Primitive Library Registry Validate: ${diagnostics.map(diagnostic => `${diagnostic.executor}: ${diagnostic.message}`).join('; ')}`);
	}
}

/**
 * Function Executor Validate (31. Primitive Library Integration), after Missing Definition / Registry Conformance: for every
 * included binding, `execution.contexts` is defined, each Context is defined by the Build Target, the (executor, language)
 * implementation exists, its environments contain the Context's environment, a Persistence Primitive's Context has a
 * Persistence Host, and a `function_output` consumer runs only in Contexts its producer also runs in. Every message names
 * binding / executor and, where they exist, context / language.
 */
export function resolvePrimitiveLibraryIntegration(
	bindings: readonly IFunctionBindingEntry[],
	functions: readonly IFunctionRegistryEntry[],
	target: BuildTargetExecutionContexts,
): readonly IResolvedBindingExecution[] {
	const registry = primitiveLibraryRegistry;
	validateRegistry(registry, primitiveLibraryResources, Object.values(functionCatalog).flat());
	const definitions = new Map(functions.map(entry => [entry.uuid, entry]));
	const byUuid = new Map(bindings.map(binding => [binding.uuid, binding]));
	const resolved: IResolvedBindingExecution[] = [];
	for (const binding of bindings) {
		const definition = definitions.get(binding.function.uuid);
		if (!definition) {
			throw new PrimitiveLibraryIntegrationError(`binding '${binding.uuid}': function_registry has no function '${binding.function.uuid}' (Missing Definition)`);
		}
		const executor = definition.executor;
		const where = `binding '${binding.uuid}' executor '${executor}'`;
		const contexts = binding.execution.contexts;
		if (contexts === undefined) {
			throw new PrimitiveLibraryIntegrationError(`${where}: execution context undefined (declare execution.contexts; no Context is assigned implicitly)`);
		}
		const resolvedContexts: IResolvedExecutionContext[] = [];
		for (const context of [...contexts].sort()) {
			const supplied = Object.prototype.hasOwnProperty.call(target, context) ? target[context] : undefined;
			if (!supplied) {
				throw new PrimitiveLibraryIntegrationError(`${where} context '${context}': unsupported execution context (the Build Target defines ${Object.keys(target).sort().join(' | ') || 'no Context'})`);
			}
			const at = `${where} context '${context}' language '${supplied.language}'`;
			const result = resolvePrimitiveLibraryImplementation(executor, supplied.language, registry);
			if (!result.ok) {
				throw new PrimitiveLibraryIntegrationError(`${at}: missing implementation (${result.reason} in the Primitive Library Registry)`);
			}
			if (!result.implementation.environments.includes(supplied.environment)) {
				throw new PrimitiveLibraryIntegrationError(`${at}: incompatible environment '${supplied.environment}' (the implementation supports ${result.implementation.environments.join(' | ')})`);
			}
			if (persistenceOperationOf(executor) !== undefined && !supplied.persistenceHost) {
				throw new PrimitiveLibraryIntegrationError(`${at}: host capability unavailable (the Build Target supplies no Persistence Host in this Context)`);
			}
			resolvedContexts.push(Object.freeze({ context, environment: supplied.environment, language: supplied.language, implementation: result.implementation }));
		}
		for (const producerUuid of functionOutputProducers(binding)) {
			const producer = byUuid.get(producerUuid);
			const produced = new Set<string>(producer?.execution.contexts ?? []);
			for (const context of resolvedContexts) {
				if (producer && !produced.has(context.context)) {
					throw new PrimitiveLibraryIntegrationError(`${where} context '${context.context}' language '${context.language}': cross-context dependency on the function_output of binding '${producerUuid}', which does not run in '${context.context}'`);
				}
			}
		}
		const primitive = functionPrimitiveDefinitionOf(executor);
		resolved.push(Object.freeze({
			binding: binding.uuid,
			executor,
			contexts: Object.freeze(resolvedContexts),
			constructor: Object.freeze({ ...defaultsOf(definition, 'constructor'), ...binding.constructor }),
			parameters: Object.freeze(defaultsOf(definition, 'parameters')),
			kinds: primitive ? resolveFunctionKindVariables(definition, primitive) : Object.freeze({}),
		}));
	}
	return Object.freeze(resolved.sort((a, b) => a.binding < b.binding ? -1 : a.binding > b.binding ? 1 : 0));
}

/** The bindings resolved in `context`, in binding uuid order. */
export function bindingsInContext(resolved: readonly IResolvedBindingExecution[], context: string): readonly IResolvedBindingExecution[] {
	return resolved.filter(binding => binding.contexts.some(candidate => candidate.context === context));
}

/** One Library file of the Application Output and the Library Resource it is copied from. */
export interface IPrimitiveLibraryOutputFile {
	/** Output path, relative to the web program projection root. */
	readonly path: string;
	/** Library Resource path (relative to primitiveLibrary/). */
	readonly resource: string;
	readonly content: string;
}

/** The support source of each language, shared by every implementation of that language. */
const supportResources: Readonly<Record<string, string>> = Object.freeze({
	[PrimitiveLibraryLanguage.TypeScript]: 'typescript/support.ts',
	[PrimitiveLibraryLanguage.CSharp]: 'csharp/Support.cs',
});

/**
 * The Library sources of `context` the Output carries: every used executor's implementation in the Context's language plus
 * the language's support source, copied verbatim from the Library Resource into `directory` (file name kept; deterministic,
 * sorted by path). No used executor -> no file; an unused executor is never emitted.
 */
export function projectPrimitiveLibraryFiles(
	resolved: readonly IResolvedBindingExecution[],
	context: string,
	directory: string,
	resources: readonly IPrimitiveLibraryResource[] = primitiveLibraryResources,
): readonly IPrimitiveLibraryOutputFile[] {
	const used = new Map<string, IResolvedExecutionContext>();
	for (const binding of bindingsInContext(resolved, context)) {
		const found = binding.contexts.find(candidate => candidate.context === context)!;
		used.set(found.implementation.path, found);
	}
	if (used.size === 0) {
		return Object.freeze([]);
	}
	const language = [...used.values()][0].language;
	const paths = [...used.keys(), supportResources[language]].filter((path): path is string => path !== undefined);
	const files = paths.map(path => {
		const resource = resources.find(candidate => candidate.path === path);
		if (!resource) {
			throw new PrimitiveLibraryIntegrationError(`Library Resource '${path}' does not exist`);
		}
		return Object.freeze({ path: `${directory}${path.slice(path.lastIndexOf('/') + 1)}`, resource: path, content: resource.content });
	});
	return Object.freeze(files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** Every Core Primitive executor (the Primitive Library Registry), for the generated collision check of Application Functions. */
export function corePrimitiveExecutors(): readonly string[] {
	return primitiveLibraryRegistry.map(entry => entry.executor);
}

/** The Build Log note of the application Persistence Scope mode (31. Persistence Host: Persistence Scope). */
export const PERSISTENCE_SCOPE_APPLICATION_NOTE = 'Persistence Scope: application (shared) - every user and Runtime Instance shares the same Save Data keys (registry.current.key = the Binding key). Register an IPersistenceScopeProvider in the Application Module for the named mode (scope + "/" + key).';

/**
 * The Build Log notes of the Persistence Host (31. Persistence Host: Persistence Scope): when the Build includes a Save / Load
 * Binding, the generated Application runs in the application mode unless the Application Module registers a scope provider,
 * so the Build Log reports the shared Save Data space. No Save / Load Binding -> no note.
 */
export function persistenceBuildLogNotes(bindings: readonly IFunctionBindingEntry[], functions: readonly IFunctionRegistryEntry[]): readonly string[] {
	const executors = new Map(functions.map(entry => [entry.uuid, entry.executor]));
	const persists = bindings.some(binding => {
		const executor = executors.get(binding.function.uuid);
		return executor !== undefined && persistenceOperationOf(executor) !== undefined;
	});
	return Object.freeze(persists ? [PERSISTENCE_SCOPE_APPLICATION_NOTE] : []);
}
