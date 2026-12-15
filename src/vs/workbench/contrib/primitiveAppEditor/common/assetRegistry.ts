/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Asset model and directory scan (asset.registry)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (29. Asset)
 *--------------------------------------------------------------------------------------------*/

import { joinPath } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { generateUuid as generateRandomUuid } from '../../../../base/common/uuid.js';
import { FileOperationResult, IFileService, toFileOperationResult } from '../../../../platform/files/common/files.js';
import { AssetCategory, assetCategories, IProjectOpenContext, IProjectOpenSteps } from './projectDirectory.js';
import { assertProjectSqliteAccess, corePhysicalTableNameResolver, IProjectSqliteStatements, ProjectSqliteAccessor, ProjectSqliteRow, quoteIdentifier, REGISTRY_SCHEMA } from './projectSqlite.js';
import { ensureRegistryIdentity, IRegistryIdentity, normalizeRegistryUuid, RegistryIdentityError } from './registryIdentity.js';

/**
 * `<Project>/assets/ -> Directory Scan -> Asset Resolve -> Asset Registry`.
 *
 * An Asset is the Registry entry of one Binary Asset under `<Project>/assets/`. The binary stays
 * in the Working Directory; the Registry holds identity (`uuid`, `name`, `label`), `index`, `kind`,
 * the `source` path and `metadata`. The scan only reads: it never creates, edits or deletes an asset.
 */

export const enum AssetKind {
	Image = 'image',
	Sprite = 'sprite',
	Audio = 'audio',
	Font = 'font',
	Shader = 'shader',
	Other = 'other',
}

const assetKinds: ReadonlySet<string> = new Set<string>([AssetKind.Image, AssetKind.Sprite, AssetKind.Audio, AssetKind.Font, AssetKind.Shader, AssetKind.Other]);

export function isAssetKind(value: unknown): value is AssetKind {
	return typeof value === 'string' && assetKinds.has(value);
}

/** One Asset (29). */
export interface IAsset extends IRegistryIdentity {
	readonly index: number;
	readonly kind: AssetKind;
	/** Path relative to the Working Directory, `/` separated (e.g. `assets/image/a.png`). */
	readonly source: string;
	readonly metadata: Readonly<Record<string, unknown>>;
}

export interface IAssetInput {
	readonly uuid?: string;
	readonly index: number;
	readonly name: string;
	readonly label?: string;
	readonly kind: AssetKind;
	readonly source: string;
	readonly metadata?: Readonly<Record<string, unknown>>;
}

export class AssetRegistryError extends Error {
	constructor(message: string) {
		super(`Primitive App Editor asset: ${message}`);
		this.name = 'AssetRegistryError';
	}
}

/**
 * `metadata: json`: true only for values that survive JSON.stringify unchanged: null, string,
 * boolean, finite number, arrays and plain objects of those. Rejects NaN / Infinity, function,
 * undefined (also as a property or array element), symbol, bigint, non-plain objects and cycles.
 */
function isJsonValue(value: unknown, ancestors: object[] = []): boolean {
	if (value === null || typeof value === 'string' || typeof value === 'boolean') {
		return true;
	}
	if (typeof value === 'number') {
		return Number.isFinite(value);
	}
	if (typeof value !== 'object' || ancestors.includes(value)) {
		return false;
	}
	ancestors.push(value);
	let valid: boolean;
	if (Array.isArray(value)) {
		valid = true;
		for (let i = 0; valid && i < value.length; i++) {
			valid = isJsonValue(value[i], ancestors);
		}
	} else {
		const prototype = Object.getPrototypeOf(value);
		valid = (prototype === Object.prototype || prototype === null)
			&& Object.getOwnPropertySymbols(value).length === 0
			&& Object.values(value).every(item => isJsonValue(item, ancestors));
	}
	ancestors.pop();
	return valid;
}

