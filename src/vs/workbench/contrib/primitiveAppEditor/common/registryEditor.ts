/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Registry Editor Tab and Registry definition creation (editor.registry-editor, editor.relation-identity-ui)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (9. Registry Definition Creation), App Editer.md (39. Registry Editor Tab)
 *  Boundary: Editor UI.md (6. Structural / Property Responsibility, 8, 10, 19), App Editer.md (6, 7, 8, 10, 11, 27, 30, 39)
 *--------------------------------------------------------------------------------------------*/

import { IDynamicResolveContext, IDynamicSelection } from './dynamicResolve.js';
import { IEnumRegistryEntry, IEnumRegistryValue } from './enumRegistry.js';
import { describeRegistryDefinitionRejection, findRegistryColumn } from './registryDefinitionProperty.js';
import { getRegistryDisplayText, nextRegistryName, normalizeRegistryUuid } from './registryIdentity.js';
import { resolveRegistryPhysicalTable } from './registryPhysicalExpansion.js';
import { describeRegistrySaveRejection, registrySaveRejectionOf, unnamedRegistrySaveRejection } from './registrySaveRejection.js';
import { IRelationColumnReference, IRelationJoinColumnViolation, IRelationRegistryEntry, IRelationRegistryJoinInput, isRelationType, isResolvedRowIdentity, isRowIdentityReference, RELATION_DEFAULT_NAME_PREFIX, RelationJoinColumnRule, RelationType, relationTypes, ResolvedRelationColumn, resolvedRowIdentityColumn, validateRelationJoinColumns } from './relationRegistry.js';
import { IRendererPrimitiveDefinition, primitiveRendererDefinitions } from './rendererPrimitive.js';
import { IAppEditorApi, IResolverResult } from './resolver.js';
import { compareTableRegistryOrder, isEnumRegistryColumn, isTableColumnElementKind, ITableRegistryColumn, ITableRegistryEntry, TableColumnElementKind, TableColumnKind } from './tableRegistry.js';
import { LogicalNamespace } from './projectSqlite.js';

/**
 * Registry definition creation and the Registry Editor Tab (Editor UI 9, App Editer 39):
 *
 * ```text
 * Side Bar / Registry Group -> Context Action New -> Registry Service (create) -> Selection + Registry Editor Tab
 * Registry Editor Tab       = structure: Table columns / Enum values / Relation joins (add / remove / reorder), Delete
 * Registry Driven Inspector = individual properties (name / label / ...) of the selected definition
 * ```
 *
 * Table / Relation / Enum are created from the GUI; a Renderer is created from a Primitive Renderer Catalog
 * executor (App Editer 27). Function is never created here: function_registry is registered by the Function
 * Scan (App Editer 30). Every Mutation is one generic Registry Definition Primitive (`create` / `alter` /
 * `drop`) dispatched to the Resolver, whose Registry Service is the Mutation Executor; this model holds no
 * Registry state of its own and re-reads the snapshot it is given. A new definition gets an unused snake case
 * name (registry.identity allows duplicate names; the name only keeps the physical table name free) and the
 * Registry generates its UUID. UUIDs are identity only and never displayed.
 */

export class RegistryEditorError extends Error {
	constructor(message: string) {
		super(`Primitive App Editor registry editor: ${message}`);
		this.name = 'RegistryEditorError';
	}
}

/**
 * An Enum value edit that was not saved (Editor UI 6 Registry Save Rejection Target). `message` is the user-facing
 * reason available at once; `described` is the final one, with the display names of the Raw Data that caused it read
 * from the project (the same as `message` for any other reason). `described` never rejects.
 */
export class EnumValuesNotSavedError extends Error {
	constructor(message: string, readonly described: Promise<string>) {
		super(message);
		this.name = 'EnumValuesNotSavedError';
	}
}

// #region Creation

/** A Registry Group of the Primary Side Bar. */
export const enum RegistryDefinitionKind {
	Table = 'table',
	Relation = 'relation',
	Enum = 'enum',
	Renderer = 'renderer',
	Function = 'function',
}

/** The Registry Groups whose definitions are created from the GUI (Function: Function Scan only). */
export const creatableRegistryDefinitionKinds: readonly RegistryDefinitionKind[] = Object.freeze([
	RegistryDefinitionKind.Table, RegistryDefinitionKind.Relation, RegistryDefinitionKind.Enum, RegistryDefinitionKind.Renderer,
]);

export function isCreatableRegistryDefinitionKind(kind: unknown): kind is RegistryDefinitionKind {
	return typeof kind === 'string' && (creatableRegistryDefinitionKinds as readonly string[]).includes(kind);
}

/** Human label of a Registry Group (`New <label>`). */
export function registryDefinitionKindLabel(kind: RegistryDefinitionKind): string {
	switch (kind) {
		case RegistryDefinitionKind.Table: return 'Table';
		case RegistryDefinitionKind.Relation: return 'Relation';
		case RegistryDefinitionKind.Enum: return 'Enum';
		case RegistryDefinitionKind.Renderer: return 'Renderer';
		case RegistryDefinitionKind.Function: return 'Function';
	}
}

