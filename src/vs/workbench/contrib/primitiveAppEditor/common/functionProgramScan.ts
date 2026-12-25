/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Function / Program Scan (function.program-scan)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (30. Function / Program Scan)
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '../../../../base/common/buffer.js';
import { basename, joinPath } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { FileOperationResult, IFileService, toFileOperationResult } from '../../../../platform/files/common/files.js';
import {
	checkFunctionRegistryConformance,
	createFunctionRegistryEntry,
	IFunctionExecutorCatalog,
	IFunctionRegistryArgument,
	IFunctionRegistryEntry,
	IFunctionRegistryInput,
	IFunctionRegistryOutput,
	validateFunctionRegistry,
	validateFunctionRegistryExecutors,
} from './functionRegistry.js';
import { IProjectOpenContext, IProjectOpenSteps } from './projectDirectory.js';

/**
 * `Function Scan` (Open step): Directory Scan of `<Project>/functions/` -> Program Discovery ->
 * Executor Resolve -> function_registry Validate.
 *
 * `Registry executor -> Code Primitive`; `Missing executor -> Build / Load reject`. The scan
 * only reads: it never creates, edits or deletes a program and never adds an executor to Code.
 */

export class FunctionScanError extends Error {
	constructor(message: string) {
		super(`Primitive App Editor function scan: ${message}`);
		this.name = 'FunctionScanError';
	}
}

// #region Directory Scan / Program Discovery

/** One program file discovered under `<Project>/functions/`. */
export interface IFunctionProgram {
	/** Path relative to `functions/`, `/` separated. */
	readonly path: string;
	readonly resource: URI;
}

/**
 * `Directory Scan` + `Program Discovery`: every file under `functionsDirectory` (recursively), in
 * path order. Only a missing `functions/` directory (file not found) discovers nothing; any other
 * resolve failure (permission denied, unavailable, I/O) and a `functions` entry that is a file are
 * rejected, so a failed scan can never reach Editor Ready.
 */
export async function discoverFunctionPrograms(fileService: IFileService, functionsDirectory: URI): Promise<readonly IFunctionProgram[]> {
	let root;
	try {
		root = await fileService.resolve(functionsDirectory);
	} catch (error) {
		if (toFileOperationResult(error as Error) === FileOperationResult.FILE_NOT_FOUND) {
			return Object.freeze([]);
		}
		throw error;
	}
	if (!root.isDirectory) {
		throw new FunctionScanError(`functions entry is not a directory: ${functionsDirectory.toString()}`);
	}

	const programs: IFunctionProgram[] = [];
	const visit = async (directory: URI, prefix: string): Promise<void> => {
		const stat = await fileService.resolve(directory);
		for (const child of stat.children ?? []) {
			const path = prefix ? `${prefix}/${child.name}` : child.name;
			if (child.isDirectory) {
				await visit(joinPath(directory, child.name), path);
			} else if (child.isFile) {
				programs.push(Object.freeze({ path, resource: child.resource }));
			}
		}
	};
	await visit(functionsDirectory, '');
	programs.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
	return Object.freeze(programs);
}

// #endregion

// #region Function Definition Declaration

/**
 * `<Project>/functions/**\/*.function.json` = Function Definition Declaration: the only Program the Function Scan
 * registers into function_registry. Every other file under `functions/` is a Program (Application code etc.) that
 * is discovered (Explorer / Build include candidate) but never registered.
 */
export const FUNCTION_DECLARATION_SUFFIX = '.function.json';

export function isFunctionDeclarationProgram(program: Pick<IFunctionProgram, 'path'>): boolean {
	const name = program.path.slice(program.path.lastIndexOf('/') + 1);
	return name.length > FUNCTION_DECLARATION_SUFFIX.length && name.endsWith(FUNCTION_DECLARATION_SUFFIX);
}

/** The human-written part of one function_registry entry (14. function_registry), as declared. */
export interface IFunctionDeclaration {
	/** Working Directory relative path of the Declaration (`function_registry.source`), `/` separated. */
	readonly source: string;
	readonly name: string;
	readonly label?: string;
	readonly executor: string;
	readonly input: readonly IFunctionRegistryInput[];
	readonly constructor: readonly IFunctionRegistryArgument[];
	readonly parameters: readonly IFunctionRegistryArgument[];
	readonly output: IFunctionRegistryOutput;
}

