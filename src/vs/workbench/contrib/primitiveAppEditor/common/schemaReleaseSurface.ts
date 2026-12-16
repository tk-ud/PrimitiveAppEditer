/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Schema Migration Plan on the Build / Export Surface (build.schema-release-surface)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (13. Export / Build Configuration, Schema Migration Plan)
 *  Boundary: docs/primitive-app-editor/App Editer.md (31. PostgreSQL Schema Migration),
 *  docs/primitive-app-editor/Deploy Configuration.md (5. Update Deploy)
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../../nls.js';
import { IBuildSurfaceNode } from './buildExportConfiguration.js';
import { POSTGRESQL_WEB_APPLICATION_OUTPUT } from './buildTarget.js';
import { chooseScaffoldFileName, DEPLOY_COMPOSE_FILE, DeployValidationError, IDeployScaffoldFile } from './deployProjection.js';
import { IEnumRegistryEntry } from './enumRegistry.js';
import { normalizeRegistryUuid } from './registryIdentity.js';
import {
	assessSchemaMigrationPlan,
	createSchemaSnapshot,
	describeSchemaMigrationPlan,
	getSchemaSnapshotSha256,
	ISchemaMigrationPlan,
	ISchemaOperation,
	ISchemaOperationDecision,
	ISchemaRelease,
	ISchemaReleaseRecorder,
	ISchemaReleaseRecordResult,
	ISchemaSnapshot,
	planSchemaMigration,
	SchemaDecision,
	SchemaOperationClass,
	SchemaOperationKind,
	SchemaPlanWarningKind,
	SchemaReleaseBuildLog,
	SchemaReleaseRecordMode,
} from './schemaRelease.js';
import { ITableRegistryEntry } from './tableRegistry.js';

/**
 * The Schema Migration Plan section of the Build / Export Configuration Surface (Editor UI 13) for the PostgreSQL Web
 * Application Output:
 *
 * ```text
 * latest Schema Release + current Registry -> Migration Plan (classified, shown by name / label, never by uuid)
 * Decision draft (per Project): Conditional = accept, Destructive = drop + the typed target name
 * Record Schema Release = explicit action -> Registry Service transaction (Decided mode); failure keeps Plan / Decisions
 * Update Deploy procedure (Deploy Configuration 5) with the adopted Compose YAML name; the Editor never runs migrate
 * ```
 *
 * The Surface is Derived UI state: it writes nothing but the release the user records through the Registry Service.
 */

// #region Decision draft

/**
 * The user's Decisions of the Migration Plan shown for the open Project. Held by the App Editor Service (one per
 * Project, reset on every Project Open state change) so a re-render of the Surface keeps them; a different Plan
 * (Registry or latest release changed) drops them, because a Decision is about one operation of one Plan.
 */
export class SchemaReleaseDecisionDraft {

	private planIdentity: string | undefined;
	private readonly accepted = new Set<string>();
	private readonly dropped = new Set<string>();
	private readonly confirmations = new Map<string, string>();
	private _recording = false;

	/** A Record Schema Release is running for this draft's Project. */
	get recording(): boolean {
		return this._recording;
	}

	/** Keeps the Decisions when `plan` is the Plan they were made for; drops them otherwise. */
	adopt(plan: ISchemaMigrationPlan | undefined): void {
		const identity = plan ? `${plan.base.uuid}:${plan.base.snapshot_sha256}->${plan.snapshot_sha256}` : undefined;
		if (identity !== this.planIdentity) {
			this.clearDecisions();
			this.planIdentity = identity;
		}
	}

	setAccept(operationId: string, accept: boolean): void {
		if (accept) {
			this.accepted.add(operationId);
		} else {
			this.accepted.delete(operationId);
		}
	}

	setDrop(operationId: string, drop: boolean): void {
		if (drop) {
			this.dropped.add(operationId);
		} else {
			this.dropped.delete(operationId);
		}
	}

	setConfirmation(operationId: string, text: string): void {
		this.confirmations.set(operationId, text);
	}

