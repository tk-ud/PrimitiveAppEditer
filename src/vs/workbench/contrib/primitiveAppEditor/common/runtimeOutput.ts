/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Bottom Panel Runtime State / Function Output / Event Log producers (workbench.runtime-output)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (14. Bottom Panel Output),
 *  docs/primitive-app-editor/App Editer.md (39. Bottom Panel)
 *  Boundary: App Editer.md (22. Loop, 24. Runtime State, 33. Runtime Authority, 39. Views State Consistency),
 *  Editor UI.md (15. UI Responsibility Boundary)
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../../nls.js';
import { IFunctionBindingAddress } from './functionBinding.js';
import { getRegistryDisplayText, normalizeRegistryUuid } from './registryIdentity.js';
import { IRuntimeFrameEvent, IRuntimePersistenceResult, RuntimeLoop } from './runtimeLoop.js';
import { IRuntimeState } from './runtimeState.js';
import { ITableRegistryEntry, TableColumnKind } from './tableRegistry.js';
import { targetMergeKey } from './targetMerge.js';
import { BottomPanelSeverity, BottomPanelView } from './workbenchViews.js';

/**
 * ```text
 * Runtime Loop frame (committed / rejected)
 *     |
 *     v
 * Runtime Output Producer (runtime side)
 *     |
 *     +--> Runtime State     Next State: time / progress and the Targets written this frame
 *     +--> Function Output   Function Output (or Persistence Request) of each executed binding
 *     +--> Event Log         Input Capture: input, events and the Persistence Results consumed
 *     +--> Diagnostics       rejected frames and Load Results that left the target unchanged
 * ```
 *
 * The producer is connected to a Runtime Loop and only reads the frame after it is final: it never steps the
 * loop, never writes the Runtime State and never touches SQLite (Runtime Function Output != SQLite Write). The
 * Bottom Panel views own no producer; they only show what is appended here (Views State Consistency).
 *
 * Text is human display only (Human Display Authority = name / label): tables, columns and functions are shown by
 * their Registry name / label, a Row by its first non-empty text property (else its table), never by UUID. Only a
 * frame reject keeps the UUIDs of its error text, followed by their display names (Diagnostic Target Display).
 */

/** Where the producer writes: the Bottom Panel output (append-only, transient). */
export interface IRuntimeOutputSink {
	append(view: BottomPanelView, text: string, severity?: BottomPanelSeverity): unknown;
}

/** One Bottom Panel line the producer emits. */
export interface IRuntimeOutputLine {
	readonly view: BottomPanelView;
	readonly severity: BottomPanelSeverity;
	readonly text: string;
}

const maxValueLength = 200;

/** Display text of a runtime value (JSON where possible), bounded in length. */
export function formatRuntimeValue(value: unknown): string {
	let text: string;
	if (value === undefined) {
		text = 'undefined';
	} else if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
		text = String(value);
	} else {
		try {
			text = JSON.stringify(value) ?? String(value);
		} catch {
			text = String(value);
		}
	}
	return text.length > maxValueLength ? `${text.slice(0, maxValueLength - 1)}…` : text;
}

function eventText(event: unknown): string {
	if (typeof event === 'string') {
		return event;
	}
	if (typeof event === 'object' && event !== null && typeof (event as { key?: unknown }).key === 'string') {
		const { key, ...rest } = event as { key: string };
		return Object.keys(rest).length === 0 ? key : `${key} ${formatRuntimeValue(rest)}`;
	}
	return formatRuntimeValue(event);
}