/** Builds a validated Asset: missing UUID generated / supplied kept, `index` int, `kind` in the 29 set, `source` non-empty, `metadata` a JSON object. */
export function createAsset(input: IAssetInput, generateUuid: () => string = generateRandomUuid): IAsset {
	let identity: IRegistryIdentity;
	try {
		identity = ensureRegistryIdentity(input, generateUuid);
	} catch (error) {
		throw error instanceof RegistryIdentityError ? new AssetRegistryError(error.message) : error;
	}
	const where = `asset '${identity.name}'`;
	if (typeof input.index !== 'number' || !Number.isSafeInteger(input.index)) {
		throw new AssetRegistryError(`${where}: index must be an int`);
	}
	if (!isAssetKind(input.kind)) {
		throw new AssetRegistryError(`${where}: kind '${String(input.kind)}' must be image | sprite | audio | font | shader | other`);
	}
	if (typeof input.source !== 'string' || input.source === '') {
		throw new AssetRegistryError(`${where}: source must be non-empty text`);
	}
	const metadata = input.metadata ?? {};
	if (typeof metadata !== 'object' || metadata === null || Array.isArray(metadata) || !isJsonValue(metadata)) {
		throw new AssetRegistryError(`${where}: metadata must be a json object`);
	}
	return Object.freeze({
		uuid: identity.uuid,
		index: input.index,
		name: identity.name,
		...(identity.label === undefined || identity.label === '' ? {} : { label: identity.label }),
		kind: input.kind,
		source: input.source,
		metadata: Object.freeze({ ...metadata }),
	});
}

/** Validates an Asset Registry: UUIDs are unique and every `source` is registered once. */
export function validateAssetRegistry(assets: readonly IAsset[]): void {
	const uuids = new Set<string>();
	const sources = new Set<string>();
	for (const asset of assets) {
		const uuid = normalizeRegistryUuid(asset.uuid);
		if (uuids.has(uuid)) {
			throw new AssetRegistryError(`duplicate asset uuid '${uuid}'`);
		}
		uuids.add(uuid);
		if (sources.has(asset.source)) {
			throw new AssetRegistryError(`duplicate asset source '${asset.source}'`);
		}
		sources.add(asset.source);
	}
}

// #region Directory Scan

/** One file discovered under `<Project>/assets/<category>/`. */
export interface IDiscoveredAsset {
	readonly category: AssetCategory;
	/** Path relative to `assets/<category>/`, `/` separated. */
	readonly path: string;
	/** Path relative to the Working Directory, `/` separated. */
	readonly source: string;
	readonly resource: URI;
	readonly size?: number;
}

/**
 * `Directory Scan`: every file under `assetsDirectory/<category>/` (recursively), ordered by
 * source path. Only a missing directory (file not found) discovers nothing; any other resolve
 * failure and a directory entry that is a file are rejected, so a failed scan never reaches Editor Ready.
 */
export async function discoverAssets(fileService: IFileService, assetsDirectory: URI): Promise<readonly IDiscoveredAsset[]> {
	const found: IDiscoveredAsset[] = [];
	for (const category of assetCategories) {
		const directory = joinPath(assetsDirectory, category);
		let stat;
		try {
			stat = await fileService.resolve(directory, { resolveMetadata: true });
		} catch (error) {
			if (toFileOperationResult(error as Error) === FileOperationResult.FILE_NOT_FOUND) {
				continue;
			}
			throw error;
		}
		if (!stat.isDirectory) {
			throw new AssetRegistryError(`assets/${category} entry is not a directory: ${directory.toString()}`);
		}
		const visit = async (current: URI, prefix: string): Promise<void> => {
			const children = (await fileService.resolve(current, { resolveMetadata: true })).children ?? [];
			for (const child of children) {
				const path = prefix ? `${prefix}/${child.name}` : child.name;
				if (child.isDirectory) {
					await visit(joinPath(current, child.name), path);
				} else if (child.isFile) {
					found.push(Object.freeze({
						category,
						path,
						source: `assets/${category}/${path}`,
						resource: child.resource,
						...(typeof child.size === 'number' ? { size: child.size } : {}),
					}));
				}
			}
		};
		await visit(directory, '');
	}
	found.sort((a, b) => a.source < b.source ? -1 : a.source > b.source ? 1 : 0);
	return Object.freeze(found);
}

