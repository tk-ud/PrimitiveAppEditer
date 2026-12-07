/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Registry definition properties in the Inspector (editor.registry-editor, editor.relation-identity-ui)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (9. Registry Definition Creation), App Editer.md (39. Registry Editor Tab)
 *  Boundary: Editor UI.md (6. Structural / Property Responsibility), App Editer.md (6, 7, 8, 10 Human Identity, 11, 39 Tab / Inspector Property Boundary)
 *--------------------------------------------------------------------------------------------*/

import { EditorControlType, IEditorControl, IEditorControlOption } from './editorControls.js';
import { IEnumRegistryEntry } from './enumRegistry.js';
import { logicalNamespaces } from './projectSqlite.js';
import { IRelationRegistryEntry } from './relationRegistry.js';
import { getRegistryDisplayText } from './registryIdentity.js';
import { IRendererRegistryEntry } from './rendererRegistry.js';
import { IResolverOperationRequest } from './resolver.js';
import { isEnumRegistryColumn, ITableRegistryColumn, ITableRegistryEntry, TableColumnElementKind, TableColumnKind, tableColumnKinds } from './tableRegistry.js';

/**
 * Individual Properties of one selected Registry definition, edited in the Registry Driven Inspector
 * (Editor UI 6 / App Editer 39 Tab / Inspector Property Boundary):
 *
 * ```text
 * Table                     name / label / schema  (Logical Namespace items | logs)
 * Enum / Renderer           name / label           (+ Enum: the value / label of each value)
 * Column                    name / label / kind / enum / not_null / writable / searchable
 * Relation                  name / label           (App Editer 10 Human Identity; its joins are structure: Registry Editor Tab)
 * ```
 *
 * The structure (Table columns / Enum values / Relation joins: add / remove / reorder) is edited in the
 * Registry Editor Tab only, never here. A property is presented as a generic Editor Component and saved as one
 * `alter` request of the Registry Definition: the Registry Service is the Mutation Executor and validates it
 * (UUID pairing, Rename = same uuid, Type / Constraint migration). Property keys are fixed Registry field
 * names, never a UUID, and the UUID of the definition is never presented.
 */

/** A Registry definition whose individual properties the Inspector edits. */
export const enum RegistryDefinitionTargetKind {
	Table = 'table',
	Enum = 'enum',
	Renderer = 'renderer',
	Relation = 'relation',
	Column = 'column',
}

/** Mutation Target of a definition property Save: the definition UUID (and the owning table of a column). */
export interface IRegistryDefinitionTarget {
	readonly kind: RegistryDefinitionTargetKind;
	readonly uuid: string;
	/** Column only: the `table_registry` entry the column belongs to. */
	readonly tableUuid?: string;
}

/** What the definition properties are resolved from (a subset of the Registry snapshot). */
export interface IRegistryDefinitionContext {
	readonly tables: readonly ITableRegistryEntry[];
	readonly enumEntries: readonly IEnumRegistryEntry[];
	readonly renderers: readonly IRendererRegistryEntry[];
	readonly relations: readonly IRelationRegistryEntry[];
}

/** Fixed property keys (Registry field names). An Enum value property is `value:<position>` / `label:<position>`. */
export const enum RegistryDefinitionProperty {
	Name = 'name',
	Label = 'label',
	Schema = 'schema',
	Kind = 'kind',
	Enum = 'enum',
	NotNull = 'not_null',
	Writable = 'writable',
	Searchable = 'searchable',
}

const enumValuePrefix = 'value:';
const enumLabelPrefix = 'label:';

function control(key: string, label: string, type: EditorControlType, value: unknown, options: { readonly required?: boolean; readonly tooltip: string; readonly details?: readonly string[]; readonly choices?: readonly IEditorControlOption[] }): IEditorControl {
	const kind = type === EditorControlType.Checkbox ? TableColumnKind.Bool : type === EditorControlType.Select ? TableColumnKind.Enum : TableColumnKind.Text;
	const displayValue = options.choices?.find(choice => choice.value === value)?.label;
	return Object.freeze({
		columnUuid: key,
		kind,
		control: type,
		label,
		required: options.required ?? false,
		readOnly: false,
		value: value === undefined ? null : value,
		...(displayValue === undefined ? {} : { displayValue }),
		...(options.choices ? { options: Object.freeze(options.choices.map(choice => Object.freeze({ ...choice }))) } : {}),
		explanation: Object.freeze({ tooltip: options.tooltip, details: Object.freeze([...(options.details ?? [])]) }),
	});
}

function identityControls(entry: { readonly name: string; readonly label?: string }, what: string): IEditorControl[] {
	return [
		control(RegistryDefinitionProperty.Name, 'Name', EditorControlType.TextField, entry.name, {
			required: true,
			tooltip: `Human Identifier of the ${what}.`,
			details: ['The name may be shared by other definitions; the definition keeps its identity on rename.'],
		}),
		control(RegistryDefinitionProperty.Label, 'Label', EditorControlType.TextField, entry.label ?? null, {
			tooltip: `Human Display of the ${what}; the name is shown when it is empty.`,
		}),
	];
}

