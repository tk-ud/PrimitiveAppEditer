/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Build / Export Configuration surface model (build.deploy)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (13. Export / Build Configuration)
 *  docs/primitive-app-editor/Deploy Configuration.md (4. UI / Registrar Integration)
 *--------------------------------------------------------------------------------------------*/

import { persistenceBuildLogNotes } from './primitiveLibraryIntegration.js';
import { rendererBuildLogNotes } from './rendererLibraryIntegration.js';
import { ApplicationDependencyDeclarationError, DependencyOrigin, IDependencyListing, listApplicationDependencies } from './applicationDependencies.js';
import { BuildValidationError, BuildValidationStage, buildTargetRuntimeStorageTargets, createBuildConfiguration, IBuildAuthoringData, IBuildLibraryVersions, resolveApplicationDependencies, validateLibraryVersions } from './buildValidation.js';
import {
	applyBuildConfigurationChange, BuildConfigurationItemKind, buildConfigurationInput, buildConfigurationInventory, IBuildConfigurationSource, IBuildConfigurationValue, initialBuildConfiguration, InMemoryBuildConfigurationSource,
} from './buildConfigurationPersistence.js';
import {
	DeployHost, DeployTemplateOrigin, DeployValidationError, DEPLOY_COMPOSE_FILE, IDeployScaffoldFile, IDeployTemplate, IDeployTemplateRegistry, projectDeployScaffold,
} from './deployProjection.js';
import { localize } from '../../../../nls.js';
import { getRegistryDisplayText, normalizeRegistryUuid } from './registryIdentity.js';
import { ISchemaRelease } from './schemaRelease.js';

/**
 * The Build / Export Configuration Surface is Derived UI state: a draft of the Build Configuration
 * (Build / Export Selection) plus the Deploy Selection (`template_id` / `host`). It never writes to the
 * Registry / Raw Data / Binding, and it never runs a generated file. The Editor Area tab of this surface
 * is one per project (a fixed tab identity), so the Workbench reuses it.
 */
export const buildExportTabUuid = '00000000-0000-0000-0000-000000000002';

/** Working Directory prefixes that classify the files the Build can include. */
const FUNCTIONS_PREFIX = 'functions/';
const SCRIPTS_PREFIX = 'scripts/';
const CONFIG_PREFIX = 'config/';

export const enum BuildItemState {
	Included = 'Included',
	/** Not selected / explicitly excluded: never exported to the Production Application Seed. */
	Excluded = 'Excluded',
}

export interface IBuildChecklistItem {
	/** Item identity (`table_registry.uuid`, `asset.uuid`, Row uuid or Working Directory path). */
	readonly id: string;
	readonly label: string;
	readonly state: BuildItemState;
	/**
	 * A default-valued item (App Editer 31 default_items): given its value by Reconcile and not yet selected by the user.
	 * Decided by default_items only, never inferred from the state.
	 */
	readonly default?: true;
}

/**
 * A Build / Export Surface checklist. `marker` is the kind-fixed UI Marker (Editor UI 19): one per Surface,
 * never per item. Item identity is `IBuildChecklistItem.id` (rendered as `data-pae-item`). `groups` splits a
 * checklist by Raw Data table: each group is identified by the table uuid, not by a Marker.
 */
export interface IBuildChecklistSection {
	readonly marker: string;
	readonly title: string;
	readonly items: readonly IBuildChecklistItem[];
	readonly groups?: readonly { readonly id: string; readonly title: string; readonly items: readonly IBuildChecklistItem[] }[];
}

/** A Build Target / Runtime-Storage Target as displayed: read-only when one is resolvable, a select when two or more. */
export interface IBuildTargetDisplay {
	readonly value: string;
	/** The resolvable Targets; the select candidates when `selectable`. */
	readonly choices: readonly string[];
	readonly selectable: boolean;
}

/**
 * The DOM structure of the checklists / Target controls as data, so the Marker / Item Identity regulation
 * (Editor UI 19) is verifiable without a DOM. The browser layer mounts it one to one and only attaches the
 * listeners named by `action`.
 */
export interface IBuildSurfaceNode {
	readonly tag: string;
	readonly attrs?: Readonly<Record<string, string | boolean>>;
	readonly text?: string;
	readonly children?: readonly IBuildSurfaceNode[];
	/**
	 * `toggle`: a checkbox of `id` in `marker`'s list; `select-target`: a Target select of `marker`; `input`: a text
	 * input of `id` (its value on change); `click`: a button of `marker`.
	 */
	readonly action?:
	| { readonly kind: 'toggle'; readonly marker: string; readonly id: string }
	| { readonly kind: 'select-target'; readonly marker: string }
	| { readonly kind: 'input'; readonly marker: string; readonly id: string }
	| { readonly kind: 'click'; readonly marker: string };
}