// #endregion

// #region Asset Resolve

/** `assets/<category>/` -> `kind`; `sprite` is an image the Registry already classified as a sprite. */
function kindOfCategory(category: AssetCategory): AssetKind {
	switch (category) {
		case AssetCategory.Image: return AssetKind.Image;
		case AssetCategory.Audio: return AssetKind.Audio;
		case AssetCategory.Font: return AssetKind.Font;
		case AssetCategory.Shader: return AssetKind.Shader;
		case AssetCategory.Other: return AssetKind.Other;
	}
}

function extensionOf(path: string): string | undefined {
	const base = path.slice(path.lastIndexOf('/') + 1);
	const dot = base.lastIndexOf('.');
	return dot > 0 ? base.slice(dot + 1).toLowerCase() : undefined;
}

/**
 * `Asset Resolve`: maps discovered files to Assets. `kind` follows the `assets/<category>/`
 * directory; an `existing` Registry entry with the same `source` keeps its `uuid` / `name` / `label`
 * (Machine Identity survives rescans), a new file gets a generated UUID and its path as `name`.
 * `index` is the position in source order. Registry entries whose file is gone are not carried over
 * (they stay stored as Missing, see {@link planAssetRegistration}). Identity is `source` only: no UUID is
 * inferred from the content or from a similar file name, so a moved / renamed file is a new Asset.
 */
export function resolveAssets(
	discovered: readonly IDiscoveredAsset[],
	existing: readonly IAsset[] = [],
	generateUuid: () => string = generateRandomUuid,
): readonly IAsset[] {
	validateAssetRegistry(existing);
	const bySource = new Map(existing.map(asset => [asset.source, asset]));
	const assets = discovered.map((file, index) => {
		const known = bySource.get(file.source);
		const extension = extensionOf(file.path);
		return createAsset({
			uuid: known?.uuid,
			index,
			name: known?.name ?? file.path,
			label: known?.label,
			kind: known?.kind === AssetKind.Sprite && file.category === AssetCategory.Image ? AssetKind.Sprite : kindOfCategory(file.category),
			source: file.source,
			metadata: { ...known?.metadata, ...(extension === undefined ? {} : { extension }), ...(file.size === undefined ? {} : { size: file.size }) },
		}, generateUuid);
	});
	validateAssetRegistry(assets);
	return Object.freeze(assets);
}

// #endregion

// #region asset_registry storage (29. Asset Registry Persistence)

/** `registry.asset_registry`: the Registry schema table holding the Asset Registry (Editor Built-in DDL 013). */
export const assetRegistryTable = Object.freeze({ schema: REGISTRY_SCHEMA, table: 'asset_registry' } as const);

export const assetRegistryPhysicalTable = corePhysicalTableNameResolver.resolve(assetRegistryTable.schema, assetRegistryTable.table);

const assetRegistryColumns = ['uuid', 'index', 'name', 'label', 'kind', 'source', 'metadata'] as const;

/** Stored form: scalars as columns, `metadata` as JSON, an absent label as `''`. */
export function encodeAssetRegistryRow(asset: IAsset): ProjectSqliteRow {
	return Object.freeze({
		uuid: normalizeRegistryUuid(asset.uuid),
		index: asset.index,
		name: asset.name,
		label: asset.label ?? '',
		kind: asset.kind,
		source: asset.source,
		metadata: JSON.stringify(asset.metadata),
	});
}

