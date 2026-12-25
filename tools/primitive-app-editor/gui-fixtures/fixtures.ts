/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - GUI Verification Fixture Generator (tooling.gui-fixtures)
 *  Specification SSOT: docs/primitive-app-editor/GUI Debug Tool.md (17. Verification Fixture)
 *
 *  Every Working Directory fixture is built only through the existing App Editor Services:
 *  openProjectDirectory (Create -> Editor DDL Scan -> Schema Version Resolve -> Migration Apply ->
 *  Registry Load -> Function / Asset Scan), RegistryService (table / enum / relation), RawDataService,
 *  the function_registry / renderer_registry statements of the Function / Renderer Primitive Catalog
 *  modules, FunctionBindingService, FunctionDependencyService and RendererBindingService. A profile's
 *  Editor-wide Template Registry is read through DeployTemplateService + DeployTemplateFileStore.
 *  Profile timezone-tokyo also writes the display time zone Workbench setting to User/settings.json.
 *  seeded-project is the 'Load / Build / Preview' normal case: inspectFixture runs the existing Build
 *  Validation (Build Export Surface model) with the built-in Deploy Template on it.
 *  No hand-written SQL touches project.sqlite. UUIDs and timestamps are fixed: the same input yields
 *  the same fixture. The output directory must not exist yet (no overwrite).
 *--------------------------------------------------------------------------------------------*/

import { lstatSync, mkdirSync, readFileSync, rmSync } from 'fs';
import { isAbsolute, join, relative, resolve } from 'path';
import { VSBuffer } from '../../../src/vs/base/common/buffer.js';
import { joinPath } from '../../../src/vs/base/common/resources.js';
import { URI } from '../../../src/vs/base/common/uri.js';
import { FileOperationResult, toFileOperationResult } from '../../../src/vs/platform/files/common/files.js';
import { FileService } from '../../../src/vs/platform/files/common/fileService.js';
import { DiskFileSystemProvider } from '../../../src/vs/platform/files/node/diskFileSystemProvider.js';
import { NullLogService } from '../../../src/vs/platform/log/common/log.js';
import { APPLICATION_DEPENDENCIES_FILE, parseApplicationDependencyDeclaration, WEB_PROGRAM_GENERATED_DEPENDENCIES } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/applicationDependencies.js';
import { readBuildAssetFiles } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/assetManifest.js';
import { createAssetScanStep, IAsset, readAssetRegistry } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/assetRegistry.js';
import { BuildExportConfigurationModel } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/buildExportConfiguration.js';
import { IBuildAuthoringData, IBuildRawDataTable } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/buildValidation.js';
import { BUILTIN_DEPLOY_TEMPLATE_DOCUMENT, BUILTIN_DEPLOY_TEMPLATE_ID, createDeployTemplate, parseDeployTemplate, serializeDeployTemplate } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/deployProjection.js';
import { DeployTemplateFileStore } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/deployTemplateFileStore.js';
import { DeployTemplateService, InMemoryDeployTemplateStore, templateBody } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/deployTemplateService.js';
import { BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE, serializeGitHubActionsTemplate } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/githubActionsTemplate.js';
import { createGitHubActionsTemplateFileStore, GitHubActionsTemplateService, IGitHubActionsTemplateStore } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/githubActionsTemplateService.js';
import { EditorDdlMigrator } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/editorDdl.js';
import { editorDdlResources } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/editorDdlResources.js';
import { FunctionBindingService, IFunctionBindingEntryInput, readFunctionBindings } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/functionBinding.js';
import { FunctionDependencyService, loadFunctionExecutionPlan, readFunctionDependencies } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/functionDependency.js';
import { createFunctionPrimitiveExecutorCatalog, linearDefinition, setDefinition, toFunctionRegistryEntryInput } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/functionPrimitive.js';
import { createFunctionScanStep, FUNCTION_DECLARATION_SUFFIX, IFunctionScanResult, isFunctionDeclarationDiagnostic, parseFunctionDeclaration, validateFunctionDeclarations } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/functionProgramScan.js';
import { createFunctionRegistryEntry, getFunctionRegistryInsert } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/functionRegistry.js';
import { IProjectOpenResult, openProjectDirectory, ProjectOpenStatus } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/projectDirectory.js';
import { IRegistrySnapshot, loadRegistrySnapshot } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/projectOpenSession.js';
import { LogicalNamespace, ProjectSqliteStorage } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/projectSqlite.js';
import { RawDataService } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/rawData.js';
import { readRegistryJsonImportFile, REGISTRY_JSON_IMPORT_FORMAT, REGISTRY_JSON_IMPORT_VERSION, registryJsonImportCounts } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/registryJsonImport.js';
import { RegistryService } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/registryService.js';
import { RelationType } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/relationRegistry.js';
import { loadRuntimeExecutionPlan } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/runtimeExecutionPlan.js';
import { RuntimeLoop } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/runtimeLoop.js';
import { createPrimitiveRendererExecutorCatalog, gaugeRendererDefinition, toRendererRegistryEntryInput } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/rendererPrimitive.js';
import { createRendererRegistryEntry, getRendererRegistryInsert, RendererBindingService } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/rendererRegistry.js';
import { ITableRegistryColumnInput, TableColumnKind } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/tableRegistry.js';
import { normalizeTimeZone, TIMESTAMP_TIME_ZONE_SETTING } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/timestampTimeZone.js';
import { ProjectSqliteDatabaseFactory } from '../../../src/vs/workbench/contrib/primitiveAppEditor/node/projectSqliteDatabase.js';

// #region Fixed identity

export const FIXTURE_GENERATOR = 'tooling.gui-fixtures';
export const FIXTURE_MANIFEST_FILE = 'fixture.manifest.json';
export const FIXTURE_MANIFEST_VERSION = 1;

/** The fixed timestamp of every generated `created_at` / `applied_at`. */
export const FIXTURE_TIMESTAMP = '2026-11-01T00:00:00.000Z';
/**
 * `execution.contexts` of the seeded-project Function Bindings (App Editer.md §19 Execution Context). `backend` (the
 * C# API of the PostgreSQL Web Application Output) is where the existing generated `/api/functions/{binding}` runs them;
 * B1 / B2 / B3 share it, so the function_output dependency B1 -> B2 satisfies the cross-context inclusion rule.
 */
export const SEEDED_BINDING_CONTEXTS: readonly string[] = Object.freeze(['backend']);
const now = () => new Date(FIXTURE_TIMESTAMP);

/** Every UUID is fixed; a Service that would generate one is a generator defect. */
const noGeneratedUuid = (): string => {
	throw new Error('gui-fixtures: every UUID is fixed, a Service tried to generate one');
};

