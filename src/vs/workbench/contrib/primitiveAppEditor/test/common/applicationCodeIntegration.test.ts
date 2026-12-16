/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Application Code Integration (build.application-code-integration)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Application Code Integration, Build Target Filter)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { BuildExportConfigurationModel, IBuildExportPlanFile, isBuildExportApplicationCodeFile } from '../../common/buildExportConfiguration.js';
import { IBuildExportFileSystem, writeBuildExport } from '../../common/buildExportWriter.js';
import { BuildValidationError, BuildValidationStage, IBuildAuthoringData, POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE } from '../../common/buildValidation.js';
import { BUILTIN_DEPLOY_TEMPLATE_ID, createDeployTemplateRegistry, projectDeployScaffold } from '../../common/deployProjection.js';
import { createFunctionBindingEntry } from '../../common/functionBinding.js';
import { createFunctionPrimitiveExecutorCatalog, linearDefinition, toFunctionRegistryEntryInput } from '../../common/functionPrimitive.js';
import { createFunctionRegistryEntry } from '../../common/functionRegistry.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { createRendererBindingEntry, createRendererRegistryEntry } from '../../common/rendererRegistry.js';
import { createTableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';
import { ApplicationCodeKind, mapApplicationCodePath, projectWebProgramApplicationOutput } from '../../common/webProgramProjection.js';

const PLAYER = '00000000-0000-4000-8000-0000000000a1';
const FATIGUE = '00000000-0000-4000-8000-0000000000c1';
const ROW1 = '00000000-0000-4000-8000-0000000000b1';
const FN = '00000000-0000-4000-8000-0000000000f1';
const BIND = '00000000-0000-4000-8000-0000000000d1';
const RENDERER = '00000000-0000-4000-8000-0000000000e1';
const RBIND = '00000000-0000-4000-8000-0000000000e2';
const NOW = '2026-10-18T00:00:00.000Z';

/** The sample Application: a C# Application Function + Module endpoint and a Next.js page / renderer, as hand-written Working Directory files. */
export const SAMPLE_WORKING_DIRECTORY: Readonly<Record<string, string>> = {
	'functions/linear.ts': 'export {};\n',
	'functions/Inventory/LinearFunction.cs': `using System.Text.Json;
using PrimitiveApplication.Api;

namespace Sample.Inventory;

public sealed class LinearFunction : IApplicationFunction
{
	public string Executor => "Linear";

	public Task<JsonElement> InvokeAsync(FunctionInvocation invocation, CancellationToken cancellation) =>
		Task.FromResult(JsonSerializer.SerializeToElement(new { handledBy = "application", input = invocation.Input }));
}
`,
	'functions/Inventory/InventoryModule.cs': `using PrimitiveApplication.Api;

namespace Sample.Inventory;

public sealed class InventoryClock
{
	public string Now() => "application-clock";
}

public sealed class InventoryModule : IApplicationModule
{
	public void ConfigureServices(IServiceCollection services, IConfiguration configuration) => services.AddSingleton<InventoryClock>();

	public void MapEndpoints(IEndpointRouteBuilder endpoints) =>
		endpoints.MapGet("/api/application/inventory", (InventoryClock clock) => Results.Ok(new { module = "inventory", clock = clock.Now() }));
}
`,
	'functions/ui/app/inventory/page.tsx': `export default function InventoryPage() {
	return <main><h1>Inventory</h1></main>;
}
`,
	'functions/ui/application/renderers.tsx': `import type { RendererComponent } from '../lib/renderers';

export const rendererComponents: Record<string, RendererComponent> = {
	Badge: ({ values }) => <strong>{String(values['value'] ?? '')}</strong>,
};
`,
	'functions/function.json': '{}\n',
	'scripts/import.sh': '#!/bin/sh\necho import\n',
	'config/inventory.json': '{ "threshold": 3 }\n',
};

function authoring(paths: readonly string[] = Object.keys(SAMPLE_WORKING_DIRECTORY)): IBuildAuthoringData {
	const column = { uuid: FATIGUE, index: 0, name: 'fatigue', kind: TableColumnKind.Double, not_null: false, writable: true, searchable: true };
	const player = createTableRegistryEntry({ uuid: PLAYER, index: 0, schema: LogicalNamespace.Items, name: 'player', columns: [column], created_at: NOW });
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
		workingDirectoryPaths: [...paths].sort(),
		executorCatalog: createFunctionPrimitiveExecutorCatalog(),
	};
}

