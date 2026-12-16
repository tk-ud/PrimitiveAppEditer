/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Asset Resource Integration checks (build.asset-web-integration)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Asset Resource Integration),
 *  Deploy Configuration.md 7.2 E2E step 11.
 *  Shared by the Deploy E2E (run.ts) and the generated C# contract test (contract.ts).
 *--------------------------------------------------------------------------------------------*/

import { createHash } from 'node:crypto';
import type { IDomRendererCanvas } from './renderer-check.ts';

type Check = (name: string, ok: boolean, detail?: string) => void;

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** The Working Directory source of each selected Asset with its SHA-256 (the reference every check compares with). */
export function assetSources(fixture: any): { uuid: string; source: string; bytes: Uint8Array; sha256: string }[] {
	return fixture.SELECTED_ASSETS.map((uuid: string) => {
		const source = fixture.assetSource(uuid);
		const bytes = fixture.ASSET_SOURCES[source];
		return { uuid, source, bytes, sha256: sha256(bytes) };
	});
}

/**
 * Output checks (no Editor, no running Application): Resources under ui/public/assets/ and api/Assets/ carry the exact source
 * bytes, both Manifests list exactly the selected Assets with the source SHA-256, the unselected Asset is absent, a rebuild is
 * byte-identical, and no Output file refers to a Working Directory path / project.sqlite.
 */