/** Fixed UUID `00000000-0000-4000-8000-<n as 12 hex digits>`. */
function fixed(n: number): string {
	return `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
}

export const enum FixtureName {
	EmptyProject = 'empty-project',
	ProjectOpen = 'project-open',
	RegistryDuplicateName = 'registry-duplicate-name',
	SeededProject = 'seeded-project',
	SeededProjectPendingDependency = 'seeded-project-pending-dependency',
	SeededProjectB = 'seeded-project-b',
	DeclaredFunctionProject = 'declared-function-project',
	UuidRelationProject = 'uuid-relation-project',
	DependencyDeclarationProject = 'dependency-declaration-project',
	RegistryImportProject = 'registry-import-project',
	RuntimeReadonlyColumnProject = 'runtime-readonly-column-project',
	NullTargetOverwriteProject = 'null-target-overwrite-project',
	NullTargetOverlayProject = 'null-target-overlay-project',
	RequiredBoolProject = 'required-bool-project',
}

export const fixtureNames: readonly FixtureName[] = Object.freeze([
	FixtureName.EmptyProject,
	FixtureName.ProjectOpen,
	FixtureName.RegistryDuplicateName,
	FixtureName.SeededProject,
	FixtureName.SeededProjectPendingDependency,
	FixtureName.SeededProjectB,
	FixtureName.DeclaredFunctionProject,
	FixtureName.UuidRelationProject,
	FixtureName.DependencyDeclarationProject,
	FixtureName.RegistryImportProject,
	FixtureName.RuntimeReadonlyColumnProject,
	FixtureName.NullTargetOverwriteProject,
	FixtureName.NullTargetOverlayProject,
	FixtureName.RequiredBoolProject,
]);

export const enum ProfileName {
	Clean = 'clean',
	InvalidTemplate = 'invalid-template',
	TimezoneTokyo = 'timezone-tokyo',
	InvalidGitHubActionsTemplate = 'invalid-github-actions-template',
}

export const profileNames: readonly ProfileName[] = Object.freeze([ProfileName.Clean, ProfileName.InvalidTemplate, ProfileName.TimezoneTokyo, ProfileName.InvalidGitHubActionsTemplate]);

/** The Workbench user settings file of a user-data-dir (default profile). */
export const USER_SETTINGS_PATH = ['User', 'settings.json'] as const;

/** The display time zone of profile `timezone-tokyo` (Editor UI.md §6 Date / Timestamp Input). */
export const TIMEZONE_TOKYO = 'Asia/Tokyo';

/** Where the Workbench keeps the Editor-wide Template Registry inside a user-data-dir (default profile globalStorageHome). */
export const DEPLOY_TEMPLATE_STORE_PATH = ['User', 'globalStorage', 'primitive-app-editor', 'deploy-templates'] as const;

/** The id / storage name of the schema-violating user Template of profile `invalid-template`. */
export const INVALID_TEMPLATE_ID = 'fixture-invalid-template';

/** Where the Workbench keeps the Editor-wide GitHub Actions Template Registry inside a user-data-dir (GitHub Actions Template.md §4). */
export const GITHUB_ACTIONS_TEMPLATE_STORE_PATH = ['User', 'globalStorage', 'primitive-app-editor', 'github-actions-templates'] as const;

/** The id / storage name of the schema-violating user Template of profile `invalid-github-actions-template`. */
export const INVALID_GITHUB_ACTIONS_TEMPLATE_ID = 'fixture-invalid-github-actions-template';

// #endregion

// #region Manifest

export interface IFixtureTableManifest {
	readonly uuid: string;
	readonly name: string;
	readonly label?: string;
	readonly columns: Readonly<Record<string, string>>;
	/** Row identities in insertion order. */
	readonly rows: readonly string[];
}

export interface IFixtureManifest {
	readonly generator: typeof FIXTURE_GENERATOR;
	readonly version: number;
	readonly fixture: FixtureName;
	/** The Checkpoint this Working Directory belongs to (Fixture Plan output; GUI Debug Tool.md §17 Per-Checkpoint Workspace). */
	readonly checkpoint?: string;
	readonly timestamp: string;
	readonly profile?: {
		readonly name: ProfileName;
		readonly deploy_template_store: string;
		readonly templates: Readonly<Record<string, string>>;
		/** The GitHub Actions Template store and its documents (profile `invalid-github-actions-template` only). */
		readonly github_actions_template_store?: string;
		readonly github_actions_templates?: Readonly<Record<string, string>>;
		/** Workbench user settings written to `User/settings.json` (only profiles that set any, e.g. `timezone-tokyo`). */
		readonly settings?: Readonly<Record<string, unknown>>;
	};
	readonly tables: Readonly<Record<string, IFixtureTableManifest>>;
	readonly enums: Readonly<Record<string, { readonly uuid: string; readonly values: readonly string[] }>>;
	readonly relations: Readonly<Record<string, string>>;
	readonly functions: Readonly<Record<string, string>>;
	readonly function_bindings: Readonly<Record<string, string>>;
	/**
	 * `execution.contexts` of every Function Binding the fixture creates, keyed like `function_bindings` (App Editer.md
	 * §19 Execution Context; GUI Debug Tool.md §17: Build-target bindings declare their contexts explicitly).
	 */
	readonly function_binding_contexts: Readonly<Record<string, readonly string[]>>;
	readonly function_dependencies: Readonly<Record<string, string>>;
	readonly renderers: Readonly<Record<string, string>>;
	readonly renderer_bindings: Readonly<Record<string, string>>;
	/** Working Directory files written by the generator (relative, `/` separated). */
	readonly files: readonly string[];
}

class ManifestBuilder {
	readonly tables: Record<string, IFixtureTableManifest> = {};
	readonly enums: Record<string, { readonly uuid: string; readonly values: readonly string[] }> = {};
	readonly relations: Record<string, string> = {};
	readonly functions: Record<string, string> = {};
	readonly functionBindings: Record<string, string> = {};
	readonly functionBindingContexts: Record<string, readonly string[]> = {};
	readonly functionDependencies: Record<string, string> = {};
	readonly renderers: Record<string, string> = {};
	readonly rendererBindings: Record<string, string> = {};
	readonly files: string[] = [];

	build(fixture: FixtureName, profile: IFixtureManifest['profile'], checkpoint: string | undefined): IFixtureManifest {
		return {
			generator: FIXTURE_GENERATOR,
			version: FIXTURE_MANIFEST_VERSION,
			fixture,
			...(checkpoint !== undefined ? { checkpoint } : {}),
			timestamp: FIXTURE_TIMESTAMP,
			...(profile ? { profile } : {}),
			tables: this.tables,
			enums: this.enums,
			relations: this.relations,
			functions: this.functions,
			function_bindings: this.functionBindings,
			function_binding_contexts: this.functionBindingContexts,
			function_dependencies: this.functionDependencies,
			renderers: this.renderers,
			renderer_bindings: this.rendererBindings,
			files: this.files,
		};
	}
}

// #endregion

// #region Project open (existing lifecycle)

export interface IFixtureProject {
	readonly storage: ProjectSqliteStorage;
	readonly result: IProjectOpenResult;
	readonly registry: IRegistrySnapshot | undefined;
	readonly functionScan: IFunctionScanResult | undefined;
	readonly assets: readonly IAsset[] | undefined;
}

const executorCatalog = createFunctionPrimitiveExecutorCatalog();
const rendererCatalog = createPrimitiveRendererExecutorCatalog();

function createFileService(): FileService {
	const logService = new NullLogService();
	const fileService = new FileService(logService);
	fileService.registerProvider('file', new DiskFileSystemProvider(logService));
	return fileService;
}

/**
 * `Open` of App Editer.md §3 through `openProjectDirectory` with the same steps as the Workbench
 * ProjectOpenSession; only the Editor DDL migration timestamp is fixed. Rejects unless Editor Ready.
 */
async function openFixtureProject(fileService: FileService, root: URI, registerDeclarations = false): Promise<IFixtureProject> {
	const storage = new ProjectSqliteStorage(new ProjectSqliteDatabaseFactory());
	const migrator = new EditorDdlMigrator(storage, editorDdlResources, now);
	let registry: IRegistrySnapshot | undefined;
	let functionScan: IFunctionScanResult | undefined;
	let assets: readonly IAsset[] | undefined;
	try {
		const result = await openProjectDirectory(fileService, root, {
			createStorage: context => storage.createStorage(context),
			openStorage: context => storage.openStorage(context),
			editorDdlScan: context => migrator.editorDdlScan(context),
			schemaVersionResolve: context => migrator.schemaVersionResolve(context),
			migrationApply: context => migrator.migrationApply(context),
			registryLoad: async () => { registry = await loadRegistrySnapshot(storage, executorCatalog); },
			functionScan: createFunctionScanStep(
				fileService, executorCatalog,
				// Registered Declarations are read back after registration (as the Workbench Registry Load sees them).
				async () => registerDeclarations ? (await loadRegistrySnapshot(storage, executorCatalog)).functions : registry!.functions,
				scanned => { functionScan = scanned; },
				// The generator itself never registers a Function; only an inspection that asks for the Workbench
				// Function Scan registration (ProjectOpenSession) passes the Registry Service registrar.
				registerDeclarations ? () => declarations => new RegistryService(storage.database).registerFunctionDeclarations(declarations, executorCatalog) : undefined,
			),
			assetScan: createAssetScanStep(fileService, async () => [], found => { assets = found; }),
		});
		if (result.status !== ProjectOpenStatus.Ready) {
			throw new Error(`gui-fixtures: project open is ${result.status}`);
		}
		if (registerDeclarations) {
			registry = await loadRegistrySnapshot(storage, executorCatalog); // includes the registered Declarations
		}
		return { storage, result, registry, functionScan, assets };
	} catch (error) {
		await storage.close();
		throw error;
	}
}

// #endregion

// #region Fixture content

function column(uuid: string, index: number, name: string, label: string, kind: TableColumnKind, extra: Partial<ITableRegistryColumnInput> = {}): ITableRegistryColumnInput {
	return { uuid, index, name, label, kind, not_null: false, writable: true, searchable: true, ...extra };
}

/** seeded-project identities (GUI Map inputs are transcribed from the manifest, not from here). */
const S = Object.freeze({
	team: fixed(0x100), teamName: fixed(0x101), teamId: fixed(0x102),
	teamRows: [fixed(0x110), fixed(0x111)],
	teamKeys: [fixed(0x120), fixed(0x121)],
	player: fixed(0x200),
	playerName: fixed(0x201), playerLevel: fixed(0x202), playerFatigue: fixed(0x203), playerActive: fixed(0x204),
	playerBirthday: fixed(0x205), playerJoinedAt: fixed(0x206), playerProfile: fixed(0x207), playerJob: fixed(0x208),
	playerTeam: fixed(0x209), playerSerial: fixed(0x20a),
	playerRows: [fixed(0x210), fixed(0x211), fixed(0x212)],
	job: fixed(0x300),
	playerTeamRelation: fixed(0x400),
	linear: fixed(0x500),
	b1: fixed(0x600), b2: fixed(0x601), b3: fixed(0x602),
	d1: fixed(0x700),
	gauge: fixed(0x800), gaugeBinding: fixed(0x801),
});

/** Working Directory path of the Program of executor Linear (Function Primitive Catalog `linearDefinition`). */
export const LINEAR_PROGRAM_PATH = 'functions/linear.ts';

const LINEAR_PROGRAM = [
	'// Fixture program (tooling.gui-fixtures): the Program of executor Linear (Function Primitive Catalog).',
	`// ${linearDefinition.signature}, ${linearDefinition.formula}`,
	'export function evaluate(a: number, x: number, b: number, subtractB = false): number {',
	'\treturn subtractB ? a * x - b : a * x + b;',
	'}',
	'',
].join('\n');

/** A 1x1 PNG (goblin placeholder) so the Asset Scan discovers a real image file. */
const GOBLIN_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

interface IFixtureWriter {
	readonly fileService: FileService;
	readonly root: URI;
	readonly storage: ProjectSqliteStorage;
	readonly manifest: ManifestBuilder;
}

async function writeFile(writer: IFixtureWriter, path: string, content: VSBuffer): Promise<void> {
	await writer.fileService.writeFile(joinPath(writer.root, ...path.split('/')), content);
	writer.manifest.files.push(path);
}

