/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - display names of the objects a diagnostic names by UUID (editor.diagnostic-target-display)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (14. Diagnostic Target Display)
 *  Boundary: Editor UI.md (14. Bottom Panel Output, 19. Item Identity), App Editer.md (7. UUID Identity)
 *--------------------------------------------------------------------------------------------*/

import { IBuildAuthoringData } from './buildValidation.js';
import { IDynamicResolveContext } from './dynamicResolve.js';
import { IFunctionBindingEntry } from './functionBinding.js';
import { getRegistryDisplayText, IRegistryIdentity } from './registryIdentity.js';
import { IRendererBindingEntry } from './rendererRegistry.js';
import { runtimeRowText } from './runtimeValueText.js';
import { IRuntimeState } from './runtimeState.js';
import { ITableRegistryEntry } from './tableRegistry.js';

/** One Raw Data Row: its Table and its values by column UUID. */
export interface IDiagnosticTargetRow {
	readonly table_uuid: string;
	value(columnUuid: string): unknown;
}

/** The Registry / Raw Data the UUIDs of a diagnostic are resolved from. */
export interface IDiagnosticTargetSource {
	readonly tables: readonly ITableRegistryEntry[];
	/** Definitions shown by their own name / label: Enum, Relation, Function, Renderer, Asset. */
	readonly definitions: readonly IRegistryIdentity[];
	readonly functionBindings: readonly IFunctionBindingEntry[];
	readonly rendererBindings: readonly IRendererBindingEntry[];
	/** Every Row stored with this (lower-case) UUID. */
	rows(rowUuid: string): readonly IDiagnosticTargetRow[];
}

/** Preview diagnostics: the Registry snapshot and the Rows as held by the Runtime State (the Bottom Panel Output rule). */
export function previewDiagnosticTargets(context: IDynamicResolveContext, state: IRuntimeState): IDiagnosticTargetSource {
	return {
		tables: context.tables,
		definitions: [...context.enumEntries, ...context.relations, ...context.functions, ...context.renderers, ...context.assets],
		functionBindings: context.functionBindings,
		rendererBindings: context.rendererBindings,
		rows: rowUuid => {
			const entity = state.entities.get(rowUuid);
			return entity ? [{ table_uuid: entity.table_uuid, value: columnUuid => entity.properties.get(columnUuid) }] : [];
		},
	};
}

/** Build Validation diagnostics: the Authoring Data the Build validated. */
export function buildDiagnosticTargets(authoring: IBuildAuthoringData): IDiagnosticTargetSource {
	return {
		tables: authoring.tables,
		definitions: [...authoring.enums, ...authoring.relations, ...authoring.functions, ...authoring.renderers, ...authoring.assets, ...(authoring.missingAssets ?? [])],
		functionBindings: authoring.bindings,
		rendererBindings: authoring.rendererBindings,
		rows: rowUuid => authoring.rawData.flatMap(table => table.rows
			.filter(row => row.uuid.toLowerCase() === rowUuid)
			.map((row): IDiagnosticTargetRow => ({ table_uuid: table.table_uuid, value: columnUuid => row.values[columnUuid] }))),
	};
}

const uuidPattern = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
/** A Runtime Address as written by the Target Merge key (`table/row/column`), else one UUID. */
const referencePattern = new RegExp(`(?<![0-9a-z-])(?:${uuidPattern}/${uuidPattern}/${uuidPattern}|${uuidPattern})(?![0-9a-z-])`, 'gi');

function findByUuid<T extends { readonly uuid: string }>(entries: readonly T[], uuid: string): T | undefined {
	return entries.find(entry => entry.uuid.toLowerCase() === uuid);
}

/** `Table · Row · Column` of an address that exists as a whole, else `undefined`. */
function addressText(source: IDiagnosticTargetSource, [tableUuid, rowUuid, columnUuid]: readonly string[]): string | undefined {
	const table = findByUuid(source.tables, tableUuid);
	const column = table && findByUuid(table.columns, columnUuid);
	const row = source.rows(rowUuid).find(candidate => candidate.table_uuid.toLowerCase() === tableUuid);
	return table && column && row ? `${getRegistryDisplayText(table)} · ${runtimeRowText(table, row.value)} · ${getRegistryDisplayText(column)}` : undefined;
}

/** Display name of the one object `uuid` identifies; `undefined` when there is none or more than one. */
function objectText(source: IDiagnosticTargetSource, uuid: string): string | undefined {
	const found: (string | undefined)[] = [
		...[...source.tables, ...source.tables.flatMap(table => table.columns), ...source.definitions].filter(entry => entry.uuid.toLowerCase() === uuid).map(getRegistryDisplayText),
		...source.rows(uuid).map(row => {
			const table = findByUuid(source.tables, row.table_uuid.toLowerCase());
			return table && `${getRegistryDisplayText(table)} · ${runtimeRowText(table, row.value)}`;
		}),
		...source.functionBindings.filter(binding => binding.uuid.toLowerCase() === uuid).map(binding => definitionText(source, binding.function.uuid)),
		...source.rendererBindings.filter(binding => binding.uuid.toLowerCase() === uuid).map(binding => definitionText(source, binding.renderer.uuid)),
	];
	return found.length === 1 ? found[0] : undefined;
}

function definitionText(source: IDiagnosticTargetSource, uuid: string): string | undefined {
	const definition = findByUuid(source.definitions, uuid.toLowerCase());
	return definition && getRegistryDisplayText(definition);
}

/** The shortest UUID prefix (whole groups) that tells every UUID of the text apart. */
function prefixLength(uuids: ReadonlySet<string>): number {
	return [8, 13, 18, 23].find(length => new Set([...uuids].map(uuid => uuid.slice(0, length))).size === uuids.size) ?? 36;
}

/**
 * The diagnostic `text`, unchanged, followed by the display name of each object its UUIDs identify:
 *
 * ```text
 * binding '1a2b3c4d-…': target … (1a2b3c4d: Damage; 5e6f7a8b/9c0d1e2f/3a4b5c6d: Enemy · Goblin · HP)
 * ```
 *
 * Each name is keyed by the beginning of its UUID, so it is clear which UUID it belongs to when several objects
 * share a name or one of them is unresolved. A UUID that does not resolve gets no entry; names in `text` are never read.
 */
export function describeDiagnosticTargets(text: string, source: IDiagnosticTargetSource): string {
	const references = [...new Set([...text.matchAll(referencePattern)].map(match => match[0].toLowerCase()))];
	const length = prefixLength(new Set(references.flatMap(reference => reference.split('/'))));
	const names = new Map<string, string>();
	const add = (uuids: readonly string[], name: string | undefined) => {
		if (name !== undefined) {
			names.set(uuids.map(uuid => uuid.slice(0, length)).join('/'), name);
		}
		return name !== undefined;
	};
	for (const reference of references) {
		const uuids = reference.split('/');
		if (uuids.length === 1 || !add(uuids, addressText(source, uuids))) {
			for (const uuid of uuids) {
				add([uuid], objectText(source, uuid));
			}
		}
	}
	return names.size === 0 ? text : `${text} (${[...names].map(([key, name]) => `${key}: ${name}`).join('; ')})`;
}