const EXCLUDED_HINT = localize('primitiveAppEditor.build.excludedHint', "Not exported to the Production Application. Select it to include it.");
const DEFAULT_HINT = localize('primitiveAppEditor.build.defaultHint', "Default value: this item appeared after the Build Configuration was saved and you have not selected it yet.");

function stateTitle(item: IBuildChecklistItem): string {
	const hints = [item.state === BuildItemState.Excluded ? EXCLUDED_HINT : '', item.default ? DEFAULT_HINT : ''].filter(hint => hint.length > 0);
	return hints.join(' ');
}

/**
 * A checklist item. Its per-item Controls carry the kind Marker and the item's Item Identity themselves
 * (Editor UI 19): `<section>.toggle` / `<section>.state` + `data-pae-item`, so GUI verification can address a
 * Control of one item. `data-pae-state` is a read-only reflection of the displayed state, not its Authority;
 * `data-pae-default` marks exactly the default-valued items (App Editer 31 default_items).
 */
function itemNodes(sectionMarker: string, items: readonly IBuildChecklistItem[], disabled: boolean): IBuildSurfaceNode {
	return {
		tag: 'ul',
		children: items.map((item): IBuildSurfaceNode => ({
			tag: 'li',
			attrs: { 'data-pae-marker': `${sectionMarker}.item`, 'data-pae-item': item.id },
			children: [{
				tag: 'label',
				children: [
					{ tag: 'input', attrs: { type: 'checkbox', checked: item.state === BuildItemState.Included, ...(disabled ? { disabled: true } : {}), 'data-pae-marker': `${sectionMarker}.toggle`, 'data-pae-item': item.id }, action: { kind: 'toggle', marker: sectionMarker, id: item.id } },
					{ tag: 'span', text: ` ${item.label} ` },
					{ tag: 'span', attrs: { class: 'pae-badge', 'data-pae-marker': `${sectionMarker}.state`, 'data-pae-item': item.id, 'data-pae-state': item.state, ...(item.default ? { 'data-pae-default': 'true' } : {}), title: stateTitle(item) }, text: item.state },
				],
			}],
		})),
	};
}

/** One kind-fixed Marker per checklist; item / table identity is `data-pae-item`, never a Marker. `disabled`: an invalid file. */
export function checklistSurfaceNodes(section: IBuildChecklistSection, disabled = false): readonly IBuildSurfaceNode[] {
	const title: IBuildSurfaceNode = { tag: 'h3', text: section.title };
	const groups = section.groups;
	if (groups ? groups.length === 0 : section.items.length === 0) {
		return [title, { tag: 'div', attrs: { class: 'pae-empty' }, text: localize('primitiveAppEditor.build.none', "None") }];
	}
	const children = groups
		? groups.map((group): IBuildSurfaceNode => ({ tag: 'div', attrs: { 'data-pae-item': group.id }, children: [{ tag: 'h4', text: group.title }, itemNodes(section.marker, group.items, disabled)] }))
		: [itemNodes(section.marker, section.items, disabled)];
	return [title, { tag: 'div', attrs: { 'data-pae-marker': section.marker }, children }];
}

/** Build Validation diagnostics: one kind-fixed `build.export.diagnostic` Marker per diagnostic entry (Editor UI 13 / 19). */
export function diagnosticSurfaceNodes(diagnostics: readonly string[]): readonly IBuildSurfaceNode[] {
	return diagnostics.map(diagnostic => ({ tag: 'div', attrs: { class: 'pae-error', 'data-pae-marker': 'build.export.diagnostic' }, text: diagnostic }));
}

/**
 * The integrated dependency list of the Build Validation result (Editor UI 13, App Editer 31. Application Dependency
 * Declaration), read-only: one kind-fixed `build.export.dependencies` Marker for the list and `build.export.dependency`
 * per entry with Item Identity `<ecosystem>:<name>`. `data-pae-state` reflects the origin (generated / declared) and,
 * on the list, whether the declaration is selected.
 */
export function dependencySurfaceNodes(report: IBuildDependencyReport): readonly IBuildSurfaceNode[] {
	const origin = (entry: IDependencyListing) => entry.origin === DependencyOrigin.Generated
		? localize('primitiveAppEditor.build.dependencyGenerated', "generated")
		: localize('primitiveAppEditor.build.dependencyDeclared', "declared");
	const children: IBuildSurfaceNode[] = [];
	if (report.declarationNotSelected) {
		children.push({ tag: 'p', attrs: { class: 'pae-empty' }, text: localize('primitiveAppEditor.build.dependencyNotSelected', "The dependency declaration (config/application.dependencies.json) is not selected.") });
	}
	children.push({
		tag: 'ul',
		children: report.entries.map((entry): IBuildSurfaceNode => ({
			tag: 'li',
			attrs: { 'data-pae-marker': 'build.export.dependency', 'data-pae-item': `${entry.ecosystem}:${entry.name}`, 'data-pae-state': entry.origin },
			text: [entry.ecosystem, entry.section, `${entry.name} ${entry.version}`, origin(entry)].filter(part => part !== undefined).join(' · '),
		})),
	});
	return [
		{ tag: 'h4', text: localize('primitiveAppEditor.build.dependencies', "Dependencies") },
		{ tag: 'div', attrs: { 'data-pae-marker': 'build.export.dependencies', 'data-pae-state': report.declarationNotSelected ? 'declaration-not-selected' : 'integrated' }, children },
	];
}