async function seedProject(writer: IFixtureWriter, withPendingDependency: boolean): Promise<void> {
	const { storage, manifest } = writer;
	const database = storage.database;
	const registry = new RegistryService(database, { generateUuid: noGeneratedUuid, now });
	const rawData = new RawDataService(database, { generateUuid: noGeneratedUuid });

	// enum job (warrior / mage)
	await registry.createEnum({ uuid: S.job, index: 0, name: 'job', label: 'Job', values: [{ value: 'warrior', label: 'Warrior' }, { value: 'mage', label: 'Mage' }], created_at: FIXTURE_TIMESTAMP });
	manifest.enums.job = { uuid: S.job, values: ['warrior', 'mage'] };

	// team (text); `id` is the uuid join column of the player -> team relation.
	await registry.create({
		uuid: S.team, index: 1, schema: LogicalNamespace.Items, name: 'team', label: 'Team', created_at: FIXTURE_TIMESTAMP,
		columns: [column(S.teamName, 0, 'name', 'Name', TableColumnKind.Text, { not_null: true }), column(S.teamId, 1, 'id', 'Team ID', TableColumnKind.Uuid)],
	});
	// player (text / int / double / bool / date / timestamp / json / enum / uuid->team, one column writable=false)
	await registry.create({
		uuid: S.player, index: 0, schema: LogicalNamespace.Items, name: 'player', label: 'Player', created_at: FIXTURE_TIMESTAMP,
		columns: [
			column(S.playerName, 0, 'name', 'Name', TableColumnKind.Text, { not_null: true }),
			column(S.playerLevel, 1, 'level', 'Level', TableColumnKind.Int),
			column(S.playerFatigue, 2, 'fatigue', 'Fatigue', TableColumnKind.Double),
			column(S.playerActive, 3, 'active', 'Active', TableColumnKind.Bool),
			column(S.playerBirthday, 4, 'birthday', 'Birthday', TableColumnKind.Date),
			column(S.playerJoinedAt, 5, 'joined_at', 'Joined At', TableColumnKind.Timestamp),
			column(S.playerProfile, 6, 'profile', 'Profile', TableColumnKind.Json),
			column(S.playerJob, 7, 'job', 'Job', TableColumnKind.Enum, { enum: S.job }),
			column(S.playerTeam, 8, 'team', 'Team', TableColumnKind.Uuid),
			column(S.playerSerial, 9, 'serial', 'Serial', TableColumnKind.Text, { writable: false }),
		],
	});
	// relation player -> team
	await registry.createRelation({
		uuid: S.playerTeamRelation, index: 0, main_table: S.player, created_at: FIXTURE_TIMESTAMP,
		relations: [{ join_table: S.team, main_column: { column_uuid: S.playerTeam }, join_column: { column_uuid: S.teamId }, relation_type: RelationType.Left }],
	});
	manifest.relations['player->team'] = S.playerTeamRelation;

	// raw data: team 2 rows, player 3 rows
	const teams = [{ name: 'Red' }, { name: 'Blue' }];
	for (const [i, team] of teams.entries()) {
		await rawData.insert(S.team, { uuid: S.teamRows[i], [S.teamName]: team.name, [S.teamId]: S.teamKeys[i] });
	}
	const players = [
		{ name: 'Alice', level: 1, fatigue: 0.5, active: true, birthday: '2000-01-01', job: 'warrior', team: 0 },
		{ name: 'Bob', level: 2, fatigue: 1.5, active: false, birthday: '2001-02-02', job: 'mage', team: 1 },
		{ name: 'Carol', level: 3, fatigue: 2.5, active: true, birthday: '2002-03-03', job: 'warrior', team: 0 },
	];
	for (const [i, player] of players.entries()) {
		await rawData.insert(S.player, {
			uuid: S.playerRows[i],
			[S.playerName]: player.name,
			[S.playerLevel]: player.level,
			[S.playerFatigue]: player.fatigue,
			[S.playerActive]: player.active,
			[S.playerBirthday]: player.birthday,
			[S.playerJoinedAt]: FIXTURE_TIMESTAMP,
			[S.playerProfile]: { rank: i + 1, tags: ['fixture'] },
			[S.playerJob]: player.job,
			[S.playerTeam]: S.teamKeys[player.team],
			[S.playerSerial]: `P-${String(i + 1).padStart(3, '0')}`,
		});
	}
	manifest.tables.team = { uuid: S.team, name: 'team', columns: { name: S.teamName, id: S.teamId }, rows: [...S.teamRows] };
	manifest.tables.player = {
		uuid: S.player, name: 'player',
		columns: {
			name: S.playerName, level: S.playerLevel, fatigue: S.playerFatigue, active: S.playerActive, birthday: S.playerBirthday,
			joined_at: S.playerJoinedAt, profile: S.playerProfile, job: S.playerJob, team: S.playerTeam, serial: S.playerSerial,
		},
		rows: [...S.playerRows],
	};

	// function: Linear (Function Primitive Catalog). The statement comes from the function_registry module,
	// which rejects an executor that does not exist in Code.
	const linear = createFunctionRegistryEntry({ uuid: S.linear, ...toFunctionRegistryEntryInput(linearDefinition, 0) }, noGeneratedUuid, now);
	const linearInsert = getFunctionRegistryInsert(linear, executorCatalog);
	await database.transaction(statements => statements.run(linearInsert.sql, linearInsert.params));
	manifest.functions.Linear = S.linear;

	// Every binding declares execution.contexts explicitly (App Editer.md §19 Execution Context): a Build that includes a
	// binding without contexts is rejected ("execution context undefined"). B2 depends on B1 (function_output), so B2's
	// contexts must be included in B1's; all use the same set.
	// bindings: B1 (state -> player.fatigue overwrite), B2 (function_output of B1, dependency saved).
	// B1 stores no constructor value ({}: subtract_b shows its Registry default, GUI Debug Tool.md §17
	// cp.inspector.function-binding-constructor); B2 stores subtract_b explicitly. Both evaluate subtract_b = false.
	const fatigue = (row: number) => ({ table_uuid: S.player, row_uuid: S.playerRows[row], column_uuid: S.playerFatigue });
	const binding = (uuid: string, index: number, inputs: IFunctionBindingEntryInput['inputs'], targetRow: number, constructor: IFunctionBindingEntryInput['constructor']): IFunctionBindingEntryInput => ({
		uuid, index, function: { uuid: S.linear }, constructor, execution: { kind: 'tick', contexts: SEEDED_BINDING_CONTEXTS },
		inputs, parameters: { a: { source: 'constant', value: 1 }, b: { source: 'constant', value: 0.1 } },
		target: { address: fatigue(targetRow), merge: { kind: 'overwrite' } }, created_at: FIXTURE_TIMESTAMP,
	});
	const bindings = new FunctionBindingService(database, executorCatalog, { generateUuid: noGeneratedUuid, now });
	await bindings.insert(binding(S.b1, 0, { x: { source: 'state', address: fatigue(0) } }, 0, {}));
	await bindings.insert(binding(S.b2, 1, { x: { source: 'function_output', function_binding_uuid: S.b1 } }, 1, { subtract_b: false }));
	manifest.functionBindings.B1 = S.b1;
	manifest.functionBindings.B2 = S.b2;
	manifest.functionBindingContexts.B1 = SEEDED_BINDING_CONTEXTS;
	manifest.functionBindingContexts.B2 = SEEDED_BINDING_CONTEXTS;
	await new FunctionDependencyService(database, { generateUuid: noGeneratedUuid, now }).insert({
		uuid: S.d1, source_binding: { uuid: S.b1 }, target_binding: { uuid: S.b2 }, target_input: { name: 'x' }, created_at: FIXTURE_TIMESTAMP,
	});
	manifest.functionDependencies['B1->B2.x'] = S.d1;
	if (withPendingDependency) {
		// B3: function_output of B1 without a saved function_dependency (Load / Build reject).
		await bindings.insert(binding(S.b3, 2, { x: { source: 'function_output', function_binding_uuid: S.b1 } }, 2, { subtract_b: false }));
		manifest.functionBindings.B3 = S.b3;
		manifest.functionBindingContexts.B3 = SEEDED_BINDING_CONTEXTS;
	}

	// renderer: Gauge (Primitive Renderer Catalog) + renderer_binding (value <- player.fatigue)
	if (!rendererCatalog.get(gaugeRendererDefinition.executor)) {
		throw new Error(`gui-fixtures: renderer executor '${gaugeRendererDefinition.executor}' is not in the Primitive Renderer Catalog`);
	}
	const gauge = createRendererRegistryEntry({ uuid: S.gauge, ...toRendererRegistryEntryInput(gaugeRendererDefinition, 0) }, noGeneratedUuid, now);
	const gaugeInsert = getRendererRegistryInsert(gauge);
	await database.transaction(statements => statements.run(gaugeInsert.sql, gaugeInsert.params));
	manifest.renderers.Gauge = S.gauge;
	await new RendererBindingService(database, { generateUuid: noGeneratedUuid, now }).insert({
		uuid: S.gaugeBinding, renderer: { uuid: S.gauge }, bindings: { value: { address: fatigue(0) } }, created_at: FIXTURE_TIMESTAMP,
	});
	manifest.rendererBindings['Gauge.value<-player.fatigue'] = S.gaugeBinding;

	// Working Directory files. Images live in `assets/image/` (Working Directory layout, App Editer.md §3).
	await writeFile(writer, 'assets/image/goblin.png', VSBuffer.wrap(Buffer.from(GOBLIN_PNG, 'base64')));
	// A TypeScript Program of executor Linear (Working Directory content). The Build does not require it: the Core Primitive
	// Linear is resolved from the Primitive Library by Execution Context (App Editer.md §31 Primitive Library Integration).
	await writeFile(writer, LINEAR_PROGRAM_PATH, VSBuffer.fromString(LINEAR_PROGRAM));
	await writeFile(writer, 'functions/player.ts', VSBuffer.fromString('// Fixture program (tooling.gui-fixtures)\nexport function fatigue(x: number): number {\n\treturn x;\n}\n'));
	await writeFile(writer, 'scripts/setup.ts', VSBuffer.fromString('// Fixture script (tooling.gui-fixtures)\nexport function setup(): void { }\n'));
	await writeFile(writer, 'config/app.json', VSBuffer.fromString('{\n\t"name": "seeded-project"\n}\n'));
}

/**
 * Two tables displayed with the same name 'Enemy' (label). The Registry identifier `name` is a
 * physical-name source (lower snake case, unique per physical table), so the two entries differ only
 * there; Machine Identity (UUID) and the displayed name are what the GUI distinguishes.
 */
async function seedDuplicateName(writer: IFixtureWriter): Promise<void> {
	const database = writer.storage.database;
	const registry = new RegistryService(database, { generateUuid: noGeneratedUuid, now });
	const rawData = new RawDataService(database, { generateUuid: noGeneratedUuid });
	const tables = [
		{ key: 'Enemy#1', name: 'enemy', uuid: fixed(0x900), row: fixed(0x910), columns: [column(fixed(0x901), 0, 'hp', 'HP', TableColumnKind.Int)], values: { [fixed(0x901)]: 50 } },
		{
			key: 'Enemy#2', name: 'enemy_2', uuid: fixed(0xa00), row: fixed(0xa10),
			columns: [column(fixed(0xa01), 0, 'name', 'Name', TableColumnKind.Text), column(fixed(0xa02), 1, 'speed', 'Speed', TableColumnKind.Double)],
			values: { [fixed(0xa01)]: 'goblin', [fixed(0xa02)]: 1.2 },
		},
	];
	for (const [index, table] of tables.entries()) {
		await registry.create({ uuid: table.uuid, index, schema: LogicalNamespace.Items, name: table.name, label: 'Enemy', created_at: FIXTURE_TIMESTAMP, columns: table.columns });
		await rawData.insert(table.uuid, { uuid: table.row, ...table.values });
		writer.manifest.tables[table.key] = {
			uuid: table.uuid, name: table.name, label: 'Enemy',
			columns: Object.fromEntries(table.columns.map(c => [c.name, c.uuid!])),
			rows: [table.row],
		};
	}
}

async function seedProjectB(writer: IFixtureWriter): Promise<void> {
	const database = writer.storage.database;
	const registry = new RegistryService(database, { generateUuid: noGeneratedUuid, now });
	const rawData = new RawDataService(database, { generateUuid: noGeneratedUuid });
	const monster = fixed(0xb00), name = fixed(0xb01), hp = fixed(0xb02);
	const rows = [fixed(0xb10), fixed(0xb11), fixed(0xb12), fixed(0xb13)];
	await registry.create({
		uuid: monster, index: 0, schema: LogicalNamespace.Items, name: 'monster', label: 'Monster', created_at: FIXTURE_TIMESTAMP,
		columns: [column(name, 0, 'name', 'Name', TableColumnKind.Text, { not_null: true }), column(hp, 1, 'hp', 'HP', TableColumnKind.Int)],
	});
	for (const [i, monsterName] of ['Slime', 'Bat', 'Orc', 'Dragon'].entries()) {
		await rawData.insert(monster, { uuid: rows[i], [name]: monsterName, [hp]: (i + 1) * 10 });
	}
	writer.manifest.tables.monster = { uuid: monster, name: 'monster', columns: { name, hp }, rows };
}

/** Working Directory path of the Function Definition Declaration of declared-function-project (App Editer.md §30). */
export const LINEAR_DECLARATION_PATH = `functions/linear${FUNCTION_DECLARATION_SUFFIX}`;

/** Working Directory path of the Program of declared-function-project that is not a Declaration. */
export const NOTES_PROGRAM_PATH = 'functions/notes.ts';

/**
 * The Function Definition Declaration of executor Linear: the Function Primitive Catalog `linearDefinition`
 * contract (name / executor / input / constructor / parameters / output) without Machine Identity.
 */
export function linearDeclarationDocument(): string {
	const { name, executor, input, constructor, parameters, output } = toFunctionRegistryEntryInput(linearDefinition, 0);
	return `${JSON.stringify({ name, label: 'Linear', executor, input, constructor, parameters, output }, undefined, '\t')}\n`;
}

/**
 * empty-project + table 'item' (text name, 1 row) + files `functions/linear.function.json` (Declaration of executor
 * Linear) and `functions/notes.ts` (a Program that is not a Declaration). function_registry stays empty: the
 * generator never registers a Function, registration is the Function Scan's (App Editer.md §30).
 */
async function seedDeclaredFunction(writer: IFixtureWriter): Promise<void> {
	const database = writer.storage.database;
	const registry = new RegistryService(database, { generateUuid: noGeneratedUuid, now });
	const rawData = new RawDataService(database, { generateUuid: noGeneratedUuid });
	const item = fixed(0xc00), name = fixed(0xc01), row = fixed(0xc10);
	await registry.create({
		uuid: item, index: 0, schema: LogicalNamespace.Items, name: 'item', label: 'Item', created_at: FIXTURE_TIMESTAMP,
		columns: [column(name, 0, 'name', 'Name', TableColumnKind.Text)],
	});
	await rawData.insert(item, { uuid: row, [name]: 'Potion' });
	writer.manifest.tables.item = { uuid: item, name: 'item', columns: { name }, rows: [row] };

	// The Declaration must pass the existing Declaration Parse + Executor Resolve, so the Function Scan can register it.
	const declaration = linearDeclarationDocument();
	const validation = validateFunctionDeclarations([parseFunctionDeclaration(LINEAR_DECLARATION_PATH, declaration)], executorCatalog);
	if (validation.declarations.length !== 1 || validation.diagnostics.length !== 0) {
		throw new Error(`gui-fixtures: ${LINEAR_DECLARATION_PATH} is not a valid Function Definition Declaration: ${JSON.stringify(validation.diagnostics)}`);
	}
	await writeFile(writer, LINEAR_DECLARATION_PATH, VSBuffer.fromString(declaration));
	const notes = '// Fixture program (tooling.gui-fixtures): a Program that is not a Function Definition Declaration.\nexport const notes: readonly string[] = [];\n';
	if (!isFunctionDeclarationDiagnostic(parseFunctionDeclaration(NOTES_PROGRAM_PATH, notes))) {
		throw new Error(`gui-fixtures: ${NOTES_PROGRAM_PATH} must not parse as a Declaration`);
	}
	await writeFile(writer, NOTES_PROGRAM_PATH, VSBuffer.fromString(notes));
}