/** The smallest unused snake case name `<prefix>_<n>` (n >= 1) among `names` (the Registry default name rule). */
export { nextRegistryName };

function nextIndex(entries: readonly { readonly index: number }[]): number {
	return entries.reduce((max, entry) => Math.max(max, entry.index), -1) + 1;
}

/** What a New Context Action needs beyond the Registry Group. */
export interface IRegistryDefinitionCreateOptions {
	/** Renderer: the Primitive Renderer Catalog executor. */
	readonly executor?: string;
	/** Relation: the `main_table` (`table_registry.uuid`). */
	readonly mainTable?: string;
}

/** The Primitive Renderer Catalog definitions a New Renderer can use as executor. */
export function rendererCatalogChoices(): readonly IRendererPrimitiveDefinition[] {
	return primitiveRendererDefinitions;
}

// #endregion

// #region Tab view

/** Table column of the Registry Editor Tab (display only; the column's properties are edited in the Inspector). */
export interface IRegistryEditorColumn {
	readonly uuid: string;
	readonly label: string;
	readonly kind: string;
	readonly description: string;
	readonly first: boolean;
	readonly last: boolean;
}

export interface IRegistryEditorEnumValue {
	readonly position: number;
	/** Display text: the label, else the stored value. */
	readonly label: string;
	readonly value: string;
	readonly first: boolean;
	readonly last: boolean;
}

export interface IRegistryEditorRelationJoin {
	readonly position: number;
	/** `Main > column = Join > column (type)` by name / label; never a UUID. */
	readonly label: string;
	readonly first: boolean;
	readonly last: boolean;
}

/** What the Registry Editor Tab of one definition shows. */
export type IRegistryEditorView =
	| { readonly kind: RegistryDefinitionKind.Table; readonly uuid: string; readonly label: string; readonly schema: string; readonly columns: readonly IRegistryEditorColumn[]; readonly deletable: true }
	| { readonly kind: RegistryDefinitionKind.Enum; readonly uuid: string; readonly label: string; readonly values: readonly IRegistryEditorEnumValue[]; readonly deletable: true }
	| { readonly kind: RegistryDefinitionKind.Relation; readonly uuid: string; readonly label: string; readonly joins: readonly IRegistryEditorRelationJoin[]; readonly deletable: true }
	| { readonly kind: RegistryDefinitionKind.Renderer; readonly uuid: string; readonly label: string; readonly executor: string; readonly inputs: readonly string[]; readonly deletable: true }
	| { readonly kind: RegistryDefinitionKind.Function; readonly uuid: string; readonly label: string; readonly executor: string; readonly inputs: readonly string[]; readonly output: string; readonly deletable: false };

function sameUuid(a: string, b: string): boolean {
	return a.toLowerCase() === b.toLowerCase();
}

function positions<T>(items: readonly T[], map: (item: T, position: number, first: boolean, last: boolean) => unknown) {
	return Object.freeze(items.map((item, position) => Object.freeze(map(item, position, position === 0, position === items.length - 1))));
}

function tableText(context: Pick<IDynamicResolveContext, 'tables'>, uuid: string): string {
	const table = context.tables.find(candidate => sameUuid(candidate.uuid, uuid));
	return table ? getRegistryDisplayText(table) : 'Missing table';
}

function columnText(context: Pick<IDynamicResolveContext, 'tables'>, reference: IRelationColumnReference): string {
	if (isRowIdentityReference(reference)) {
		return 'Row Identity';
	}
	const found = findRegistryColumn(context.tables, reference.column_uuid);
	return found ? getRegistryDisplayText(found.column) : 'Missing column';
}

/** Relation label (App Editer 10 Human Identity): the Relation's own label, else its name; never the main table name in its place. */
export function relationLabel(entry: Pick<IRelationRegistryEntry, 'name' | 'label'>): string {
	return getRegistryDisplayText(entry);
}

/** Choice value of the Row Identity in the Add Join candidates (never a UUID, so it cannot collide with a column). */
export const ROW_IDENTITY_JOIN_CHOICE = 'row_identity';

/** Display name of the Row Identity among the Add Join candidates (Editor UI 9). */
export const ROW_IDENTITY_JOIN_LABEL = 'Row Identity';

/** One main_column / join_column candidate of an Add Join: a Registry Column or the table's Row Identity. */
export interface IRelationJoinColumnChoice {
	/** The column UUID, or {@link ROW_IDENTITY_JOIN_CHOICE}. */
	readonly value: string;
	readonly label: string;
	readonly reference: IRelationColumnReference;
	/**
	 * Why the candidate violates a Relation Validate rule (App Editer 10), shown before selection (Editor UI 9 /
	 * 6 Inline Validation); `undefined` = the candidate satisfies the rules. Never contains a UUID (Editor UI 19).
	 */
	readonly invalidReason?: string;
}