/** Why a Declaration is rejected (not registered / updated). */
export const enum FunctionDeclarationRejectReason {
	/** JSON / required field is invalid. */
	Invalid = 'invalid',
	/** `executor` does not exist in Code (`Missing executor`). */
	MissingExecutor = 'missingExecutor',
	/** `input` / `constructor` / `parameters` / `output` do not conform to the Code Primitive contract (15. Registry Conformance). */
	ContractMismatch = 'contractMismatch',
	/** The same `path + name` is declared more than once (or matches more than one existing entry). */
	Duplicate = 'duplicate',
}

/** One per-Declaration diagnostic. A rejected Declaration never fails the Scan or Project Open. */
export interface IFunctionDeclarationDiagnostic {
	readonly source: string;
	readonly name?: string;
	readonly reason: FunctionDeclarationRejectReason;
	readonly message: string;
	/** Set when no content was scanned: the file is `empty` (0 byte) or `unreadable`. */
	readonly noContent?: 'empty' | 'unreadable';
}

/** A newly created Declaration that is still empty (0 byte): not filled in and not registered. Information, not a rejection. */
export interface IFunctionDeclarationNotice {
	readonly source: string;
}

const declarationFields = new Set(['name', 'label', 'executor', 'input', 'constructor', 'parameters', 'output']);

function rejectDeclaration(source: string, reason: FunctionDeclarationRejectReason, message: string, name?: string): IFunctionDeclarationDiagnostic {
	return Object.freeze(name === undefined ? { source, reason, message } : { source, name, reason, message });
}

/**
 * Declaration Parse: `text` of the Declaration at `source` -> {@link IFunctionDeclaration}. The Declaration is a
 * JSON object of `name` (required) / `label` / `executor` (required) / `input` / `constructor` / `parameters` /
 * `output` only: it carries no Machine Identity (uuid / index / created_at are owned by the Registry) and is never
 * written back. Field contents follow the function_registry contract ({@link createFunctionRegistryEntry}).
 */
export function parseFunctionDeclaration(source: string, text: string): IFunctionDeclaration | IFunctionDeclarationDiagnostic {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch (error) {
		return rejectDeclaration(source, FunctionDeclarationRejectReason.Invalid, `${source}: Declaration is not JSON (${error instanceof Error ? error.message : String(error)})`);
	}
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		return rejectDeclaration(source, FunctionDeclarationRejectReason.Invalid, `${source}: Declaration must be a JSON object`);
	}
	const record = value as Record<string, unknown>;
	const name = typeof record.name === 'string' && record.name !== '' ? record.name : undefined;
	const invalid = (message: string) => rejectDeclaration(source, FunctionDeclarationRejectReason.Invalid, `${source}: ${message}`, name);
	if (name === undefined) {
		return invalid('name is required non-empty text');
	}
	const unknownFields = Object.keys(record).filter(field => !declarationFields.has(field));
	if (unknownFields.length) {
		return invalid(`unknown field${unknownFields.length === 1 ? '' : 's'} ${unknownFields.map(field => `'${field}'`).join(', ')} (a Declaration holds name / label / executor / input / constructor / parameters / output only)`);
	}
	if (typeof record.executor !== 'string' || record.executor === '') {
		return invalid('executor is required non-empty text');
	}
	if (record.label !== undefined && typeof record.label !== 'string') {
		return invalid('label must be text');
	}
	let entry: IFunctionRegistryEntry;
	try {
		// Contract check only: the placeholder identity is discarded, the Registry Service owns uuid / index / created_at.
		entry = createFunctionRegistryEntry({
			uuid: '00000000-0000-4000-8000-000000000000',
			index: 0,
			name,
			label: record.label as string | undefined,
			executor: record.executor,
			input: record.input as IFunctionRegistryInput[] | undefined,
			// `constructor` is an own field only: every object inherits `Object.prototype.constructor`.
			constructor: (Object.prototype.hasOwnProperty.call(record, 'constructor') ? record.constructor : []) as IFunctionRegistryArgument[],
			parameters: record.parameters as IFunctionRegistryArgument[] | undefined,
			output: record.output as IFunctionRegistryOutput,
			source,
			created_at: '1970-01-01T00:00:00.000Z',
		});
	} catch (error) {
		return invalid(error instanceof Error ? error.message : String(error));
	}
	const declaration = {
		source,
		name: entry.name,
		executor: entry.executor,
		input: entry.input,
		constructor: entry.constructor,
		parameters: entry.parameters,
		output: entry.output,
	};
	return Object.freeze(entry.label === undefined ? declaration : { ...declaration, label: entry.label });
}