	isAccepted(operationId: string): boolean {
		return this.accepted.has(operationId);
	}

	isDropped(operationId: string): boolean {
		return this.dropped.has(operationId);
	}

	confirmation(operationId: string): string {
		return this.confirmations.get(operationId) ?? '';
	}

	/**
	 * The Decisions of `plan` the Registry Service records: `accept` of a chosen Conditional operation, `drop` of a
	 * chosen Destructive operation whose typed name equals its target. Anything else is not a Decision.
	 */
	decisions(plan: ISchemaMigrationPlan): Readonly<Record<string, ISchemaOperationDecision>> {
		const decisions: Record<string, ISchemaOperationDecision> = {};
		for (const operation of plan.operations) {
			if (operation.classification === SchemaOperationClass.Conditional && this.accepted.has(operation.id)) {
				decisions[operation.id] = Object.freeze({ decision: SchemaDecision.Accept });
			} else if (operation.classification === SchemaOperationClass.Destructive && this.dropped.has(operation.id) && this.confirmation(operation.id) === operation.target) {
				decisions[operation.id] = Object.freeze({ decision: SchemaDecision.Drop, confirm: operation.target });
			}
		}
		return Object.freeze(decisions);
	}

	/** Starts a Record; `false` when one is already running. */
	beginRecord(): boolean {
		if (this._recording) {
			return false;
		}
		this._recording = true;
		return true;
	}

	endRecord(): void {
		this._recording = false;
	}

	/** Project switch / Close: nothing of the previous Project is kept. */
	reset(): void {
		this.clearDecisions();
		this.planIdentity = undefined;
		this._recording = false;
	}

	private clearDecisions(): void {
		this.accepted.clear();
		this.dropped.clear();
		this.confirmations.clear();
	}
}

// #endregion

// #region Plan view

export const enum SchemaPlanStatus {
	/** The Build Target is not the PostgreSQL Web Application Output: no Plan. */
	NotApplicable = 'not-applicable',
	/** The Registry has no PostgreSQL Projection (Registry error): nothing can be recorded. */
	Invalid = 'invalid',
	/** No release yet: the Build command records the baseline. */
	Baseline = 'baseline',
	/** The Registry equals the latest release: nothing to record. */
	Current = 'current',
	/** The Registry differs from the latest release. */
	Plan = 'plan',
}

export interface ISchemaPlanOperationView {
	readonly id: string;
	readonly op: SchemaOperationKind;
	readonly classification: SchemaOperationClass;
	/** The table by name / label (the released name for a removed table). */
	readonly table: string;
	/** The column by name / label (the released name for a removed column); `undefined` for a table operation. */
	readonly column: string | undefined;
	/** The change in words (names, kinds, flags, enum values; never a uuid). */
	readonly change: string;
	/** The name a `drop` must confirm (`schema.table[.column]`). */
	readonly target: string;
	/** Draft state of the operation's Decision Control. */
	readonly accepted: boolean;
	readonly dropped: boolean;
	readonly confirmation: string;
	/** The operation has its valid Decision (always for Safe, never for Rejected). */
	readonly decided: boolean;
}

export interface ISchemaPlanView {
	readonly status: SchemaPlanStatus;
	/** The latest release's seq (`undefined` without a release). */
	readonly latestSeq: number | undefined;
	readonly operations: readonly ISchemaPlanOperationView[];
	readonly warnings: readonly { readonly kind: SchemaPlanWarningKind; readonly message: string }[];
	/** Why Record Schema Release is disabled (empty when it is enabled or nothing is to be recorded). */
	readonly reasons: readonly string[];
	readonly recordable: boolean;
	/** A Record Schema Release is running: the Decision Controls and Record are disabled. */
	readonly recording: boolean;
	/** Why Build is disabled by the Plan (Decisions are needed or a Rejected operation exists); `undefined` otherwise. */
	readonly buildBlocked: string | undefined;
	/** The Plan with the draft's Decisions applied as a record request; `undefined` when nothing can be recorded. */
	readonly decisions: Readonly<Record<string, ISchemaOperationDecision>> | undefined;
	/** The Registry error of {@link SchemaPlanStatus.Invalid}. */
	readonly error?: string;
}

