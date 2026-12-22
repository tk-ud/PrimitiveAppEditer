/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Library Release, GitHub Release host (library.release-distribution)
 *  Specification SSOT: docs/primitive-app-editor/Library Release.md (6.1 GitHub Release)
 *--------------------------------------------------------------------------------------------*/

import type { IPublishedRelease, IReleaseHost } from './release.ts';

export interface IGitHubReleaseOptions {
	/** e.g. https://api.github.com */
	readonly api: string;
	/** `<owner>/<repo>` */
	readonly repository: string;
	readonly token: string;
	/** The commit a new tag points to. */
	readonly commit: string;
}

interface IGitHubRelease {
	readonly id: number;
	readonly tag_name: string;
	readonly draft: boolean;
	readonly html_url: string;
	readonly upload_url: string;
	readonly assets: readonly { readonly id: number; readonly name: string }[];
}

const PAGE = 100;

export function createGitHubReleaseHost({ api, repository, token, commit }: IGitHubReleaseOptions): IReleaseHost {
	const root = `${api}/repos/${repository}`;

	async function request(method: string, url: string, init: { readonly accept?: string; readonly type?: string; readonly body?: string | Uint8Array } = {}): Promise<Response> {
		const response = await fetch(url, {
			method, body: init.body as BodyInit | undefined,
			headers: {
				'authorization': `Bearer ${token}`, 'accept': init.accept ?? 'application/vnd.github+json', 'x-github-api-version': '2022-11-28',
				...(init.type === undefined ? {} : { 'content-type': init.type }),
			},
		});
		if (!response.ok) {
			throw new Error(`${method} ${url} answered ${response.status}: ${(await response.text()).slice(0, 500)}`);
		}
		return response;
	}
	const send = async <T>(method: string, url: string, body: unknown) => await (await request(method, url, { type: 'application/json', body: JSON.stringify(body) })).json() as T;

	async function list<T>(path: string): Promise<T[]> {
		const all: T[] = [];
		for (let page = 1; ; page++) {
			const items = await (await request('GET', `${root}/${path}?per_page=${PAGE}&page=${page}`)).json() as T[];
			all.push(...items);
			if (items.length < PAGE) {
				return all;
			}
		}
	}

	return {
		async published() {
			// A draft has no tag yet and is not published.
			const releases = (await list<IGitHubRelease>('releases')).filter(release => !release.draft && release.tag_name.startsWith('lib-'));
			const refs = await (await request('GET', `${root}/git/matching-refs/tags/lib-`)).json() as { readonly ref: string }[];
			const tags = new Set([...refs.map(({ ref }) => ref.slice('refs/tags/'.length)), ...releases.map(release => release.tag_name)]);
			return [...tags].map((tag): IPublishedRelease => ({
				tag,
				assets: (releases.find(release => release.tag_name === tag)?.assets ?? []).map(({ id, name }) => ({
					name,
					download: async () => new Uint8Array(await (await request('GET', `${root}/releases/assets/${id}`, { accept: 'application/octet-stream' })).arrayBuffer()),
				})),
			}));
		},

		async publish(tag, asset, bytes, notes) {
			// The tag appears only when the draft, which already has its asset, is published.
			const draft = await send<IGitHubRelease>('POST', `${root}/releases`, { tag_name: tag, target_commitish: commit, name: tag, body: notes, draft: true });
			try {
				await request('POST', `${draft.upload_url.replace(/\{.*$/, '')}?name=${encodeURIComponent(asset)}`, { type: 'application/octet-stream', body: bytes });
				// `latest` stays the Editor Release.
				return (await send<IGitHubRelease>('PATCH', `${root}/releases/${draft.id}`, { draft: false, make_latest: 'false' })).html_url;
			} catch (error) {
				const { draft: unpublished } = await (await request('GET', `${root}/releases/${draft.id}`)).json() as IGitHubRelease;
				if (unpublished) {
					await request('DELETE', `${root}/releases/${draft.id}`);
				}
				throw error;
			}
		},
	};
}