export function isFunctionDeclarationDiagnostic(value: IFunctionDeclaration | IFunctionDeclarationDiagnostic): value is IFunctionDeclarationDiagnostic {
	return 'reason' in value;
}

export interface IFunctionDeclarationValidation {
	readonly declarations: readonly IFunctionDeclaration[];
	readonly diagnostics: readonly IFunctionDeclarationDiagnostic[];
}

/**
 * Executor Resolve + Declaration validate: a Declaration whose `executor` is not a Code Primitive of `catalog`
 * (`Missing executor`), that does not conform to its Code Primitive's Function Definition Contract (`contract
 * mismatch`, 15. Registry Conformance) or whose `path + name` is declared more than once is rejected; the rest are
 * registrable.
 */
export function validateFunctionDeclarations(parsed: readonly (IFunctionDeclaration | IFunctionDeclarationDiagnostic)[], catalog: IFunctionExecutorCatalog): IFunctionDeclarationValidation {
	const diagnostics: IFunctionDeclarationDiagnostic[] = [];
	const candidates: IFunctionDeclaration[] = [];
	for (const item of parsed) {
		if (isFunctionDeclarationDiagnostic(item)) {
			diagnostics.push(item);
		} else if (!catalog.has(item.executor)) {
			diagnostics.push(rejectDeclaration(item.source, FunctionDeclarationRejectReason.MissingExecutor, `${item.source}: executor '${item.executor}' of function '${item.name}' does not exist in Code`, item.name));
		} else {
			const contract = catalog.contractOf?.(item.executor);
			const violations = contract ? checkFunctionRegistryConformance(item, contract) : [];
			if (violations.length) {
				diagnostics.push(rejectDeclaration(item.source, FunctionDeclarationRejectReason.ContractMismatch, `${item.source}: function '${item.name}' does not conform to Code Primitive '${item.executor}' (contract mismatch: ${violations.join('; ')})`, item.name));
			} else {
				candidates.push(item);
			}
		}
	}
	const counts = new Map<string, number>();
	const key = (declaration: Pick<IFunctionDeclaration, 'source' | 'name'>) => JSON.stringify([declaration.source, declaration.name]);
	for (const candidate of candidates) {
		counts.set(key(candidate), (counts.get(key(candidate)) ?? 0) + 1);
	}
	const declarations: IFunctionDeclaration[] = [];
	for (const candidate of candidates) {
		if (counts.get(key(candidate))! > 1) {
			diagnostics.push(rejectDeclaration(candidate.source, FunctionDeclarationRejectReason.Duplicate, `${candidate.source}: function '${candidate.name}' is declared more than once for the same path`, candidate.name));
		} else {
			declarations.push(candidate);
		}
	}
	return Object.freeze({ declarations: Object.freeze(declarations), diagnostics: Object.freeze(diagnostics) });
}

/** `function_registry.source` of a Declaration: its Working Directory relative path. */
function functionDeclarationSource(functionsDirectory: URI, program: IFunctionProgram): string {
	return `${basename(functionsDirectory)}/${program.path}`;
}

/**
 * Declaration Parse of every discovered `*.function.json` Program. `source` = `<functions directory name>/<path>`
 * (Working Directory relative). An unreadable Declaration is a per-Declaration diagnostic, never a Scan failure.
 */
export async function readFunctionDeclarations(
	fileService: IFileService,
	functionsDirectory: URI,
	programs: readonly IFunctionProgram[],
): Promise<readonly (IFunctionDeclaration | IFunctionDeclarationDiagnostic)[]> {
	const parsed: (IFunctionDeclaration | IFunctionDeclarationDiagnostic)[] = [];
	for (const program of programs.filter(isFunctionDeclarationProgram)) {
		const source = functionDeclarationSource(functionsDirectory, program);
		let content: VSBuffer;
		try {
			content = (await fileService.readFile(program.resource)).value;
		} catch (error) {
			const diagnostic = rejectDeclaration(source, FunctionDeclarationRejectReason.Invalid, `${source}: Declaration cannot be read (${error instanceof Error ? error.message : String(error)})`);
			parsed.push(Object.freeze({ ...diagnostic, noContent: 'unreadable' }));
			continue;
		}
		const declaration = parseFunctionDeclaration(source, content.toString());
		parsed.push(content.byteLength === 0 && isFunctionDeclarationDiagnostic(declaration) ? Object.freeze({ ...declaration, noContent: 'empty' }) : declaration);
	}
	return Object.freeze(parsed);
}

