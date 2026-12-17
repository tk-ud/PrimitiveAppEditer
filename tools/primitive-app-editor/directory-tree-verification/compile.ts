/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Directory Tree Projection real GitHub verification: build step
 *  (github-actions.directory-tree-verification)
 *  Compiles scaffold.ts (and the src/ Services it imports) into <repo>/.build/directory-tree-verification with the
 *  repository TypeScript compiler (run 'npm ci --ignore-scripts' in the repository root first).
 *--------------------------------------------------------------------------------------------*/

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
export const buildDirectory = join(repositoryRoot, '.build', 'directory-tree-verification');

/** The repository TypeScript compiler entry, started with this Node.js (no OS shell shim). */
export const typescriptCompiler = join(repositoryRoot, 'node_modules', 'typescript', 'lib', 'tsc.js');

export interface IScaffoldModule {
	scaffoldDirectoryTreeProjection(workingDirectory: string): Promise<{ readonly target: string; readonly content: string; readonly log: readonly string[] }>;
	builtinWorkflow(): string;
	builtinReadmeExample(): string;
	generationStepScript(workflow: string): string;
}

/** Compiles scaffold.ts and returns the path of the emitted module. A previous emit never stands in for a failed one. */
export function compileScaffold(): string {
	if (!existsSync(typescriptCompiler)) {
		throw new Error(`directory-tree-verification: ${typescriptCompiler} not found; run 'npm ci --ignore-scripts' in the repository root first`);
	}
	const emitted = join(buildDirectory, 'tools', 'primitive-app-editor', 'directory-tree-verification', 'scaffold.js');
	rmSync(emitted, { force: true });
	mkdirSync(buildDirectory, { recursive: true });
	const result = spawnSync(process.execPath, [
		typescriptCompiler,
		'--outDir', buildDirectory, '--rootDir', repositoryRoot,
		'--module', 'esnext', '--target', 'es2022', '--moduleResolution', 'bundler',
		'--skipLibCheck', '--noEmitOnError', 'false', '--experimentalDecorators', '--useDefineForClassFields', 'false', '--types', 'node',
		join(repositoryRoot, 'tools', 'primitive-app-editor', 'directory-tree-verification', 'scaffold.ts'),
	], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
	// tsc reports type errors of unrelated Code OSS sources (non-zero status); only a missing emit is a failure.
	if (!existsSync(emitted)) {
		throw new Error(`directory-tree-verification: compile failed (${result.error ? `spawn: ${result.error.message}` : result.status}): ${`${result.stdout ?? ''}${result.stderr ?? ''}`.slice(-2000)}`);
	}
	writeFileSync(join(buildDirectory, 'package.json'), '{"type":"module"}\n');
	return emitted;
}

export async function loadScaffold(): Promise<IScaffoldModule> {
	return await import(pathToFileURL(compileScaffold()).href) as IScaffoldModule;
}
