#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - GUI Verification Fixture Generator CLI (tooling.gui-fixtures)
 *  Specification SSOT: docs/primitive-app-editor/GUI Debug Tool.md (17. Verification Fixture)
 *
 *  Usage (repo root, after `npm ci` and a Node build of @vscode/sqlite3, see README.md):
 *    node --experimental-strip-types tools/primitive-app-editor/gui-fixtures/generate.ts <fixture> <new-empty-dir> [--profile <user-data-dir>] [--profile-kind clean|invalid-template|timezone-tokyo|invalid-github-actions-template]
 *    node --experimental-strip-types tools/primitive-app-editor/gui-fixtures/generate.ts --plan <fixture-plan.json> <new-empty-root>
 *
 *  A separate CLI from the GUI Debug Tool (which never changes a Working Directory / project.sqlite).
 *  The generator module is compiled with the repository TypeScript into .build/gui-fixtures and run there,
 *  so the existing App Editor Services under src/ are used as they are.
 *--------------------------------------------------------------------------------------------*/

import { pathToFileURL } from 'node:url';
import { compileGenerator } from './compile.ts';

const generator = compileGenerator();
const { main } = await import(pathToFileURL(generator).href);
process.exitCode = await main(process.argv.slice(2));