/** uuid-relation-project identities. */
const U = Object.freeze({
	account: fixed(0xd00), accountName: fixed(0xd01), accountCode: fixed(0xd02),
	accountRows: [fixed(0xd10), fixed(0xd11)],
	member: fixed(0xd20), memberUser: fixed(0xd21), memberRows: [fixed(0xd30)],
	verification: fixed(0xd40), verificationTarget: fixed(0xd41), verificationRows: [fixed(0xd50)],
	role: fixed(0xd60),
	accountRef: fixed(0xd70),
});

/**
 * Tables 'account' (text name / text code, 2 rows), 'member' (uuid user, 1 row referencing account Row 1),
 * 'verification' (uuid target, 1 row, no Relation, target empty), enum 'role' (admin / normal) and Relation
 * 'account_ref' (label 'Account Ref'): main member.user = the Row Identity of account (App Editer.md §10).
 * The manifest `tables.account.rows` are the Row Identities of the account rows.
 */
async function seedUuidRelation(writer: IFixtureWriter): Promise<void> {
	const { storage, manifest } = writer;
	const database = storage.database;
	const registry = new RegistryService(database, { generateUuid: noGeneratedUuid, now });
	const rawData = new RawDataService(database, { generateUuid: noGeneratedUuid });

	await registry.createEnum({ uuid: U.role, index: 0, name: 'role', label: 'Role', values: [{ value: 'admin', label: 'Admin' }, { value: 'normal', label: 'Normal' }], created_at: FIXTURE_TIMESTAMP });
	manifest.enums.role = { uuid: U.role, values: ['admin', 'normal'] };

	await registry.create({
		uuid: U.account, index: 0, schema: LogicalNamespace.Items, name: 'account', label: 'Account', created_at: FIXTURE_TIMESTAMP,
		columns: [column(U.accountName, 0, 'name', 'Name', TableColumnKind.Text), column(U.accountCode, 1, 'code', 'Code', TableColumnKind.Text)],
	});
	await registry.create({
		uuid: U.member, index: 1, schema: LogicalNamespace.Items, name: 'member', label: 'Member', created_at: FIXTURE_TIMESTAMP,
		columns: [column(U.memberUser, 0, 'user', 'User', TableColumnKind.Uuid)],
	});
	await registry.create({
		uuid: U.verification, index: 2, schema: LogicalNamespace.Items, name: 'verification', label: 'Verification', created_at: FIXTURE_TIMESTAMP,
		columns: [column(U.verificationTarget, 0, 'target', 'Target', TableColumnKind.Uuid)],
	});
	// Relation account_ref: member.user joins the Row Identity of account (not a Registry Column).
	await registry.createRelation({
		uuid: U.accountRef, index: 0, name: 'account_ref', label: 'Account Ref', main_table: U.member, created_at: FIXTURE_TIMESTAMP,
		relations: [{ join_table: U.account, main_column: { column_uuid: U.memberUser }, join_column: { row_identity: true }, relation_type: RelationType.Left }],
	});
	manifest.relations.account_ref = U.accountRef;

	for (const [i, account] of [{ name: 'Alice', code: 'A-001' }, { name: 'Bob', code: 'B-002' }].entries()) {
		await rawData.insert(U.account, { uuid: U.accountRows[i], [U.accountName]: account.name, [U.accountCode]: account.code });
	}
	await rawData.insert(U.member, { uuid: U.memberRows[0], [U.memberUser]: U.accountRows[0] });
	await rawData.insert(U.verification, { uuid: U.verificationRows[0] });

	manifest.tables.account = { uuid: U.account, name: 'account', columns: { name: U.accountName, code: U.accountCode }, rows: [...U.accountRows] };
	manifest.tables.member = { uuid: U.member, name: 'member', columns: { user: U.memberUser }, rows: [...U.memberRows] };
	manifest.tables.verification = { uuid: U.verification, name: 'verification', columns: { target: U.verificationTarget }, rows: [...U.verificationRows] };
}

/**
 * The Application Dependency Declaration of dependency-declaration-project (App Editer.md §31): one NuGet and one npm
 * `dependencies` entry with exact versions. The package names are fixture-only names that are not assumed to exist in
 * any registry and are not generated dependencies of the Build target. Nothing is resolved or restored.
 */
export const FIXTURE_DECLARED_DEPENDENCIES = Object.freeze({
	nuget: Object.freeze({ 'PrimitiveAppEditor.Fixture.Declared': '1.0.0' }),
	npm: Object.freeze({ dependencies: Object.freeze({ 'primitive-app-editor-fixture-declared': '1.0.0' }) }),
});

export function applicationDependencyDeclarationDocument(): string {
	return `${JSON.stringify(FIXTURE_DECLARED_DEPENDENCIES, undefined, '\t')}\n`;
}

/**
 * empty-project + table 'item' (text name, 1 row) + file `config/application.dependencies.json`. The declaration is
 * checked at generation by the Build declaration validator against the generated dependency set of the Build target
 * (`PostgreSQL Web Application Output`), so the fixture is a valid declaration that the Build integrates.
 */
async function seedDependencyDeclaration(writer: IFixtureWriter): Promise<void> {
	const database = writer.storage.database;
	const registry = new RegistryService(database, { generateUuid: noGeneratedUuid, now });
	const rawData = new RawDataService(database, { generateUuid: noGeneratedUuid });
	const item = fixed(0xe00), name = fixed(0xe01), row = fixed(0xe10);
	await registry.create({
		uuid: item, index: 0, schema: LogicalNamespace.Items, name: 'item', label: 'Item', created_at: FIXTURE_TIMESTAMP,
		columns: [column(name, 0, 'name', 'Name', TableColumnKind.Text)],
	});
	await rawData.insert(item, { uuid: row, [name]: 'Potion' });
	writer.manifest.tables.item = { uuid: item, name: 'item', columns: { name }, rows: [row] };

	const declaration = applicationDependencyDeclarationDocument();
	const declared = parseApplicationDependencyDeclaration(declaration, WEB_PROGRAM_GENERATED_DEPENDENCIES); // throws when rejected
	if (declared.nuget.length !== 1 || declared.npm.dependencies.length !== 1 || declared.npm.devDependencies.length !== 0) {
		throw new Error(`gui-fixtures: ${APPLICATION_DEPENDENCIES_FILE} must declare one NuGet and one npm dependency: ${JSON.stringify(declared)}`);
	}
	await writeFile(writer, APPLICATION_DEPENDENCIES_FILE, VSBuffer.fromString(declaration));
}

/** The Registry JSON Import files of registry-import-project (App Editer.md §6 Registry JSON Import), Working Directory relative. */
export const REGISTRY_IMPORT_FILE = 'config/registry-import.json';
export const REGISTRY_IMPORT_INVALID_FILE = 'config/registry-import-invalid.json';

/** Fixed uuids of the entries / columns that config/registry-import.json references (file-internal references are uuids). */
export const REGISTRY_IMPORT_UUIDS = Object.freeze({
	priority: fixed(0xf00),
	task: fixed(0xf10),
	taskTitle: fixed(0xf11),
	taskPriority: fixed(0xf12),
	taskOwner: fixed(0xf13),
	owner: fixed(0xf20),
	ownerName: fixed(0xf21),
	taskOwnerRelation: fixed(0xf30),
});

function importColumn(uuid: string | undefined, name: string, label: string, kind: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		...(uuid !== undefined ? { uuid } : {}),
		name, label, kind, not_null: false, unique: false, writable: true, searchable: false, enum: null, element_kind: null, ...extra,
	};
}

function registryImportDocument(body: Record<string, unknown>): string {
	return `${JSON.stringify({ format: REGISTRY_JSON_IMPORT_FORMAT, version: REGISTRY_JSON_IMPORT_VERSION, ...body }, undefined, '\t')}\n`;
}

/**
 * config/registry-import.json: enum 'priority' (low / high), table 'task' (items; title text / priority enum
 * priority / owner uuid), table 'owner' (items; name text) and relation 'task_owner' (main task.owner = the Row
 * Identity of owner). Every referenced entry / column has a fixed uuid.
 */
export function registryImportDocumentText(): string {
	const U = REGISTRY_IMPORT_UUIDS;
	return registryImportDocument({
		enum_registry: [{ uuid: U.priority, name: 'priority', label: 'Priority', values: [{ value: 'low', label: 'Low' }, { value: 'high', label: 'High' }], group_tags: [] }],
		table_registry: [
			{
				uuid: U.task, schema: LogicalNamespace.Items, name: 'task', label: 'Task', columns: [
					importColumn(U.taskTitle, 'title', 'Title', TableColumnKind.Text),
					importColumn(U.taskPriority, 'priority', 'Priority', TableColumnKind.Enum, { enum: U.priority }),
					importColumn(U.taskOwner, 'owner', 'Owner', TableColumnKind.Uuid),
				],
			},
			{ uuid: U.owner, schema: LogicalNamespace.Items, name: 'owner', label: 'Owner', columns: [importColumn(U.ownerName, 'name', 'Name', TableColumnKind.Text)] },
		],
		relation_registry: [{
			uuid: U.taskOwnerRelation, name: 'task_owner', label: 'Task Owner', main_table: U.task,
			relations: [{ join_table: U.owner, main_column: { column_uuid: U.taskOwner }, join_column: { row_identity: true }, relation_type: RelationType.Inner }],
		}],
	});
}

/**
 * config/registry-import-invalid.json: one valid enum and a table whose second column (table_registry[0].columns[1])
 * is named 'Bad Name'. The file passes the Import format check; the Registry Service column name rule rejects it, so
 * the whole Import rolls back.
 */
export function registryImportInvalidDocumentText(): string {
	return registryImportDocument({
		enum_registry: [{ name: 'severity', label: 'Severity', values: [{ value: 'minor', label: 'Minor' }, { value: 'major', label: 'Major' }], group_tags: [] }],
		table_registry: [{
			schema: LogicalNamespace.Items, name: 'issue', label: 'Issue', columns: [
				importColumn(undefined, 'summary', 'Summary', TableColumnKind.Text),
				importColumn(undefined, 'Bad Name', 'Bad Name', TableColumnKind.Text),
			],
		}],
	});
}

/**
 * empty-project + config/registry-import.json + config/registry-import-invalid.json. Both are checked at generation by
 * the Import format validator (`readRegistryJsonImportFile`); nothing is imported, the Registry stays empty (the
 * Import is the Checkpoint's GUI operation).
 */
