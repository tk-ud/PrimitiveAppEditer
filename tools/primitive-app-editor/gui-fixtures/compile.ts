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

/** Returns the path of the compiled generator module (fixtures.js). */
export function compileGenerator(): string {
	const tsc = join(repositoryRoot, 'node_modules', '.bin', 'tsc');
	if (!existsSync(tsc)) {
		throw new Error(`gui-fixtures: ${tsc} not found; run 'npm ci' in the repository root first`);
	}
	const generator = join(buildDirectory, 'tools', 'primitive-app-editor', 'gui-fixtures', 'fixtures.js');
	// A previous emit must never stand in for a failed one.
	rmSync(generator, { force: true });
	mkdirSync(buildDirectory, { recursive: true });
	const result = spawnSync(tsc, [
		'--outDir', buildDirectory, '--rootDir', repositoryRoot,
		'--module', 'esnext', '--target', 'es2022', '--moduleResolution', 'bundler',
		'--skipLibCheck', '--noEmitOnError', 'false', '--experimentalDecorators', '--useDefineForClassFields', 'false', '--types', 'node',
		join(repositoryRoot, 'tools', 'primitive-app-editor', 'gui-fixtures', 'fixtures.ts'),
	], { encoding: 'utf8' });
	// tsc reports type errors of unrelated Code OSS sources (non-zero status); only a missing emit is a failure.
	if (!existsSync(generator)) {
		throw new Error(`gui-fixtures: compile failed (${result.status}): ${`${result.stdout ?? ''}${result.stderr ?? ''}`.slice(-2000)}`);
	}
	writeFileSync(join(buildDirectory, 'package.json'), '{"type":"module"}\n');
	return generator;
}