export interface ISchemaPlanInput {
	readonly buildTarget: string;
	readonly tables: readonly ITableRegistryEntry[];
	readonly enums: readonly IEnumRegistryEntry[];
	readonly latest: Pick<ISchemaRelease, 'seq' | 'uuid' | 'snapshot' | 'snapshot_sha256'> | undefined;
	/** Table uuids selected for the Seed (warned for new tables). */
	readonly seededTables: readonly string[];
}

function text(value: ISchemaOperation['from']): string {
	if (value === null) {
		return 'none';
	}
	return Array.isArray(value) ? `[${value.join(', ')}]` : String(value);
}

function changeText(operation: ISchemaOperation): string {
	const arrow = (name: string) => `${name}: ${text(operation.from)} → ${text(operation.to)}`;
	switch (operation.op) {
		case SchemaOperationKind.TableAdd: return localize('primitiveAppEditor.schemaPlan.tableAdd', "add table");
		case SchemaOperationKind.TableRemove: return localize('primitiveAppEditor.schemaPlan.tableRemove', "remove table (its data is deleted)");
		case SchemaOperationKind.ColumnAdd: return operation.classification === SchemaOperationClass.Conditional
			? localize('primitiveAppEditor.schemaPlan.columnAddNotNull', "add column {0} NOT NULL (existing rows must have a value)", text(operation.to))
			: localize('primitiveAppEditor.schemaPlan.columnAdd', "add column {0}", text(operation.to));
		case SchemaOperationKind.ColumnRemove: return localize('primitiveAppEditor.schemaPlan.columnRemove', "remove column (its data is deleted)");
		case SchemaOperationKind.TableRename:
		case SchemaOperationKind.ColumnRename: return arrow('rename');
		case SchemaOperationKind.TableSetSchema: return arrow('schema');
		case SchemaOperationKind.ColumnNotNull: return arrow('not_null');
		case SchemaOperationKind.ColumnUnique: return arrow('unique');
		case SchemaOperationKind.ColumnSearchable: return arrow('searchable');
		case SchemaOperationKind.ColumnKind: return arrow('kind');
		case SchemaOperationKind.ColumnEnumValues: {
			const was = Array.isArray(operation.from) ? operation.from : [];
			const is = Array.isArray(operation.to) ? operation.to : [];
			const parts = [
				...(is.some(value => !was.includes(value)) ? [`added: ${is.filter(value => !was.includes(value)).join(', ')}`] : []),
				...(was.some(value => !is.includes(value)) ? [`removed: ${was.filter(value => !is.includes(value)).join(', ')}`] : []),
			];
			return `enum values ${parts.join('; ')}`;
		}
		case SchemaOperationKind.RuntimeAdd: return localize('primitiveAppEditor.schemaPlan.runtimeAdd', "add Required Runtime Schema table");
	}
}

const named = (label: string | undefined, name: string) => label ? `${label} (${name})` : name;

/** Table / column of an operation by name / label: the current Registry entry, else the released Snapshot (removed). */
function operationNames(operation: ISchemaOperation, tables: ReadonlyMap<string, ITableRegistryEntry>, base: ISchemaSnapshot): { table: string; column: string | undefined } {
	if (operation.table_uuid === null) {
		return { table: operation.target, column: undefined };
	}
	const entry = tables.get(normalizeRegistryUuid(operation.table_uuid));
	const released = base.tables.find(table => table.uuid === operation.table_uuid);
	const table = entry ? named(entry.label, `${entry.schema}.${entry.name}`) : released ? `${released.schema}.${released.name}` : operation.target;
	if (operation.column_uuid === null) {
		return { table, column: undefined };
	}
	const current = entry?.columns.find(column => column.uuid !== undefined && normalizeRegistryUuid(column.uuid) === operation.column_uuid);
	const old = released?.columns.find(column => column.uuid === operation.column_uuid);
	return { table, column: current ? named(current.label, current.name) : old ? old.name : operation.target };
}