async function seedRegistryImport(writer: IFixtureWriter): Promise<void> {
	const valid = registryImportDocumentText();
	const counts = registryJsonImportCounts(readRegistryJsonImportFile(valid)); // throws when rejected
	if (counts.enums !== 1 || counts.tables !== 2 || counts.relations !== 1) {
		throw new Error(`gui-fixtures: ${REGISTRY_IMPORT_FILE} must hold 1 enum / 2 tables / 1 relation: ${JSON.stringify(counts)}`);
	}
	const invalid = registryImportInvalidDocumentText();
	const invalidCounts = registryJsonImportCounts(readRegistryJsonImportFile(invalid)); // the format passes; the Registry rule rejects
	if (invalidCounts.enums !== 1 || invalidCounts.tables !== 1 || invalidCounts.relations !== 0) {
		throw new Error(`gui-fixtures: ${REGISTRY_IMPORT_INVALID_FILE} must hold 1 enum / 1 table: ${JSON.stringify(invalidCounts)}`);
	}
	await writeFile(writer, REGISTRY_IMPORT_FILE, VSBuffer.fromString(valid));
	await writeFile(writer, REGISTRY_IMPORT_INVALID_FILE, VSBuffer.fromString(invalid));
}

/** runtime-readonly-column-project identities. */
const R = Object.freeze({
	ticketStatus: fixed(0x1000),
	ticket: fixed(0x1010), ticketTitle: fixed(0x1011), ticketStatusColumn: fixed(0x1012), ticketOpenedOn: fixed(0x1013),
});

/**
 * empty-project + enum 'ticket_status' (open / closed) + table 'ticket' (items, label 'Ticket'): title text, status
 * enum ticket_status and opened_on date, all not_null; status and opened_on are writable=false (read-only at Runtime,
 * editable in Authoring; App Editer.md §8 Writable). No Raw Data Row: adding it is the Checkpoint's GUI operation.
 */
async function seedRuntimeReadonlyColumn(writer: IFixtureWriter): Promise<void> {
	const registry = new RegistryService(writer.storage.database, { generateUuid: noGeneratedUuid, now });
	await registry.createEnum({ uuid: R.ticketStatus, index: 0, name: 'ticket_status', label: 'Ticket Status', values: [{ value: 'open', label: 'Open' }, { value: 'closed', label: 'Closed' }], created_at: FIXTURE_TIMESTAMP });
	writer.manifest.enums.ticket_status = { uuid: R.ticketStatus, values: ['open', 'closed'] };
	await registry.create({
		uuid: R.ticket, index: 0, schema: LogicalNamespace.Items, name: 'ticket', label: 'Ticket', created_at: FIXTURE_TIMESTAMP,
		columns: [
			column(R.ticketTitle, 0, 'title', 'Title', TableColumnKind.Text, { not_null: true }),
			column(R.ticketStatusColumn, 1, 'status', 'Status', TableColumnKind.Enum, { enum: R.ticketStatus, not_null: true, writable: false }),
			column(R.ticketOpenedOn, 2, 'opened_on', 'Opened On', TableColumnKind.Date, { not_null: true, writable: false }),
		],
	});
	writer.manifest.tables.ticket = { uuid: R.ticket, name: 'ticket', label: 'Ticket', columns: { title: R.ticketTitle, status: R.ticketStatusColumn, opened_on: R.ticketOpenedOn }, rows: [] };
}

/** null-target-overwrite-project / null-target-overlay-project identities (the same table and row in both). */
const N = Object.freeze({
	employee: fixed(0x1100), employeeName: fixed(0x1101), employeeKana: fixed(0x1102), employeeScore: fixed(0x1103), employeeActive: fixed(0x1104),
	employeeRow: fixed(0x1110),
	setKana: fixed(0x1120), setScore: fixed(0x1121), setActive: fixed(0x1122),
	setKanaBinding: fixed(0x1130), setScoreBinding: fixed(0x1131), setActiveBinding: fixed(0x1132),
});

interface INullTargetSet {
	readonly name: string;
	readonly kind: TableColumnKind;
	readonly column: string;
	readonly columnUuid: string;
	readonly functionUuid: string;
	readonly bindingUuid: string;
	readonly value: string | number | boolean;
}

/** The Set Functions (Kind Variable T resolved to `kind`) and the constant each one writes to its null column. */
const NULL_TARGET_SETS: readonly INullTargetSet[] = Object.freeze([
	{ name: 'Set Kana', kind: TableColumnKind.Text, column: 'kana', columnUuid: N.employeeKana, functionUuid: N.setKana, bindingUuid: N.setKanaBinding, value: 'Seed Employee' },
	{ name: 'Set Score', kind: TableColumnKind.Double, column: 'score', columnUuid: N.employeeScore, functionUuid: N.setScore, bindingUuid: N.setScoreBinding, value: 2.5 },
	{ name: 'Set Active', kind: TableColumnKind.Bool, column: 'active', columnUuid: N.employeeActive, functionUuid: N.setActive, bindingUuid: N.setActiveBinding, value: true },
]);

/**
 * empty-project + table 'employee' (items, label 'Employee': name text not_null, kana text, score double, active bool)
 * with one row that sets only `name` (the others are null) + for each of `sets` a Set Function and a tick Function
 * Binding that writes its constant to that row with `merge` (App Editer.md §21 Null Base State). `overwrite` commits the
 * Preview frame; `overlay` is the negative case, its Preview frame is rejected (null is never completed).
 */
async function seedNullTarget(writer: IFixtureWriter, merge: 'overwrite' | 'overlay', sets: readonly INullTargetSet[]): Promise<void> {
	const { storage: { database }, manifest } = writer;
	await new RegistryService(database, { generateUuid: noGeneratedUuid, now }).create({
		uuid: N.employee, index: 0, schema: LogicalNamespace.Items, name: 'employee', label: 'Employee', created_at: FIXTURE_TIMESTAMP,
		columns: [
			column(N.employeeName, 0, 'name', 'Name', TableColumnKind.Text, { not_null: true }),
			column(N.employeeKana, 1, 'kana', 'Kana', TableColumnKind.Text),
			column(N.employeeScore, 2, 'score', 'Score', TableColumnKind.Double),
			column(N.employeeActive, 3, 'active', 'Active', TableColumnKind.Bool),
		],
	});
	await new RawDataService(database, { generateUuid: noGeneratedUuid }).insert(N.employee, { uuid: N.employeeRow, [N.employeeName]: 'Alice' });
	manifest.tables.employee = {
		uuid: N.employee, name: 'employee', label: 'Employee',
		columns: { name: N.employeeName, kana: N.employeeKana, score: N.employeeScore, active: N.employeeActive }, rows: [N.employeeRow],
	};

	const bindings = new FunctionBindingService(database, executorCatalog, { generateUuid: noGeneratedUuid, now });
	for (const [index, set] of sets.entries()) {
		const entry = createFunctionRegistryEntry({
			uuid: set.functionUuid, ...toFunctionRegistryEntryInput(setDefinition, index), name: set.name,
			input: [{ name: 'value', kind: set.kind }], output: { kind: set.kind },
		}, noGeneratedUuid, now);
		const insert = getFunctionRegistryInsert(entry, executorCatalog);
		await database.transaction(statements => statements.run(insert.sql, insert.params));
		manifest.functions[set.name] = set.functionUuid;

		const key = `${set.name}->employee.${set.column}`;
		await bindings.insert({
			uuid: set.bindingUuid, index, function: { uuid: set.functionUuid }, constructor: {}, execution: { kind: 'tick', contexts: SEEDED_BINDING_CONTEXTS },
			inputs: { value: { source: 'constant', value: set.value } }, parameters: {},
			target: { address: { table_uuid: N.employee, row_uuid: N.employeeRow, column_uuid: set.columnUuid }, merge: { kind: merge } }, created_at: FIXTURE_TIMESTAMP,
		});
		manifest.functionBindings[key] = set.bindingUuid;
		manifest.functionBindingContexts[key] = SEEDED_BINDING_CONTEXTS;
	}
}

/**
 * empty-project + table 'task' (items, label 'Task': title text, done bool, both not_null). No Raw Data Row: adding it,
 * with 'done' still unset, is the Checkpoint's GUI operation (Editor UI.md §6 Unset Bool).
 */
async function seedRequiredBool(writer: IFixtureWriter): Promise<void> {
	const task = fixed(0x1200), title = fixed(0x1201), done = fixed(0x1202);
	await new RegistryService(writer.storage.database, { generateUuid: noGeneratedUuid, now }).create({
		uuid: task, index: 0, schema: LogicalNamespace.Items, name: 'task', label: 'Task', created_at: FIXTURE_TIMESTAMP,
		columns: [column(title, 0, 'title', 'Title', TableColumnKind.Text, { not_null: true }), column(done, 1, 'done', 'Done', TableColumnKind.Bool, { not_null: true })],
	});
	writer.manifest.tables.task = { uuid: task, name: 'task', label: 'Task', columns: { title, done }, rows: [] };
}

// #endregion

// #region Profile (Editor-wide Template Registry, Workbench user settings)

function deployTemplateStore(fileService: FileService, userDataDir: URI): DeployTemplateFileStore {
	return new DeployTemplateFileStore(fileService, joinPath(userDataDir, ...DEPLOY_TEMPLATE_STORE_PATH));
}

/**
 * A schema-violating user Template document: the built-in Definition under a new id with
 * `ui.host_port` equal to `api.host_port` (Deploy Configuration.md §3.3: no duplicate ports).
 * DeployTemplateService would never save it, so it is written to the DeployTemplateFileStore location
 * directly (GUI Debug Tool.md §17 negative fixture exception; only the Template Registry location).
 */
export function invalidTemplateDocument(): string {
	const builtin = parseDeployTemplate(BUILTIN_DEPLOY_TEMPLATE_DOCUMENT);
	const valid = serializeDeployTemplate(createDeployTemplate({ deploy_template: { ...templateBody(builtin), id: INVALID_TEMPLATE_ID, label: 'Fixture Invalid Template' } }));
	const apiPort = builtin.services.api.host_port;
	const uiPort = builtin.services.ui.host_port;
	const lines = valid.split('\n');
	const ui = lines.indexOf('    ui:');
	const port = lines.findIndex((line, i) => i > ui && line === `      host_port: ${uiPort}`);
	if (ui < 0 || port < 0 || apiPort === uiPort) {
		throw new Error('gui-fixtures: the built-in Template layout changed; cannot derive the invalid Template');
	}
	lines[port] = `      host_port: ${apiPort}`;
	return lines.join('\n');
}

function gitHubActionsTemplateStore(fileService: FileService, userDataDir: URI): IGitHubActionsTemplateStore {
	// The store directory is <globalStorageHome>/primitive-app-editor/github-actions-templates (GITHUB_ACTIONS_TEMPLATE_STORE_PATH).
	return createGitHubActionsTemplateFileStore(fileService, joinPath(userDataDir, 'User', 'globalStorage'));
}

/**
 * A schema-violating GitHub Actions Template document: the built-in Directory Tree Projection under a new id whose
 * Workflow lacks the top-level `permissions` (GitHub Actions Template.md §3.2), so the Registry lists it Invalid at
 * `github_actions_template.workflow.permissions`. GitHubActionsTemplateService would never save it, so it is written
 * to the store location directly (GUI Debug Tool.md §17 negative fixture exception; only the Template Registry location).
 */