/** Reads a stored row back into a validated Asset. Stored UUIDs are kept, never generated. */
export function decodeAssetRegistryRow(row: ProjectSqliteRow): IAsset {
	const missingUuid = (): string => { throw new AssetRegistryError('stored asset has no uuid'); };
	const uuid = typeof row.uuid === 'string' && row.uuid ? row.uuid : missingUuid();
	let metadata: unknown;
	try {
		metadata = JSON.parse(String(row.metadata));
	} catch {
		throw new AssetRegistryError(`stored asset '${uuid}': metadata is not JSON`);
	}
	return createAsset({
		uuid,
		index: row.index as number,
		name: row.name as string,
		label: typeof row.label === 'string' ? row.label : undefined,
		kind: row.kind as AssetKind,
		source: row.source as string,
		metadata: metadata as Record<string, unknown>,
	}, missingUuid);
}

/**
 * `INSERT ... ON CONFLICT ("uuid") DO UPDATE`: writes `asset` into `registry.asset_registry`
 * (Conflict Identity = uuid; the stored entry of the same Machine Identity is replaced).
 */
export function getAssetRegistryUpsert(asset: IAsset): { readonly sql: string; readonly params: readonly (string | number)[] } {
	const row = encodeAssetRegistryRow(asset);
	const assigned = assetRegistryColumns.filter(column => column !== 'uuid');
	return Object.freeze({
		sql: `INSERT INTO ${quoteIdentifier(assetRegistryPhysicalTable)} (${assetRegistryColumns.map(quoteIdentifier).join(', ')}) VALUES (${assetRegistryColumns.map(() => '?').join(', ')}) `
			+ `ON CONFLICT ("uuid") DO UPDATE SET ${assigned.map(column => `${quoteIdentifier(column)} = excluded.${quoteIdentifier(column)}`).join(', ')}`,
		params: Object.freeze(assetRegistryColumns.map(column => row[column] as string | number)),
	});
}

/** Reads every stored Asset (present and Missing) in source order. Each row is validated; uuid / source are unique. */
export async function readAssetRegistry(database: IProjectSqliteStatements): Promise<readonly IAsset[]> {
	assertProjectSqliteAccess(ProjectSqliteAccessor.Authoring);
	const rows = await database.all(`SELECT ${assetRegistryColumns.map(quoteIdentifier).join(', ')} FROM ${quoteIdentifier(assetRegistryPhysicalTable)} ORDER BY "source"`);
	const assets = rows.map(decodeAssetRegistryRow);
	validateAssetRegistry(assets);
	return Object.freeze(assets);
}

/** What one Asset Scan writes to `asset_registry`. */
export interface IAssetRegistrationPlan {
	/** Discovered Assets without a stored entry (new UUID). */
	readonly registered: readonly IAsset[];
	/** Discovered Assets whose stored entry differs (e.g. index / metadata). */
	readonly updated: readonly IAsset[];
	readonly unchanged: readonly IAsset[];
	/** Stored entries whose file was not discovered: kept (never deleted), not shown, not Build candidates. */
	readonly missing: readonly IAsset[];
}

function sameStoredAsset(a: IAsset, b: IAsset): boolean {
	return JSON.stringify(encodeAssetRegistryRow(a)) === JSON.stringify(encodeAssetRegistryRow(b));
}

/**
 * `Register` of the Asset Scan: pairs the resolved (discovered) Assets with the stored entries by UUID.
 * Stored entries that were not discovered are Missing and stay stored, so the same `source` returning
 * later is resolved to the same UUID. The resulting Registry (stored + resolved) must keep uuid and
 * source unique.
 */
