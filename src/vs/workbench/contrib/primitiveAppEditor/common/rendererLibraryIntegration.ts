/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Renderer Library Integration of the Build (build.renderer-library-integration)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Renderer Library Integration)
 *  Boundary: App Editer.md (27. Renderer Library Registry, 31. Generated Function Runtime, 31. Asset Resource Integration,
 *  31. Application Code Integration, 31. Build Validation)
 *--------------------------------------------------------------------------------------------*/

import { hasKey } from '../../../../base/common/types.js';
import { IAsset } from './assetRegistry.js';
import { POSTGRESQL_WEB_APPLICATION_OUTPUT } from './buildTarget.js';
import { normalizeRegistryUuid } from './registryIdentity.js';
import { IRendererBindingEntry, IRendererRegistryEntry } from './rendererRegistry.js';
import { IRendererContract, rendererContracts } from './rendererLibrary/contract.js';
import { IRendererLibraryRegistryDiagnostic, IRendererLibraryRegistryEntry, rendererLibraryRegistry, resolveRendererPresentation, resolveRendererProjection } from './rendererLibrary/registry.js';
import { IRendererLibraryResource, rendererLibraryResources } from './rendererLibrary/rendererLibraryResources.js';

/**
 * ```text
 * Renderer Binding (in the Build) -> renderer_registry entry -> logical executor
 *   -> Build Target -> environment / framework (PostgreSQL Web Application Output: browser / react)
 *   -> Renderer Library Registry Resolve (executor, environment, framework)
 *        Core executor       -> Projection (typescript) + Presentation (react) integrated into ui/lib/renderer-library/
 *        any other executor  -> Application Renderer (ui/application/renderers.(tsx|ts) rendererComponents)
 * ```
 *
 * The Library sources are copied from the Library Resource; only the relative import of the Projection directory is rewritten
 * to the output layout (`../../projection/typescript/` -> `../projection/`). Nothing is generated for the backend (C# API):
 * a Renderer is a frontend consumer of the Frontend Runtime Host state.
 */

/** Output area of the Renderer Library inside the Next.js UI project. */
export const RENDERER_LIBRARY_UI_DIRECTORY = 'ui/lib/renderer-library/';
/** Output area of the TypeScript Projection sources. */
export const RENDERER_LIBRARY_UI_PROJECTION_DIRECTORY = `${RENDERER_LIBRARY_UI_DIRECTORY}projection/`;
/** Output area of the React Presentation sources. */
export const RENDERER_LIBRARY_UI_REACT_DIRECTORY = `${RENDERER_LIBRARY_UI_DIRECTORY}react/`;
/** The generated Renderer configuration / Renderer Canvas of the UI. */
export const WEB_PROGRAM_UI_RENDERERS_FILE = 'ui/lib/renderers.tsx';
/** The generated page of the UI (Renderer Canvas + Application routes nav). */
export const WEB_PROGRAM_UI_PAGE_FILE = 'ui/app/page.tsx';

const PROJECTION_SUPPORT = 'projection/typescript/support.ts';
const PRESENTATION_SUPPORT = 'presentation/react/support.tsx';
const LIBRARY_PROJECTION_IMPORT = `from '../../projection/typescript/`;
const OUTPUT_PROJECTION_IMPORT = `from '../projection/`;

/** Where a Build Target draws: the environment and the drawing framework (never decided by the language alone). */
export interface IRendererBuildTarget {
	readonly environment: string;
	readonly framework: string;
}

/** Build Target -> Renderer environment / framework. The PostgreSQL Web Application Output draws in the generated Next.js UI. */
export const buildTargetRendererTargets: ReadonlyMap<string, IRendererBuildTarget> = new Map([
	[POSTGRESQL_WEB_APPLICATION_OUTPUT, Object.freeze({ environment: 'browser', framework: 'react' })],
]);

export class RendererLibraryIntegrationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'RendererLibraryIntegrationError';
	}
}