export function invalidGitHubActionsTemplateDocument(): string {
	const lines = BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE.workflow.split('\n');
	const permissions = lines.indexOf('permissions: {}');
	if (permissions < 0) {
		throw new Error('gui-fixtures: the built-in GitHub Actions Template layout changed; cannot derive the invalid Template');
	}
	lines.splice(permissions, 1);
	return serializeGitHubActionsTemplate({
		...BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE,
		id: INVALID_GITHUB_ACTIONS_TEMPLATE_ID,
		label: 'Fixture Invalid GitHub Actions Template',
		workflow_file: `${INVALID_GITHUB_ACTIONS_TEMPLATE_ID}.yml`,
		workflow: lines.join('\n'),
	});
}

async function writeProfile(fileService: FileService, userDataDir: URI, profile: ProfileName): Promise<IFixtureManifest['profile']> {
	await fileService.createFolder(userDataDir);
	const templates: Record<string, string> = {};
	if (profile === ProfileName.InvalidTemplate) {
		await deployTemplateStore(fileService, userDataDir).write(INVALID_TEMPLATE_ID, invalidTemplateDocument());
		templates[INVALID_TEMPLATE_ID] = `${INVALID_TEMPLATE_ID}.yml`;
	}
	const githubActionsTemplates: Record<string, string> = {};
	if (profile === ProfileName.InvalidGitHubActionsTemplate) {
		await gitHubActionsTemplateStore(fileService, userDataDir).write(INVALID_GITHUB_ACTIONS_TEMPLATE_ID, invalidGitHubActionsTemplateDocument());
		githubActionsTemplates[INVALID_GITHUB_ACTIONS_TEMPLATE_ID] = `${INVALID_GITHUB_ACTIONS_TEMPLATE_ID}.yml`;
	}
	let settings: Record<string, unknown> | undefined;
	if (profile === ProfileName.TimezoneTokyo) {
		// clean + the Workbench display time zone setting (Editor UI.md §6 Date / Timestamp Input). The value must be
		// an IANA name the Editor resolves as is (normalizeTimeZone), never a fallback to the OS local time zone.
		if (normalizeTimeZone(TIMEZONE_TOKYO) !== TIMEZONE_TOKYO) {
			throw new Error(`gui-fixtures: '${TIMEZONE_TOKYO}' is not resolved as a display time zone by this runtime`);
		}
		settings = { [TIMESTAMP_TIME_ZONE_SETTING]: TIMEZONE_TOKYO };
		await fileService.writeFile(joinPath(userDataDir, ...USER_SETTINGS_PATH), VSBuffer.fromString(`${JSON.stringify(settings, undefined, '\t')}\n`));
	}
	// Read back through the Service: clean has no user Template, invalid-template exactly one Invalid one.
	const service = new DeployTemplateService(deployTemplateStore(fileService, userDataDir));
	await service.load();
	const user = service.registry.entries.filter(entry => entry.origin === 'user');
	const expected = profile === ProfileName.InvalidTemplate ? [{ id: INVALID_TEMPLATE_ID, valid: false }] : [];
	if (JSON.stringify(user.map(entry => ({ id: entry.id, valid: entry.valid }))) !== JSON.stringify(expected)) {
		throw new Error(`gui-fixtures: profile '${profile}' Template Registry is ${JSON.stringify(user)}`);
	}
	// The GitHub Actions Template Registry: empty except for invalid-github-actions-template (exactly one Invalid user Template).
	const githubActionsService = new GitHubActionsTemplateService(gitHubActionsTemplateStore(fileService, userDataDir));
	await githubActionsService.load();
	const githubActionsUser = githubActionsService.registry.entries.filter(entry => entry.origin === 'user');
	const githubActionsExpected = profile === ProfileName.InvalidGitHubActionsTemplate ? [{ id: INVALID_GITHUB_ACTIONS_TEMPLATE_ID, valid: false, path: 'github_actions_template.workflow.permissions' }] : [];
	if (JSON.stringify(githubActionsUser.map(entry => ({ id: entry.id, valid: entry.valid, path: entry.path }))) !== JSON.stringify(githubActionsExpected)) {
		throw new Error(`gui-fixtures: profile '${profile}' GitHub Actions Template Registry is ${JSON.stringify(githubActionsUser)}`);
	}
	return {
		name: profile, deploy_template_store: DEPLOY_TEMPLATE_STORE_PATH.join('/'), templates,
		...(profile === ProfileName.InvalidGitHubActionsTemplate ? { github_actions_template_store: GITHUB_ACTIONS_TEMPLATE_STORE_PATH.join('/'), github_actions_templates: githubActionsTemplates } : {}),
		...(settings ? { settings } : {}),
	};
}

// #endregion

// #region Generate

export interface IGenerateOptions {
	readonly fixture: FixtureName;
	readonly directory: string;
	readonly profile?: { readonly directory: string; readonly name: ProfileName };
	/** Recorded as `checkpoint` in fixture.manifest.json (a Fixture Plan entry belongs to exactly one Checkpoint). */
	readonly checkpoint?: string;
	/** A profile already generated by this Fixture Plan run: recorded in the manifest, not generated again. */
	readonly generatedProfile?: NonNullable<IFixtureManifest['profile']>;
}

export class FixtureUsageError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'FixtureUsageError';
	}
}

function isInside(parent: string, child: string): boolean {
	const path = relative(parent, child);
	return path === '' || (!path.startsWith('..') && !isAbsolute(path));
}

function refuseExisting(path: string, what: string): void {
	let exists = true;
	try {
		lstatSync(path); // also a dangling symbolic link
	} catch {
		exists = false;
	}
	if (exists) {
		throw new FixtureUsageError(`${what} '${path}' already exists; the generator only writes into a new directory`);
	}
}

/** Generates one fixture into a new directory (and optionally a new profile user-data-dir); returns the manifest. */
export async function generateFixture(options: IGenerateOptions): Promise<IFixtureManifest> {
	if (!fixtureNames.includes(options.fixture)) {
		throw new FixtureUsageError(`unknown fixture '${options.fixture}' (expected ${fixtureNames.join(' | ')})`);
	}
	const directory = resolve(options.directory);
	refuseExisting(directory, 'fixture directory');
	const profileDirectory = options.profile ? resolve(options.profile.directory) : undefined;
	if (options.profile) {
		if (!profileNames.includes(options.profile.name)) {
			throw new FixtureUsageError(`unknown profile '${options.profile.name}' (expected ${profileNames.join(' | ')})`);
		}
		if (isInside(directory, profileDirectory!) || isInside(profileDirectory!, directory)) {
			throw new FixtureUsageError('the profile user-data-dir and the fixture directory must not contain each other');
		}
		refuseExisting(profileDirectory!, 'profile user-data-dir');
	}

	const fileService = createFileService();
	try {
		const root = URI.file(directory);
		const manifest = new ManifestBuilder();
		const project = await openFixtureProject(fileService, root);
		try {
			const writer: IFixtureWriter = { fileService, root, storage: project.storage, manifest };
			switch (options.fixture) {
				case FixtureName.EmptyProject:
				case FixtureName.ProjectOpen:
					break;
				case FixtureName.RegistryDuplicateName:
					await seedDuplicateName(writer);
					break;
				case FixtureName.SeededProject:
					await seedProject(writer, false);
					break;
				case FixtureName.SeededProjectPendingDependency:
					await seedProject(writer, true);
					break;
				case FixtureName.SeededProjectB:
					await seedProjectB(writer);
					break;
				case FixtureName.DeclaredFunctionProject:
					await seedDeclaredFunction(writer);
					break;
				case FixtureName.UuidRelationProject:
					await seedUuidRelation(writer);
					break;
				case FixtureName.DependencyDeclarationProject:
					await seedDependencyDeclaration(writer);
					break;
				case FixtureName.RegistryImportProject:
					await seedRegistryImport(writer);
					break;
				case FixtureName.RuntimeReadonlyColumnProject:
					await seedRuntimeReadonlyColumn(writer);
					break;
				case FixtureName.NullTargetOverwriteProject:
					await seedNullTarget(writer, 'overwrite', NULL_TARGET_SETS);
					break;
				case FixtureName.NullTargetOverlayProject:
					await seedNullTarget(writer, 'overlay', NULL_TARGET_SETS.filter(set => set.column === 'score'));
					break;
				case FixtureName.RequiredBoolProject:
					await seedRequiredBool(writer);
					break;
			}
		} finally {
			await project.storage.close();
		}
		const profile = options.profile ? await writeProfile(fileService, URI.file(profileDirectory!), options.profile.name) : options.generatedProfile;
		const result = manifest.build(options.fixture, profile, options.checkpoint);
		await fileService.writeFile(joinPath(root, FIXTURE_MANIFEST_FILE), VSBuffer.fromString(`${JSON.stringify(result, undefined, '\t')}\n`));
		return result;
	} catch (error) {
		// Both directories did not exist before this run: a failed generation leaves no partial fixture.
		rmSync(directory, { recursive: true, force: true });
		if (profileDirectory) {
			rmSync(profileDirectory, { recursive: true, force: true });
		}
		throw error;
	} finally {
		fileService.dispose();
	}
}

// #endregion

// #region Inspect (verification through the same Services)

export interface IFixtureInspection {
	readonly manifest: IFixtureManifest;
	readonly openMode: string;
	readonly tables: readonly { readonly uuid: string; readonly name: string; readonly label: string | undefined; readonly columns: readonly { readonly name: string; readonly label: string | undefined; readonly kind: string; readonly enum: string | null; readonly not_null: boolean; readonly writable: boolean }[]; readonly rows: readonly { readonly uuid: string; readonly values: Readonly<Record<string, unknown>> }[] }[];
	readonly enums: readonly { readonly uuid: string; readonly name: string; readonly values: readonly string[] }[];
	readonly relations: readonly string[];
	/** Each Relation as registered: identity and its joins (`{ column_uuid }` or `{ row_identity: true }` per side). */
	readonly relationDetails: readonly { readonly uuid: string; readonly name: string; readonly label: string | undefined; readonly main_table: string; readonly relations: readonly { readonly join_table: string; readonly main_column: unknown; readonly join_column: unknown }[] }[];
	readonly functions: readonly string[];
	readonly bindings: readonly string[];
	/** What each binding executes and writes: the Function (name / executor / output kind), its inputs and its Target. */
	readonly bindingDetails: readonly { readonly uuid: string; readonly function: string; readonly kind: string; readonly inputs: unknown; readonly target: unknown }[];
	/** `execution.contexts` of each binding as loaded (uuid -> contexts; `null` = unspecified, App Editer.md §19). */
	readonly bindingContexts: Readonly<Record<string, readonly string[] | null>>;
	readonly dependencies: readonly string[];
	/** Execution Plan order, or the Load reject message. */
	readonly executionPlan: { readonly ok: true; readonly order: readonly string[] } | { readonly ok: false; readonly error: string };
	readonly renderers: readonly string[];
	readonly rendererBindings: readonly string[];
	readonly assets: readonly string[];
	readonly programs: readonly string[];
	/** Valid Function Definition Declarations found by the Function Scan (`source:name:executor`; not registered here). */
	readonly declarations: readonly string[];
	readonly profileTemplates?: readonly { readonly id: string; readonly origin: string; readonly valid: boolean }[];
	/** The GitHub Actions Template Registry of the profile as GitHubActionsTemplateService lists it. */
	readonly profileGitHubActionsTemplates?: readonly { readonly id: string; readonly origin: string; readonly valid: boolean }[];
	/**
	 * The existing Build Validation (Build Export Surface model, every item of the Working Directory selected as the
	 * Workbench initializes it) with the built-in Deploy Template: `valid`, or the rejecting stage and diagnostics.
	 */
	readonly buildValidation: { readonly valid: boolean; readonly stage?: string; readonly diagnostics: readonly string[] };
	/**
	 * The integrated dependency list of that Build Validation (`<origin>:<ecosystem>[.<section>]:<name>@<version>`, output
	 * order; App Editer.md §31 Application Dependency Declaration); undefined when the Build Validation rejected it.
	 */
	readonly buildDependencies?: { readonly declarationNotSelected: boolean; readonly entries: readonly string[] };
}