function sameUuid(a: string, b: string): boolean {
	return a.toLowerCase() === b.toLowerCase();
}

/** The column with `uuid` and the table that owns it. */
export function findRegistryColumn(tables: readonly ITableRegistryEntry[], uuid: string): { readonly table: ITableRegistryEntry; readonly column: ITableRegistryColumn } | undefined {
	for (const table of tables) {
		const column = table.columns.find(candidate => sameUuid(candidate.uuid, uuid));
		if (column) {
			return { table, column };
		}
	}
	return undefined;
}

/** Registry-driven Components of the individual properties of `target`; empty when the definition is missing. */
export function createRegistryDefinitionControls(target: IRegistryDefinitionTarget, context: IRegistryDefinitionContext): readonly IEditorControl[] {
	switch (target.kind) {
		case RegistryDefinitionTargetKind.Table: {
			const table = context.tables.find(candidate => sameUuid(candidate.uuid, target.uuid));
			if (!table) {
				return Object.freeze([]);
			}
			return Object.freeze([
				...identityControls(table, 'table'),
				// Logical Namespace (App Editer 4 / 6 Table): a change is a Physical Table rename by the Registry Service.
				control(RegistryDefinitionProperty.Schema, 'Schema', EditorControlType.Select, table.schema, {
					required: true,
					tooltip: 'Logical namespace of the table: items (existence space) or logs (time-series space).',
					details: ['Changing the schema moves the table to the other namespace keeping its columns, Raw Data, Relations and Bindings; it is rejected when that namespace already has a table with the same physical name.'],
					choices: logicalNamespaces.map(schema => ({ value: schema, label: schema })),
				}),
			]);
		}
		case RegistryDefinitionTargetKind.Renderer: {
			const renderer = context.renderers.find(candidate => sameUuid(candidate.uuid, target.uuid));
			return Object.freeze(renderer ? identityControls(renderer, 'renderer') : []);
		}
		case RegistryDefinitionTargetKind.Relation: {
			const relation = context.relations.find(candidate => sameUuid(candidate.uuid, target.uuid));
			return Object.freeze(relation ? identityControls(relation, 'relation') : []);
		}
		case RegistryDefinitionTargetKind.Enum: {
			const entry = context.enumEntries.find(candidate => sameUuid(candidate.uuid, target.uuid));
			if (!entry) {
				return Object.freeze([]);
			}
			return Object.freeze([
				...identityControls(entry, 'enum'),
				...entry.values.flatMap((value, position) => [
					control(`${enumValuePrefix}${position}`, `Value ${position + 1}`, EditorControlType.TextField, value.value, {
						required: true,
						tooltip: 'Stored text of this enum value.',
						details: ['Raw Data stores this text: a value still stored in Raw Data cannot be changed away.'],
					}),
					control(`${enumLabelPrefix}${position}`, `Value ${position + 1} label`, EditorControlType.TextField, value.label ?? null, {
						tooltip: 'Display label of this enum value; the value is shown when it is empty.',
					}),
				]),
			]);
		}
		case RegistryDefinitionTargetKind.Column: {
			const found = findRegistryColumn(context.tables, target.uuid);
			if (!found) {
				return Object.freeze([]);
			}
			const column = found.column;
			const enums = [...context.enumEntries].sort((a, b) => a.index - b.index).map(entry => ({ value: entry.uuid, label: getRegistryDisplayText(entry) }));
			return Object.freeze([
				...identityControls(column, 'column'),
				control(RegistryDefinitionProperty.Kind, 'Kind', EditorControlType.Select, column.kind, {
					required: true,
					tooltip: 'Semantic Type of the column.',
					details: ['Changing the kind migrates the stored Raw Data; a value that cannot be migrated rejects the change.'],
					choices: tableColumnKinds.map(kind => ({ value: kind, label: kind })),
				}),
				control(RegistryDefinitionProperty.Enum, 'Enum', EditorControlType.Select, column.enum, {
					tooltip: 'The enum an enum column takes its values from.',
					details: ['Required for an enum column; other kinds have no enum.'],
					choices: enums,
				}),
				control(RegistryDefinitionProperty.NotNull, 'Not null', EditorControlType.Checkbox, column.not_null, {
					tooltip: 'Every row must have a value.',
					details: ['Turning it on is rejected while a row has no value.'],
				}),
				control(RegistryDefinitionProperty.Writable, 'Writable', EditorControlType.Checkbox, column.writable, {
					tooltip: 'The value can be edited in the Editor.',
				}),
				control(RegistryDefinitionProperty.Searchable, 'Searchable', EditorControlType.Checkbox, column.searchable, {
					tooltip: 'The column can be used to search rows.',
				}),
			]);
		}
	}
}