export function checkAssetOutput(first: { files: Record<string, string>; assets: Record<string, Uint8Array> }, rebuilt: { files: Record<string, string>; assets: Record<string, Uint8Array> }, fixture: any, check: Check, workingDirectory: string): void {
	const sources = assetSources(fixture);
	const frontend = JSON.parse(first.files['ui/lib/asset-manifest.json']).assets;
	const backend = JSON.parse(first.files['api/Assets/asset-manifest.json']).assets;
	for (const [label, manifest, prefix, resourcePrefix] of [['frontend', frontend, 'ui/public/assets/', 'assets/'], ['backend', backend, 'api/Assets/', 'Assets/']] as const) {
		check(`Asset Manifest (${label}): exactly the selected Assets, in Definition order`, JSON.stringify(manifest.map((entry: any) => entry.uuid)) === JSON.stringify(sources.map(s => s.uuid)), JSON.stringify(manifest));
		for (const source of sources) {
			const entry = manifest.find((candidate: any) => candidate.uuid === source.uuid);
			const path = `${prefix}${entry?.resource.slice(resourcePrefix.length)}`;
			const bytes = first.assets[path];
			check(`Asset Resource (${label}) ${source.source} -> ${path}: bytes = Working Directory source, sha256 = Manifest`,
				entry !== undefined && entry.resource.startsWith(resourcePrefix) && bytes !== undefined && sha256(bytes) === source.sha256 && entry.sha256 === source.sha256 && entry.size === source.bytes.byteLength,
				JSON.stringify(entry));
		}
	}
	check('Same-name files in different directories are distinct Assets (different UUIDs, different Resources)',
		new Set(sources.map(s => s.source.split('/').pop())).size === 1 && new Set(Object.keys(first.assets)).size === sources.length * 2 && new Set(sources.map(s => s.sha256)).size === sources.length);
	const unselected = fixture.ASSET_UNSELECTED as string;
	const everything = [...Object.keys(first.files), ...Object.keys(first.assets)];
	check('The unselected Asset is absent from the Output (no Resource, no Manifest / Definition entry)',
		!everything.some(path => path.includes(unselected)) && !Object.values(first.files).some(content => content.includes(unselected)));
	check('Rebuild: Manifests, Resources and the generated resolvers are byte-identical',
		JSON.stringify(Object.keys(rebuilt.assets)) === JSON.stringify(Object.keys(first.assets))
		&& Object.entries(first.assets).every(([path, bytes]) => Buffer.compare(Buffer.from(bytes), Buffer.from(rebuilt.assets[path])) === 0)
		&& ['ui/lib/asset-manifest.json', 'api/Assets/asset-manifest.json', 'ui/lib/assets.ts', 'api/AssetResolver.cs', 'application.definition.json'].every(path => first.files[path] === rebuilt.files[path]));
	const leaks = Object.entries(first.files).filter(([, content]) => content.includes('project.sqlite') || content.includes(workingDirectory) || sources.some(s => content.includes(s.source)));
	check('No Output file refers to the Working Directory (absolute path / Asset source path) or project.sqlite', leaks.length === 0, leaks.map(([path]) => path).join(', '));
	// 31. Renderer Library Integration: Core Renderers resolve the Asset through the Projection Host (resolveAsset -> resource = url;
	// an unknown uuid is a Projection failure of that Binding), Application Renderers receive the resolveAsset descriptor.
	const renderers = first.files['ui/lib/renderers.tsx'];
	check('Generated UI resolves asset inputs to descriptors (resolveAsset url, never the bare asset_uuid) and reports unresolved Assets as a render error',
		renderers.includes('const asset = resolveAsset(uuid);') && renderers.includes('resource: asset.url') && renderers.includes('if (error instanceof AssetResolveError) {')
		&& renderers.includes(`resolveAsset((input as { readonly asset_uuid: string }).asset_uuid)`) && renderers.includes('applicationRendererErrorHandler?.(binding_uuid, executor, reason);'));
	check('Generated API registers IAssetResolver and serves no Asset HTTP endpoint', first.files['api/Program.cs'].includes('AddSingleton<IAssetResolver>') && !/Map(Get|Post)\("\/(api\/)?assets/i.test(first.files['api/Program.cs'])
		&& first.files['api/PrimitiveApplication.Api.csproj'].includes('<Content Include="Assets/**" CopyToOutputDirectory="PreserveNewest" CopyToPublishDirectory="PreserveNewest" />'));
}

/** Backend: GET /asset-check/{uuid} (fixture Application Module) reads each Asset through IAssetResolver.Resolve(uuid).OpenRead(). */
export async function checkBackendAssets(base: string, fixture: any, check: Check, label: string): Promise<void> {
	for (const source of assetSources(fixture)) {
		const response = await fetch(`${base}/asset-check/${source.uuid}`);
		const body: any = response.status === 200 ? await response.json() : await response.text();
		check(`${label}: IAssetResolver.Resolve(${source.source}).OpenRead() bytes = Manifest sha256 = Working Directory source`,
			response.status === 200 && body.read_sha256 === source.sha256 && body.sha256 === source.sha256 && body.read_size === source.bytes.byteLength && body.resource.startsWith('Assets/'), JSON.stringify(body));
	}
	const hero = await (await fetch(`${base}/asset-check/${fixture.ASSET_HERO.toUpperCase()}`)).json();
	check(`${label}: descriptor carries the Registry values (kind / name / label / metadata) and media_type`, hero.kind === 'sprite' && hero.name === 'hero' && hero.label === 'Hero' && hero.metadata?.frames === 1 && hero.media_type === 'image/png', JSON.stringify(hero));
	const unknown = await fetch(`${base}/asset-check/${fixture.ASSET_UNKNOWN}`);
	const unknownBody: any = await unknown.json().catch(() => undefined);
	check(`${label}: an unknown uuid throws AssetNotFoundException`, unknown.status === 404 && unknownBody?.error === 'AssetNotFoundException' && unknownBody?.uuid === fixture.ASSET_UNKNOWN, JSON.stringify(unknownBody));
	for (const path of [`/Assets/${fixture.ASSET_HERO}.png`, `/assets/${fixture.ASSET_HERO}.png`, '/Assets/asset-manifest.json', `/api/assets/${fixture.ASSET_HERO}`]) {
		const response = await fetch(`${base}${path}`);
		check(`${label}: no Asset HTTP endpoint is generated (GET ${path} -> 404)`, response.status === 404, String(response.status));
	}
}

/**
 * Frontend: the browser result of /asset-check (resolveAsset(uuid).url fetched and hashed in the browser), the unselected Asset
 * is not served, and the Sprite Renderer Binding on the generated page receives the resolved descriptor.
 */
export async function checkFrontendAssets(ui: string, page: { results: any; requests: string[] }, canvas: IDomRendererCanvas, fixture: any, check: Check, label: string): Promise<void> {
	const sources = assetSources(fixture);
	check(`${label}: assets lists exactly the selected Assets`, JSON.stringify(page.results.assets) === JSON.stringify(sources.map(s => s.uuid)), JSON.stringify(page.results).slice(0, 400));
	for (const source of sources) {
		const result = page.results.checked?.find((candidate: any) => candidate.descriptor.uuid === source.uuid);
		check(`${label}: resolveAsset(${source.source}).url bytes (browser SHA-256) = Manifest sha256 = Working Directory source`,
			result?.status === 200 && result.sha256 === source.sha256 && result.descriptor.sha256 === source.sha256 && result.size === source.bytes.byteLength
			&& result.descriptor.url === `/assets/${source.uuid}.png` && result.descriptor.media_type === 'image/png', JSON.stringify(result));
		const direct = await fetch(`${ui}${result?.descriptor.url}`);
		check(`${label}: ${result?.descriptor.url} is served by Next.js as a static file with the source bytes`, direct.status === 200 && sha256(new Uint8Array(await direct.arrayBuffer())) === source.sha256, String(direct.status));
	}
	const hero = page.results.checked?.find((candidate: any) => candidate.descriptor.uuid === fixture.ASSET_HERO)?.descriptor;
	check(`${label}: descriptor = { uuid, kind, name, label, metadata, media_type, size, sha256, url } with the Registry values`,
		JSON.stringify(Object.keys(hero ?? {})) === JSON.stringify(['uuid', 'kind', 'name', 'label', 'metadata', 'media_type', 'size', 'sha256', 'url']) && hero.kind === 'sprite' && hero.label === 'Hero' && hero.metadata?.frames === 1, JSON.stringify(hero));
	check(`${label}: an unknown uuid throws AssetResolveError (no fallback)`, page.results.unknown?.error === 'AssetResolveError' && page.results.unknown?.uuid === fixture.ASSET_UNKNOWN, JSON.stringify(page.results.unknown));
	check(`${label}: the browser requested no API / Editor endpoint for Assets`, !page.requests.some(url => url.includes(':8080')), page.requests.join(' '));
	for (const extension of ['.bin', '.png', '']) {
		const response = await fetch(`${ui}/assets/${fixture.ASSET_UNSELECTED}${extension}`);
		check(`${label}: the unselected Asset is not served (/assets/${fixture.ASSET_UNSELECTED}${extension} -> 404)`, response.status === 404, String(response.status));
	}
	const heroSource = sources.find(s => s.uuid === fixture.ASSET_HERO)!;
	const sprite = canvas.items.find(item => item.executor === 'Sprite');
	const drawn = sprite?.image ? await fetch(`${ui}${sprite.image}`) : undefined;
	const drawnSha = drawn?.status === 200 ? sha256(new Uint8Array(await drawn.arrayBuffer())) : undefined;
	check(`${label}: the Sprite Renderer Binding on the generated page draws the resolved Asset (resolveAsset url; bytes = Manifest sha256), not the bare asset_uuid`,
		sprite?.error === undefined && sprite?.image === `/assets/${fixture.ASSET_HERO}.png` && drawnSha === heroSource.sha256 && !canvas.json, JSON.stringify(sprite));
}