async function listWorkingDirectoryFiles(fileService: FileService, directory: URI, prefix: string): Promise<string[]> {
	let stat;
	try {
		stat = await fileService.resolve(directory);
	} catch (error) {
		if (toFileOperationResult(error as Error) === FileOperationResult.FILE_NOT_FOUND) {
			return [];
		}
		throw error;
	}
	const files: string[] = [];
	for (const child of stat.children ?? []) {
		const path = `${prefix}/${child.name}`;
		if (child.isDirectory) {
			files.push(...await listWorkingDirectoryFiles(fileService, child.resource, path));
		} else if (child.isFile) {
			files.push(path);
		}
	}
	return files.sort();
}

/**
 * The Build Authoring Data of the opened fixture, assembled as the Workbench does for the Build Export Surface
 * (Registry snapshot, Function Bindings / Dependencies, non-empty Raw Data tables, scanned assets, the
 * `functions/` / `scripts/` / `config/` files, executor -> Program resolution from the Function Scan).
 */
async function loadBuildAuthoringData(fileService: FileService, root: URI, project: IFixtureProject): Promise<IBuildAuthoringData> {
	const database = project.storage.database;
	const registry = project.registry!;
	const rawDataService = new RawDataService(database);
	const rawData: IBuildRawDataTable[] = [];
	for (const table of registry.tables) {
		const rows = await rawDataService.select(table.uuid);
		if (rows.length > 0) {
			rawData.push({ table_uuid: table.uuid, rows: rows.map(row => ({ uuid: row.uuid, values: row.values })) });
		}
	}
	const workingDirectoryPaths: string[] = [];
	for (const directory of ['functions', 'scripts', 'config']) {
		workingDirectoryPaths.push(...await listWorkingDirectoryFiles(fileService, joinPath(root, directory), directory));
	}
	// Application Dependency Declaration (App Editer.md §31): read as the Workbench does, only this path, never written.
	const applicationDependencyDeclaration = workingDirectoryPaths.includes(APPLICATION_DEPENDENCIES_FILE)
		? (await fileService.readFile(joinPath(root, ...APPLICATION_DEPENDENCIES_FILE.split('/')))).value.toString()
		: undefined;
	const assets = project.assets ?? [];
	const present = new Set(assets.map(asset => asset.uuid.toLowerCase()));
	return {
		tables: registry.tables,
		enums: registry.enums,
		relations: registry.relations,
		functions: registry.functions,
		bindings: await database.transaction(statements => readFunctionBindings(statements)),
		dependencies: await database.transaction(statements => readFunctionDependencies(statements)),
		renderers: registry.renderers,
		rendererBindings: registry.rendererBindings,
		assets,
		rawData,
		workingDirectoryPaths,
		applicationDependencyDeclaration,
		executorCatalog,
		// Asset Resource Validate input (App Editer.md §31 Asset Resource Integration), as the Workbench supplies it.
		missingAssets: (await database.transaction(statements => readAssetRegistry(statements))).filter(asset => !present.has(asset.uuid.toLowerCase())),
		assetFiles: await readBuildAssetFiles(fileService, root, assets),
	};
}

/** Build Validation + Deploy Validation of the Build Export Surface with the built-in Deploy Template selected. */
async function validateBuildWithBuiltinTemplate(authoring: IBuildAuthoringData): Promise<IFixtureInspection['buildValidation']> {
	const templates = new DeployTemplateService(new InMemoryDeployTemplateStore());
	await templates.load();
	const model = new BuildExportConfigurationModel(authoring, templates.registry);
	model.selectTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
	const { report } = model.preview();
	return { valid: report.valid, ...(report.stage !== undefined ? { stage: report.stage } : {}), diagnostics: [...report.diagnostics] };
}

/** The integrated dependency list of the Build Validation result with the built-in Deploy Template (App Editer.md §31). */
async function buildDependenciesWithBuiltinTemplate(authoring: IBuildAuthoringData): Promise<IFixtureInspection['buildDependencies']> {
	const templates = new DeployTemplateService(new InMemoryDeployTemplateStore());
	await templates.load();
	const model = new BuildExportConfigurationModel(authoring, templates.registry);
	model.selectTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
	const dependencies = model.preview().report.dependencies;
	return dependencies
		? { declarationNotSelected: dependencies.declarationNotSelected, entries: dependencies.entries.map(entry => `${entry.origin}:${entry.ecosystem}${entry.section ? `.${entry.section}` : ''}:${entry.name}@${entry.version}`) }
		: undefined;
}

export interface IInspectOptions {
	/**
	 * Re-open with the Function Scan registration of the Workbench ProjectOpenSession (`RegistryService.registerFunctionDeclarations`):
	 * the Declarations of the Working Directory are registered into function_registry. This changes the fixture (tests only).
	 */
	readonly registerDeclarations?: boolean;
}

/** Re-opens a generated fixture (Open mode) and reads it back through the existing Services. */
export async function inspectFixture(directory: string, profileDirectory?: string, options: IInspectOptions = {}): Promise<IFixtureInspection> {
	const fileService = createFileService();
	try {
		const root = URI.file(resolve(directory));
		const manifest = JSON.parse((await fileService.readFile(joinPath(root, FIXTURE_MANIFEST_FILE))).value.toString()) as IFixtureManifest;
		const project = await openFixtureProject(fileService, root, options.registerDeclarations === true);
		try {
			const database = project.storage.database;
			const registry = project.registry!;
			const rawData = new RawDataService(database);
			const tables = [];
			for (const table of registry.tables) {
				const rows = await rawData.select(table.uuid, { orderBy: ['uuid'] });
				tables.push({
					uuid: table.uuid, name: table.name, label: table.label,
					columns: table.columns.map(c => ({ name: c.name, label: c.label, kind: c.kind, enum: c.enum, not_null: c.not_null, writable: c.writable })),
					rows: rows.map(row => ({ uuid: row.uuid, values: row.values })),
				});
			}
			const bindings = await new FunctionBindingService(database, executorCatalog).select();
			let executionPlan: IFixtureInspection['executionPlan'];
			try {
				executionPlan = { ok: true, order: (await loadFunctionExecutionPlan(database)).map(step => step.binding.uuid) };
			} catch (error) {
				executionPlan = { ok: false, error: error instanceof Error ? error.message : String(error) };
			}
			const authoring = await loadBuildAuthoringData(fileService, root, project);
			const buildValidation = await validateBuildWithBuiltinTemplate(authoring);
			const buildDependencies = await buildDependenciesWithBuiltinTemplate(authoring);
			let profileTemplates: IFixtureInspection['profileTemplates'];
			let profileGitHubActionsTemplates: IFixtureInspection['profileGitHubActionsTemplates'];
			if (profileDirectory) {
				const service = new DeployTemplateService(deployTemplateStore(fileService, URI.file(resolve(profileDirectory))));
				await service.load();
				profileTemplates = service.registry.entries.map(entry => ({ id: entry.id, origin: entry.origin, valid: entry.valid }));
				const githubActions = new GitHubActionsTemplateService(gitHubActionsTemplateStore(fileService, URI.file(resolve(profileDirectory))));
				await githubActions.load();
				profileGitHubActionsTemplates = githubActions.registry.entries.map(entry => ({ id: entry.id, origin: entry.origin, valid: entry.valid }));
			}
			return {
				manifest,
				openMode: project.result.mode,
				tables,
				enums: registry.enums.map(entry => ({ uuid: entry.uuid, name: entry.name, values: entry.values.map(value => value.value) })),
				relations: registry.relations.map(entry => entry.uuid),
				relationDetails: registry.relations.map(entry => ({
					uuid: entry.uuid, name: entry.name, label: entry.label, main_table: entry.main_table,
					relations: entry.relations.map(join => ({ join_table: join.join_table, main_column: join.main_column, join_column: join.join_column })),
				})),
				functions: registry.functions.map(entry => options.registerDeclarations ? `${entry.executor}:${entry.name}:${entry.source}` : `${entry.executor}:${entry.uuid}`),
				bindings: bindings.map(row => row.binding.uuid),
				bindingDetails: bindings.map(({ binding }) => {
					const entry = registry.functions.find(candidate => candidate.uuid === binding.function.uuid);
					return { uuid: binding.uuid, function: `${entry?.executor}:${entry?.name}`, kind: binding.execution.kind, inputs: binding.inputs, target: binding.target };
				}),
				bindingContexts: Object.fromEntries(bindings.map(row => [row.binding.uuid, row.binding.execution.contexts ? [...row.binding.execution.contexts] : null])),
				dependencies: (await readFunctionDependencies(database)).map(entry => `${entry.source_binding.uuid}->${entry.target_binding.uuid}.${entry.target_input.name}`),
				executionPlan,
				renderers: registry.renderers.map(entry => `${entry.executor}:${entry.uuid}`),
				rendererBindings: registry.rendererBindings.map(entry => entry.uuid),
				assets: (project.assets ?? []).map(asset => `${asset.kind}:${asset.source}`),
				programs: (project.functionScan?.programs ?? []).map(program => program.path),
				declarations: (project.functionScan?.declarations ?? []).map(declaration => `${declaration.source}:${declaration.name}:${declaration.executor}`),
				...(profileTemplates ? { profileTemplates } : {}),
				...(profileGitHubActionsTemplates ? { profileGitHubActionsTemplates } : {}),
				buildValidation,
				...(buildDependencies ? { buildDependencies } : {}),
			};
		} finally {
			await project.storage.close();
		}
	} finally {
		fileService.dispose();
	}
}

/** One Preview Step: the values it committed (`table_uuid/row_uuid/column_uuid` -> value), or the rejection. */
export type IFixturePreviewStep = { readonly ok: true; readonly targets: Readonly<Record<string, unknown>> } | { readonly ok: false; readonly error: string };

/**
 * One Preview Step on a generated Working Directory through the Runtime Load and Runtime Loop the Debug Viewer uses.
 * Runtime State only: Raw Data is not written.
 */
export async function previewFixtureStep(directory: string): Promise<IFixturePreviewStep> {
	const fileService = createFileService();
	try {
		const project = await openFixtureProject(fileService, URI.file(resolve(directory)));
		try {
			const { state, plan } = await loadRuntimeExecutionPlan(project.storage.database, executorCatalog);
			try {
				return { ok: true, targets: Object.fromEntries(new RuntimeLoop(state, plan).step({ time: 0, progress: 0 }).targets) };
			} catch (error) {
				return { ok: false, error: error instanceof Error ? error.message : String(error) };
			}
		} finally {
			await project.storage.close();
		}
	} finally {
		fileService.dispose();
	}
}

// #endregion

// #region Fixture Plan (GUI Debug Tool.md §17 Verification Fixture / Per-Checkpoint Workspace)

export const FIXTURE_PLAN_VERSION = 1;
const CHECKPOINT_ID_RE = /^cp\.[a-z0-9][a-z0-9-]*\.[a-z0-9][a-z0-9-]*$/;