/**
 * The integrated Library versions of the Build Validation result (App Editer 31. Library Version Integration), read-only: one
 * kind-fixed `build.export.libraries` Marker, whose `data-pae-state` reflects whether the Library Lock is selected, and
 * `build.export.library` per Contract / Library with its id as Item Identity.
 */
export function librarySurfaceNodes(versions: IBuildLibraryVersions): readonly IBuildSurfaceNode[] {
	const note = versions.lockSelected
		? localize('primitiveAppEditor.build.libraryLockSelected', "The Library Lock (config/library.lock.json) matches the bundled versions.")
		: localize('primitiveAppEditor.build.libraryLockNotSelected', "The Library Lock (config/library.lock.json) is not selected (the bundled versions are used).");
	return [
		{ tag: 'h4', text: localize('primitiveAppEditor.build.libraries', "Libraries") },
		{
			tag: 'div',
			attrs: { 'data-pae-marker': 'build.export.libraries', 'data-pae-state': versions.lockSelected ? 'lock-selected' : 'lock-not-selected' },
			children: [
				{ tag: 'p', attrs: { class: 'pae-empty' }, text: note },
				{
					tag: 'ul',
					children: [...versions.contracts, ...versions.libraries].map(([id, { version }]): IBuildSurfaceNode => ({
						tag: 'li', attrs: { 'data-pae-marker': 'build.export.library', 'data-pae-item': id }, text: `${id} ${version}`,
					})),
				},
			],
		},
	];
}

/** Build Target / Runtime-Storage Target: read-only identifier for one resolvable Target, a select for two or more. */
export function targetSurfaceNodes(marker: string, title: string, display: IBuildTargetDisplay): readonly IBuildSurfaceNode[] {
	const heading: IBuildSurfaceNode = { tag: 'h3', text: title };
	if (!display.selectable) {
		return [heading, { tag: 'p', attrs: { 'data-pae-marker': marker }, text: display.value }];
	}
	return [heading, {
		tag: 'select',
		attrs: { 'data-pae-marker': marker },
		action: { kind: 'select-target', marker },
		children: display.choices.map(choice => ({ tag: 'option', attrs: { value: choice, selected: choice === display.value }, text: choice })),
	}];
}

export interface IBuildSeedTable extends IBuildChecklistItem {
	readonly rows: readonly IBuildChecklistItem[];
}

/** The Deploy Template as listed in the Surface. */
export interface IDeployTemplateChoice {
	readonly id: string;
	readonly label: string;
	readonly description: string;
	readonly origin: DeployTemplateOrigin;
	readonly selected: boolean;
}

/** One Registry entry for Discovery (Primary Side Bar). Invalid entries are listed with the diagnostic and are never selectable. */
export interface IDeployTemplateListing {
	readonly id: string;
	readonly origin: DeployTemplateOrigin;
	readonly valid: boolean;
	readonly label: string;
	readonly diagnostic?: string;
}

export function listDeployTemplates(registry: IDeployTemplateRegistry): readonly IDeployTemplateListing[] {
	return Object.freeze(registry.entries.map(entry => Object.freeze({
		id: entry.id,
		origin: entry.origin,
		valid: entry.valid,
		label: entry.template?.label ?? entry.id,
		diagnostic: entry.diagnostic,
	})));
}

/** The supplementary information of a Deploy Template as the Inspector (Secondary Side Bar) shows it. Read-only. */
export interface IDeployTemplateInspectorView {
	readonly header: string;
	readonly origin: DeployTemplateOrigin;
	readonly valid: boolean;
	/** Label / value pairs of the Template's declared values; empty for an Invalid Template. */
	readonly rows: readonly (readonly [string, string])[];
	/** An Invalid Template's diagnostic. */
	readonly diagnostic?: string;
}