function neededDecision(operation: ISchemaOperation): string {
	return operation.classification === SchemaOperationClass.Conditional
		? localize('primitiveAppEditor.schemaPlan.needsAccept', "{0} {1}: choose 'accept'", operation.op, operation.target)
		: localize('primitiveAppEditor.schemaPlan.needsDrop', "{0} {1}: choose 'drop' and type '{1}' to confirm", operation.op, operation.target);
}

const empty = (status: SchemaPlanStatus, latestSeq: number | undefined, extra: Partial<ISchemaPlanView> = {}): ISchemaPlanView => Object.freeze({
	status, latestSeq, operations: Object.freeze([]), warnings: Object.freeze([]), reasons: Object.freeze([]), recordable: false, recording: false, buildBlocked: undefined, decisions: undefined, ...extra,
});

/**
 * The Migration Plan of the latest release versus the current Registry with the draft's Decisions (Editor UI 13).
 * The draft adopts the Plan (a different Plan drops its Decisions). Nothing is written.
 */
export function resolveSchemaPlanView(input: ISchemaPlanInput, draft: SchemaReleaseDecisionDraft): ISchemaPlanView {
	if (input.buildTarget !== POSTGRESQL_WEB_APPLICATION_OUTPUT) {
		return empty(SchemaPlanStatus.NotApplicable, input.latest?.seq);
	}
	let current: ISchemaSnapshot;
	try {
		current = createSchemaSnapshot(input.tables, input.enums);
	} catch (error) {
		draft.adopt(undefined);
		return empty(SchemaPlanStatus.Invalid, input.latest?.seq, { error: error instanceof Error ? error.message : String(error) });
	}
	const latest = input.latest;
	if (!latest) {
		draft.adopt(undefined);
		return empty(SchemaPlanStatus.Baseline, undefined, draft.recording ? { reasons: Object.freeze([recordingReason()]), recording: true } : { recordable: true, decisions: Object.freeze({}) });
	}
	if (latest.snapshot_sha256 === getSchemaSnapshotSha256(current)) {
		draft.adopt(undefined);
		return empty(SchemaPlanStatus.Current, latest.seq);
	}
	const plan = planSchemaMigration(latest, current, input.seededTables);
	draft.adopt(plan);
	const decisions = draft.decisions(plan);
	const decided = new Set(Object.keys(decisions));
	const tables = new Map(input.tables.map(table => [normalizeRegistryUuid(table.uuid), table]));
	const operations = plan.operations.map((operation): ISchemaPlanOperationView => Object.freeze({
		id: operation.id,
		op: operation.op,
		classification: operation.classification,
		...operationNames(operation, tables, latest.snapshot),
		change: changeText(operation),
		target: operation.target,
		accepted: draft.isAccepted(operation.id),
		dropped: draft.isDropped(operation.id),
		confirmation: draft.confirmation(operation.id),
		decided: operation.classification === SchemaOperationClass.Safe || decided.has(operation.id),
	}));
	const assessment = assessSchemaMigrationPlan(plan);
	const reasons: string[] = [
		...assessment.rejected.map(operation => localize('primitiveAppEditor.schemaPlan.rejected', "Rejected {0} {1}: not recordable. Add a new column, migrate the data in the Application, then remove the old column.", operation.op, operation.target)),
		...assessment.undecided.filter(operation => !decided.has(operation.id)).map(neededDecision),
	];
	if (draft.recording) {
		reasons.push(recordingReason());
	}
	const buildBlocked = assessment.rejected.length > 0
		? localize('primitiveAppEditor.schemaPlan.buildRejected', "Build is disabled: the Migration Plan has Rejected operations. Change the Registry to resolve them.")
		: !assessment.safeOnly
			? localize('primitiveAppEditor.schemaPlan.buildDecisions', "Build is disabled: record the Schema Release with a Decision for every Conditional / Destructive operation first.")
			: undefined;
	return Object.freeze({
		status: SchemaPlanStatus.Plan,
		latestSeq: latest.seq,
		operations: Object.freeze(operations),
		warnings: Object.freeze(plan.warnings.map(warning => Object.freeze({ kind: warning.kind, message: warning.message }))),
		reasons: Object.freeze(reasons),
		recordable: reasons.length === 0,
		recording: draft.recording,
		buildBlocked,
		decisions: reasons.length === 0 ? decisions : undefined,
	});
}