/** What the Function Scans since Project Open know about one Declaration file. */
export const enum FunctionDeclarationHistory {
	/** The file existed at the Project Open scan. */
	ExistedAtOpen = 'existedAtOpen',
	/** Discovered after Project Open and empty ever since; its notice has been given. */
	Noticed = 'noticed',
	/** Discovered after Project Open; it had content, or function_registry has an entry of its `source`. */
	Used = 'used',
}

/** Declaration `source` -> its history. Held by the scan result only: never persisted, and new on every Project Open. */
export type FunctionDeclarationHistories = ReadonlyMap<string, FunctionDeclarationHistory>;

export interface IFunctionDeclarationClassification {
	readonly diagnostics: readonly IFunctionDeclarationDiagnostic[];
	readonly notices: readonly IFunctionDeclarationNotice[];
	readonly histories: FunctionDeclarationHistories;
}

/**
 * Newly created empty Declaration: a 0 byte file first discovered after Project Open, never scanned with content and
 * without a function_registry entry of its `source` (`registeredSources`) is a notice, given once, instead of a
 * diagnostic. Every other diagnostic is kept. `previous` is absent for the Project Open scan, where every file is an
 * existing one. The history of a file created after Project Open ends when the file is gone.
 */
export function classifyFunctionDeclarations(
	sources: readonly string[],
	diagnostics: readonly IFunctionDeclarationDiagnostic[],
	registeredSources: ReadonlySet<string>,
	previous: FunctionDeclarationHistories | undefined,
): IFunctionDeclarationClassification {
	const noContent = new Map(diagnostics.filter(diagnostic => diagnostic.noContent).map(diagnostic => [diagnostic.source, diagnostic.noContent]));
	const histories = new Map([...previous ?? []].filter(([, history]) => history === FunctionDeclarationHistory.ExistedAtOpen));
	const notices: IFunctionDeclarationNotice[] = [];
	for (const source of sources) {
		const history = previous ? previous.get(source) : FunctionDeclarationHistory.ExistedAtOpen;
		if (history === FunctionDeclarationHistory.ExistedAtOpen || history === FunctionDeclarationHistory.Used) {
			histories.set(source, history);
		} else if (registeredSources.has(source) || !noContent.has(source)) {
			histories.set(source, FunctionDeclarationHistory.Used);
		} else if (noContent.get(source) === 'empty') {
			histories.set(source, FunctionDeclarationHistory.Noticed);
			if (history === undefined) {
				notices.push(Object.freeze({ source }));
			}
		} else if (history !== undefined) {
			// Unreadable: nothing was learned about the content.
			histories.set(source, history);
		}
	}
	return Object.freeze({
		diagnostics: Object.freeze(diagnostics.filter(diagnostic => diagnostic.noContent !== 'empty' || histories.get(diagnostic.source) !== FunctionDeclarationHistory.Noticed)),
		notices: Object.freeze(notices),
		histories,
	});
}

/** Outcome of function_registry Register (one Registry Service transaction). */
export interface IFunctionDeclarationRegistration {
	/** Entries newly registered (UUID generated). */
	readonly registered: readonly IFunctionRegistryEntry[];
	/** Existing entries whose content was updated (UUID kept). */
	readonly updated: readonly IFunctionRegistryEntry[];
	/** Existing entries already equal to their Declaration. */
	readonly unchanged: readonly IFunctionRegistryEntry[];
	/** Declarations rejected at registration (e.g. their path + name matches more than one existing entry). */
	readonly diagnostics: readonly IFunctionDeclarationDiagnostic[];
}

/** function_registry Register: owned by the Registry Service (`RegistryService.registerFunctionDeclarations`). */
export type FunctionDeclarationRegistrar = (declarations: readonly IFunctionDeclaration[]) => Promise<IFunctionDeclarationRegistration>;

// #endregion

// #region Executor Resolve / function_registry Validate

/** `Registry executor -> Code Primitive`: one Registry entry with its executor resolved in Code. */
export interface IFunctionExecutorResolution {
	readonly entry: IFunctionRegistryEntry;
	readonly executor: string;
}

/**
 * `Executor Resolve` + `function_registry Validate`: validates the Registry entries and resolves every entry's `executor` to the Code Primitive of `catalog`. An
 * executor that is missing from Code rejects (`Missing executor -> Build / Load reject`).
 */