/** Supplementary information of the selected Deploy Template; `undefined` when the id is not in the Registry. */
export function createDeployTemplateInspectorView(registry: IDeployTemplateRegistry, templateId: string, referencedBySelection = false): IDeployTemplateInspectorView | undefined {
	const entry = registry.resolve(templateId);
	if (!entry) {
		return undefined;
	}
	const template = entry.valid ? entry.template : undefined;
	if (!template) {
		return Object.freeze({ header: entry.id, origin: entry.origin, valid: false, rows: Object.freeze([]), diagnostic: entry.diagnostic });
	}
	const rows: (readonly [string, string])[] = [
		[localize('primitiveAppEditor.inspector.template.id', "Template ID"), template.id],
		[localize('primitiveAppEditor.inspector.template.description', "Description"), template.description],
		[localize('primitiveAppEditor.inspector.template.provider', "Provider"), template.provider],
		[localize('primitiveAppEditor.inspector.template.hosts', "Supported hosts"), template.supported_hosts.join(', ')],
		[localize('primitiveAppEditor.inspector.template.targets', "Compatible build targets"), template.compatible_build_targets.join(', ')],
		[localize('primitiveAppEditor.inspector.template.api', "API port"), `${template.services.api.host_port} → ${template.services.api.internal_port}`],
		[localize('primitiveAppEditor.inspector.template.ui', "UI port"), `${template.services.ui.host_port} → ${template.services.ui.internal_port}`],
		[localize('primitiveAppEditor.inspector.template.database', "Database"), `${template.services.database.image} · ${template.services.database.data_volume}`],
		[localize('primitiveAppEditor.inspector.template.selection', "Referenced by Selection"), referencedBySelection ? localize('primitiveAppEditor.inspector.template.selectionYes', "Yes (Build / Export Configuration)") : localize('primitiveAppEditor.inspector.template.selectionNo', "No")],
	];
	return Object.freeze({ header: template.label, origin: entry.origin, valid: true, rows: Object.freeze(rows.map(row => Object.freeze(row))) });
}

/**
 * The Deploy Template the Inspector shows for the current Deploy Template selection, or `undefined` when none is
 * selected (or it is not in the Registry). "Referenced by Selection" is judged from the Service Selection only
 * (Deploy Configuration 3.3): never from the Surface Model, the select DOM value or the selection argument.
 */
export function resolveDeployTemplateInspectorView(templateId: string | undefined, registry: IDeployTemplateRegistry, selection: { isBuildDeploySelectionReferenced(templateId: string): boolean }): IDeployTemplateInspectorView | undefined {
	return templateId !== undefined ? createDeployTemplateInspectorView(registry, templateId, selection.isBuildDeploySelectionReferenced(templateId)) : undefined;
}

/** The integrated dependency list of the Build Validation result (App Editer 31. Application Dependency Declaration). */
export interface IBuildDependencyReport {
	/** Generated then declared per ecosystem / section, in output order. */
	readonly entries: readonly IDependencyListing[];
	/** The declaration exists but `include.config` does not select it: it is not integrated. */
	readonly declarationNotSelected: boolean;
}

export interface IBuildValidationReport {
	readonly valid: boolean;
	/** The failed stage, when a Build Validation stage rejected. */
	readonly stage?: string;
	readonly diagnostics: readonly string[];
	/** The integrated dependency list; absent when the Build Configuration or the declaration is rejected. */
	readonly dependencies?: IBuildDependencyReport;
	/** The integrated Library versions; absent when the Build Configuration or the Library Lock is rejected. */
	readonly libraries?: IBuildLibraryVersions;
}

/** A generated file of the plan (Application Output projection or Scaffold). */
export interface IBuildExportGeneratedFile {
	/** Working Directory relative path, under `output_path`. */
	readonly path: string;
	readonly content: string;
	/** Scaffold files are never overwritten; the other Application Output files are Derived and regenerated. */
	readonly scaffold: boolean;
}

/**
 * A hand-written Application code file of the plan (App Editer.md 31. Application Code Integration): copied from its
 * Working Directory `source` (the Authority, only read) on every Build / Export, so a re-Export re-integrates it.
 */
export interface IBuildExportApplicationCodeFile {
	/** Working Directory relative path, under `output_path`. */
	readonly path: string;
	/** Working Directory relative path of the Application code. */
	readonly source: string;
	readonly scaffold: false;
}

/**
 * An Asset Resource of the plan (App Editer.md 31. Asset Resource Integration): the exact bytes the Build read from the
 * selected Asset's `source` and hashed into the Asset Manifest, written byte for byte (Derived, regenerated).
 */
export interface IBuildExportAssetFile {
	/** Working Directory relative path, under `output_path`. */
	readonly path: string;
	readonly bytes: Uint8Array;
	readonly scaffold: false;
}

export type IBuildExportPlanFile = IBuildExportGeneratedFile | IBuildExportApplicationCodeFile | IBuildExportAssetFile;

export function isBuildExportApplicationCodeFile(file: IBuildExportPlanFile): file is IBuildExportApplicationCodeFile {
	return 'source' in file;
}

export function isBuildExportAssetFile(file: IBuildExportPlanFile): file is IBuildExportAssetFile {
	return 'bytes' in file;
}

