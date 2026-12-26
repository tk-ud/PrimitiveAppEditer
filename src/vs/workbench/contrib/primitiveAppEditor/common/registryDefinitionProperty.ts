/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Registry definition properties in the Inspector (editor.registry-editor, editor.relation-identity-ui)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (6. Inline Validation, 9. Registry Definition Creation), App Editer.md (39. Registry Editor Tab)
 *  Boundary: Editor UI.md (6. Structural / Property Responsibility), App Editer.md (6, 7, 8, 10 Human Identity, 11, 39 Tab / Inspector Property Boundary)
 *--------------------------------------------------------------------------------------------*/

import { EditorControlType, IEditorControl, IEditorControlElement, IEditorControlOption } from './editorControls.js';
import { createEnumRegistryEntry, IEnumRegistryEntry } from './enumRegistry.js';
import { logicalNamespaces } from './projectSqlite.js';
import { IRelationRegistryEntry } from './relationRegistry.js';
import { getRegistryDisplayText } from './registryIdentity.js';
import { resolveRegistryPhysicalTable, validateRegistryTableColumns, validateRegistryTableSchema } from './registryPhysicalExpansion.js';
import { IRendererRegistryEntry } from './rendererRegistry.js';
import { IResolverOperationRequest } from './resolver.js';
import { isEnumRegistryColumn, isUniqueCapableKind, ITableRegistryColumn, ITableRegistryEntry, TableColumnElementKind, tableColumnElementKinds, TableColumnKind, tableColumnKinds } from './tableRegistry.js';

/**
 * Individual Properties of one selected Registry definition, edited in the Registry Driven Inspector
 * (Editor UI 6 / App Editer 39 Tab / Inspector Property Boundary):
 *
 * ```text
 * Table                     name / label / schema  (Logical Namespace items | logs)
 * Enum / Renderer           name / label           (+ Enum: the value / label of each value, group_tags)
 * Column                    name / label / kind / element_kind / enum / not_null / unique / writable / searchable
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
	/** `array` column only: the kind of every element (8. Array). */
	ElementKind = 'element_kind',
	NotNull = 'not_null',
	/** 8. Unique: no two rows hold the same non-null value (not for json / array). */
	Unique = 'unique',
	Writable = 'writable',
	Searchable = 'searchable',
	/** Enum only: Registry Metadata text List (App Editer 11 Usage), edited with the array editor. */
	GroupTags = 'group_tags',
}

const enumValuePrefix = 'value:';
const enumLabelPrefix = 'label:';

