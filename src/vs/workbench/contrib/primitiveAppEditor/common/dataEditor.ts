/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Data Editor and Raw Data authoring (editor.data-ui)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (26. Editor)
 *  Boundary: App Editer.md (25. Editor UI), Editor UI.md (3, 9, 10, 15)
 *--------------------------------------------------------------------------------------------*/

import { formatTimestampDisplay, getLocalTimeZone } from './timestampTimeZone.js';
import { generateUuid as generateRandomUuid } from '../../../../base/common/uuid.js';
import { assertBoundaryFlow, BoundaryNode } from './authority.js';
import { DynamicSurface, IDynamicSelection } from './dynamicResolve.js';
import { dispatchEditorControl, EditorControlType, IEditorControlOption, IEditorRelationSource, resolveRelationOptionLabel, summarizeArrayValue, summarizeJsonValue } from './editorControls.js';
import { EnumRegistryIndex, getEnumValueLabel } from './enumRegistry.js';
import { IFunctionBindingEntry, resolveFunctionBindingAddressDisplay } from './functionBinding.js';
import { IFunctionRegistryEntry } from './functionRegistry.js';
import { getRegistryDisplayText, normalizeRegistryUuid } from './registryIdentity.js';
import { IRelationRegistryEntry } from './relationRegistry.js';
import { IRendererBindingEntry, IRendererRegistryEntry } from './rendererRegistry.js';
import { IAppEditorApi } from './resolver.js';
import { compareTableRegistryOrder, ITableRegistryColumn, ITableRegistryEntry, TableColumnKind } from './tableRegistry.js';

/**
 * Data Editor (26. Editor): `Physical Table / Raw Data / Relation / Function Binding / Renderer Binding`.
 *
 * ```text
 * Data Editor / Side Bar / Editor Area
 *   = Discovery / List / Structural or Detailed View / Selection
 *
 * Registry Driven Inspector
 *   = Compact Property Editing / Binding Composition / Contextual Mutation
 * ```
 *
 * This module is the model of the Data Editor surfaces; it is Derived from the Registry / Binding
 * snapshot and Raw Data and keeps no authority of its own:
 *
 * - {@link createDataEditorNavigation}: Primary Side Bar Discovery / List / Selection. An entry only
 *   selects (and may open an Editor Area tab); it is not a second property editor.
 * - {@link DataGridModel}: Editor Area Data Grid of one Raw Data table. Columns, Kind Dispatch and cell
 *   display come from `table_registry` (no table specific UI model). The Grid is the structural editor
 *   (Editor UI 6): Add Row opens an unsaved Row Draft in the Inspector (INSERTed only by its validated
 *   Save) and Delete Row is the generic `delete` Primitive; cell values are display only, since a Row's
 *   values are edited and saved by the Registry Driven Inspector.
 * - {@link DataEditorSelection}: the Shared Selection Context. Side Bar and Editor Area selection
 *   write the same {@link IDynamicSelection}, which the single Registry Driven Inspector resolves.
 * - {@link DataEditorTabs}: one Editor Area tab per Target; opening a Target again reuses its tab.
 *
 * Function Binding / Renderer Binding are listed for Discovery and selection only; composing them is
 * the Inspector's Binding section, so no competing Binding Editing Surface exists here. Selection is a
 * UUID, never a display label.
 */

export class DataEditorError extends Error {
	constructor(message: string) {
		super(`Primitive App Editor data editor: ${message}`);
		this.name = 'DataEditorError';
	}
}

// #region Navigation (Primary Side Bar)

/** Data Editor sections (26. Editor). */
export const enum DataEditorSection {
	PhysicalTable = 'physical_table',
	RawData = 'raw_data',
	Relation = 'relation',
	FunctionBinding = 'function_binding',
	RendererBinding = 'renderer_binding',
}

export const dataEditorSections: readonly DataEditorSection[] = Object.freeze([
	DataEditorSection.PhysicalTable, DataEditorSection.RawData, DataEditorSection.Relation,
	DataEditorSection.FunctionBinding, DataEditorSection.RendererBinding,
]);

/** The Registry / Binding snapshot the Data Editor lists. Read-only. */
export interface IDataEditorContext {
	readonly tables: readonly ITableRegistryEntry[];
	readonly relations: readonly IRelationRegistryEntry[];
	readonly functions: readonly IFunctionRegistryEntry[];
	readonly renderers: readonly IRendererRegistryEntry[];
	readonly functionBindings: readonly IFunctionBindingEntry[];
	readonly rendererBindings: readonly IRendererBindingEntry[];
}