export interface IBuildExportPreview {
	readonly valid: boolean;
	readonly report: IBuildValidationReport;
	/** Scaffold files with the adopted names (after collision avoidance), sorted by path. Empty until valid. */
	readonly scaffoldFiles: readonly IDeployScaffoldFile[];
	/** Every file the Build / Export writes (Application Output + Scaffold), relative to the Working Directory. */
	readonly plan: readonly IBuildExportPlanFile[];
	/** The launch command the Editor shows but never executes, e.g. `docker compose -f compose-001.yml up -d`. */
	readonly startCommand: string | undefined;
	/** Notes the Build writes to the Build Log (31. Persistence Host: the Persistence Scope mode; 31. Renderer Library Integration: Application Renderer executors). Empty until valid. */
	readonly buildLog: readonly string[];
}

function sortedUnique(values: readonly string[]): string[] {
	return [...new Set(values)].sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
}

function state(included: boolean): BuildItemState {
	return included ? BuildItemState.Included : BuildItemState.Excluded;
}

function joinOutput(outputPath: string, path: string): string {
	return `${outputPath.replace(/\/+$/, '')}/${path}`;
}

/** The Compose launch guidance for the adopted Compose file name. */
export function composeStartCommand(composeFile: string): string {
	return `docker compose -f ${composeFile} up -d`;
}

function invalid(stage: string | undefined, diagnostics: readonly string[], lists: Pick<IBuildValidationReport, 'dependencies' | 'libraries'> = {}): IBuildExportPreview {
	return Object.freeze({
		valid: false,
		report: Object.freeze({ valid: false, stage, diagnostics: Object.freeze([...diagnostics]), ...lists }),
		scaffoldFiles: Object.freeze([]),
		plan: Object.freeze([]),
		startCommand: undefined,
		buildLog: Object.freeze([]),
	});
}

/** The current Deploy Selection (`template_id` / `host`); `templateId` `undefined` is "not selected". */
export interface IDeploySelection {
	readonly templateId: string | undefined;
	readonly host: DeployHost;
}

/**
 * Holder of the Deploy Selection for the lifetime of the open Project (Deploy Configuration 3.3). It is the only
 * source of "Referenced by Selection"; the Surface Model restores from it and writes changes back.
 */
export class DeploySelectionHolder {

	private selection: IDeploySelection = Object.freeze({ templateId: undefined, host: DeployHost.Linux });

	get(): IDeploySelection {
		return this.selection;
	}

	set(selection: IDeploySelection): void {
		this.selection = Object.freeze({ templateId: selection.templateId, host: selection.host });
	}

	/** Project switch / Close: back to "not selected". */
	reset(): void {
		this.set({ templateId: undefined, host: DeployHost.Linux });
	}

	/**
	 * Applies a Project Open state change through `views`; a Project switch / Close (views reset) also clears the
	 * Selection, while a re-Ready of the same Project keeps it. Returns whether the Project state was reset.
	 */
	applyProjectState(views: { applyProjectState(ready: boolean, project: string | undefined): boolean }, ready: boolean, project: string | undefined): boolean {
		const reset = views.applyProjectState(ready, project);
		if (reset) {
			this.reset();
		}
		return reset;
	}

	/** True only when the Selection is exactly this Template id. */
	isReferenced(templateId: string): boolean {
		return this.selection.templateId === templateId;
	}
}

export class BuildExportConfigurationModel {

	/**
	 * The Build Configuration the Surface displays and changes. With the Service store it is the Project's held (and
	 * persisted) configuration: the Model never rebuilds the selection from the Authoring Data.
	 */
	readonly source: IBuildConfigurationSource;

	constructor(private readonly authoring: IBuildAuthoringData, private registry: IDeployTemplateRegistry, private readonly targets: ReadonlyMap<string, readonly string[]> = buildTargetRuntimeStorageTargets, initialSelection?: IDeploySelection, source?: IBuildConfigurationSource) {
		if (source) {
			this.source = source;
		} else {
			const initial = initialBuildConfiguration(buildConfigurationInventory(authoring));
			const deploy = initialSelection?.templateId !== undefined ? { template_id: initialSelection.templateId, host: initialSelection.host } : undefined;
			this.source = new InMemoryBuildConfigurationSource(deploy ? applyBuildConfigurationChange(initial, { kind: 'deploy', deploy }) : initial, initialSelection?.host);
		}
	}

	private get value(): IBuildConfigurationValue {
		return this.source.value;
	}

	get buildTarget(): string { return this.value.build_target; }
	get runtimeStorageTarget(): string { return this.value.runtime_storage_target; }
	get outputPath(): string { return this.value.output_path; }
	set outputPath(path: string) { void this.source.change({ kind: 'output-path', path }); }
	get templateId(): string | undefined { return this.value.deploy?.template_id; }
	get host(): DeployHost { return this.source.host; }

	/** The file is rejected (Build Configuration Validate): selection Controls and Build / Export are disabled. */
	get readOnly(): boolean {
		return this.source.error !== undefined;
	}

	// #region Selection (explicit Controls)

	setSeedInclude(include: boolean): Promise<boolean> {
		return this.source.change({ kind: 'seed', include });
	}

