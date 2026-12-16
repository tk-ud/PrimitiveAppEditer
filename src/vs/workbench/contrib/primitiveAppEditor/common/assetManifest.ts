/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Target-independent Asset projection (build.asset-manifest)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Asset Resource Integration)
 *  Boundary: App Editer.md (31. Build Target Filter, Build Validation, Application Definition Registry Projection,
 *  Application Code Integration; 29. Asset Registry Persistence)
 *--------------------------------------------------------------------------------------------*/

import { joinPath } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { FileOperationResult, IFileService, toFileOperationResult } from '../../../../platform/files/common/files.js';
import { IApplicationProgram } from './applicationOutput.js';
import { AssetKind, IAsset } from './assetRegistry.js';
import { BuildAssetFileState, BuildValidationError, BuildValidationStage, IBuildAssetFile, normalizeAssetSourcePath } from './buildValidation.js';
import { normalizeRegistryUuid } from './registryIdentity.js';
import { sha256Hex } from './sha256.js';

/** Re-exported for compatibility: the implementation lives in the dependency-free `sha256.ts`. */
export { sha256Hex };

/**
 * ```text
 * Selected Authoring View assets (include.assets only)
 *   -> Asset Resource Validate              (buildValidation.ts, Asset stage)
 *   -> Asset Registry Projection            (Application Definition assets)
 *   +  Asset Manifest                       (Resource references per Execution Context)
 *   +  Asset Resource                       (copy of the source bytes)
 * ```
 *
 * Everything here is target-independent: where a Context's Resources live and how they are referenced at run time is
 * supplied by the Build target as an {@link IAssetContextLayout}. The Build never generates or changes an Asset UUID
 * (the Asset Registry is the UUID Authority) and never merges Assets by content.
 */

// #region Application Definition assets

/** One `assets` entry of the Application Definition: the Registry values of a selected Asset (no `source`). */
export interface IApplicationDefinitionAsset {
	readonly uuid: string;
	readonly index: number;
	readonly name: string;
	readonly label: string;
	readonly kind: AssetKind;
	readonly metadata: Readonly<Record<string, unknown>>;
}