function configuration(include: { functions?: string[]; scripts?: string[]; config?: string[] } = {}): Record<string, unknown> {
	const paths = Object.keys(SAMPLE_WORKING_DIRECTORY);
	return {
		build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT,
		runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
		seed_data: { include: true, raw_data: { tables: [PLAYER], exclude_rows: [] } },
		include: {
			assets: [],
			functions: include.functions ?? paths.filter(path => path.startsWith('functions/')),
			scripts: include.scripts ?? paths.filter(path => path.startsWith('scripts/')),
			config: include.config ?? paths.filter(path => path.startsWith('config/')),
		},
		output_path: 'build/output',
	};
}

/** In-memory Working Directory: records every write / copy target so a test can prove the sources are only read. */
class WorkingDirectory implements IBuildExportFileSystem {
	readonly files = new Map<string, string>();
	readonly touched: string[] = [];
	constructor(files: Readonly<Record<string, string>>) {
		for (const [path, content] of Object.entries(files)) {
			this.files.set(path, content);
		}
	}
	async exists(path: string): Promise<boolean> { return this.files.has(path); }
	async write(path: string, content: string): Promise<void> { this.files.set(path, content); this.touched.push(path); }
	async writeBytes(path: string, bytes: Uint8Array): Promise<void> { this.files.set(path, new TextDecoder().decode(bytes)); this.touched.push(path); }
	async copy(source: string, target: string): Promise<void> {
		const content = this.files.get(source);
		if (content === undefined) {
			throw new Error(`no such file: ${source}`);
		}
		this.files.set(target, content);
		this.touched.push(target);
	}
	outputFiles(): string[] {
		return [...this.files.keys()].filter(path => path.startsWith('build/output/')).map(path => path.slice('build/output/'.length));
	}
}

function file(files: readonly { readonly path: string; readonly content: string }[], path: string): string {
	const found = files.find(candidate => candidate.path === path);
	assert.ok(found, `generated file ${path}`);
	return found.content;
}

function rejectsAt(run: () => unknown, pattern: RegExp): void {
	// Caught explicitly: the browser unit test assert shim cannot take an arrow function as a throws validator.
	let rejected: unknown;
	try {
		run();
	} catch (error) {
		rejected = error;
	}
	assert.ok(rejected instanceof BuildValidationError, `expected a BuildValidationError, got ${String(rejected)}`);
	assert.strictEqual(rejected.stage, BuildValidationStage.BuildConfiguration);
	assert.match(rejected.message, pattern);
}

