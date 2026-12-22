/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - library-fetch, entry point (library.release-distribution)
 *  Specification SSOT: docs/primitive-app-editor/Library Release.md (7.2 library-fetch)
 *--------------------------------------------------------------------------------------------*/

import { runLibraryFetch } from './cli.ts';

process.exitCode = await runLibraryFetch(process.argv.slice(2), { out: line => console.log(line), error: line => console.error(line) });
