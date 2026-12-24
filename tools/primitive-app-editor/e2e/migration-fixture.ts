/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Schema Migration E2E fixture (build.schema-migration-runtime, Deploy Configuration.md 7.2 step 12)
 *  Compiled by migration.ts (tsc) and imported; pure: Registry versions -> Schema Release record -> Build -> files.
 *--------------------------------------------------------------------------------------------*/

import { IBuildAuthoringData, POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/buildValidation.js';
import { BUILTIN_DEPLOY_TEMPLATE_ID, createDeployTemplateRegistry, projectDeployScaffold } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/deployProjection.js';
import { createFunctionPrimitiveExecutorCatalog } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/functionPrimitive.js';
import { generatePostgresqlDdl, projectPostgresqlSchema } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/postgresqlProjection.js';
import { LogicalNamespace } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/projectSqlite.js';
import {
	createSchemaSnapshot,
	ISchemaOperationDecision,
	ISchemaRelease,
	ISchemaReleaseRecorder,
	ISchemaReleaseRecordRequest,
	ISchemaReleaseRecordResult,
	planSchemaMigration,
	prepareSchemaRelease,
	recordBuildSchemaRelease,
	SchemaDecision,
	SchemaOperationClass,
	SchemaReleaseRecordMode,
} from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/schemaRelease.js';
import { createTableRegistryEntry, ITableRegistryEntry, TableColumnKind } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/tableRegistry.js';

const NOW = '2026-12-16T00:00:00.000Z';
export const TABLE = '00000000-0000-4000-8000-000000000601';
const NAME = '00000000-0000-4000-8000-000000000611';
const SCORE = '00000000-0000-4000-8000-000000000612';
const NOTE = '00000000-0000-4000-8000-000000000613';
const LEVEL = '00000000-0000-4000-8000-000000000614';
const ARCHIVE_TABLE = '00000000-0000-4000-8000-000000000602';
const ARCHIVE_LABEL = '00000000-0000-4000-8000-000000000621';

/** The Registry versions the E2E records and builds, in order. */
export const enum RegistryVersion {
	/** items.member (name NOT NULL, score searchable, note nullable). */
	V1 = 'v1',
	/** Safe: table member -> player, column score -> points, Column Add level; Conditional (accept): name unique. */
	V2 = 'v2',
	/** Conditional (accept): note NOT NULL (violated while a row has a NULL note). */
	V3 = 'v3',
	/** Destructive: Column Remove note (no Decision). */
	DropNote = 'drop-note',
	/** Rejected: points int -> text. */
	PointsText = 'points-text',
	/** Destructive (drop) from V1: Table Remove member, and Safe: Table Add archive (migration-check.ts). */
	Archive = 'archive',
}

function registry(version: RegistryVersion): ITableRegistryEntry[] {
	if (version === RegistryVersion.Archive) {
		const label = { uuid: ARCHIVE_LABEL, index: 0, name: 'label', kind: TableColumnKind.Text, not_null: false, writable: true, searchable: false };
		return [createTableRegistryEntry({ uuid: ARCHIVE_TABLE, index: 0, schema: LogicalNamespace.Items, name: 'archive', columns: [label], created_at: NOW })];
	}
	const v1 = version === RegistryVersion.V1;
	const columns = [
		{ uuid: NAME, index: 0, name: 'name', kind: TableColumnKind.Text, not_null: true, writable: true, searchable: false, unique: !v1 },
		{ uuid: SCORE, index: 1, name: v1 ? 'score' : 'points', kind: version === RegistryVersion.PointsText ? TableColumnKind.Text : TableColumnKind.Int, not_null: false, writable: true, searchable: true },
		...(version === RegistryVersion.DropNote ? [] : [{ uuid: NOTE, index: 2, name: 'note', kind: TableColumnKind.Text, not_null: version === RegistryVersion.V3, writable: true, searchable: false }]),
		...(v1 ? [] : [{ uuid: LEVEL, index: 3, name: 'level', kind: TableColumnKind.Int, not_null: false, writable: true, searchable: false }]),
	];
	return [createTableRegistryEntry({ uuid: TABLE, index: 0, schema: LogicalNamespace.Items, name: v1 ? 'member' : 'player', columns, created_at: NOW })];
}

function authoring(version: RegistryVersion, releases: readonly ISchemaRelease[], workingDirectoryPaths: readonly string[]): IBuildAuthoringData {
	return {
		tables: registry(version), enums: [], relations: [], functions: [], bindings: [], dependencies: [], renderers: [], rendererBindings: [], assets: [], rawData: [],
		workingDirectoryPaths, executorCatalog: createFunctionPrimitiveExecutorCatalog(), schemaReleases: releases, latestSchemaRelease: releases.at(-1),
	};
}

const configuration = (functions: readonly string[] = []) => ({
	build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT,
	runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
	seed_data: { include: false, raw_data: { tables: [], exclude_rows: [] } },
	include: { assets: [], functions, scripts: [], config: [] },
	output_path: 'build/out',
	deploy: { template_id: BUILTIN_DEPLOY_TEMPLATE_ID, host: 'linux' },
});

/**
 * A Project's Registry and append-only `schema_release` (the Registry Service's record: {@link prepareSchemaRelease} on the latest
 * release, appended only when recorded), and the Build command (record before Build, then Build Validation + Output + Scaffold).
 */
export class MigrationProject implements ISchemaReleaseRecorder {
	readonly releases: ISchemaRelease[] = [];
	version = RegistryVersion.V1;
	readonly log: string[] = [];
	/** Hand-written Application code of the Working Directory (path -> content), selected by `include.functions`. */
	applicationCode: Record<string, string> = {};

	async recordSchemaRelease(request: ISchemaReleaseRecordRequest): Promise<ISchemaReleaseRecordResult> {
		const tables = registry(this.version);
		const result = prepareSchemaRelease(this.releases.at(-1), createSchemaSnapshot(tables, []), request, {
			uuid: `00000000-0000-4000-8000-0000000007${String(this.releases.length + 1).padStart(2, '0')}`,
			createdAt: NOW,
		});
		if (result.status === 'recorded') {
			this.releases.push(result.release);
		}
		return result;
	}

	/** The Decisions the Build / Export Configuration Surface would record: `accept` for every Conditional operation of the Plan. */
	acceptConditionals(): Record<string, ISchemaOperationDecision> {
		const plan = planSchemaMigration(this.releases.at(-1)!, createSchemaSnapshot(registry(this.version), []));
		return Object.fromEntries(plan.operations.filter(operation => operation.classification === SchemaOperationClass.Conditional).map(operation => [operation.id, { decision: SchemaDecision.Accept }]));
	}

	/** The Decision `drop` (with the target name) for every Destructive operation of the Plan. */
	dropDestructives(): Record<string, ISchemaOperationDecision> {
		const plan = planSchemaMigration(this.releases.at(-1)!, createSchemaSnapshot(registry(this.version), []));
		return Object.fromEntries(plan.operations.filter(operation => operation.classification === SchemaOperationClass.Destructive).map(operation => [operation.id, { decision: SchemaDecision.Drop, confirm: operation.target }]));
	}

	/** The Build command: record (Build mode) then write. Throws (nothing written) when the record or the Build Validation refuses. */
	async build(existingFiles: readonly string[] = []): Promise<{ files: Record<string, string>; compose: string }> {
		const sources = Object.keys(this.applicationCode).sort();
		await recordBuildSchemaRelease(this, configuration(sources), (text, severity) => this.log.push(`${severity}: ${text}`));
		const { result, scaffold } = projectDeployScaffold(authoring(this.version, this.releases, sources), configuration(sources), createDeployTemplateRegistry(), existingFiles);
		const files: Record<string, string> = {};
		for (const file of [...result.webProgram.files, ...result.postgresql.files, ...scaffold.files]) {
			files[file.path] = file.content;
		}
		for (const file of result.webProgram.application) {
			files[file.path] = this.applicationCode[file.source];
		}
		return { files, compose: scaffold.files.find(file => file.requested === 'compose.yml')!.path };
	}

	/** Build Validation of the current Registry without the Build command's record (Schema Release Validate). */
	validate(): void {
		projectDeployScaffold(authoring(this.version, this.releases, []), configuration(), createDeployTemplateRegistry(), []);
	}
}

export function decided(decisions: Record<string, ISchemaOperationDecision>): ISchemaReleaseRecordRequest {
	return { mode: SchemaReleaseRecordMode.Decided, decisions };
}

/** `001_init_postgresql.sql` as Built before Schema Migration existed: the DDL only (no Schema History). */
export function preFeatureInit(): string {
	return generatePostgresqlDdl(projectPostgresqlSchema(registry(RegistryVersion.V1)));
}
