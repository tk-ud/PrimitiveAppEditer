/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - ASP.NET Core API and Next.js application projection (build.web-program)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Web Application Program)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { StringSHA1 } from '../../../../../base/common/hash.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IApplicationDefinitionRegistry } from '../../common/applicationDefinitionRegistry.js';
import { BuildValidationError, IBuildAuthoringData, POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE } from '../../common/buildValidation.js';
import { createEnumRegistryEntry } from '../../common/enumRegistry.js';
import { createFunctionBindingEntry } from '../../common/functionBinding.js';
import { createFunctionPrimitiveExecutorCatalog, linearDefinition, toFunctionRegistryEntryInput } from '../../common/functionPrimitive.js';
import { createFunctionRegistryEntry } from '../../common/functionRegistry.js';
import { projectPostgresqlApplicationOutput } from '../../common/postgresqlApplicationOutput.js';
import { POSTGRESQL_INIT_FILE, POSTGRESQL_SEED_FILE } from '../../common/postgresqlProjection.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { createRelationRegistryEntry, RelationType } from '../../common/relationRegistry.js';
import { createRendererBindingEntry, createRendererRegistryEntry } from '../../common/rendererRegistry.js';
import { createTableRegistryEntry, tableColumnKinds, TableColumnKind } from '../../common/tableRegistry.js';
import { projectWebProgramApplicationOutput, WEB_PROGRAM_DEFINITION_FILE } from '../../common/webProgramProjection.js';

const PLAYER = '00000000-0000-4000-8000-0000000000a1';
const FATIGUE = '00000000-0000-4000-8000-0000000000c1';
const ROW1 = '00000000-0000-4000-8000-0000000000b1';
const FN = '00000000-0000-4000-8000-0000000000f1';
const BIND = '00000000-0000-4000-8000-0000000000d1';
const RENDERER = '00000000-0000-4000-8000-0000000000e1';
const RBIND = '00000000-0000-4000-8000-0000000000e2';
const NOW = '2026-10-18T00:00:00.000Z';

function authoring(tableName = 'player', schema = LogicalNamespace.Items): IBuildAuthoringData {
	const column = { uuid: FATIGUE, index: 0, name: 'fatigue', kind: TableColumnKind.Double, not_null: false, writable: true, searchable: true };
	const player = createTableRegistryEntry({ uuid: PLAYER, index: 0, schema, name: tableName, columns: [column], created_at: NOW });
	const address = { table_uuid: PLAYER, row_uuid: ROW1, column_uuid: FATIGUE };
	const now = () => new Date(NOW);
	return {
		enums: [],
		tables: [player],
		relations: [],
		functions: [createFunctionRegistryEntry({ uuid: FN, ...toFunctionRegistryEntryInput(linearDefinition, 0) }, undefined, now)],
		bindings: [createFunctionBindingEntry({
			uuid: BIND, index: 0, function: { uuid: FN }, constructor: {}, execution: { kind: 'tick', contexts: ['backend'] },
			inputs: { x: { source: 'state', address } }, target: { address, merge: { kind: 'overwrite' } },
		}, undefined, now)],
		dependencies: [],
		renderers: [createRendererRegistryEntry({ uuid: RENDERER, index: 0, name: 'gauge', executor: 'Gauge', inputs: [{ name: 'value', kind: 'double' }] }, undefined, now)],
		rendererBindings: [createRendererBindingEntry({ uuid: RBIND, renderer: { uuid: RENDERER }, bindings: { value: { address } } }, undefined, now)],
		assets: [],
		rawData: [{ table_uuid: PLAYER, rows: [{ uuid: ROW1, values: { [FATIGUE]: 1 } }] }],
		workingDirectoryPaths: ['functions/linear.ts'],
		executorCatalog: createFunctionPrimitiveExecutorCatalog(),
	};
}

function configuration(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT,
		runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
		seed_data: { include: true, raw_data: { tables: [PLAYER], exclude_rows: [] } },
		include: { assets: [], functions: ['functions/linear.ts'], scripts: [], config: [] },
		output_path: 'build/out',
		...overrides,
	};
}

