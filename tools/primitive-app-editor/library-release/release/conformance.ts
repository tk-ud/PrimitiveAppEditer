/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Library Release, conformance runners (library.release-distribution)
 *  Specification SSOT: docs/primitive-app-editor/Library Release.md (8. step 4), App Editer.md (17. / 22. / 27. Conformance)
 *--------------------------------------------------------------------------------------------*/

import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { repositoryRoot } from '../build.ts';
import { type IRunnerReport, parseDartTest, parseMocha, parseNodeTest, parseTrx, reportProblems } from './reports.ts';

const common = join(repositoryRoot, 'src/vs/workbench/contrib/primitiveAppEditor/common');
const tools = join(repositoryRoot, 'tools/primitive-app-editor');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

export interface IConformanceRunner {
	/** The Libraries whose sources it executes; the Editor Runtime runs the vectors too, but is not a released Library. */
	readonly libraries: readonly string[];
	readonly name: string;
	/** The Contract's vector directories, relative to common/. */
	readonly vectors: readonly string[];
	readonly directory: string;
	/** Every command must succeed; the last one runs the tests. */
	readonly commands: (results: string) => readonly (readonly string[])[];
	readonly report: (output: string, results: string) => IRunnerReport;
	/** Runners of one group build shared projects, so they never run at the same time. */
	readonly group?: string;
}

const mocha = (test: string, contract: string, name: string, library?: string): IConformanceRunner => ({
	libraries: library === undefined ? [] : [library], name, vectors: [`${contract}/vectors`], directory: repositoryRoot,
	commands: () => [[process.execPath, 'test/unit/node/index.js', '--runGlob', `vs/workbench/contrib/primitiveAppEditor/test/node/${test}.test.js`]],
	report: parseMocha,
});
const dotnet = (project: string, vectors: readonly string[], libraries: readonly string[], group?: string): IConformanceRunner => ({
	libraries, name: `${libraries.join(', ')} (dotnet test)`, vectors, group, directory: join(tools, project),
	commands: results => [['dotnet', 'test', '--logger', 'trx;LogFileName=report.trx', '--results-directory', results]],
	report: (_output, results) => parseTrx(readFileSync(join(results, 'report.trx'), 'utf8')),
});

/** Every runner of 17. / 22. / 27. Conformance and of the Host / Storage Conformance (Host Storage Library 11.). */
export const conformanceRunners: readonly IConformanceRunner[] = [
	mocha('primitiveLibrary', 'primitiveLibrary', 'primitive-typescript (mocha)', 'primitive-typescript'),
	dotnet('primitive-library-conformance/csharp', ['primitiveLibrary/vectors'], ['primitive-csharp']),
	{
		libraries: ['primitive-dart'], name: 'primitive-dart (dart test)', vectors: ['primitiveLibrary/vectors'], directory: join(tools, 'primitive-library-conformance/dart'),
		commands: () => [['dart', 'pub', 'get'], ['dart', 'test', '--reporter', 'json']],
		report: parseDartTest,
	},
	mocha('runtimeConformance', 'runtimeLibrary', 'Editor Runtime (mocha)'),
	mocha('runtimeLibraryTypescript', 'runtimeLibrary', 'runtime-typescript (mocha)', 'runtime-typescript'),
	dotnet('runtime-conformance/csharp', ['runtimeLibrary/vectors'], ['runtime-csharp']),
	mocha('rendererLibrary', 'rendererLibrary', 'renderer-projection-typescript (mocha)', 'renderer-projection-typescript'),
	{
		libraries: ['renderer-react'], name: 'renderer-react (npm test)', vectors: ['rendererLibrary/vectors'], directory: join(tools, 'renderer-library-conformance/react'),
		commands: () => [[npm, 'ci'], [npm, 'test']],
		report: parseNodeTest,
	},
	// The Storage Port is verified through the reference adapter; the others need a real PostgreSQL, DynamoDB Local or the Lambda
	// Runtime Interface Emulator, and fail without it.
	dotnet('storage-library-conformance/csharp', ['storageLibrary/vectors'], ['storage-port-csharp'], 'host-storage'),
	dotnet('storage-library-conformance/csharp-postgresql', ['storageLibrary/vectors'], ['storage-postgresql-csharp'], 'host-storage'),
	dotnet('storage-library-conformance/csharp-dynamodb', ['storageLibrary/vectors'], ['storage-dynamodb-csharp'], 'host-storage'),
	dotnet('host-library-conformance/csharp', ['hostLibrary/vectors', 'runtimeLibrary/persistence-vectors'], ['host-aspnetcore-csharp', 'host-browser-typescript'], 'host-storage'),
	dotnet('host-library-conformance/csharp-lambda', ['hostLibrary/vectors', 'runtimeLibrary/persistence-vectors'], ['host-lambda-csharp'], 'host-storage'),
];

