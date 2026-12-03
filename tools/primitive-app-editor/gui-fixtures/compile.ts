/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - GUI Verification Fixture Generator build step (tooling.gui-fixtures)
 *  Compiles fixtures.ts (and the src/ Services it imports) into <repo>/.build/gui-fixtures, inside the
 *  repository so the compiled modules resolve node_modules (@vscode/sqlite3) from the repository root.
 *--------------------------------------------------------------------------------------------*/

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
export const buildDirectory = join(repositoryRoot, '.build', 'gui-fixtures');

/**
 * The repository TypeScript compiler entry (a JavaScript file run with this Node.js). Not
 * `node_modules/.bin/tsc`: that is an OS shell shim (`tsc.cmd` on Windows) which `spawnSync` cannot
 * start without a shell, so the same command line would not work on Windows / macOS / Linux.
 */
export const typescriptCompiler = join(repositoryRoot, 'node_modules', 'typescript', 'lib', 'tsc.js');

/** The command that starts the repository TypeScript compiler: the running Node.js executable + tsc.js. */
export function typescriptCompilerCommand(args: readonly string[]): { readonly command: string; readonly args: readonly string[] } {
	return { command: process.execPath, args: [typescriptCompiler, ...args] };
}

/** Returns the path of the compiled generator module (fixtures.js). */
export function compileGenerator(): string {
	if (!existsSync(typescriptCompiler)) {
		throw new Error(`gui-fixtures: ${typescriptCompiler} not found; run 'npm ci' in the repository root first`);
	}
	const generator = join(buildDirectory, 'tools', 'primitive-app-editor', 'gui-fixtures', 'fixtures.js');
	// A previous emit must never stand in for a failed one.
	rmSync(generator, { force: true });
	mkdirSync(buildDirectory, { recursive: true });
	const tsc = typescriptCompilerCommand([
		'--outDir', buildDirectory, '--rootDir', repositoryRoot,
		'--module', 'esnext', '--target', 'es2022', '--moduleResolution', 'bundler',
		'--skipLibCheck', '--noEmitOnError', 'false', '--experimentalDecorators', '--useDefineForClassFields', 'false', '--types', 'node',
		join(repositoryRoot, 'tools', 'primitive-app-editor', 'gui-fixtures', 'fixtures.ts'),
	]);
	const result = spawnSync(tsc.command, tsc.args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
	// tsc reports type errors of unrelated Code OSS sources (non-zero status); only a missing emit is a failure.
	if (!existsSync(generator)) {
		throw new Error(`gui-fixtures: compile failed (${result.error ? `spawn: ${result.error.message}` : result.status}): ${`${result.stdout ?? ''}${result.stderr ?? ''}`.slice(-2000)}`);
	}
	writeFileSync(join(buildDirectory, 'package.json'), '{"type":"module"}\n');
	return generator;
}
