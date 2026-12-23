#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - AWS Lambda / DynamoDB fixture, generation and drift check (library.aws-lambda-dynamodb-release-fixture)
 *  Specification SSOT: docs/primitive-app-editor/AWS Lambda DynamoDB Library.md (10. external Build fixture)
 *
 *  Usage (repo root, after `npm ci --ignore-scripts`):
 *    node --experimental-strip-types tools/primitive-app-editor/aws-lambda-dynamodb-fixture/generate/generate.ts [--check]
 *
 *  Writes the committed files the Editor decides (its Build output, the Lock, the results of the Editor Runtime), or with --check
 *  fails when one of them differs.
 *--------------------------------------------------------------------------------------------*/

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';

const directory = dirname(fileURLToPath(import.meta.url));
const fixture = dirname(directory);
const root = resolve(fixture, '../../..');
const out = join(root, '.build', 'aws-lambda-dynamodb-fixture');

async function loadAuthoring(): Promise<typeof import('./authoring.ts')> {
	const module = join(out, 'tools/primitive-app-editor/aws-lambda-dynamodb-fixture/generate/authoring.js');
	rmSync(out, { recursive: true, force: true });
	mkdirSync(out, { recursive: true });
	const { stdout } = spawnSync(process.execPath, [join(root, 'node_modules/typescript/lib/tsc.js'), '--outDir', out, '--rootDir', root, '--module', 'esnext', '--target', 'es2022',
		'--moduleResolution', 'bundler', '--skipLibCheck', '--noEmitOnError', 'false', '--experimentalDecorators', '--types', 'node', join(directory, 'authoring.ts')], { encoding: 'utf8', maxBuffer: 1 << 26 });
	// tsc also reports Code OSS sources, which need the options of the repository; errors of the fixture are errors here.
	const errors = (stdout ?? '').split('\n').filter(line => line.startsWith('tools/'));
	if (!existsSync(module) || errors.length > 0) {
		throw new Error(`the fixture does not compile\n${errors.join('\n') || (stdout ?? '').slice(-2000)}`);
	}
	writeFileSync(join(out, 'package.json'), '{"type":"module"}\n');
	return import(pathToFileURL(module).href);
}

/** The Storage of the Editor Preview: the Editor DDL on SQLite. */
function openDatabase(ddl: string) {
	const database = new DatabaseSync(':memory:');
	database.exec(ddl);
	type Parameters = readonly (string | number | null)[];
	const statements = {
		exec: async (sql: string) => { database.exec(sql); },
		run: async (sql: string, parameters: Parameters = []) => ({ changes: Number(database.prepare(sql).run(...parameters).changes) }),
		get: async (sql: string, parameters: Parameters = []) => database.prepare(sql).get(...parameters),
		all: async (sql: string, parameters: Parameters = []) => database.prepare(sql).all(...parameters),
	};
	return {
		async transaction<T>(work: (value: any) => Promise<T>): Promise<T> {
			database.exec('BEGIN');
			try {
				const result = await work(statements);
				database.exec('COMMIT');
				return result;
			} catch (error) {
				database.exec('ROLLBACK');
				throw error;
			}
		},
	};
}

const { generateFixture } = await loadAuthoring();
const ledger = readFileSync(join(root, 'src/vs/workbench/contrib/primitiveAppEditor/common/libraryRelease/ledger.json'), 'utf8');
const files = await generateFixture(ledger, openDatabase);
if (process.argv.includes('--check')) {
	const differing = Object.entries(files).filter(([name, content]) => !existsSync(join(fixture, name)) || readFileSync(join(fixture, name), 'utf8') !== content).map(([name]) => name);
	differing.forEach(name => console.error(`${name} differs from the Editor: run generate.ts`));
	process.exitCode = differing.length > 0 ? 1 : 0;
} else {
	Object.entries(files).forEach(([name, content]) => writeFileSync(join(fixture, name), content));
}
console.log(`${Object.keys(files).length} files`);