function errorText(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** The first non-empty text property of a Row; `undefined` when it has none. */
export function runtimeRowOwnText(table: ITableRegistryEntry, valueOf: (columnUuid: string) => unknown): string | undefined {
	for (const column of table.columns) {
		const value = valueOf(column.uuid);
		if (column.kind === TableColumnKind.Text && typeof value === 'string' && value !== '') {
			return value;
		}
	}
	return undefined;
}

/** Display text of a Row: its first non-empty text property, else its Table. */
export function runtimeRowText(table: ITableRegistryEntry, valueOf: (columnUuid: string) => unknown): string {
	return runtimeRowOwnText(table, valueOf) ?? getRegistryDisplayText(table);
}

/** Resolves the human display text of Runtime State addresses from the Registry snapshot. */
class RuntimeDisplay {

	constructor(
		private readonly state: IRuntimeState,
		private readonly tables: readonly ITableRegistryEntry[],
	) { }

	/** `Table · Row · Column` of one Persistent Address. */
	address(address: IFunctionBindingAddress): string {
		const table = this.tables.find(entry => entry.uuid === normalizeRegistryUuid(address.table_uuid));
		const column = table?.columns.find(entry => entry.uuid === normalizeRegistryUuid(address.column_uuid));
		const tableText = table ? getRegistryDisplayText(table) : localize('primitiveAppEditor.runtimeOutput.missingTable', "Missing table");
		const columnText = column ? getRegistryDisplayText(column) : localize('primitiveAppEditor.runtimeOutput.missingColumn', "Missing column");
		return `${tableText} · ${this.row(address.row_uuid, table)} · ${columnText}`;
	}

	private row(rowUuid: string, table: ITableRegistryEntry | undefined): string {
		const entity = this.state.entities.get(normalizeRegistryUuid(rowUuid));
		return table ? runtimeRowText(table, columnUuid => entity?.properties.get(columnUuid)) : localize('primitiveAppEditor.runtimeOutput.missingRow', "Missing row");
	}
}

/**
 * The Bottom Panel lines of one Runtime Loop frame. Pure: reads the loop's plan and Runtime State (the Next
 * State after a committed frame, the unchanged Current State after a rejection) and returns the lines.
 * `describeDiagnostic` adds the display names to a frame reject (Editor UI 14. Diagnostic Target Display).
 */
export function runtimeFrameOutput(loop: Pick<RuntimeLoop, 'state' | 'plan'>, tables: readonly ITableRegistryEntry[], event: IRuntimeFrameEvent, describeDiagnostic: (text: string) => string = text => text): readonly IRuntimeOutputLine[] {
	const lines: IRuntimeOutputLine[] = [];
	const line = (view: BottomPanelView, text: string, severity: BottomPanelSeverity = BottomPanelSeverity.Info) => lines.push(Object.freeze({ view, severity, text }));
	const display = new RuntimeDisplay(loop.state, tables);
	const steps = new Map(loop.plan.map(step => [step.binding.uuid, step]));
	const functionText = (bindingUuid: string) => {
		const step = steps.get(bindingUuid);
		return step ? getRegistryDisplayText(step.definition) : localize('primitiveAppEditor.runtimeOutput.missingBinding', "Missing binding");
	};
	const frame = event.frame;

	// Event Log: Input Capture of the frame (also for a rejected frame: it is what the frame received).
	const input = Object.entries(event.input.input ?? {});
	const events = event.input.events ?? [];
	const persistence: readonly IRuntimePersistenceResult[] = event.input.persistence ?? [];
	if (input.length === 0 && events.length === 0 && persistence.length === 0) {
		line(BottomPanelView.EventLog, localize('primitiveAppEditor.runtimeOutput.noEvents', "Frame {0}: no input or event", frame));
	}
	for (const [key, value] of input) {
		line(BottomPanelView.EventLog, localize('primitiveAppEditor.runtimeOutput.input', "Frame {0}: input {1} = {2}", frame, key, formatRuntimeValue(value)));
	}
	for (const item of events) {
		line(BottomPanelView.EventLog, localize('primitiveAppEditor.runtimeOutput.event', "Frame {0}: event {1}", frame, eventText(item)));
	}
	for (const result of persistence) {
		line(BottomPanelView.EventLog, localize('primitiveAppEditor.runtimeOutput.persistenceResult', "Frame {0}: {1} result of {2} '{3}': {4}", frame, String(result.operation), functionText(String(result.binding_uuid)), String(result.key), String(result.status)));
	}

	if (!event.result) {
		// Rejected: the frame is atomic, nothing was executed or committed.
		line(BottomPanelView.RuntimeState, localize('primitiveAppEditor.runtimeOutput.rejected', "Frame {0} rejected; Runtime State unchanged", frame), BottomPanelSeverity.Error);
		line(BottomPanelView.Diagnostics, describeDiagnostic(errorText(event.error)), BottomPanelSeverity.Error);
		return Object.freeze(lines);
	}
	const result = event.result;

	// Runtime State: the Next State.
	line(BottomPanelView.RuntimeState, localize('primitiveAppEditor.runtimeOutput.frame', "Frame {0}: time {1}, progress {2}, {3} target(s) written", frame, formatRuntimeValue(loop.state.time), formatRuntimeValue(loop.state.progress), result.targets.size));
	const targets = new Map(loop.plan.map(step => [targetMergeKey(step.binding.target.address), step.binding.target.address]));
	for (const [key, value] of result.targets) {
		const address = targets.get(key);
		const where = address ? display.address(address) : localize('primitiveAppEditor.runtimeOutput.missingTarget', "Missing target");
		line(BottomPanelView.RuntimeState, `${where} = ${formatRuntimeValue(value)}`);
	}

	// Function Output: each executed binding, in Execution Plan order.
	if (result.executed.length === 0) {
		line(BottomPanelView.FunctionOutput, localize('primitiveAppEditor.runtimeOutput.noFunction', "Frame {0}: no function executed", frame));
	}
	const requests = new Map(result.persistence.map(request => [request.binding_uuid, request]));
	for (const bindingUuid of result.executed) {
		const request = requests.get(bindingUuid);
		if (request) {
			line(BottomPanelView.FunctionOutput, localize('primitiveAppEditor.runtimeOutput.request', "Frame {0}: {1} -> {2} request '{3}'", frame, functionText(bindingUuid), String(request.operation), request.key));
		} else {
			line(BottomPanelView.FunctionOutput, localize('primitiveAppEditor.runtimeOutput.output', "Frame {0}: {1} -> {2}", frame, functionText(bindingUuid), formatRuntimeValue(loop.state.functions.get(bindingUuid)?.output)));
		}
	}

	// Diagnostics: Load Results that left their target unchanged.
	for (const diagnostic of result.diagnostics) {
		line(BottomPanelView.Diagnostics, localize('primitiveAppEditor.runtimeOutput.loadUnchanged', "Frame {0}: {1} '{2}' of {3} returned {4}; the target is unchanged", frame, String(diagnostic.operation), diagnostic.key, functionText(diagnostic.binding_uuid), String(diagnostic.status)), BottomPanelSeverity.Warning);
	}
	return Object.freeze(lines);
}

/**
 * Connects the Bottom Panel Runtime State / Function Output / Event Log producers to one Runtime Loop. Every
 * stepped frame is written to `sink` after it is final; {@link dispose} disconnects (Project switch / Close or a
 * new loop of the Debug Viewer).
 */
export class RuntimeOutputProducer {

	private disconnect: (() => void) | undefined;

	constructor(
		private readonly loop: RuntimeLoop,
		private readonly tables: readonly ITableRegistryEntry[],
		private readonly sink: IRuntimeOutputSink,
		private readonly onDidDispose?: () => void,
		describeDiagnostic?: (text: string) => string,
	) {
		this.disconnect = loop.onDidStep(event => this.write(runtimeFrameOutput(this.loop, this.tables, event, describeDiagnostic)));
	}

	get connected(): boolean {
		return this.disconnect !== undefined;
	}

	/**
	 * Runtime State line of a Direct Manipulation (a Runtime Memory write outside a frame, e.g. from the Debug
	 * Viewer). Only the display; the write itself is done by its caller and never reaches SQLite.
	 */
	manipulated(address: IFunctionBindingAddress, value: unknown): void {
		if (!this.disconnect) {
			return;
		}
		const where = new RuntimeDisplay(this.loop.state, this.tables).address(address);
		this.write([{ view: BottomPanelView.RuntimeState, severity: BottomPanelSeverity.Info, text: localize('primitiveAppEditor.runtimeOutput.manipulated', "Direct Manipulation: {0} = {1}", where, formatRuntimeValue(value)) }]);
	}

	dispose(): void {
		if (!this.disconnect) {
			return;
		}
		this.disconnect();
		this.disconnect = undefined;
		this.onDidDispose?.();
	}

	private write(lines: readonly IRuntimeOutputLine[]): void {
		for (const output of lines) {
			this.sink.append(output.view, output.text, output.severity);
		}
	}
}
