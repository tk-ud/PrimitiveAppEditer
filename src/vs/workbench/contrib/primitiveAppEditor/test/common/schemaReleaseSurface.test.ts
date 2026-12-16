/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Schema Migration Plan on the Build / Export Surface (build.schema-release-surface)
 *  Specification SSOT: docs/primitive-app-editor/Editor UI.md (13. Export / Build Configuration, Schema Migration Plan)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IBuildSurfaceNode } from '../../common/buildExportConfiguration.js';
import { POSTGRESQL_WEB_APPLICATION_OUTPUT } from '../../common/buildTarget.js';
import { createEnumRegistryEntry, IEnumRegistryEntry } from '../../common/enumRegistry.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import {
	createSchemaSnapshot,
	getSchemaSnapshotSha256,
	ISchemaRelease,
	ISchemaReleaseRecorder,
	ISchemaReleaseRecordRequest,
	ISchemaReleaseRecordResult,
	prepareSchemaRelease,
	SchemaDecision,
	SchemaOperationClass,
	SchemaOperationKind,
	SchemaPlanWarningKind,
	SchemaReleaseError,
	SchemaReleaseRecordMode,
} from '../../common/schemaRelease.js';
import {
	adoptedComposeFile,
	ISchemaPlanInput,
	recordSchemaReleaseDecisions,
	resolveSchemaPlanView,
	schemaPlanSurfaceNodes,
	SchemaPlanStatus,
	SchemaReleaseDecisionDraft,
	updateDeployProcedure,
	updateDeploySurfaceNodes,
} from '../../common/schemaReleaseSurface.js';
import { createTableRegistryEntry, ITableRegistryColumnInput, ITableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';

const NOW = '2026-12-16T00:00:00.000Z';
const PLAYER = '00000000-0000-4000-8000-0000000007a1';
const ITEM = '00000000-0000-4000-8000-0000000007a2';
const LOG = '00000000-0000-4000-8000-0000000007a3';
const MOOD = '00000000-0000-4000-8000-0000000007e1';
const RELEASE = '00000000-0000-4000-8000-0000000007f1';
const NEXT = '00000000-0000-4000-8000-0000000007f2';
const col = (n: number) => `00000000-0000-4000-8000-0000000008${String(n).padStart(2, '0')}`;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

function column(n: number, name: string, kind: TableColumnKind, extra: Partial<ITableRegistryColumnInput> = {}): ITableRegistryColumnInput {
	return { uuid: col(n), index: n, name, kind, not_null: false, writable: true, searchable: false, ...extra };
}

function table(uuid: string, name: string, columns: readonly ITableRegistryColumnInput[], label?: string, index = 0): ITableRegistryEntry {
	return createTableRegistryEntry({ uuid, index, schema: LogicalNamespace.Items, name, ...(label ? { label } : {}), columns, created_at: NOW });
}

function mood(values: readonly string[]): IEnumRegistryEntry {
	return createEnumRegistryEntry({ uuid: MOOD, index: 0, name: 'mood', values: values.map(value => ({ value })), created_at: NOW });
}

const playerColumns = [
	column(1, 'hp', TableColumnKind.Int, { label: 'Hit Points' }),
	column(2, 'note', TableColumnKind.Text),
	column(3, 'mood', TableColumnKind.Enum, { enum: MOOD }),
	column(4, 'level', TableColumnKind.Int),
];

function baseRegistry() {
	return {
		tables: [table(PLAYER, 'player', playerColumns, 'Player'), table(ITEM, 'item', [column(9, 'name', TableColumnKind.Text)], undefined, 1)],
		enums: [mood(['calm', 'angry'])],
	};
}

function release(tables: readonly ITableRegistryEntry[], enums: readonly IEnumRegistryEntry[], seq = 1): ISchemaRelease {
	const snapshot = createSchemaSnapshot(tables, enums);
	return { seq, uuid: RELEASE, created_at: NOW, snapshot, snapshot_sha256: getSchemaSnapshotSha256(snapshot), plan: undefined, migration_sql: '', migration_sha256: '' };
}

/**
 * The released base Registry and a current Registry with one operation per classification:
 * Safe (hp renamed), Conditional (note NOT NULL), Destructive (item removed), Rejected (level int -> text).
 */
function mixedInput(seeded: readonly string[] = []): ISchemaPlanInput {
	const base = baseRegistry();
	const columns = playerColumns.map(entry => entry.uuid === col(1) ? { ...entry, name: 'health' }
		: entry.uuid === col(2) ? { ...entry, not_null: true }
			: entry.uuid === col(4) ? { ...entry, kind: TableColumnKind.Text } : entry);
	return { buildTarget: POSTGRESQL_WEB_APPLICATION_OUTPUT, tables: [table(PLAYER, 'player', columns, 'Player')], enums: base.enums, latest: release(base.tables, base.enums), seededTables: seeded };
}

/** Conditional (note NOT NULL) + Destructive (item removed), no Rejected. */
function decidableInput(): ISchemaPlanInput {
	const base = baseRegistry();
	const columns = playerColumns.map(entry => entry.uuid === col(2) ? { ...entry, not_null: true } : entry);
	return { buildTarget: POSTGRESQL_WEB_APPLICATION_OUTPUT, tables: [table(PLAYER, 'player', columns, 'Player')], enums: base.enums, latest: release(base.tables, base.enums), seededTables: [] };
}

function texts(nodes: readonly IBuildSurfaceNode[]): string[] {
	return nodes.flatMap(node => [...(node.text !== undefined ? [node.text] : []), ...texts(node.children ?? [])]);
}

function find(nodes: readonly IBuildSurfaceNode[], marker: string): IBuildSurfaceNode[] {
	return nodes.flatMap(node => [...(node.attrs?.['data-pae-marker'] === marker ? [node] : []), ...find(node.children ?? [], marker)]);
}

const opId = (op: SchemaOperationKind, tableUuid: string, columnUuid?: string) => columnUuid ? `${op}:${tableUuid}:${columnUuid}` : `${op}:${tableUuid}`;
const NOTE_NOT_NULL = opId(SchemaOperationKind.ColumnNotNull, PLAYER, col(2));
const ITEM_REMOVE = opId(SchemaOperationKind.TableRemove, ITEM);

/** A Registry Service stand-in running the producer's prepareSchemaRelease (Decided mode) on `input`. */
function recorder(input: ISchemaPlanInput, requests: ISchemaReleaseRecordRequest[] = []): ISchemaReleaseRecorder {
	return {
		recordSchemaRelease: async request => {
			requests.push(request);
			return prepareSchemaRelease(input.latest as ISchemaRelease | undefined, createSchemaSnapshot(input.tables, input.enums), request, { uuid: NEXT, createdAt: NOW });
		},
	};
}

interface IDeferred<T> { readonly promise: Promise<T>; resolve(value: T): void; reject(error: unknown): void }

function deferred<T>(): IDeferred<T> {
	let resolve!: (value: T) => void;
	let reject!: (error: unknown) => void;
	const promise = new Promise<T>((r, j) => { resolve = r; reject = j; });
	return { promise, resolve, reject };
}

function context(open = { value: true }) {
	const logs: [string, string][] = [];
	const changes: boolean[] = [];
	return { logs, changes, open, value: { isOpen: () => open.value, log: (text: string, severity: string) => { logs.push([text, severity]); }, changed: (recorded: boolean) => { changes.push(recorded); } } };
}

suite('Primitive App Editor - Schema Migration Plan Surface (Editor UI 13)', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('Plan rendering: each classification with table / column name and label and the change; warnings; no uuid in any text', () => {
		const base = baseRegistry();
		// A re-created `item` (new uuid, same name) = Remove + Add (same-name warning); the new table is seeded (Seed warning).
		const input: ISchemaPlanInput = { ...mixedInput(), tables: [...mixedInput().tables, table(LOG, 'item', [column(20, 'name', TableColumnKind.Text)], undefined, 1)], seededTables: [LOG] };
		const view = resolveSchemaPlanView(input, new SchemaReleaseDecisionDraft());
		assert.strictEqual(view.status, SchemaPlanStatus.Plan);
		assert.strictEqual(view.latestSeq, 1);
		const byId = new Map(view.operations.map(operation => [operation.id, operation]));
		const rename = byId.get(opId(SchemaOperationKind.ColumnRename, PLAYER, col(1)))!;
		assert.deepStrictEqual([rename.classification, rename.table, rename.column, rename.change], [SchemaOperationClass.Safe, 'Player (items.player)', 'Hit Points (health)', 'rename: hp → health']);
		const notNull = byId.get(NOTE_NOT_NULL)!;
		assert.deepStrictEqual([notNull.classification, notNull.column, notNull.change], [SchemaOperationClass.Conditional, 'note', 'not_null: false → true']);
		const remove = byId.get(ITEM_REMOVE)!;
		assert.deepStrictEqual([remove.classification, remove.table, remove.column, remove.target], [SchemaOperationClass.Destructive, 'items.item', undefined, 'items.item']);
		const kind = byId.get(opId(SchemaOperationKind.ColumnKind, PLAYER, col(4)))!;
		assert.deepStrictEqual([kind.classification, kind.change], [SchemaOperationClass.Rejected, 'kind: int → text']);
		assert.ok(byId.has(opId(SchemaOperationKind.TableAdd, LOG)));
		assert.deepStrictEqual(view.warnings.map(warning => warning.kind).sort(), [SchemaPlanWarningKind.SameNameRemoveAdd, SchemaPlanWarningKind.SeedNotAppliedOnUpdate].sort());

		const nodes = schemaPlanSurfaceNodes(view);
		const operations = find(nodes, 'build.export.schema-operation');
		assert.strictEqual(operations.length, view.operations.length, 'one kind-fixed Marker per operation, identified by data-pae-item');
		assert.deepStrictEqual(find(nodes, 'build.export.schema-class').map(node => node.text).sort(), view.operations.map(operation => ({ safe: 'Safe', conditional: 'Conditional', destructive: 'Destructive', rejected: 'Rejected' })[operation.classification]).sort());
		assert.strictEqual(find(nodes, 'build.export.schema-warning').length, 2);
		assert.strictEqual(find(nodes, 'build.export.schema-accept').length, 1, 'accept only for the Conditional operation');
		assert.strictEqual(find(nodes, 'build.export.schema-drop').length, 1, 'drop only for the Destructive operation (the same-name re-creation is an Add)');
		for (const line of texts(nodes)) {
			assert.ok(!UUID.test(line), `no uuid is displayed: ${line}`);
		}
		assert.ok(texts(nodes).some(line => line.includes('Player (items.player) · Hit Points (health) — rename: hp → health')));
		// The Registry is never changed by the view.
		assert.deepStrictEqual(base.tables.map(entry => entry.name), ['player', 'item']);
	});

	test('status: Not applicable for another Build Target, Baseline without a release, Current when equal, Invalid Registry', () => {
		const draft = new SchemaReleaseDecisionDraft();
		const { tables, enums } = baseRegistry();
		const other = resolveSchemaPlanView({ buildTarget: 'Other Output', tables, enums, latest: undefined, seededTables: [] }, draft);
		assert.strictEqual(other.status, SchemaPlanStatus.NotApplicable);
		assert.deepStrictEqual(schemaPlanSurfaceNodes(other), []);
		const baseline = resolveSchemaPlanView({ buildTarget: POSTGRESQL_WEB_APPLICATION_OUTPUT, tables, enums, latest: undefined, seededTables: [] }, draft);
		assert.deepStrictEqual([baseline.status, baseline.recordable, baseline.buildBlocked], [SchemaPlanStatus.Baseline, true, undefined]);
		assert.strictEqual(find(schemaPlanSurfaceNodes(baseline), 'build.export.schema-record')[0].attrs?.disabled, undefined);
		const current = resolveSchemaPlanView({ buildTarget: POSTGRESQL_WEB_APPLICATION_OUTPUT, tables, enums, latest: release(tables, enums), seededTables: [] }, draft);
		assert.deepStrictEqual([current.status, current.recordable, current.buildBlocked], [SchemaPlanStatus.Current, false, undefined]);
		assert.strictEqual(find(schemaPlanSurfaceNodes(current), 'build.export.schema-record').length, 0, 'nothing to record');
		// An enum column whose enum is not in the Registry: no PostgreSQL projection.
		const invalid = resolveSchemaPlanView({ buildTarget: POSTGRESQL_WEB_APPLICATION_OUTPUT, tables, enums: [], latest: undefined, seededTables: [] }, draft);
		assert.deepStrictEqual([invalid.status, invalid.recordable], [SchemaPlanStatus.Invalid, false]);
		assert.ok(invalid.error);
	});

	test('Safe-only Plan: recordable without Decisions and Build is not blocked (the Build command records it)', () => {
		const base = baseRegistry();
		const columns = playerColumns.map(entry => entry.uuid === col(1) ? { ...entry, name: 'health' } : entry);
		const view = resolveSchemaPlanView({ buildTarget: POSTGRESQL_WEB_APPLICATION_OUTPUT, tables: [table(PLAYER, 'player', columns), base.tables[1]], enums: base.enums, latest: release(base.tables, base.enums), seededTables: [] }, new SchemaReleaseDecisionDraft());
		assert.deepStrictEqual([view.status, view.recordable, view.buildBlocked, view.reasons], [SchemaPlanStatus.Plan, true, undefined, []]);
		assert.deepStrictEqual(view.decisions, {});
	});

	test('Decision gating: a missing Decision or a Rejected operation keeps Record and Build disabled with the reason', () => {
		const draft = new SchemaReleaseDecisionDraft();
		let view = resolveSchemaPlanView(decidableInput(), draft);
		assert.strictEqual(view.recordable, false);
		assert.ok(view.buildBlocked);
		assert.deepStrictEqual(view.reasons.length, 2);
		assert.ok(view.reasons.some(reason => reason.includes('items.player.note') && reason.includes('accept')));
		assert.ok(view.reasons.some(reason => reason.includes('items.item') && reason.includes('drop')));
		let nodes = schemaPlanSurfaceNodes(view);
		assert.strictEqual(find(nodes, 'build.export.schema-record')[0].attrs?.disabled, true);
		assert.strictEqual(find(nodes, 'build.export.schema-reason').length, 2);
		assert.strictEqual(find(nodes, 'build.export.schema-build-blocked').length, 1);
		assert.strictEqual(find(nodes, 'build.export.schema-drop-confirm')[0].attrs?.disabled, true, 'the name is typed after drop is chosen');

		// accept the Conditional operation: the drop is still missing.
		draft.setAccept(NOTE_NOT_NULL, true);
		view = resolveSchemaPlanView(decidableInput(), draft);
		assert.deepStrictEqual([view.recordable, view.reasons.length], [false, 1]);
		// drop without the exact name is not a Decision.
		draft.setDrop(ITEM_REMOVE, true);
		draft.setConfirmation(ITEM_REMOVE, 'item');
		view = resolveSchemaPlanView(decidableInput(), draft);
		assert.deepStrictEqual([view.recordable, view.reasons.length], [false, 1]);
		nodes = schemaPlanSurfaceNodes(view);
		assert.strictEqual(find(nodes, 'build.export.schema-drop-confirm')[0].attrs?.['data-pae-state'], 'unconfirmed');
		assert.deepStrictEqual(find(nodes, 'build.export.schema-drop-confirm')[0].action, { kind: 'input', marker: 'build.export.schema-drop-confirm', id: ITEM_REMOVE });
		// The typed name equals the target: every operation is decided.
		draft.setConfirmation(ITEM_REMOVE, 'items.item');
		view = resolveSchemaPlanView(decidableInput(), draft);
		assert.deepStrictEqual([view.recordable, view.reasons], [true, []]);
		assert.deepStrictEqual(view.decisions, { [NOTE_NOT_NULL]: { decision: SchemaDecision.Accept }, [ITEM_REMOVE]: { decision: SchemaDecision.Drop, confirm: 'items.item' } });
		assert.ok(view.buildBlocked, 'Build stays disabled until the release is recorded');
		nodes = schemaPlanSurfaceNodes(view);
		assert.strictEqual(find(nodes, 'build.export.schema-record')[0].attrs?.disabled, undefined);
		assert.deepStrictEqual(find(nodes, 'build.export.schema-record')[0].action, { kind: 'click', marker: 'build.export.schema-record' });
		assert.strictEqual(schemaPlanSurfaceNodes(view, true).length > 0 && find(schemaPlanSurfaceNodes(view, true), 'build.export.schema-record')[0].attrs?.disabled, true, 'an invalid Build Configuration disables Record');
		// Un-choosing drop removes the Decision again.
		draft.setDrop(ITEM_REMOVE, false);
		assert.strictEqual(resolveSchemaPlanView(decidableInput(), draft).recordable, false);

		// Rejected: never recordable, whatever is decided.
		const rejectedDraft = new SchemaReleaseDecisionDraft();
		resolveSchemaPlanView(mixedInput(), rejectedDraft);
		rejectedDraft.setAccept(NOTE_NOT_NULL, true);
		rejectedDraft.setDrop(ITEM_REMOVE, true);
		rejectedDraft.setConfirmation(ITEM_REMOVE, 'items.item');
		const rejected = resolveSchemaPlanView(mixedInput(), rejectedDraft);
		assert.strictEqual(rejected.recordable, false);
		assert.deepStrictEqual(rejected.reasons.length, 1);
		assert.ok(rejected.reasons[0].startsWith('Rejected column.kind items.player.level'));
		assert.ok(rejected.buildBlocked?.includes('Rejected'));
		assert.strictEqual(rejected.decisions, undefined);
	});

	test('the draft keeps its Decisions for the same Plan (re-render) and drops them when the Plan changes; reset clears it', () => {
		const draft = new SchemaReleaseDecisionDraft();
		resolveSchemaPlanView(decidableInput(), draft);
		draft.setAccept(NOTE_NOT_NULL, true);
		assert.strictEqual(resolveSchemaPlanView(decidableInput(), draft).operations.find(operation => operation.id === NOTE_NOT_NULL)?.accepted, true);
		// The Registry changed: another Plan.
		resolveSchemaPlanView(mixedInput(), draft);
		assert.strictEqual(draft.isAccepted(NOTE_NOT_NULL), false);
		draft.setAccept(NOTE_NOT_NULL, true);
		draft.reset();
		assert.strictEqual(draft.isAccepted(NOTE_NOT_NULL), false);
	});

	test('Record success: the Registry Service records the Decided release; the Plan goes to the Build Log; the Authoring Data is re-read', async () => {
		const input = decidableInput();
		const draft = new SchemaReleaseDecisionDraft();
		resolveSchemaPlanView(input, draft);
		draft.setAccept(NOTE_NOT_NULL, true);
		draft.setDrop(ITEM_REMOVE, true);
		draft.setConfirmation(ITEM_REMOVE, 'items.item');
		const view = resolveSchemaPlanView(input, draft);
		const requests: ISchemaReleaseRecordRequest[] = [];
		const t = context();
		const result = await recordSchemaReleaseDecisions(recorder(input, requests), draft, view, [PLAYER], t.value);
		assert.deepStrictEqual(t.logs.filter(([, severity]) => severity === 'error'), []);
		assert.strictEqual(result?.status, 'recorded');
		assert.strictEqual(result?.release.seq, 2);
		assert.deepStrictEqual(result?.plan?.operations.filter(operation => operation.decision !== null).map(operation => [operation.id, operation.decision]), [[NOTE_NOT_NULL, SchemaDecision.Accept], [ITEM_REMOVE, SchemaDecision.Drop]]);
		assert.deepStrictEqual(requests, [{ mode: SchemaReleaseRecordMode.Decided, decisions: view.decisions, seededTables: [PLAYER] }]);
		assert.ok(t.logs[0][0].startsWith('Schema Release 2 recorded (from release 1)'));
		assert.ok(t.logs.some(([text]) => text.includes('conditional: column.not_null items.player.note') && text.includes('[accept]')));
		assert.ok(t.logs.every(([, severity]) => severity !== 'error'));
		assert.deepStrictEqual(t.changes, [false, true], 'Record state shown, then the Authoring Data re-read');
		assert.strictEqual(draft.recording, false);
	});

	test('Record failure: the error goes to the Build Log and the Plan / Decisions are kept', async () => {
		const input = decidableInput();
		const draft = new SchemaReleaseDecisionDraft();
		resolveSchemaPlanView(input, draft);
		draft.setAccept(NOTE_NOT_NULL, true);
		draft.setDrop(ITEM_REMOVE, true);
		draft.setConfirmation(ITEM_REMOVE, 'items.item');
		const view = resolveSchemaPlanView(input, draft);
		const t = context();
		const failing: ISchemaReleaseRecorder = { recordSchemaRelease: async () => { throw new SchemaReleaseError('project.sqlite write failed'); } };
		assert.strictEqual(await recordSchemaReleaseDecisions(failing, draft, view, [], t.value), undefined);
		assert.deepStrictEqual(t.logs, [['Primitive App Editor Schema Release: project.sqlite write failed', 'error']]);
		assert.deepStrictEqual(t.changes, [false, false]);
		assert.strictEqual(draft.recording, false);
		const again = resolveSchemaPlanView(input, draft);
		assert.deepStrictEqual([again.status, again.recordable, again.decisions], [SchemaPlanStatus.Plan, true, view.decisions], 'the Plan and the Decisions are kept');
	});

	test('a Record runs once at a time; while it runs the Decision Controls and Record are disabled; an unrecordable view records nothing', async () => {
		const input = decidableInput();
		const draft = new SchemaReleaseDecisionDraft();
		resolveSchemaPlanView(input, draft);
		draft.setAccept(NOTE_NOT_NULL, true);
		draft.setDrop(ITEM_REMOVE, true);
		draft.setConfirmation(ITEM_REMOVE, 'items.item');
		const view = resolveSchemaPlanView(input, draft);
		const pending = deferred<ISchemaReleaseRecordResult>();
		let calls = 0;
		const slow: ISchemaReleaseRecorder = { recordSchemaRelease: () => { calls++; return pending.promise; } };
		const t = context();
		const first = recordSchemaReleaseDecisions(slow, draft, view, [], t.value);
		assert.strictEqual(await recordSchemaReleaseDecisions(slow, draft, view, [], t.value), undefined);
		assert.strictEqual(calls, 1);
		const running = resolveSchemaPlanView(input, draft);
		assert.deepStrictEqual([running.recording, running.recordable], [true, false]);
		const nodes = schemaPlanSurfaceNodes(running);
		assert.strictEqual(find(nodes, 'build.export.schema-record')[0].attrs?.disabled, true);
		assert.strictEqual(find(nodes, 'build.export.schema-accept')[0].attrs?.disabled, true);
		pending.resolve(await recorder(input).recordSchemaRelease({ mode: SchemaReleaseRecordMode.Decided, decisions: view.decisions }));
		assert.strictEqual((await first)?.status, 'recorded');
		// Nothing to record without the Decisions.
		assert.strictEqual(await recordSchemaReleaseDecisions(slow, new SchemaReleaseDecisionDraft(), resolveSchemaPlanView(input, new SchemaReleaseDecisionDraft()), [], t.value), undefined);
		assert.strictEqual(calls, 1);
	});

	test('Project switch during Record: the new Project\'s Surface is unchanged (no log, no re-render, its draft untouched)', async () => {
		for (const outcome of ['success', 'failure'] as const) {
			const input = decidableInput();
			const draft = new SchemaReleaseDecisionDraft();
			resolveSchemaPlanView(input, draft);
			draft.setAccept(NOTE_NOT_NULL, true);
			draft.setDrop(ITEM_REMOVE, true);
			draft.setConfirmation(ITEM_REMOVE, 'items.item');
			const view = resolveSchemaPlanView(input, draft);
			const pending = deferred<ISchemaReleaseRecordResult>();
			const t = context();
			const recording = recordSchemaReleaseDecisions({ recordSchemaRelease: () => pending.promise }, draft, view, [], t.value);
			assert.deepStrictEqual(t.changes, [false]);
			// Project switch: the Service resets the draft; the new Project shows its own Plan and the user decides there.
			t.open.value = false;
			draft.reset();
			resolveSchemaPlanView(input, draft);
			draft.setAccept(NOTE_NOT_NULL, true);
			const before = resolveSchemaPlanView(input, draft);
			if (outcome === 'success') {
				pending.resolve(await recorder(input).recordSchemaRelease({ mode: SchemaReleaseRecordMode.Decided, decisions: view.decisions }));
			} else {
				pending.reject(new SchemaReleaseError('write failed'));
			}
			await recording;
			assert.deepStrictEqual(t.logs, [], `${outcome}: nothing is logged to the new Project's Build Log`);
			assert.deepStrictEqual(t.changes, [false], `${outcome}: the new Project's Surface is not re-rendered`);
			assert.deepStrictEqual(resolveSchemaPlanView(input, draft), before, `${outcome}: the new Project's Plan / Decisions are unchanged`);
			assert.strictEqual(draft.recording, false);
		}
	});

	test('Update Deploy: the procedure uses the adopted Compose YAML name; the Editor only shows it', () => {
		assert.strictEqual(adoptedComposeFile([{ path: 'compose-002.yml', requested: 'compose.yml' }, { path: '.env.example', requested: '.env.example' }], []), 'compose-002.yml');
		assert.strictEqual(adoptedComposeFile([], []), 'compose.yml');
		assert.strictEqual(adoptedComposeFile([], ['compose.yml', 'compose-001.yaml']), 'compose-002.yml', '.yml and .yaml collide');
		const taken = ['compose.yml', ...Array.from({ length: 999 }, (_, index) => `compose-${String(index + 1).padStart(3, '0')}.yml`)];
		assert.strictEqual(adoptedComposeFile([], taken), undefined);
		const steps = updateDeployProcedure('compose-001.yml');
		assert.deepStrictEqual(steps.slice(2), [
			'docker compose -f compose-001.yml build',
			'docker compose -f compose-001.yml stop api ui',
			'docker compose -f compose-001.yml run --rm api migrate --plan',
			'docker compose -f compose-001.yml run --rm api migrate --apply',
			'docker compose -f compose-001.yml up -d',
		]);
		assert.ok(steps[1].includes('pg_dump'));
		const nodes = updateDeploySurfaceNodes('compose-001.yml');
		const procedure = find(nodes, 'build.export.update-deploy');
		assert.strictEqual(procedure.length, 1);
		assert.strictEqual(procedure[0].attrs?.['data-pae-item'], 'compose-001.yml');
		const all = (list: readonly IBuildSurfaceNode[]): IBuildSurfaceNode[] => list.flatMap(node => [node, ...all(node.children ?? [])]);
		assert.ok(all(nodes).every(node => node.action === undefined), 'no Control runs a command');
	});
});