	setSeedTable(tableUuid: string, included: boolean): Promise<boolean> {
		return this.source.change({ kind: 'item', item: BuildConfigurationItemKind.RawDataTable, ref: tableUuid, included });
	}

	setRowExcluded(rowUuid: string, excluded: boolean): Promise<boolean> {
		return this.source.change({ kind: 'row', ref: rowUuid, excluded });
	}

	setAsset(assetUuid: string, included: boolean): Promise<boolean> {
		return this.source.change({ kind: 'item', item: BuildConfigurationItemKind.Asset, ref: assetUuid, included });
	}

	setFunction(path: string, included: boolean): Promise<boolean> {
		return this.source.change({ kind: 'item', item: BuildConfigurationItemKind.Function, ref: path, included });
	}

	setScript(path: string, included: boolean): Promise<boolean> {
		return this.source.change({ kind: 'item', item: BuildConfigurationItemKind.Script, ref: path, included });
	}

	setConfig(path: string, included: boolean): Promise<boolean> {
		return this.source.change({ kind: 'item', item: BuildConfigurationItemKind.Config, ref: path, included });
	}

	/**
	 * Replaces the Editor-wide Registry the Surface reads after the Registrar changed it. The Selection is never
	 * rewritten: a Template that is gone or Invalid makes the Selection fail Deploy Validation ("Template unresolved").
	 */
	updateRegistry(registry: IDeployTemplateRegistry): void {
		this.registry = registry;
	}

	/** Selects the Deploy Template (`undefined`: no Deploy). Validation rejects an id that is not a Valid Template. */
	selectTemplate(templateId: string | undefined): Promise<boolean> {
		const host = this.host;
		return this.source.change({ kind: 'deploy', deploy: templateId === undefined ? undefined : { template_id: templateId, host } }, host);
	}

	selectHost(host: DeployHost): Promise<boolean> {
		const templateId = this.templateId;
		return this.source.change({ kind: 'deploy', deploy: templateId === undefined ? undefined : { template_id: templateId, host } }, host);
	}

	// #endregion

	// #region Target (resolved from Build Target and Registry; never a UI-side fixed enumeration)

	/** Build Targets the Build implementation provides. */
	private resolveBuildTargets(): readonly string[] {
		return [...this.targets.keys()];
	}

	private resolveRuntimeStorageTargets(): readonly string[] {
		return this.targets.get(this.buildTarget) ?? [];
	}

	buildTargetDisplay(): IBuildTargetDisplay {
		const choices = this.resolveBuildTargets();
		return Object.freeze({ value: this.buildTarget, choices: Object.freeze(choices), selectable: choices.length >= 2 });
	}

	runtimeStorageTargetDisplay(): IBuildTargetDisplay {
		const choices = this.resolveRuntimeStorageTargets();
		return Object.freeze({ value: this.runtimeStorageTarget, choices: Object.freeze([...choices]), selectable: choices.length >= 2 });
	}

	/** Selects a resolvable Build Target; its Runtime / Storage Target resets to the first one it supports. */
	selectBuildTarget(target: string): Promise<boolean> {
		if (!this.resolveBuildTargets().includes(target)) {
			throw new Error(`Build Target '${target}' is not resolvable`);
		}
		const runtime = this.targets.get(target) ?? [];
		const runtimeStorageTarget = runtime.includes(this.runtimeStorageTarget) ? this.runtimeStorageTarget : runtime[0];
		return this.source.change({ kind: 'targets', buildTarget: target, runtimeStorageTarget });
	}

	selectRuntimeStorageTarget(target: string): Promise<boolean> {
		if (!this.resolveRuntimeStorageTargets().includes(target)) {
			throw new Error(`Runtime / Storage Target '${target}' is not resolvable for Build Target '${this.buildTarget}'`);
		}
		return this.source.change({ kind: 'targets', buildTarget: this.buildTarget, runtimeStorageTarget: target });
	}

	// #endregion

	// #region Views

	/** The checklists in display order, each with one kind-fixed Marker. Raw Data rows are one Marker grouped per table. */
	checklistSections(): readonly IBuildChecklistSection[] {
		const seed = this.seed();
		// Row groups: the included tables the Raw Data lists (a table without a Raw Data entry has no Row to select).
		const withRawData = new Set(this.authoring.rawData.map(data => normalizeRegistryUuid(data.table_uuid)));
		return Object.freeze([
			{ marker: 'build.export.raw-data', title: localize('primitiveAppEditor.build.rawData', "Raw Data tables"), items: seed.tables },
			{
				marker: 'build.export.rows', title: localize('primitiveAppEditor.build.rows', "Raw Data rows"), items: [],
				groups: seed.tables.filter(table => table.state === BuildItemState.Included && withRawData.has(normalizeRegistryUuid(table.id))).map(table => ({ id: table.id, title: table.label, items: table.rows })),
			},
			{ marker: 'build.export.assets', title: localize('primitiveAppEditor.build.assets', "Assets"), items: this.assetItems() },
			{ marker: 'build.export.functions', title: localize('primitiveAppEditor.build.functions', "Functions"), items: this.functionItems() },
			{ marker: 'build.export.scripts', title: localize('primitiveAppEditor.build.scripts', "Scripts"), items: this.scriptItems() },
			{ marker: 'build.export.config', title: localize('primitiveAppEditor.build.config', "Config"), items: this.configItems() },
		].map(section => Object.freeze(section)));
	}