/** The `relation_registry` column reference of an Add Join candidate value (App Editer 10 Row Identity Join). */
export function relationJoinColumnReference(value: string | IRelationColumnReference): IRelationColumnReference {
	if (typeof value !== 'string') {
		return isRowIdentityReference(value) ? Object.freeze({ row_identity: true }) : Object.freeze({ column_uuid: normalizeRegistryUuid(value.column_uuid) });
	}
	return value === ROW_IDENTITY_JOIN_CHOICE ? Object.freeze({ row_identity: true }) : Object.freeze({ column_uuid: normalizeRegistryUuid(value) });
}

/** User-facing text of a resolved join column: its display text, or "Row Identity" (never a UUID). */
function resolvedColumnText(column: ResolvedRelationColumn): string {
	return isResolvedRowIdentity(column) ? ROW_IDENTITY_JOIN_LABEL : getRegistryDisplayText(column);
}

/**
 * User-facing reason of a Relation Validate column pair violation (Editor UI 9 / 6 Inline Validation). The rule is
 * the Registry Service's ({@link validateRelationJoinColumns}); only the wording is the UI's. Never a UUID.
 */
export function relationJoinViolationReason(violation: IRelationJoinColumnViolation): string {
	switch (violation.rule) {
		case RelationJoinColumnRule.BothRowIdentity:
			return 'Row Identity cannot be joined with Row Identity: one side must be a uuid column.';
		case RelationJoinColumnRule.NotJoinableKind:
			return `${resolvedColumnText(violation.column!)} is of kind ${violation.column!.kind}: array / json columns cannot be joined.`;
		case RelationJoinColumnRule.RowIdentityCounterpartNotUuid:
			return `${resolvedColumnText(violation.column!)} is of kind ${violation.column!.kind}: Row Identity can only be joined with a uuid column.`;
	}
}

/** The resolved column a reference designates in `table`; `undefined` when the column is no longer in the table. */
function resolveJoinColumn(table: ITableRegistryEntry, reference: IRelationColumnReference): ResolvedRelationColumn | undefined {
	return isRowIdentityReference(reference) ? resolvedRowIdentityColumn : table.columns.find(column => sameUuid(column.uuid, reference.column_uuid));
}

/**
 * Add Join candidates of `table`: its Registry Columns in Registry order, followed by its Row Identity, each evaluated
 * with the Relation Validate rules: alone (`side` only) or, when the other side is chosen, as the pair.
 */
function joinColumnChoices(table: ITableRegistryEntry | undefined, evaluate: (column: ResolvedRelationColumn) => IRelationJoinColumnViolation | undefined = () => undefined): readonly IRelationJoinColumnChoice[] {
	if (!table) {
		return Object.freeze([]);
	}
	const choice = (value: string, label: string, reference: IRelationColumnReference, column: ResolvedRelationColumn): IRelationJoinColumnChoice => {
		const violation = evaluate(column);
		return Object.freeze({ value, label, reference, ...(violation ? { invalidReason: relationJoinViolationReason(violation) } : {}) });
	};
	return Object.freeze([
		...sortedColumns(table).map(column => choice(column.uuid, getRegistryDisplayText(column), Object.freeze({ column_uuid: column.uuid }), column)),
		choice(ROW_IDENTITY_JOIN_CHOICE, ROW_IDENTITY_JOIN_LABEL, Object.freeze({ row_identity: true }), resolvedRowIdentityColumn),
	]);
}

const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/**
 * User-facing text of a rejected Registry Mutation (Editor UI 6: a reject not checkable before Save is shown next to
 * the target Control): the module prefix is dropped and every UUID is replaced by the display text of the definition
 * it designates, or by "a missing definition" (Editor UI 19: no UUID in the Primary UI).
 */
export function registryRejectReason(context: Pick<IDynamicResolveContext, 'tables' | 'relations' | 'enumEntries'>, error: unknown): string {
	const message = (error instanceof Error ? error.message : String(error)).replace(/^Primitive App Editor [^:]*: /, '');
	return message.replace(UUID_PATTERN, uuid => {
		const definition = context.tables.find(table => sameUuid(table.uuid, uuid))
			?? findRegistryColumn(context.tables, uuid)?.column
			?? context.relations.find(relation => sameUuid(relation.uuid, uuid))
			?? context.enumEntries.find(entry => sameUuid(entry.uuid, uuid));
		return definition ? getRegistryDisplayText(definition) : 'a missing definition';
	});
}

/**
 * User-facing reason of an Enum value edit rejected for another cause than existing Raw Data: the wording of the
 * Inspector for the same rule, definitions by their display text, and neither a UUID nor a physical table name.
 */
