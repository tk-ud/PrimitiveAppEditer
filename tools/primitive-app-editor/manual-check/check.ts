#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - operation manual link / path check (docs.operation-manual-application-code)
 *  Usage (repo root): node --experimental-strip-types tools/primitive-app-editor/manual-check/check.ts
 *
 *  The manual (docs/operation-manual) has no specification authority; this check only proves that what it
 *  references exists in the repository:
 *    - Markdown links / images: the file exists and a '#anchor' matches a heading of the target (GitHub slug)
 *    - repository paths in code spans (src/ tools/ docs/ .github/ test/ ...)
 *    - 'SRC `...`' paths under src/vs/workbench/contrib/primitiveAppEditor/
 *    - 'DOC `<file>.md` <section sign>N <Title>' references: the design document exists, has section 'N.' and,
 *      when a Title follows, a heading of that section starting with the Title
 *    - commands in code spans (node / npm / python / dotnet ...): every repository path argument exists
 *  Exit code 0 = no finding, 1 = findings (each printed as '<file>:<line>: <reason>').
 *--------------------------------------------------------------------------------------------*/

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const manualDir = join(root, 'docs/operation-manual');
const docDir = join(root, 'docs/primitive-app-editor');
const srcDir = join(root, 'src/vs/workbench/contrib/primitiveAppEditor');
const findings: string[] = [];
let checked = 0;

/** GitHub heading anchor: lower case, punctuation removed (keeps letters / digits / '-' / '_' / spaces / non-ASCII), spaces to '-'. */
export function slug(heading: string): string {
	return heading.trim().toLowerCase()
		.replace(/`/g, '')
		.replace(/[^\p{L}\p{N}\p{M}\-_ ]/gu, '')
		.replace(/ /g, '-');
}

interface IHeading { readonly level: number; readonly text: string }

const headingCache = new Map<string, IHeading[]>();
function headings(file: string): IHeading[] {
	let list = headingCache.get(file);
	if (!list) {
		list = [];
		let fenced = false;
		for (const line of readFileSync(file, 'utf8').split('\n')) {
			if (/^\s*```/.test(line)) { fenced = !fenced; continue; }
			const m = !fenced && /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
			if (m) { list.push({ level: m[1].length, text: m[2] }); }
		}
		headingCache.set(file, list);
	}
	return list;
}

function anchors(file: string): Set<string> {
	const seen = new Map<string, number>();
	const result = new Set<string>();
	for (const h of headings(file)) {
		const base = slug(h.text);
		const n = seen.get(base) ?? 0;
		seen.set(base, n + 1);
		result.add(n === 0 ? base : `${base}-${n}`);
	}
	return result;
}

function report(file: string, line: number, reason: string) {
	findings.push(`${relative(root, file)}:${line}: ${reason}`);
}

function exists(path: string): boolean {
	return existsSync(path);
}

/** Headings of section N ('## N. ...' up to the next heading of the same or a higher level). */
function sectionHeadings(file: string, section: string): IHeading[] | undefined {
	const list = headings(file);
	// Plain string comparison of the leading number token ('31.' / '7.1'), so no input is turned into a pattern.
	const start = list.findIndex(h => {
		const token = h.text.split(/\s/, 1)[0];
		return token === section || token === `${section}.`;
	});
	if (start < 0) { return undefined; }
	const level = list[start].level;
	const end = list.findIndex((h, i) => i > start && h.level <= level);
	return list.slice(start, end < 0 ? undefined : end);
}

