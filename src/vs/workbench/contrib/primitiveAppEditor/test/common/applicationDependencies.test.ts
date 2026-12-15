/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Application Dependency Declaration (build.application-dependency-declaration)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Application Dependency Declaration, Build Validation)
 *  docs/primitive-app-editor/Editor UI.md (13. Export / Build Configuration)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import {
	APPLICATION_DEPENDENCIES_FILE, ApplicationDependencyDeclarationError, DependencyOrigin, EMPTY_DEPENDENCY_SET, IDependencySet, isNpmPackageName, isNuGetPackageId,
	NpmDependencySection, parseApplicationDependencyDeclaration, WEB_PROGRAM_GENERATED_DEPENDENCIES,
} from '../../common/applicationDependencies.js';
import { BuildExportConfigurationModel, dependencySurfaceNodes, IBuildSurfaceNode, isBuildExportApplicationCodeFile } from '../../common/buildExportConfiguration.js';
import { IBuildExportFileSystem, writeBuildExport } from '../../common/buildExportWriter.js';
import { BuildValidationError, BuildValidationStage, IBuildAuthoringData, POSTGRESQL_WEB_APPLICATION_OUTPUT, POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE } from '../../common/buildValidation.js';
import { BUILTIN_DEPLOY_TEMPLATE_ID, createDeployTemplateRegistry } from '../../common/deployProjection.js';
import { createFunctionPrimitiveExecutorCatalog } from '../../common/functionPrimitive.js';
import { LogicalNamespace } from '../../common/projectSqlite.js';
import { createTableRegistryEntry, TableColumnKind } from '../../common/tableRegistry.js';
import { projectWebProgramApplicationOutput } from '../../common/webProgramProjection.js';

const ITEM = '00000000-0000-4000-8000-0000000000a1';
const NAME = '00000000-0000-4000-8000-0000000000c1';
const ROW1 = '00000000-0000-4000-8000-0000000000b1';
const NOW = '2026-12-09T00:00:00.000Z';
const CSPROJ = 'api/PrimitiveApplication.Api.csproj';
const PACKAGE_JSON = 'ui/package.json';

/** Fixture package names do not assume a real package and never equal a generated dependency. */
const DECLARATION = `{
	"nuget": { "Fixture.Zeta": "2.0.0-beta.1", "fixture.alpha": "1.2.3.4" },
	"npm": {
		"dependencies": { "fixture-zeta": "3.0.0", "@fixture/alpha": "1.0.0-rc.1+build.5" },
		"devDependencies": { "fixture-dev": "0.1.0" }
	}
}
`;

/** The generated package.json before this Bundle: the generated dependency notation must stay byte-identical. */
const GENERATED_PACKAGE_JSON = `${JSON.stringify({
	name: 'primitive-application-ui',
	private: true,
	scripts: { dev: 'next dev', build: 'next build', start: 'next start' },
	dependencies: { next: '14.2.5', react: '18.3.1', 'react-dom': '18.3.1' },
	devDependencies: { '@types/node': '20.14.10', '@types/react': '18.3.3', typescript: '5.5.3' },
}, null, '\t')}\n`;

function parse(text: string, generated: IDependencySet = WEB_PROGRAM_GENERATED_DEPENDENCIES): IDependencySet {
	return parseApplicationDependencyDeclaration(text, generated);
}

function rejection(run: () => unknown): ApplicationDependencyDeclarationError {
	// Caught explicitly: the browser unit test assert shim cannot take an arrow function as a throws validator.
	let rejected: unknown;
	try {
		run();
	} catch (error) {
		rejected = error;
	}
	assert.ok(rejected instanceof ApplicationDependencyDeclarationError, `expected an ApplicationDependencyDeclarationError, got ${String(rejected)}`);
	return rejected;
}

function rejects(text: string, key: string | undefined, reason: RegExp): void {
	const error = rejection(() => parse(text));
	assert.strictEqual(error.key, key, `key of ${text}`);
	assert.match(error.reason, reason);
	assert.ok(error.message.startsWith(`${APPLICATION_DEPENDENCIES_FILE}`), 'the message names the file path');
	if (key !== undefined) {
		assert.ok(error.message.includes(`key '${key}'`), 'the message names the key');
	}
}

function nuget(entries: Record<string, string>): string {
	return JSON.stringify({ nuget: entries });
}

function npm(section: 'dependencies' | 'devDependencies', entries: Record<string, string>): string {
	return JSON.stringify({ npm: { [section]: entries } });
}

