/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Build Configuration persistence and selection lifecycle (build.export-configuration-selection-lifecycle)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Build Configuration Persistence),
 *  Editor UI.md (13. Export / Build Configuration), Deploy Configuration.md (3.2 Selection, 3.3 Selection lifetime)
 *--------------------------------------------------------------------------------------------*/

import { Sequencer } from '../../../../base/common/async.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { localize } from '../../../../nls.js';
import { IBuildAuthoringData, normalizeWorkingDirectoryPath, POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE } from './buildValidation.js';
import { DeployHost } from './deployProjection.js';
import { isRegistryUuid, normalizeRegistryUuid } from './registryIdentity.js';

/**
 * The Build Configuration (Build / Export Selection) of the open Project is held by the Service and persisted to
 * `<Project>/build.configuration.json`. Its Authority is the user's selection; the file is its source of truth.
 * Nothing here reads or writes the Registry / Raw Data / Binding (`project.sqlite`).
 */
export const BUILD_CONFIGURATION_FILE = 'build.configuration.json';

/** The Build implementation's default `output_path` of the initial Build Configuration. */
export const DEFAULT_BUILD_OUTPUT_PATH = 'build/output';

/** The kinds of items the file records as include / exclude (a Row is never an item). */
export const enum BuildConfigurationItemKind {
	RawDataTable = 'raw_data_table',
	Asset = 'asset',
	Function = 'function',
	Script = 'script',
	Config = 'config',
}

export const buildConfigurationItemKinds: readonly BuildConfigurationItemKind[] = Object.freeze([
	BuildConfigurationItemKind.RawDataTable,
	BuildConfigurationItemKind.Asset,
	BuildConfigurationItemKind.Function,
	BuildConfigurationItemKind.Script,
	BuildConfigurationItemKind.Config,
]);

/** Working Directory prefix of the path kinds. */
const PATH_PREFIX: Readonly<Record<string, string>> = {
	[BuildConfigurationItemKind.Function]: 'functions/',
	[BuildConfigurationItemKind.Script]: 'scripts/',
	[BuildConfigurationItemKind.Config]: 'config/',
};

function isUuidKind(kind: BuildConfigurationItemKind): boolean {
	return kind === BuildConfigurationItemKind.RawDataTable || kind === BuildConfigurationItemKind.Asset;
}

/** A value per item kind, in {@link buildConfigurationItemKinds} order. */
function perKind<T>(make: (kind: BuildConfigurationItemKind) => T): { readonly [K in BuildConfigurationItemKind]: T } {
	return {
		[BuildConfigurationItemKind.RawDataTable]: make(BuildConfigurationItemKind.RawDataTable),
		[BuildConfigurationItemKind.Asset]: make(BuildConfigurationItemKind.Asset),
		[BuildConfigurationItemKind.Function]: make(BuildConfigurationItemKind.Function),
		[BuildConfigurationItemKind.Script]: make(BuildConfigurationItemKind.Script),
		[BuildConfigurationItemKind.Config]: make(BuildConfigurationItemKind.Config),
	};
}

/** One item: `table_registry.uuid` / `asset.uuid` or a Working Directory relative path. */
export interface IBuildConfigurationItemRef {
	readonly kind: BuildConfigurationItemKind;
	readonly ref: string;
}

function itemKey(kind: BuildConfigurationItemKind, ref: string): string {
	return `${kind}\u0000${ref}`;
}