	/**
	 * Every `table_registry` table is a Raw Data table item (also before it has a Row); its Rows come from the Raw
	 * Data. The state is the held configuration's; `default` marks exactly the items recorded in default_items.
	 */
	seed(): { readonly include: boolean; readonly tables: readonly IBuildSeedTable[] } {
		const value = this.value;
		const recorded = value.items[BuildConfigurationItemKind.RawDataTable];
		const excludedRows = new Set(value.exclude_rows);
		const rawData = new Map(this.authoring.rawData.map(data => [normalizeRegistryUuid(data.table_uuid), data]));
		const tables = this.authoring.tables.map((entry): IBuildSeedTable => {
			const uuid = normalizeRegistryUuid(entry.uuid);
			const selected = value.seed_include && recorded.get(uuid) === true;
			return Object.freeze({
				id: entry.uuid,
				label: getRegistryDisplayText(entry),
				state: state(selected),
				...this.defaultMark(BuildConfigurationItemKind.RawDataTable, uuid),
				rows: Object.freeze((rawData.get(uuid)?.rows ?? []).map((row, index) => Object.freeze({
					id: row.uuid,
					label: `Row ${index + 1}`,
					state: state(selected && !excludedRows.has(normalizeRegistryUuid(row.uuid))),
				}))),
			});
		});
		return Object.freeze({ include: value.seed_include, tables: Object.freeze(tables) });
	}

	private defaultMark(kind: BuildConfigurationItemKind, ref: string): { readonly default?: true } {
		return this.source.isDefault(kind, ref) ? { default: true } : {};
	}

	assetItems(): readonly IBuildChecklistItem[] {
		const recorded = this.value.items[BuildConfigurationItemKind.Asset];
		return this.authoring.assets.map(asset => {
			const uuid = normalizeRegistryUuid(asset.uuid);
			return Object.freeze({ id: asset.uuid, label: getRegistryDisplayText(asset), state: state(recorded.get(uuid) === true), ...this.defaultMark(BuildConfigurationItemKind.Asset, uuid) });
		});
	}

	functionItems(): readonly IBuildChecklistItem[] {
		return this.pathItems(FUNCTIONS_PREFIX, BuildConfigurationItemKind.Function);
	}

	scriptItems(): readonly IBuildChecklistItem[] {
		return this.pathItems(SCRIPTS_PREFIX, BuildConfigurationItemKind.Script);
	}

	configItems(): readonly IBuildChecklistItem[] {
		return this.pathItems(CONFIG_PREFIX, BuildConfigurationItemKind.Config);
	}

	private pathItems(prefix: string, kind: BuildConfigurationItemKind): readonly IBuildChecklistItem[] {
		const recorded = this.value.items[kind];
		return sortedUnique(this.authoring.workingDirectoryPaths.filter(path => path.startsWith(prefix)))
			.map(path => Object.freeze({ id: path, label: path, state: state(recorded.get(path) === true), ...this.defaultMark(kind, path) }));
	}

	/** Valid Templates compatible with the Build Target and the chosen host. */
	templateChoices(): readonly IDeployTemplateChoice[] {
		const choices: IDeployTemplateChoice[] = [];
		for (const entry of this.registry.entries) {
			const template = entry.template;
			if (entry.valid && template && this.isCompatible(template)) {
				choices.push(Object.freeze({ id: template.id, label: template.label, description: template.description, origin: entry.origin, selected: template.id === this.templateId }));
			}
		}
		return Object.freeze(choices);
	}

	private isCompatible(template: IDeployTemplate): boolean {
		return template.compatible_build_targets.includes(this.buildTarget) && template.supported_hosts.includes(this.host);
	}

	/** The selected Template's declared values the Surface shows read-only (no parameter Control). */
	selectedTemplate(): IDeployTemplate | undefined {
		const entry = this.templateId ? this.registry.resolve(this.templateId) : undefined;
		return entry?.valid ? entry.template : undefined;
	}

	// #endregion

	/** The Build Configuration input (`build_configuration`) of the current Selection. */
	configuration(): Record<string, unknown> {
		return buildConfigurationInput(this.value);
	}