function isCoreExecutor(executor: string, registry: readonly IRendererLibraryRegistryEntry[]): boolean {
	return registry.some(entry => entry.executor === executor);
}

function definitionOf(binding: IRendererBindingEntry, renderers: readonly IRendererRegistryEntry[]): IRendererRegistryEntry | undefined {
	const uuid = normalizeRegistryUuid(binding.renderer.uuid);
	return renderers.find(renderer => normalizeRegistryUuid(renderer.uuid) === uuid);
}

function inputsText(inputs: readonly { readonly name: string; readonly kind: string }[]): string {
	return JSON.stringify(inputs.map(input => [input.name, input.kind]).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
}

// #region Renderer Validate (31. Build Validation)

export interface IRendererLibraryValidateInput {
	readonly renderers: readonly IRendererRegistryEntry[];
	readonly rendererBindings: readonly IRendererBindingEntry[];
	readonly assets: readonly IAsset[];
	/** The environment / framework of the Build Target; undefined -> no Build Target Resolve. */
	readonly target: IRendererBuildTarget | undefined;
	/** Registry Validate of the Core Renderer Library (27. Renderer Library Registry). */
	readonly libraryDiagnostics: readonly IRendererLibraryRegistryDiagnostic[];
	readonly registry?: readonly IRendererLibraryRegistryEntry[];
	readonly contracts?: readonly IRendererContract[];
}

/**
 * Renderer Validate of the Renderer Library Integration (31.): Renderer Library Registry Validate, then per Renderer Binding of a
 * Core executor: Resolve (executor, environment, framework) succeeds (missing implementation), the renderer_registry inputs
 * (name / kind) equal the Renderer Contract (incompatible renderer contract) and every Asset bound to an `asset` input has a kind
 * the Contract accepts (incompatible asset kind; an Asset missing from the Registry is left to Asset Validate). A Binding of
 * any other executor is an Application Renderer: the Build does not interpret Application code (see {@link rendererBuildLogNotes}).
 * Throws {@link RendererLibraryIntegrationError} naming the binding uuid, the executor and the reason.
 */
export function validateRendererLibraryIntegration(input: IRendererLibraryValidateInput): void {
	const registry = input.registry ?? rendererLibraryRegistry;
	const contracts = input.contracts ?? rendererContracts;
	if (input.libraryDiagnostics.length > 0) {
		throw new RendererLibraryIntegrationError(`Renderer Library Registry Validate: ${input.libraryDiagnostics.map(diagnostic => `${diagnostic.executor}: ${diagnostic.message}`).join('; ')}`);
	}
	const assets = new Map(input.assets.map(asset => [normalizeRegistryUuid(asset.uuid), asset]));
	for (const binding of input.rendererBindings) {
		const definition = definitionOf(binding, input.renderers);
		if (!definition || !isCoreExecutor(definition.executor, registry)) {
			continue;
		}
		const executor = definition.executor;
		const where = `renderer binding '${binding.uuid}' executor '${executor}'`;
		if (input.target) {
			const { environment, framework } = input.target;
			const projection = resolveRendererProjection(executor, environment, registry);
			const presentation = resolveRendererPresentation(executor, environment, framework, registry);
			if (!projection.ok || !presentation.ok) {
				throw new RendererLibraryIntegrationError(`${where}: missing implementation (no ${!projection.ok ? `typescript projection for ${environment}` : `${framework} presentation for ${environment}`} in the Renderer Library Registry)`);
			}
		}
		const contract = contracts.find(candidate => candidate.executor === executor);
		if (!contract) {
			throw new RendererLibraryIntegrationError(`${where}: missing implementation (no Renderer Contract)`);
		}
		if (inputsText(definition.inputs) !== inputsText(contract.inputs)) {
			throw new RendererLibraryIntegrationError(`${where}: incompatible renderer contract (renderer_registry '${definition.name}' inputs ${inputsText(definition.inputs)} != Renderer Contract inputs ${inputsText(contract.inputs)})`);
		}
		for (const [name, value] of Object.entries(binding.bindings)) {
			if (!hasKey(value, { asset_uuid: true })) {
				continue;
			}
			const asset = assets.get(normalizeRegistryUuid(value.asset_uuid));
			if (asset && !contract.assetKinds.includes(asset.kind)) {
				throw new RendererLibraryIntegrationError(`${where}: incompatible asset kind (input '${name}' Asset '${normalizeRegistryUuid(value.asset_uuid)}' kind '${asset.kind}' is not ${contract.assetKinds.length > 0 ? contract.assetKinds.join(' | ') : 'an accepted kind: the executor has no asset input'})`);
			}
		}
	}
}

/**
 * The Build Log notes of the Renderer Library Integration: every executor of a Renderer Binding that is not a Core executor is
 * listed as `Application Renderer: <executor>` (its implementation is checked by the generated UI Renderer configuration; the
 * Build never assumes it exists). Sorted, each once.
 */
export function rendererBuildLogNotes(renderers: readonly IRendererRegistryEntry[], rendererBindings: readonly IRendererBindingEntry[], registry: readonly IRendererLibraryRegistryEntry[] = rendererLibraryRegistry): readonly string[] {
	const executors = new Set<string>();
	for (const binding of rendererBindings) {
		const definition = definitionOf(binding, renderers);
		if (definition && !isCoreExecutor(definition.executor, registry)) {
			executors.add(definition.executor);
		}
	}
	return Object.freeze([...executors].sort().map(executor => `Application Renderer: ${executor}`));
}

// #endregion

// #region Output (PostgreSQL Web Application Output, frontend only)

/** The Core executors the Renderer Bindings of the Build use, in Registry order. */
export function usedCoreRendererExecutors(renderers: readonly IRendererRegistryEntry[], rendererBindings: readonly IRendererBindingEntry[], registry: readonly IRendererLibraryRegistryEntry[] = rendererLibraryRegistry): readonly string[] {
	const used = new Set(rendererBindings.map(binding => definitionOf(binding, renderers)?.executor).filter((executor): executor is string => executor !== undefined));
	return Object.freeze(registry.map(entry => entry.executor).filter(executor => used.has(executor)));
}

/** One Renderer Library output file, relative to the web program projection root. */
export interface IRendererLibraryOutputFile {
	readonly path: string;
	readonly content: string;
}

/** A Core executor's React Presentation in the output: its module (relative to ui/lib/) and exported symbol. */
export interface IRendererLibraryPresentationImport {
	readonly executor: string;
	readonly module: string;
	readonly symbol: string;
}

function fileName(path: string): string {
	return path.slice(path.lastIndexOf('/') + 1);
}

function resourceOf(path: string, resources: readonly IRendererLibraryResource[]): IRendererLibraryResource {
	const resource = resources.find(candidate => candidate.path === path);
	if (!resource) {
		throw new RendererLibraryIntegrationError(`Renderer Library Resource '${path}' does not exist`);
	}
	return resource;
}

/** The React Presentation imports of `executors` for `target` (Registry Resolve; a failure is a missing implementation). */
export function rendererPresentationImports(executors: readonly string[], target: IRendererBuildTarget, registry: readonly IRendererLibraryRegistryEntry[] = rendererLibraryRegistry): readonly IRendererLibraryPresentationImport[] {
	return Object.freeze(executors.map(executor => {
		const presentation = resolveRendererPresentation(executor, target.environment, target.framework, registry);
		if (!presentation.ok || presentation.implementation.path === undefined || presentation.implementation.symbol === undefined) {
			throw new RendererLibraryIntegrationError(`executor '${executor}': missing implementation (${target.framework} presentation for ${target.environment})`);
		}
		return Object.freeze({ executor, module: `./renderer-library/react/${fileName(presentation.implementation.path).replace(/\.tsx$/, '')}`, symbol: presentation.implementation.symbol });
	}));
}

/**
 * The Renderer Library files of the Output: the projection/typescript support + the Projection of each used Core executor under
 * `ui/lib/renderer-library/projection/`, and the presentation/react support + the Presentation of each used Core executor under
 * `ui/lib/renderer-library/react/`. Unused executors are not output; the support sources are output with the generated Renderer
 * Canvas. Deterministic (sorted by path).
 */
export function projectRendererLibraryFiles(executors: readonly string[], target: IRendererBuildTarget, resources: readonly IRendererLibraryResource[] = rendererLibraryResources, registry: readonly IRendererLibraryRegistryEntry[] = rendererLibraryRegistry): readonly IRendererLibraryOutputFile[] {
	const projections = [PROJECTION_SUPPORT];
	const presentations = [PRESENTATION_SUPPORT];
	for (const executor of executors) {
		const projection = resolveRendererProjection(executor, target.environment, registry);
		const presentation = resolveRendererPresentation(executor, target.environment, target.framework, registry);
		if (!projection.ok || !presentation.ok || presentation.implementation.path === undefined) {
			throw new RendererLibraryIntegrationError(`executor '${executor}': missing implementation (${target.environment} / ${target.framework})`);
		}
		projections.push(projection.implementation.path);
		presentations.push(presentation.implementation.path);
	}
	const files: IRendererLibraryOutputFile[] = [
		...projections.map(path => ({ path: `${RENDERER_LIBRARY_UI_PROJECTION_DIRECTORY}${fileName(path)}`, content: resourceOf(path, resources).content })),
		...presentations.map(path => ({ path: `${RENDERER_LIBRARY_UI_REACT_DIRECTORY}${fileName(path)}`, content: resourceOf(path, resources).content.split(LIBRARY_PROJECTION_IMPORT).join(OUTPUT_PROJECTION_IMPORT) })),
	];
	return Object.freeze(files.map(file => Object.freeze(file)).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

// #endregion

// #region Generated UI: ui/lib/renderers.tsx and ui/app/page.tsx

/**
 * `ui/lib/renderers.tsx` (31. Renderer Library Integration: Renderer configuration, Renderer State, Application Contract).
 *
 * ```text
 * Renderer configuration (executor -> Presentation), deterministic
 *   Core Renderer        = the integrated Library Presentation (ui/lib/renderer-library/react/)
 *   Application Renderer = rendererComponents of ui/application/renderers.(tsx|ts) (ui/lib/application.ts)
 *   an Application registration of a Core executor -> RendererRegistrationError (the Canvas is not drawn; the Application is notified)
 *   an executor without implementation             -> RendererResolveError of that Binding (error display + notification)
 *   no GenericRenderer / JSON display fallback
 * Renderer State = the Frontend Runtime Host state (Renderer Binding addresses read from the entities), redrawn on every frame
 * completion; an asset input is resolved through resolveAsset (ui/lib/assets.ts)
 * ```
 */
export function serializeUiRenderers(presentations: readonly IRendererLibraryPresentationImport[], coreExecutors: readonly string[], hasRendererBindings: boolean): string {
	const lines = [
		`'use client';`,
		'',
		'// Generated by the Build (App Editer.md 31. Renderer Library Integration). Do not edit.',
		'// Core Renderers come from the Renderer Library integrated into ./renderer-library/; Application Renderers from',
		'// ui/application/renderers.(tsx|ts) `export const rendererComponents`. Renderer values are read from the Frontend Runtime Host state.',
		`import { useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';`,
		...(hasRendererBindings ? [`import applicationDefinition from '../application.definition.json';`] : []),
		`import type { RendererBinding, RendererDefinition } from './api';`,
		`import { applicationRendererComponents, applicationRendererErrorHandler } from './application';`,
		`import { AssetResolveError, resolveAsset } from './assets';`,
		`import type { IRendererAssetDescriptor, IRendererProjectionHost, RendererInput, RendererInputs } from './renderer-library/projection/support';`,
		`import { RendererCanvas as LibraryRendererCanvas, RendererElement, RendererResolveError } from './renderer-library/react/support';`,
		`import type { ICoreRendererPresentation, IRendererCanvasItem, IRendererPresentationProps, RendererErrorListener, RendererPresentations } from './renderer-library/react/support';`,
		...presentations.map(presentation => `import { ${presentation.symbol} } from '${presentation.module}';`),
		'',
		`export { RendererResolveError };`,
		`export type { RendererErrorListener };`,
		'',
		'/** Props of an Application Renderer: its renderer_registry entry, its Renderer Binding and the bound values (Asset -> resolveAsset descriptor). */',
		'export interface RendererProps {',
		'\treadonly renderer: RendererDefinition;',
		'\treadonly binding: RendererBinding;',
		'\treadonly values: Readonly<Record<string, unknown>>;',
		'}',
		'',
		'/** An Application Renderer component (ui/application/renderers.(tsx|ts) `export const rendererComponents`, executor -> component). */',
		'export type RendererComponent = (props: RendererProps) => ReactNode;',
		'',
		'/** An Application registration of a Core executor: a Core Renderer is never overridden or replaced (no precedence). */',
		'export class RendererRegistrationError extends Error {',
		'\tconstructor(readonly executors: readonly string[]) {',
		'\t\tsuper(`Application Renderer registration of the Core executor ${executors.map(executor => `\'${executor}\'`).join(\', \')} is rejected: a Core Renderer is never overridden`);',
		'\t\tthis.name = \'RendererRegistrationError\';',
		'\t}',
		'}',
		'',
		'/** The Core executors of the Renderer Library Registry (Primitive Renderer Catalog). */',
		`export const coreRendererExecutors: readonly string[] = ${JSON.stringify(coreExecutors)};`,
		'',
		'/** The Core Renderers of this Output: the Library Presentations of the Core executors the Renderer Bindings use. */',
		'export const coreRendererPresentations: RendererPresentations = Object.freeze({',
		...presentations.map(presentation => `\t${presentation.executor}: ${presentation.symbol},`),
		'});',
		'',
		'interface RendererSection {',
		'\treadonly renderers: readonly RendererDefinition[];',
		'\treadonly bindings: { readonly renderers: readonly RendererBinding[] };',
		'}',
		'',
		...(hasRendererBindings
			? ['const definition = applicationDefinition as unknown as RendererSection;']
			: ['const definition: RendererSection = { renderers: [], bindings: { renderers: [] } };']),
		'',
		'/** The Renderer Bindings of the Application Definition, in Definition order. */',
		'export const rendererBindings: readonly RendererBinding[] = definition.bindings.renderers;',
		'',
		'const lower = (value: string) => value.toLowerCase();',
		'const hasOwn = (record: object, key: string) => Object.prototype.hasOwnProperty.call(record, key);',
		'',
		'function rendererOf(binding: RendererBinding): RendererDefinition | undefined {',
		'\treturn definition.renderers.find(renderer => lower(renderer.uuid) === lower(binding.renderer.uuid));',
		'}',
		'',
		'/** An address of a Renderer Binding that is not in the Runtime State: the Projection of that Binding fails (no default value). */',
		'class UnresolvedAddress {',
		'\tconstructor(readonly reason: string) { }',
		'}',
		'',
		'function unresolvedOf(inputs: RendererInputs): UnresolvedAddress | undefined {',
		'\treturn Object.values(inputs).find(input => (input as unknown) instanceof UnresolvedAddress) as unknown as UnresolvedAddress | undefined;',
		'}',
		'',
		'/** Asset Resolve of the Projection Host: resolveAsset(uuid) -> { uuid, kind, resource = url }; an unknown uuid cannot be resolved. */',
		'export const rendererProjectionHost: IRendererProjectionHost = Object.freeze({',
		'\tresolveAsset(uuid: string): IRendererAssetDescriptor | undefined {',
		'\t\ttry {',
		'\t\t\tconst asset = resolveAsset(uuid);',
		'\t\t\treturn Object.freeze({ uuid: asset.uuid, kind: asset.kind, resource: asset.url });',
		'\t\t} catch (error) {',
		'\t\t\tif (error instanceof AssetResolveError) {',
		'\t\t\t\treturn undefined;',
		'\t\t\t}',
		'\t\t\tthrow error;',
		'\t\t}',
		'\t},',
		'});',
		'',
		'/** The values an Application Renderer receives: the state value of an address input, the resolveAsset descriptor of an Asset input. */',
		'function applicationValues(inputs: RendererInputs): Readonly<Record<string, unknown>> {',
		'\tconst values: Record<string, unknown> = {};',
		'\tfor (const name of Object.keys(inputs)) {',
		'\t\tconst input = inputs[name];',
		'\t\tvalues[name] = hasOwn(input, \'asset_uuid\') ? resolveAsset((input as { readonly asset_uuid: string }).asset_uuid) : (input as { readonly value: unknown }).value;',
		'\t}',
		'\treturn Object.freeze(values);',
		'}',
		'',
		'function applicationPresentation(executor: string, Component: RendererComponent): ICoreRendererPresentation<Readonly<Record<string, unknown>>> {',
		'\tfunction ApplicationRenderer({ binding_uuid, projection, placement }: IRendererPresentationProps<Readonly<Record<string, unknown>>>): ReactElement {',
		'\t\tconst binding = rendererBindings.find(candidate => candidate.uuid === binding_uuid)!;',
		'\t\treturn (',
		'\t\t\t<RendererElement binding_uuid={binding_uuid} executor={executor} placement={placement} visible={true}>',
		'\t\t\t\t<Component renderer={rendererOf(binding)!} binding={binding} values={projection} />',
		'\t\t\t</RendererElement>',
		'\t\t);',
		'\t}',
		'\treturn Object.freeze({ executor, projection: Object.freeze({ executor, project: (inputs: RendererInputs) => applicationValues(inputs) }), Component: ApplicationRenderer });',
		'}',
		'',
		'/** Every Presentation fails the Projection of a Binding whose address is not in the Runtime State. */',
		'function guarded(presentation: ICoreRendererPresentation<unknown>): ICoreRendererPresentation<unknown> {',
		'\treturn Object.freeze({',
		'\t\t...presentation,',
		'\t\tprojection: Object.freeze({',
		'\t\t\texecutor: presentation.projection.executor,',
		'\t\t\tproject: (inputs: RendererInputs, host: IRendererProjectionHost) => {',
		'\t\t\t\tconst unresolved = unresolvedOf(inputs);',
		'\t\t\t\tif (unresolved) {',
		'\t\t\t\t\tthrow new Error(unresolved.reason);',
		'\t\t\t\t}',
		'\t\t\t\treturn presentation.projection.project(inputs, host);',
		'\t\t\t},',
		'\t\t}),',
		'\t});',
		'}',
		'',
		'/**',
		' * The Renderer configuration (executor -> Presentation): the Core Renderers and the Application Renderers. An Application',
		' * registration of a Core executor throws RendererRegistrationError (no implicit override or precedence).',
		' */',
		'export function createRendererPresentations(application: Readonly<Record<string, RendererComponent>> = applicationRendererComponents): RendererPresentations {',
		'\tconst registered = Object.keys(application).filter(executor => hasOwn(application, executor)).sort();',
		'\tconst conflicts = registered.filter(executor => coreRendererExecutors.includes(executor));',
		'\tif (conflicts.length > 0) {',
		'\t\tthrow new RendererRegistrationError(conflicts);',
		'\t}',
		'\tconst presentations: Record<string, ICoreRendererPresentation<unknown>> = {};',
		'\tfor (const executor of Object.keys(coreRendererPresentations)) {',
		'\t\tpresentations[executor] = guarded(coreRendererPresentations[executor]);',
		'\t}',
		'\tfor (const executor of registered) {',
		'\t\tpresentations[executor] = guarded(applicationPresentation(executor, application[executor]) as ICoreRendererPresentation<unknown>);',
		'\t}',
		'\treturn Object.freeze(presentations);',
		'}',
		'',
		'/** The Runtime State a Renderer reads (the Frontend Runtime Host `state`). */',
		'export interface RendererRuntimeState {',
		'\treadonly entities: readonly { readonly table_uuid: string; readonly row_uuid: string; readonly properties: Readonly<Record<string, unknown>> }[];',
		'}',
		'',
		'/** Renderer State: each Renderer Binding with its inputs read from the Runtime State (address -> { value }, Asset -> { asset_uuid }). */',
		'export function rendererCanvasItems(state: RendererRuntimeState): readonly IRendererCanvasItem[] {',
		'\tconst rows = new Map(state.entities.map(entity => [lower(entity.row_uuid), entity]));',
		'\treturn rendererBindings.map(binding => {',
		'\t\tconst inputs: Record<string, RendererInput> = {};',
		'\t\tfor (const name of Object.keys(binding.bindings)) {',
		'\t\t\tconst bound = binding.bindings[name];',
		'\t\t\tconst address = bound.address;',
		'\t\t\tif (bound.asset_uuid !== undefined) {',
		'\t\t\t\tinputs[name] = { asset_uuid: bound.asset_uuid };',
		'\t\t\t} else if (address) {',
		'\t\t\t\tconst entity = rows.get(lower(address.row_uuid));',
		'\t\t\t\tinputs[name] = entity && hasOwn(entity.properties, lower(address.column_uuid))',
		'\t\t\t\t\t? { value: entity.properties[lower(address.column_uuid)] }',
		'\t\t\t\t\t: new UnresolvedAddress(`input \'${name}\' address ${address.table_uuid}/${address.row_uuid}/${address.column_uuid} is not in the Runtime State`) as unknown as RendererInput;',
		'\t\t\t}',
		'\t\t}',
		'\t\treturn { binding_uuid: binding.uuid, executor: rendererOf(binding)?.executor ?? \'\', inputs };',
		'\t});',
		'}',
		'',
		'/** The Frontend Runtime Host a Renderer Canvas draws (ui/lib/function-runtime.ts FrontendRuntimeHost). */',
		'export interface RendererCanvasHost {',
		'\treadonly state: RendererRuntimeState;',
		'\tonFrame(listener: (event: unknown) => void): () => void;',
		'}',
		'',
		'export interface RendererCanvasProps {',
		'\treadonly host: RendererCanvasHost;',
		'\t/** onRendererError(binding uuid, executor, reason): Projection failure / Resolve failure / registration conflict (binding uuid \'\'). */',
		'\treadonly onRendererError?: RendererErrorListener;',
		'}',
		'',
		'type RendererConfiguration = { readonly presentations: RendererPresentations; readonly error?: undefined } | { readonly presentations?: undefined; readonly error: RendererRegistrationError };',
		'',
		'/**',
		' * RendererCanvas (31. Application Contract): draws the Frontend Runtime Host state and redraws on every frame completion. Errors',
		' * are notified to the Application (ui/application/renderers `onRendererError`) and to the onRendererError prop.',
		' */',
		'export function RendererCanvas({ host, onRendererError }: RendererCanvasProps): ReactElement {',
		'\tconst [state, setState] = useState<RendererRuntimeState>(() => host.state);',
		'\tuseEffect(() => {',
		'\t\tsetState(host.state);',
		'\t\treturn host.onFrame(() => setState(host.state));',
		'\t}, [host]);',
		'\tconst listener = useRef(onRendererError);',
		'\tlistener.current = onRendererError;',
		'\tconst notify: RendererErrorListener = (binding_uuid, executor, reason) => {',
		'\t\tapplicationRendererErrorHandler?.(binding_uuid, executor, reason);',
		'\t\tlistener.current?.(binding_uuid, executor, reason);',
		'\t};',
		'\tconst configuration = useMemo((): RendererConfiguration => {',
		'\t\ttry {',
		'\t\t\treturn { presentations: createRendererPresentations() };',
		'\t\t} catch (error) {',
		'\t\t\tif (error instanceof RendererRegistrationError) {',
		'\t\t\t\treturn { error };',
		'\t\t\t}',
		'\t\t\tthrow error;',
		'\t\t}',
		'\t}, []);',
		'\tuseEffect(() => {',
		'\t\tif (configuration.error) {',
		'\t\t\tfor (const executor of configuration.error.executors) {',
		'\t\t\t\tnotify(\'\', executor, configuration.error.message);',
		'\t\t\t}',
		'\t\t}',
		'\t}, [configuration]);',
		'\tif (configuration.error) {',
		'\t\treturn (',
		'\t\t\t<div role={\'alert\'} data-pae-renderer-error={configuration.error.message} data-pae-renderer-registration-error={configuration.error.executors.join(\' \')}>',
		'\t\t\t\t{configuration.error.message}',
		'\t\t\t</div>',
		'\t\t);',
		'\t}',
		'\treturn <LibraryRendererCanvas items={rendererCanvasItems(state)} presentations={configuration.presentations} host={rendererProjectionHost} onRendererError={notify} />;',
		'}',
		'',
	];
	return lines.join('\n');
}

/**
 * `ui/app/page.tsx`: with Renderer Bindings, a client component that Loads the Frontend Runtime Host (Initial State read once) and
 * draws its RendererCanvas; the Application routes nav is kept. Without Renderer Bindings, the nav only.
 */
export function serializeUiPage(hasRendererBindings: boolean): string {
	const nav = [
		'\t\t\t{applicationRoutes.length > 0 && (',
		'\t\t\t\t<nav>',
		'\t\t\t\t\t<ul>{applicationRoutes.map(route => <li key={route}><a href={route}>{route}</a></li>)}</ul>',
		'\t\t\t\t</nav>',
		'\t\t\t)}',
	];
	if (!hasRendererBindings) {
		return [
			'// Generated by the Build (App Editer.md 31. Renderer Library Integration). Do not edit.',
			`import { applicationRoutes } from '../lib/application';`,
			'',
			'// The Application has no Renderer Binding: the page lists the Application routes.',
			'export default function Page() {',
			'\treturn (',
			'\t\t<main>',
			...nav,
			'\t\t</main>',
			'\t);',
			'}',
			'',
		].join('\n');
	}
	return [
		`'use client';`,
		'',
		'// Generated by the Build (App Editer.md 31. Renderer Library Integration). Do not edit.',
		'// Runtime State -> Renderer: the Frontend Runtime Host is Loaded once (Initial State from the Table read API) and the Renderer',
		'// Canvas draws its state, redrawn on every frame completion. The Application starts / steps frames through the Host contract.',
		`import { useEffect, useState } from 'react';`,
		`import { applicationRoutes } from '../lib/application';`,
		`import { loadFrontendRuntime, type FrontendRuntimeHost } from '../lib/function-runtime';`,
		`import { RendererCanvas } from '../lib/renderers';`,
		'',
		'export default function Page() {',
		'\tconst [host, setHost] = useState<FrontendRuntimeHost>();',
		'\tconst [error, setError] = useState<string>();',
		'\tuseEffect(() => {',
		'\t\tlet active = true;',
		'\t\tloadFrontendRuntime().then(',
		'\t\t\tloaded => { if (active) { setHost(loaded); } },',
		'\t\t\treason => { if (active) { setError(reason instanceof Error ? reason.message : String(reason)); } },',
		'\t\t);',
		'\t\treturn () => { active = false; };',
		'\t}, []);',
		'\treturn (',
		'\t\t<main>',
		...nav,
		'\t\t\t{error !== undefined',
		'\t\t\t\t? <p role="alert" data-pae-runtime-error={error}>{error}</p>',
		'\t\t\t\t: host ? <RendererCanvas host={host} /> : <p data-pae-runtime-loading="">Loading</p>}',
		'\t\t</main>',
		'\t);',
		'}',
		'',
	].join('\n');
}

// #endregion