const normalize = (text: string) => text.replace(/^[\d.]+\s*/, '').replace(/`/g, '').trim().toLowerCase();

function checkDocReferences(file: string, lineNo: number, line: string) {
	// 'DOC `X.md` <section sign>31 Title, <section sign>30 Title / `Y.md` <section sign>7 Title'
	const docPart = line.slice(line.indexOf('DOC'));
	const re = /`([^`]+\.md)`|\u00a7(\d+(?:\.\d+)?)(?:\s+([^,|\u3001/()\u00a7`]*))?/g;
	let current: string | undefined;
	for (let m: RegExpExecArray | null; (m = re.exec(docPart));) {
		if (m[1] !== undefined) {
			current = join(docDir, m[1]);
			checked++;
			if (!exists(current)) { report(file, lineNo, `DOC file '${m[1]}' does not exist in docs/primitive-app-editor`); current = undefined; }
			continue;
		}
		if (!current) { continue; }
		checked++;
		const section = m[2];
		const within = sectionHeadings(current, section);
		if (!within) { report(file, lineNo, `section \u00a7${section} not found in '${relative(docDir, current)}'`); continue; }
		const title = (m[3] ?? '').trim();
		// Only an ASCII title is a heading reference (Japanese text after a section number is prose).
		if (title && /^[A-Za-z]/.test(title)) {
			const wanted = title.toLowerCase();
			if (!within.some(h => { const t = normalize(h.text); return t.startsWith(wanted) || wanted.startsWith(t) && t.length > 0; })) {
				report(file, lineNo, `section \u00a7${section} of '${relative(docDir, current)}' has no heading '${title}'`);
			}
		}
	}
}

const REPO_PATH = /^(src|tools|docs|test|scripts|\.github)\/[^\s*<>]*$/;
const SRC_PATH = /^(common|browser|node|electron-browser|test)\/[^\s*<>]*$/;
const COMMAND = /^(node|npm|npx|python3?|pip|dotnet)\s/;

function checkCodeSpans(file: string, lineNo: number, line: string) {
	const cells = line.includes('|') ? line.split('|') : [line];
	for (const cell of cells) {
		const isSrc = /(^|[\s(])SRC\s/.test(cell);
		for (const m of cell.matchAll(/`([^`]+)`/g)) {
			const span = m[1].trim();
			// In a cell that names SRC, a 'common/' / 'browser/' / 'test/' ... path is relative to the SRC directory.
			if (isSrc && SRC_PATH.test(span)) {
				checked++;
				if (!exists(join(srcDir, span))) { report(file, lineNo, `SRC path '${span}' does not exist`); }
			} else if (REPO_PATH.test(span)) {
				checked++;
				if (!exists(join(root, span))) { report(file, lineNo, `path '${span}' does not exist`); }
			} else if (COMMAND.test(span)) {
				for (const token of span.split(/\s+/).slice(1)) {
					if (REPO_PATH.test(token)) {
						checked++;
						if (!exists(join(root, token))) { report(file, lineNo, `command '${span}' references missing '${token}'`); }
					}
				}
			}
		}
	}
}

function checkLinks(file: string, lineNo: number, line: string) {
	for (const m of line.matchAll(/!?\[[^\]]*\]\(([^)\s]+)\)/g)) {
		const target = m[1];
		if (/^[a-z]+:/i.test(target)) { continue; }
		checked++;
		const [pathPart, anchor] = target.split('#');
		const resolved = pathPart ? resolve(dirname(file), decodeURIComponent(pathPart)) : file;
		if (!exists(resolved)) { report(file, lineNo, `link target '${target}' does not exist`); continue; }
		if (anchor !== undefined && resolved.endsWith('.md') && statSync(resolved).isFile()) {
			if (!anchors(resolved).has(decodeURIComponent(anchor))) { report(file, lineNo, `anchor '#${anchor}' not found in '${relative(root, resolved)}'`); }
		}
	}
}

const files = readdirSync(manualDir).filter(name => name.endsWith('.md')).sort().map(name => join(manualDir, name));
for (const file of files) {
	let fenced = false;
	readFileSync(file, 'utf8').split('\n').forEach((line, index) => {
		const lineNo = index + 1;
		if (/^\s*```/.test(line)) { fenced = !fenced; return; }
		if (fenced) {
			// Commands inside fenced blocks are checked like code spans.
			if (COMMAND.test(line.trim())) { checkCodeSpans(file, lineNo, `\`${line.trim()}\``); }
			return;
		}
		checkLinks(file, lineNo, line);
		checkCodeSpans(file, lineNo, line);
		if (line.includes('DOC')) { checkDocReferences(file, lineNo, line); }
	});
}

for (const finding of findings) { console.log(finding); }
console.log(`${findings.length === 0 ? 'OK' : 'FAIL'}: ${files.length} manual files, ${checked} references checked, ${findings.length} finding(s)`);
process.exitCode = findings.length === 0 ? 0 : 1;