export function resolveFunctionExecutors(entries: readonly IFunctionRegistryEntry[], catalog: IFunctionExecutorCatalog): readonly IFunctionExecutorResolution[] {
	// function_registry Validate: Registry itself (unique UUIDs), then every executor exists in Code.
	validateFunctionRegistry(entries);
	validateFunctionRegistryExecutors(entries, catalog);
	return Object.freeze(entries.map(entry => Object.freeze({ entry, executor: entry.executor })));
}

// #endregion

// #region Function Scan

export interface IFunctionScanResult {
	readonly programs: readonly IFunctionProgram[];
	/** Valid Declarations (registered or updated when a registrar is supplied). */
	readonly declarations: readonly IFunctionDeclaration[];
	/** Per-Declaration diagnostics of rejected Declarations (Build Log). */
	readonly diagnostics: readonly IFunctionDeclarationDiagnostic[];
	/** Newly created Declarations that are still empty, each reported by one scan only (Build Log, Info). */
	readonly notices: readonly IFunctionDeclarationNotice[];
	/** Passed to the next scan of the same open Project ({@link classifyFunctionDeclarations}). */
	readonly histories: FunctionDeclarationHistories;
	/** function_registry Register outcome; absent when the scan ran without a registrar. */
	readonly registration: IFunctionDeclarationRegistration | undefined;
	readonly resolutions: readonly IFunctionExecutorResolution[];
}

/**
 * Runs Directory Scan -> Program Discovery -> Declaration Parse -> Executor Resolve -> function_registry Register
 * (`register`, one Registry Service transaction) -> function_registry Validate. `entries` (or a loader) is read
 * after registration, so the validated Registry includes the registered Declarations. Rejected Declarations are
 * reported in `diagnostics` and never fail the scan; a Registry that fails Validate still rejects. `previous` is the
 * `histories` of the last scan of the open Project, absent for the Project Open scan.
 */
export async function scanFunctions(
	fileService: IFileService,
	functionsDirectory: URI,
	entries: readonly IFunctionRegistryEntry[] | (() => Promise<readonly IFunctionRegistryEntry[]>),
	catalog: IFunctionExecutorCatalog,
	register?: FunctionDeclarationRegistrar,
	previous?: FunctionDeclarationHistories,
): Promise<IFunctionScanResult> {
	const programs = await discoverFunctionPrograms(fileService, functionsDirectory);
	const validation = validateFunctionDeclarations(await readFunctionDeclarations(fileService, functionsDirectory, programs), catalog);
	const registration = register ? await register(validation.declarations) : undefined;
	const rejected = new Set(registration?.diagnostics.map(diagnostic => JSON.stringify([diagnostic.source, diagnostic.name])) ?? []);
	const declarations = validation.declarations.filter(declaration => !rejected.has(JSON.stringify([declaration.source, declaration.name])));
	const resolutions = resolveFunctionExecutors(typeof entries === 'function' ? await entries() : entries, catalog);
	const { diagnostics, notices, histories } = classifyFunctionDeclarations(
		programs.filter(isFunctionDeclarationProgram).map(program => functionDeclarationSource(functionsDirectory, program)),
		[...validation.diagnostics, ...registration?.diagnostics ?? []],
		new Set(resolutions.flatMap(({ entry }) => entry.source ?? [])),
		previous,
	);
	return Object.freeze({
		programs,
		declarations: Object.freeze(declarations),
		diagnostics,
		notices,
		histories,
		registration,
		resolutions,
	});
}

/**
 * The `functionScan` step of {@link IProjectOpenSteps}. `loadEntries` supplies the Registry entries (e.g.
 * `readFunctionRegistry`), read after `register` so they include the registered Declarations. A rejected
 * Declaration is a diagnostic only; a rejection of the scan (Registry Validate / Missing executor of a stored
 * entry / directory failure) rejects the whole open, so Editor Ready is never reached with a missing executor.
 */
export function createFunctionScanStep(
	fileService: IFileService,
	catalog: IFunctionExecutorCatalog,
	loadEntries: (context: IProjectOpenContext) => Promise<readonly IFunctionRegistryEntry[]>,
	onScanned?: (result: IFunctionScanResult, context: IProjectOpenContext) => void,
	register?: (context: IProjectOpenContext) => FunctionDeclarationRegistrar,
): NonNullable<IProjectOpenSteps['functionScan']> {
	return async context => {
		const result = await scanFunctions(fileService, context.paths.functions, () => loadEntries(context), catalog, register?.(context));
		onScanned?.(result, context);
	};
}

// #endregion