function enumValuesRejectReason(context: Pick<IDynamicResolveContext, 'tables' | 'relations' | 'enumEntries'>, error: unknown): string {
	return describeRegistryDefinitionRejection(registryRejectReason(context, error)).replace(/\b(?:items|logs)__\w+/g, physical => {
		const table = context.tables.find(candidate => resolveRegistryPhysicalTable(candidate) === physical);
		return table ? getRegistryDisplayText(table) : 'a missing definition';
	});
}

function enumValuesNotSaved(reason: string): string {
	return `The change was not saved: ${/[.!?]$/.test(reason) ? reason : `${reason}.`}`;
}

function sortedColumns(table: ITableRegistryEntry): ITableRegistryColumn[] {
	return [...table.columns].sort(compareTableRegistryOrder);
}

/** The Registry Editor Tab content of the definition `uuid`; `undefined` when it is not in the Registry. */
export function createRegistryEditorView(context: IDynamicResolveContext, uuid: string): IRegistryEditorView | undefined {
	const table = context.tables.find(candidate => sameUuid(candidate.uuid, uuid));
	if (table) {
		return Object.freeze({
			kind: RegistryDefinitionKind.Table, uuid: table.uuid, label: getRegistryDisplayText(table), schema: table.schema, deletable: true,
			columns: positions(sortedColumns(table), (column, _position, first, last) => ({
				uuid: column.uuid,
				label: getRegistryDisplayText(column),
				kind: column.kind,
				description: [columnKindText(column, context.enumEntries), ...column.not_null ? ['not null'] : [], ...column.unique ? ['unique'] : [], ...column.writable ? [] : ['read only']].join(' · '),
				first, last,
			})) as readonly IRegistryEditorColumn[],
		});
	}
	const entry = context.enumEntries.find(candidate => sameUuid(candidate.uuid, uuid));
	if (entry) {
		return Object.freeze({
			kind: RegistryDefinitionKind.Enum, uuid: entry.uuid, label: getRegistryDisplayText(entry), deletable: true,
			values: positions(entry.values, (value, position, first, last) => ({ position, label: value.label ?? value.value, value: value.value, first, last })) as readonly IRegistryEditorEnumValue[],
		});
	}
	const relation = context.relations.find(candidate => sameUuid(candidate.uuid, uuid));
	if (relation) {
		return Object.freeze({
			kind: RegistryDefinitionKind.Relation, uuid: relation.uuid, label: relationLabel(relation), deletable: true,
			joins: positions(relation.relations, (join, position, first, last) => ({
				position,
				label: `${tableText(context, relation.main_table)} > ${columnText(context, join.main_column)} = ${tableText(context, join.join_table)} > ${columnText(context, join.join_column)} (${join.relation_type})`,
				first, last,
			})) as readonly IRegistryEditorRelationJoin[],
		});
	}
	const renderer = context.renderers.find(candidate => sameUuid(candidate.uuid, uuid));
	if (renderer) {
		return Object.freeze({
			kind: RegistryDefinitionKind.Renderer, uuid: renderer.uuid, label: getRegistryDisplayText(renderer), executor: renderer.executor, deletable: true,
			inputs: Object.freeze(renderer.inputs.map(input => `${input.name} (${input.kind})`)),
		});
	}
	const fn = context.functions.find(candidate => sameUuid(candidate.uuid, uuid));
	if (fn) {
		return Object.freeze({
			kind: RegistryDefinitionKind.Function, uuid: fn.uuid, label: getRegistryDisplayText(fn), executor: fn.executor, output: fn.output.kind, deletable: false,
			inputs: Object.freeze(fn.input.map(input => `${input.name} (${input.kind})`)),
		});
	}
	return undefined;
}

/** Kind text of a column: `enum <enum>`, `array of <element kind>` (`array of enum <enum>`), else the kind. */
function columnKindText(column: ITableRegistryColumn, entries: readonly IEnumRegistryEntry[]): string {
	const enumPart = `enum ${column.enum ? enumText(entries, column.enum) : '(none)'}`;
	if (column.kind === TableColumnKind.Array) {
		return `array of ${column.element_kind === TableColumnKind.Enum ? enumPart : column.element_kind ?? '(none)'}`;
	}
	return column.kind === TableColumnKind.Enum ? enumPart : column.kind;
}

function enumText(entries: readonly IEnumRegistryEntry[], uuid: string): string {
	const entry = entries.find(candidate => sameUuid(candidate.uuid, uuid));
	return entry ? getRegistryDisplayText(entry) : 'missing enum';
}

// #endregion

// #region Model

type RegistryEditorApi = Pick<IAppEditorApi, 'select' | 'create' | 'alter' | 'drop'>;

/** The new column of a Table structural edit (its other properties are edited in the Inspector afterwards). */
export interface IRegistryColumnCreate {
	readonly kind: TableColumnKind;
	/** Required for an `array` column: the kind of every element (8. Array; never array / json). */
	readonly element_kind?: TableColumnElementKind;
	/** Required for an `enum` column (and an array of enum): the `enum_registry.uuid` it takes its values from. */
	readonly enum?: string;
}