/** What opening an entry shows in the Editor Area. */
export const enum DataEditorTarget {
	/** Data Grid of the table's Raw Data. */
	DataGrid = 'data_grid',
	/** Structural view of the table's projected Physical Table (columns by Kind). */
	PhysicalTable = 'physical_table',
	/** Structural view of a relation graph. */
	RelationGraph = 'relation_graph',
	/** Function Graph of the project's Function Bindings / Dependencies (editor.function-graph). */
	FunctionGraph = 'function_graph',
	/** Debug Viewer of the Runtime State (editor.debug-viewer). */
	DebugViewer = 'debug_viewer',
	/** Registry Editor of one Registry definition (table / enum / function / renderer; workbench.views). */
	RegistryEditor = 'registry_editor',
	/** Renderer Editor of one Renderer definition (workbench.views). */
	RendererEditor = 'renderer_editor',
	/** Asset Editor of one Asset (workbench.views). */
	AssetEditor = 'asset_editor',
	/** Build / Export Configuration of the project (build.deploy). */
	BuildExport = 'build_export',
	/** Deploy Template Editor of one Editor-wide Template (build.deploy-template-registrar); the uuid is the Template id. */
	DeployTemplateEditor = 'deploy_template_editor',
	/** GitHub Actions Template Editor of one Editor-wide Template (github-actions.template-ui); the uuid is derived from origin:id. */
	GitHubActionsTemplateEditor = 'github_actions_template_editor',
	/** GitHub Actions Scaffold Surface of the open Project (github-actions.template-ui). */
	GitHubActionsScaffold = 'github_actions_scaffold',
}

export interface IDataEditorEntry {
	readonly section: DataEditorSection;
	/** Persistent Identity of the entry (table / relation / binding UUID). */
	readonly uuid: string;
	/** Human display text. Never the UUID. */
	readonly label: string;
	/** Secondary text, e.g. the Function a binding runs. */
	readonly description?: string;
	/** Selecting the entry sets this on the Shared Selection Context. */
	readonly selection: IDynamicSelection;
	/** The Editor Area content the entry opens, if any (optional Editor Area Open). */
	readonly open?: { readonly surface: DynamicSurface; readonly target: DataEditorTarget; readonly uuid: string };
}

export interface IDataEditorNavigation {
	readonly section: DataEditorSection;
	readonly label: string;
	readonly entries: readonly IDataEditorEntry[];
}

const sectionLabels: Readonly<Record<DataEditorSection, string>> = Object.freeze({
	[DataEditorSection.PhysicalTable]: 'Physical Table',
	[DataEditorSection.RawData]: 'Raw Data',
	[DataEditorSection.Relation]: 'Relation',
	[DataEditorSection.FunctionBinding]: 'Function Binding',
	[DataEditorSection.RendererBinding]: 'Renderer Binding',
});

function byIndex<T extends { readonly index: number }>(entries: readonly T[]): T[] {
	return [...entries].sort((a, b) => a.index - b.index);
}

/**
 * Primary Side Bar content: Discovery / List / Selection of the Data Editor sections, in Registry
 * order. Entries carry the Selection and the optional Editor Area Open; they hold no editable value.
 */