	/**
	 * The integrated dependency list of the current Selection (generated + the declaration when `include.config`
	 * selects it). Throws ApplicationDependencyDeclarationError for an invalid declaration, BuildValidationError for
	 * an invalid Build Configuration.
	 */
	dependencyReport(): IBuildDependencyReport {
		const dependencies = resolveApplicationDependencies(this.authoring, createBuildConfiguration(this.configuration()));
		return Object.freeze({ entries: listApplicationDependencies(dependencies), declarationNotSelected: dependencies.declarationNotSelected });
	}

	/**
	 * The plan of the current Selection with the Schema Releases as recorded by the Build command (31. PostgreSQL Schema
	 * Migration): the Output's Schema History baseline and `api/Migrations/` include a release appended by this Build.
	 * Throws when the Selection no longer validates (nothing is written).
	 */
	planWithSchemaReleases(schemaReleases: readonly ISchemaRelease[], existingFiles: readonly string[] = []): readonly IBuildExportPlanFile[] {
		const replanned = new BuildExportConfigurationModel({ ...this.authoring, schemaReleases, latestSchemaRelease: schemaReleases.at(-1) }, this.registry, this.targets, undefined, this.source);
		const preview = replanned.preview(existingFiles);
		if (!preview.valid) {
			throw new BuildValidationError(BuildValidationStage.SchemaRelease, preview.report.diagnostics.join('\n'));
		}
		return preview.plan;
	}

	/**
	 * Build Validation + Deploy Validation + Scaffold preview. `existingFiles` lists the files already in the
	 * output directory (relative to `output_path`); the Scaffold adopts unused names and never overwrites.
	 * Nothing is written.
	 */
	preview(existingFiles: readonly string[] = []): IBuildExportPreview {
		const fileError = this.source.error;
		if (fileError) {
			return invalid(BuildValidationStage.BuildConfiguration, [fileError.message]);
		}
		// The dependency list is shown with or without a Deploy Template; a rejection is reported by the Build Validation.
		let dependencies: IBuildDependencyReport | undefined;
		let declarationError: ApplicationDependencyDeclarationError | undefined;
		try {
			dependencies = this.dependencyReport();
		} catch (error) {
			if (error instanceof ApplicationDependencyDeclarationError) {
				declarationError = error;
			}
		}
		// Likewise the Library versions and a rejection of the selected Library Lock.
		let libraries: IBuildLibraryVersions | undefined;
		let libraryError: BuildValidationError | undefined;
		try {
			libraries = validateLibraryVersions(this.authoring, createBuildConfiguration(this.configuration()));
		} catch (error) {
			if (error instanceof BuildValidationError && error.stage === BuildValidationStage.LibraryVersion) {
				libraryError = error;
			}
		}
		const lists = { ...(dependencies ? { dependencies } : {}), ...(libraries ? { libraries } : {}) };
		if (this.templateId === undefined) {
			if (declarationError) {
				return invalid(BuildValidationStage.BuildConfiguration, [new BuildValidationError(BuildValidationStage.BuildConfiguration, declarationError.message).message]);
			}
			return libraryError
				? invalid(libraryError.stage, [libraryError.message], lists)
				: invalid(undefined, ['Select a Deploy Template to validate and Scaffold the deployment.'], lists);
		}
		try {
			const { output, result, scaffold } = projectDeployScaffold(this.authoring, this.configuration(), this.registry, existingFiles);
			const applicationFiles = [...result.webProgram.files, ...result.postgresql.files];
			const plan: IBuildExportPlanFile[] = [
				...applicationFiles.map(file => ({ path: joinOutput(output.output_path, file.path), content: file.content, scaffold: false })),
				...result.webProgram.application.map(file => ({ path: joinOutput(output.output_path, file.path), source: file.source, scaffold: false as const })),
				...result.webProgram.assets.map(file => ({ path: joinOutput(output.output_path, file.path), bytes: file.bytes, scaffold: false as const })),
				...scaffold.files.map(file => ({ path: joinOutput(output.output_path, file.path), content: file.content, scaffold: true })),
			].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
			const compose = scaffold.files.find(file => file.requested === DEPLOY_COMPOSE_FILE);
			return Object.freeze({
				valid: true,
				report: Object.freeze({ valid: true, diagnostics: Object.freeze([]), ...lists }),
				scaffoldFiles: scaffold.files,
				plan: Object.freeze(plan.map(file => Object.freeze(file))),
				startCommand: compose ? composeStartCommand(compose.path) : undefined,
				buildLog: [...persistenceBuildLogNotes(this.authoring.bindings, this.authoring.functions), ...rendererBuildLogNotes(this.authoring.renderers, this.authoring.rendererBindings)],
			});
		} catch (error) {
			if (error instanceof BuildValidationError) {
				return invalid(error.stage, [error.message], error.stage === BuildValidationStage.BuildConfiguration ? {} : lists);
			}
			if (error instanceof DeployValidationError) {
				return invalid('Deploy Validate', [error.message], lists);
			}
			throw error;
		}
	}
}