suite('Primitive App Editor - ASP.NET Core API and Next.js application projection', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('projects the C# API, the Next.js UI and the Application Definition, sorted by path', () => {
		const { result } = projectWebProgramApplicationOutput(authoring(), configuration());
		const paths = result.files.map(file => file.path);
		assert.deepStrictEqual(paths, [...paths].sort());
		for (const expected of [WEB_PROGRAM_DEFINITION_FILE, 'api/Program.cs', 'api/TableRuntime.cs', 'api/RequestValidation.cs', 'api/FunctionRuntime.cs', 'api/PrimitiveApplication.Api.csproj', 'ui/package.json', 'ui/app/page.tsx', 'ui/lib/renderers.tsx', 'ui/lib/api.ts']) {
			assert.ok(paths.includes(expected), `missing ${expected}`);
		}
	});

	test('Application Definition carries Registry / Binding but no Seed Raw Data', () => {
		const { result } = projectWebProgramApplicationOutput(authoring(), configuration());
		const definition = JSON.parse(result.files.find(file => file.path === WEB_PROGRAM_DEFINITION_FILE)!.content);
		assert.deepStrictEqual(Object.keys(definition).sort(), ['assets', 'bindings', 'functions', 'registry', 'relations', 'renderers', 'tables']);
		assert.deepStrictEqual(definition.tables[0].columns.map((c: { enumValues: unknown }) => c.enumValues), [null, null]);
		assert.deepStrictEqual(definition.tables.map((t: { uuid: string; schema: string; name: string }) => [t.uuid, t.schema, t.name]), [[PLAYER, 'items', 'player']]);
		assert.deepStrictEqual(definition.tables[0].columns.map((c: { name: string; kind: string }) => [c.name, c.kind]), [['uuid', 'uuid'], ['fatigue', 'double']]);
		assert.strictEqual(definition.bindings.functions[0].uuid, BIND);
		assert.strictEqual(definition.bindings.renderers[0].uuid, RBIND);
		assert.ok(!JSON.stringify(definition).includes('rows'));
	});

	test('API table identifiers are those of 001_init_postgresql.sql (same schema projection)', () => {
		const data = authoring();
		const web = projectWebProgramApplicationOutput(data, configuration()).result;
		const pg = projectPostgresqlApplicationOutput(data, configuration()).result;
		assert.deepStrictEqual(web.schema, pg.schema);
		assert.ok(pg.files.find(file => file.path === POSTGRESQL_INIT_FILE)!.content.includes('"items"."player"'));
	});

	test('a Table moved to logs (same UUIDs) is built in the logs namespace: Definition, PostgreSQL DDL / Seed and the generated API path follow it', () => {
		const data = authoring('player', LogicalNamespace.Logs);
		const web = projectWebProgramApplicationOutput(data, configuration()).result;
		const definition = JSON.parse(web.files.find(file => file.path === WEB_PROGRAM_DEFINITION_FILE)!.content);
		assert.deepStrictEqual(definition.tables.map((t: { uuid: string; schema: string; name: string }) => [t.uuid, t.schema, t.name]), [[PLAYER, 'logs', 'player']]);
		assert.strictEqual(definition.bindings.functions[0].uuid, BIND, 'Bindings keep referencing the table by UUID');
		const pg = projectPostgresqlApplicationOutput(data, configuration()).result;
		const sql = pg.files.map(file => file.content).join('\n');
		assert.ok(sql.includes('CREATE TABLE "logs"."player"'));
		assert.ok(sql.includes('INSERT INTO "logs"."player"'), 'Seed Raw Data goes to the logs table');
		assert.ok(!sql.includes('"items"."player"'));
		assert.deepStrictEqual(web.schema, pg.schema);
		const api = web.files.find(file => file.path === 'ui/lib/api.ts')!.content;
		assert.ok(api.includes('/api/tables/${encodeURIComponent(table.schema)}/'), 'the generated UI reaches /api/tables/logs/player through the Definition schema');
	});

	test('API reaches PostgreSQL by parameters only and quotes identifiers from the Definition', () => {
		const api = projectWebProgramApplicationOutput(authoring(), configuration()).result.files.filter(file => file.path.startsWith('api/')).map(file => file.content).join('\n');
		assert.ok(api.includes(`Include="../${WEB_PROGRAM_DEFINITION_FILE}"`), 'API project links the shared Application Definition');
		assert.match(api, /NpgsqlDataSource/);
		assert.match(api, /interface IApplicationFunction/);
		assert.match(api, /MapPost\("\/api\/functions\/\{binding\}"/);
		assert.ok(api.includes('${i + 1}'));
		// Boundary: no dependency on the Node-side Editor API or a fixed transport to it. The copied Primitive Library
		// (namespace PrimitiveAppEditor.PrimitiveLibrary, .NET standard library only) is Core Library code, not an Editor module.
		assert.ok(!/primitiveAppEditor|workbench|vscode/i.test(api.replace(/PrimitiveAppEditor\.(?:PrimitiveLibrary|RuntimeLibrary|HostLibrary|PersistenceHost|Storage)\b/g, '')));
	});

	test('API validates Insert / Update bodies against the Definition and answers 400 ProblemDetails before any SQL', () => {
		const files = projectWebProgramApplicationOutput(authoring(), configuration()).result.files;
		const program = files.find(file => file.path === 'api/Program.cs')!.content;
		const validation = files.find(file => file.path === 'api/RequestValidation.cs')!.content;
		assert.match(program, /RequestValidation\.Validate\(t, values, isInsert: true\)[\s\S]*Results\.ValidationProblem\(errors\)[\s\S]*runtime\.InsertAsync/);
		assert.match(program, /RequestValidation\.Validate\(t, values, isInsert: false\)[\s\S]*Results\.ValidationProblem\(errors\)[\s\S]*runtime\.UpdateAsync/);
		assert.match(validation, /JsonValueKind\.Object/);
		assert.match(validation, /isInsert && column\.NotNull/);
		for (const kind of ['uuid', 'int', 'double', 'bool', 'date', 'timestamp']) {
			assert.ok(validation.includes(`"${kind}" =>`), `kind ${kind}`);
		}
		assert.ok(!/primitiveAppEditor|workbench|vscode/i.test(validation));
	});

	test('UUID validation uses JsonElement.TryGetGuid so it accepts exactly what GetGuid converts (Issue #85)', () => {
		const validation = projectWebProgramApplicationOutput(authoring(), configuration()).result.files.find(file => file.path === 'api/RequestValidation.cs')!.content;
		assert.match(validation, /"uuid" => value\.ValueKind == JsonValueKind\.String && value\.TryGetGuid\(out _\)/);
		assert.ok(!/Guid\.TryParse/.test(validation));
	});

	test('UI draws the Renderer Bindings from the Frontend Runtime Host state (Initial State read once through the C# API)', () => {
		const files = projectWebProgramApplicationOutput(authoring(), configuration()).result.files;
		const page = files.find(file => file.path === 'ui/app/page.tsx')!.content;
		const api = files.find(file => file.path === 'ui/lib/api.ts')!.content;
		const host = files.find(file => file.path === 'ui/lib/function-runtime.ts')!.content;
		assert.match(page, /^'use client';/);
		assert.match(page, /loadFrontendRuntime\(\)/);
		assert.match(page, /<RendererCanvas host=\{host\} \/>/);
		assert.ok(!/selectRows|getDefinition/.test(page), 'no Table read per render');
		assert.ok(host.includes('return loadBrowserHost({') && host.includes('readInitialRow: row => readInitialRow(row, options.init),'));
		assert.match(api, /\/api\/tables\//);
		assert.ok(api.includes('`${API_BASE}${path}`'));
	});

	test('is deterministic and does not modify Authoring Data', () => {
		const data = authoring();
		const snapshot = JSON.stringify(data);
		const first = projectWebProgramApplicationOutput(data, configuration()).result;
		const second = projectWebProgramApplicationOutput(data, configuration()).result;
		assert.strictEqual(JSON.stringify(first), JSON.stringify(second));
		assert.strictEqual(JSON.stringify(data), snapshot);
	});

	test('rejects an invalid Build and an invalid Registry before producing anything', () => {
		assert.throws(() => projectWebProgramApplicationOutput(authoring(), configuration({ build_target: 'Unknown' })), BuildValidationError);
		assert.throws(() => projectWebProgramApplicationOutput(authoring('x'.repeat(64)), configuration()), /exceeds 63 bytes/);
	});

	test('a Row Identity Relation is projected with its Physical uuid column: Definition relations resolve row_identity, PostgreSQL has no FK and the Seed keeps the plain UUID value', () => {
		const STOCK = '00000000-0000-4000-8000-0000000000a2';
		const VERIFY = '00000000-0000-4000-8000-0000000000a3';
		const TARGET = '00000000-0000-4000-8000-0000000000c2';
		const STOCK_ROW = '00000000-0000-4000-8000-0000000000b2';
		const VERIFY_ROW = '00000000-0000-4000-8000-0000000000b3';
		const RELATION = '00000000-0000-4000-8000-0000000000f9';
		const base = authoring();
		const data: IBuildAuthoringData = {
			...base,
			tables: [
				...base.tables,
				createTableRegistryEntry({ uuid: STOCK, index: 1, schema: LogicalNamespace.Items, name: 'stock_config', columns: [], created_at: NOW }),
				createTableRegistryEntry({ uuid: VERIFY, index: 2, schema: LogicalNamespace.Items, name: 'stocks_verification', columns: [{ uuid: TARGET, index: 0, name: 'target', kind: TableColumnKind.Uuid, not_null: false, writable: true, searchable: false }], created_at: NOW }),
			],
			relations: [createRelationRegistryEntry({ uuid: RELATION, index: 0, name: 'verification_target', main_table: VERIFY, relations: [{ join_table: STOCK, main_column: { column_uuid: TARGET }, join_column: { row_identity: true }, relation_type: RelationType.Left }] }, undefined, () => new Date(NOW))],
			rawData: [...base.rawData, { table_uuid: STOCK, rows: [{ uuid: STOCK_ROW, values: {} }] }, { table_uuid: VERIFY, rows: [{ uuid: VERIFY_ROW, values: { [TARGET]: STOCK_ROW } }] }],
		};
		const config = configuration({ seed_data: { include: true, raw_data: { tables: [PLAYER, STOCK, VERIFY], exclude_rows: [] } } });
		const { result } = projectWebProgramApplicationOutput(data, config);
		const definition = JSON.parse(result.files.find(file => file.path === WEB_PROGRAM_DEFINITION_FILE)!.content);
		assert.deepStrictEqual(definition.relations, [{
			uuid: RELATION, index: 0, name: 'verification_target', main_table: VERIFY, created_at: NOW,
			relations: [{ join_table: STOCK, main_column: { column_uuid: TARGET, physical_column: 'target' }, join_column: { row_identity: true, physical_column: 'uuid' }, relation_type: 'left' }],
		}]);
		const pg = projectPostgresqlApplicationOutput(data, config).result;
		const init = pg.files.find(file => file.path === POSTGRESQL_INIT_FILE)!.content;
		assert.ok(init.includes('"items"."stocks_verification"') && !/FOREIGN KEY|REFERENCES/.test(init));
		const seed = pg.files.find(file => file.path === POSTGRESQL_SEED_FILE)!.content;
		assert.ok(seed.includes(`'${VERIFY_ROW}'`) && seed.includes(`'${STOCK_ROW}'`), seed);

		const invalid = { ...data, relations: [createRelationRegistryEntry({ uuid: RELATION, index: 0, name: 'verification_target', main_table: STOCK, relations: [{ join_table: PLAYER, main_column: { row_identity: true }, join_column: { column_uuid: FATIGUE }, relation_type: RelationType.Left }] }, undefined, () => new Date(NOW))] };
		assert.throws(() => projectWebProgramApplicationOutput(invalid, config), /join_column 'fatigue' \(kind double\) is joined with the Row Identity and must be kind uuid/);
	});

	suite('value conformance (31. Request Validation / 8. Date / Timestamp / 11. Usage)', () => {
		const STATUS = '00000000-0000-4000-8000-0000000000c3';
		const STATUS_ENUM = '00000000-0000-4000-8000-0000000000c7';
		function withEnum(enums = [createEnumRegistryEntry({ uuid: STATUS_ENUM, index: 0, name: 'status', values: [{ value: 'active', label: 'Active' }, { value: 'retired' }], created_at: NOW })]): IBuildAuthoringData {
			const base = authoring();
			const status = { uuid: STATUS, index: 1, name: 'status', kind: TableColumnKind.Enum, not_null: false, writable: true, searchable: false, enum: STATUS_ENUM };
			return { ...base, enums, tables: [createTableRegistryEntry({ ...base.tables[0], columns: [...base.tables[0].columns, status] })] };
		}
		const file = (data: IBuildAuthoringData, path: string) => projectWebProgramApplicationOutput(data, configuration()).result.files.find(f => f.path === path)!.content;

		test('the Application Definition carries each enum column\'s values[].value; other columns carry null', () => {
			const definition = JSON.parse(file(withEnum(), WEB_PROGRAM_DEFINITION_FILE));
			assert.deepStrictEqual(definition.tables[0].columns.map((c: { name: string; enumValues: unknown }) => [c.name, c.enumValues]), [['uuid', null], ['fatigue', null], ['status', ['active', 'retired']]]);
			assert.match(file(withEnum(), 'api/ApplicationDefinition.cs'), /IReadOnlyList<string>\? EnumValues, string\? ElementKind = null, bool Unique = false, string\? UniqueConstraint = null\)/);
		});

		test('Build Validation rejects an enum column whose enum_registry entry is missing', () => {
			assert.throws(() => projectWebProgramApplicationOutput(withEnum([]), configuration()), /build \(Registry Validate\): .*missing enum_registry entry/);
		});

		test('Request Validation rejects enum values outside the Definition, zone-less timestamps and dates with a time part', () => {
			const validation = file(withEnum(), 'api/RequestValidation.cs');
			assert.match(validation, /column\.Kind == "enum" && !\(column\.EnumValues \?\? \[\]\)\.Contains\(value\.GetString\(\)!, StringComparer\.Ordinal\)/);
			assert.ok(validation.includes(String.raw`TimestampPattern = new(@"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,7})?)?(Z|[+-]\d{2}:\d{2})$"`), 'timestamp requires an explicit offset');
			assert.ok(validation.includes(String.raw`DatePattern = new(@"^\d{4}-\d{2}-\d{2}$"`), 'date is yyyy-MM-dd only');
			assert.match(validation, /"date" => value\.ValueKind == JsonValueKind\.String && IsDate\(/);
			assert.match(validation, /"timestamp" => value\.ValueKind == JsonValueKind\.String && IsTimestamp\(/);
			assert.ok(!/DateOnly\.TryParse\(|DateTimeStyles\.Assume/.test(validation), 'no lenient parse / implicit zone');
		});

		test('TableRuntime stores timestamps as UTC and answers json / timestamp / date by Semantic Type', () => {
			const runtime = file(withEnum(), 'api/TableRuntime.cs');
			assert.match(runtime, /"timestamp" => new NpgsqlParameter \{ NpgsqlDbType = NpgsqlDbType\.TimestampTz, Value = DateTimeOffset\.Parse\(value\.GetString\(\)!, CultureInfo\.InvariantCulture, DateTimeStyles\.None\)\.UtcDateTime \}/);
			assert.match(runtime, /"date" => new NpgsqlParameter \{ NpgsqlDbType = NpgsqlDbType\.Date, Value = DateOnly\.ParseExact\(value\.GetString\(\)!, "yyyy-MM-dd"/);
			assert.match(runtime, /ResponseValue\.FromDatabase\(column\?\.Kind, column\?\.ElementKind, reader\.GetValue\(i\)\)/);
			assert.match(runtime, /\("json", string text\) => JsonDocument\.Parse\(text\)\.RootElement\.Clone\(\)/);
			assert.ok(runtime.includes(`"yyyy'-'MM'-'dd'T'HH':'mm':'ss.FFFFFFF'Z'"`));
			assert.match(runtime, /\("date", DateTime day\) => day\.ToString\("yyyy-MM-dd"/);
		});

		test('8. Array / Unique: the Definition carries elementKind / unique / uniqueConstraint; arrays are validated per element; a unique violation is 409', () => {
			const base = withEnum();
			const TAGS = '00000000-0000-4000-8000-0000000000c8';
			const CODE = '00000000-0000-4000-8000-0000000000c9';
			const data: IBuildAuthoringData = {
				...base, tables: [createTableRegistryEntry({
					...base.tables[0], columns: [...base.tables[0].columns,
					{ uuid: TAGS, index: 2, name: 'tags', kind: TableColumnKind.Array, element_kind: TableColumnKind.Enum, enum: STATUS_ENUM, not_null: false, writable: true, searchable: false },
					{ uuid: CODE, index: 3, name: 'code', kind: TableColumnKind.Text, unique: true, not_null: false, writable: true, searchable: false }],
				})],
			};
			const definition = JSON.parse(file(data, WEB_PROGRAM_DEFINITION_FILE));
			const columns = definition.tables[0].columns as { name: string; kind: string; elementKind: string | null; unique: boolean; uniqueConstraint: string | null; enumValues: string[] | null }[];
			assert.deepStrictEqual(columns.map(c => [c.name, c.kind, c.elementKind, c.unique, c.enumValues]), [
				['uuid', 'uuid', null, false, null], ['fatigue', 'double', null, false, null], ['status', 'enum', null, false, ['active', 'retired']],
				['tags', 'array', 'enum', false, ['active', 'retired']], ['code', 'text', null, true, null],
			]);
			const pg = projectPostgresqlApplicationOutput(data, configuration()).result;
			const init = pg.files.find(f => f.path === POSTGRESQL_INIT_FILE)!.content;
			const constraint = columns.find(c => c.name === 'code')!.uniqueConstraint!;
			assert.ok(/^uq_[a-z2-7]{52}$/.test(constraint) && init.includes(`ADD CONSTRAINT "${constraint}" UNIQUE ("code");`), 'uniqueConstraint names the DDL UNIQUE constraint');
			assert.ok(columns.filter(c => c.name !== 'code').every(c => c.uniqueConstraint === null));

			const validation = file(data, 'api/RequestValidation.cs');
			assert.ok(validation.includes('value.ValueKind != JsonValueKind.Array || !value.EnumerateArray().All(item => IsValid(column.ElementKind ?? "", item, allowNull: false))'), 'array: JSON array, every element valid, no null element');
			assert.ok(validation.includes('column.ElementKind == "enum" && value.EnumerateArray().Any(item => !(column.EnumValues ?? []).Contains(item.GetString()!, StringComparer.Ordinal))'));
			assert.ok(validation.includes('table.Columns.FirstOrDefault(c => c.Unique && c.UniqueConstraint == constraint)'));
			const runtime = file(data, 'api/TableRuntime.cs');
			assert.ok(runtime.includes('"array" => ArrayParameter(column.ElementKind, value)') && runtime.includes('NpgsqlDbType.Array | NpgsqlDbType.TimestampTz'));
			assert.ok(runtime.includes('kind == "array" && value is Array items ? items.Cast<object>().Select(item => FromDatabase(elementKind, item)).ToArray()'));
			const program = file(data, 'api/Program.cs');
			assert.strictEqual(program.split('e.SqlState == PostgresErrorCodes.UniqueViolation && RequestValidation.UniqueViolation(t, e.ConstraintName) is { } conflict').length, 3, 'POST and PUT map a unique violation');
			assert.ok(program.includes('Results.ValidationProblem(conflict, statusCode: StatusCodes.Status409Conflict'));
		});
	});

	suite('Application Definition Registry Projection (31.)', () => {
		const STOCK = '00000000-0000-4000-8000-0000000000a2';
		const VERIFY = '00000000-0000-4000-8000-0000000000a3';
		const TARGET = '00000000-0000-4000-8000-0000000000c2';
		const RELATION = '00000000-0000-4000-8000-0000000000f9';
		const STATUS = '00000000-0000-4000-8000-0000000000c3';
		const STATUS_ENUM = '00000000-0000-4000-8000-0000000000c7';
		const TAGS = '00000000-0000-4000-8000-0000000000c8';
		const CODE = '00000000-0000-4000-8000-0000000000c9';
		const now = () => new Date(NOW);
		const sha1 = (text: string) => { const hash = new StringSHA1(); hash.update(text); return hash.digest(); };
		const definitionFile = (data: IBuildAuthoringData) => projectWebProgramApplicationOutput(data, configuration()).result.files.find(f => f.path === WEB_PROGRAM_DEFINITION_FILE)!.content;
		/** The existing build fixtures: `authoring()` and enum / array of enum / unique / logs / Row Identity Relation. */
		function rich(): IBuildAuthoringData {
			const base = authoring();
			const player = base.tables[0];
			return {
				...base,
				enums: [createEnumRegistryEntry({ uuid: STATUS_ENUM, index: 0, name: 'status', values: [{ value: 'active', label: 'Active' }, { value: 'retired' }], created_at: NOW })],
				tables: [
					createTableRegistryEntry({
						...player, columns: [...player.columns,
						{ uuid: STATUS, index: 1, name: 'status', kind: TableColumnKind.Enum, not_null: false, writable: true, searchable: false, enum: STATUS_ENUM },
						{ uuid: TAGS, index: 2, name: 'tags', kind: TableColumnKind.Array, element_kind: TableColumnKind.Enum, enum: STATUS_ENUM, not_null: false, writable: true, searchable: false },
						{ uuid: CODE, index: 3, name: 'code', kind: TableColumnKind.Text, unique: true, not_null: false, writable: true, searchable: false }],
					}),
					createTableRegistryEntry({ uuid: STOCK, index: 1, schema: LogicalNamespace.Items, name: 'stock_config', columns: [], created_at: NOW }),
					createTableRegistryEntry({ uuid: VERIFY, index: 2, schema: LogicalNamespace.Logs, name: 'stocks_verification', columns: [{ uuid: TARGET, index: 0, name: 'target', kind: TableColumnKind.Uuid, not_null: false, writable: true, searchable: false }], created_at: NOW }),
				],
				relations: [createRelationRegistryEntry({ uuid: RELATION, index: 0, name: 'verification_target', main_table: VERIFY, relations: [{ join_table: STOCK, main_column: { column_uuid: TARGET }, join_column: { row_identity: true }, relation_type: RelationType.Left }] }, undefined, now)],
			};
		}

		test('the existing keys (tables / relations / functions / renderers / bindings) are byte-identical to the output before the change; registry then assets are the added last keys', () => {
			// SHA-1 of application.definition.json produced by the Build before `registry` was added, for the same fixtures
			// (their bindings declare execution.contexts [backend] since build.primitive-library-integration).
			const before: [IBuildAuthoringData, string][] = [[authoring(), '32a891c3083aea42570ebd29d90ecd7b8792d561'], [rich(), 'ee78138a150498777dd8fee1cf1ed3a1eb786082']];
			for (const [data, expected] of before) {
				const content = definitionFile(data);
				const at = content.indexOf(',\n\t"registry": {');
				// build.asset-manifest appends the additive key `assets` after `registry` (31. Asset Resource Integration).
				const assets = content.indexOf(',\n\t"assets": ');
				assert.ok(at > 0 && assets > at && content.slice(assets).endsWith('\n}\n'), 'registry then assets are the last keys');
				assert.strictEqual(sha1(`${content.slice(0, at)}\n}\n`), expected);
				assert.deepStrictEqual(Object.keys(JSON.parse(content)), ['tables', 'relations', 'functions', 'renderers', 'bindings', 'registry', 'assets']);
			}
		});

		test('generated API (Request Validation / Definition loader / Runtime) is unchanged and reads only the existing keys', () => {
			// SHA-1 of the generated C# files before the change, for the rich fixture (Program.cs / FunctionRuntime.cs: as changed by
			// build.primitive-library-integration, Core Primitives resolved from the Primitive Library; ApplicationDefinition.cs / Program.cs:
			// as changed by build.generated-runtime-integration, Definition Root for the backend Runtime Load and the runtime endpoints;
			// Program.cs: as changed by build.asset-web-integration, IAssetResolver registered in DI and created before any endpoint).
			const files = projectWebProgramApplicationOutput(rich(), configuration()).result.files;
			const hashes = Object.fromEntries(['api/ApplicationDefinition.cs', 'api/RequestValidation.cs', 'api/TableRuntime.cs', 'api/Program.cs', 'api/FunctionRuntime.cs'].map(path => [path, sha1(files.find(f => f.path === path)!.content)]));
			assert.deepStrictEqual(hashes, {
				'api/ApplicationDefinition.cs': '6eeb0a37685bb3477f0358e2d69e648fa9492f25',
				'api/RequestValidation.cs': 'd736c80f7de0f14ef52ebf52b6e9ddd7109c499f',
				'api/TableRuntime.cs': 'd85dd2c1662f1569b0d4248ad52ecbc98056d527',
				'api/Program.cs': '62d9b8aad20f9a96b10eed6da0c4990385ad9a63', // library.host-storage-build-integration: composition of the Host / Storage Libraries
				'api/FunctionRuntime.cs': '900a45c2486b172a9115e71f7e54efa6d49e1c32',
			});
			// The UI copy of the Definition (ui/application.definition.json, 31. Generated Function Runtime) is the same file.
			assert.ok(files.filter(f => f.path !== WEB_PROGRAM_DEFINITION_FILE && f.path !== 'ui/application.definition.json').every(f => !/"registry"/.test(f.content)));
			assert.strictEqual(files.find(f => f.path === 'ui/application.definition.json')?.content, files.find(f => f.path === WEB_PROGRAM_DEFINITION_FILE)?.content);
		});

		test('round trip: the Registry rebuilt from definition.registry equals the source Registry field by field (every kind / flag / enum / relation form)', () => {
			const T = '00000000-0000-4000-8000-0000000002a1';
			const U = '00000000-0000-4000-8000-0000000002a2';
			const E = '00000000-0000-4000-8000-0000000002e1';
			const ref = '00000000-0000-4000-8000-0000000002c0';
			const joinRef = '00000000-0000-4000-8000-0000000002c1';
			const scalarKinds = tableColumnKinds.filter(kind => kind !== TableColumnKind.Enum && kind !== TableColumnKind.Array);
			const id = (n: number) => `00000000-0000-4000-8000-0000000002${(0xd0 + n).toString(16)}`;
			const columns = [
				...scalarKinds.map((kind, i) => ({ uuid: id(i), index: i, name: `c_${kind}`, label: i % 2 ? `Label ${kind}` : undefined, kind, not_null: i % 2 === 0, writable: i % 3 !== 0, searchable: i % 2 === 1, unique: kind !== TableColumnKind.Json && i % 2 === 0 })),
				{ uuid: id(20), index: 20, name: 'c_enum', kind: TableColumnKind.Enum, enum: E, not_null: true, writable: true, searchable: true },
				...[TableColumnKind.Uuid, TableColumnKind.Text, TableColumnKind.Int, TableColumnKind.Double, TableColumnKind.Bool, TableColumnKind.Date, TableColumnKind.Timestamp].map((element_kind, i) => ({ uuid: id(30 + i), index: 30 + i, name: `a_${element_kind}`, kind: TableColumnKind.Array, element_kind, not_null: false, writable: true, searchable: false })),
				{ uuid: id(40), index: 40, name: 'a_enum', label: 'Enum list', kind: TableColumnKind.Array, element_kind: TableColumnKind.Enum, enum: E, not_null: false, writable: true, searchable: false },
				{ uuid: ref, index: 41, name: 'ref', kind: TableColumnKind.Uuid, not_null: false, writable: true, searchable: false },
			];
			const base = authoring();
			const data: IBuildAuthoringData = {
				...base,
				enums: [...base.enums, createEnumRegistryEntry({ uuid: E, index: 0, name: 'grade', label: 'Grade', values: [{ value: 's', label: 'S' }, { value: 'a' }, { value: 'b', label: '' }], group_tags: ['quality', 'core'], created_at: NOW })],
				tables: [...base.tables,
				createTableRegistryEntry({ uuid: T, index: 1, schema: LogicalNamespace.Items, name: 'everything', label: 'Everything', columns, created_at: NOW }),
				createTableRegistryEntry({ uuid: U, index: 2, schema: LogicalNamespace.Logs, name: 'events', columns: [{ uuid: joinRef, index: 0, name: 'source', kind: TableColumnKind.Uuid, not_null: false, writable: true, searchable: false }], created_at: NOW })],
				relations: [
					createRelationRegistryEntry({ uuid: '00000000-0000-4000-8000-0000000002f1', index: 0, name: 'rel', label: 'Rel', main_table: T, relations: relationTypesFixture(T, U, ref, joinRef) }, undefined, now),
					createRelationRegistryEntry({ uuid: '00000000-0000-4000-8000-0000000002f2', index: 1, name: 'empty', main_table: U, relations: [] }, undefined, now),
				],
			};
			const registry: IApplicationDefinitionRegistry = JSON.parse(definitionFile(data)).registry;
			const rebuilt = {
				tables: registry.tables.map(table => createTableRegistryEntry(table)),
				enums: registry.enums.map(entry => createEnumRegistryEntry(entry)),
				relations: registry.relations.map(entry => createRelationRegistryEntry(entry)),
			};
			assert.deepStrictEqual(rebuilt, { tables: data.tables, enums: data.enums, relations: data.relations });
		});

		function relationTypesFixture(main: string, join: string, ref: string, joinRef: string) {
			return [
				{ join_table: join, main_column: { column_uuid: ref }, join_column: { row_identity: true as const }, relation_type: RelationType.Inner },
				{ join_table: join, main_column: { row_identity: true as const }, join_column: { column_uuid: joinRef }, relation_type: RelationType.Left },
				{ join_table: main, main_column: { column_uuid: ref }, join_column: { column_uuid: ref }, relation_type: RelationType.Right },
				{ join_table: join, main_column: { column_uuid: ref }, join_column: { row_identity: true as const }, relation_type: RelationType.Full },
			];
		}
	});
});