function compareOrdinal(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

function sortedUnique(values: Iterable<string>): string[] {
	return [...new Set(values)].sort(compareOrdinal);
}

/** The items the current Authoring Data offers, per kind (UUIDs lower-cased, paths normalized, sorted). */
export type IBuildConfigurationInventory = { readonly [K in BuildConfigurationItemKind]: readonly string[] };

/**
 * The inventory of the Authoring Data: every `table_registry` table (a table is a Raw Data table even before it has
 * a Row, so adding / deleting Rows never makes it appear or vanish), every Asset, and the files of functions/ /
 * scripts/ / config/.
 */
export function buildConfigurationInventory(authoring: Pick<IBuildAuthoringData, 'tables' | 'assets' | 'workingDirectoryPaths'>): IBuildConfigurationInventory {
	const paths = (prefix: string) => sortedUnique(authoring.workingDirectoryPaths.filter(path => path.startsWith(prefix)));
	return Object.freeze({
		[BuildConfigurationItemKind.RawDataTable]: Object.freeze(sortedUnique(authoring.tables.map(table => normalizeRegistryUuid(table.uuid)))),
		[BuildConfigurationItemKind.Asset]: Object.freeze(sortedUnique(authoring.assets.map(asset => normalizeRegistryUuid(asset.uuid)))),
		[BuildConfigurationItemKind.Function]: Object.freeze(paths(PATH_PREFIX[BuildConfigurationItemKind.Function])),
		[BuildConfigurationItemKind.Script]: Object.freeze(paths(PATH_PREFIX[BuildConfigurationItemKind.Script])),
		[BuildConfigurationItemKind.Config]: Object.freeze(paths(PATH_PREFIX[BuildConfigurationItemKind.Config])),
	});
}

/** The selected Deploy Template and host (Deploy Configuration 3.2); absent = not selected. */
export interface IBuildConfigurationDeploy {
	readonly template_id: string;
	readonly host: DeployHost;
}

/**
 * The Build Configuration value the Service holds: the minimum contract, every recorded item with its selection
 * (`true` = Included, `false` = Excluded), the Rows excluded from included tables, the default-valued items and the
 * Deploy Selection.
 */
export interface IBuildConfigurationValue {
	readonly build_target: string;
	readonly runtime_storage_target: string;
	readonly output_path: string;
	readonly seed_include: boolean;
	readonly items: { readonly [K in BuildConfigurationItemKind]: ReadonlyMap<string, boolean> };
	readonly exclude_rows: readonly string[];
	/** Sorted by kind, then ref (ordinal). */
	readonly default_items: readonly IBuildConfigurationItemRef[];
	readonly deploy: IBuildConfigurationDeploy | undefined;
}

function freezeValue(value: IBuildConfigurationValue): IBuildConfigurationValue {
	const defaults = [...value.default_items].sort((a, b) => compareOrdinal(a.kind, b.kind) || compareOrdinal(a.ref, b.ref));
	return Object.freeze({
		build_target: value.build_target,
		runtime_storage_target: value.runtime_storage_target,
		output_path: value.output_path,
		seed_include: value.seed_include,
		items: Object.freeze({ ...value.items }),
		exclude_rows: Object.freeze(sortedUnique(value.exclude_rows)),
		default_items: Object.freeze(defaults.map(item => Object.freeze({ kind: item.kind, ref: item.ref }))),
		deploy: value.deploy ? Object.freeze({ template_id: value.deploy.template_id, host: value.deploy.host }) : undefined,
	});
}

/**
 * The initial Build Configuration (unsaved state): decided by the current Authoring Data only. Seed Data included,
 * every Raw Data table / Asset / functions / scripts / config Included, no excluded Row, the default output path, no
 * Deploy Selection and no default-valued item.
 */
export function initialBuildConfiguration(inventory: IBuildConfigurationInventory): IBuildConfigurationValue {
	const items = perKind<ReadonlyMap<string, boolean>>(kind => new Map(inventory[kind].map(ref => [ref, true])));
	return freezeValue({
		build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT,
		runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
		output_path: DEFAULT_BUILD_OUTPUT_PATH,
		seed_include: true,
		items,
		exclude_rows: [],
		default_items: [],
		deploy: undefined,
	});
}

export interface IBuildConfigurationReconcileResult {
	readonly value: IBuildConfigurationValue;
	/** New items given the default value (and recorded in default_items). */
	readonly added: readonly IBuildConfigurationItemRef[];
	/** Items no longer in the Authoring Data, removed from include / exclude / default_items. */
	readonly removed: readonly IBuildConfigurationItemRef[];
}

/**
 * Reconcile of a saved Build Configuration with the Authoring Data: recorded items keep their selection and their
 * default_items record; a new Raw Data table is Excluded and any other new item Included, each recorded in
 * default_items; vanished items leave include / exclude / default_items. Rows are not reconciled.
 */
export function reconcileBuildConfiguration(value: IBuildConfigurationValue, inventory: IBuildConfigurationInventory): IBuildConfigurationReconcileResult {
	const added: IBuildConfigurationItemRef[] = [];
	const removed: IBuildConfigurationItemRef[] = [];
	const gone = new Set<string>();
	const items = perKind<ReadonlyMap<string, boolean>>(kind => {
		const present = new Set(inventory[kind]);
		const next = new Map<string, boolean>();
		for (const [ref, included] of value.items[kind]) {
			if (present.has(ref)) {
				next.set(ref, included);
			} else {
				removed.push({ kind, ref });
				gone.add(itemKey(kind, ref));
			}
		}
		for (const ref of inventory[kind]) {
			if (!next.has(ref)) {
				next.set(ref, kind !== BuildConfigurationItemKind.RawDataTable);
				added.push({ kind, ref });
			}
		}
		return next;
	});
	const default_items = [...value.default_items.filter(item => !gone.has(itemKey(item.kind, item.ref))), ...added];
	return Object.freeze({
		value: freezeValue({ ...value, items, default_items }),
		added: Object.freeze(added),
		removed: Object.freeze(removed),
	});
}

/** A user selection change on the Surface. */
export type IBuildConfigurationChange =
	| { readonly kind: 'item'; readonly item: BuildConfigurationItemKind; readonly ref: string; readonly included: boolean }
	| { readonly kind: 'seed'; readonly include: boolean }
	| { readonly kind: 'row'; readonly ref: string; readonly excluded: boolean }
	| { readonly kind: 'output-path'; readonly path: string }
	| { readonly kind: 'targets'; readonly buildTarget: string; readonly runtimeStorageTarget: string }
	| { readonly kind: 'deploy'; readonly deploy: IBuildConfigurationDeploy | undefined };

/** Applies a user change; the changed item leaves default_items (it is explicit even when set back to the default value). */
export function applyBuildConfigurationChange(value: IBuildConfigurationValue, change: IBuildConfigurationChange): IBuildConfigurationValue {
	switch (change.kind) {
		case 'item': {
			const ref = isUuidKind(change.item) ? normalizeRegistryUuid(change.ref) : change.ref;
			const items = { ...value.items, [change.item]: new Map([...value.items[change.item], [ref, change.included]]) };
			return freezeValue({ ...value, items, default_items: value.default_items.filter(item => item.kind !== change.item || item.ref !== ref) });
		}
		case 'seed':
			return freezeValue({ ...value, seed_include: change.include });
		case 'row': {
			const ref = normalizeRegistryUuid(change.ref);
			return freezeValue({ ...value, exclude_rows: change.excluded ? [...value.exclude_rows, ref] : value.exclude_rows.filter(row => row !== ref) });
		}
		case 'output-path':
			return freezeValue({ ...value, output_path: change.path });
		case 'targets':
			return freezeValue({ ...value, build_target: change.buildTarget, runtime_storage_target: change.runtimeStorageTarget });
		case 'deploy':
			return freezeValue({ ...value, deploy: change.deploy });
	}
}

function selected(value: IBuildConfigurationValue, kind: BuildConfigurationItemKind, included: boolean): string[] {
	return sortedUnique([...value.items[kind]].filter(([, state]) => state === included).map(([ref]) => ref));
}

/** The `build_configuration` input of Build Validation (minimum contract + `deploy`). */
export function buildConfigurationInput(value: IBuildConfigurationValue): Record<string, unknown> {
	const configuration: Record<string, unknown> = {
		build_target: value.build_target,
		runtime_storage_target: value.runtime_storage_target,
		seed_data: {
			include: value.seed_include,
			raw_data: { tables: selected(value, BuildConfigurationItemKind.RawDataTable, true), exclude_rows: [...value.exclude_rows] },
		},
		include: {
			assets: selected(value, BuildConfigurationItemKind.Asset, true),
			functions: selected(value, BuildConfigurationItemKind.Function, true),
			scripts: selected(value, BuildConfigurationItemKind.Script, true),
			config: selected(value, BuildConfigurationItemKind.Config, true),
		},
		output_path: value.output_path,
	};
	if (value.deploy) {
		configuration.deploy = { template_id: value.deploy.template_id, host: value.deploy.host };
	}
	return configuration;
}

/** UTF-8 JSON with a fixed key order and sorted arrays: the same selection always yields the same bytes. */
export function serializeBuildConfiguration(value: IBuildConfigurationValue): string {
	const configuration: Record<string, unknown> = {
		build_target: value.build_target,
		runtime_storage_target: value.runtime_storage_target,
		seed_data: {
			include: value.seed_include,
			raw_data: {
				tables: selected(value, BuildConfigurationItemKind.RawDataTable, true),
				excluded_tables: selected(value, BuildConfigurationItemKind.RawDataTable, false),
				exclude_rows: [...value.exclude_rows],
			},
		},
		include: {
			assets: selected(value, BuildConfigurationItemKind.Asset, true),
			functions: selected(value, BuildConfigurationItemKind.Function, true),
			scripts: selected(value, BuildConfigurationItemKind.Script, true),
			config: selected(value, BuildConfigurationItemKind.Config, true),
		},
		exclude: {
			assets: selected(value, BuildConfigurationItemKind.Asset, false),
			functions: selected(value, BuildConfigurationItemKind.Function, false),
			scripts: selected(value, BuildConfigurationItemKind.Script, false),
			config: selected(value, BuildConfigurationItemKind.Config, false),
		},
		output_path: value.output_path,
		default_items: value.default_items.map(item => ({ kind: item.kind, ref: item.ref })),
	};
	if (value.deploy) {
		configuration.deploy = { template_id: value.deploy.template_id, host: value.deploy.host };
	}
	return `${JSON.stringify({ build_configuration: configuration }, undefined, '\t')}\n`;
}

// #region Parse (Build Configuration Validate of the file)

/** An invalid `build.configuration.json`: the file path, the offending key and the reason. */
export class BuildConfigurationFileError extends Error {
	constructor(readonly file: string, readonly key: string, readonly reason: string) {
		super(`${file}: ${key ? `${key}: ` : ''}${reason}`);
		this.name = 'BuildConfigurationFileError';
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		return false;
	}
	const prototype = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
}

const DEPLOY_HOSTS: readonly string[] = [DeployHost.Linux, DeployHost.WindowsWsl2, DeployHost.MacOs];
const KIND_LIST_KEYS: Readonly<Record<string, string>> = {
	[BuildConfigurationItemKind.Asset]: 'assets',
	[BuildConfigurationItemKind.Function]: 'functions',
	[BuildConfigurationItemKind.Script]: 'scripts',
	[BuildConfigurationItemKind.Config]: 'config',
};

/**
 * Parses and validates the file (JSON, schema, unknown key, type, duplicates, an item recorded both as include and
 * exclude, default_items referencing an unrecorded item or with a wrong kind). Rejects with
 * {@link BuildConfigurationFileError}; existence of the items is not checked here (vanished items are reconciled).
 */
export function parseBuildConfiguration(text: string, file: string = BUILD_CONFIGURATION_FILE): IBuildConfigurationValue {
	const fail = (key: string, reason: string): never => { throw new BuildConfigurationFileError(file, key, reason); };
	let document: unknown;
	try {
		document = JSON.parse(text);
	} catch (error) {
		return fail('', `invalid JSON (${error instanceof Error ? error.message : String(error)})`);
	}
	const object = (value: unknown, key: string, allowed: readonly string[], required: readonly string[]): Record<string, unknown> => {
		if (!isRecord(value)) {
			return fail(key, 'must be an object');
		}
		for (const name of Object.keys(value)) {
			if (!allowed.includes(name)) {
				fail(key ? `${key}.${name}` : name, 'unknown key');
			}
		}
		for (const name of required) {
			if (!Object.prototype.hasOwnProperty.call(value, name)) {
				fail(key ? `${key}.${name}` : name, 'required key is missing');
			}
		}
		return value;
	};
	const text_ = (value: unknown, key: string): string => typeof value === 'string' && value.length > 0 ? value : fail(key, 'must be non-empty text');
	const list = (value: unknown, key: string, uuid: boolean): string[] => {
		if (value === undefined) {
			return [];
		}
		if (!Array.isArray(value)) {
			return fail(key, 'must be a list');
		}
		const seen = new Set<string>();
		return value.map((item, index) => {
			let normalized: string | undefined;
			if (uuid) {
				normalized = isRegistryUuid(item) ? normalizeRegistryUuid(item) : undefined;
			} else {
				normalized = typeof item === 'string' && normalizeWorkingDirectoryPath(item) === item ? item : undefined;
			}
			if (normalized === undefined) {
				fail(`${key}[${index}]`, uuid ? `must be a UUID, got ${JSON.stringify(item)}` : `must be a normalized Working Directory relative path, got ${JSON.stringify(item)}`);
			}
			if (seen.has(normalized!)) {
				fail(`${key}[${index}]`, `'${normalized}' is listed more than once`);
			}
			seen.add(normalized!);
			return normalized!;
		});
	};

	const root = object(document, '', ['build_configuration'], ['build_configuration']);
	const bc = object(root.build_configuration, 'build_configuration', ['build_target', 'runtime_storage_target', 'seed_data', 'include', 'exclude', 'output_path', 'default_items', 'deploy'], ['build_target', 'runtime_storage_target', 'seed_data', 'include', 'output_path']);
	const seed = object(bc.seed_data, 'build_configuration.seed_data', ['include', 'raw_data'], ['include', 'raw_data']);
	if (typeof seed.include !== 'boolean') {
		fail('build_configuration.seed_data.include', 'must be bool');
	}
	const rawData = object(seed.raw_data, 'build_configuration.seed_data.raw_data', ['tables', 'excluded_tables', 'exclude_rows'], ['tables', 'exclude_rows']);
	const include = object(bc.include, 'build_configuration.include', ['assets', 'functions', 'scripts', 'config'], ['assets', 'functions', 'scripts', 'config']);
	const exclude = bc.exclude === undefined ? {} : object(bc.exclude, 'build_configuration.exclude', ['assets', 'functions', 'scripts', 'config'], []);

	const record = (included: readonly string[], excluded: readonly string[], excludedKey: string): Map<string, boolean> => {
		const map = new Map<string, boolean>(included.map(ref => [ref, true]));
		excluded.forEach((ref, index) => {
			if (map.has(ref)) {
				fail(`${excludedKey}[${index}]`, `'${ref}' is recorded both as include and exclude`);
			}
			map.set(ref, false);
		});
		return map;
	};
	const items = perKind<ReadonlyMap<string, boolean>>(kind => {
		if (kind === BuildConfigurationItemKind.RawDataTable) {
			return record(
				list(rawData.tables, 'build_configuration.seed_data.raw_data.tables', true),
				list(rawData.excluded_tables, 'build_configuration.seed_data.raw_data.excluded_tables', true),
				'build_configuration.seed_data.raw_data.excluded_tables');
		}
		const key = KIND_LIST_KEYS[kind];
		return record(
			list(include[key], `build_configuration.include.${key}`, isUuidKind(kind)),
			list(exclude[key], `build_configuration.exclude.${key}`, isUuidKind(kind)),
			`build_configuration.exclude.${key}`);
	});
	const excludeRows = list(rawData.exclude_rows, 'build_configuration.seed_data.raw_data.exclude_rows', true);

	const defaults: IBuildConfigurationItemRef[] = [];
	if (bc.default_items !== undefined) {
		if (!Array.isArray(bc.default_items)) {
			fail('build_configuration.default_items', 'must be a list');
		}
		const seen = new Set<string>();
		(bc.default_items as unknown[]).forEach((entry, index) => {
			const key = `build_configuration.default_items[${index}]`;
			const item = object(entry, key, ['kind', 'ref'], ['kind', 'ref']);
			const kind = item.kind as BuildConfigurationItemKind;
			if (!buildConfigurationItemKinds.includes(kind)) {
				fail(`${key}.kind`, `must be one of ${buildConfigurationItemKinds.join(' / ')}`);
			}
			let ref = text_(item.ref, `${key}.ref`);
			if (isUuidKind(kind) && isRegistryUuid(ref)) {
				ref = normalizeRegistryUuid(ref);
			}
			if (!items[kind].has(ref)) {
				fail(`${key}.ref`, `'${ref}' is not recorded as a ${kind} include or exclude`);
			}
			if (seen.has(itemKey(kind, ref))) {
				fail(key, `'${ref}' is listed more than once`);
			}
			seen.add(itemKey(kind, ref));
			defaults.push({ kind, ref });
		});
	}

	let deploy: IBuildConfigurationDeploy | undefined;
	if (bc.deploy !== undefined) {
		const value = object(bc.deploy, 'build_configuration.deploy', ['template_id', 'host'], ['template_id', 'host']);
		const host = value.host;
		if (typeof host !== 'string' || !DEPLOY_HOSTS.includes(host)) {
			fail('build_configuration.deploy.host', `must be one of ${DEPLOY_HOSTS.join(' / ')}`);
		}
		deploy = { template_id: text_(value.template_id, 'build_configuration.deploy.template_id'), host: host as DeployHost };
	}

	return freezeValue({
		build_target: text_(bc.build_target, 'build_configuration.build_target'),
		runtime_storage_target: text_(bc.runtime_storage_target, 'build_configuration.runtime_storage_target'),
		output_path: typeof bc.output_path === 'string' ? bc.output_path : fail('build_configuration.output_path', 'must be text'),
		seed_include: seed.include as boolean,
		items,
		exclude_rows: excludeRows,
		default_items: defaults,
		deploy,
	});
}

// #endregion

// #region Service-held Build Configuration

/** Unsaved: no file (initial Build Configuration in memory). Saved: the file is the source. Invalid: the file is rejected. */
export const enum BuildConfigurationState {
	Unloaded = 'unloaded',
	Unsaved = 'unsaved',
	Saved = 'saved',
	Invalid = 'invalid',
}

/** The file of the open Project. `read` resolves `undefined` when the file does not exist. */
export interface IBuildConfigurationFileAccess {
	/** The path shown in diagnostics. */
	readonly path: string;
	read(): Promise<string | undefined>;
	/** Writes through a temporary file and a rename. */
	write(content: string): Promise<void>;
}

/** What the Build / Export Surface reads and changes (the Service store, or an in-memory source). */
export interface IBuildConfigurationSource {
	readonly value: IBuildConfigurationValue;
	/** The Deploy host shown while no Template is selected (in memory only). */
	readonly host: DeployHost;
	/** The file rejection; selection Controls and Build / Export are disabled while it is set. */
	readonly error: BuildConfigurationFileError | undefined;
	isDefault(kind: BuildConfigurationItemKind, ref: string): boolean;
	/** Applies a user change; resolves whether it was applied (and written). */
	change(change: IBuildConfigurationChange, host?: DeployHost): Promise<boolean>;
}

function isDefaultItem(value: IBuildConfigurationValue, kind: BuildConfigurationItemKind, ref: string): boolean {
	const key = isUuidKind(kind) ? normalizeRegistryUuid(ref) : ref;
	return value.default_items.some(item => item.kind === kind && item.ref === key);
}

/** A source without a file: the Surface model used on its own (tests, previews). Changes apply synchronously. */
export class InMemoryBuildConfigurationSource implements IBuildConfigurationSource {
	value: IBuildConfigurationValue;
	host: DeployHost;
	readonly error = undefined;

	constructor(value: IBuildConfigurationValue, host: DeployHost = DeployHost.Linux) {
		this.value = value;
		this.host = value.deploy?.host ?? host;
	}

	isDefault(kind: BuildConfigurationItemKind, ref: string): boolean {
		return isDefaultItem(this.value, kind, ref);
	}

	change(change: IBuildConfigurationChange, host?: DeployHost): Promise<boolean> {
		this.value = applyBuildConfigurationChange(this.value, change);
		if (host !== undefined) {
			this.host = host;
		}
		return Promise.resolve(true);
	}
}

/** Build Log severity of a Build Configuration message (mapped to the Bottom Panel severity by the Service). */
export type BuildConfigurationLogSeverity = 'info' | 'error';

export type BuildConfigurationLog = (text: string, severity: BuildConfigurationLogSeverity) => void;

/**
 * The Build Configuration the Service holds for the open Project (App Editer 31 Build Configuration Persistence).
 * Every operation runs in order; an operation started before a Project switch / Close is discarded.
 */
export class BuildConfigurationStore extends Disposable implements IBuildConfigurationSource {

	private readonly _onDidChange = this._register(new Emitter<void>());
	readonly onDidChange: Event<void> = this._onDidChange.event;

	private _state = BuildConfigurationState.Unloaded;
	private _value: IBuildConfigurationValue = initialBuildConfiguration(buildConfigurationInventory({ tables: [], assets: [], workingDirectoryPaths: [] }));
	private _host = DeployHost.Linux;
	private _error: BuildConfigurationFileError | undefined;
	private inventory: IBuildConfigurationInventory | undefined;
	/** The serialization of the held saved value: a change notification with the same content is the Service's own write. */
	private held: string | undefined;
	private file: IBuildConfigurationFileAccess | undefined;
	private epoch = 0;
	private readonly queue = new Sequencer();

	constructor(private readonly log: BuildConfigurationLog = () => { }) {
		super();
	}

	get state(): BuildConfigurationState { return this._state; }
	get value(): IBuildConfigurationValue { return this._value; }
	get host(): DeployHost { return this._value.deploy?.host ?? this._host; }
	get error(): BuildConfigurationFileError | undefined { return this._error; }

	isDefault(kind: BuildConfigurationItemKind, ref: string): boolean {
		return isDefaultItem(this._value, kind, ref);
	}

	/** The Deploy Selection (Deploy Configuration 3.3): the only source of "Referenced by Selection". */
	get deploySelection(): { readonly templateId: string | undefined; readonly host: DeployHost } {
		return Object.freeze({ templateId: this._value.deploy?.template_id, host: this.host });
	}

	isReferenced(templateId: string): boolean {
		return this._value.deploy?.template_id === templateId;
	}

	/** Project switch / Close: drops the held configuration (the file stays) and binds the next Project's file. */
	reset(file: IBuildConfigurationFileAccess | undefined): void {
		this.epoch++;
		this.file = file;
		this.inventory = undefined;
		this.held = undefined;
		this._error = undefined;
		this._host = DeployHost.Linux;
		this._value = initialBuildConfiguration(buildConfigurationInventory({ tables: [], assets: [], workingDirectoryPaths: [] }));
		this._state = BuildConfigurationState.Unloaded;
		this._onDidChange.fire();
	}

	/**
	 * Applies a Project Open state change through `views`: a Project switch / Close resets the held configuration
	 * (binding `file` when the new Project is Ready); a re-Ready of the same Project keeps it.
	 */
	applyProjectState(views: { applyProjectState(ready: boolean, project: string | undefined): boolean }, ready: boolean, project: string | undefined, file: IBuildConfigurationFileAccess | undefined): boolean {
		const reset = views.applyProjectState(ready, project);
		if (reset) {
			this.reset(ready ? file : undefined);
		}
		return reset;
	}

	private run<T>(task: (epoch: number) => Promise<T>): Promise<T> {
		const epoch = this.epoch;
		return this.queue.queue(() => task(epoch));
	}

	/**
	 * Authoring Data / Working Directory change (and Project Open): loads the file the first time; unsaved ->
	 * recomputes the initial configuration (nothing is written); saved -> Reconcile (written only when it differs);
	 * invalid -> kept as is (never overwritten).
	 */
	sync(inventory: IBuildConfigurationInventory): Promise<void> {
		return this.run(async epoch => {
			if (epoch !== this.epoch) {
				return;
			}
			this.inventory = inventory;
			switch (this._state) {
				case BuildConfigurationState.Unloaded:
					return this.load(epoch);
				case BuildConfigurationState.Unsaved:
					this.setUnsaved(inventory);
					return;
				case BuildConfigurationState.Saved:
					return this.reconcileAndWrite(this._value, epoch);
				case BuildConfigurationState.Invalid:
					return;
			}
		});
	}

	/** An external change of the file (created / changed / deleted), reported by the correlated watcher. */
	fileChanged(): Promise<void> {
		return this.run(async epoch => {
			if (epoch !== this.epoch || this._state === BuildConfigurationState.Unloaded) {
				return;
			}
			return this.load(epoch);
		});
	}

	/** A user selection change on the Surface: the first one writes the whole configuration (unsaved -> saved). */
	change(change: IBuildConfigurationChange, host?: DeployHost): Promise<boolean> {
		return this.run(async epoch => {
			if (epoch !== this.epoch || !this.file || this._state === BuildConfigurationState.Unloaded || this._state === BuildConfigurationState.Invalid) {
				return false;
			}
			const next = applyBuildConfigurationChange(this._value, change);
			const content = serializeBuildConfiguration(next);
			if (this._state === BuildConfigurationState.Saved && content === this.held) {
				if (host !== undefined && host !== this._host) {
					this._host = host;
					this._onDidChange.fire();
				}
				return true;
			}
			if (this._state === BuildConfigurationState.Unsaved && change.kind === 'deploy' && change.deploy === undefined && content === serializeBuildConfiguration(this._value)) {
				// Only the in-memory host of an unselected Deploy changed: nothing to persist yet.
				if (host !== undefined && host !== this._host) {
					this._host = host;
					this._onDidChange.fire();
				}
				return true;
			}
			try {
				await this.file.write(content);
			} catch (error) {
				if (epoch === this.epoch) {
					this.log(localize('primitiveAppEditor.buildConfiguration.writeFailed', "Build Configuration could not be written to {0}: {1}", this.file.path, error instanceof Error ? error.message : String(error)), 'error');
				}
				return false;
			}
			if (epoch !== this.epoch) {
				return false;
			}
			this._value = next;
			this.held = content;
			if (host !== undefined) {
				this._host = host;
			}
			this._state = BuildConfigurationState.Saved;
			this._onDidChange.fire();
			return true;
		});
	}

	private setUnsaved(inventory: IBuildConfigurationInventory): void {
		const value = initialBuildConfiguration(inventory);
		const changed = this._state !== BuildConfigurationState.Unsaved || serializeBuildConfiguration(value) !== serializeBuildConfiguration(this._value);
		this._state = BuildConfigurationState.Unsaved;
		this._value = value;
		this._error = undefined;
		this.held = undefined;
		if (changed) {
			this._onDidChange.fire();
		}
	}

	private async load(epoch: number): Promise<void> {
		const file = this.file;
		const inventory = this.inventory;
		if (!file || !inventory) {
			return;
		}
		let text: string | undefined;
		try {
			text = await file.read();
		} catch (error) {
			if (epoch === this.epoch) {
				this.setInvalid(new BuildConfigurationFileError(file.path, '', `could not be read (${error instanceof Error ? error.message : String(error)})`));
			}
			return;
		}
		if (epoch !== this.epoch) {
			return;
		}
		if (text === undefined) {
			this.setUnsaved(inventory);
			return;
		}
		if (this._state === BuildConfigurationState.Saved && text === this.held) {
			return;
		}
		let parsed: IBuildConfigurationValue;
		try {
			parsed = parseBuildConfiguration(text, file.path);
		} catch (error) {
			if (error instanceof BuildConfigurationFileError) {
				this.setInvalid(error);
				return;
			}
			throw error;
		}
		this._error = undefined;
		this._state = BuildConfigurationState.Saved;
		this._value = parsed;
		this.held = serializeBuildConfiguration(parsed);
		await this.reconcileAndWrite(parsed, epoch, true);
	}

	private setInvalid(error: BuildConfigurationFileError): void {
		this._state = BuildConfigurationState.Invalid;
		this._error = error;
		this.held = undefined;
		this._value = initialBuildConfiguration(this.inventory ?? buildConfigurationInventory({ tables: [], assets: [], workingDirectoryPaths: [] }));
		this.log(localize('primitiveAppEditor.buildConfiguration.invalid', "Build Configuration Validate: {0}", error.message), 'error');
		this._onDidChange.fire();
	}

	private async reconcileAndWrite(value: IBuildConfigurationValue, epoch: number, notify = false): Promise<void> {
		const inventory = this.inventory;
		const file = this.file;
		if (!inventory || !file) {
			return;
		}
		const result = reconcileBuildConfiguration(value, inventory);
		for (const item of result.removed) {
			this.log(localize('primitiveAppEditor.buildConfiguration.removed', "Build Configuration: {0} '{1}' is no longer in the Authoring Data and was removed from the selection.", item.kind, item.ref), 'info');
		}
		const content = serializeBuildConfiguration(result.value);
		if (content === this.held) {
			if (notify) {
				this._onDidChange.fire();
			}
			return;
		}
		try {
			await file.write(content);
		} catch (error) {
			if (epoch === this.epoch) {
				this.log(localize('primitiveAppEditor.buildConfiguration.reconcileWriteFailed', "Build Configuration could not be written to {0}: {1}", file.path, error instanceof Error ? error.message : String(error)), 'error');
				// The Reconcile result is still held for this session; the file is written again on the next change.
				this._value = result.value;
				this._onDidChange.fire();
			}
			return;
		}
		if (epoch !== this.epoch) {
			return;
		}
		this._value = result.value;
		this.held = content;
		this._onDidChange.fire();
	}
}

// #endregion