suite('Primitive App Editor - Application Code Integration', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('output paths derive deterministically from the Working Directory relative path', () => {
		assert.strictEqual(mapApplicationCodePath(ApplicationCodeKind.Functions, 'functions/Inventory/LinearFunction.cs'), 'api/Application/Inventory/LinearFunction.cs');
		assert.strictEqual(mapApplicationCodePath(ApplicationCodeKind.Functions, 'functions/ui/app/inventory/page.tsx'), 'ui/app/inventory/page.tsx');
		assert.strictEqual(mapApplicationCodePath(ApplicationCodeKind.Functions, 'functions/ui/Server.cs'), 'ui/Server.cs', 'the Next.js area wins over the C# rule');
		assert.strictEqual(mapApplicationCodePath(ApplicationCodeKind.Functions, 'functions/linear.ts'), 'application/functions/linear.ts');
		assert.strictEqual(mapApplicationCodePath(ApplicationCodeKind.Scripts, 'scripts/import.sh'), 'application/scripts/import.sh');
		assert.strictEqual(mapApplicationCodePath(ApplicationCodeKind.Config, 'config/inventory.json'), 'application/config/inventory.json');
	});

	test('every content selected by include.functions / scripts / config reaches the Application Output; unselected content does not', () => {
		const { output, result } = projectWebProgramApplicationOutput(authoring(), configuration());
		assert.deepStrictEqual(result.application.map(entry => [entry.path, entry.source]), [
			['api/Application/Inventory/InventoryModule.cs', 'functions/Inventory/InventoryModule.cs'],
			['api/Application/Inventory/LinearFunction.cs', 'functions/Inventory/LinearFunction.cs'],
			['application/config/inventory.json', 'config/inventory.json'],
			['application/functions/function.json', 'functions/function.json'],
			['application/functions/linear.ts', 'functions/linear.ts'],
			['application/scripts/import.sh', 'scripts/import.sh'],
			['ui/app/inventory/page.tsx', 'functions/ui/app/inventory/page.tsx'],
			['ui/application/renderers.tsx', 'functions/ui/application/renderers.tsx'],
		]);
		const selected = [...output.program.functions, ...output.program.scripts, ...output.program.config].sort();
		assert.deepStrictEqual(result.application.map(entry => entry.source).sort(), selected, 'no Build Target Filter selection is dropped');

		const narrowed = projectWebProgramApplicationOutput(authoring(), configuration({ functions: ['functions/linear.ts'], scripts: [], config: [] })).result;
		assert.deepStrictEqual(narrowed.application.map(entry => entry.source), ['functions/linear.ts']);
		assert.ok(!file(narrowed.files, 'ui/lib/application.ts').includes('../application/renderers'), 'no registration module is imported when none is included');
	});

	test('the generated C# API discovers Application Modules and Functions without editing a generated file', () => {
		const { result } = projectWebProgramApplicationOutput(authoring(), configuration());
		const module = file(result.files, 'api/ApplicationModule.cs');
		assert.match(module, /public interface IApplicationModule/);
		assert.match(module, /void ConfigureServices\(IServiceCollection services, IConfiguration configuration\) \{ \}/);
		assert.match(module, /void MapEndpoints\(IEndpointRouteBuilder endpoints\) \{ \}/);
		assert.match(module, /services\.AddSingleton\(typeof\(IApplicationFunction\), type\)/);
		assert.match(module, /OrderBy\(type => type\.FullName, StringComparer\.Ordinal\)/);
		const program = file(result.files, 'api/Program.cs');
		assert.match(program, /ApplicationModules\.Discover\(applicationAssembly\)/);
		assert.match(program, /ApplicationModules\.AddApplicationFunctions\(builder\.Services, applicationAssembly\)/);
		assert.match(program, /module\.ConfigureServices\(builder\.Services, builder\.Configuration\)/);
		assert.ok(program.indexOf('module.MapEndpoints(app)') < program.indexOf('app.Run()'));
		assert.match(file(result.files, 'api/FunctionRuntime.cs'), /public interface IApplicationFunction/);
		assert.ok(!file(result.files, 'api/PrimitiveApplication.Api.csproj').includes('Compile Remove'), 'api/Application/**/*.cs is compiled by the default SDK glob');
	});

	test('Authentication / Authorization Extension: Module services before build, CORS -> authentication -> authorization -> endpoints, no auth metadata on generated endpoints', () => {
		const { result } = projectWebProgramApplicationOutput(authoring(), configuration());
		const program = file(result.files, 'api/Program.cs');
		const at = (text: string) => { const index = program.indexOf(text); assert.ok(index >= 0, `missing '${text}'`); return index; };
		// Application Module service registration runs before the generated application is built.
		assert.ok(at('module.ConfigureServices(builder.Services, builder.Configuration)') < at('var app = builder.Build();'));
		// Middleware order: CORS -> authentication -> authorization -> endpoints (preflight answered before authorization).
		assert.ok(at('var app = builder.Build();') < at('app.UseCors();'));
		assert.ok(at('app.UseCors();') < at('app.UseAuthentication();'));
		assert.ok(at('app.UseAuthentication();') < at('app.UseAuthorization();'));
		assert.ok(at('app.UseAuthorization();') < at('app.MapGet("/api/definition"'));
		assert.ok(at('app.UseAuthorization();') < at('module.MapEndpoints(app)'));
		assert.strictEqual(program.match(/app\.Use(Cors|Authentication|Authorization)\(/g)?.length, 3, 'each middleware once');
		// Core selects no scheme / policy: only the framework services the pipeline needs are registered.
		assert.match(program, /builder\.Services\.AddAuthentication\(\);/);
		assert.match(program, /builder\.Services\.AddAuthorization\(\);/);
		const code = program.split('\n').filter(line => !line.trimStart().startsWith('//')).join('\n');
		for (const forbidden of [/AllowAnonymous/, /RequireAuthorization/, /\[Authorize/, /FallbackPolicy\s*=/, /DefaultScheme/, /AddAuthentication\([^)]/, /AddAuthorization\([^)]/, /\.Add(JwtBearer|Cookie|BearerToken|Negotiate|OpenIdConnect)\(/]) {
			assert.doesNotMatch(code, forbidden);
		}
	});

	test('the generated Next.js UI routes Application pages; Application rendererComponents are Application Renderers and a Core executor registration is rejected (no precedence)', () => {
		const { result } = projectWebProgramApplicationOutput(authoring(), configuration());
		const application = file(result.files, 'ui/lib/application.ts');
		assert.match(application, /import \{ rendererComponents as registered \} from '\.\.\/application\/renderers';/);
		assert.match(application, /export const applicationRendererComponents: Readonly<Record<string, RendererComponent>> = registered;/);
		assert.match(application, /export const applicationRoutes: readonly string\[\] = \["\/inventory"\];/);
		const page = file(result.files, 'ui/app/page.tsx');
		assert.match(page, /applicationRoutes\.map/);
		assert.match(page, /<RendererCanvas host=\{host\} \/>/);
		// 31. Renderer Library Integration: no Application precedence over Core, no GenericRenderer fallback.
		const renderers = file(result.files, 'ui/lib/renderers.tsx');
		assert.ok(renderers.includes('const conflicts = registered.filter(executor => coreRendererExecutors.includes(executor));'));
		assert.ok(renderers.includes('throw new RendererRegistrationError(conflicts);'));
		assert.ok(!/GenericRenderer|JSON\.stringify\(values/.test(renderers + page));
	});

	test('an Application path colliding with a generated file is rejected by Build Validation; nothing is overwritten', () => {
		for (const [source, generated] of [
			['functions/ui/app/page.tsx', 'ui/app/page.tsx'],
			['functions/ui/lib/api.ts', 'ui/lib/api.ts'],
			['functions/ui/lib/application.ts', 'ui/lib/application.ts'],
			['functions/ui/APP/Page.tsx', 'ui/app/page.tsx'],
			['functions/ui/package.json', 'ui/package.json'],
		] as const) {
			const paths = [...Object.keys(SAMPLE_WORKING_DIRECTORY), source];
			rejectsAt(() => projectWebProgramApplicationOutput(authoring(paths), configuration({ functions: ['functions/linear.ts', source] })), new RegExp(`collides with the generated file '${generated.replace(/[.]/g, '\\.')}'`));
		}
		const registry = createDeployTemplateRegistry([]);
		const dockerfile = [...Object.keys(SAMPLE_WORKING_DIRECTORY), 'functions/ui/Dockerfile'];
		rejectsAt(() => projectDeployScaffold(authoring(dockerfile), { ...configuration({ functions: ['functions/linear.ts', 'functions/ui/Dockerfile'] }), deploy: { template_id: BUILTIN_DEPLOY_TEMPLATE_ID, host: 'linux' } }, registry), /collides with the generated file 'ui\/Dockerfile'/);
	});

	test('Build / Export copies Application code from the Working Directory; re-Export re-integrates it and never modifies the source', async () => {
		const workingDirectory = new WorkingDirectory(SAMPLE_WORKING_DIRECTORY);
		const model = new BuildExportConfigurationModel(authoring(), createDeployTemplateRegistry([]));
		model.selectTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);

		const first = model.preview(workingDirectory.outputFiles());
		assert.ok(first.valid, first.report.diagnostics.join('\n'));
		const copies = first.plan.filter(isBuildExportApplicationCodeFile);
		assert.deepStrictEqual(copies.map(copy => copy.source).sort(), Object.keys(SAMPLE_WORKING_DIRECTORY).sort(), 'every Included content is in the plan');
		await writeBuildExport(first.plan, workingDirectory, () => { });
		for (const [source, content] of Object.entries(SAMPLE_WORKING_DIRECTORY)) {
			assert.strictEqual(workingDirectory.files.get(source), content, `${source} is unchanged`);
		}
		assert.ok(workingDirectory.touched.every(path => path.startsWith('build/output/')), 'only build/ is written');
		assert.strictEqual(workingDirectory.files.get('build/output/api/Application/Inventory/LinearFunction.cs'), SAMPLE_WORKING_DIRECTORY['functions/Inventory/LinearFunction.cs']);
		assert.strictEqual(workingDirectory.files.get('build/output/ui/app/inventory/page.tsx'), SAMPLE_WORKING_DIRECTORY['functions/ui/app/inventory/page.tsx']);

		// The Working Directory stays the Authority: an edit there is picked up by the re-Export, which keeps every Application file.
		const edited = SAMPLE_WORKING_DIRECTORY['functions/ui/app/inventory/page.tsx'].replace('Inventory</h1>', 'Inventory v2</h1>');
		workingDirectory.files.set('functions/ui/app/inventory/page.tsx', edited);
		workingDirectory.touched.length = 0;
		const second = model.preview(workingDirectory.outputFiles());
		assert.ok(second.valid, second.report.diagnostics.join('\n'));
		assert.deepStrictEqual(second.plan.filter(isBuildExportApplicationCodeFile), copies, 'the same Application files are re-integrated');
		await writeBuildExport(second.plan, workingDirectory, () => { });
		assert.strictEqual(workingDirectory.files.get('build/output/ui/app/inventory/page.tsx'), edited);
		for (const copy of copies) {
			assert.strictEqual(workingDirectory.files.get(copy.path), workingDirectory.files.get(copy.source), `${copy.path} is kept after re-Export`);
		}
		assert.ok(workingDirectory.touched.every(path => path.startsWith('build/output/')));
		assert.ok(second.plan.some(entry => entry.scaffold && entry.path === 'build/output/compose-001.yml'), 'Scaffold still never overwrites on re-Export');
	});

	test('the writer refuses an Application code source inside build/', async () => {
		const workingDirectory = new WorkingDirectory({ 'build/output/x.cs': 'x' });
		const plan: IBuildExportPlanFile[] = [{ path: 'build/output/api/Application/x.cs', source: 'build/output/x.cs', scaffold: false }];
		await assert.rejects(() => writeBuildExport(plan, workingDirectory, () => { }), /outside the build directory/);
		assert.strictEqual(workingDirectory.touched.length, 0);
	});

	test('Application Code Integration is deterministic', () => {
		const a = projectWebProgramApplicationOutput(authoring(), configuration()).result;
		const b = projectWebProgramApplicationOutput(authoring([...Object.keys(SAMPLE_WORKING_DIRECTORY)].reverse()), configuration()).result;
		assert.deepStrictEqual(a, b);
	});
});