export function createDataEditorNavigation(context: IDataEditorContext): readonly IDataEditorNavigation[] {
	const tableLabel = (uuid: string): string => {
		const table = context.tables.find(candidate => candidate.uuid === uuid);
		return table ? getRegistryDisplayText(table) : 'Missing table';
	};

	const tables = byIndex(context.tables);
	const physical = tables.map((table): IDataEditorEntry => Object.freeze({
		section: DataEditorSection.PhysicalTable,
		uuid: table.uuid,
		label: getRegistryDisplayText(table),
		description: `${table.columns.length} columns`,
		selection: Object.freeze({ uuid: table.uuid }),
		open: Object.freeze({ surface: DynamicSurface.EditorArea, target: DataEditorTarget.PhysicalTable, uuid: table.uuid }),
	}));
	const raw = tables.map((table): IDataEditorEntry => Object.freeze({
		section: DataEditorSection.RawData,
		uuid: table.uuid,
		label: getRegistryDisplayText(table),
		selection: Object.freeze({ uuid: table.uuid }),
		open: Object.freeze({ surface: DynamicSurface.EditorArea, target: DataEditorTarget.DataGrid, uuid: table.uuid }),
	}));
	const relations = byIndex(context.relations).map((relation): IDataEditorEntry => Object.freeze({
		section: DataEditorSection.Relation,
		uuid: relation.uuid,
		// Human Identity (App Editer 10): the Relation's label (name fallback); its tables are the description.
		label: getRegistryDisplayText(relation),
		description: [tableLabel(relation.main_table), ...relation.relations.map(join => tableLabel(join.join_table))].join(', '),
		selection: Object.freeze({ uuid: relation.uuid }),
		open: Object.freeze({ surface: DynamicSurface.EditorArea, target: DataEditorTarget.RelationGraph, uuid: relation.uuid }),
	}));
	const functionBindings = byIndex(context.functionBindings).map((binding): IDataEditorEntry => {
		const fn = context.functions.find(candidate => candidate.uuid === binding.function.uuid);
		const target = resolveFunctionBindingAddressDisplay(binding.target.address, context.tables);
		return Object.freeze({
			section: DataEditorSection.FunctionBinding,
			uuid: binding.uuid,
			label: fn ? getRegistryDisplayText(fn) : 'Missing function',
			...(target ? { description: `${target.table} / ${target.column}` } : {}),
			selection: Object.freeze({ uuid: binding.uuid }),
		});
	});
	const rendererBindings = context.rendererBindings.map((binding): IDataEditorEntry => {
		const renderer = context.renderers.find(candidate => candidate.uuid === binding.renderer.uuid);
		return Object.freeze({
			section: DataEditorSection.RendererBinding,
			uuid: binding.uuid,
			label: renderer ? getRegistryDisplayText(renderer) : 'Missing renderer',
			selection: Object.freeze({ uuid: binding.uuid }),
		});
	});

	const sections: Readonly<Record<DataEditorSection, readonly IDataEditorEntry[]>> = {
		[DataEditorSection.PhysicalTable]: physical,
		[DataEditorSection.RawData]: raw,
		[DataEditorSection.Relation]: relations,
		[DataEditorSection.FunctionBinding]: functionBindings,
		[DataEditorSection.RendererBinding]: rendererBindings,
	};
	return Object.freeze(dataEditorSections.map(section => Object.freeze({ section, label: sectionLabels[section], entries: Object.freeze(sections[section]) })));
}

// #endregion

// #region Shared Selection Context and Editor Area tabs

/**
 * Shared Selection Context: Side Bar Selection and Editor Area Selection write the same value, which
 * the Registry Driven Inspector resolves. Only the UUID address is held (never a label).
 */
export class DataEditorSelection {

	private current: IDynamicSelection | undefined;
	private readonly listeners = new Set<(selection: IDynamicSelection | undefined) => void>();

	get selection(): IDynamicSelection | undefined {
		return this.current;
	}

	select(selection: IDynamicSelection | undefined): void {
		this.current = selection;
		for (const listener of [...this.listeners]) {
			listener(selection);
		}
	}

	onDidChange(listener: (selection: IDynamicSelection | undefined) => void): () => void {
		this.listeners.add(listener);
		return () => { this.listeners.delete(listener); };
	}
}

/** One Editor Area tab. */
export interface IDataEditorTab {
	readonly id: number;
	readonly target: DataEditorTarget;
	readonly uuid: string;
}

/** Editor Area tabs: the tab of a Target is reused, so opening it again never adds a duplicate. */
export class DataEditorTabs {

	private nextId = 1;
	private readonly tabs = new Map<string, IDataEditorTab>();

	/** The existing tab of the Target, or a new one. `reused` tells which. */
	open(target: DataEditorTarget, uuid: string): { readonly tab: IDataEditorTab; readonly reused: boolean } {
		const key = `${target}:${normalizeRegistryUuid(uuid)}`;
		const existing = this.tabs.get(key);
		if (existing) {
			return { tab: existing, reused: true };
		}
		const tab = Object.freeze({ id: this.nextId++, target, uuid: normalizeRegistryUuid(uuid) });
		this.tabs.set(key, tab);
		return { tab, reused: false };
	}