/**
 * Runs every runner and returns the problems: a missing toolchain, a failure, a skip or a vector file without a passed test.
 * Runners of different groups are independent of each other, so a few of them run at a time.
 */
export async function runConformance(libraries: readonly string[], logs: string, runners: readonly IConformanceRunner[] = conformanceRunners): Promise<readonly string[]> {
	const found: (readonly string[])[] = [];
	const waiting = [...Map.groupBy(runners.entries(), ([i, { group }]) => group ?? i).values()];
	const work = async () => {
		for (let next = waiting.shift(); next; next = waiting.shift()) {
			for (const [i, runner] of next) {
				await runInto(i, runner);
			}
		}
	};
	const runInto = async (i: number, runner: IConformanceRunner) => {
		const results = join(logs, runner.name.replace(/[^\w-]+/g, '-'));
		rmSync(results, { recursive: true, force: true });
		mkdirSync(results, { recursive: true });
		found[i] = (await runOne(runner, results)).map(problem => `${runner.name}: ${problem}`);
	};
	await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, work));
	return [...libraries.filter(id => !runners.some(runner => runner.libraries.includes(id))).map(id => `${id}: no conformance runner`), ...found.flat()];
}

interface IProcessResult {
	readonly status: number | null;
	readonly error?: Error;
	readonly stdout: string;
	readonly stderr: string;
}

function execute(command: string, args: readonly string[], cwd: string): Promise<IProcessResult> {
	return new Promise(resolve => {
		const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], shell: command.endsWith('.cmd') });
		let [stdout, stderr] = ['', ''];
		child.stdout.setEncoding('utf8').on('data', text => stdout += text);
		child.stderr.setEncoding('utf8').on('data', text => stderr += text);
		child.once('error', error => resolve({ status: null, error, stdout, stderr }));
		child.once('close', status => resolve({ status, stdout, stderr }));
	});
}

async function runOne(runner: IConformanceRunner, results: string): Promise<readonly string[]> {
	let output = '';
	for (const [command, ...args] of runner.commands(results)) {
		const { status, error, stdout, stderr } = await execute(command, args, runner.directory);
		output = stdout;
		appendFileSync(join(results, 'output.log'), `> ${[command, ...args].join(' ')}\n${stdout}\n${stderr}\n`);
		if (error) {
			return [`not executed: ${error.message}`];
		}
		if (status !== 0) {
			console.log(`${runner.name}\n${stdout}\n${stderr}`);
			return [`${command} ended with ${status}`];
		}
	}
	try {
		const report = runner.report(output, results);
		const vectors = runner.vectors.flatMap(directory => readdirSync(join(common, directory)).filter(name => name.endsWith('.json')));
		console.log(`${runner.name}: ${report.passed.length} passed, ${report.failed} failed, ${report.skipped} skipped; ${vectors.length} vector files`);
		return reportProblems(report, vectors);
	} catch (error) {
		return [`no usable report: ${error instanceof Error ? error.message : String(error)}`];
	}
}
