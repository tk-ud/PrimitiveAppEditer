/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Library Release tools, bundling (library.release-distribution)
 *  Specification SSOT: docs/primitive-app-editor/Library Release.md (7.2 library-fetch, 5.2 determinism)
 *
 *  Usage (repo root, after `npm ci --ignore-scripts` in this directory):
 *    node --experimental-strip-types tools/primitive-app-editor/library-release/build.ts <out file>     write library-fetch
 *--------------------------------------------------------------------------------------------*/

import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const toolDirectory = dirname(fileURLToPath(import.meta.url));
export const repositoryRoot = resolve(toolDirectory, '../../..');
export const buildDirectory = join(repositoryRoot, '.build', 'library-release');

/**
 * One ES module without a dependency outside the Node.js standard library. The output depends on the sources and the esbuild
 * version pinned in package-lock.json only: no tsconfig.json is read and no absolute path is written.
 */
async function bundle(entry: string): Promise<Uint8Array> {
	const { outputFiles, metafile } = await build({
		absWorkingDir: repositoryRoot,
		entryPoints: [join(toolDirectory, entry)],
		bundle: true, write: false, metafile: true,
		platform: 'node', target: 'node20', format: 'esm', charset: 'utf8', legalComments: 'none',
		tsconfigRaw: {}, logLevel: 'silent',
	});
	const external = Object.values(metafile.outputs).flatMap(output => output.imports).find(({ path }) => !path.startsWith('node:'));
	if (external) {
		throw new Error(`${entry} imports '${external.path}', which is not a Node.js standard module`);
	}
	return outputFiles[0].contents;
}

/** The library-fetch release asset. */
export const buildLibraryFetch = () => bundle('fetch/main.ts');

/** release/release.ts with the Editor modules it imports (they use `const enum`, which Node.js cannot strip). */
export async function loadRelease(): Promise<typeof import('./release/release.ts')> {
	const file = join(buildDirectory, 'release.mjs');
	mkdirSync(buildDirectory, { recursive: true });
	writeFileSync(file, await bundle('release/release.ts'));
	return import(pathToFileURL(file).href);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
	const target = process.argv[2];
	if (!target) {
		throw new Error('usage: build.ts <out file>');
	}
	mkdirSync(dirname(resolve(target)), { recursive: true });
	writeFileSync(target, await buildLibraryFetch());
}
