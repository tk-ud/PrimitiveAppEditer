/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - AWS Lambda / DynamoDB fixture, static build of the frontend (library.aws-lambda-dynamodb-release-fixture)
 *  Usage: npm run build:frontend     libraries/ (library-fetch) -> build/site/
 *--------------------------------------------------------------------------------------------*/

import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const application = dirname(dirname(fileURLToPath(import.meta.url)));
const site = join(application, 'build', 'site');

// The Libraries import each other by the directories of their kinds.
const directories = {
	'primitive-typescript': 'primitiveLibrary',
	'runtime-typescript': 'runtimeLibrary',
	'host-browser-typescript': 'hostLibrary',
	'renderer-projection-typescript': 'rendererLibrary',
	'renderer-react': 'rendererLibrary',
};
const sources = join(application, 'build', 'frontend', 'libraries');
rmSync(sources, { recursive: true, force: true });
for (const [id, directory] of Object.entries(directories)) {
	const library = join(application, 'libraries', id);
	if (!existsSync(join(library, 'library.json'))) {
		throw new Error(`${id} is not in libraries/: run library-fetch (README.md)`);
	}
	cpSync(library, join(sources, directory), { recursive: true });
}

rmSync(site, { recursive: true, force: true });
mkdirSync(site, { recursive: true });
await build({
	entryPoints: [join(application, 'frontend', 'main.tsx')],
	outfile: join(site, 'main.js'),
	alias: { libraries: sources },
	bundle: true, minify: true, format: 'esm', platform: 'browser', target: 'es2022', jsx: 'automatic', tsconfigRaw: {},
	define: { 'process.env.NODE_ENV': '"production"' },
});
for (const file of ['index.html', 'config.json']) {
	cpSync(join(application, 'frontend', file), join(site, file));
}