function recordingReason(): string {
	return localize('primitiveAppEditor.schemaPlan.recording', "Recording the Schema Release…");
}

// #endregion

// #region Surface nodes

const CLASS_LABEL: Record<SchemaOperationClass, string> = {
	[SchemaOperationClass.Safe]: 'Safe',
	[SchemaOperationClass.Conditional]: 'Conditional',
	[SchemaOperationClass.Destructive]: 'Destructive',
	[SchemaOperationClass.Rejected]: 'Rejected',
};

function summary(view: ISchemaPlanView): string {
	switch (view.status) {
		case SchemaPlanStatus.Invalid: return localize('primitiveAppEditor.schemaPlan.invalid', "The Registry has no valid PostgreSQL projection: {0}", view.error ?? '');
		case SchemaPlanStatus.Baseline: return localize('primitiveAppEditor.schemaPlan.baseline', "No Schema Release yet. Build records the baseline (release 1, the whole schema).");
		case SchemaPlanStatus.Current: return localize('primitiveAppEditor.schemaPlan.current', "The Registry matches Schema Release {0}. Nothing to record.", view.latestSeq ?? 0);
		default: return localize('primitiveAppEditor.schemaPlan.diff', "The Registry differs from Schema Release {0}. Migration Plan:", view.latestSeq ?? 0);
	}
}

/** The Decision Control of one operation: accept (Conditional), drop + typed name (Destructive), none otherwise. */
function decisionNodes(operation: ISchemaPlanOperationView, disabled: boolean): IBuildSurfaceNode[] {
	const off: Record<string, boolean> = disabled ? { disabled: true } : {};
	if (operation.classification === SchemaOperationClass.Conditional) {
		return [{
			tag: 'label', children: [
				{ tag: 'input', attrs: { type: 'checkbox', checked: operation.accepted, ...off, 'data-pae-marker': 'build.export.schema-accept', 'data-pae-item': operation.id }, action: { kind: 'toggle', marker: 'build.export.schema-accept', id: operation.id } },
				{ tag: 'span', text: ` ${localize('primitiveAppEditor.schemaPlan.accept', "accept (existing data is verified when migrated)")}` },
			],
		}];
	}
	if (operation.classification === SchemaOperationClass.Destructive) {
		return [
			{
				tag: 'label', children: [
					{ tag: 'input', attrs: { type: 'checkbox', checked: operation.dropped, ...off, 'data-pae-marker': 'build.export.schema-drop', 'data-pae-item': operation.id }, action: { kind: 'toggle', marker: 'build.export.schema-drop', id: operation.id } },
					{ tag: 'span', text: ` ${localize('primitiveAppEditor.schemaPlan.drop', "drop")}` },
				],
			},
			{
				tag: 'input',
				attrs: {
					type: 'text', value: operation.confirmation, placeholder: operation.target, ...(disabled || !operation.dropped ? { disabled: true } : {}),
					'data-pae-marker': 'build.export.schema-drop-confirm', 'data-pae-item': operation.id, 'data-pae-state': operation.decided ? 'confirmed' : 'unconfirmed',
					title: localize('primitiveAppEditor.schemaPlan.confirmHint', "Type '{0}' to confirm the drop.", operation.target),
				},
				action: { kind: 'input', marker: 'build.export.schema-drop-confirm', id: operation.id },
			},
		];
	}
	if (operation.classification === SchemaOperationClass.Rejected) {
		return [{ tag: 'span', attrs: { class: 'pae-error' }, text: localize('primitiveAppEditor.schemaPlan.notRecordable', "not recordable") }];
	}
	return [];
}

