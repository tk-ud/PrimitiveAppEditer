/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Asset Editor Tab (editor.renderer-asset-editor)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (39. Asset Editor Tab)
 *  Boundary: App Editer.md (29. Asset, 39. Tab / Inspector Property Boundary), Editor UI.md (10, 12, 15, 19)
 *--------------------------------------------------------------------------------------------*/

import { encodeBase64, VSBuffer } from '../../../../base/common/buffer.js';
import { hasKey } from '../../../../base/common/types.js';
import { AssetKind, IAsset } from './assetRegistry.js';
import { normalizeWorkingDirectoryPath } from './buildValidation.js';
import { IDynamicResolveContext } from './dynamicResolve.js';
import { getRegistryDisplayText } from './registryIdentity.js';

/**
 * Asset Editor = kind / source display and Preview of the Asset (App Editer 39). The Asset is a file of the Working Directory
 * registered by the Asset Scan (`<Project>/assets/ -> Directory Scan -> Asset Resolve -> Asset Registry`, App Editer
 * 29): the Tab shows the registered `kind` / `source` (/ `metadata`) and previews the file, read only. It never
 * writes the file nor the Asset Registry, and never derives an Asset from the file it reads. A Preview reads only
 * `source` below `assets/` of the Working Directory; a `source` outside it is not read.
 */

/** Largest file the Preview reads as an inline image. */
export const ASSET_PREVIEW_IMAGE_LIMIT = 8 * 1024 * 1024;
/** Largest text excerpt (bytes) a shader Preview shows. */
export const ASSET_PREVIEW_TEXT_LIMIT = 64 * 1024;

export interface IAssetEditorView {
	readonly uuid: string;
	readonly label: string;
	readonly kind: AssetKind;
	readonly source: string;
	/** `metadata` as `key: JSON` lines. */
	readonly metadata: readonly (readonly [string, string])[];
	/** renderer_binding entries that bind this Asset. */
	readonly bindings: number;
}

function sameUuid(a: string, b: string): boolean {
	return a.toLowerCase() === b.toLowerCase();
}

/** The Asset Editor Tab content of the Asset `uuid`; `undefined` when it is not in the Asset Registry. */
export function createAssetEditorView(context: Pick<IDynamicResolveContext, 'assets' | 'rendererBindings'>, uuid: string): IAssetEditorView | undefined {
	const asset = context.assets.find(candidate => sameUuid(candidate.uuid, uuid));
	if (!asset) {
		return undefined;
	}
	const bindings = context.rendererBindings.filter(binding => Object.values(binding.bindings).some(value => hasKey(value, { asset_uuid: true }) && sameUuid(value.asset_uuid, asset.uuid)));
	return Object.freeze({
		uuid: asset.uuid,
		label: getRegistryDisplayText(asset),
		kind: asset.kind,
		source: asset.source,
		metadata: Object.freeze(Object.entries(asset.metadata).map(([key, value]) => Object.freeze([key, JSON.stringify(value)] as const))),
		bindings: bindings.length,
	});
}

// #region Preview

export const enum AssetPreviewKind {
	/** Inline image (`data:` URI). */
	Image = 'image',
	/** Text excerpt (shader source). */
	Text = 'text',
	/** The file exists; the kind / format has no inline Preview. */
	None = 'none',
	/** No file at `source`. */
	Missing = 'missing',
	/** `source` is not below `assets/` of the Working Directory: it is not read. */
	Rejected = 'rejected',
}

export type IAssetPreview =
	| { readonly kind: AssetPreviewKind.Image; readonly size: number; readonly mime: string; readonly uri: string }
	| { readonly kind: AssetPreviewKind.Text; readonly size: number; readonly text: string; readonly truncated: boolean }
	| { readonly kind: AssetPreviewKind.None; readonly size: number; readonly reason: string }
	| { readonly kind: AssetPreviewKind.Missing; readonly path: string }
	| { readonly kind: AssetPreviewKind.Rejected; readonly reason: string };

/** Read-only access to the Working Directory files (paths relative to it, `/` separated). */
export interface IAssetFileReader {
	/** Size of the file; `undefined` when there is no file. */
	size(path: string): Promise<number | undefined>;
	/** The first `limit` bytes of the file. */
	read(path: string, limit: number): Promise<VSBuffer>;
}

const imageMimeTypes: Readonly<Record<string, string>> = Object.freeze({
	png: 'image/png',
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	gif: 'image/gif',
	webp: 'image/webp',
	bmp: 'image/bmp',
	svg: 'image/svg+xml',
});

