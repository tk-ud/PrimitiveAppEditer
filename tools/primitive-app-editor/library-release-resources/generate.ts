#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Library Release Contract data generator (library.release-registry)
 *  Specification SSOT: docs/primitive-app-editor/Library Release.md (4. Library Release Registry / Release Ledger, 5.2 determinism)
 *
 *  Usage (repo root):
 *    node --experimental-strip-types tools/primitive-app-editor/library-release-resources/generate.ts          write the files
 *    node --experimental-strip-types tools/primitive-app-editor/library-release-resources/generate.ts --check  exit 1 on drift
 *
 *  Writes, under src/vs/workbench/contrib/primitiveAppEditor/common/:
 *    {primitive,renderer,host,storage}Library/contract.json             contract.ts as JSON (fixed key order, 2 space indent, LF)
 *    libraryRelease/libraryReleaseResources.ts                          the Contract Artifact sources and ledger.json, embedded
 *--------------------------------------------------------------------------------------------*/

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repository = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const common = join(repository, 'src', 'vs', 'workbench', 'contrib', 'primitiveAppEditor', 'common');

type JsonObject = Readonly<Record<string, unknown>>;

/** `value` with exactly `keys`, in that order; an absent optional key stays absent and an unlisted key is an error. */
function pick(value: JsonObject, keys: readonly string[]): JsonObject {
	const unlisted = Object.keys(value).find(key => !keys.includes(key));
	if (unlisted !== undefined) {
		throw new Error(`contract.ts has the member '${unlisted}', which contract.json does not carry: extend the generator`);
	}
	return Object.fromEntries(keys.filter(key => Object.hasOwn(value, key) && value[key] !== undefined).map(key => [key, value[key]]));
}

const pickAll = (values: unknown, keys: readonly string[]) => (values as readonly JsonObject[]).map(value => pick(value, keys));
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

export function renderFunctionContract(module: JsonObject): string {
	const valueKeys = ['name', 'kind', 'default'];
	return json({
		executors: pickAll(module.primitiveContracts, ['executor', 'category', 'name', 'formula', 'signature', 'input', 'constructor', 'parameters', 'output', 'kindVariables']).map(contract => ({
			...contract,
			input: pickAll(contract.input, valueKeys),
			constructor: pickAll(contract.constructor, valueKeys),
			parameters: pickAll(contract.parameters, valueKeys),
			output: pick(contract.output as JsonObject, ['kind']),
		})),
	});
}

export function renderRendererContract(module: JsonObject): string {
	return json({
		canvas: pick(module.rendererCanvas as JsonObject, ['width', 'height', 'unplacedSpacing', 'identityCamera']),
		errors: module.rendererContractErrors,
		executors: pickAll(module.rendererContracts, ['executor', 'name', 'inputs', 'projection', 'assetKinds', 'presentation']).map(contract => ({
			...contract,
			inputs: pickAll(contract.inputs, ['name', 'kind']),
			projection: pick(contract.projection as JsonObject, ['kind', 'defaults']),
		})),
	});
}

export function renderHostContract(module: JsonObject): string {
	const contract = pick(module.hostContract as JsonObject, ['load', 'frame', 'persistenceHost', 'lifecycle']);
	return json({ capabilities: Object.entries(module.hostCapabilities as JsonObject).map(([capability, meaning]) => ({ capability, meaning })), ...contract });
}

export function renderStorageContract(module: JsonObject): string {
	return json({
		capabilities: (module.storageCapabilities as readonly string[]).map(capability => ({ capability })),
		operations: pickAll(module.storageOperations, ['operation', 'capability', 'input', 'results', 'effect', 'idempotent']),
		storedKeyLength: pick(module.storedKeyLength as JsonObject, ['min', 'max']),
		stateAddressMembers: module.stateAddressMembers,
		rules: module.storageContractRules,
	});
}

const read = (path: string) => readFileSync(join(common, path), 'utf8').replace(/\r\n/g, '\n');

/** A single-quoted, ASCII-only TypeScript string literal. */
function literal(text: string): string {
	const escaped = text.replace(/[\\']/g, '\\$&').replaceAll('\n', '\\n').replaceAll('\t', '\\t')
		.replace(/[^\x20-\x7e]/g, unit => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`);
	return `'${escaped}'`;
}

function renderResources(contractFiles: ReadonlyMap<string, string>): string {
	const sources = new Map(contractFiles);
	for (const directory of ['primitiveLibrary/vectors', 'runtimeLibrary/vectors', 'runtimeLibrary/persistence-vectors', 'rendererLibrary/vectors', 'hostLibrary/vectors', 'storageLibrary/vectors']) {
		for (const file of readdirSync(join(common, directory)).filter(name => name.endsWith('.json'))) {
			sources.set(`${directory}/${file}`, read(`${directory}/${file}`));
		}
	}
	return [
		'/*---------------------------------------------------------------------------------------------',
		' *  Primitive App Editor - Library Release Contract data and Release Ledger (library.release-registry)',
		' *  Specification SSOT: docs/primitive-app-editor/Library Release.md (4. Library Release Registry / Release Ledger)',
		' *  GENERATED by tools/primitive-app-editor/library-release-resources/generate.ts from contract.json, vectors/ and ledger.json.',
		' *  Do not edit: a mismatch with those files fails the drift check test.',
		' *--------------------------------------------------------------------------------------------*/',
		'',
		'/** The Contract Artifact sources sorted by path (relative to common/). They are never part of an Application Output. */',
		'export const releaseContractSources: readonly { readonly path: string; readonly content: string }[] = Object.freeze([',
		...[...sources].sort(([a], [b]) => a < b ? -1 : 1).flatMap(([path, content]) => [
			'\tObject.freeze({',
			`\t\tpath: ${literal(path)},`,
			`\t\tcontent: ${literal(content)},`,
			'\t}),',
		]),
		']);',
		'',
		'/** libraryRelease/ledger.json. */',
		`export const releaseLedgerSource = ${literal(read('libraryRelease/ledger.json'))};`,
		'',
	].join('\n');
}

/** Every generated file: path relative to common/ -> content. */
export async function render(): Promise<ReadonlyMap<string, string>> {
	const load = (path: string) => import(pathToFileURL(join(common, path)).href) as Promise<JsonObject>;
	/** A self-contained contract.ts with an enum, which type stripping alone cannot load. */
	const loadTransformed = (path: string) => import(`data:text/javascript,${encodeURIComponent(stripTypeScriptTypes(read(path), { mode: 'transform' }))}`) as Promise<JsonObject>;
	const contractFiles = new Map([
		['primitiveLibrary/contract.json', renderFunctionContract(await load('primitiveLibrary/contract.ts'))],
		['rendererLibrary/contract.json', renderRendererContract(await load('rendererLibrary/contract.ts'))],
		['hostLibrary/contract.json', renderHostContract(await loadTransformed('hostLibrary/contract.ts'))],
		['storageLibrary/contract.json', renderStorageContract(await loadTransformed('storageLibrary/contract.ts'))],
	]);
	return new Map([...contractFiles, ['libraryRelease/libraryReleaseResources.ts', renderResources(contractFiles)]]);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	for (const [path, content] of await render()) {
		const target = join(common, path);
		if (!process.argv.includes('--check')) {
			writeFileSync(target, content);
			console.log(`wrote ${relative(repository, target)}`);
		} else if (!existsSync(target) || readFileSync(target, 'utf8') !== content) {
			console.error(`Library Release drift: regenerate ${relative(repository, target)}`);
			process.exitCode = 1;
		}
	}
}