	close(tab: IDataEditorTab): void {
		this.tabs.delete(`${tab.target}:${tab.uuid}`);
	}

	/** Forgets every tab (Project switch / Close: no tab of the previous Project is reused). */
	clear(): void {
		this.tabs.clear();
	}

	get openTabs(): readonly IDataEditorTab[] {
		return [...this.tabs.values()];
	}
}

/** Open the Editor Area content of an entry (reusing its tab) and set the Shared Selection Context. */
export function selectDataEditorEntry(entry: IDataEditorEntry, selection: DataEditorSelection, tabs: DataEditorTabs): { readonly tab?: IDataEditorTab; readonly reused?: boolean } {
	selection.select(entry.selection);
	return entry.open ? tabs.open(entry.open.target, entry.open.uuid) : {};
}

// #endregion

// #region Data Grid (Editor Area)

/** One Grid column, derived from one Registry column. */
export interface IDataGridColumn {
	readonly columnUuid: string;
	/** Human header text (label, else name). Never the UUID. */
	readonly header: string;
	readonly kind: TableColumnKind;
	/** Kind Dispatch of the cell Editor Component. */
	readonly control: EditorControlType;
	readonly required: boolean;
	/** `columns[].writable` is false: read-only at runtime (8. Writable). The value is still authored in the Inspector. */
	readonly readOnly: boolean;
}

export interface IDataGridCell {
	readonly columnUuid: string;
	/** Stored value (`null` = absent). */
	readonly value: unknown;
	/** Human text for `enum` (label), `array` (List of element labels), `json` (JSON text summary), `timestamp` (display time zone, with the zone) and `uuid` cells: the related row label, or the UUID value of a `uuid` column without a Relation. */
	readonly displayValue?: string;
	/** A `uuid` cell has a value but no related row matches it (Relation Value Resolve): shown as unresolved, never as the UUID. */
	readonly unresolved?: boolean;
}

export interface IDataGridRow {
	readonly uuid: string;
	readonly cells: readonly IDataGridCell[];
}

interface ISelectedRow {
	readonly uuid: string;
	readonly values: Readonly<Record<string, unknown>>;
}

/**
 * Data Grid of one Raw Data table. {@link load} reads the rows through the generic `select`; the Grid
 * keeps the snapshot only for presentation. Authoring is dispatched to the Resolver Primitives and the
 * caller reloads, so the Registry stays the Definition Authority and Raw Data the value authority.
 */
export class DataGridModel {

	private currentRows: readonly IDataGridRow[] = Object.freeze([]);
	private options = new Map<string, readonly IEditorControlOption[]>();

	constructor(
		private readonly api: Pick<IAppEditorApi, 'select' | 'delete'>,
		readonly table: ITableRegistryEntry,
		private readonly enums: EnumRegistryIndex,
		private readonly relations?: IEditorRelationSource,
		/** Display time zone of `timestamp` cells (Editor UI 6 Date / Timestamp Input); default the OS local time zone. */
		readonly timeZone: string = getLocalTimeZone(),
	) { }

	get columns(): readonly IDataGridColumn[] {
		return Object.freeze([...this.table.columns].sort(compareTableRegistryOrder).map((column): IDataGridColumn => Object.freeze({
			columnUuid: column.uuid,
			header: getRegistryDisplayText(column),
			kind: column.kind,
			control: dispatchEditorControl(column.kind, this.relations?.related(column) === true),
			required: column.not_null,
			readOnly: !column.writable,
		})));
	}

	get rows(): readonly IDataGridRow[] {
		return this.currentRows;
	}

	/** Read Raw Data (Registry order, Row identity tiebreak) and resolve `enum` / `uuid` cells to human text. */
	async load(): Promise<readonly IDataGridRow[]> {
		assertBoundaryFlow(BoundaryNode.Registry, BoundaryNode.PhysicalSchema);
		const selected = await this.api.select({ target: { kind: 'raw', uuid: this.table.uuid }, payload: {} });
		const rows = selected.result as readonly ISelectedRow[];
		const columns = [...this.table.columns].sort(compareTableRegistryOrder);

		this.options = new Map();
		for (const column of columns) {
			if (column.kind === TableColumnKind.Uuid) {
				const options = await this.relations?.options(column);
				if (options) {
					this.options.set(column.uuid, options);
				}
			}
		}

		this.currentRows = Object.freeze(rows.map((row): IDataGridRow => Object.freeze({
			uuid: row.uuid,
			cells: Object.freeze(columns.map((column): IDataGridCell => this.cell(column, row.values[column.uuid]))),
		})));
		return this.currentRows;
	}