/** Inline validation of one definition property Edit Value (the Registry Service validates the whole definition on Save). */
export function validateRegistryDefinitionProperty(component: IEditorControl, value: unknown): string | undefined {
	if (value === null || value === undefined) {
		return component.required ? 'A value is required.' : undefined;
	}
	switch (component.control) {
		case EditorControlType.Checkbox:
			return typeof value === 'boolean' ? undefined : 'Not a valid bool value.';
		case EditorControlType.Select:
			return component.options?.some(option => option.value === value) ? undefined : 'Not one of the options.';
		default:
			if (typeof value !== 'string') {
				return 'Not a valid text value.';
			}
			if (component.required && value.trim() === '') {
				return 'A value is required.';
			}
			if (component.columnUuid === RegistryDefinitionProperty.Name && value !== value.trim()) {
				return 'The name must not start or end with whitespace.';
			}
			return undefined;
	}
}

/**
 * The one `alter` request of the Registry Definition that saves `edits` (property key -> Edit Value). The
 * structure of the definition is kept; only the edited properties change. An emptied label is removed.
 */
export function createRegistryDefinitionAlterRequest(target: IRegistryDefinitionTarget, context: IRegistryDefinitionContext, edits: ReadonlyMap<string, unknown>): IResolverOperationRequest {
	const label = (value: unknown) => value === null || value === undefined ? '' : value;
	const identity = (payload: Record<string, unknown>, key: string, value: unknown): boolean => {
		if (key === RegistryDefinitionProperty.Name) {
			payload.name = value;
			return true;
		}
		if (key === RegistryDefinitionProperty.Label) {
			payload.label = label(value);
			return true;
		}
		return false;
	};
	const unknownProperty = (key: string): never => { throw new Error(`'${key}' is not a property of the ${target.kind} definition`); };
	switch (target.kind) {
		case RegistryDefinitionTargetKind.Table:
		case RegistryDefinitionTargetKind.Renderer:
		case RegistryDefinitionTargetKind.Relation: {
			const payload: Record<string, unknown> = {};
			for (const [key, value] of edits) {
				if (identity(payload, key, value)) {
					continue;
				}
				if (target.kind === RegistryDefinitionTargetKind.Table && key === RegistryDefinitionProperty.Schema) {
					payload.schema = value;
					continue;
				}
				unknownProperty(key);
			}
			return Object.freeze({ target: Object.freeze({ kind: target.kind, uuid: target.uuid }), payload: Object.freeze(payload) });
		}
		case RegistryDefinitionTargetKind.Enum: {
			const entry = context.enumEntries.find(candidate => sameUuid(candidate.uuid, target.uuid));
			if (!entry) {
				throw new Error('the enum is no longer in the Registry');
			}
			const payload: Record<string, unknown> = {};
			const values = entry.values.map(value => ({ ...value }));
			let valuesEdited = false;
			for (const [key, value] of edits) {
				if (identity(payload, key, value)) {
					continue;
				}
				const isValue = key.startsWith(enumValuePrefix);
				const position = Number(key.slice((isValue ? enumValuePrefix : enumLabelPrefix).length));
				if ((!isValue && !key.startsWith(enumLabelPrefix)) || !Number.isInteger(position) || position < 0 || position >= values.length) {
					unknownProperty(key);
				}
				if (isValue) {
					values[position].value = value as string;
				} else if (value === null || value === undefined || value === '') {
					delete (values[position] as { label?: string }).label;
				} else {
					values[position].label = value as string;
				}
				valuesEdited = true;
			}
			if (valuesEdited) {
				payload.values = values;
			}
			return Object.freeze({ target: Object.freeze({ kind: target.kind, uuid: target.uuid }), payload: Object.freeze(payload) });
		}
		case RegistryDefinitionTargetKind.Column: {
			const found = findRegistryColumn(context.tables, target.uuid);
			if (!found) {
				throw new Error('the column is no longer in the Registry');
			}
			const payload: Record<string, unknown> = {};
			for (const [key, value] of edits) {
				if (identity(payload, key, value)) {
					continue;
				}
				switch (key) {
					case RegistryDefinitionProperty.Kind:
					case RegistryDefinitionProperty.NotNull:
					case RegistryDefinitionProperty.Writable:
					case RegistryDefinitionProperty.Searchable:
						payload[key] = value;
						break;
					case RegistryDefinitionProperty.Enum:
						payload.enum = value ?? null;
						break;
					default:
						unknownProperty(key);
				}
			}
			// Only an enum column (or an array of enum) references an enum: a kind changed away from it drops the
			// reference, and only an array column has an element_kind (8. Array).
			const kind = payload.kind ?? found.column.kind;
			if (kind !== TableColumnKind.Array && found.column.element_kind !== null) {
				payload.element_kind = null;
			}
			const elementKind = payload.element_kind !== undefined ? payload.element_kind : found.column.element_kind;
			if (!isEnumRegistryColumn({ kind: kind as TableColumnKind, element_kind: elementKind as TableColumnElementKind | null }) && (payload.enum !== undefined || found.column.enum !== null)) {
				payload.enum = null;
			}
			return Object.freeze({
				target: Object.freeze({ kind: 'column', uuid: found.column.uuid }),
				address: Object.freeze({ table_uuid: found.table.uuid }),
				payload: Object.freeze(payload),
			});
		}
	}
}