/**
 * Registry Editor model of one Registry snapshot. It derives requests from the snapshot and dispatches them to
 * the generic Registry Definition Primitives; after a Mutation the caller re-reads the snapshot (the Registry is
 * the Authority, the model never caches a definition across Mutations).
 */
export class RegistryEditorModel {

	/** Inline reason of the last rejected join edit per Relation (Editor UI 9 / 6 Inline Validation; no UUID). */
	private readonly joinMessages = new Map<string, string>();

	/** Inline reason of the last rejected value edit per Enum (Editor UI 6 Registry Save Rejection Target). */
	private readonly enumMessages = new Map<string, { readonly text: string }>();

	/** `loadContext` reads the Registry as stored when a rejection is described (Editor UI 6), not the snapshot of the Tab. */
	constructor(
		private readonly api: RegistryEditorApi,
		private readonly context: IDynamicResolveContext,
		private readonly loadContext: () => Promise<IDynamicResolveContext>,
	) { }

	// #region Creation

	/**
	 * Context Action New of a Registry Group: `create` of a new definition with an unused snake case name and no
	 * structure yet (Table without columns, Enum without values, Relation without joins). Returns its UUID,
	 * generated by the Registry. Function is rejected (Function Scan is its registration Authority).
	 */
	async create(kind: RegistryDefinitionKind, options: IRegistryDefinitionCreateOptions = {}): Promise<string> {
		const context = this.context;
		let result: IResolverResult;
		switch (kind) {
			case RegistryDefinitionKind.Table: {
				const name = nextRegistryName('table', context.tables.map(table => table.name));
				result = await this.api.create({ target: { kind: 'table' }, payload: { index: nextIndex(context.tables), schema: LogicalNamespace.Items, name, columns: [] } });
				break;
			}
			case RegistryDefinitionKind.Enum: {
				const name = nextRegistryName('enum', context.enumEntries.map(entry => entry.name));
				result = await this.api.create({ target: { kind: 'enum' }, payload: { index: nextIndex(context.enumEntries), name, values: [] } });
				break;
			}
			case RegistryDefinitionKind.Relation: {
				const mainTable = options.mainTable === undefined ? undefined : context.tables.find(table => sameUuid(table.uuid, options.mainTable!));
				if (!mainTable) {
					throw new RegistryEditorError('a Relation needs its main table: select a Table of the Registry');
				}
				const name = nextRegistryName(RELATION_DEFAULT_NAME_PREFIX, context.relations.map(entry => entry.name));
				result = await this.api.create({ target: { kind: 'relation' }, payload: { index: nextIndex(context.relations), name, main_table: mainTable.uuid, relations: [] } });
				break;
			}
			case RegistryDefinitionKind.Renderer: {
				const definition = primitiveRendererDefinitions.find(candidate => candidate.executor === options.executor);
				if (!definition) {
					throw new RegistryEditorError(`a Renderer needs an executor of the Primitive Renderer Catalog (${primitiveRendererDefinitions.map(candidate => candidate.executor).join(' | ')})`);
				}
				const name = nextRegistryName(definition.name, context.renderers.map(entry => entry.name));
				result = await this.api.create({ target: { kind: 'renderer' }, payload: { index: nextIndex(context.renderers), name, executor: definition.executor, inputs: definition.inputs.map(input => ({ ...input })) } });
				break;
			}
			default:
				throw new RegistryEditorError(`a ${registryDefinitionKindLabel(kind)} definition is not created from the Editor`);
		}
		const entry = (result.result as { readonly entry?: { readonly uuid: string } }).entry;
		if (!entry) {
			throw new RegistryEditorError('the Registry Service did not return the created definition');
		}
		return normalizeRegistryUuid(entry.uuid);
	}

	// #endregion

	// #region Delete

	/** Delete (after the destructive confirmation): `drop` of the definition. A Function is never deleted here. */
	async delete(uuid: string): Promise<void> {
		const view = createRegistryEditorView(this.context, uuid);
		if (!view) {
			throw new RegistryEditorError('the definition is no longer in the Registry');
		}
		if (!view.deletable) {
			throw new RegistryEditorError(`a ${registryDefinitionKindLabel(view.kind)} definition is not deleted from the Editor`);
		}
		await this.api.drop({ target: { kind: view.kind, uuid: view.uuid } });
	}

	/** Whether `selection` addresses the definition `uuid` or something it owns (a column, a Row of the table). */
	static isOwnedSelection(context: IDynamicResolveContext, uuid: string, selection: IDynamicSelection | undefined): boolean {
		if (!selection) {
			return false;
		}
		if (sameUuid(selection.uuid, uuid) || (selection.table_uuid !== undefined && sameUuid(selection.table_uuid, uuid))) {
			return true;
		}
		const found = findRegistryColumn(context.tables, selection.uuid);
		return !!found && sameUuid(found.table.uuid, uuid);
	}