const WORKING_DIRECTORY: Readonly<Record<string, string>> = {
	'functions/linear.ts': 'export {};\n',
	'config/inventory.json': '{ "threshold": 3 }\n',
	[APPLICATION_DEPENDENCIES_FILE]: DECLARATION,
};

function authoring(files: Readonly<Record<string, string>> = WORKING_DIRECTORY): IBuildAuthoringData {
	const column = { uuid: NAME, index: 0, name: 'name', kind: TableColumnKind.Text, not_null: false, writable: true, searchable: true };
	return {
		enums: [],
		tables: [createTableRegistryEntry({ uuid: ITEM, index: 0, schema: LogicalNamespace.Items, name: 'item', columns: [column], created_at: NOW })],
		relations: [],
		functions: [],
		bindings: [],
		dependencies: [],
		renderers: [],
		rendererBindings: [],
		assets: [],
		rawData: [{ table_uuid: ITEM, rows: [{ uuid: ROW1, values: { [NAME]: 'one' } }] }],
		workingDirectoryPaths: Object.keys(files).sort(),
		applicationDependencyDeclaration: files[APPLICATION_DEPENDENCIES_FILE],
		executorCatalog: createFunctionPrimitiveExecutorCatalog(),
	};
}

function configuration(config: readonly string[] = ['config/inventory.json', APPLICATION_DEPENDENCIES_FILE]): Record<string, unknown> {
	return {
		build_target: POSTGRESQL_WEB_APPLICATION_OUTPUT,
		runtime_storage_target: POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE,
		seed_data: { include: true, raw_data: { tables: [ITEM], exclude_rows: [] } },
		include: { assets: [], functions: ['functions/linear.ts'], scripts: [], config: [...config] },
		output_path: 'build/output',
	};
}

function generatedFile(files: readonly { readonly path: string; readonly content: string }[], path: string): string {
	const found = files.find(candidate => candidate.path === path);
	assert.ok(found, `generated file ${path}`);
	return found.content;
}

function packageReferences(csproj: string): string[] {
	return csproj.split('\n').filter(line => line.includes('<PackageReference')).map(line => line.trim());
}

/** In-memory Working Directory recording every write / copy target. */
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
	snapshot(): Record<string, string> {
		return Object.fromEntries([...this.files.entries()].filter(([path]) => !path.startsWith('build/')));
	}
}

function findNodes(nodes: readonly IBuildSurfaceNode[], marker: string): IBuildSurfaceNode[] {
	const found: IBuildSurfaceNode[] = [];
	const walk = (node: IBuildSurfaceNode) => {
		if (node.attrs?.['data-pae-marker'] === marker) {
			found.push(node);
		}
		(node.children ?? []).forEach(walk);
	};
	nodes.forEach(walk);
	return found;
}