	private cell(column: ITableRegistryColumn, raw: unknown): IDataGridCell {
		const value = raw === undefined ? null : raw;
		let displayValue: string | undefined;
		let unresolved = false;
		if (column.kind === TableColumnKind.Enum && typeof value === 'string') {
			const entry = this.enums.resolveColumn(column);
			displayValue = getEnumValueLabel(entry, value);
		} else if (column.kind === TableColumnKind.Array && Array.isArray(value)) {
			// array: the List summary of the element display labels (edited in the Inspector array editor).
			displayValue = summarizeArrayValue(column, value, this.enums, this.timeZone);
		} else if (column.kind === TableColumnKind.Json && value !== null) {
			// json: the JSON text summary of the structured value (edited in the Inspector json editor).
			displayValue = summarizeJsonValue(value);
		} else if (column.kind === TableColumnKind.Timestamp && typeof value === 'string') {
			// timestamp: the stored UTC instant in the display time zone, with the zone (Editor UI 6 Date / Timestamp Input).
			displayValue = formatTimestampDisplay(value, this.timeZone);
		} else if (column.kind === TableColumnKind.Uuid && value !== null && value !== '') {
			const options = this.options.get(column.uuid);
			if (options) {
				// relation/select: the related row label, or the unresolved indication (never the UUID).
				displayValue = resolveRelationOptionLabel(options, value);
				unresolved = displayValue === undefined;
			} else if (typeof value === 'string') {
				// uuid_field (no Relation): the UUID value itself is the display (App Editer 7 exception).
				displayValue = value;
			}
		}
		return Object.freeze({ columnUuid: column.uuid, value, ...(displayValue === undefined ? {} : { displayValue }), ...(unresolved ? { unresolved } : {}) });
	}

	/** Select a Row in the Grid: the same Shared Selection Context the Side Bar writes. */
	selectRow(rowUuid: string, selection: DataEditorSelection): void {
		if (!this.currentRows.some(row => row.uuid === normalizeRegistryUuid(rowUuid))) {
			throw new DataEditorError(`row '${rowUuid}' is not in the loaded Raw Data of '${getRegistryDisplayText(this.table)}'`);
		}
		selection.select(Object.freeze({ uuid: normalizeRegistryUuid(rowUuid), table_uuid: this.table.uuid }));
	}

	/**
	 * Add Row (Editor UI 6 Data Grid Row Draft): nothing is INSERTed. The Shared Selection Context becomes an
	 * unsaved Row Draft of this table with a new Row identity, which the Registry Driven Inspector presents with
	 * the empty value of every column; its validated Save INSERTs the Row. Selecting anything else discards it.
	 * Returns the Row identity of the Draft.
	 */
	addRow(selection: DataEditorSelection, generateUuid: () => string = generateRandomUuid): string {
		const rowUuid = normalizeRegistryUuid(generateUuid());
		selection.select(Object.freeze({ uuid: rowUuid, table_uuid: this.table.uuid, draft: true }));
		return rowUuid;
	}

	/**
	 * Delete Row by its Item Identity (the Row UUID, never a label): the generic `delete(request)` of a Row of the
	 * loaded Grid, then reload. The destructive confirmation is the caller's Workbench dialog. A Shared Selection of
	 * the deleted Row is cleared (its UUID is stale): the Inspector returns to the empty state. Registry Definition is untouched.
	 */
	async deleteRow(rowUuid: string, selection?: DataEditorSelection): Promise<void> {
		const uuid = normalizeRegistryUuid(rowUuid);
		if (!this.currentRows.some(row => row.uuid === uuid)) {
			throw new DataEditorError(`row '${rowUuid}' is not in the loaded Raw Data of '${getRegistryDisplayText(this.table)}'`);
		}
		await this.api.delete({ target: { kind: 'raw', uuid: this.table.uuid }, address: { row_uuid: uuid } });
		if (selection?.selection && selection.selection.uuid === uuid && selection.selection.table_uuid === this.table.uuid) {
			selection.select(undefined);
		}
		await this.load();
	}
}

// #endregion