	// #endregion

	// #region Table columns

	private table(uuid: string): ITableRegistryEntry {
		const table = this.context.tables.find(candidate => sameUuid(candidate.uuid, uuid));
		if (!table) {
			throw new RegistryEditorError('the table is no longer in the Registry');
		}
		return table;
	}

	/** Add Column: `create` of a column with an unused snake case name; it is nullable and writable. Returns its UUID. */
	async addColumn(tableUuid: string, column: IRegistryColumnCreate): Promise<string> {
		const table = this.table(tableUuid);
		if (column.kind === TableColumnKind.Array && !isTableColumnElementKind(column.element_kind)) {
			throw new RegistryEditorError('an array column needs the kind of its elements');
		}
		const elementKind = column.kind === TableColumnKind.Array ? column.element_kind! : null;
		const takesEnum = isEnumRegistryColumn({ kind: column.kind, element_kind: elementKind });
		if (takesEnum && column.enum === undefined) {
			throw new RegistryEditorError('an enum column needs the enum it takes its values from');
		}
		const before = new Set(table.columns.map(candidate => candidate.uuid));
		const result = await this.api.create({
			target: { kind: 'column' },
			address: { table_uuid: table.uuid },
			payload: {
				index: nextIndex(table.columns),
				name: nextRegistryName('column', table.columns.map(candidate => candidate.name)),
				kind: column.kind,
				not_null: false,
				writable: true,
				searchable: false,
				unique: false,
				element_kind: elementKind,
				enum: takesEnum ? column.enum : null,
			},
		});
		const after = (result.result as { readonly entry?: ITableRegistryEntry }).entry;
		const added = after?.columns.find(candidate => !before.has(candidate.uuid));
		if (!added) {
			throw new RegistryEditorError('the Registry Service did not return the added column');
		}
		return added.uuid;
	}

	/** Remove Column: `drop` of the column (DROP COLUMN; a column a Relation references is rejected by the Registry). */
	async removeColumn(tableUuid: string, columnUuid: string): Promise<void> {
		const table = this.table(tableUuid);
		const column = table.columns.find(candidate => sameUuid(candidate.uuid, columnUuid));
		if (!column) {
			throw new RegistryEditorError('the column is no longer in the table');
		}
		await this.api.drop({ target: { kind: 'column', uuid: column.uuid }, address: { table_uuid: table.uuid } });
	}

	/** Reorder: the column moves by `delta` positions; every column `index` is the new position (Registry metadata only, no DDL). */
	async moveColumn(tableUuid: string, columnUuid: string, delta: number): Promise<void> {
		const table = this.table(tableUuid);
		const columns = sortedColumns(table);
		const from = columns.findIndex(candidate => sameUuid(candidate.uuid, columnUuid));
		if (from < 0) {
			throw new RegistryEditorError('the column is no longer in the table');
		}
		const reordered = move(columns, from, delta);
		await this.api.alter({ target: { kind: 'table', uuid: table.uuid }, payload: { columns: reordered.map((column, index) => ({ ...column, index })) } });
	}

	// #endregion

	// #region Enum values

	private enumEntry(uuid: string): IEnumRegistryEntry {
		const entry = this.context.enumEntries.find(candidate => sameUuid(candidate.uuid, uuid));
		if (!entry) {
			throw new RegistryEditorError('the enum is no longer in the Registry');
		}
		return entry;
	}

	/**
	 * The value list edit through `enum alter`. An edit that is not saved keeps the stored values, leaves its reason for
	 * the value list and throws {@link EnumValuesNotSavedError}; a saved edit clears the reason. The rejection is kept
	 * before the names of its Raw Data are read, and names read late replace only the reason they belong to.
	 */
	private async editValues(enumUuid: string, edit: (values: readonly IEnumRegistryValue[]) => readonly IEnumRegistryValue[]): Promise<void> {
		const key = normalizeRegistryUuid(enumUuid);
		try {
			const entry = this.enumEntry(enumUuid);
			await this.api.alter({ target: { kind: 'enum', uuid: entry.uuid }, payload: { values: edit(entry.values).map(value => ({ ...value })) } });
		} catch (error) {
			const rejection = registrySaveRejectionOf(error);
			const message = Object.freeze({ text: enumValuesNotSaved(rejection ? unnamedRegistrySaveRejection(rejection) : enumValuesRejectReason(this.context, error)) });
			this.enumMessages.set(key, message);
			const describe = async () => {
				if (!rejection) {
					return message.text;
				}
				const text = enumValuesNotSaved(await describeRegistrySaveRejection(rejection, this.api, this.loadContext));
				if (this.enumMessages.get(key) === message) {
					this.enumMessages.set(key, Object.freeze({ text }));
				}
				return text;
			};
			throw new EnumValuesNotSavedError(message.text, describe());
		}
		this.enumMessages.delete(key);
	}