export function planAssetRegistration(stored: readonly IAsset[], resolved: readonly IAsset[]): IAssetRegistrationPlan {
	const byUuid = new Map(stored.map(asset => [normalizeRegistryUuid(asset.uuid), asset]));
	const registered: IAsset[] = [];
	const updated: IAsset[] = [];
	const unchanged: IAsset[] = [];
	const next = new Map(byUuid);
	for (const asset of resolved) {
		const uuid = normalizeRegistryUuid(asset.uuid);
		const before = byUuid.get(uuid);
		if (!before) {
			registered.push(asset);
		} else if (before.source !== asset.source) {
			throw new AssetRegistryError(`asset '${uuid}' is stored for source '${before.source}' and cannot be re-targeted to '${asset.source}'`);
		} else if (sameStoredAsset(before, asset)) {
			unchanged.push(before);
		} else {
			updated.push(asset);
		}
		next.set(uuid, asset);
	}
	validateAssetRegistry([...next.values()]);
	const present = new Set(resolved.map(asset => normalizeRegistryUuid(asset.uuid)));
	const missing = stored.filter(asset => !present.has(normalizeRegistryUuid(asset.uuid)));
	return Object.freeze({ registered: Object.freeze(registered), updated: Object.freeze(updated), unchanged: Object.freeze(unchanged), missing: Object.freeze(missing) });
}

/** UUID of an asset reference in its stored (lowercase) form; a non-UUID is rejected. */
export function normalizeAssetUuid(uuid: string): string {
	try {
		return normalizeRegistryUuid(uuid);
	} catch (error) {
		throw error instanceof RegistryIdentityError ? new AssetRegistryError(error.message) : error;
	}
}

/** Asset Registry Mutation: only the Human Identity and the `image <-> sprite` classification change. */
export interface IAssetChange {
	readonly uuid: string;
	readonly name?: string;
	readonly label?: string;
	readonly kind?: AssetKind;
}

/**
 * Applies `change` to the stored `asset`: `name` / `label` / `kind` (image <-> sprite only). `uuid` /
 * `source` / `index` / `metadata` are decided by the Asset Scan and are kept.
 */
export function applyAssetChange(asset: IAsset, change: IAssetChange): IAsset {
	const kind = change.kind ?? asset.kind;
	if (kind !== asset.kind) {
		const imageKinds: ReadonlySet<string> = new Set([AssetKind.Image, AssetKind.Sprite]);
		if (!imageKinds.has(asset.kind) || !imageKinds.has(kind)) {
			throw new AssetRegistryError(`asset '${asset.name}': kind can only change between image and sprite ('${asset.kind}' -> '${String(kind)}')`);
		}
	}
	return createAsset({
		uuid: asset.uuid,
		index: asset.index,
		name: change.name ?? asset.name,
		label: change.label ?? asset.label,
		kind,
		source: asset.source,
		metadata: asset.metadata,
	});
}

// #endregion

// #region Asset Scan

/** Directory Scan -> Asset Resolve -> Asset Registry. */
export async function scanAssets(fileService: IFileService, assetsDirectory: URI, existing: readonly IAsset[] = []): Promise<readonly IAsset[]> {
	return resolveAssets(await discoverAssets(fileService, assetsDirectory), existing);
}

/**
 * The `assetScan` step of {@link IProjectOpenSteps}. `loadEntries` supplies the Assets known after
 * `Registry Load` (the stored `asset_registry`, Missing entries included); `register` saves the
 * resolved Assets (one transaction) before `onScanned` receives them. A rejection of the scan or
 * of the registration rejects the whole open before Editor Ready.
 */
export function createAssetScanStep(
	fileService: IFileService,
	loadEntries: (context: IProjectOpenContext) => Promise<readonly IAsset[]> = async () => [],
	onScanned?: (assets: readonly IAsset[], context: IProjectOpenContext) => void,
	register?: (assets: readonly IAsset[], context: IProjectOpenContext) => Promise<unknown>,
): NonNullable<IProjectOpenSteps['assetScan']> {
	return async context => {
		const assets = await scanAssets(fileService, context.paths.assets, await loadEntries(context));
		await register?.(assets, context);
		onScanned?.(assets, context);
	};
}

// #endregion