function compareOrdinal(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

function byIndexThenUuid(a: IAsset, b: IAsset): number {
	return a.index - b.index || compareOrdinal(a.uuid, b.uuid);
}

/** The selected Assets in Definition / Manifest order: index ascending, then uuid ordinal ascending. */
export function orderAssets(assets: readonly IAsset[]): readonly IAsset[] {
	return Object.freeze([...assets].sort(byIndexThenUuid));
}

/**
 * Application Definition `assets` (additive key): uuid / index / name / label / kind / metadata of the selected Assets
 * only, as stored (an empty label stays empty, nothing completed or inferred). `source`, absolute paths and
 * project.sqlite never enter it.
 */
export function projectApplicationDefinitionAssets(assets: readonly IAsset[]): readonly IApplicationDefinitionAsset[] {
	return Object.freeze(orderAssets(assets).map(asset => Object.freeze({
		uuid: asset.uuid,
		index: asset.index,
		name: asset.name,
		label: asset.label ?? '',
		kind: asset.kind,
		metadata: asset.metadata,
	})));
}

// #endregion

// #region Asset Manifest / Resource

/** `media_type` by lower-case `source` extension; anything else is `application/octet-stream`. */
export const assetMediaTypes: ReadonlyMap<string, string> = new Map([
	['png', 'image/png'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['gif', 'image/gif'], ['webp', 'image/webp'], ['bmp', 'image/bmp'], ['svg', 'image/svg+xml'],
	['wav', 'audio/wav'], ['mp3', 'audio/mpeg'], ['ogg', 'audio/ogg'],
	['ttf', 'font/ttf'], ['otf', 'font/otf'], ['woff', 'font/woff'], ['woff2', 'font/woff2'],
	['glsl', 'text/plain'], ['vert', 'text/plain'], ['frag', 'text/plain'], ['wgsl', 'text/plain'],
]);

export const ASSET_DEFAULT_MEDIA_TYPE = 'application/octet-stream';

/** The lower-case extension of the `source` file name (text after its last `.`, not a leading one); '' when none. */
function sourceExtension(source: string): string {
	const name = source.slice(source.lastIndexOf('/') + 1);
	const dot = name.lastIndexOf('.');
	return dot <= 0 ? '' : name.slice(dot + 1).toLowerCase();
}

export function assetMediaType(source: string): string {
	return assetMediaTypes.get(sourceExtension(source)) ?? ASSET_DEFAULT_MEDIA_TYPE;
}

/** Output file name `<uuid (lower case)><.ext>`: ext only when the lower-case extension matches `[a-z0-9]{1,16}`. */
export function assetResourceFileName(asset: Pick<IAsset, 'uuid' | 'source'>): string {
	const extension = sourceExtension(asset.source);
	return `${normalizeRegistryUuid(asset.uuid)}${/^[a-z0-9]{1,16}$/.test(extension) ? `.${extension}` : ''}`;
}

/** How a Build target lays the Resources of one Execution Context out. */
export interface IAssetContextLayout {
	/** The Context-relative run time reference of a Resource file name (the Manifest `resource`). */
	resource(fileName: string): string;
	/** The Application Output relative path the Resource file is written to. */
	output(fileName: string): string;
}

/** One Asset Manifest entry. */
export interface IAssetManifestEntry {
	readonly uuid: string;
	readonly kind: AssetKind;
	readonly media_type: string;
	/** Byte count of the `source` content the Build read. */
	readonly size: number;
	/** SHA-256 (lower-case hex) of the same bytes. */
	readonly sha256: string;
	readonly resource: string;
}

/** One Resource file: the exact bytes the Manifest hashed. */
export interface IAssetResourceFile {
	readonly context: string;
	readonly uuid: string;
	/** Application Output relative path. */
	readonly path: string;
	readonly bytes: Uint8Array;
}

export interface IAssetProjection {
	/** Execution Context -> its Manifest entries (Definition `assets` order). */
	readonly manifests: ReadonlyMap<string, readonly IAssetManifestEntry[]>;
	/** Every Resource file, by Context then Manifest order. */
	readonly resources: readonly IAssetResourceFile[];
}

/**
 * `createAssetManifest`: per Execution Context, one entry `{ uuid, kind, media_type, size, sha256, resource }` per
 * selected Asset, in Definition `assets` order, and the Resource files carrying the bytes that were hashed (read
 * once through the Build file seam, never re-read). Unselected Assets are absent. Two Assets with the same content are
 * output once per UUID. A selected Asset without read content is rejected (Asset stage). Pure and deterministic.
 */
export function createAssetManifest(program: Pick<IApplicationProgram, 'assets' | 'assetContents'>, layouts: ReadonlyMap<string, IAssetContextLayout>): IAssetProjection {
	const described = orderAssets(program.assets).map(asset => {
		const uuid = normalizeRegistryUuid(asset.uuid);
		const bytes = program.assetContents.get(uuid);
		if (!bytes) {
			throw new BuildValidationError(BuildValidationStage.Asset, `include.assets: asset '${uuid}' source '${asset.source}' was not read by the Build`);
		}
		return { asset, uuid, bytes, fileName: assetResourceFileName(asset), mediaType: assetMediaType(asset.source), sha256: sha256Hex(bytes) };
	});
	const manifests = new Map<string, readonly IAssetManifestEntry[]>();
	const resources: IAssetResourceFile[] = [];
	for (const context of [...layouts.keys()].sort(compareOrdinal)) {
		const layout = layouts.get(context)!;
		manifests.set(context, Object.freeze(described.map(item => Object.freeze({
			uuid: item.uuid,
			kind: item.asset.kind,
			media_type: item.mediaType,
			size: item.bytes.byteLength,
			sha256: item.sha256,
			resource: layout.resource(item.fileName),
		}))));
		for (const item of described) {
			resources.push(Object.freeze({ context, uuid: item.uuid, path: layout.output(item.fileName), bytes: item.bytes }));
		}
	}
	return Object.freeze({ manifests, resources: Object.freeze(resources) });
}

/** The Manifest file content: `{ "assets": [ entries ] }`, fixed key order, tab indented, trailing newline (byte-identical for the same input). */
export function serializeAssetManifest(entries: readonly IAssetManifestEntry[]): string {
	return `${JSON.stringify({
		assets: entries.map(entry => ({ uuid: entry.uuid, kind: entry.kind, media_type: entry.media_type, size: entry.size, sha256: entry.sha256, resource: entry.resource })),
	}, null, '\t')}\n`;
}

/**
 * Output path collision (31. Asset Resource Integration): a Resource / Manifest path equal, ignoring case, to a
 * generated code path, an Application code path or another Asset output path is rejected (Asset stage), never
 * overwritten. `assetPaths` are the Asset outputs (Resource files with their uuid, and Manifest files).
 */
export function rejectAssetOutputCollisions(assetPaths: readonly { readonly path: string; readonly uuid?: string }[], otherPaths: readonly { readonly path: string; readonly origin: string }[]): void {
	const taken = new Map<string, string>();
	for (const other of otherPaths) {
		taken.set(other.path.toLowerCase(), `${other.origin} '${other.path}'`);
	}
	for (const asset of assetPaths) {
		const key = asset.path.toLowerCase();
		const owner = asset.uuid === undefined ? 'Asset Manifest' : `asset '${asset.uuid}'`;
		const existing = taken.get(key);
		if (existing !== undefined) {
			throw new BuildValidationError(BuildValidationStage.Asset, `${owner}: output path '${asset.path}' collides with ${existing}`);
		}
		taken.set(key, `${owner} output`);
	}
}

// #endregion

// #region File seam

/**
 * Reads the `source` of each Asset once through IFileService (31. Asset Resource Validate input). The result is
 * keyed by the normalized path; a `source` that does not normalize below `assets/` is not read (Asset Validate
 * rejects it). Nothing is written.
 */
export async function readBuildAssetFiles(fileService: IFileService, root: URI, assets: readonly Pick<IAsset, 'source'>[]): Promise<ReadonlyMap<string, IBuildAssetFile>> {
	const files = new Map<string, IBuildAssetFile>();
	for (const asset of assets) {
		const path = normalizeAssetSourcePath(asset.source);
		if (path === undefined || files.has(path)) {
			continue;
		}
		const resource = joinPath(root, ...path.split('/'));
		let file: IBuildAssetFile;
		try {
			const stat = await fileService.stat(resource);
			if (stat.isDirectory) {
				file = Object.freeze({ state: BuildAssetFileState.Directory });
			} else if (!stat.isFile) {
				file = Object.freeze({ state: BuildAssetFileState.Unreadable, reason: 'not a regular file' });
			} else {
				file = Object.freeze({ state: BuildAssetFileState.File, bytes: (await fileService.readFile(resource)).value.buffer });
			}
		} catch (error) {
			file = toFileOperationResult(error as Error) === FileOperationResult.FILE_NOT_FOUND
				? Object.freeze({ state: BuildAssetFileState.Missing })
				: Object.freeze({ state: BuildAssetFileState.Unreadable, reason: error instanceof Error ? error.message : String(error) });
		}
		files.set(path, file);
	}
	return files;
}

// #endregion