	/**
	 * The user-facing reason shown next to the value list of the Enum (marker `editor.registry.enum-values.message`):
	 * why the last value edit was not saved, `undefined` when there is none. No UUID and no physical table name.
	 */
	enumValuesMessage(enumUuid: string): string | undefined {
		return this.enumMessages.get(normalizeRegistryUuid(enumUuid))?.text;
	}

	/** Add Value: a new value with an unused snake case text (its text / label are edited in the Inspector). */
	async addEnumValue(enumUuid: string): Promise<void> {
		await this.editValues(enumUuid, values => [...values, { value: nextRegistryName('value', values.map(value => value.value)) }]);
	}

	/** Remove Value: rejected by the Registry while Raw Data stores the value. */
	async removeEnumValue(enumUuid: string, position: number): Promise<void> {
		await this.editValues(enumUuid, values => {
			requirePosition(values, position, 'value');
			return values.filter((_value, index) => index !== position);
		});
	}

	async moveEnumValue(enumUuid: string, position: number, delta: number): Promise<void> {
		await this.editValues(enumUuid, values => {
			requirePosition(values, position, 'value');
			return move(values, position, delta);
		});
	}

	// #endregion

	// #region Relation joins

	private relation(uuid: string): IRelationRegistryEntry {
		const entry = this.context.relations.find(candidate => sameUuid(candidate.uuid, uuid));
		if (!entry) {
			throw new RegistryEditorError('the relation is no longer in the Registry');
		}
		return entry;
	}

	/**
	 * The join list edit through `relation alter`. A Save the Registry Service rejects (a rule not checkable before
	 * Save) keeps the stored join list and leaves a user-facing reason for the join list; a saved edit clears it.
	 */
	private async alterJoins(entry: IRelationRegistryEntry, joins: readonly IRelationRegistryJoinInput[]): Promise<IResolverResult> {
		let result: IResolverResult;
		try {
			result = await this.api.alter({ target: { kind: 'relation', uuid: entry.uuid }, payload: { relations: joins.map(join => ({ ...join })) } });
		} catch (error) {
			this.joinMessages.set(normalizeRegistryUuid(entry.uuid), `The join was not saved: ${registryRejectReason(this.context, error)}`);
			throw error;
		}
		this.joinMessages.delete(normalizeRegistryUuid(entry.uuid));
		return result;
	}

	/** Rejects a join edit before Save: the reason is kept for the join list and nothing is dispatched. */
	private rejectJoin(entry: IRelationRegistryEntry, reason: string): never {
		this.joinMessages.set(normalizeRegistryUuid(entry.uuid), reason);
		throw new RegistryEditorError(reason);
	}

	/**
	 * The user-facing reason shown next to the join list of the Relation (marker `editor.registry.relation-joins.message`):
	 * why the last join edit was not saved, `undefined` when there is none. Never a UUID (Editor UI 19).
	 */
	relationJoinMessage(relationUuid: string): string | undefined {
		return this.joinMessages.get(normalizeRegistryUuid(relationUuid));
	}

	/**
	 * Add Join: `main_column = join_column` with the join table. A column is a column UUID, {@link ROW_IDENTITY_JOIN_CHOICE}
	 * or a column reference (App Editer 10 Row Identity Join). Before Save the join is evaluated with the Relation Validate
	 * rules of the Registry Service (tables / columns exist, column pair rules, relation_type valid): an invalid join is not
	 * dispatched, the join list stays unchanged and {@link relationJoinMessage} holds the reason (Editor UI 9 / 6 Inline
	 * Validation). The Registry Service still validates the Save; its reject is reported the same way.
	 */
	async addRelationJoin(relationUuid: string, join: { readonly joinTable: string; readonly mainColumn: string | IRelationColumnReference; readonly joinColumn: string | IRelationColumnReference; readonly relationType: RelationType | string }): Promise<void> {
		const entry = this.relation(relationUuid);
		const mainReference = relationJoinColumnReference(join.mainColumn);
		const joinReference = relationJoinColumnReference(join.joinColumn);
		const mainTable = this.context.tables.find(table => sameUuid(table.uuid, entry.main_table));
		const joinTable = this.context.tables.find(table => sameUuid(table.uuid, join.joinTable));
		if (!mainTable) {
			this.rejectJoin(entry, 'The main table of the relation is no longer in the Registry.');
		}
		if (!joinTable) {
			this.rejectJoin(entry, 'The join table is no longer in the Registry.');
		}
		const mainColumn = resolveJoinColumn(mainTable, mainReference);
		if (!mainColumn) {
			this.rejectJoin(entry, `The main table column is no longer in ${getRegistryDisplayText(mainTable)}.`);
		}
		const joinColumn = resolveJoinColumn(joinTable, joinReference);
		if (!joinColumn) {
			this.rejectJoin(entry, `The join column is no longer in ${getRegistryDisplayText(joinTable)}.`);
		}
		const violation = validateRelationJoinColumns(mainColumn, joinColumn);
		if (violation) {
			this.rejectJoin(entry, relationJoinViolationReason(violation));
		}
		if (!isRelationType(join.relationType)) {
			this.rejectJoin(entry, `The relation type must be one of ${relationTypes.join(', ')}.`);
		}
		await this.alterJoins(entry, [...entry.relations, {
			join_table: joinTable.uuid,
			main_column: mainReference,
			join_column: joinReference,
			relation_type: join.relationType,
		}]);
	}