/**
 * The Migration Plan section: kind-fixed Markers (`build.export.schema-*`), each operation identified by
 * `data-pae-item` (its operation id). Text shows names / labels only. `disabled`: the Build Configuration is invalid.
 */
export function schemaPlanSurfaceNodes(view: ISchemaPlanView, disabled = false): readonly IBuildSurfaceNode[] {
	if (view.status === SchemaPlanStatus.NotApplicable) {
		return [];
	}
	const children: IBuildSurfaceNode[] = [{ tag: 'p', attrs: view.status === SchemaPlanStatus.Invalid ? { class: 'pae-error' } : {}, text: summary(view) }];
	if (view.operations.length > 0) {
		children.push({
			tag: 'ul',
			children: view.operations.map((operation): IBuildSurfaceNode => ({
				tag: 'li',
				attrs: { 'data-pae-marker': 'build.export.schema-operation', 'data-pae-item': operation.id, 'data-pae-state': operation.classification, ...(operation.decided ? { 'data-pae-decided': 'true' } : {}) },
				children: [
					{ tag: 'span', attrs: { class: 'pae-badge', 'data-pae-marker': 'build.export.schema-class', 'data-pae-item': operation.id, 'data-pae-state': operation.classification }, text: CLASS_LABEL[operation.classification] },
					{ tag: 'span', text: ` ${operation.column !== undefined ? `${operation.table} · ${operation.column}` : operation.table} — ${operation.change} ` },
					...decisionNodes(operation, disabled || view.recording),
				],
			})),
		});
	}
	for (const warning of view.warnings) {
		children.push({ tag: 'p', attrs: { class: 'pae-warning', 'data-pae-marker': 'build.export.schema-warning', 'data-pae-state': warning.kind }, text: warning.message });
	}
	for (const reason of view.reasons) {
		children.push({ tag: 'p', attrs: { class: 'pae-error', 'data-pae-marker': 'build.export.schema-reason' }, text: reason });
	}
	if (view.buildBlocked) {
		children.push({ tag: 'p', attrs: { class: 'pae-error', 'data-pae-marker': 'build.export.schema-build-blocked' }, text: view.buildBlocked });
	}
	if (view.status === SchemaPlanStatus.Plan || view.status === SchemaPlanStatus.Baseline) {
		children.push({
			tag: 'button',
			attrs: { 'data-pae-marker': 'build.export.schema-record', ...(disabled || !view.recordable ? { disabled: true } : {}) },
			action: { kind: 'click', marker: 'build.export.schema-record' },
			text: localize('primitiveAppEditor.schemaPlan.record', "Record Schema Release"),
		});
	}
	return [
		{ tag: 'h3', text: localize('primitiveAppEditor.schemaPlan.title', "Schema Migration Plan") },
		{ tag: 'div', attrs: { 'data-pae-marker': 'build.export.schema-plan', 'data-pae-state': view.status }, children },
	];
}

/**
 * Update Deploy (Deploy Configuration 5) with the adopted Compose YAML name. The Editor shows the commands and never
 * runs them (no migrate, no compose).
 */
export function updateDeployProcedure(composeFile: string): readonly string[] {
	return Object.freeze([
		localize('primitiveAppEditor.updateDeploy.build', "Build (records the Schema Release) to update the Application Output"),
		localize('primitiveAppEditor.updateDeploy.backup', "Back up the existing database (your responsibility, e.g. pg_dump)"),
		`docker compose -f ${composeFile} build`,
		`docker compose -f ${composeFile} stop api ui`,
		`docker compose -f ${composeFile} run --rm api migrate --plan`,
		`docker compose -f ${composeFile} run --rm api migrate --apply`,
		`docker compose -f ${composeFile} up -d`,
	]);
}

/**
 * The Compose YAML name the Scaffold adopts (Deploy Configuration 5): the valid preview's Compose file, else the
 * first unused name among the files already in the output directory. `undefined` when no name is left.
 */
