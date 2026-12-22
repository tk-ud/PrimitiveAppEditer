/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Library Release, conformance runner reports (library.release-distribution)
 *  Specification SSOT: docs/primitive-app-editor/Library Release.md (8. step 4: an unexecuted or skipped runner fails)
 *--------------------------------------------------------------------------------------------*/

export interface IRunnerReport {
	/** The names of the passed tests. */
	readonly passed: readonly string[];
	readonly failed: number;
	readonly skipped: number;
}

const count = (text: string, pattern: RegExp) => Number(pattern.exec(text)?.[1] ?? 0);
// allow-any-unicode-next-line
const passedLines = (text: string) => [...text.matchAll(/^\s*[✔✓] (.+?)(?: \([\d.]+m?s\))?$/gm)].map(match => match[1]);
const plain = (text: string) => text.replace(/\x1b\[[\d;]*m/g, '').replace(/\r\n/g, '\n');

/** The spec reporter of mocha. */
export function parseMocha(output: string): IRunnerReport {
	const text = plain(output);
	return { passed: passedLines(text), failed: count(text, /^\s*(\d+) failing/m), skipped: count(text, /^\s*(\d+) pending/m) };
}

/** The spec reporter of `node --test`; its summary is required, because a run that stops early has none. */
export function parseNodeTest(output: string): IRunnerReport {
	const text = plain(output);
	const summary = (name: string) => {
		// allow-any-unicode-next-line
		const match = new RegExp(`^ℹ ${name} (\\d+)$`, 'm').exec(text);
		if (!match) {
			throw new Error(`the report has no '${name}' count`);
		}
		return Number(match[1]);
	};
	return { passed: passedLines(text), failed: summary('fail') + summary('cancelled'), skipped: summary('skipped') + summary('todo') };
}

/** The .trx file of `dotnet test`. */
export function parseTrx(xml: string): IRunnerReport {
	const results = [...xml.matchAll(/<UnitTestResult\s([^>]*)>/g)].map(([, attributes]) => ({
		name: (/testName="([^"]*)"/.exec(attributes)?.[1] ?? '').replaceAll('&quot;', '"'),
		outcome: /outcome="([^"]*)"/.exec(attributes)?.[1],
	}));
	return {
		passed: results.filter(({ outcome }) => outcome === 'Passed').map(({ name }) => name),
		failed: results.filter(({ outcome }) => outcome !== 'Passed' && outcome !== 'NotExecuted').length,
		skipped: results.filter(({ outcome }) => outcome === 'NotExecuted').length,
	};
}

/** The JSON lines of `dart test --reporter json`. */
export function parseDartTest(output: string): IRunnerReport {
	const names = new Map<number, string>();
	const passed: string[] = [];
	let failed = 0;
	let skipped = 0;
	for (const line of output.split('\n').filter(text => text.startsWith('{'))) {
		const event = JSON.parse(line);
		if (event.type === 'testStart') {
			names.set(event.test.id, event.test.name);
		} else if (event.type === 'testDone' && (!event.hidden || event.result !== 'success')) {
			if (event.skipped) {
				skipped++;
			} else if (event.result === 'success') {
				passed.push(names.get(event.testID) ?? '');
			} else {
				failed++;
			}
		}
	}
	return { passed, failed, skipped };
}

/** Why a report does not prove that every vector file was executed; empty when it does. */
export function reportProblems(report: IRunnerReport, vectorFiles: readonly string[]): readonly string[] {
	const missing = vectorFiles.filter(file => !report.passed.some(name => name.split(/[^\w.-]+/).includes(file)));
	return [
		...(report.failed > 0 ? [`${report.failed} failed`] : []),
		...(report.skipped > 0 ? [`${report.skipped} skipped`] : []),
		...(vectorFiles.length === 0 ? ['no vector file'] : []),
		...(missing.length > 0 ? [`not executed: ${missing.join(', ')}`] : []),
	];
}