function extension(path: string): string {
	const name = path.slice(path.lastIndexOf('/') + 1);
	const dot = name.lastIndexOf('.');
	return dot <= 0 ? '' : name.slice(dot + 1).toLowerCase();
}

/** The Working Directory path a Preview may read for `source`; `undefined` when it is not below `assets/`. */
export function assetPreviewPath(source: string): string | undefined {
	const path = normalizeWorkingDirectoryPath(source);
	return path !== undefined && path.startsWith('assets/') ? path : undefined;
}

/** Preview of the Asset's file: image / sprite as an inline image, shader as text, other kinds as file information. */
export async function loadAssetPreview(asset: Pick<IAsset, 'kind' | 'source'>, reader: IAssetFileReader): Promise<IAssetPreview> {
	const path = assetPreviewPath(asset.source);
	if (path === undefined) {
		return Object.freeze({ kind: AssetPreviewKind.Rejected, reason: `source '${asset.source}' is not a file below assets/ of the Working Directory` });
	}
	const size = await reader.size(path);
	if (size === undefined) {
		return Object.freeze({ kind: AssetPreviewKind.Missing, path });
	}
	switch (asset.kind) {
		case AssetKind.Image:
		case AssetKind.Sprite: {
			const mime = imageMimeTypes[extension(path)];
			if (!mime) {
				return Object.freeze({ kind: AssetPreviewKind.None, size, reason: `no inline Preview for the '${extension(path) || 'unknown'}' image format` });
			}
			if (size > ASSET_PREVIEW_IMAGE_LIMIT) {
				return Object.freeze({ kind: AssetPreviewKind.None, size, reason: 'the image is too large for an inline Preview' });
			}
			const content = await reader.read(path, size);
			return Object.freeze({ kind: AssetPreviewKind.Image, size, mime, uri: `data:${mime};base64,${encodeBase64(content)}` });
		}
		case AssetKind.Shader: {
			const content = await reader.read(path, Math.min(size, ASSET_PREVIEW_TEXT_LIMIT));
			return Object.freeze({ kind: AssetPreviewKind.Text, size, text: content.toString(), truncated: size > ASSET_PREVIEW_TEXT_LIMIT });
		}
		default:
			return Object.freeze({ kind: AssetPreviewKind.None, size, reason: `no inline Preview for ${asset.kind} assets` });
	}
}

// #endregion

// #region Renderer Asset Resource (renderer.library-contract)

/** An image Asset whose display Resource could not be derived, with the reason (a diagnostic; never a UUID-only text). */
export interface IUnresolvedAssetResource {
	readonly asset: Pick<IAsset, 'uuid' | 'name' | 'source'>;
	readonly reason: string;
}

/**
 * Display Resources of the Assets a Renderer draws (27. Application Canvas Projection): the same Resource URI derivation
 * as the Asset Editor image preview ({@link loadAssetPreview}) for each image / sprite Asset. An Asset whose preview is not
 * an inline image (missing file, unsupported format, too large, outside assets/) gets no Resource and is reported in
 * `unresolved`; the Sprite Projection then rejects it as an unresolved Asset instead of showing the source text.
 */
export async function loadRendererAssetResources(
	assets: readonly Pick<IAsset, 'uuid' | 'name' | 'kind' | 'source'>[],
	preview: (asset: Pick<IAsset, 'kind' | 'source'>) => Promise<IAssetPreview>,
): Promise<{ readonly resources: ReadonlyMap<string, string>; readonly unresolved: readonly IUnresolvedAssetResource[] }> {
	const resources = new Map<string, string>();
	const unresolved: IUnresolvedAssetResource[] = [];
	for (const asset of assets) {
		if (asset.kind !== AssetKind.Image && asset.kind !== AssetKind.Sprite) {
			continue;
		}
		const result = await preview(asset);
		switch (result.kind) {
			case AssetPreviewKind.Image:
				resources.set(asset.uuid, result.uri);
				break;
			case AssetPreviewKind.Missing:
				unresolved.push(Object.freeze({ asset, reason: `file '${result.path}' is missing` }));
				break;
			case AssetPreviewKind.Text:
				unresolved.push(Object.freeze({ asset, reason: 'the file has no image preview' }));
				break;
			default:
				unresolved.push(Object.freeze({ asset, reason: result.reason }));
		}
	}
	return Object.freeze({ resources, unresolved: Object.freeze(unresolved) });
}

// #endregion
