/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - display names of the Raw Data that rejected a Registry definition Save (editor.registry-save-rejection-target)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (6. Registry Save Rejection Target)
 *  Boundary: Editor UI.md (6. Inline Validation, 14. Bottom Panel Output, 14. Diagnostic Target Display, 19. Item Identity),
 *  App Editer.md (6. Transaction, 7. UUID Identity)
 *--------------------------------------------------------------------------------------------*/

import { IDynamicResolveContext } from './dynamicResolve.js';
import { createRelationSource, resolveRelationOptionLabel } from './editorControls.js';
import { getRegistryDisplayText, IRegistryIdentity } from './registryIdentity.js';
import { RegistryMigrationRejectedError, RegistryMigrationRejection } from './registryService.js';
import { IAppEditorApi } from './resolver.js';
import { formatRuntimeValue, runtimeRowOwnText, runtimeRowText } from './runtimeValueText.js';
import { isEnumRegistryColumn, ITableRegistryColumn, ITableRegistryEntry, TableColumnKind } from './tableRegistry.js';

/** An object the Registry / Raw Data does not have: shown without its UUID and without a substitute name. */
const unresolved = 'an unresolved item';

type RejectionApi = Pick<IAppEditorApi, 'select'>;
type RejectionContext = Pick<IDynamicResolveContext, 'tables' | 'enumEntries' | 'relations'>;

/** The identities a Registry Service rejection carries; `undefined` when existing Raw Data is not its cause. */
export function registrySaveRejectionOf(error: unknown): RegistryMigrationRejection | undefined {
	return error instanceof RegistryMigrationRejectedError ? error.rejection : undefined;
}

function sameUuid(a: string, b: string): boolean {
	return a.toLowerCase() === b.toLowerCase();
}

function displayText(entries: readonly IRegistryIdentity[], uuid: string): string {
	const entry = entries.find(candidate => sameUuid(candidate.uuid, uuid));
	return entry ? getRegistryDisplayText(entry) : unresolved;
}

function kindText(column: ITableRegistryColumn): string {
	return column.kind === TableColumnKind.Array ? `array<${column.element_kind}>` : column.kind;
}

/** The condition the value does not satisfy, or the number of rows holding a duplicate. */
function violationText(rejection: RegistryMigrationRejection, value: string, enumText: string): string {
	if (rejection.kind === 'unique') {
		return `${value} is held by ${rejection.count} rows`;
	}
	const { from, to } = rejection;
	if (rejection.value === null) {
		return 'null does not satisfy \'Not null\'';
	}
	const stored = from ? `${value} (${kindText(from)})` : value;
	return `${stored} is not a value of ${isEnumRegistryColumn(to) ? enumText : `kind '${kindText(to)}'`}`;
}

/** The rejection when no display name can be read: the value and the violated condition only. */
export function unnamedRegistrySaveRejection(rejection: RegistryMigrationRejection): string {
	const cause = violationText(rejection, formatRuntimeValue(rejection.value), 'the referenced enum');
	return `The stored Raw Data does not allow this change (the names of its table and column could not be read): ${cause}`;
}

/**
 * Display text of the rejected Row by the Bottom Panel Output rule. Its 1-based Data Grid position (the order of the
 * generic `select`) is added when that text does not tell it apart; the position is never kept as an identity.
 */
async function rowText(api: RejectionApi, table: ITableRegistryEntry, rowUuid: string): Promise<string> {
	let rows: readonly { readonly uuid: string; readonly values: Readonly<Record<string, unknown>> }[];
	try {
		rows = (await api.select({ target: { kind: 'raw', uuid: table.uuid }, payload: {} })).result as typeof rows;
	} catch {
		return 'a row whose name could not be read';
	}
	const position = rows.findIndex(row => sameUuid(row.uuid, rowUuid));
	if (position < 0) {
		return unresolved;
	}
	const textOf = (row: typeof rows[number]) => runtimeRowText(table, columnUuid => row.values[columnUuid]);
	const text = textOf(rows[position]);
	const ambiguous = runtimeRowOwnText(table, columnUuid => rows[position].values[columnUuid]) === undefined
		|| rows.some((row, index) => index !== position && textOf(row) === text);
	return ambiguous ? `${text} (row ${position + 1})` : text;
}

/**
 * The value as shown in the Data Grid terms: a `uuid` column with a Relation holds the identity of another row, shown by
 * the label of that row. A `uuid` column without a Relation holds Application Data (App Editer 7) and is shown as it is.
 */
async function valueText(api: RejectionApi, context: RejectionContext, table: ITableRegistryEntry | undefined, column: ITableRegistryColumn | undefined, value: unknown): Promise<string> {
	if (table && column?.kind === TableColumnKind.Uuid && typeof value === 'string') {
		const relations = createRelationSource(api, table, context.tables, context.relations);
		if (relations.related(column)) {
			try {
				const label = resolveRelationOptionLabel(await relations.options(column) ?? [], value);
				return label === undefined ? unresolved : `the related row ${formatRuntimeValue(label)}`;
			} catch {
				return 'a related row whose name could not be read';
			}
		}
	}
	return formatRuntimeValue(value);
}

/**
 * User-facing cause of a Registry definition Save rejected by existing Raw Data:
 *
 * ```text
 * value    Employees · Aoi · Kana: null does not satisfy 'Not null'
 * unique   Employees · Code cannot be unique: "E01" is held by 2 rows
 * ```
 *
 * Names are resolved from the identities of the rejection in the Registry and the Raw Data as stored after the
 * ROLLBACK, never from the wording of the error or from a draft. Never rejects: a name that cannot be read leaves
 * the value and the violated condition.
 */
export async function describeRegistrySaveRejection(rejection: RegistryMigrationRejection, api: RejectionApi, loadContext: () => Promise<RejectionContext>): Promise<string> {
	let context: RejectionContext;
	try {
		context = await loadContext();
	} catch {
		return unnamedRegistrySaveRejection(rejection);
	}
	const table = context.tables.find(candidate => sameUuid(candidate.uuid, rejection.table_uuid));
	const column = table?.columns.find(candidate => sameUuid(candidate.uuid, rejection.column_uuid));
	const tableText = table ? getRegistryDisplayText(table) : unresolved;
	const columnText = column ? getRegistryDisplayText(column) : unresolved;
	const value = await valueText(api, context, table, column, rejection.value);
	if (rejection.kind === 'unique') {
		return `${tableText} · ${columnText} cannot be unique: ${violationText(rejection, value, '')}`;
	}
	const row = table ? await rowText(api, table, rejection.row_uuid) : unresolved;
	const enumUuid = rejection.to.enum;
	const enumText = enumUuid === null ? '' : `enum '${displayText(context.enumEntries, enumUuid)}'`;
	return `${tableText} · ${row} · ${columnText}: ${violationText(rejection, value, enumText)}`;
}