	/**
	 * Selection of an Add Join candidate: a candidate violating a Relation Validate rule is not saved: the join list
	 * keeps its stored joins and {@link relationJoinMessage} holds the candidate's reason. Returns whether the Add Join
	 * can go on with the candidate.
	 */
	selectRelationJoinCandidate(relationUuid: string, candidate: IRelationJoinColumnChoice): boolean {
		const entry = this.relation(relationUuid);
		if (candidate.invalidReason !== undefined) {
			this.joinMessages.set(normalizeRegistryUuid(entry.uuid), candidate.invalidReason);
			return false;
		}
		return true;
	}

	async removeRelationJoin(relationUuid: string, position: number): Promise<void> {
		const entry = this.relation(relationUuid);
		requirePosition(entry.relations, position, 'join');
		await this.alterJoins(entry, entry.relations.filter((_join, index) => index !== position));
	}

	async moveRelationJoin(relationUuid: string, position: number, delta: number): Promise<void> {
		const entry = this.relation(relationUuid);
		requirePosition(entry.relations, position, 'join');
		await this.alterJoins(entry, move(entry.relations, position, delta));
	}

	/**
	 * The choices of an Add Join (Editor UI 9): the main table's main_column candidates and the tables it can
	 * join with their join_column candidates. The candidates are the Registry Columns and the Row Identity
	 * ("Row Identity"); the Registry validates the pair (kind uuid counterpart, not both Row Identity).
	 */
	joinChoices(relationUuid: string): { readonly mainColumns: readonly IRelationJoinColumnChoice[]; readonly tables: readonly { readonly uuid: string; readonly label: string; readonly columns: readonly IRelationJoinColumnChoice[] }[] } {
		const entry = this.relation(relationUuid);
		const main = this.context.tables.find(candidate => sameUuid(candidate.uuid, entry.main_table));
		return Object.freeze({
			// each side evaluated alone (the other side is not chosen yet)
			mainColumns: joinColumnChoices(main, column => validateRelationJoinColumns(column, undefined)),
			tables: Object.freeze([...this.context.tables].sort(compareTableRegistryOrder).map(table => Object.freeze({
				uuid: table.uuid, label: getRegistryDisplayText(table), columns: joinColumnChoices(table, column => validateRelationJoinColumns(undefined, column)),
			}))),
		});
	}

	/**
	 * The join_column candidates of `joinTableUuid` once the main_column is chosen: each candidate is evaluated as the
	 * pair `main_column = candidate` with the Relation Validate rules (Row Identity kind uuid counterpart, not both Row
	 * Identity, no array / json), so a violating candidate shows its reason before selection (Editor UI 9).
	 */
	joinColumnChoices(relationUuid: string, joinTableUuid: string, mainColumn: string | IRelationColumnReference): readonly IRelationJoinColumnChoice[] {
		const entry = this.relation(relationUuid);
		const main = this.context.tables.find(candidate => sameUuid(candidate.uuid, entry.main_table));
		const joinTable = this.context.tables.find(candidate => sameUuid(candidate.uuid, joinTableUuid));
		const resolvedMain = main ? resolveJoinColumn(main, relationJoinColumnReference(mainColumn)) : undefined;
		return joinColumnChoices(joinTable, column => validateRelationJoinColumns(resolvedMain, column));
	}

	// #endregion
}

/** The definitions a Renderer created from the catalog would use (for the New Renderer choice). */
export function rendererExecutorLabel(definition: IRendererPrimitiveDefinition): string {
	return `${definition.executor} (${definition.inputs.map(input => input.name).join(', ')})`;
}

function requirePosition(items: readonly unknown[], position: number, what: string): void {
	if (!Number.isInteger(position) || position < 0 || position >= items.length) {
		throw new RegistryEditorError(`there is no ${what} at position ${position + 1}`);
	}
}

/** `items` with the element at `from` moved by `delta` (clamped to the list). */
function move<T>(items: readonly T[], from: number, delta: number): T[] {
	const to = Math.min(items.length - 1, Math.max(0, from + delta));
	const next = [...items];
	const [item] = next.splice(from, 1);
	next.splice(to, 0, item);
	return next;
}

// #endregion