function control(key: string, label: string, type: EditorControlType, value: unknown, options: { readonly required?: boolean; readonly tooltip: string; readonly details?: readonly string[]; readonly choices?: readonly IEditorControlOption[]; readonly element?: IEditorControlElement }): IEditorControl {
	const kind = type === EditorControlType.Checkbox ? TableColumnKind.Bool
		: type === EditorControlType.Select ? TableColumnKind.Enum
			: type === EditorControlType.ArrayEditor ? TableColumnKind.Array
				: TableColumnKind.Text;
	const displayValue = options.choices?.find(choice => choice.value === value)?.label;
	return Object.freeze({
		columnUuid: key,
		kind,
		control: type,
		label,
		required: options.required ?? false,
		value: value === undefined ? null : value,
		...(displayValue === undefined ? {} : { displayValue }),
		...(options.choices ? { options: Object.freeze(options.choices.map(choice => Object.freeze({ ...choice }))) } : {}),
		...(options.element ? { element: Object.freeze({ ...options.element }) } : {}),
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
				// App Editer 11 Usage: group_tags is Registry Metadata (text List) classifying the enum; Core gives it no meaning.
				control(RegistryDefinitionProperty.GroupTags, 'Group tags', EditorControlType.ArrayEditor, [...entry.group_tags], {
					required: true,
					tooltip: 'Tags that classify this enum (Registry Metadata).',
					details: ['Add, remove, reorder or edit the tags; they are saved with the enum definition and have no meaning in the Core.'],
					element: { kind: TableColumnKind.Text, control: EditorControlType.TextField },
				}),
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
				control(RegistryDefinitionProperty.ElementKind, 'Element kind', EditorControlType.Select, column.element_kind, {
					tooltip: 'The kind of every element of an array column.',
					details: ['Required for an array column; other kinds have no element kind. An array cannot contain arrays or json.', 'Changing it migrates the stored lists; an element that cannot be migrated rejects the change.'],
					choices: tableColumnElementKinds.map(kind => ({ value: kind, label: kind })),
				}),
				control(RegistryDefinitionProperty.Enum, 'Enum', EditorControlType.Select, column.enum, {
					tooltip: 'The enum an enum column (or an array of enum elements) takes its values from.',
					details: ['Required for an enum column and an array column whose element kind is enum; other columns have no enum.'],
					choices: enums,
				}),
				control(RegistryDefinitionProperty.NotNull, 'Not null', EditorControlType.Checkbox, column.not_null, {
					tooltip: 'Every row must have a value.',
					details: ['Turning it on is rejected while a row has no value.'],
				}),
				control(RegistryDefinitionProperty.Unique, 'Unique', EditorControlType.Checkbox, column.unique, {
					tooltip: 'No two rows of the table may hold the same value.',
					details: ['An absent value is never a duplicate. Turning it on is rejected while two rows hold the same value.', 'json and array columns cannot be unique.'],
				}),
				control(RegistryDefinitionProperty.Writable, 'Writable', EditorControlType.Checkbox, column.writable, {
					tooltip: 'The value can be changed at runtime.',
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
		case EditorControlType.ArrayEditor:
			// group_tags: a List of text (enum_registry contract).
			return Array.isArray(value) && value.every(element => typeof element === 'string') ? undefined : 'Not a list of text.';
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
 * Inline validation of the edited properties of one column taken together (Editor UI 6 Inline Validation): the
 * table_registry contract the Registry Service applies on Save (8. Array / 8. Unique / 11 enum reference) is
 * checked on the Edit Values over the stored column. Returns the Inline Message of each edited property that
 * takes part in a violated rule (a property that is not edited has no draft to carry it).
 */
export function validateRegistryColumnEdits(column: ITableRegistryColumn, edits: ReadonlyMap<string, unknown>): ReadonlyMap<string, string> {
	const value = <T>(key: RegistryDefinitionProperty, stored: T): T => edits.has(key) ? edits.get(key) as T : stored;
	const kind = value(RegistryDefinitionProperty.Kind, column.kind as string | null) as TableColumnKind;
	// A kind changed away from array drops the stored element kind on Save (createRegistryDefinitionAlterRequest).
	const elementKind = value(RegistryDefinitionProperty.ElementKind, kind === TableColumnKind.Array ? column.element_kind : null);
	const enumUuid = value(RegistryDefinitionProperty.Enum, column.enum);
	const unique = value(RegistryDefinitionProperty.Unique, column.unique) === true;
	const messages = new Map<string, string>();
	const flag = (keys: readonly RegistryDefinitionProperty[], message: string) => {
		for (const key of keys) {
			if (edits.has(key) && !messages.has(key)) {
				messages.set(key, message);
			}
		}
	};
	if (unique && typeof kind === 'string' && !isUniqueCapableKind(kind)) {
		flag([RegistryDefinitionProperty.Unique, RegistryDefinitionProperty.Kind], 'A json or array column cannot be unique.');
	}
	if (kind === TableColumnKind.Array && (elementKind === null || elementKind === undefined)) {
		flag([RegistryDefinitionProperty.ElementKind, RegistryDefinitionProperty.Kind], 'An array column needs an element kind.');
	}
	if (kind !== TableColumnKind.Array && elementKind !== null && elementKind !== undefined) {
		flag([RegistryDefinitionProperty.ElementKind], 'Only an array column has an element kind.');
	}
	if (isEnumRegistryColumn({ kind, element_kind: elementKind as TableColumnElementKind | null }) && (enumUuid === null || enumUuid === undefined)) {
		flag([RegistryDefinitionProperty.Enum, RegistryDefinitionProperty.ElementKind, RegistryDefinitionProperty.Kind], 'Select the enum the values are taken from.');
	}
	return messages;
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
				if (key === RegistryDefinitionProperty.GroupTags) {
					payload.group_tags = Array.isArray(value) ? [...value] : [];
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
					case RegistryDefinitionProperty.Unique:
					case RegistryDefinitionProperty.Writable:
					case RegistryDefinitionProperty.Searchable:
						payload[key] = value;
						break;
					case RegistryDefinitionProperty.Enum:
						payload.enum = value ?? null;
						break;
					case RegistryDefinitionProperty.ElementKind:
						payload.element_kind = value ?? null;
						break;
					default:
						unknownProperty(key);
				}
			}
			// Only an enum column (or an array of enum) references an enum: a kind changed away from it drops the
			// reference, and only an array column has an element_kind (8. Array).
			const kind = payload.kind ?? found.column.kind;
			if (kind !== TableColumnKind.Array && (found.column.element_kind !== null || payload.element_kind !== undefined)) {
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

// #region Registry Service rules before Save (Editor UI 6 Inline Validation)

const uuidText = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/**
 * User-facing wording of a Registry / Registry Service rejection (Editor UI 6 Inline Validation): the rule is the
 * one the Registry Service applied; only its wording is translated for the Control it belongs to. A rejection
 * without a known wording keeps the Registry message without its module prefix and with no Machine UUID.
 */
export function describeRegistryDefinitionRejection(error: unknown): string {
	const text = error instanceof Error ? error.message : String(error);
	let match: RegExpExecArray | null;
	if (/\bname must match\b/.test(text)) {
		return 'Use only lowercase letters (a-z), digits and single underscores, starting with a letter (for example \'player_stats\').';
	}
	if ((match = /physical table '([^']+)' already exists(?: \(table '([^']+)'\))?/.exec(text))) {
		return match[2] !== undefined
			? `Table '${match[2]}' already uses this name in this schema. Choose another name or schema.`
			: `The project already has a table '${match[1]}'. Choose another name or schema.`;
	}
	if ((match = /physical name '([^']+)' of '[^']*' is already used in project\.sqlite/.exec(text))) {
		return `The project already has a table '${match[1]}'. Choose another name or schema.`;
	}
	if ((match = /tables '([^']+)' and '[^']*' resolve to the same physical table/.exec(text))) {
		return `Table '${match[1]}' already uses this name in this schema. Choose another name or schema.`;
	}
	if (/is the Raw Data row identity column/.test(text)) {
		return `'uuid' is reserved for the row identity. Choose another name.`;
	}
	if (/has two columns resolving to physical column/.test(text)) {
		return 'Another column of this table already has this name.';
	}
	if (/duplicate value '/.test(text)) {
		return 'Another value of this enum already has this text.';
	}
	let reason = text;
	for (let previous = ''; previous !== reason;) {
		previous = reason;
		reason = reason.replace(/^Primitive App Editor [\w ]+: /, '').replace(/^(?:schemaValidate|columnValidate|kindDispatch): /, '');
	}
	reason = reason.replace(uuidText, 'an unresolved item').trim();
	return reason.length > 0 ? reason : 'The Registry rejected the change.';
}

/**
 * Rejection message of a Save the Registry Service refused: the reason, and that the edited value is an unsaved draft.
 * `reason` is given when the rejection names existing Raw Data (Editor UI 6 Registry Save Rejection Target).
 */
export function formatRegistryDefinitionSaveRejection(error: unknown, reason: string = describeRegistryDefinitionRejection(error)): string {
	return `Not saved: ${/[.!?]$/.test(reason) ? reason : `${reason}.`} The edited value is kept as an unsaved draft.`;
}

/**
 * Attributes the violation `check` finds in the whole set of `edits` to the edited properties that cause it: a
 * property whose edit alone (over the stored definition) violates a rule carries that rule's message; when the
 * violation arises only from the edits together, every edited property in `keys` carries it.
 */
function attribute(edits: ReadonlyMap<string, unknown>, keys: readonly string[], check: (edits: ReadonlyMap<string, unknown>) => string | undefined): Map<string, string> {
	const messages = new Map<string, string>();
	const edited = keys.filter(key => edits.has(key));
	const all = edited.length === 0 ? undefined : check(new Map(edited.map(key => [key, edits.get(key)])));
	if (all === undefined) {
		return messages;
	}
	for (const key of edited) {
		const alone = check(new Map([[key, edits.get(key)]]));
		if (alone !== undefined) {
			messages.set(key, alone);
		}
	}
	if (messages.size === 0) {
		for (const key of edited) {
			messages.set(key, all);
		}
	}
	return messages;
}

function ruleMessage(run: () => void): string | undefined {
	try {
		run();
		return undefined;
	} catch (error) {
		return describeRegistryDefinitionRejection(error);
	}
}

/**
 * Inline validation of the Registry Service Save rules of a definition (Editor UI 6 Inline Validation), evaluated on
 * the Edit Values before Save with the rules the Registry Service applies (they are not redefined here):
 *
 * ```text
 * Table    name: physical name rule (Schema Validate)   name / schema: no other Registry table resolves to the same physical table
 * Column   name: physical column name rule, not the row identity column, unique within the table (Column Validate)
 * Enum     value: unique within the enum (enum_registry contract)
 * ```
 *
 * Only an edited property carries a message. A rule that needs the stored project (a physical table outside the
 * Registry, Raw Data a migration cannot convert) is checked by the Registry Service on Save only.
 */
export function validateRegistryDefinitionEdits(target: IRegistryDefinitionTarget, context: IRegistryDefinitionContext, edits: ReadonlyMap<string, unknown>): ReadonlyMap<string, string> {
	const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '' && value === value.trim();
	switch (target.kind) {
		case RegistryDefinitionTargetKind.Table: {
			const table = context.tables.find(candidate => sameUuid(candidate.uuid, target.uuid));
			if (!table) {
				return new Map();
			}
			const stored = ruleMessage(() => resolveRegistryPhysicalTable(table));
			const storedPhysical = stored === undefined ? resolveRegistryPhysicalTable(table) : undefined;
			return attribute(edits, [RegistryDefinitionProperty.Name, RegistryDefinitionProperty.Schema], subset => {
				const name = subset.has(RegistryDefinitionProperty.Name) ? subset.get(RegistryDefinitionProperty.Name) : table.name;
				const schema = subset.has(RegistryDefinitionProperty.Schema) ? subset.get(RegistryDefinitionProperty.Schema) : table.schema;
				if (!text(name) || typeof schema !== 'string') {
					return undefined;
				}
				const next = { ...table, name, schema: schema as ITableRegistryEntry['schema'] };
				let physical = '';
				const invalid = ruleMessage(() => { physical = validateRegistryTableSchema(next); });
				if (invalid !== undefined || physical === storedPhysical) {
					return invalid;
				}
				// Schema Validate of the whole Registry: no two entries resolve to the same physical table.
				const holder = context.tables.find(other => !sameUuid(other.uuid, table.uuid) && ruleMessage(() => resolveRegistryPhysicalTable(other)) === undefined && resolveRegistryPhysicalTable(other) === physical);
				return holder ? describeRegistryDefinitionRejection(new Error(`tables '${holder.name}' and '${name}' resolve to the same physical table '${physical}'`)) : undefined;
			});
		}
		case RegistryDefinitionTargetKind.Column: {
			const found = findRegistryColumn(context.tables, target.uuid);
			if (!found || !edits.has(RegistryDefinitionProperty.Name) || ruleMessage(() => validateRegistryTableColumns(found.table)) !== undefined) {
				// A table whose stored columns already violate Column Validate is not blamed on this edit.
				return new Map();
			}
			const name = edits.get(RegistryDefinitionProperty.Name);
			if (!text(name)) {
				return new Map();
			}
			const columns = found.table.columns.map(column => column === found.column ? { ...column, name } : column);
			const message = ruleMessage(() => validateRegistryTableColumns({ name: found.table.name, columns }));
			return message === undefined ? new Map() : new Map([[RegistryDefinitionProperty.Name, message]]);
		}
		case RegistryDefinitionTargetKind.Enum: {
			const entry = context.enumEntries.find(candidate => sameUuid(candidate.uuid, target.uuid));
			if (!entry) {
				return new Map();
			}
			const values = entry.values.map(value => ({ ...value }));
			const edited: string[] = [];
			for (const [key, value] of edits) {
				const position = key.startsWith(enumValuePrefix) ? Number(key.slice(enumValuePrefix.length)) : Number.NaN;
				if (Number.isInteger(position) && position >= 0 && position < values.length && typeof value === 'string' && value !== '') {
					values[position].value = value;
					edited.push(key);
				}
			}
			const messages = new Map<string, string>();
			for (const key of edited) {
				const position = Number(key.slice(enumValuePrefix.length));
				// enum_registry contract: values are unique by `value` (the stored text).
				const message = ruleMessage(() => createEnumRegistryEntry({ ...entry, values: values.filter((value, other) => other === position || value.value === values[position].value) }));
				if (message !== undefined) {
					messages.set(key, message);
				}
			}
			return messages;
		}
		default:
			return new Map();
	}
}

// #endregion