suite('Primitive App Editor - Application Dependency Declaration', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	suite('schema', () => {
		test('a valid declaration is accepted; every key is optional', () => {
			const declared = parse(DECLARATION);
			assert.deepStrictEqual(declared.nuget.map(entry => entry.name), ['fixture.alpha', 'Fixture.Zeta']);
			assert.deepStrictEqual(parse('{}'), EMPTY_DEPENDENCY_SET);
			assert.deepStrictEqual(parse('{ "npm": {} }'), EMPTY_DEPENDENCY_SET);
			assert.deepStrictEqual(parse('{ "nuget": {}, "npm": { "dependencies": {}, "devDependencies": {} } }'), EMPTY_DEPENDENCY_SET);
		});

		test('invalid JSON is rejected', () => {
			rejects('{ "nuget": ', undefined, /invalid JSON/);
			rejects('{ "nuget": {}, }', undefined, /invalid JSON/);
			rejects('', undefined, /invalid JSON/);
		});

		test('unknown keys are rejected at the top level and in npm', () => {
			rejects('{ "pip": {} }', 'pip', /unknown key/);
			rejects('{ "npm": { "peerDependencies": {} } }', 'npm.peerDependencies', /unknown key/);
		});

		test('non-object values are rejected', () => {
			rejects('[]', undefined, /must be a JSON object/);
			rejects('{ "nuget": [] }', 'nuget', /must be a JSON object/);
			rejects('{ "nuget": null }', 'nuget', /must be a JSON object/);
			rejects('{ "npm": "x" }', 'npm', /must be a JSON object/);
			rejects('{ "npm": { "dependencies": ["a"] } }', 'npm.dependencies', /must be a JSON object/);
			rejects(nuget({ 'Fixture.A': 1 as unknown as string }), 'nuget.Fixture.A', /must be a JSON string/);
		});

		test('empty names are rejected', () => {
			rejects(nuget({ '': '1.0.0' }), 'nuget.', /empty package name/);
			rejects(npm('devDependencies', { '': '1.0.0' }), 'npm.devDependencies.', /empty package name/);
		});

		test('duplicate JSON keys are rejected (JSON.parse would silently keep the last)', () => {
			rejects('{ "nuget": { "Fixture.A": "1.0.0", "Fixture.A": "2.0.0" } }', 'nuget.Fixture.A', /duplicate JSON key/);
			rejects('{ "npm": { "dependencies": { "a": "1.0.0", "a": "1.0.0" } } }', 'npm.dependencies.a', /duplicate JSON key/);
			rejects('{ "nuget": {}, "nuget": {} }', 'nuget', /duplicate JSON key/);
		});
	});

	suite('version', () => {
		test('exact NuGet versions are accepted, including revision and prerelease', () => {
			for (const version of ['1.2.3', '1.2.3.4', '10.0.0-preview.1', '1.2.3.4-rc-2']) {
				assert.deepStrictEqual(parse(nuget({ 'Fixture.A': version })).nuget, [{ name: 'Fixture.A', version }]);
			}
		});

		test('exact npm versions are accepted, including prerelease and build', () => {
			for (const version of ['1.2.3', '0.0.1-alpha.1', '1.0.0+build.7', '1.0.0-rc.1+sha.abc']) {
				assert.deepStrictEqual(parse(npm('dependencies', { 'fixture-a': version })).npm.dependencies, [{ name: 'fixture-a', version }]);
			}
		});

		test('ranges are rejected', () => {
			for (const version of ['^1.2.3', '~1.2.3', '*', '1.x', '1.2.X', '>=1.2.3', '<2.0.0', '=1.2.3', '1.2.3 || 2.0.0', '1.2.3 - 2.0.0', ' 1.2.3']) {
				rejects(npm('dependencies', { 'fixture-a': version }), 'npm.dependencies.fixture-a', /only an exact version/);
			}
			rejects(nuget({ 'Fixture.A': '1.*' }), 'nuget.Fixture.A', /a version range/);
		});

		test('NuGet interval notations are rejected', () => {
			for (const version of ['[1.2.3]', '[1.0,2.0)', '(1.0,)']) {
				rejects(nuget({ 'Fixture.A': version }), 'nuget.Fixture.A', /NuGet interval notation/);
			}
		});

		test('tags are rejected', () => {
			rejects(npm('dependencies', { 'fixture-a': 'latest' }), 'npm.dependencies.fixture-a', /is a tag/);
			rejects(npm('devDependencies', { 'fixture-a': 'next' }), 'npm.devDependencies.fixture-a', /is a tag/);
		});

		test('URL / git / file / workspace references are rejected', () => {
			for (const version of ['https://example.invalid/a.tgz', 'git+https://example.invalid/a.git', 'github:owner/repo', 'owner/repo', 'file:../a', '../a', 'workspace:*', 'npm:other@1.0.0']) {
				rejects(npm('dependencies', { 'fixture-a': version }), 'npm.dependencies.fixture-a', /URL \/ git \/ file \/ workspace reference/);
			}
		});

		test('incomplete or ecosystem-foreign versions are rejected', () => {
			rejects(npm('dependencies', { 'fixture-a': '1.2' }), 'npm.dependencies.fixture-a', /only an exact version/);
			rejects(npm('dependencies', { 'fixture-a': '1.2.3.4' }), 'npm.dependencies.fixture-a', /only an exact version/);
			rejects(nuget({ 'Fixture.A': '1.2.3+build' }), 'nuget.Fixture.A', /only an exact version/);
			rejects(nuget({ 'Fixture.A': '' }), 'nuget.Fixture.A', /empty version/);
		});
	});

	suite('name', () => {
		test('NuGet package id syntax', () => {
			for (const id of ['A', 'Fixture.Alpha', 'fixture_alpha-2', 'x'.repeat(100)]) {
				assert.ok(isNuGetPackageId(id), id);
			}
			for (const id of ['.Fixture', 'Fixture.', 'Fixture..A', 'Fixture A', 'Fixture/A', 'x'.repeat(101)]) {
				assert.ok(!isNuGetPackageId(id), id);
				rejects(nuget({ [id]: '1.0.0' }), `nuget.${id}`, /not a NuGet package id/);
			}
		});

		test('npm package name syntax', () => {
			for (const name of ['a', 'fixture-alpha', '@fixture/alpha', 'fixture.alpha_2', 'x'.repeat(214)]) {
				assert.ok(isNpmPackageName(name), name);
			}
			for (const name of ['Fixture', '.fixture', '_fixture', '@fixture', '@Fixture/a', 'fixture alpha', 'a/b', 'x'.repeat(215)]) {
				assert.ok(!isNpmPackageName(name), name);
				rejects(npm('dependencies', { [name]: '1.0.0' }), `npm.dependencies.${name}`, /not an npm package name/);
			}
		});

		test('NuGet ids differing only by case are duplicates, though distinct JSON keys', () => {
			rejects(nuget({ 'Fixture.Alpha': '1.0.0', 'fixture.alpha': '1.0.0' }), 'nuget.fixture.alpha', /differ only by case/);
		});

		test('a name in both npm sections is rejected', () => {
			rejects(JSON.stringify({ npm: { dependencies: { 'fixture-a': '1.0.0' }, devDependencies: { 'fixture-a': '1.0.0' } } }), 'npm.devDependencies.fixture-a', /both npm\.dependencies and npm\.devDependencies/);
		});

		test('a generated dependency name is rejected, case-insensitively for NuGet and in either npm section, even with the same version / section', () => {
			rejects(nuget({ Npgsql: '8.0.3' }), 'nuget.Npgsql', /generated dependency; remove it from the declaration/);
			rejects(nuget({ NPGSQL: '9.0.0' }), 'nuget.NPGSQL', /generated dependency/);
			rejects(npm('dependencies', { react: '18.3.1' }), 'npm.dependencies.react', /generated dependency; remove it from the declaration/);
			rejects(npm('devDependencies', { react: '18.3.1' }), 'npm.devDependencies.react', /generated dependency/);
			rejects(npm('devDependencies', { typescript: '5.5.3' }), 'npm.devDependencies.typescript', /generated dependency/);
			rejects(npm('dependencies', { '@types/node': '20.14.10' }), 'npm.dependencies.@types/node', /generated dependency/);
		});
	});

	suite('projection', () => {
		test('NuGet: generated references first, then declared ones as the exact interval [x] with the verbatim version, in case-insensitive ordinal id order', () => {
			const { result } = projectWebProgramApplicationOutput(authoring(), configuration());
			assert.deepStrictEqual(packageReferences(generatedFile(result.files, CSPROJ)), [
				'<PackageReference Include="Npgsql" Version="8.0.3" />',
				'<PackageReference Include="fixture.alpha" Version="[1.2.3.4]" />',
				'<PackageReference Include="Fixture.Zeta" Version="[2.0.0-beta.1]" />',
			]);
		});

		test('npm: generated entries first, then declared ones verbatim, in ordinal name order per section', () => {
			const { result } = projectWebProgramApplicationOutput(authoring(), configuration());
			const content = generatedFile(result.files, PACKAGE_JSON);
			const json = JSON.parse(content) as { dependencies: Record<string, string>; devDependencies: Record<string, string> };
			assert.deepStrictEqual(Object.entries(json.dependencies), [
				['next', '14.2.5'], ['react', '18.3.1'], ['react-dom', '18.3.1'], ['@fixture/alpha', '1.0.0-rc.1+build.5'], ['fixture-zeta', '3.0.0'],
			]);
			assert.deepStrictEqual(Object.entries(json.devDependencies), [
				['@types/node', '20.14.10'], ['@types/react', '18.3.3'], ['typescript', '5.5.3'], ['fixture-dev', '0.1.0'],
			]);
		});

		test('an integer-like npm name keeps its ordinal position (serialized from the entries, not a JS object)', () => {
			const files = { ...WORKING_DIRECTORY, [APPLICATION_DEPENDENCIES_FILE]: npm('dependencies', { 'fixture-b': '1.0.0', '123': '1.0.0' }) };
			const content = generatedFile(projectWebProgramApplicationOutput(authoring(files), configuration()).result.files, PACKAGE_JSON);
			assert.ok(content.indexOf('"react-dom"') < content.indexOf('"123"') && content.indexOf('"123"') < content.indexOf('"fixture-b"'), content);
		});

		test('the generated dependency notation is unchanged and byte-identical without a declaration', () => {
			const { result } = projectWebProgramApplicationOutput(authoring({ 'functions/linear.ts': 'export {};\n' }), configuration([]));
			assert.strictEqual(generatedFile(result.files, PACKAGE_JSON), GENERATED_PACKAGE_JSON);
			assert.deepStrictEqual(packageReferences(generatedFile(result.files, CSPROJ)), ['<PackageReference Include="Npgsql" Version="8.0.3" />']);
			const declared = projectWebProgramApplicationOutput(authoring(), configuration()).result;
			assert.ok(generatedFile(declared.files, CSPROJ).includes('<PackageReference Include="Npgsql" Version="8.0.3" />'), 'the declaration does not change the generated notation');
		});

		test('a declaration not selected by include.config is not integrated', () => {
			const { output, result } = projectWebProgramApplicationOutput(authoring(), configuration(['config/inventory.json']));
			assert.strictEqual(output.program.dependencies.declarationNotSelected, true);
			assert.deepStrictEqual(output.program.dependencies.declared, EMPTY_DEPENDENCY_SET);
			assert.strictEqual(generatedFile(result.files, PACKAGE_JSON), GENERATED_PACKAGE_JSON);
			assert.ok(!generatedFile(result.files, CSPROJ).includes('Fixture'));
			assert.ok(!result.application.some(file => file.source === APPLICATION_DEPENDENCIES_FILE));
		});

		test('only config/application.dependencies.json is a declaration', () => {
			const files = { 'functions/linear.ts': 'export {};\n', 'config/other/application.dependencies.json': DECLARATION };
			const { output, result } = projectWebProgramApplicationOutput({ ...authoring(files), applicationDependencyDeclaration: undefined }, configuration(['config/other/application.dependencies.json']));
			assert.deepStrictEqual(output.program.dependencies.declared, EMPTY_DEPENDENCY_SET);
			assert.strictEqual(output.program.dependencies.declarationNotSelected, false);
			assert.strictEqual(generatedFile(result.files, PACKAGE_JSON), GENERATED_PACKAGE_JSON);
		});

		test('the projected files are deterministic (byte-identical for the same Authoring Data + Build Configuration + declaration)', () => {
			const a = projectWebProgramApplicationOutput(authoring(), configuration()).result;
			const b = projectWebProgramApplicationOutput(authoring(), configuration([APPLICATION_DEPENDENCIES_FILE, 'config/inventory.json'])).result;
			assert.strictEqual(generatedFile(a.files, CSPROJ), generatedFile(b.files, CSPROJ));
			assert.strictEqual(generatedFile(a.files, PACKAGE_JSON), generatedFile(b.files, PACKAGE_JSON));
			const reordered = `{ "npm": { "devDependencies": { "fixture-dev": "0.1.0" }, "dependencies": { "@fixture/alpha": "1.0.0-rc.1+build.5", "fixture-zeta": "3.0.0" } }, "nuget": { "fixture.alpha": "1.2.3.4", "Fixture.Zeta": "2.0.0-beta.1" } }`;
			const c = projectWebProgramApplicationOutput(authoring({ ...WORKING_DIRECTORY, [APPLICATION_DEPENDENCIES_FILE]: reordered }), configuration()).result;
			assert.strictEqual(generatedFile(c.files, CSPROJ), generatedFile(a.files, CSPROJ));
			assert.strictEqual(generatedFile(c.files, PACKAGE_JSON), generatedFile(a.files, PACKAGE_JSON));
		});

		test('an invalid selected declaration is rejected by Build Configuration Validate with file path / key / reason', () => {
			let rejected: unknown;
			try {
				projectWebProgramApplicationOutput(authoring({ ...WORKING_DIRECTORY, [APPLICATION_DEPENDENCIES_FILE]: npm('dependencies', { 'fixture-a': '^1.0.0' }) }), configuration());
			} catch (error) {
				rejected = error;
			}
			assert.ok(rejected instanceof BuildValidationError, String(rejected));
			assert.strictEqual(rejected.stage, BuildValidationStage.BuildConfiguration);
			assert.match(rejected.message, /config\/application\.dependencies\.json: key 'npm\.dependencies\.fixture-a': version '\^1\.0\.0' is a version range/);
			// Not selected: the invalid declaration is neither validated nor integrated.
			projectWebProgramApplicationOutput(authoring({ ...WORKING_DIRECTORY, [APPLICATION_DEPENDENCIES_FILE]: '{ invalid' }), configuration(['config/inventory.json']));
		});
	});

	suite('Build / Export Configuration Validation', () => {
		test('the Validation result lists the integrated dependencies with ecosystem / section / name / version / origin', () => {
			const model = new BuildExportConfigurationModel(authoring(), createDeployTemplateRegistry([]));
			const report = model.preview().report.dependencies;
			assert.ok(report, 'listed without a Deploy Template');
			model.selectTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
			const preview = model.preview();
			assert.ok(preview.valid, preview.report.diagnostics.join('\n'));
			assert.deepStrictEqual(preview.report.dependencies, report);
			assert.strictEqual(report.declarationNotSelected, false);
			assert.deepStrictEqual(report.entries.map(entry => [entry.ecosystem, entry.section ?? '', entry.name, entry.version, entry.origin]), [
				['nuget', '', 'Npgsql', '8.0.3', 'generated'],
				['nuget', '', 'fixture.alpha', '1.2.3.4', 'declared'],
				['nuget', '', 'Fixture.Zeta', '2.0.0-beta.1', 'declared'],
				['npm', 'dependencies', 'next', '14.2.5', 'generated'],
				['npm', 'dependencies', 'react', '18.3.1', 'generated'],
				['npm', 'dependencies', 'react-dom', '18.3.1', 'generated'],
				['npm', 'dependencies', '@fixture/alpha', '1.0.0-rc.1+build.5', 'declared'],
				['npm', 'dependencies', 'fixture-zeta', '3.0.0', 'declared'],
				['npm', 'devDependencies', '@types/node', '20.14.10', 'generated'],
				['npm', 'devDependencies', '@types/react', '18.3.3', 'generated'],
				['npm', 'devDependencies', 'typescript', '5.5.3', 'generated'],
				['npm', 'devDependencies', 'fixture-dev', '0.1.0', 'declared'],
			]);
		});

		test('the dependency list carries the kind-fixed Markers and Item Identity <ecosystem>:<name>', () => {
			const model = new BuildExportConfigurationModel(authoring(), createDeployTemplateRegistry([]));
			const nodes = dependencySurfaceNodes(model.dependencyReport());
			const lists = findNodes(nodes, 'build.export.dependencies');
			assert.strictEqual(lists.length, 1);
			assert.strictEqual(lists[0].attrs?.['data-pae-state'], 'integrated');
			const items = findNodes(nodes, 'build.export.dependency');
			assert.strictEqual(items.length, 12);
			assert.deepStrictEqual(items.slice(0, 2).map(item => [item.attrs?.['data-pae-item'], item.attrs?.['data-pae-state']]), [['nuget:Npgsql', DependencyOrigin.Generated], ['nuget:fixture.alpha', DependencyOrigin.Declared]]);
			assert.ok(items.some(item => item.attrs?.['data-pae-item'] === 'npm:@fixture/alpha' && item.text?.includes('dependencies')));
			assert.strictEqual(new Set(items.map(item => item.attrs?.['data-pae-item'])).size, items.length, 'Item Identity is unique');
		});

		test('a declaration not selected by include.config is shown as not selected and its entries are not listed', async () => {
			const model = new BuildExportConfigurationModel(authoring(), createDeployTemplateRegistry([]));
			model.selectTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
			await model.setConfig(APPLICATION_DEPENDENCIES_FILE, false);
			const report = model.preview().report.dependencies!;
			assert.strictEqual(report.declarationNotSelected, true);
			assert.ok(report.entries.every(entry => entry.origin === DependencyOrigin.Generated));
			const nodes = dependencySurfaceNodes(report);
			assert.strictEqual(findNodes(nodes, 'build.export.dependencies')[0].attrs?.['data-pae-state'], 'declaration-not-selected');
			await model.setConfig(APPLICATION_DEPENDENCIES_FILE, true);
			assert.strictEqual(model.preview().report.dependencies!.entries.filter(entry => entry.origin === DependencyOrigin.Declared).length, 5);
		});

		test('an invalid declaration makes the Validation invalid with file path and key; nothing is planned', () => {
			for (const withTemplate of [false, true]) {
				const model = new BuildExportConfigurationModel(authoring({ ...WORKING_DIRECTORY, [APPLICATION_DEPENDENCIES_FILE]: npm('dependencies', { 'fixture-a': '^1.0.0' }) }), createDeployTemplateRegistry([]));
				if (withTemplate) {
					model.selectTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
				}
				const preview = model.preview();
				assert.strictEqual(preview.valid, false);
				assert.strictEqual(preview.report.stage, BuildValidationStage.BuildConfiguration);
				assert.match(preview.report.diagnostics.join('\n'), /config\/application\.dependencies\.json: key 'npm\.dependencies\.fixture-a'/);
				assert.strictEqual(preview.report.dependencies, undefined);
				assert.deepStrictEqual(preview.plan, []);
			}
		});
	});

	suite('integration', () => {
		test('Working Directory declaration -> Build / Export -> generated project file and package.json; re-Export keeps it; the declaration is never modified', async () => {
			const workingDirectory = new WorkingDirectory(WORKING_DIRECTORY);
			const before = workingDirectory.snapshot();
			const model = new BuildExportConfigurationModel(authoring(), createDeployTemplateRegistry([]));
			model.selectTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
			const first = model.preview(workingDirectory.outputFiles());
			assert.ok(first.valid, first.report.diagnostics.join('\n'));
			await writeBuildExport(first.plan, workingDirectory, () => { });
			const csproj = workingDirectory.files.get(`build/output/${CSPROJ}`)!;
			const packageJson = workingDirectory.files.get(`build/output/${PACKAGE_JSON}`)!;
			assert.ok(csproj.includes('<PackageReference Include="Fixture.Zeta" Version="[2.0.0-beta.1]" />'));
			assert.deepStrictEqual(JSON.parse(packageJson).devDependencies['fixture-dev'], '0.1.0');
			assert.ok(first.plan.some(file => isBuildExportApplicationCodeFile(file) && file.source === APPLICATION_DEPENDENCIES_FILE), 'the declaration is copied as config like any other config file');
			assert.deepStrictEqual(workingDirectory.snapshot(), before, 'the Working Directory (and the declaration) is not modified');
			assert.ok(workingDirectory.touched.every(path => path.startsWith('build/output/')));

			const second = model.preview(workingDirectory.outputFiles());
			assert.ok(second.valid, second.report.diagnostics.join('\n'));
			await writeBuildExport(second.plan, workingDirectory, () => { });
			assert.strictEqual(workingDirectory.files.get(`build/output/${CSPROJ}`), csproj, 're-Export keeps the declared references byte for byte');
			assert.strictEqual(workingDirectory.files.get(`build/output/${PACKAGE_JSON}`), packageJson);
			assert.deepStrictEqual(workingDirectory.snapshot(), before);
		});

		test('an invalid declaration writes nothing', async () => {
			const files = { ...WORKING_DIRECTORY, [APPLICATION_DEPENDENCIES_FILE]: nuget({ 'Fixture.A': '[1.0.0]' }) };
			const workingDirectory = new WorkingDirectory(files);
			const model = new BuildExportConfigurationModel(authoring(files), createDeployTemplateRegistry([]));
			model.selectTemplate(BUILTIN_DEPLOY_TEMPLATE_ID);
			const preview = model.preview(workingDirectory.outputFiles());
			assert.strictEqual(preview.valid, false);
			await writeBuildExport(preview.plan, workingDirectory, () => { });
			assert.deepStrictEqual(preview.plan, []);
			assert.deepStrictEqual(workingDirectory.touched, []);
			assert.deepStrictEqual(workingDirectory.outputFiles(), []);
		});
	});

	suite('contract', () => {
		test('generated project file / package.json name no package outside the generated dependency set and the declaration', () => {
			const { result } = projectWebProgramApplicationOutput(authoring({ 'functions/linear.ts': 'export {};\n' }), configuration([]));
			const nugetNames = packageReferences(generatedFile(result.files, CSPROJ)).map(line => /Include="([^"]+)"/.exec(line)![1]);
			assert.deepStrictEqual(nugetNames, WEB_PROGRAM_GENERATED_DEPENDENCIES.nuget.map(entry => entry.name));
			const json = JSON.parse(generatedFile(result.files, PACKAGE_JSON));
			for (const section of [NpmDependencySection.Dependencies, NpmDependencySection.DevDependencies]) {
				assert.deepStrictEqual(Object.keys(json[section]), WEB_PROGRAM_GENERATED_DEPENDENCIES.npm[section].map(entry => entry.name));
			}
		});
	});
});