export interface IFixturePlanEntry {
	readonly checkpoint: string;
	readonly fixture: FixtureName;
	/** `<checkpoint id>/<fixture>[+<profile>]`, relative to the root. */
	readonly path: string;
	readonly profile?: { readonly name: ProfileName; readonly path: string };
}

export interface IFixturePlan {
	readonly version: number;
	readonly generator: typeof FIXTURE_GENERATOR;
	readonly fixtures: readonly IFixturePlanEntry[];
	/** `<fixture>+<profile>.user-data`, shared by every Checkpoint of that fixture / profile in the run. */
	readonly profiles: readonly { readonly fixture: FixtureName; readonly name: ProfileName; readonly path: string }[];
}

const workingDirectoryName = (fixture: string, profile?: string) => profile ? `${fixture}+${profile}` : fixture;
const profileDirectoryName = (fixture: string, profile: string) => `${fixture}+${profile}.user-data`;

/**
 * Validates a Fixture Plan written by the GUI Debug Tool (`--fixture-plan`). Every path must be exactly the
 * Per-Checkpoint Workspace layout name, so a plan can never point outside the new root or share a directory.
 */
export function parseFixturePlan(text: string): IFixturePlan {
	let plan: any;
	try {
		plan = JSON.parse(text);
	} catch (error) {
		throw new FixtureUsageError(`the Fixture Plan is not JSON: ${error instanceof Error ? error.message : String(error)}`);
	}
	const fail = (message: string): never => { throw new FixtureUsageError(`Fixture Plan: ${message}`); };
	if (typeof plan !== 'object' || plan === null || Array.isArray(plan)) {
		fail('must be a JSON object');
	}
	if (plan.version !== FIXTURE_PLAN_VERSION) {
		fail(`version must be ${FIXTURE_PLAN_VERSION}`);
	}
	if (plan.generator !== FIXTURE_GENERATOR) {
		fail(`generator must be ${FIXTURE_GENERATOR}`);
	}
	if (!Array.isArray(plan.fixtures) || !Array.isArray(plan.profiles)) {
		fail('fixtures and profiles must be lists');
	}
	const profiles = new Map<string, { fixture: FixtureName; name: ProfileName; path: string }>();
	for (const [i, profile] of (plan.profiles as any[]).entries()) {
		if (!fixtureNames.includes(profile?.fixture) || !profileNames.includes(profile?.name)) {
			fail(`profiles[${i}] must name a fixture (${fixtureNames.join(' | ')}) and a profile (${profileNames.join(' | ')})`);
		}
		if (profile.path !== profileDirectoryName(profile.fixture, profile.name) || profiles.has(profile.path)) {
			fail(`profiles[${i}].path must be the unique '${profileDirectoryName(profile.fixture, profile.name)}'`);
		}
		profiles.set(profile.path, { fixture: profile.fixture, name: profile.name, path: profile.path });
	}
	const paths = new Set<string>();
	const fixtures: IFixturePlanEntry[] = [];
	for (const [i, entry] of (plan.fixtures as any[]).entries()) {
		if (typeof entry?.checkpoint !== 'string' || !CHECKPOINT_ID_RE.test(entry.checkpoint)) {
			fail(`fixtures[${i}].checkpoint must be a Checkpoint id (cp.<area>.<name>)`);
		}
		if (!fixtureNames.includes(entry.fixture)) {
			fail(`fixtures[${i}].fixture must be one of ${fixtureNames.join(' | ')}`);
		}
		let profile: IFixturePlanEntry['profile'];
		if (entry.profile !== undefined) {
			const path = profileDirectoryName(entry.fixture, entry.profile?.name);
			if (!profileNames.includes(entry.profile?.name) || entry.profile.path !== path || !profiles.has(path)) {
				fail(`fixtures[${i}].profile must be a profile listed in profiles with path '${path}'`);
			}
			profile = { name: entry.profile.name, path };
		}
		const path = `${entry.checkpoint}/${workingDirectoryName(entry.fixture, profile?.name)}`;
		if (entry.path !== path) {
			fail(`fixtures[${i}].path must be '${path}'`);
		}
		if (paths.has(path)) {
			fail(`fixtures[${i}].path '${path}' is listed twice (a Fixture directory is never shared)`);
		}
		paths.add(path);
		fixtures.push({ checkpoint: entry.checkpoint, fixture: entry.fixture, path, ...(profile ? { profile } : {}) });
	}
	return { version: FIXTURE_PLAN_VERSION, generator: FIXTURE_GENERATOR, fixtures, profiles: [...profiles.values()] };
}

/**
 * Generates every Fixture / profile of the plan into a new root (which must not exist): each Working Directory at
 * `<root>/<checkpoint id>/<fixture>[+<profile>]` with the Checkpoint id in its manifest, each profile once at
 * `<root>/<fixture>+<profile>.user-data`. A failed generation removes the root. Returns the manifests in plan order.
 */
export async function generateFixturePlan(plan: IFixturePlan, root: string): Promise<IFixtureManifest[]> {
	const base = resolve(root);
	refuseExisting(base, 'fixture root');
	mkdirSync(base, { recursive: true });
	try {
		const generated = new Map<string, NonNullable<IFixtureManifest['profile']>>();
		const manifests: IFixtureManifest[] = [];
		for (const entry of plan.fixtures) {
			const directory = join(base, ...entry.path.split('/'));
			const profilePath = entry.profile?.path;
			const existing = profilePath !== undefined ? generated.get(profilePath) : undefined;
			const manifest = await generateFixture({
				fixture: entry.fixture,
				directory,
				checkpoint: entry.checkpoint,
				...(entry.profile && !existing ? { profile: { directory: join(base, entry.profile.path), name: entry.profile.name } } : {}),
				...(existing ? { generatedProfile: existing } : {}),
			});
			if (profilePath !== undefined && !existing) {
				generated.set(profilePath, manifest.profile!);
			}
			manifests.push(manifest);
		}
		const fileService = createFileService();
		try {
			for (const profile of plan.profiles) {
				if (!generated.has(profile.path)) { // a listed profile no Checkpoint Working Directory uses
					generated.set(profile.path, (await writeProfile(fileService, URI.file(join(base, profile.path)), profile.name))!);
				}
			}
		} finally {
			fileService.dispose();
		}
		return manifests;
	} catch (error) {
		rmSync(base, { recursive: true, force: true });
		throw error;
	}
}

// #endregion

// #region CLI

export const USAGE = [
	'usage: generate.ts <fixture> <new-empty-dir> [--profile <user-data-dir>] [--profile-kind clean|invalid-template|timezone-tokyo|invalid-github-actions-template]',
	'       generate.ts --plan <fixture-plan.json> <new-empty-root>',
	`  fixtures: ${fixtureNames.join(' | ')}`,
	'  --profile       also create a new user-data-dir profile (default kind: clean)',
	'  --profile-kind  profile kind (clean = empty Editor-wide Template Registry, invalid-template = one schema-violating user Template,',
	'                  timezone-tokyo = clean + display time zone Asia/Tokyo in User/settings.json,',
	'                  invalid-github-actions-template = clean + one schema-violating user GitHub Actions Template)',
	'  --plan          generate every Fixture / profile of a Fixture Plan (GUI Debug Tool --fixture-plan) into a new root:',
	'                  <root>/<checkpoint id>/<fixture>[+<profile>] (manifest records the checkpoint), <root>/<fixture>+<profile>.user-data',
	'  The output directories must not exist yet; nothing is ever overwritten.',
].join('\n');

/** Parses the CLI arguments; throws FixtureUsageError on misuse. */
export function parseArguments(argv: readonly string[]): IGenerateOptions {
	const positional: string[] = [];
	let profileDirectory: string | undefined;
	let profileKind: string | undefined;
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === '--profile' || arg === '--profile-kind') {
			const value = argv[++i];
			if (value === undefined || value.startsWith('--')) {
				throw new FixtureUsageError(`${arg} requires a value`);
			}
			if (arg === '--profile') {
				profileDirectory = value;
			} else {
				profileKind = value;
			}
		} else if (arg.startsWith('--')) {
			throw new FixtureUsageError(`unknown option '${arg}'`);
		} else {
			positional.push(arg);
		}
	}
	if (positional.length !== 2) {
		throw new FixtureUsageError('expected <fixture> <new-empty-dir>');
	}
	if (profileKind !== undefined && profileDirectory === undefined) {
		throw new FixtureUsageError('--profile-kind requires --profile <user-data-dir>');
	}
	const [fixture, directory] = positional;
	if (!fixtureNames.includes(fixture as FixtureName)) {
		throw new FixtureUsageError(`unknown fixture '${fixture}' (expected ${fixtureNames.join(' | ')})`);
	}
	if (profileKind !== undefined && !profileNames.includes(profileKind as ProfileName)) {
		throw new FixtureUsageError(`unknown profile kind '${profileKind}' (expected ${profileNames.join(' | ')})`);
	}
	return {
		fixture: fixture as FixtureName,
		directory,
		...(profileDirectory !== undefined ? { profile: { directory: profileDirectory, name: (profileKind ?? ProfileName.Clean) as ProfileName } } : {}),
	};
}

/** CLI entry: returns the process exit code (0 ok, 2 usage / refused, 1 generation failure). */
export async function main(argv: readonly string[], log: (line: string) => void = console.log, error: (line: string) => void = console.error): Promise<number> {
	if (argv.includes('--plan')) {
		return mainPlan(argv, log, error);
	}
	let options: IGenerateOptions;
	try {
		options = parseArguments(argv);
	} catch (e) {
		error(`${e instanceof Error ? e.message : String(e)}\n${USAGE}`);
		return 2;
	}
	try {
		const manifest = await generateFixture(options);
		log(`gui-fixtures: generated '${manifest.fixture}' in ${resolve(options.directory)}${manifest.profile ? ` (profile '${manifest.profile.name}' in ${resolve(options.profile!.directory)})` : ''}`);
		return 0;
	} catch (e) {
		error(`gui-fixtures: ${e instanceof Error ? e.message : String(e)}`);
		return e instanceof FixtureUsageError ? 2 : 1;
	}
}

/** `--plan <file> <new-empty-root>` */
async function mainPlan(argv: readonly string[], log: (line: string) => void, error: (line: string) => void): Promise<number> {
	let plan: IFixturePlan;
	let root: string;
	try {
		const at = argv.indexOf('--plan');
		const file = argv[at + 1];
		const rest = argv.filter((_, i) => i !== at && i !== at + 1);
		if (file === undefined || file.startsWith('--')) {
			throw new FixtureUsageError('--plan requires a value');
		}
		if (rest.length !== 1 || rest[0].startsWith('--')) {
			throw new FixtureUsageError('expected --plan <fixture-plan.json> <new-empty-root>');
		}
		root = rest[0];
		let text: string;
		try {
			text = readFileSync(file, 'utf8');
		} catch (e) {
			throw new FixtureUsageError(`cannot read the Fixture Plan '${file}': ${e instanceof Error ? e.message : String(e)}`);
		}
		plan = parseFixturePlan(text);
	} catch (e) {
		error(`${e instanceof Error ? e.message : String(e)}\n${USAGE}`);
		return 2;
	}
	try {
		const manifests = await generateFixturePlan(plan, root);
		log(`gui-fixtures: generated ${manifests.length} fixture(s) and ${plan.profiles.length} profile(s) of the Fixture Plan in ${resolve(root)}`);
		return 0;
	} catch (e) {
		error(`gui-fixtures: ${e instanceof Error ? e.message : String(e)}`);
		return e instanceof FixtureUsageError ? 2 : 1;
	}
}

// #endregion