export function adoptedComposeFile(scaffoldFiles: readonly Pick<IDeployScaffoldFile, 'path' | 'requested'>[], existingFiles: readonly string[]): string | undefined {
	const compose = scaffoldFiles.find(file => file.requested === DEPLOY_COMPOSE_FILE);
	if (compose) {
		return compose.path;
	}
	try {
		return chooseScaffoldFileName(DEPLOY_COMPOSE_FILE, new Set(existingFiles));
	} catch (error) {
		if (error instanceof DeployValidationError) {
			return undefined;
		}
		throw error;
	}
}

export function updateDeploySurfaceNodes(composeFile: string): readonly IBuildSurfaceNode[] {
	const steps = updateDeployProcedure(composeFile);
	return [
		{ tag: 'h4', text: localize('primitiveAppEditor.updateDeploy.title', "Update Deploy (existing database)") },
		{
			tag: 'div', attrs: { 'data-pae-marker': 'build.export.update-deploy', 'data-pae-item': composeFile }, children: [
				{ tag: 'p', text: localize('primitiveAppEditor.updateDeploy.hint', "Run these yourself; the Editor never runs a migration. A failed migration rolls back and the new API refuses to start.") },
				{ tag: 'ol', children: steps.map((step, index): IBuildSurfaceNode => index < 2 ? { tag: 'li', text: step } : { tag: 'li', children: [{ tag: 'code', text: step }] }) },
			],
		},
	];
}

// #endregion

// #region Record Schema Release

/** The open Project the Record runs for: `isOpen` is false after a Project switch / Close. */
export interface ISchemaReleaseRecordContext {
	isOpen(): boolean;
	log: SchemaReleaseBuildLog;
	/**
	 * The Surface shows the open Project's state again: `recorded` = a release was appended (the Authoring Data
	 * changed and is re-read), otherwise only the Record state / Decisions are shown again.
	 */
	changed(recorded: boolean): void;
}

/**
 * Record Schema Release (Editor UI 13): the user's explicit action records the Plan with the draft's Decisions through
 * the Registry Service transaction (Decided mode). A failure logs an error to the Build Log and keeps the Plan and the
 * Decisions. After a Project switch / Close nothing is logged, re-rendered or changed in the open Project's draft.
 * Returns the result, or `undefined` when nothing was recorded.
 */
export async function recordSchemaReleaseDecisions(
	recorder: ISchemaReleaseRecorder,
	draft: SchemaReleaseDecisionDraft,
	view: ISchemaPlanView,
	seededTables: readonly string[],
	context: ISchemaReleaseRecordContext,
): Promise<ISchemaReleaseRecordResult | undefined> {
	if (!view.recordable || view.decisions === undefined || !draft.beginRecord()) {
		return undefined;
	}
	context.changed(false);
	let result: ISchemaReleaseRecordResult;
	try {
		result = await recorder.recordSchemaRelease({ mode: SchemaReleaseRecordMode.Decided, decisions: view.decisions, seededTables });
	} catch (error) {
		if (context.isOpen()) {
			draft.endRecord();
			context.log(error instanceof Error ? error.message : String(error), 'error');
			context.changed(false);
		}
		return undefined;
	}
	if (!context.isOpen()) {
		return result;
	}
	draft.endRecord();
	const { release, plan } = result;
	if (result.status === 'current') {
		context.log(`Schema Release ${release.seq} matches the Registry (no new release).`, 'info');
	} else if (!plan) {
		context.log(`Schema Release ${release.seq} (baseline) recorded: snapshot ${release.snapshot_sha256}.`, 'info');
	} else {
		context.log(`Schema Release ${release.seq} recorded (from release ${plan.base.seq}): snapshot ${release.snapshot_sha256}, migration ${release.migration_sha256}.`, 'info');
		for (const line of describeSchemaMigrationPlan(plan)) {
			context.log(`  ${line}`, line.startsWith('warning:') ? 'warning' : 'info');
		}
	}
	context.changed(result.status === 'recorded');
	return result;
}

// #endregion
